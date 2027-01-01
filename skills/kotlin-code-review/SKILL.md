---
name: kotlin-code-review
description: Review Kotlin changes for design, with Functional Core, Imperative Shell as the governing principle - business decisions mixed with I/O, states and invariants the types fail to express, Either versus exceptions, leaked domain logic, aggregate and upstream boundaries, needless abstraction, and library API design. Use when asked to review Kotlin code, a branch, a commit, or a PR that contains Kotlin, or to judge a Kotlin design. Reports findings in the conversation and does not edit code.
---

# Kotlin Code Review

Judge whether the change keeps decisions pure, makes wrong states hard to write, and puts each rule where the next reader will look for it. Formatting, lint, and generic bug hunting are not the goal, but report a real bug you come across.

## Governing principle

**Functional Core, Imperative Shell.** Business decisions are pure functions over immutable values. I/O, time, randomness, and framework code stay in a shell that reads, calls the core, and writes the result. This holds in every codebase, with or without layers. The other rules serve it.

Every other mechanism is a means. Before asking for a type, a layer, or an interface, name what it protects in this change. If you cannot, do not ask for it.

## Workflow

1. **Fix the scope.** Use the diff, commit, branch, or PR the user named. Otherwise review the branch against its base plus staged, unstaged, and untracked Kotlin files. State the comparison you used. Stay read-only: do not edit, commit, or post comments.
2. **Read the repository's own rules.** Look for `AGENTS.md` / `CLAUDE.md`, READMEs in and above the changed packages, ADRs, architecture tests (Konsist, ArchUnit), and detekt configuration. They take precedence over this skill. If a rule permits I/O in the core, raise it as a design question instead of a violation. Do the same when the repository's rules contradict each other, and name the document that looks outdated. Skip anything the compiler, linter, or architecture tests already reject.
3. **Load the matching references.**
   - Always: [references/principles.md](references/principles.md)
   - Business application (server, batch, CLI with business rules): [references/applications.md](references/applications.md)
   - Library or module released to other repositories: [references/libraries.md](references/libraries.md). A shared module used only inside its own repository follows the application reference
4. **Read beyond the hunks.** Read each changed function in full, its callers, and the types it passes and returns. When the diff is too large for that, read the core first, then the paths that write or call outside, then the rest, and report what you did not read. Most design problems show up between files: a rule decided in two places, a value checked twice, an error nobody handles.
5. **Trace one path per behavior.** Follow it from entry point to persistence and mark each step as a decision or an effect. A decision in the shell or an effect in the core is your first candidate. Then apply the remaining rules.
6. **Try to refute each candidate.** Check the callers, and look for a reason in a comment, ADR, or commit message. A documented decision or an accepted risk refutes a candidate if its reason still holds. "The codebase already does it this way" is not a reason, and neither is a TODO. Name the input or the future change that goes wrong. Confirm that your alternative fits the codebase and the size of the change. Drop what does not survive, and downgrade what depends on facts you cannot see.
7. **Report.**

## Severity

| Level | Use for |
| --- | --- |
| Must fix | A business decision that the change adds to or moves into the shell, or an effect that it adds to the core, even if today's result is correct. An invariant that code outside the core can bypass, when the bypass lets a broken value be stored, charged, or sent; otherwise it is a suggestion. A specified failure that is lost, or an unspecified one that is hidden. A wrong result. Name the case that goes wrong, now or after a later change. Today's callers do not have to trigger it. |
| Suggestion | The code is correct, and a clearer type, a clearer name, or a better placement within the core would make a specific later mistake less likely. |
| Design question | The answer depends on the business or on a team decision: aggregate boundaries, whether a failure is part of the specification, a core function that receives an effect as a `suspend` parameter. Ask one answerable question and give your preferred option with its cost. |

Do not promote a design question to must fix because you hold a strong opinion. Do not soften a must fix because the surrounding code does the same thing.

- **Items marked *(prefer)* in the references:** a suggestion at most, raised once per pattern, unless the change already gives a wrong result or leaks a secret because of it.
- **Behavior-preserving refactoring:** a rule or flaw that the change rewrites, or moves to another layer or type, belongs to the change. Report it, and suggest a separate commit when the fix alters behavior. Code moved without edits within the same layer goes under existing problems, unless the change lets new callers reach the flaw.
- **Code that will be deleted soon**, such as a migration path: ask for the smallest fix that keeps the decision pure, and nothing more.
- **Wrong result under a non-default setting:** must fix when the code claims to support that setting. For an unsupported combination or a limit of the format, suggest documenting or testing it, unless data is lost without notice in normal use.
- **Documentation the change made stale:** attach it to the related finding, or list it as a suggestion.

## Report format

Write in the user's language. Keep identifiers and quoted code as they are.

- Start with the overall judgment in one or two sentences.
- List findings by severity. For each one give the location as `path:line`, what is wrong, the case that goes wrong, and the proposed shape. Add a short snippet when the shape is not obvious from prose.
- Merge findings that share a cause. One misplaced rule seen in four files is one finding.
- List existing problems separately and briefly, and only when the change spreads them or cannot be understood without them.
- If nothing survived step 6, say so. Do not fill the report with praise or minor remarks.
- Say what you could not check, such as a specification you did not have.

## Boundaries with other skills

Look at comments and tests only where they reveal a design problem, as described in the references. Leave comment cleanup and general test pruning to dedicated skills such as `deslop` and `test-audit` when they are available.
