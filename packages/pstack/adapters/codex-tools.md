# pstack in Codex

Apply this mapping to every pstack skill, playbook, and delegate brief. Follow
the current session's tools, permissions, and delegation rules.

- Read other pstack skills at `{{SKILLS_DIR}}/<name>/SKILL.md`. Users invoke them
  with `$<name>` or through the skills picker. When a workflow tells the agent
  to run another skill, read and apply that skill directly.
- Map Cursor `Task` to Codex's available subagent tools. Use `poteto-agent` for
  playbook work and `comment-sicko` for read-only comment review when those
  agent types are available. For general-purpose work or a read-only judge,
  choose a suitable available agent type. Do not send Cursor fields such as
  `run_in_background`, `environment`, or `cloud_base_branch`. Give delegates
  paths to this adapter and the skill they need.
- Map the todo list to the session's planning tool, and `AskQuestion` to its
  user-input tool or chat when available. Follow the session's rules about when
  to ask.
- Use Codex skill locations when generating project skills
  (`.agents/skills/<name>/SKILL.md`). Cursor plugin folders and transcripts
  are not Codex state. Use available Codex history for history-dependent work.
  Skip Cursor-only cloud agents, Automations, Bugbot, and UI operations
  when their required capability is unavailable.

## Models

Read `{{MODELS_FILE}}` if it exists. Use the role line named by the workflow.
A missing file or role uses the parent model. This policy replaces all Cursor
model defaults and model-selection rules, including the defaults in
`poteto-mode`, `arena`, `interrogate`, and `swarm`.

- Check the live session's model availability and tool schema. For an explicit
  available model, pass its exact ID as `model` and the effort recorded in
  `# budget` as `reasoning_effort` when supported. Never append reasoning
  suffixes to model IDs. If an ID is unavailable, use the parent model and
  report the fallback. For `auto` or `inherit-parent`, omit both overrides.
  When no effort is recorded or the tool cannot select it, omit the effort.
- For Arena and Interrogate, each comma-separated entry on the relevant panel
  line is one seat, including each `auto` or `inherit-parent` entry. With no
  panel line, inherit the parent for each seat the workflow calls for. Report
  reduced model diversity when seats resolve to the same model or family.
- For Arena, select a cross-judge only when the live session offers a confirmed
  model from a different family than the parent's. If none is available or
  the parent's family cannot be established, skip that phase and report it.
- These settings select models for delegates permitted by the active
  instructions. They do not authorize delegation on their own.

Run `$setup-pstack` to change model preferences. For setup help, use that
skill's instructions and the installer documented in this repository.
