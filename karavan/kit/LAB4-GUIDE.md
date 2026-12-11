# Lab 4 – Apache Camel Karavan + RabbitMQ (VeloCity team kit)

Based on `lab/apache-karavan.md` in the professor's repo (updated to the version of commit 892f2d5, "added forwarding of environment vars"). Everything in this folder is ready;
only the Git login in `.env` is personal and has to be filled in by you.

| File | What it is |
|------|-----------|
| `docker-compose.yaml` | Karavan (8080), local image registry (5555), RabbitMQ with management UI (5672 / 15672). **Replace it with the professor's current file** (professor's current file, Karavan 4.22.2 + PostgreSQL) |
| `kamelets/` | `spring-rabbitmq-source` and `spring-rabbitmq-sink` Kamelets (catalog v4.22.2 – must match Camel 4.22.2 in Karavan; the v4.24 files in kamelets/v4.24-do-not-use fail with "Cannot create bean ... CachingConnectionFactory") – upload them into every project that uses RabbitMQ |
| `.env` | Git repo + token for Karavan, ERP credentials (Lab 5), RabbitMQ user |
| `start-karavan.cmd` | Checks Docker and `.env`, runs `docker compose up -d`, creates `test-queue`, opens both web UIs |
| `stop-karavan.cmd` | `docker compose down` |
| `routes/first-test/first-test-route.camel.yaml` | Part 1 route (timer → setBody → log) |
| `routes/rabbit-mq-test/send-to-rabbitmq.camel.yaml` | Part 2 producer route (timer → setBody → Spring RabbitMQ Sink) |
| `routes/rabbit-mq-test/consume-from-rabbitmq.camel.yaml` | Part 2 consumer route (Spring RabbitMQ Source → log) |

## 0. Before you start (once)

1. Install and start **Docker Desktop** (wait for "Engine running").
2. Create an **empty Git repository** on Codeberg (or GitHub), e.g. `karavan-projects`.
3. Create an **access token** with read/write access to repositories
   (Codeberg: Settings › Applications › Generate new token).
4. Open `.env` and replace `YOUR-USERNAME`, `YOUR-REPO` and `YOUR-TOKEN`. Never commit this file.
5. `docker-compose.yaml` is already the professor's current file (Karavan 4.22.2, PostgreSQL, registry 3, RabbitMQ 4).
   The old 4.10.2 version is kept as `docker-compose.old-4.10.2.yaml` and is not used.

## 1. Start everything

Double-click `start-karavan.cmd`. When it is done, two browser tabs open:

- Karavan: http://localhost:8080 – first login `admin` / `K@r@v@n422` (change it in the UI)
- RabbitMQ: http://localhost:15672 – login `admin` / `admin` (values of `MQ_USER` / `MQ_PASSWORD` in `.env`)

## 2. Part 1 – first route (`first-test`)

1. Karavan › **Projects** › **Create Integration** – ID `first-test`, name `First Test`.
2. **Routes** › **Create** › file name `first-test-route.camel.yaml`.
3. Build it in the designer (lab steps) **or** switch the route to its source/YAML view and paste
   `routes/first-test/first-test-route.camel.yaml`:
   - start: **Timer** – timer name `Hello Timer`, **period** `5000`
   - **Set Body** (Simple): `Hello from Karavan at ${date:now:yyyy-MM-dd HH:mm:ss}`
   - **Logger**: `First Test says: ${body}`
4. **Run** (top right). Every 5 s the log shows `First Test says: Hello from Karavan at …`. Then stop it.
5. **Files** view › commit and push. The file must now be visible in your Git repo.
6. **Build** tab › **Build**. The image name contains `karavan/first-test`.

> Note: the professor's sample file uses `delay: 5000`. `delay` is only the wait before the first
> tick (the timer then fires every second). The lab text asks for **period** 5000, which is what our file uses.

## 3. Part 2 – RabbitMQ (`rabbit-mq-test`)

Create a second project, ID `rabbit-mq-test`. Before building routes, do two set-up steps in **this** project:

**a) Forward the RabbitMQ credentials to the route container.** Routes run in their own container, so
`{{env:MQ_USER}}` only works if the project forwards it. Open the project's `docker-compose.yaml`
(Sources) and add under the project's service:

