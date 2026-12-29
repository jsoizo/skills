# pstack in Antigravity

pstack skills were written with Cursor names. Read this file before following any
Cursor-specific tool, subagent, slash-command, model, or path instruction in a
pstack skill. If an Antigravity tool has no row here, drop the field and say so.
Never pass a Cursor-only field or model slug to Antigravity.

Installed locations for this Antigravity plugin:

- Antigravity config root: `{{CONFIG_DIR}}`
- pstack plugin root: `{{PLUGIN_DIR}}`
- pstack adapter root: `{{PSTACK_DIR}}`
- installed pstack skills: `{{SKILLS_DIR}}`
- official pstack upstream docs: `{{UPSTREAM_DIR}}`
- user model overrides (optional): `{{MODELS_FILE}}`

## Tools

| Cursor | Antigravity |
| --- | --- |
| `Task` | `invoke_subagent` with `TypeName`, `Role` (2-5 word job title), `Prompt`, optional `Model`, and optional `Workspace`. Subagents run in the background and wake the parent when they send a message. |
| `AskQuestion` | `ask_question` for multiple-choice decisions (call it directly without lead-in prose ending in a colon). Do not block on reversible work; follow the skill's autonomy rule. |
| Open a todolist, or copy steps into the todolist tool | `update_steps` with a full list of 3-12 ordered steps (`pending`, `in_progress`, `done`, `skipped`, `failed`). |
| Run another pstack skill (`/name` or "the **name** skill") | Call `read_file` on `{{SKILLS_DIR}}/<name>/SKILL.md` in full and follow it. Supporting files are relative to that skill directory. When telling the user to invoke a skill, write `/<name>` or name the skill directly. |
| `Grep`, `Glob` | `run_command` with `rg` or `find`. |
| Read / edit / write files | `read_file`, `edit_file`, and `write_file`. |
| Web search | `search_web`. |
| Wait / polling timer / recurring check | `schedule` (`DurationSeconds` or `CronExpression`). Never use shell `sleep` as a timer. |

## Subagents

Antigravity subagents run in separate conversations in the background and report
back to the parent automatically via messaging. Do not poll in a loop.

| Cursor | Antigravity |
| --- | --- |
| `subagent_type: poteto-agent` | `invoke_subagent` with `TypeName: "poteto-agent"`. This is the delegate for playbook steps. Do not spawn it to run `poteto-mode` itself. |
| `subagent_type: comment-sicko` | `invoke_subagent` with `TypeName: "comment-sicko"`. Treat it as read-only: instruct it never to edit or write files, and confirm `git status` is unchanged afterward. |
| `subagent_type: generalPurpose` | `invoke_subagent` with `TypeName: "self"` (full tools) or `"research"` (read-only sandbox, no network). |
| `readonly: true` | Use `TypeName: "research"` (or `"comment-sicko"` for comment review). If a write-capable agent is used, instruct it not to edit files and check `git status` afterward. |
| `readonly: false` | `TypeName: "self"`, or `"poteto-agent"` for code delegates. |
| `environment: "cloud"` | Degraded in Antigravity. `Workspace: "branch"` or `"share"` creates an isolated local workspace, not a Cursor cloud VM or dashboard. Use it only when local isolation meets the skill's intent. If a step needs Cursor's cloud service itself, skip it with `Skipped in Antigravity: <step>. <reason>.` and continue. |
| `environment: "local"` | Omit `Workspace` (defaults to `"inherit"`). |
| `cloud_base_branch: <branch>` | Tell the worker to check out `<branch>` first. |
| `run_in_background: true` | Omit. `invoke_subagent` always runs in the background. |
| `resume` | Call `send_message` with `Recipient` set to the child's `conversationId`. Spawn a fresh `invoke_subagent` when state transfer is cheap, per the skill's fresh-subagents rule. |
| `file_attachments` | List absolute file paths in `Prompt`. |

Every `poteto-agent` kickoff must start with:
`Read {{SKILLS_DIR}}/poteto-mode/worker.md before anything else.`
Include the absolute path to `{{SKILLS_DIR}}/poteto-mode/SKILL.md` and tell the
delegate to read `{{PSTACK_DIR}}/antigravity-tools.md` before doing work.

If the `poteto-agent` or `comment-sicko` subagent type is not registered in the
current runtime session, register it with `define_subagent` using the body of
`{{PLUGIN_DIR}}/agents/<name>.md`, or fall back to `self` / `research` with
that prompt included inline.

