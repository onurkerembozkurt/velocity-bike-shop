// =====================================================================================================
// messaging.js - Lab 6: orders reach the ERP through a message channel (RabbitMQ + Apache Karavan).
// -----------------------------------------------------------------------------------------------------
// Role in the architecture:
//  - Alternative to the synchronous RPC checkout of Lab 3 (erpOrders.js). It is switched on per SAP connector
//    ("Orders reach the ERP via: Messaging" in Admin > SAP connectors, column erp_connectors.order_channel).
//  - Checkout (routes/orders.js) stores the order in the shop and marks it erp_state = 'QUEUED' in the SAME
//    database transaction (transactional outbox). This module publishes queued orders to the request queue
//    and listens on the reply queue. The shop never calls the ERP itself in this mode - a Karavan route does.
//  - Enterprise Integration Patterns:
//      Point-to-Point Channel   shop-orders-request / shop-orders-response (RabbitMQ queues)
//      Command Message          the order message ("create this order")
//      Correlation Identifier   orders.correlation_id, sent as AMQP correlationId and in the body
//      Return Address           header x-reply-queue = shop-orders-response. NOT the AMQP replyTo property: Camel's
//                               spring-rabbitmq consumer treats a message with replyTo as request/reply (InOut) and
//                               its sink would then wait 30 s for an answer and fail with a timeout.
//      Guaranteed Delivery      persistent messages on durable queues + outbox: a QUEUED order is re-sent
//                               until the broker confirmed it (publisher confirms)
//      Event-Driven Consumer    the reply consumer below
//      Dead Letter Channel      shop-orders-dlq (filled by the Karavan route when the ERP is not reachable)
//  - Message format (request):  { correlationId, shopOrderId, customer: {...}, currency, items: [{ productId, quantity }] }
//    Message format (reply):    { correlationId, status: CREATED | REJECTED | ERROR, erpOrderId?, erpOrderNumber?, error? }
// =====================================================================================================

// Shared SQLite connection.
import { db } from '../db.js';
// Puts reserved stock back when the ERP rejects an order.
import { release } from './inventory.js';
// Connector lookup (the order remembers the connector it was sent for).
import { getActiveConnector } from './connectors.js';
// Product sync: after the ERP accepted an order its stock is pulled again (the ERP is the source of truth).
import { syncProductsFromErp } from './productSync.js';

// Broker address and queue names (defaults match the Karavan docker-compose.yaml of Lab 4/5: admin/admin on 5672).
const MQ_URL = process.env.MQ_URL || 'amqp://admin:admin@localhost:5672';
export const QUEUES = {
  request: process.env.MQ_ORDER_REQUEST_QUEUE || 'shop-orders-request',
  response: process.env.MQ_ORDER_RESPONSE_QUEUE || 'shop-orders-response',
  deadLetter: process.env.MQ_ORDER_DLQ || 'shop-orders-dlq',
};
// Classic durable queues, declared with the same arguments the RabbitMQ UI uses (otherwise RabbitMQ refuses
// the declaration with PRECONDITION_FAILED when the queue already exists).
const QUEUE_OPTIONS = { durable: true, arguments: { 'x-queue-type': 'classic' } };
// How often the outbox is checked and how long to wait before reconnecting after a broker failure.
const OUTBOX_INTERVAL_MS = Number(process.env.MQ_OUTBOX_INTERVAL_S ?? 5) * 1000;
const RECONNECT_MS = 5000;

// Connection state (one connection, one confirm channel for publishing, one channel for consuming).
let amqp = null;          // the amqplib module, loaded on first use
let connection = null;
let pubChannel = null;
let state = { connected: false, lastError: null, lastReply: null, startedAt: null };
let reconnectTimer = null;
let flushing = false;

/** True when the active connector sends its orders through the message channel (Lab 6). */
export const messagingEnabled = (conn = getActiveConnector()) =>
  !!conn && conn.integration !== 'file' && conn.order_channel === 'messaging';

/** Public status for Admin > SAP connectors (no secrets: the password part of the URL is masked). */
export function messagingStatus() {
  const pending = db.prepare("SELECT COUNT(*) AS n FROM orders WHERE erp_state IN ('QUEUED', 'SENT')").get().n;
  return { ...state, url: MQ_URL.replace(/\/\/([^:@/]+):[^@/]*@/, '//$1:***@'), queues: QUEUES, pending };
}

