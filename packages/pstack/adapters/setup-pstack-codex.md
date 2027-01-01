# Setup pstack in Codex

Store role choices in `{{MODELS_FILE}}`. The installer leaves this file
outside its managed files, so reinstalling preserves the choices.

1. Read the existing choices if the file exists. Check the live session for
   exact model IDs and supported reasoning efforts. Use `inherit-parent`
   for any role without a verified model choice.
2. Ask which roles and effort the user wants to change, unless they already
   supplied their choices. Preserve existing settings for the other roles.
   Explain that different model IDs can still belong to the same family.
3. Write the chosen settings to `{{MODELS_FILE}}` using this format. The
   parent model is used when a role is missing, `auto`, or `inherit-parent`.
   Omit the budget line if the user wants the runtime's default effort.

   ```markdown
   # pstack model configuration for Codex
   # budget: medium
   feature, refactoring: inherit-parent
   bug-fix: inherit-parent
   perf-issue: inherit-parent
   hillclimb: inherit-parent
   judgment and prose: inherit-parent
   arena runners: inherit-parent, inherit-parent
   arena cross-judge pool: inherit-parent
   swarm workers: inherit-parent
   interrogate reviewers: inherit-parent, inherit-parent
   ```

4. Report the path and the settings that changed.