Note on `swarm`: Antigravity has a native `swarm` tool, but only call it when
the user explicitly invoked `/swarm`, the `swarm` skill explicitly instructs
it, or a swarm is already active. Otherwise use `invoke_subagent`.

### Subagent models and reasoning effort

Ignore `~/.cursor/rules/pstack-models.mdc` in Antigravity (even if a shared
`AGENTS.md` rule mentions it). Never pass Cursor model slugs such as
`claude-opus-5-5-xhigh-fast`, `claude-fable-5-2-high`, or `gemini-4-neon-xhigh`
to `invoke_subagent`.

1. If `{{MODELS_FILE}}` exists, read it and follow its per-role `Model` values.
2. Otherwise pass `Model: "inherit"` (or omit `Model`) so subagents run on the
   parent session model.
3. Valid values for `invoke_subagent`'s `Model` field are the ones listed in
   the live tool schema (`inherit`, `flash_lite`, `flash`, `pro`, or exact model
   display names available in the session / `agy models`).
4. For `arena` and `interrogate` panels, if the available models come from a
   single vendor or resolve to the same model, say explicitly that cross-vendor
   or multi-model coverage is reduced instead of pretending the seats differ.

For `setup-pstack`, follow `{{SKILLS_DIR}}/setup-pstack/SKILL.md`. It writes
`{{MODELS_FILE}}` and never modifies `~/.cursor/rules/pstack-models.mdc`.

## Paths

| Cursor | Antigravity |
| --- | --- |
| `.cursor/skills/`, `~/.cursor/skills/` | Workspace `.agents/skills/` or global `{{CONFIG_DIR}}/skills/`. Installed pstack skills live in `{{SKILLS_DIR}}/`. |
| `.cursor/rules/*.mdc`, always-applied rules | `AGENTS.md` or `GEMINI.md`. Do not create `.cursor/rules/` files. |
| `~/.cursor/plugins/`, `.cursor-plugin/plugin.json` | Installed pstack lives at `{{PLUGIN_DIR}}`. Never search `~/.cursor/plugins/`. |
| `https://github.com/cursor/plugins/blob/main/pstack/<path>` | Read `{{UPSTREAM_DIR}}/<path>` when it exists. Never fetch it from the network just to read local skill docs. Give the user the URL when they need a link. |
| Transcripts in `~/.cursor/projects/<slug>/agent-transcripts/` | Unavailable in Antigravity. Skills that mine Cursor transcripts (`recall`, `automate-me`, `correct`) are degraded: use current session context or ask the user, and say Cursor transcript mining is unavailable. Do not read Cursor transcript paths. |
| `.cursor/worktrees/<repo>/<name>` | Use the actual worktree path (`git worktree`) or `Workspace: "branch"` / `"share"`. Do not assume a `.cursor` path. |

## Cursor-only features

When a step needs a Cursor-only feature, write one line in the reply,
`Skipped in Antigravity: <step>. <reason>.`, then continue to the next step. Do
not stop, ask, or retry. When a later step needs the skipped result, leave a
placeholder and name it.

| Cursor | Antigravity |
| --- | --- |
| Cursor Automations: routines, `update_state` routine calls, `api2.cursor.sh/automations` webhooks, routine wakes, `SendToUser` secret requests | Skip with the line. |
| Bugbot | Bugbot comments on a GitHub PR are ordinary review threads. Triage them with the forge command the step gives. Skip a step that starts, waits for, or configures Bugbot when the PR has no Bugbot check or comment. |
| Cursor cloud agents | Degraded as in Subagents. Skip a step that needs the cloud agent's dashboard, machine, or isolation itself. |
| A built-in PR tool | Use the forge command the step gives, such as `gh pr create`. That is not a skip, so write no line. |
| `/loop` | No exact equivalent. Use the skill's autonomous/run-until-done rules directly; do not claim a loop was scheduled if it was not. |
| `cursor-team-kit` skills (`/deslop`, `control-ui`, `control-cli`) | `deslop` is not bundled in this plugin to avoid colliding with a global `deslop` skill (for example `~/.agents/skills/deslop/SKILL.md`). Use the installed `deslop` skill if present; otherwise skip it with the skip line. `control-ui` and `control-cli` are not bundled; skip them with the skip line and report it. |

## Feature status in this adapter

See `{{PSTACK_DIR}}/FEATURE-MATRIX.md` for the full capability matrix.
