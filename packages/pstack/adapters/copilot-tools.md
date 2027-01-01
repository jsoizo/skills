# pstack in GitHub Copilot CLI

These skills use Cursor terminology. Apply this mapping when following them;
Copilot's current system instructions, tool schemas, permissions, and user
choices take precedence over pstack. Never pass Cursor-only fields or model
slugs to Copilot tools.

- Skills: `{{SKILLS_DIR}}/<name>/SKILL.md`
- Adapter and upstream docs: `{{PSTACK_DIR}}` and `{{PSTACK_DIR}}/upstream`

## Tools and skills

| Cursor | Copilot CLI |
| --- | --- |
| `Task` | Use the available `task` tool with its current schema and an available agent type. Use background mode and continuation only when the runtime permits them. |
| `AskQuestion` | Use `ask_user` when available. Follow the session's rules about when to ask. |
| Todolist | Use the session's todo tools when available. |
| Another pstack skill (`/name` or a named skill) | Read `{{SKILLS_DIR}}/<name>/SKILL.md` in full and follow it. Supporting paths are relative to that skill directory. Do not write a slash command and claim it ran. |
| Read, search, edit | Use the corresponding available Copilot tools. |

Users can invoke a user-facing skill as `/<name>` in a new Copilot session.
The user, not the agent, runs slash commands.

## Subagents and models

Use the available `poteto-agent` for playbook delegates and `comment-sicko`
for comment review. Run `poteto-mode` itself in the parent session, not as a
delegate. Start each delegate brief with the absolute path to
`{{SKILLS_DIR}}/poteto-mode/worker.md` and include
`{{SKILLS_DIR}}/poteto-mode/SKILL.md` and this adapter's path.
`comment-sicko` is configured with read and search tools only.

Map `generalPurpose` to an available general-purpose agent, and `readonly`
to a read-only agent. Pass file paths in the prompt. A local subagent is not a
Cursor cloud agent; skip work requiring Cursor's cloud service or isolation.
Do not check out another branch in a shared working tree merely because a
Cursor instruction supplies `cloud_base_branch`.

Ignore `~/.cursor/rules/pstack-models.mdc` and Cursor's model defaults. Use
Copilot's runtime defaults and `/subagents` preferences, subject to the
current session's instructions. Do not pass an explicit model or reasoning
effort unless those instructions and the user authorize it. If a panel cannot
use distinct models or vendors, report the reduced coverage; do not claim a
multi-model comparison occurred.

## Cursor-specific features

- Cursor transcript paths are not Copilot history. For `recall`, `correct`,
  and `automate-me`, use available session context or Copilot history tools;
  report when the requested history is unavailable.
- Cursor Automations, cloud dashboards, and Bugbot-specific operations have
  no direct equivalent. Skip unavailable operations and report them. Ordinary
  GitHub PR operations can use `gh`.
- Use an installed `deslop` skill if available. `control-ui` and `control-cli`
  are not bundled; skip them if unavailable.
- Do not create Cursor-specific rules or search Cursor plugin directories.
  Use the bundled upstream docs and the actual Copilot workspace and worktree.
- `setup-pstack` explains Copilot model settings; it does not create Cursor
  model configuration or promise role-specific model routing.
