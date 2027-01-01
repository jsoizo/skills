import fs from "node:fs"
import path from "node:path"
import { defaultAntigravityConfigDir, defaultAntigravityPluginDir, installAntigravity } from "./antigravity.mjs"
import { defaultCodexConfigDir } from "./codex.mjs"
import { defaultCopilotConfigDir } from "./copilot.mjs"
import { defaultConfigDir } from "./generate.mjs"
import { installCodex, installCopilot, installOpenCode } from "./install.mjs"

const antigravityConfig = defaultAntigravityConfigDir()
const targets = [
  { name: "Codex", configDir: defaultCodexConfigDir(), install: installCodex },
  { name: "OpenCode", configDir: defaultConfigDir(), install: installOpenCode },
  { name: "Antigravity", configDir: antigravityConfig, pluginDir: defaultAntigravityPluginDir(antigravityConfig), install: installAntigravity },
  { name: "Copilot CLI", configDir: defaultCopilotConfigDir(), install: installCopilot },
]

for (const { name, configDir, pluginDir, install } of targets) {
  const manifest = path.join(pluginDir ?? configDir, "pstack/manifest.json")
  if (!fs.existsSync(manifest)) continue

  try {
    const result = install({ configDir, preserveLocalChanges: true })
    if (result.added || result.updated || result.removed) {
      console.log(`pstack (${name}): ${result.sourceVersion} (${result.added} added, ${result.updated} updated, ${result.removed} removed).`)
      for (const warning of result.warnings) console.warn(`pstack (${name}): ${warning}`)
    }
  } catch (error) {
    console.error(`pstack (${name}): ${error.message}`)
    process.exitCode = 1
  }
}
