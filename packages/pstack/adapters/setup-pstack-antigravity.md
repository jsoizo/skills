# Setup pstack (Antigravity)

Configure which Antigravity models pstack uses per role. In Antigravity, store
role choices in `{{MODELS_FILE}}` (outside the managed plugin directory so
plugin reinstalls preserve them). Do not modify `~/.cursor/rules/pstack-models.mdc`.

Never write Cursor model slugs such as `claude-opus-5-5-xhigh-fast`,
`claude-fable-5-2-high`, or `gemini-4-neon-xhigh`.

## Steps

### 1. Detect available models

Run `agy models` and check the `Model` enum values in the live `invoke_subagent`
tool declaration. Prefer exact display names or tier aliases accepted by
`invoke_subagent` (`inherit`, `flash_lite`, `flash`, `pro`). If no model list is
available, use `inherit`.

### 2. Load current state

If `{{MODELS_FILE}}` exists, read it and treat its recorded budget and role
values as the current choices. Otherwise every role defaults to `inherit`.

### 3. Ask for budget and per-role mapping

Use `ask_question` to ask whether to:

- keep `inherit` for all roles (recommended when all work should use the parent
  session model), or
- choose explicit Antigravity models per role (for example `pro` / `flash` /
  `flash_lite` or exact display names from `agy models`).

Note explicitly when all available models come from one vendor: `arena` and
`interrogate` panels cannot provide cross-vendor review in that case.

### 4. Write `{{MODELS_FILE}}`

Write `{{MODELS_FILE}}` with the chosen values:

```markdown
# pstack model configuration for Antigravity
# Valid values: inherit, flash_lite, flash, pro, or exact display names from `invoke_subagent` / `agy models`.
feature, refactoring: inherit
bug-fix: inherit
perf-issue: inherit
hillclimb: inherit
judgment and prose: inherit
arena runners: inherit
arena cross-judge pool: inherit
swarm workers: inherit
interrogate reviewers: inherit
```

Replace `inherit` only with confirmed values from step 1.

### 5. Confirm

Report that `{{MODELS_FILE}}` was written and remind the user that re-running
`setup-pstack` updates it.