// Builds the order message from the shop's database rows. Only business keys are sent (product number,
// customer e-mail); the Karavan route translates them into the ERP's keys (Message Translator / Content Enricher).
function buildOrderMessage(order) {
  const customer = db.prepare('SELECT * FROM customers WHERE id = ?').get(order.customer_id);
  const items = db.prepare(`SELECT p.product_id AS productId, i.quantity FROM order_items i
                            JOIN products p ON p.id = i.product_id WHERE i.order_id = ? ORDER BY i.id`).all(order.id);
  return {
    correlationId: order.correlation_id,
    shopOrderId: order.id,
    customer: {
      name: order.ship_name || customer.name, email: customer.email,
      street: order.ship_street, houseNumber: order.ship_house_number,
      city: order.ship_city, postalCode: order.ship_postal_code, countryCode: order.ship_country_code || 'DE',
    },
    currency: order.currency,
    items,
  };
}

/** Publishes all orders that are still in the outbox (erp_state = 'QUEUED'). Safe to call any time. */
export async function flushOutbox() {
  if (!pubChannel || flushing) return 0;
  flushing = true;
  let sent = 0;
  try {
    const queued = db.prepare("SELECT * FROM orders WHERE erp_state = 'QUEUED' ORDER BY id").all();
    for (const order of queued) {
      const body = Buffer.from(JSON.stringify(buildOrderMessage(order)));
      pubChannel.sendToQueue(QUEUES.request, body, {
        persistent: true, contentType: 'application/json',
        correlationId: order.correlation_id, messageId: `shop-order-${order.id}`,
        headers: { 'x-reply-queue': QUEUES.response, 'x-shop-order-id': order.id },
      });
      // Publisher confirm: the order leaves the outbox only after the broker has taken over the message.
      await pubChannel.waitForConfirms();
      db.prepare("UPDATE orders SET erp_state = 'SENT', erp_error = NULL WHERE id = ? AND erp_state = 'QUEUED'").run(order.id);
      console.log(`[mq] order #${order.id} sent to ${QUEUES.request} (correlationId ${order.correlation_id})`);
      sent++;
    }
  } catch (e) {
    state.lastError = `publish failed: ${e.message}`;
    console.warn(`[mq] ${state.lastError} - the order stays in the outbox and is sent again later`);
  } finally {
    flushing = false;
  }
  return sent;
}

// Handles one reply of the Karavan route (Event-Driven Consumer). Matches it to the order by correlation id.
function handleReply(msg) {
  let reply;
  try {
    reply = JSON.parse(msg.content.toString());
  } catch {
    console.warn('[mq] reply is not valid JSON - ignored');
    return;
  }
  const correlationId = reply.correlationId || msg.properties.correlationId;
  const order = correlationId && db.prepare('SELECT * FROM orders WHERE correlation_id = ?').get(correlationId);
  state.lastReply = { at: new Date().toISOString(), correlationId, status: reply.status };
  if (!order) {
    console.warn(`[mq] reply for unknown correlationId ${correlationId} - ignored`);
    return;
  }
  // Idempotent Receiver: a reply for an order that already has its final answer (duplicate delivery) changes nothing.
  if (['CONFIRMED', 'REJECTED'].includes(order.erp_state)) {
    console.log(`[mq] duplicate reply for order #${order.id} (${reply.status}) - ignored`);
    return;
  }
  if (reply.status === 'CREATED') {
    db.prepare(`UPDATE orders SET erp_order_id = ?, erp_order_number = ?, erp_state = 'CONFIRMED', erp_error = NULL
                WHERE id = ?`).run(reply.erpOrderId, reply.erpOrderNumber ?? null, order.id);
    console.log(`[mq] order #${order.id} confirmed by the ERP as order ${reply.erpOrderNumber}`);
    // The ERP reduced its stock: pull the current stock (fire and forget).
    const conn = order.erp_connector && db.prepare('SELECT * FROM erp_connectors WHERE id = ?').get(order.erp_connector);
    if (conn && conn.integration !== 'file') syncProductsFromErp(conn).catch(() => {});
  } else if (reply.status === 'REJECTED') {
    // The ERP refused the order (e.g. 409 not enough stock): cancel it in the shop and put the stock back.
    db.transaction(() => {
      if (order.status !== 'CANCELED')
        release(db.prepare('SELECT product_id, quantity FROM order_items WHERE order_id = ?').all(order.id));
      db.prepare(`UPDATE orders SET status = 'CANCELED', erp_state = 'REJECTED', erp_error = ? WHERE id = ?`)
        .run(String(reply.error || 'Rejected by the ERP'), order.id);
    })();
    console.log(`[mq] order #${order.id} rejected by the ERP: ${reply.error}`);
  } else {
    // ERROR: the ERP was not reachable. The Karavan route parked the order in the dead letter queue; the order
    // stays NEW in the shop until it is replayed from shop-orders-dlq.
    db.prepare(`UPDATE orders SET erp_state = 'ERP_UNAVAILABLE', erp_error = ? WHERE id = ?`)
      .run(String(reply.error || 'ERP not reachable'), order.id);
    console.log(`[mq] order #${order.id}: ERP not reachable - message parked in ${QUEUES.deadLetter}`);
  }
}

