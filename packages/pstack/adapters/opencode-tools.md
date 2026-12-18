# pstack in OpenCode

pstack skills were written with Cursor names. Read this file before following any
Cursor-specific tool, subagent, slash-command, model, or path instruction in a
pstack skill. If an OpenCode tool has no row here, drop the field and say so.
Never pass a Cursor-only field or model slug to OpenCode.

Installed locations for this OpenCode config root:

- pstack adapter root: `{{PSTACK_DIR}}`
- installed pstack skills: `{{SKILLS_DIR}}`
- official pstack upstream docs: `{{UPSTREAM_DIR}}`

## Tools

| Cursor | OpenCode |
| --- | --- |
| `Task` | The `subagent` tool. Supply the agent, a short description, and a complete prompt. Subagents always run in the background; the parent receives a report when they go idle. |
| `AskQuestion` | The `question` tool when interactive. If `question` is unavailable or the session is non-interactive, ask in plain text. Do not block on reversible work; follow the skill's autonomy rule. |
| Open a todolist, or copy steps into the todolist tool | Use `todowrite` only when the `experimental.todo` feature is enabled and the tool exists. Otherwise keep the checklist in the reply and update it at each phase. |
| Run another pstack skill (`/name` or "the **name** skill") | Read `{{SKILLS_DIR}}/<name>/SKILL.md` in full and follow it. Supporting files are relative to that skill directory. A `/name` inside skill instructions is not an OpenCode slash command; do not try to execute it as one. When you tell the user to invoke a skill, write `/<name>`. |
| `Grep`, `Glob` | OpenCode `grep` and `glob` when present; otherwise `shell` with `rg` or `find`. |
| Read / edit / write files | OpenCode `read`, `edit`, and `write` (or `patch` when offered). |

User-invocable pstack skills also have generated OpenCode commands under
`{{CONFIG_DIR}}/commands/<name>.md`. Those commands are entry points for the
user; the model does not run another command by writing `/name`.

## Subagents

OpenCode subagents run in fresh child sessions and always run in the background.
The `subagent` tool returns a session ID immediately. The parent receives a
`<subagent>` message when the child goes idle, and again after later work.

| Cursor | OpenCode |
| --- | --- |
| `subagent_type: poteto-agent` | Use the `subagent` tool with agent `poteto-agent`. This is the delegate for playbook steps. Do not spawn it to run `poteto-mode` itself. |
| `subagent_type: comment-sicko` | Use the `subagent` tool with agent `comment-sicko`. It is read-only: deny edits in its agent config and ask the parent to confirm the worktree is unchanged. |
| `subagent_type: generalPurpose` | Use the `subagent` tool with the built-in `general` agent. |
| `readonly: true` | For `comment-sicko`, use that agent. Otherwise use the built-in `explore` agent when available, or a brief that says "do not edit files" with `general`, and check `git status` afterward. |
| `readonly: false` | `general`, or `poteto-agent` for code delegates. |
| `environment: "cloud"` | Degraded in OpenCode. A local fresh subagent is not a Cursor cloud agent. Use a local subagent or an OpenCode worktree only when local work meets the skill's intent. If a step needs Cursor's cloud dashboard, machine, or isolation itself, skip the step with `Skipped in OpenCode: <step>. <reason>.` and continue. |
| `environment: "local"` | Omit. |
| `cloud_base_branch: <branch>` | If local work is used, tell the worker to check out `<branch>` first. |
| `run_in_background: true` | Omit. OpenCode subagents always run in the background. |
| `resume` | Pass the session ID returned by the `subagent` tool to continue that child conversation. Spawn a fresh child when state transfer is cheap, as the skill's fresh-subagents rule requires. |
| `file_attachments` | List the absolute file paths in the prompt. |

Every `poteto-agent` kickoff must include the absolute path to
`{{SKILLS_DIR}}/poteto-mode/SKILL.md` and start with the skill's worker rule.
The delegate must also read `{{PSTACK_DIR}}/opencode-tools.md` before doing work.

### Subagent models and reasoning effort

OpenCode's standard `subagent` tool has no per-call `model` or effort field.
Instead, `/setup-pstack` writes `{{PSTACK_DIR}}/models.json` and generates role
subagents named `pstack-role-<role>` (with `-1`, `-2`, ... suffixes for panel
seats). Each generated agent pins its `provider/model#variant` in its own agent
definition. The human-readable role map is `{{PSTACK_DIR}}/pstack-models.md`.

When a pstack skill asks for a role model, such as "using your configured
bug-fix model", "pick the arena runners line", or "read
`~/.cursor/rules/pstack-models.mdc`":

1. Read `{{PSTACK_DIR}}/pstack-models.md` and `{{PSTACK_DIR}}/models.json` when
   they exist.
2. For code, prose, and judgment roles (`feature, refactoring`, `bug-fix`,
   `perf-issue`, `hillclimb`, `judgment and prose`), use the listed
   `pstack-role-...` agent instead of `poteto-agent`. Those role agents carry
   the adapted `poteto-agent` prompt and pin the configured model. Keep all
   usual kickoff rules, including the `worker.md` first line and the absolute
   `poteto-mode/SKILL.md` path.
