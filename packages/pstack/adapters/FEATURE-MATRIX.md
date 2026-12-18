# pstack on OpenCode: feature matrix

This matrix describes the Phase 1 OpenCode adapter generated from the official
pstack tree in `vendor/pstack`.

| Area | Status | Notes |
| --- | --- | --- |
| Skills, playbooks, references, scripts | Supported | All official pstack skills are installed under `{{SKILLS_DIR}}/`. Skills keep their original content plus an adapter note. |
| User entry-point commands | Supported | Non-principle skills get a command under `{{CONFIG_DIR}}/commands/<name>.md`. |
| `poteto-mode` in the current chat | Supported | Run it in the current session, never as a `poteto-agent` runner. |
| Code delegate `poteto-agent` | Supported | Installed as an OpenCode subagent (`mode: subagent`) and inherits the parent model. |
| Read-only `comment-sicko` | Supported | Installed as an OpenCode subagent with edits denied. |
| Background subagents | Supported | OpenCode subagents always run in the background and report back to the parent. |
| Subagent continuation | Supported | Reuse the child session ID returned by the `subagent` tool when the skill requires continuation. |
| Role-specific models and reasoning effort | Supported when configured | `/setup-pstack` writes `pstack/models.json` and generates `pstack-role-*` subagents that pin OpenCode `provider/model#variant`. Unconfigured roles inherit the parent model; Cursor model slugs are never sent. |
| Multi-model `arena` / `interrogate` panels | Supported when seats resolve to distinct models | Each configured role entry generates a separate seat agent. Degraded with a clear notice if every seat resolves to the same model/vendor or a skill requires an unavailable vendor split. |
| `setup-pstack` model rule | Supported | Detects OpenCode models and variants, validates role mappings, writes `pstack/models.json` and `pstack/pstack-models.md`, generates role subagents, and updates the manifest. Does not write `~/.cursor/rules/pstack-models.mdc`. |
| `AskQuestion` | Degraded | Uses OpenCode `question` when available; otherwise falls back to plain text. |
| Todolists | Degraded | Uses `todowrite` when `experimental.todo` is enabled; otherwise keeps a checklist in the reply. |
| Transcript mining (`recall`, `automate-me`, `correct`) | Degraded | Cursor transcript paths are unavailable; use current session context or ask the user. |
| Cursor cloud agents | Degraded / skipped | Local subagents or worktrees are not equivalent; skip steps that need the Cursor cloud service itself. |
| Cursor Automations and Bugbot-specific steps | Unsupported / skipped | Use the documented `Skipped in OpenCode: <step>. <reason>.` line. |
| `cursor-team-kit` `deslop` | Supported | Installed from the official `cursor-team-kit` plugin (`deslop/SKILL.md`) and exposed as `/deslop`. In OpenCode it takes precedence over other global `deslop` skills. |
| `cursor-team-kit` `control-ui` / `control-cli` | Not bundled | Skip those steps with the documented skip line and report them. |
| PR creation and triage | Supported | Use forge commands such as `gh` in place of Cursor's built-in PR tool. |

## Official plugin harnesses

Cursor, Claude Code, and Codex use the official pstack plugin or its official
Claude Code-compatible harness tree. This OpenCode adapter does not replace
those installations.
