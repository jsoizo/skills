# Setup pstack (OpenCode)

Configure which OpenCode models pstack uses for each role and at what reasoning
budget. In OpenCode, model choices are stored in
`{{PSTACK_DIR}}/models.json` and enforced by generated role subagents
`{{CONFIG_DIR}}/agents/pstack-role-*.md`. Do not write
`~/.cursor/rules/pstack-models.mdc`.

OpenCode model references look like `provider/model#variant` (or
`provider/model` when the model has no variant). `inherit-parent` and `auto` are
always valid aliases for the parent session model. Never write Cursor model
slugs such as `claude-opus-5-5-xhigh-fast`.

## Steps

### 1. Detect available models and load current state

Run the installed helper:

```sh
node "{{PSTACK_DIR}}/tool/apply-models.mjs" detect
```

It reports the OpenCode model providers and which available models match the
pstack default families. When you need to inspect another model or its variants,
run:

```sh
node "{{PSTACK_DIR}}/tool/apply-models.mjs" list --search <text>
```

Check whether `{{PSTACK_DIR}}/models.json` exists. If it does, read it and treat
its `budget` line and role values as the current choices. Otherwise there is no
current config and every role inherits the parent model until setup is applied.

### 2. Ask for a budget

Prefer the OpenCode `question` tool over free text. Offer these three options
with these exact labels, and name the current budget when `models.json` records
one. With no config, say that `large` matches the skill defaults.

- `large — xhigh reasoning`
- `medium — high reasoning`
- `small — medium reasoning`

### 3. Build the role mapping and confirm

For a fresh setup or a budget change, run:

```sh
node "{{PSTACK_DIR}}/tool/apply-models.mjs" defaults --budget <large|medium|small>
```

This prints a proposed `models.json` mapping every role to detected OpenCode
model references. When `models.json` exists, it keeps roles that differ from the
old budget's defaults and recomputes unmodified roles for the new budget. Report
any warnings it prints. Show every role with its mapped model or model list,
marking any `inherit-parent` fallback that has no detected model as needing a
choice.

Ask whether to accept the mapping as-is or change specific roles. Offer the
detected OpenCode models at variants up to `xhigh` plus `inherit-parent` and
`auto` (both mean the role runs on the parent session model) as the options. For
panel roles (`arena runners`, `interrogate reviewers`) the value is a list and
each entry generates one role subagent seat, so list length sets the fan-out.
`arena cross-judge pool` is also a list, but Arena spawns one judge seat; it
tries values in list order and should pick a different model vendor from the
parent. `inherit-parent` and `auto` never judge well for cross-judging. `swarm
workers` is the default model for every worker unless a race assigns another
model per arm.

When the user accepts the defaults as-is, no manual file edit is needed; go to
step 4 and apply with `--budget`. If the user changes any role, use the detected
references from `list --search` to build a complete `models.json` matching the
shape printed by `defaults`, and write it to `{{PSTACK_DIR}}/models.json` with
the write tool. Re-read the file and check that every role list is non-empty.

### 4. Validate and apply

Apply the accepted defaults directly:

```sh
node "{{PSTACK_DIR}}/tool/apply-models.mjs" apply --budget <large|medium|small>
```

Or, after writing a customized `models.json`, apply the file:

```sh
node "{{PSTACK_DIR}}/tool/apply-models.mjs" apply
```

The helper validates every real model reference and variant against the detected
OpenCode models, writes the canonical `models.json`, generates the role agents
under `{{CONFIG_DIR}}/agents/pstack-role-*.md`, writes
`{{PSTACK_DIR}}/pstack-models.md`, and updates `{{PSTACK_DIR}}/manifest.json`.
If a chosen model or variant is unavailable, stop and ask the user to choose
again. Every real reference must be detected and no role may run above `xhigh`.

### 5. Confirm

Tell the user the OpenCode model configuration was written, that the generated
role subagents use it, and that it applies to new sessions. Re-running
`/setup-pstack` updates it. Mention that `inherit-parent` or `auto` roles stay on
whichever model the parent session uses.

### 6. Offer a verification skill (optional)

Check whether the project has a way to drive the real app for proof (a
`verify-*` skill, or an existing harness). If not, offer once: "want a
project-local verification skill, so agents can drive the app the way a user
does and prove changes work? I can generate one with /create-verification-skill."
On yes, read and follow `{{SKILLS_DIR}}/create-verification-skill/SKILL.md`. On
no, move on without pushing.

### 7. Offer a formal verification skill (optional)

Check whether the project already has a formal verification skill (a project
skill that runs a model checker, a proof, or another verifier against the code).
If not, offer once: "want a formal verification skill, so agents can prove a key
property of your code holds in every case in scope, not only the cases tests
reach? I can generate one with /create-formal-verification-skill." On yes, read
and follow `{{SKILLS_DIR}}/create-formal-verification-skill/SKILL.md`. On no,
move on without pushing.
