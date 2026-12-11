# VeloCity Bike Shop – Systems Integration Labs 0–6

Course project for **Systems Integration** (M.Sc. Information Systems, FH Aachen, winter term 2026/27).
A bike shop integrated step by step with an SAP CAP "Mini-ERP": first through direct API calls, then through
file transfer, synchronous RPC and finally asynchronous messaging with **Apache Karavan (Apache Camel)** and **RabbitMQ**.

> **Credits.** The lab assignments, the Mini-ERP (SAP CAP) and the Karavan lab setup are course material by
> **Prof. Dr. Christian Drumm**, FH Aachen. The original lab descriptions are in his course repository:
> [codeberg.org/ceedee666/systems-integration](https://codeberg.org/ceedee666/systems-integration)
> (see the `lab` folder). This repository only contains our team's solution and my notes on setting it up.
> Lab 3 (RPC) was implemented by my teammate [Manu](https://github.com/manushetgar).
> If you are a student taking the course: use this as a reference for the setup pitfalls, and build your own solution.

| Lab | Topic | Where |
|---|---|---|
| 0 | Mini-ERP (SAP CAP), locally with `cds watch` and on SAP BTP | [`webshop/docs/Lab0-Guide-MiniERP-SAP-BTP.pdf`](webshop/docs/Lab0-Guide-MiniERP-SAP-BTP.pdf) |
| 1 | Simple web shop (React + Express + SQLite), products from the ERP over REST/OData | [`webshop/`](webshop/), [`webshop/README.md`](webshop/README.md) |
| 2 | File transfer: ERP CSV export → shop inbox; supplier portal + FTP | [`webshop/README.md`](webshop/README.md#lab-2-transferring-product-information-with-files) |
| 3 | RPC: live stock from the ERP, checkout creates the order synchronously in the ERP, timeouts and safe retries | [`webshop/server/src/services/erpOrders.js`](webshop/server/src/services/erpOrders.js); Manu's full Lab 3 implementation and guide: [manushetgar/velocity-webshop › lab-3-implementation](https://github.com/manushetgar/velocity-webshop/blob/lab-3-implementation/docs/lab-3-rpc.md) |
| 4 | Apache Karavan + RabbitMQ with Docker Compose, first routes | [`karavan/kit/`](karavan/kit/), [`karavan/kit/LAB4-GUIDE.md`](karavan/kit/LAB4-GUIDE.md) |
| 5 | Karavan ↔ ERP: REST endpoint and RabbitMQ trigger for the ERP products service | [`karavan/projects/erp-integration/`](karavan/projects/erp-integration/) |
| 6 | Orders from the shop to the ERP through RabbitMQ + Karavan, replies with correlation, DLQ | [`webshop/server/src/services/messaging.js`](webshop/server/src/services/messaging.js), [`erp-orders.camel.yaml`](karavan/projects/erp-integration/erp-orders.camel.yaml) |

## Architecture after Lab 6

```mermaid
flowchart LR
  subgraph Shop["VeloCity web shop (Node/Express, SQLite)"]
    C[Checkout] -->|same DB transaction| OB[(orders<br/>erp_state = QUEUED)]
    OB --> PUB[Outbox publisher<br/>publisher confirms]
    CON[Reply consumer<br/>correlation id]
  end
  subgraph MQ["RabbitMQ"]
    Q1[[shop-orders-request]]
    Q2[[shop-orders-response]]
    Q3[[shop-orders-dlq]]
  end
  subgraph K["Apache Karavan route erp-orders-mq"]
    R[Translate + enrich<br/>customer, products]
  end
  ERP[(Mini-ERP<br/>SAP CAP OData v4)]
  PUB --> Q1 --> R
  R -->|GET/POST Customers, GET Products, POST Orders| ERP
  R -->|CREATED / REJECTED / ERROR| Q2 --> CON
  R -->|ERP not reachable: original message| Q3
```

## Lab 4 – Karavan and RabbitMQ

Everything runs in Docker Desktop: `karavan` (Apache Karavan 4.22.2), `postgres`, `registry:3` and `rabbitmq:4-management`.

1. Install Docker Desktop (on Windows it needs WSL: `wsl --install`, then reboot).
2. Create an **empty Git repository** for the Karavan projects (Karavan stores every project there) and a
   fine-grained access token with **Contents: Read and write**, for that one repository only.
3. Copy [`karavan/kit/.env.example`](karavan/kit/.env.example) to `.env` and fill it in. Never commit `.env`.
4. `start-karavan.cmd` (or `docker compose up -d`) → Karavan on http://localhost:8080, RabbitMQ on http://localhost:15672.
5. First project `first-test`: timer (period 5000 ms) → set body → log.

Pitfalls we hit (details in [`LAB4-GUIDE.md`](karavan/kit/LAB4-GUIDE.md)):

| Symptom | Cause / fix |
|---|---|
| Karavan stays on "Waiting for services / Projects", log: `git-upload-pack not permitted` | Token has no *Contents* permission – set Contents to Read and write |
| `dockerDesktopLinuxEngine not found` | Docker Desktop is not running |
| Log step fails with `No such property: First` | The template sets `camel.main.logLanguage=groovy` – change it to `simple` in `application.properties` |
| "Error starting DevMode container" / "HTTP 500, 0 routes" | Delete the project container in *Containers* and press Run again |
| RabbitMQ kamelet: `Cannot create bean ... CachingConnectionFactory` | The kamelet catalog v4.24 does not fit Camel 4.22.2 – upload the **v4.22.2** `spring-rabbitmq-source/sink` kamelets into the project ([`karavan/kit/kamelets/`](karavan/kit/kamelets/)) |
| `ACCESS_REFUSED – operation not permitted on the default exchange` | Do not use `autoDeclare` with `exchangeName: default` – create the queues first (UI or `start-karavan.cmd`); the default exchange routes by routing key = queue name |
| `${env:ERP_USER}` is empty in the route | Karavan does not pass its environment to route containers – forward the variables in the project's `docker-compose.yaml` |

## Lab 5 – Karavan calls the ERP

Project [`karavan/projects/erp-integration`](karavan/projects/erp-integration/):

* `erp-products.camel.yaml` – `direct:erp-products-route` → HTTP GET `host.docker.internal:4004/odata/v4/simple-erp/Products`
  (basic auth from env) → unwrap the OData `value` array.
* `erp-products-rest.camel.yaml` – REST DSL `GET /products` (container port 8080 → host **8082**).
* `erp-products-mq.camel.yaml` – a message on `erp-products-request` triggers the same route; the result goes to `erp-products-response`.

Notes: from inside a container the ERP on the host is `host.docker.internal`, not `localhost`;
remove `CamelHttp*` headers before calling another HTTP service; on Windows PowerShell start the ERP with
`npx.cmd cds watch` (the `.ps1` shims are blocked by the execution policy).

## Lab 6 – Orders through messaging

The shop got a second order channel per SAP connector (*Admin › SAP connectors › Orders reach the ERP via*):
**RPC** (Lab 3) or **Messaging** (Lab 6).

**Request** (`shop-orders-request`, persistent, AMQP `correlationId` set, header `x-reply-queue`):

```json
{ "correlationId": "0f8613f1-…", "shopOrderId": 3,
  "customer": { "name": "Max Mustermann", "email": "customer@webshop.local", "street": "Bahnhofstraße",
                "houseNumber": "12", "city": "Aachen", "postalCode": "52064", "countryCode": "DE" },
  "currency": "EUR", "items": [ { "productId": "GLOV0100", "quantity": 1 } ] }
```

**Reply** (`shop-orders-response`): `{ "correlationId", "status": "CREATED" | "REJECTED" | "ERROR", "erpOrderId", "erpOrderNumber", "error" }`

The Karavan route [`erp-orders.camel.yaml`](karavan/projects/erp-integration/erp-orders.camel.yaml) finds or creates the
customer by e-mail, maps product numbers (business keys) to ERP product UUIDs, builds the OData order (deep insert with items)
and posts it. Errors are handled in `doTry/doCatch`:

| Case | Route | Shop |
|---|---|---|
| ERP accepted | reply `CREATED` with ERP order number | `erp_state = CONFIRMED`, shows "SAP ERP #n" |
| ERP rejected (HTTP 4xx, e.g. not enough stock) | reply `REJECTED` with the ERP's message | order canceled, stock released |
| Invalid data (unknown product) | reply `REJECTED` | order canceled, stock released |
| ERP not reachable (`IOException`) | original message → `shop-orders-dlq`, reply `ERROR` | "ERP unavailable – will be retried"; replay from the DLQ once the ERP is back |
| Broker down | – | order stays `QUEUED` in the outbox and is sent after reconnect |

### Enterprise Integration Patterns used

| Pattern | Implementation |
|---|---|
| Point-to-Point Channel | `shop-orders-request`, `shop-orders-response` |
| Command Message / Document Message | the order message / the reply |
| Correlation Identifier | `orders.correlation_id` (UUID), AMQP `correlationId` + field in the body |
| Return Address | header `x-reply-queue` |
| Guaranteed Delivery | durable queues, persistent messages, publisher confirms |
| Transactional Outbox | `erp_state = QUEUED` written in the checkout transaction, published afterwards |
| Message Translator | Groovy step: shop order → ERP OData order |
| Content Enricher | customer lookup/creation and product key lookup in the ERP |
| Dead Letter Channel | `shop-orders-dlq` |
| Event-Driven Consumer, Idempotent Receiver | reply consumer in `messaging.js`; duplicate replies are ignored |

> **Important pitfall:** do **not** set the AMQP `replyTo` property on the request. Camel's spring-rabbitmq consumer then treats the
> exchange as request/reply (InOut), the sink kamelet waits 30 s for an answer that never comes and times out (we saw a duplicate reply).
> That is why the return address travels in the custom header `x-reply-queue`.

### Run Lab 6

1. `karavan/kit/start-karavan.cmd`, then create the queues `shop-orders-request`, `shop-orders-response`, `shop-orders-dlq` (classic, durable).
2. In Karavan: project `erp-integration` with the files from [`karavan/projects/erp-integration`](karavan/projects/erp-integration/)
   (upload the two v4.22.2 kamelets into the project), Run.
3. Mini-ERP: `cds watch` (or `karavan/kit/start-erp.cmd`, adjust the path).
4. Shop: `cd webshop && npm install && npm run dev`, log in as admin, switch the *Local SAP* connector to
   *Product data: API* and *Orders: Messaging*, then order as the demo customer.

Screenshots of every step: [`docs/screenshots/`](docs/screenshots/).

| | |
|---|---|
| ![Order channel](docs/screenshots/lab6-01-connector-order-channel.jpg) | ![Orders confirmed](docs/screenshots/lab6-03-shop-orders-confirmed.jpg) |
| ![Karavan log](docs/screenshots/lab6-05-karavan-route-log.jpg) | ![DLQ](docs/screenshots/lab6-07-rabbitmq-dlq-1-message.png) |

## Repository layout

```
webshop/                    Labs 1–3 and the shop side of Lab 6 (npm workspaces: server + client)
karavan/kit/                Lab 4 kit: docker-compose, start/stop scripts, v4.22.2 kamelets, guide
karavan/projects/           Karavan project files (Labs 4–6)
docs/screenshots/           Lab 4–6 screenshots
```

## Team

VeloCity team, Systems Integration WS 2026/27, FH Aachen. Repository maintained by [Onur Kerem Bozkurt](https://onurkerembozkurt.com).
