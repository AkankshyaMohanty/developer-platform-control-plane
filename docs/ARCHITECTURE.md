# Architecture Notes

## Why PostgreSQL is both state store and queue substrate in v0.1

ForgeFlow intentionally uses PostgreSQL for durable application state and the
transactional outbox. This makes the consistency boundary easy to demonstrate:
a deployment and its asynchronous work record commit together.

Workers do not hold a database transaction while simulated deployment work is
running. They atomically claim an outbox row using `FOR UPDATE SKIP LOCKED`,
commit the claim, and then process the deployment outside that claim transaction.

## Delivery semantics

The outbox is **at-least-once**. A worker may crash after performing part of the
work but before completing its outbox row. Lease recovery can make that event
available again. Therefore real external deployment adapters should themselves
be idempotent and every transition should tolerate replay.

## Why not exactly-once

ForgeFlow does not claim exactly-once delivery. Exactly-once business effects
would require coordination at the side-effect boundary, typically through
idempotency keys, state machines, provider request tokens, or inbox/outbox
patterns.

## Scaling model

Multiple worker processes can compete for pending outbox rows. `SKIP LOCKED`
prevents one worker from waiting on a row another worker is claiming and is a
useful pattern for moderate database-backed work queues.

For substantially higher throughput or richer delivery semantics, a production
platform could move dispatch to SQS, Kafka, RabbitMQ, or another broker while
retaining the transactional outbox as the database-to-broker consistency bridge.