```yaml
    environment:
      - MQ_USER=${MQ_USER}
      - MQ_PASSWORD=${MQ_PASSWORD}
```

Use the `${...}` placeholders, never the real values – this file is pushed to Git.

**b) Import the Kamelets.** Sources › **Upload** › select both files from `kamelets/`.
Only then "RabbitMQ Source" and "RabbitMQ Sink" appear in the designer. (Use the `spring-rabbitmq-*`
Kamelets; the old `rabbitmq-*` ones no longer work in Camel 4.)

**c) Create `test-queue`.** `start-karavan.cmd` already does this. Otherwise: RabbitMQ UI › Queues and Streams ›
Add a new queue › `test-queue`. The sink does not create queues, and messages to a missing queue are dropped.

**Producer route** `send-to-rabbitmq.camel.yaml`

1. Timer (period 5000) › Set Body: `Message sent to RabbitMQ at ${date:now:yyyy-MM-dd HH:mm:ss}`.
2. Add the step **after** Set Body: **RabbitMQ Sink** (available after the Kamelet import):
   `host` = `rabbitmq`, `port` = `5672`, `exchangeName` = `default`, `routingKey` = `test-queue`,
   `username` = `{{env:MQ_USER}}`, `password` = `{{env:MQ_PASSWORD}}`.
3. Run it. RabbitMQ UI › **Queues and Streams** › `test-queue`: the *Ready* count goes up every 5 s.

**Consumer route** `consume-from-rabbitmq.camel.yaml`

1. Start step: **RabbitMQ Source** – same host/port/exchange/credentials,
   but `queues` = `test-queue` (instead of a routing key).
2. **Logger**: `Consumed message from RabbitMQ: ${body}`.
3. Run it. First all waiting messages are consumed at once, then one every 5 s. *Ready* drops to 0.

Commit and push this project too.

## 4. If something does not work

| Problem | Fix |
|---------|-----|
| "Sink" not in the list | Import the two Kamelet files into **this** project (Sources › Upload) – Kamelets are loaded per project. A sink can only be added **after** a step, not as the first step. |
| `{{env:MQ_USER}}` is not resolved / login refused | Forward `MQ_USER` / `MQ_PASSWORD` in the project's `docker-compose.yaml` (section 3a), then stop and re-run the project. |
| `Connection refused` to RabbitMQ | Use host `rabbitmq`, **not** `localhost`: the routes run in their own containers on the `karavan` Docker network. |
| Messages sent before the consumer existed are gone | `start-karavan.cmd` creates `test-queue` up front. Without a queue, the default exchange drops messages. |
| RabbitMQ login fails | `admin` / `admin` (the values in `.env`). If RabbitMQ was first started with other users (e.g. `guest`), the old data keeps them: `docker compose down -v`, then start again. |
| Karavan does not start | `docker compose logs karavan` – most often a wrong repo URL or token in `.env`. |
| Port 8080 already in use | Stop the other program, or change `"8080:8080"` to e.g. `"8090:8080"` in `docker-compose.yaml`. |

## 5. EIP view (for the discussion)

- RabbitMQ queue `test-queue` = **Point-to-Point Channel** (each message is consumed once).
- Spring RabbitMQ Sink = **Channel Adapter / Message Endpoint** that sends into the channel;
  the default exchange routes by **routing key = queue name**.
- Spring RabbitMQ Source = **Event-Driven Consumer** (the broker pushes messages to the route).
- Timer + Set Body = a simple **Message** producer; messages wait in the queue while the consumer is
  stopped – producer and consumer are **decoupled in time**, the opposite of the Lab 3 RPC calls.

## 6. Alternative without Kamelets

Spring RabbitMQ can also be used directly. Then define the connection once per project, e.g. in
`rabbitmq.beans.yaml`, and pick `rabbitMQConnectionFactory` as *Connection Factory* in the component:

```yaml
- beans:
    - name: rabbitMQConnectionFactory
      type: org.springframework.amqp.rabbit.connection.CachingConnectionFactory
      properties:
        host: rabbitmq
        port: 5672
        username: admin
        password: admin
        virtualHost: /
```
