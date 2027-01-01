# Business applications

Read together with [principles.md](principles.md). Sections 1 and 5 apply only to a codebase that already separates layers. In one that does not, do not propose layers, packages, or ports; ask only that decisions be separated from I/O. The other sections describe concerns that exist either way. Apply each one where the codebase has the matching concept.

## 1. Dependency direction

Clean Architecture is the expected shape: domain, use case, and adapters (controller, gateway, driver), with dependencies pointing inward. Its purpose is to keep web, database, and vendor concerns out of the rules.

Look for:

- a framework, database, HTTP, or vendor type in the domain
- a controller that calls a repository, or a use case that depends on a driver
- an environment lookup inside a use case

A physically separate module is one way to enforce the direction, not a requirement.

## 2. Where a rule lives

| The rule depends on | Place |
| --- | --- |
| One entity's own state | A method on the entity, or on the type of that state |
| Several aggregates, or an aggregate and values translated from an upstream system | A domain service: a stateless `object` that receives the values it needs |
| Order of reads, writes, and external calls, transactions, authorization lookup | The use case |
| Display, encoding, protocol | The adapter |

- Pass the real thing to a decision. `cancel(order, trialShopIds)` lets any caller grant permission by choosing the set. `cancel(order, shop)` decides from `shop.isTrial`. The reverse is also a sign: passing `emptySet()` to forbid something breaks once someone passes the real set. Give each route's condition, such as "by request" or "by the nightly batch", its own name in the core.
- A use case that reads an entity's fields and decides for it has taken over the entity's job. Ask what the decision is called in the business, and give it that name in the core.
- A domain service does no I/O. The use case reads first and passes the values.
- When correctness depends on the order of reads, such as reading the shipment before the order, put the order in one function. Comments copied into each use case, or the evaluation order of arguments, do not protect it.
- Narrow the type before the external call, not after. A cast or a check that can fail once the vendor has been charged leaves the two systems apart.
- If a rule keeps getting patched in the use case, a concept may be missing from the model. Raise that as a design question; extracting it is the team's call.

## 3. Aggregates and repositories

- A repository stores and restores one aggregate. It returns the aggregate root or a collection of it, not a fragment or a calculation. Read-only projections for display, counts, and existence checks are outside this rule, but deciding what their result permits still belongs to the core.
- Look an aggregate up only by values it holds. If `Shop` has no vendor account number, `ShopRepository.findByVendorAccount` hides a relation. Load the aggregate that owns the number, then find the shop by ID.
- Save the aggregate after a domain operation. `updateStatus(id, status)` lets a caller skip the transition rule.
- Data that the restore silently ignores is a lost part of the aggregate. Report it.
- Aggregate boundaries, updating several aggregates in one transaction, and foreign keys across aggregates are design questions. Ask which invariant must hold immediately and which may hold eventually.

## 4. Upstream systems

- Translate an upstream model at the boundary (an anti-corruption layer). Upstream status codes, field names, and formats stay there.
- Translate by what the upstream value means, not by which values the current query happens to return. "Never fetched" is a fact about the driver and stops being true when the query changes.
- An aggregate may hold the ID of an upstream entity. Holding other upstream values means keeping a copy; ask who updates it and when.
- Do not reuse an existing domain type for an upstream concept only because the shape matches.

## 5. Failures across layers

- A driver throws on I/O trouble. A gateway or repository returns a `Left` only for a failure in the specification, or for stored data that the domain factory rejects.
- Each layer creates its own errors. A controller that constructs a use case error, or a use case that constructs a domain error, claims a decision it did not make.
- Convert to the use case's error type once, where the call is made. If two error types map one to one and nothing else, the second type may not be needed.
- Do not catch in the use case only to turn an outage into another error with the same outcome. Let it reach the outer handler. Retry belongs in the driver, and only for a call that is idempotent or carries an idempotency key.
- Data that must exist but does not is an inconsistency on our side, not a client error. Check that it surfaces as a server error so that monitoring sees it.

## 6. Configuration and context

- Values fixed at startup: a data class of values, built at the edge and injected. No interface.
- Values that change while running need I/O to read. An interface is justified there.
- Values carried implicitly, such as credentials in a coroutine context, need a visible trace in a name or signature. Check where they get lost. A context element survives `withContext` but not a new `CoroutineScope` or a nested `runBlocking`. A plain `ThreadLocal` does not follow a switch to another thread.

## 7. Coroutines, transactions, and rollout

- No blocking call on an event loop thread (WebFlux, Ktor): blocking JDBC, file I/O, or `runBlocking` inside a `suspend` path.
- An external call inside a database transaction holds the connection while waiting, and is not rolled back. Ask whether it can move outside.
- When an external call succeeds and the save after it fails, the two systems disagree. Check what repairs that: an intent stored before the call, an idempotency key that makes a second run safe, or a reconciliation job.
- Returning a `Left` is a normal return, so a transaction that rolls back on exceptions commits. Look for a write that comes before a possible `Left` in the same transaction. Decide before writing, or roll back explicitly. The position of `either { }` matters too: a `bind()` that leaves the transaction block passes through it as an exception.
- During a rolling deployment, old and new code run at the same time. When a change alters stored data, messages, or who handles a callback, check old code reading new data and new code reading old data. If the outcome depends on how the team deploys, ask it as a design question and name the case that breaks.
- A decision based on a read replica followed by a write to the primary can use stale state. Report it when the write depends on that value.