// Opens the connection, declares the queues, starts the reply consumer and sends the outbox.
async function connect() {
  reconnectTimer = null;
  try {
    amqp ??= (await import('amqplib')).default;
  } catch {
    state.lastError = 'amqplib is not installed - run "npm install" in the project folder';
    console.warn(`[mq] ${state.lastError}`);
    return;
  }
  try {
    connection = await amqp.connect(MQ_URL);
    connection.on('error', e => { state.lastError = e.message; });
    connection.on('close', () => {
      state.connected = false; pubChannel = null; connection = null;
      console.warn('[mq] connection to RabbitMQ closed - reconnecting');
      scheduleReconnect();
    });
    pubChannel = await connection.createConfirmChannel();
    const subChannel = await connection.createChannel();
    for (const q of Object.values(QUEUES)) await subChannel.assertQueue(q, QUEUE_OPTIONS);
    await subChannel.prefetch(10);
    await subChannel.consume(QUEUES.response, msg => {
      if (!msg) return;
      try { handleReply(msg); } catch (e) { console.error('[mq] reply handling failed:', e.message); }
      subChannel.ack(msg);
    });
    state = { ...state, connected: true, lastError: null, startedAt: new Date().toISOString() };
    console.log(`[mq] connected to RabbitMQ (${messagingStatus().url}) - listening on ${QUEUES.response}`);
    await flushOutbox();
  } catch (e) {
    state.connected = false;
    state.lastError = e.message;
    console.warn(`[mq] RabbitMQ not reachable (${e.message}) - retrying in ${RECONNECT_MS / 1000}s`);
    try { await connection?.close(); } catch { /* already closed */ }
    connection = null; pubChannel = null;
    scheduleReconnect();
  }
}

function scheduleReconnect() {
  if (!reconnectTimer) reconnectTimer = setTimeout(connect, RECONNECT_MS);
}

/**
 * Starts the messaging integration (called once by index.js). It only connects when at least one connector
 * uses the message channel, or MQ_ALWAYS_CONNECT=true. The outbox is checked every MQ_OUTBOX_INTERVAL_S seconds.
 */
export function startMessaging() {
  const used = db.prepare("SELECT COUNT(*) AS n FROM erp_connectors WHERE order_channel = 'messaging'").get().n > 0;
  if (!used && process.env.MQ_ALWAYS_CONNECT !== 'true') {
    console.log('[mq] no SAP connector uses messaging - RabbitMQ is connected when it is switched on');
  } else {
    connect();
  }
  setInterval(() => {
    if (connection) flushOutbox();
    else if (!reconnectTimer && messagingEnabled()) connect();
  }, OUTBOX_INTERVAL_MS).unref();
}

/** Called by the checkout right after it queued an order: send it now instead of waiting for the timer. */
export function orderQueued() {
  if (connection) flushOutbox();
  else if (!reconnectTimer) connect();
}
