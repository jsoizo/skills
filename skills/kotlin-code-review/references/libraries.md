# Libraries

Read together with [principles.md](principles.md). The caller is someone you cannot ask, so the public API is the product.

This file is for code released to other repositories. For a shared module whose callers all live in the same repository, use [applications.md](applications.md); you can change those callers together.

First check whether the module has been released: tags, the changelog, the published version, or a committed ABI dump. Before the first release, do not raise compatibility; propose the correct shape instead. If you cannot tell, state the consequence conditionally ("if 2.0.0 is published, ...") and list it under what you could not check. After a release, compare with the last released version, not with the base branch: an API that was added and changed between two releases breaks nobody.

Pure transformations leave few effects to trace. When reviewing, instead of step 5 in the skill, take each public function the change adds or alters and follow its input, configuration, failures, and compatibility.

## 1. Pure core, I/O at the edge

- The core transforms values and performs no I/O. Files, streams, and character encodings are added from outside, for example as extension functions.
- In a multiplatform library, common public API works on every target. A declaration that throws on one target belongs in the source set of the targets that support it.
- A lazy result such as `Sequence` defers failures and keeps the source in use until it is consumed. Check that the name and documentation say so, and that a closed resource cannot be read later.

## 2. Dependencies

- Each dependency is passed on to every caller. Prefer the standard library when it is enough.
- A dependency type in a public signature ties the caller to that dependency. Check `api` against `implementation`.
- Do not require Arrow, a coroutine library, or a logging framework for a feature that does not need it. Put integrations in a separate module.

## 3. Public API

- Expose the minimum. `internal` can become public later; the reverse breaks callers.
- State how each function fails: which exception, or which result type. Follow what the library already does. The KDoc of a public API is part of the contract, so review it here even though comment cleanup belongs elsewhere.
- A copy of an existing function that differs only in a type's nullability or element type can often be one generic or covariant function. Check first that the shared version compiles and what it changes for existing callers.
- A setting that only some functions read is silently ignored by the rest. Consider a parameter on the functions that use it. If those functions are already released, add an overload, because a new parameter breaks existing binaries (section 4).
- Validate configuration when it is created, not at first use.
- Prefer few functions with one clear meaning each. Reading to the end and reading lazily are different operations and need different names.

## 4. Compatibility

- Adding a property to a public data class changes its constructor, `copy`, and, unless it is last, `componentN`. A default value keeps most source code compiling but not existing binaries.
- Adding a parameter to a public function breaks existing binaries as well, even with a default value. Add an overload instead.
- Adding a subtype to a public sealed type, or an entry to an enum, breaks callers with an exhaustive `when`.
- Changing a default value changes behavior without a compile error.
- If the project checks its ABI, the dump file is part of the change. An unexplained diff in it is a finding.
- To keep old binaries working, leave the old signature with `@Deprecated(level = DeprecationLevel.HIDDEN)`. Keep its default values too, or callers that omitted an argument still break. For a data class, that means both the old constructor and the old `copy`. Whether to keep it or accept the break is a design question.

## 5. Performance and tests

- Ask for a measurement before accepting complexity added for speed, and before proposing a redesign for speed. When a feature adds work to an existing path that does not use it, ask as a design question whether it was measured.
- Parsers, encoders, and other pure transformations suit property-based tests. Check that the generator produces the characters and sizes that matter; uniform random input rarely hits delimiters or escapes.
