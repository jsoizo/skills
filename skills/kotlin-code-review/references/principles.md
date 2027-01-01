# Common principles

These apply to all Kotlin code, both when writing and when reviewing. Repository rules take precedence. *(prefer)* marks a default to follow when nothing speaks against it; the other items are expected to hold.

## Contents

1. [Functional Core, Imperative Shell](#1-functional-core-imperative-shell)
2. [States and invariants in types](#2-states-and-invariants-in-types)
3. [Failures](#3-failures)
4. [Keep type information](#4-keep-type-information)
5. [Immutability and collections](#5-immutability-and-collections)
6. [Abstraction and placement](#6-abstraction-and-placement)
7. [Signatures, names, and comments](#7-signatures-names-and-comments)
8. [Tests that reveal design](#8-tests-that-reveal-design)

## 1. Functional Core, Imperative Shell

The core decides. It takes values and returns values, and the same input always gives the same output. The shell reads, calls the core, and performs what the core decided.

Look for:

- a business condition inside a use case, controller, batch runner, repository, or SQL query
- `suspend`, a repository, an HTTP client, a logger, an environment lookup, or a random source in the core. A function that only receives an effect as a `suspend` parameter is a design question, described below
- `OffsetDateTime.now()` in the core. Pass the time, or a clock, from outside. This applies to the core only; do not demand an injected clock across the whole application
- a core function that mutates its argument or outside state

A `when` over an entity's state is a decision too, even when the type is sealed and the branches are exhaustive. If the shell matches on `Shipped` or `Canceled` and concludes "a refund is required", the core should take the entity and return that conclusion.

Do not report:

- a shell that branches on a conclusion the core has already named, such as `RefundRequired` or `NothingToRefund`, to choose which effect to run. A conclusion says what to do next; an entity's state, such as `Canceled`, does not
- a read-only path that has no business rule, or a query that selects by ID, state, or period without deciding what is allowed. A search condition with a business name, such as "overdue", is a rule: define it in the core and pass the resulting values to the query
- a missing layer or package. Extracting one pure function inside the change is enough

### When an effect sits between two decisions

Sometimes the order is decide, run something external, then record its result. Return the permission as a type, let the shell run the effect, and finish through that type:

```kotlin
class Cancellation private constructor(val orderId: OrderId) {
    companion object {
        fun of(order: Order.Placed, customer: Customer): Either<CancelError, Cancellation> = either {
            ensure(customer.id == order.customerId) { CancelError.NotOwner }
            Cancellation(order.id)
        }
    }
}

// shell
suspend fun cancel(order: Order.Placed, customer: Customer): Either<CancelError, Order.Canceled> = either {
    val cancellation = Cancellation.of(order, customer).bind()
    val stoppedAt = warehouse.stopShipment(order.id)
    Order.Canceled.from(cancellation, stoppedAt).also { orders.save(it) }
}
```

`Order.Canceled`, defined in section 2, can only be built from a `Cancellation`, and a `Cancellation` only by passing the check. The core stays free of `suspend`.

The alternative is a core function that takes the effect as a `suspend` parameter. It keeps the order inside one function, but the core now runs I/O and carries its failures. When writing, use the split. When reviewing, raise it as a design question, show the split, and ask why the order has to live in one function.

## 2. States and invariants in types

- Model states as a sealed hierarchy. Put an operation that is valid in one state only on that state's type. Shared properties and creation belong to the parent or its companion.
- A property that has meaning in only some states belongs to those states. A nullable or a flag on the parent that is "always null unless..." is the sign.
- The same goes for a function. A check on the parent that can be true for only one variant, or a parameter that only one variant reads, belongs on that variant.
- Before writing `raise` or `throw` in the `else` of a `when`, or in a branch that lists the impossible states by name, narrow the input: a sealed type, `NonEmptyList` / `NonEmptySet`, or a type that holds exactly one of two alternatives. A value that should never arrive is a type that says too much.
- Do not let a caller bypass validation. Check for public constructors, `copy` on a data class with a private constructor, `internal` constructors reached from the wrong module, and a second factory that skips the check. `@ConsistentCopyVisibility` on the class, or `-Xconsistent-data-class-copy-visibility` for the module, closes the `copy` hole.
- Replace a returned `Pair` with a named type when the two values belong together, such as a new state and the event that produced it. Then the next function can require the pair as a whole, and nobody can combine values from different transitions. Raise it once for the pattern, even if the codebase uses it throughout.
- Distinguish values that are easy to swap, such as two IDs, with separate types.

```kotlin
sealed interface Order {
    val id: OrderId

    data class Placed(override val id: OrderId, val customerId: CustomerId) : Order {
        fun ship(at: OffsetDateTime): Shipped = Shipped(id, at)
    }
    data class Shipped(override val id: OrderId, val shippedAt: OffsetDateTime) : Order

    @ConsistentCopyVisibility
    data class Canceled private constructor(override val id: OrderId, val stoppedAt: OffsetDateTime) : Order {
        companion object {
            fun from(cancellation: Cancellation, stoppedAt: OffsetDateTime): Canceled =
                Canceled(cancellation.orderId, stoppedAt)
        }
    }
}
```

An `internal` constructor would leave `Canceled` open to every caller in the same module. Restoring from storage goes through the same validating factory as creating a new value. Do not add an `of` or `restore` that skips the check: with two ways in, a value that fails validation can enter the core. A state reached only by a transition, such as `Canceled`, has no stored `Cancellation` to rebuild from, so its factory for stored values runs the checks itself.

Do not split a type per state when no operation or property differs between the states. An enum is enough.

## 3. Failures

Ask first: **does the specification say what happens in this case?**

| Failure | Representation |
| --- | --- |
| Part of the specification: an input can arrive and the business rejects it, or the caller must branch on it | A value: `Either.Left`, or the codebase's own result type |
| Outside the specification: a bug, a broken contract, an outage | An exception that reaches the outermost handler |
| Stored data that the factory rejects | A value, returned by the same factory. The repository returns it as its own error |
| An ID in an invalid format | An exception, for example from `require`, is fine. When a client sent the ID, the adapter turns the failure into a client error |

In a codebase that uses `Either`, creating a value object or an entity returns `Either` when it can fail. The last row is the exception. In a codebase without `Either`, judge by the same question and use the means it already has. Do not propose adding Arrow.

### Wrapping exceptions

Wrapping a throwing call in `Either.catch` is fine when all of these hold:

- the failure is part of the specification
- the block holds only the one call that throws, usually a library or a driver at the boundary
- only the intended exception becomes a `Left`. Arrow's `Either.catchOrThrow<E, A>` does this

Report a wrap that is wider. It turns unrelated causes, such as a missing path variable, into the same error. Also report:

- turning an exception into `null` or a default, which loses the reason
- `runCatching` around `suspend` calls. It also catches `CancellationException` and breaks cancellation
- wrapping your own domain or use case function that throws. Change that function to return the failure instead. A driver, which throws on I/O trouble, and an ID factory are not covered: the boundary that calls them may wrap them under the conditions above
- a `catch` that adds nothing before the outer handler would have dealt with it

One exception: when new code runs beside existing behavior that must not stop, such as an added check in a batch, a broad `try` / `catch` is acceptable. It must log the failure, rethrow `CancellationException` in a coroutine, and say why in a comment.

When a change alters how exceptions are handled, judge each source separately. Do not wrap them all mechanically.

### Composing

- Return `Either` only when a `Left` exists. A save that has no specified failure returns `Unit`.
- Compose with `either { }` and `bind()`. A `getOrElse` in the middle of a flow hides which failure was replaced. Handle the specific `Left` where the fallback is a rule, and give that rule a name.
- Avoid styles the team does not use, such as `context(_: Raise<E>)`, unless the codebase already has them.
- *(prefer)* When a type or function compares two sides, put the abnormal side on the left.

### Null

Check for null where the value becomes null. A path variable is checked in the controller, not by catching the failure of the parser it is passed to.

## 4. Keep type information

- *(prefer)* An error or intermediate type inferred as `Any` means two unrelated types met. Convert each to one type with `mapLeft` or `withError` before combining them.
- *(prefer)* Write checks so that smart casts and contracts work: `ensureNotNull`, `requireNotNull`, `is` on a stable value. Avoid `!!` and unchecked casts.
- When a decision branches on your own sealed type or enum, handle every case explicitly. An `else` hides a case added later. An `else` is fine for a type you do not control, or when only one case matters and a new one could not change that.
- *(prefer)* Write `TODO("reason")` for a branch that is not implemented yet. A plausible default looks finished.
- Do not check again what the type already guarantees. A second check makes the reader doubt the first. A query's `WHERE` clause is not such a guarantee: a business condition stays in the core even when the query also narrows the rows.

## 5. Immutability and collections

- Default to `val`, immutable data classes, and `copy`. Accept `var` or mutable state for Java interop, for a cache whose value is replaced, and for a measured hot path that stays local to one function.
- `List` is read-only, not immutable. Watch for a mutable list that escapes through a `List` type.
- *(prefer)* Use `fold`, `map`, and `groupBy` rather than filling a mutable collection or `buildMap`, as long as the result is easier to read.
- *(prefer)* `associateBy` silently keeps the last value for a duplicate key. If the key is meant to be unique, fail on a duplicate.
- To compare two collections, match them by key once and handle left only, right only, and both. Two loops that search each other miss cases. Arrow's `align` on two `Map`s returns this as `Ior`. On two lists it pairs by position, so build the maps first.

## 6. Abstraction and placement

- Do not add an interface without a reason for polymorphism. To pass configuration, inject a data class that holds the values. An interface that keeps I/O out of the core has a reason.
- *(prefer)* A helper used by one function is a local function or a file-private function, not a private method of the class.
- *(prefer)* Behavior decided by one entity's state alone is a method of that entity, not of a service.
- Do not generalize for a second case that does not exist yet.

## 7. Signatures, names, and comments

- *(prefer)* Behavior that matters to the caller appears in the signature, type, or annotation. A function that changes what it puts in the coroutine context depending on an argument hides that. Give it a separate name, or make the caller pass the value.
- *(prefer)* Wrap secrets in a type whose `toString` does not print the content. Check logs, exceptions, and serialization as well.
- When a type cannot express a distinction, let the name carry it even if it becomes long: `latestActivity` rather than `activity`.
- A comment that explains what a name or type could say is a design finding. A comment that states an external constraint is not.
- Core names and comments use the words of the domain. "Table", "row", or "not fetched by the query" in the core shows that an outside concern has leaked in.

## 8. Tests that reveal design

- A core test that needs mocks or `runTest` points to an effect in the core. Report the effect, not the test.
- Logic with a clear property, such as a round trip, an order that must hold, or agreement between two implementations, suits a property-based test. Suggest one when the input space is wide and examples cover little of it.
- A test that only confirms this change happened, and protects no behavior later, should go or be merged into an existing test.
- When writing tests, unwrap with an assertion (`shouldBeRight()`, `shouldNotBeNull()`) rather than `getOrNull()!!`, so that a failure explains itself. Do not report this in a review.
