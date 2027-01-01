import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import {
  DEFAULT_SOURCE,
  adaptExternalLinks,
  getField,
  insertAfterFrontmatter,
  readLock,
  sha256,
  splitFrontmatter,
  walkFiles,
} from "./generate.mjs"

export const CODEX_ADAPTER_VERSION = "1"

export function defaultCodexConfigDir() {
  return process.env.CODEX_HOME || path.join(os.homedir(), ".codex")
}

export function generateCodex({ sourceDir = DEFAULT_SOURCE, outDir, configDir = defaultCodexConfigDir() }) {
  const config = path.resolve(configDir)
  const lock = readLock()
  const plugin = JSON.parse(fs.readFileSync(path.join(sourceDir, "plugin.json"), "utf8"))
  if (plugin.version !== lock.version) {
    throw new Error(`Upstream lock version ${lock.version} does not match vendor/pstack version ${plugin.version}.`)
  }
  if (fs.existsSync(outDir) && fs.readdirSync(outDir).length) {
    throw new Error(`Refusing to generate into a non-empty directory: ${outDir}`)
  }

  const files = {}
  const add = (rel, content, mode = 0o644) => {
    const target = path.join(outDir, rel)
    fs.mkdirSync(path.dirname(target), { recursive: true })
    fs.writeFileSync(target, content, { mode })
    files[rel.split(path.sep).join("/")] = sha256(content)
  }
  const copy = (from, to) => {
    const file = path.join(sourceDir, from)
    add(to, fs.readFileSync(file), fs.statSync(file).mode & 0o777)
  }

  const adapterPath = path.join(config, "pstack/codex-tools.md")
  const skillsDir = path.join(config, "skills")
  const modelsFile = path.join(config, "pstack-models.md")
  const note = `> Codex adapter: read \`${adapterPath}\` before following this skill. Its Codex-specific instructions take precedence over this skill's Cursor instructions.`
  const template = (name) => fs.readFileSync(new URL(`./adapters/${name}`, import.meta.url), "utf8")
    .replaceAll("{{SKILLS_DIR}}", () => skillsDir)
    .replaceAll("{{MODELS_FILE}}", () => modelsFile)

  add("pstack/codex-tools.md", template("codex-tools.md"))
  copy("LICENSE", "pstack/LICENSE")
  const upstreamDocs = walkFiles(sourceDir, "docs")
  for (const file of ["README.md", "plugin.json", ...upstreamDocs]) {
    copy(file, path.join("pstack/upstream", file))
  }

  const skillsRoot = path.join(sourceDir, "skills")
  let skills = 0
  for (const file of walkFiles(skillsRoot)) {
    const from = path.join(skillsRoot, file)
    const to = path.join("skills", file)
    if (!file.endsWith(".md")) {
      copy(to, to)
      continue
    }
    const original = fs.readFileSync(from, "utf8")
    const isEntry = file.split(path.sep).length === 2 && path.basename(file) === "SKILL.md"
    let content = adaptExternalLinks(original)
    if (isEntry) {
      skills += 1
      if (file === path.join("setup-pstack", "SKILL.md")) {
        content = splitFrontmatter(original, from).raw + "\n" + template("setup-pstack-codex.md")
      }
      content = insertAfterFrontmatter(content, note, from)
    }
    add(to, content.replaceAll("~/.cursor/rules/pstack-models.mdc", () => modelsFile), fs.statSync(from).mode & 0o777)
  }
  if (!skills) throw new Error("No skills found in upstream tree")

  for (const name of ["poteto-agent", "comment-sicko"]) {
    const from = path.join(sourceDir, "agents", `${name}.md`)
    const { yaml, body } = splitFrontmatter(fs.readFileSync(from, "utf8"), from)
    const instructions = name === "poteto-agent"
      ? `Read \`${adapterPath}\` and \`${path.join(skillsDir, "poteto-mode/SKILL.md")}\` before starting. Use the worker brief from your parent and read any principle you apply. The parent owns the playbook and delegation.`
      : body.trim()
    const sandbox = name === "comment-sicko" ? 'sandbox_mode = "read-only"\n' : ""
    const description = getField(yaml, "description")
    add(`agents/${name}.toml`, `name = ${JSON.stringify(name)}\ndescription = ${JSON.stringify(description)}\n${sandbox}developer_instructions = ${JSON.stringify(instructions)}\n`)
  }

  const manifest = {
    schema: 1,
    adapter: "codex",
    adapterVersion: CODEX_ADAPTER_VERSION,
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
  return { manifest, counts: { skills, agents: 2 } }
}
