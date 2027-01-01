import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { fileURLToPath } from "node:url"
import {
  DEFAULT_SOURCE,
  adaptExternalLinks,
  getField,
  insertAfterFrontmatter,
  readLock,
  removeFields,
  sha256,
  splitFrontmatter,
  walkFiles,
} from "./generate.mjs"

const PACKAGE_DIR = path.dirname(fileURLToPath(import.meta.url))
export const COPILOT_ADAPTER_VERSION = "1"

export function defaultCopilotConfigDir() {
  return process.env.COPILOT_HOME || path.join(os.homedir(), ".copilot")
}

export function generateCopilot({ sourceDir = DEFAULT_SOURCE, outDir, configDir = defaultCopilotConfigDir() }) {
  const source = path.resolve(sourceDir)
  const out = path.resolve(outDir)
  const config = path.resolve(configDir)
  const lock = readLock()
  const plugin = JSON.parse(fs.readFileSync(path.join(source, "plugin.json"), "utf8"))
  if (plugin.version !== lock.version) {
    throw new Error(`Upstream lock version ${lock.version} does not match vendor/pstack version ${plugin.version}.`)
  }
  if (fs.existsSync(out) && fs.readdirSync(out).length) {
    throw new Error(`Refusing to generate into a non-empty directory: ${out}`)
  }
  fs.mkdirSync(out, { recursive: true })

  const files = {}
  const add = (rel, content, mode = 0o644) => {
    const target = path.join(out, rel)
    fs.mkdirSync(path.dirname(target), { recursive: true })
    fs.writeFileSync(target, content, { mode })
    files[rel.split(path.sep).join("/")] = sha256(content)
  }
  const copy = (from, rel, transform) => {
    const content = fs.readFileSync(from)
    add(rel, transform ? transform(content.toString("utf8")) : content, fs.statSync(from).mode & 0o777)
  }
  const copyTree = (from, rel, transform) => {
    for (const file of walkFiles(from)) {
      copy(path.join(from, file), path.join(rel, file), transform?.(file))
    }
  }

  const adapterPath = path.join(config, "pstack/copilot-tools.md")
  const skillsDir = path.join(config, "skills")
  const note = `> Copilot CLI adapter: read \`${adapterPath}\` before following Cursor-specific instructions.`
  const render = (text) => text
    .replaceAll("{{PSTACK_DIR}}", path.join(config, "pstack"))
    .replaceAll("{{SKILLS_DIR}}", skillsDir)
  const template = (name) => render(fs.readFileSync(path.join(PACKAGE_DIR, "adapters", name), "utf8"))
  add("pstack/copilot-tools.md", template("copilot-tools.md"))
  copy(path.join(source, "LICENSE"), "pstack/LICENSE")
  copy(path.join(source, "README.md"), "pstack/upstream/README.md")
  copy(path.join(source, "plugin.json"), "pstack/upstream/plugin.json")
  copyTree(path.join(source, "docs"), "pstack/upstream/docs")

  const skillRoot = path.join(source, "skills")
  const ids = fs.readdirSync(skillRoot, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name)
    .sort()
  if (!ids.length) throw new Error("No skills found in upstream tree")
  for (const id of ids) {
    const dir = path.join(skillRoot, id)
    const skillFile = path.join(dir, "SKILL.md")
    const original = fs.readFileSync(skillFile, "utf8")
    const parts = splitFrontmatter(original, skillFile)
    if (!getField(parts.yaml, "description")) throw new Error(`Skill ${id} has no description`)
    const adapted = id === "setup-pstack"
      ? `${parts.raw}\n${note}\n\n${template("setup-pstack-copilot.md")}`
      : adaptExternalLinks(insertAfterFrontmatter(original, note, skillFile))
    copyTree(dir, path.join("skills", id), (file) => {
      if (file === "SKILL.md") return () => adapted
      if (file.endsWith(".md")) return adaptExternalLinks
      return undefined
    })
  }

  const potetoPath = path.join(source, "agents/poteto-agent.md")
  const poteto = splitFrontmatter(fs.readFileSync(potetoPath, "utf8"), potetoPath)
  const oldPathRule = /Use the absolute path your parent gave you\. With no path, before any other work, search `~\/\.cursor\/plugins\/`[\s\S]*?whenever you apply that principle\./
  if (!oldPathRule.test(poteto.body)) throw new Error("poteto-agent.md no longer contains the expected Cursor plugin search rule")
  const newPathRule = `Use the absolute path your parent gave you. With no path, read \`${path.join(skillsDir, "poteto-mode/SKILL.md")}\` in full before any other work. Read \`${adapterPath}\` and apply its Copilot CLI mapping. Read the corresponding \`principle-*/SKILL.md\` in \`${skillsDir}\` whenever you apply a principle.`
  add("agents/poteto-agent.md", `---\n${removeFields(poteto.yaml, ["is_background", "model", "mode"]).trimEnd()}\n---\n\n${note}\n\n${poteto.body.replace(oldPathRule, newPathRule)}`)

  const sickoPath = path.join(source, "agents/comment-sicko.md")
  const sicko = splitFrontmatter(fs.readFileSync(sickoPath, "utf8"), sickoPath)
  const sickoYaml = removeFields(sicko.yaml, ["mode", "permissions", "is_background", "model", "tools"]).trimEnd()
  add("agents/comment-sicko.md", `---\n${sickoYaml}\ntools: [read, search]\n---\n\n${note}\n\n${sicko.body}`)

  const manifest = {
    schema: 1,
    adapter: "copilot",
    adapterVersion: COPILOT_ADAPTER_VERSION,
    source: {
      repository: lock.repository,
      path: lock.path,
      ref: lock.ref,
      commit: lock.commit,
      splitCommit: lock.splitCommit,
      version: plugin.version,
    },
    files: Object.fromEntries(Object.entries(files).sort(([a], [b]) => a.localeCompare(b))),
  }
  add("pstack/manifest.json", `${JSON.stringify(manifest, null, 2)}\n`)
  return { manifest, counts: { skills: ids.length, agents: 2, files: Object.keys(manifest.files).length } }
}