3. For `arena runners`, `arena cross-judge pool`, `swarm workers`, and
   `interrogate reviewers`, use the listed `pstack-role-...` seat agents in
   place of `generalPurpose`. Spawn one subagent per listed seat. For a model
   race, assign workers to different seat agents. For the arena cross-judge,
   spawn one seat whose model vendor differs from the parent when you know the
   parent model; `inherit-parent` and `auto` seats do not count as a cross-vendor
   judge. Use the real model seat in list order if you cannot tell the parent
   vendor, and say the vendor check did not run.
4. Do not pass `model` or effort to the `subagent` tool. Never pass a Cursor
   model slug such as `claude-opus-5-5-xhigh-fast`, `claude-fable-5-2-high`, or
   `gemini-4-neon-xhigh` to OpenCode. Ignore `~/.cursor/rules/pstack-models.mdc`.
5. If `models.json` or a role entry is missing, fall back to the base agent
   (`poteto-agent` for playbook delegates, `general` for generalPurpose) and
   inherit the parent session model. Say that the role model is not configured
   when it matters.
6. `comment-sicko` and any other agent without a generated role definition
   inherit the parent session model.
7. If all configured seats in a panel resolve to the same model, or a skill
   requires different vendors and the mapping cannot provide it, do not pretend
   the models differ. Tell the user the multi-model coverage is reduced.

For `setup-pstack`, follow `{{SKILLS_DIR}}/setup-pstack/SKILL.md`. It uses the
installed helper `{{PSTACK_DIR}}/tool/apply-models.mjs` to detect OpenCode
models, validate references and variants, write `models.json`, and generate the
role subagents. Do not write `~/.cursor/rules/pstack-models.mdc`.

## Paths

| Cursor | OpenCode |
| --- | --- |
| `.cursor/skills/`, `~/.cursor/skills/` | Project `.opencode/skills/` or global `~/.config/opencode/skills/`. For the global config used by this installation, use `{{CONFIG_DIR}}/skills/`. |
| `.cursor/rules/*.mdc`, always-applied rules | `AGENTS.md`, or the `instructions` array in `opencode.jsonc`. Do not create `.cursor/rules` files. |
| `~/.cursor/plugins/`, `.cursor-plugin/plugin.json` | Installed pstack lives under `{{PSTACK_DIR}}` and `{{SKILLS_DIR}}`. Never search `~/.cursor/plugins/`. |
| `https://github.com/cursor/plugins/blob/main/pstack/<path>` | Read `{{UPSTREAM_DIR}}/<path>` when it exists. Never fetch it from the network just to read local skill docs. Give the user the URL when they need a link. |
| Transcripts in `~/.cursor/projects/<slug>/agent-transcripts/` | Not available in this OpenCode adapter. Skills that mine Cursor transcripts (`recall`, `automate-me`, `correct`) are degraded: use current session context or ask the user, and say that OpenCode transcript mining is unavailable. Do not read Cursor transcript paths. |
| `.cursor/worktrees/<repo>/<name>` | Use the actual worktree returned by OpenCode's worktree tools or the current checkout. Do not assume a `.cursor` path. |

## Cursor-only features

When a step needs a Cursor-only feature, write one line in the reply,
`Skipped in OpenCode: <step>. <reason>.`, then continue to the next step. Do not
stop, ask, or retry. When a later step needs the skipped result, leave a
placeholder and name it.

| Cursor | OpenCode |
| --- | --- |
| Cursor Automations: routines, `update_state` routine calls, `api2.cursor.sh/automations` webhooks, routine wakes, `SendToUser` secret requests | Skip with the line. |
| Bugbot | Bugbot comments on a GitHub PR are ordinary review threads. Triage them with the forge command the step gives. Skip a step that starts, waits for, or configures Bugbot when the PR has no Bugbot check or comment. |
| Cursor cloud agents | Degraded as in Subagents. Skip a step that needs the cloud agent's dashboard, machine, or isolation itself. |
| A built-in PR tool | Use the forge command the step gives, such as `gh pr create`. That is not a skip, so write no line. |
| `/loop` | No exact OpenCode equivalent. Use the skill's autonomous/run-until-done rules directly; do not claim a loop was scheduled if it was not. |
| `cursor-team-kit` skills (`/deslop`, `control-ui`, `control-cli`) | `deslop` is installed from the official `cursor-team-kit` plugin; read `{{SKILLS_DIR}}/deslop/SKILL.md` and follow it. `control-ui` and `control-cli` are still not bundled; skip them with the skip line and report it. |

## Feature status in this adapter

This is a Phase 1 adapter generated from official pstack. The full capability
matrix is in `{{PSTACK_DIR}}/FEATURE-MATRIX.md`. In short:

- Supported: skills, generated commands, playbooks, references, scripts, read-only
  and code subagents on the parent model, feature branches, PR commands via `gh`.
- Degraded: per-role/effort models, multi-model panels, `AskQuestion` without
  interactive forms, todolist without `experimental.todo`, transcript mining,
  Cursor cloud agents.
- Unsupported / skipped: Cursor Automations, Bugbot-specific steps, Cursor-only
  plugins not bundled with pstack.
