import assert from "node:assert/strict"
import { spawnSync } from "node:child_process"
import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import test from "node:test"
import { fileURLToPath } from "node:url"
import { DEFAULT_SOURCE, generateOpenCode, sha256, splitFrontmatter } from "../generate.mjs"
import { generateAntigravity, installAntigravity } from "../antigravity.mjs"
import { generateCopilot } from "../copilot.mjs"
import { installCodex, installCopilot, installOpenCode } from "../install.mjs"
import { applyModels } from "../apply-models.mjs"
import { buildDefaults, validateModelsConfig } from "../models.mjs"

const PACKAGE_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..")
const lock = JSON.parse(fs.readFileSync(path.join(PACKAGE_DIR, "upstream.json"), "utf8"))

function tempDir(prefix) {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix))
}

function writeTree(root, files) {
  for (const [rel, content] of Object.entries(files)) {
    const target = path.join(root, rel)
    fs.mkdirSync(path.dirname(target), { recursive: true })
    fs.writeFileSync(target, content)
  }
}

function listFiles(root) {
  const result = []
  const visit = (prefix = "") => {
    const dir = path.join(root, prefix)
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      if (entry.name === ".DS_Store") continue
      const rel = prefix ? path.join(prefix, entry.name) : entry.name
      if (entry.isDirectory()) visit(rel)
      else if (entry.isFile()) result.push(rel.split(path.sep).join("/"))
    }
  }
  visit()
  return result.sort()
}

test("installs the adapted Codex skills and keeps local model settings across updates", () => {
  const root = tempDir("pstack-codex-")
  try {
    const configDir = path.join(root, "codex home")
    const options = { configDir, homeDir: root }
    const models = "# budget: medium (high)\nfeature, refactoring: inherit-parent\n"
    writeTree(configDir, { "pstack-models.md": models })
    assert.ok(installCodex({ ...options, dryRun: true }).added > 0)
    assert.deepEqual(listFiles(configDir), ["pstack-models.md"])
    const result = installCodex(options)
    const manifest = JSON.parse(fs.readFileSync(path.join(configDir, "pstack/manifest.json"), "utf8"))
    const sourceSkills = fs.readdirSync(path.join(DEFAULT_SOURCE, "skills")).sort()
    assert.deepEqual(fs.readdirSync(path.join(configDir, "skills")).sort(), sourceSkills)
    assert.equal(result.counts.skills, sourceSkills.length)
    assert.equal(manifest.adapter, "codex")
    assert.equal(manifest.source.commit, lock.commit)
    for (const id of sourceSkills) {
      const entry = fs.readFileSync(path.join(configDir, "skills", id, "SKILL.md"), "utf8")
      assert.ok(entry.includes(path.join(configDir, "pstack/codex-tools.md")))
      assert.doesNotMatch(entry, /pstack-models\.mdc/)
    }
    const setup = fs.readFileSync(path.join(configDir, "skills/setup-pstack/SKILL.md"), "utf8")
    assert.ok(setup.includes(path.join(configDir, "pstack-models.md")))
    assert.match(fs.readFileSync(path.join(configDir, "agents/comment-sicko.toml"), "utf8"), /^sandbox_mode = "read-only"$/m)
    assert.ok(fs.statSync(path.join(configDir, "skills/show-me-your-work/scripts/log.sh")).mode & 0o111)
    const second = installCodex(options)
    assert.deepEqual([second.added, second.updated, second.removed], [0, 0, 0])
    assert.equal(fs.readFileSync(path.join(configDir, "pstack-models.md"), "utf8"), models)
    fs.writeFileSync(path.join(configDir, "skills/how/SKILL.md"), "local change\n")
    assert.throws(() => installCodex(options), /skills\/how\/SKILL\.md: managed file was modified locally/)
  } finally {
    fs.rmSync(root, { recursive: true, force: true })
  }
})

test("automatic sync keeps local edits unless the same generated file changed", () => {
  const root = tempDir("pstack-sync-")
  try {
    const sourceDir = path.join(root, "source")
    fs.cpSync(DEFAULT_SOURCE, sourceDir, { recursive: true })
    const skill = "skills/how/SKILL.md"
    const options = { sourceDir, homeDir: root, preserveLocalChanges: true }
    const targets = [
      { configDir: path.join(root, "codex"), relativeSkill: skill, install: installCodex },
      { configDir: path.join(root, "agy"), relativeSkill: `plugins/pstack/${skill}`, install: installAntigravity },
    ]

    for (const { configDir, relativeSkill, install } of targets) {
      install({ ...options, configDir })
      fs.writeFileSync(path.join(configDir, relativeSkill), "local edit\n")
    }
    fs.appendFileSync(path.join(sourceDir, "skills/poteto-help/SKILL.md"), "\nUpdated upstream.\n")

    for (const { configDir, relativeSkill, install } of targets) {
      assert.ok(install({ ...options, configDir }).updated > 0)
      assert.equal(fs.readFileSync(path.join(configDir, relativeSkill), "utf8"), "local edit\n")
      assert.equal(install({ ...options, configDir }).updated, 0)
    }

    fs.appendFileSync(path.join(sourceDir, skill), "\nOverlapping upstream edit.\n")
    for (const { configDir, relativeSkill, install } of targets) {
      assert.throws(() => install({ ...options, configDir }), /managed file was modified locally/)
      assert.equal(fs.readFileSync(path.join(configDir, relativeSkill), "utf8"), "local edit\n")
    }
  } finally {
    fs.rmSync(root, { recursive: true, force: true })
  }
})

test("generates Copilot skills and agents from the pinned source", () => {
  const root = tempDir("pstack-copilot-generate-")
  try {
    const configDir = path.join(root, "copilot")
    const outDir = path.join(root, "out")
    const result = generateCopilot({ configDir, outDir })
    const sourceSkills = fs.readdirSync(path.join(DEFAULT_SOURCE, "skills")).sort()
    assert.deepEqual(fs.readdirSync(path.join(outDir, "skills")).sort(), sourceSkills)
    assert.equal(result.manifest.source.commit, lock.commit)
    assert.equal(result.manifest.source.version, lock.version)

    for (const id of sourceSkills) {
      const source = path.join(DEFAULT_SOURCE, "skills", id)
      const installed = path.join(outDir, "skills", id)
      assert.deepEqual(listFiles(installed), listFiles(source))
      const original = fs.readFileSync(path.join(source, "SKILL.md"), "utf8")
      const adapted = fs.readFileSync(path.join(installed, "SKILL.md"), "utf8")
      assert.equal(splitFrontmatter(adapted).raw, splitFrontmatter(original).raw)
      assert.ok(adapted.includes(path.join(configDir, "pstack/copilot-tools.md")))
    }

    const setup = fs.readFileSync(path.join(outDir, "skills/setup-pstack/SKILL.md"), "utf8")
    assert.match(setup, /\/subagents/)
    const poteto = fs.readFileSync(path.join(outDir, "agents/poteto-agent.md"), "utf8")
    assert.doesNotMatch(poteto, /^model:|^is_background:/m)
    assert.doesNotMatch(poteto, /~\/\.cursor\/plugins\//)
    assert.ok(poteto.includes(path.join(configDir, "skills/poteto-mode/SKILL.md")))
    assert.match(fs.readFileSync(path.join(outDir, "agents/comment-sicko.md"), "utf8"), /^tools: \[read, search\]$/m)
    assert.ok(fs.statSync(path.join(outDir, "skills/show-me-your-work/scripts/log.sh")).mode & 0o111)
    assert.deepEqual(Object.keys(result.manifest.files).sort(), listFiles(outDir).filter((file) => file !== "pstack/manifest.json"))
    for (const [rel, hash] of Object.entries(result.manifest.files)) {
      assert.equal(sha256(fs.readFileSync(path.join(outDir, rel))), hash)
    }
    assert.throws(() => generateCopilot({ configDir, outDir }), /non-empty directory/)
  } finally {
    fs.rmSync(root, { recursive: true, force: true })
  }
})

test("installs Copilot idempotently and protects unrelated and modified files", () => {
  const root = tempDir("pstack-copilot-install-")
  try {
    const homeDir = path.join(root, "home")
    const configDir = path.join(homeDir, ".copilot")
    writeTree(configDir, { "skills/custom/SKILL.md": "custom skill\n", "config.json": "{}\n" })
    const dryRun = installCopilot({ configDir, homeDir, dryRun: true })
    assert.ok(dryRun.added > 0)
    assert.ok(!fs.existsSync(path.join(configDir, "pstack/manifest.json")))
    installCopilot({ configDir, homeDir })
    assert.equal(fs.readFileSync(path.join(configDir, "skills/custom/SKILL.md"), "utf8"), "custom skill\n")
    assert.equal(fs.readFileSync(path.join(configDir, "config.json"), "utf8"), "{}\n")
    const second = installCopilot({ configDir, homeDir })
    assert.equal(second.added, 0)
    assert.equal(second.updated, 0)
    assert.equal(second.removed, 0)
    fs.writeFileSync(path.join(configDir, "skills/how/SKILL.md"), "local change\n")
    assert.throws(() => installCopilot({ configDir, homeDir }), /skills\/how\/SKILL\.md: managed file was modified locally/)
    assert.equal(fs.readFileSync(path.join(configDir, "skills/how/SKILL.md"), "utf8"), "local change\n")
  } finally {
    fs.rmSync(root, { recursive: true, force: true })
  }
})

test("rejects duplicate Copilot skills from the shared personal skill directory", () => {
  const root = tempDir("pstack-copilot-conflict-")
  try {
    const homeDir = path.join(root, "home")
    const configDir = path.join(homeDir, ".copilot")
    writeTree(path.join(homeDir, ".agents/skills/how"), { "SKILL.md": "existing\n" })
    assert.throws(() => installCopilot({ configDir, homeDir }), /another global skill source already defines this skill ID/)
    assert.ok(!fs.existsSync(path.join(configDir, "pstack/manifest.json")))
  } finally {
    fs.rmSync(root, { recursive: true, force: true })
  }
})

test("refuses to install Copilot files through symlinks even with force", () => {
  const root = tempDir("pstack-copilot-symlink-")
  try {
    const homeDir = path.join(root, "home")
    const configDir = path.join(homeDir, ".copilot")
    const outside = path.join(root, "outside")
    fs.mkdirSync(path.join(configDir, "skills"), { recursive: true })
    fs.mkdirSync(outside)
    fs.symlinkSync(outside, path.join(configDir, "skills/how"))
    assert.throws(() => installCopilot({ configDir, homeDir, force: true }), /Refusing to install through a symlink/)
    assert.deepEqual(fs.readdirSync(outside), [])
  } finally {
    fs.rmSync(root, { recursive: true, force: true })
  }
})

test("generates the complete OpenCode tree from official pstack", () => {
  const root = tempDir("pstack-generate-")
  try {
    const configDir = path.join(root, "config")
    const outDir = path.join(root, "out")
    const result = generateOpenCode({ configDir, outDir })
    const { manifest, counts } = result
    assert.equal(counts.skills, 61)
    assert.equal(counts.agents, 2)
    assert.equal(counts.commands, 37)
    assert.equal(manifest.source.commit, lock.commit)
    assert.equal(manifest.source.version, lock.version)
    assert.equal(manifest.source.cursorTeamKit.commit, lock.cursorTeamKit.commit)
    assert.deepEqual(manifest.source.cursorTeamKit.skills, ["deslop"])

    const sourceSkills = fs
      .readdirSync(path.join(DEFAULT_SOURCE, "skills"), { withFileTypes: true })
      .filter((entry) => entry.isDirectory())
      .map((entry) => entry.name)
      .sort()
    const installedSkills = fs
      .readdirSync(path.join(outDir, "skills"), { withFileTypes: true })
      .filter((entry) => entry.isDirectory())
      .map((entry) => entry.name)
      .sort()
    assert.deepEqual(installedSkills, [...sourceSkills, "deslop"].sort())

    const vendoredDeslop = path.join(PACKAGE_DIR, "vendor/cursor-team-kit/deslop/SKILL.md")
    assert.equal(
      fs.readFileSync(path.join(outDir, "skills/deslop/SKILL.md"), "utf8"),
      fs.readFileSync(vendoredDeslop, "utf8"),
    )
    assert.ok(fs.existsSync(path.join(outDir, "commands/deslop.md")))
    assert.ok(fs.readFileSync(path.join(outDir, "commands/deslop.md"), "utf8").includes("official cursor-team-kit"))
    assert.ok(fs.existsSync(path.join(outDir, "pstack/LICENSES/cursor-team-kit-LICENSE")))

    for (const id of sourceSkills) {
      const sourceDir = path.join(DEFAULT_SOURCE, "skills", id)
      const installedDir = path.join(outDir, "skills", id)
      assert.deepEqual(listFiles(installedDir), listFiles(sourceDir), `file list mismatch for ${id}`)
      const generated = fs.readFileSync(path.join(installedDir, "SKILL.md"), "utf8")
      const original = fs.readFileSync(path.join(sourceDir, "SKILL.md"), "utf8")
      const generatedParts = splitFrontmatter(generated, id)
      const originalParts = splitFrontmatter(original, id)
      assert.equal(generatedParts.raw, originalParts.raw, `frontmatter changed for ${id}`)
      assert.match(generated, /OpenCode adapter: read/)
      assert.ok(generated.includes(path.join(configDir, "pstack/opencode-tools.md")))
    }

    const executable = path.join(outDir, "skills/show-me-your-work/scripts/log.sh")
    assert.ok(fs.statSync(executable).mode & 0o111, "executable bit was not preserved")

    const adapterPath = path.join(outDir, "pstack/opencode-tools.md")
    const adapter = fs.readFileSync(adapterPath, "utf8")
    for (const token of [
      "`subagent`",
      "AskQuestion",
      "subagent_type",
      'environment: "cloud"',
      "run_in_background: true",
      "readonly: true",
      "file_attachments",
      "~/.cursor",
      "pstack-models.mdc",
      "todowrite",
      "Bugbot",
      "Automations",
      "`/loop`",
    ]) {
      assert.ok(adapter.includes(token), `adapter mapping missing ${token}`)
    }
    assert.ok(!adapter.includes("{{"), "adapter template placeholders remain")
    assert.ok(fs.existsSync(path.join(outDir, "pstack/FEATURE-MATRIX.md")))
    assert.ok(fs.existsSync(path.join(outDir, "pstack/LICENSE")))
    assert.ok(fs.existsSync(path.join(outDir, "pstack/upstream/README.md")))
    assert.ok(fs.existsSync(path.join(outDir, "pstack/upstream/docs/guide/README.md")))
    assert.ok(fs.existsSync(path.join(outDir, "pstack/tool/apply-models.mjs")))
    assert.ok(fs.existsSync(path.join(outDir, "pstack/tool/models.mjs")))
    assert.ok(!fs.existsSync(path.join(outDir, "pstack/pstack-models.md")))

    const setupSkill = fs.readFileSync(path.join(outDir, "skills/setup-pstack/SKILL.md"), "utf8")
    assert.ok(setupSkill.includes('apply-models.mjs" detect'))
    assert.ok(setupSkill.includes('apply-models.mjs" defaults --budget'))
    assert.ok(setupSkill.includes("models.json"))
    assert.ok(setupSkill.includes("pstack-role-*.md"))

    const potetoAgent = fs.readFileSync(path.join(outDir, "agents/poteto-agent.md"), "utf8")
    const potetoParts = splitFrontmatter(potetoAgent, "poteto-agent")
    assert.match(potetoParts.yaml, /^name: poteto-agent$/m)
    assert.match(potetoParts.yaml, /^mode: subagent$/m)
    assert.doesNotMatch(potetoParts.yaml, /^model:/m)
    assert.doesNotMatch(potetoParts.yaml, /^is_background:/m)
    assert.ok(potetoAgent.includes(path.join(configDir, "skills/poteto-mode/SKILL.md")))
    assert.ok(potetoAgent.includes(path.join(configDir, "pstack/opencode-tools.md")))
    assert.ok(!potetoAgent.includes("~/.cursor/plugins/"))

    const sicko = fs.readFileSync(path.join(outDir, "agents/comment-sicko.md"), "utf8")
    const sickoParts = splitFrontmatter(sicko, "comment-sicko")
    assert.match(sickoParts.yaml, /^mode: subagent$/m)
    assert.match(sickoParts.yaml, /action: edit/)
    assert.match(sickoParts.yaml, /effect: deny/)
    assert.match(sicko, /never edit or write files/)

    const commands = listFiles(path.join(outDir, "commands"))
    assert.equal(commands.length, 37)
    assert.ok(commands.every((file) => !path.basename(file).startsWith("principle-")))
    const potetoCommand = fs.readFileSync(path.join(outDir, "commands/poteto-mode.md"), "utf8")
    assert.ok(potetoCommand.includes("$ARGUMENTS"))
    assert.ok(potetoCommand.includes(path.join(configDir, "skills/poteto-mode/SKILL.md")))
    assert.ok(potetoCommand.includes("Do not spawn `poteto-agent` to run `poteto-mode` itself"))

    const onDisk = listFiles(outDir)
    assert.deepEqual(Object.keys(manifest.files).sort(), onDisk.filter((file) => file !== "pstack/manifest.json"))
    for (const [rel, hash] of Object.entries(manifest.files)) {
      assert.equal(sha256(fs.readFileSync(path.join(outDir, rel))), hash, `hash mismatch for ${rel}`)
    }
  } finally {
    fs.rmSync(root, { recursive: true, force: true })
  }
})

test("generation is deterministic and keeps local markdown links valid", () => {
  const root = tempDir("pstack-determinism-")
  try {
    const configDir = path.join(root, "config")
    const outA = path.join(root, "a")
    const outB = path.join(root, "b")
    const a = generateOpenCode({ configDir, outDir: outA })
    const b = generateOpenCode({ configDir, outDir: outB })
    assert.deepEqual(a.manifest, b.manifest)

    for (const rel of listFiles(path.join(outA, "skills"))) {
      if (!rel.endsWith(".md")) continue
      const full = path.join(outA, "skills", rel)
      const text = fs.readFileSync(full, "utf8")
      for (const match of text.matchAll(/\]\(([^)]+)\)/g)) {
        let target = match[1].trim().split(/\s+/)[0]
        if (
          /^(https?:|mailto:|#)/.test(target) ||
          target.includes("<") ||
          target.includes("*") ||
          target.includes("{{")
        ) {
          continue
        }
        target = target.replace(/^\.\//, "").split("#")[0]
        if (!target) continue
        const resolved = target.startsWith("/")
          ? path.join(outA, "skills", target.slice(1))
          : path.resolve(path.dirname(full), target)
        assert.ok(
          fs.existsSync(resolved),
          `broken relative link in skills/${rel}: ${match[1]} -> ${resolved}`,
        )
      }
    }
  } finally {
    fs.rmSync(root, { recursive: true, force: true })
  }
})

test("installs idempotently without touching unrelated OpenCode files", () => {
  const root = tempDir("pstack-install-")
  try {
    const homeDir = path.join(root, "home")
    const configDir = path.join(homeDir, ".config/opencode")
    writeTree(configDir, {
      "opencode.jsonc": '{"$schema":"https://opencode.ai/config.json"}\n',
      "AGENTS.md": "custom instructions\n",
    })
    const first = installOpenCode({ configDir, homeDir })
    assert.equal(first.counts.skills, 61)
    assert.equal(first.counts.commands, 37)
    assert.ok(fs.existsSync(path.join(configDir, "skills/poteto-mode/SKILL.md")))
    assert.ok(fs.existsSync(path.join(configDir, "agents/poteto-agent.md")))
    assert.ok(fs.existsSync(path.join(configDir, "agents/comment-sicko.md")))
    assert.ok(fs.existsSync(path.join(configDir, "commands/poteto-mode.md")))
    assert.ok(fs.existsSync(path.join(configDir, "pstack/manifest.json")))
    assert.equal(fs.readFileSync(path.join(configDir, "opencode.jsonc"), "utf8"), '{"$schema":"https://opencode.ai/config.json"}\n')
    assert.equal(fs.readFileSync(path.join(configDir, "AGENTS.md"), "utf8"), "custom instructions\n")

    const second = installOpenCode({ configDir, homeDir })
    assert.equal(second.added, 0)
    assert.equal(second.updated, 0)
    assert.equal(second.removed, 0)
    assert.deepEqual(second.warnings, [])

    const manifest = JSON.parse(fs.readFileSync(path.join(configDir, "pstack/manifest.json"), "utf8"))
    const skill = fs.readFileSync(path.join(configDir, "skills/poteto-mode/SKILL.md"), "utf8")
    assert.ok(skill.includes(path.join(configDir, "pstack/opencode-tools.md")))
    assert.ok(manifest.files["commands/poteto-mode.md"])
    assert.equal(manifest.source.commit, lock.commit)
  } finally {
    fs.rmSync(root, { recursive: true, force: true })
  }
})

test("rejects unmanaged and locally modified files unless forced", () => {
  const root = tempDir("pstack-conflict-")
  try {
    const homeDir = path.join(root, "home")
    const configDir = path.join(homeDir, ".config/opencode")
    writeTree(configDir, { "skills/how/SKILL.md": "my custom how skill\n" })
    assert.throws(
      () => installOpenCode({ configDir, homeDir }),
      /Refusing to install because of conflicts[\s\S]*skills\/how\/SKILL\.md: unmanaged existing file/,
    )
    assert.equal(fs.readFileSync(path.join(configDir, "skills/how/SKILL.md"), "utf8"), "my custom how skill\n")

    writeTree(path.join(homeDir, ".claude/skills"), { "why/SKILL.md": "another copy\n" })
    assert.throws(
      () => installOpenCode({ configDir, homeDir }),
      /possible double installation/,
    )
    fs.rmSync(path.join(homeDir, ".claude"), { recursive: true, force: true })

    const forced = installOpenCode({ configDir, homeDir, force: true })
    assert.ok(forced.added > 0)
    const agentPath = path.join(configDir, "agents/poteto-agent.md")
    fs.appendFileSync(agentPath, "\nlocal edit\n")
    assert.throws(
      () => installOpenCode({ configDir, homeDir }),
      /agents\/poteto-agent\.md: managed file was modified locally/,
    )
    installOpenCode({ configDir, homeDir, force: true })
    assert.ok(!fs.readFileSync(agentPath, "utf8").includes("local edit"))
  } finally {
    fs.rmSync(root, { recursive: true, force: true })
  }
})

test("supports dry-run and cleans up obsolete files from the previous manifest", () => {
  const root = tempDir("pstack-dryrun-")
  try {
    const homeDir = path.join(root, "home")
    const configDir = path.join(homeDir, ".config/opencode")
    const dry = installOpenCode({ configDir, homeDir, dryRun: true })
    assert.equal(dry.dryRun, true)
    assert.ok(!fs.existsSync(configDir), "dry-run should not create files")

    installOpenCode({ configDir, homeDir })
    const manifestPath = path.join(configDir, "pstack/manifest.json")
    const manifest = JSON.parse(fs.readFileSync(manifestPath, "utf8"))
    const obsoleteRel = "skills/why/obsolete.txt"
    const obsoleteContent = "old generated file\n"
    writeTree(configDir, { [obsoleteRel]: obsoleteContent })
    manifest.files[obsoleteRel] = sha256(obsoleteContent)
    fs.writeFileSync(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`)
    const cleaned = installOpenCode({ configDir, homeDir })
    assert.equal(cleaned.removed, 1)
    assert.ok(!fs.existsSync(path.join(configDir, obsoleteRel)))
    const updated = JSON.parse(fs.readFileSync(manifestPath, "utf8"))
    assert.equal(updated.files[obsoleteRel], undefined)
  } finally {
    fs.rmSync(root, { recursive: true, force: true })
  }
})

test("builds budgeted OpenCode role defaults and validates references", () => {
  const available = [
    { providerID: "openrouter", modelID: "anthropic/claude-opus-5-5", variants: ["high"] },
    { providerID: "opencode", modelID: "claude-opus-5-5", variants: ["low", "medium", "high", "xhigh", "max"] },
    { providerID: "opencode", modelID: "claude-fable-5-2", variants: ["low", "medium", "high", "xhigh", "max"] },
    { providerID: "opencode", modelID: "gemini-4-neon", variants: ["low", "medium", "high", "xhigh"] },
  ]
  const large = buildDefaults("large", available)
  assert.deepEqual(large.warnings, [])
  assert.deepEqual(large.config.roles["feature, refactoring"], ["opencode/claude-opus-5-5#xhigh"])
  assert.deepEqual(large.config.roles["arena runners"], [
    "opencode/claude-fable-5-2#high",
    "opencode/claude-opus-5-5#high",
    "opencode/gemini-4-neon#xhigh",
  ])
  assert.deepEqual(large.config.roles["arena cross-judge pool"], [
    "opencode/claude-opus-5-5#high",
    "opencode/gemini-4-neon#xhigh",
  ])
  assert.deepEqual(large.config.roles["swarm workers"], ["opencode/claude-opus-5-5#high"])

  const medium = buildDefaults("medium", available).config
  assert.deepEqual(medium.roles["bug-fix"], ["opencode/claude-opus-5-5#high"])
  assert.deepEqual(medium.roles["arena runners"], [
    "opencode/claude-fable-5-2#medium",
    "opencode/claude-opus-5-5#medium",
    "opencode/gemini-4-neon#high",
  ])
  assert.deepEqual(medium.roles["swarm workers"], ["opencode/claude-opus-5-5#medium"])

  const small = buildDefaults("small", available).config
  assert.deepEqual(small.roles["judgment and prose"], ["opencode/claude-opus-5-5#medium"])
  assert.deepEqual(small.roles["arena runners"], [
    "opencode/claude-fable-5-2#low",
    "opencode/claude-opus-5-5#low",
    "opencode/gemini-4-neon#medium",
  ])

  const missing = buildDefaults("large", [])
  assert.ok(missing.warnings.length > 0)
  assert.deepEqual(missing.config.roles["bug-fix"], ["inherit-parent"])

  const validated = validateModelsConfig(
    {
      schema: 1,
      adapter: "opencode",
      budget: "large",
      defaults: 3,
      roles: {
        "bug-fix": ["opencode/claude-opus-5-5#xhigh", "inherit-parent"],
        "arena runners": ["auto"],
      },
    },
    available,
  )
  assert.deepEqual(validated.roles["bug-fix"], ["opencode/claude-opus-5-5#xhigh", "inherit-parent"])
  assert.equal(validated.roles["arena runners"][0], "auto")
  assert.throws(
    () =>
      validateModelsConfig(
        { schema: 1, adapter: "opencode", budget: "large", roles: { "bug-fix": ["opencode/claude-opus-5-5#invalid"] } },
        available,
      ),
    /Variant "invalid" is not available/,
  )
  assert.throws(
    () =>
      validateModelsConfig(
        { schema: 1, adapter: "opencode", budget: "large", roles: { "bug-fix": ["opencode/claude-opus-5-5#max"] } },
        available,
      ),
    /above the xhigh cap/,
  )
  assert.throws(
    () =>
      validateModelsConfig(
        { schema: 1, adapter: "opencode", budget: "large", roles: { "bug-fix": ["opencode/missing-model#high"] } },
        available,
      ),
    /Model is not available/,
  )
  assert.throws(
    () =>
      validateModelsConfig(
        { schema: 1, adapter: "opencode", budget: "large", roles: { "hardest tasks": ["inherit-parent"] } },
        available,
      ),
    /Unknown or retired role/,
  )
})

test("apply-models generates role agents and stays compatible with the installer", () => {
  const root = tempDir("pstack-models-")
  try {
    const homeDir = path.join(root, "home")
    const configDir = path.join(homeDir, ".config/opencode")
    installOpenCode({ configDir, homeDir })
    const available = [
      { providerID: "opencode", modelID: "claude-opus-5-5", variants: ["low", "medium", "high", "xhigh", "max"] },
      { providerID: "opencode", modelID: "claude-fable-5-2", variants: ["low", "medium", "high", "xhigh", "max"] },
      { providerID: "opencode", modelID: "gemini-4-neon", variants: ["low", "medium", "high", "xhigh"] },
    ]
    const config = buildDefaults("large", available).config
    const applied = applyModels({ configDir, config, available })
    assert.equal(applied.entries.length, 14)
    assert.equal(applied.files.length, 15)

    const configPath = path.join(configDir, "pstack/models.json")
    assert.ok(fs.existsSync(configPath))
    assert.deepEqual(JSON.parse(fs.readFileSync(configPath, "utf8")).roles, config.roles)

    const feature = fs.readFileSync(path.join(configDir, "agents/pstack-role-feature-refactoring.md"), "utf8")
    const featureParts = splitFrontmatter(feature, "feature role")
    assert.match(featureParts.yaml, /^name: pstack-role-feature-refactoring$/m)
    assert.match(featureParts.yaml, /^mode: subagent$/m)
    assert.match(featureParts.yaml, /^model: opencode\/claude-opus-5-5#xhigh$/m)
    assert.ok(featureParts.body.includes("Poteto subagent"))

    const runner = fs.readFileSync(path.join(configDir, "agents/pstack-role-arena-runners-1.md"), "utf8")
    const runnerParts = splitFrontmatter(runner, "runner role")
    assert.match(runnerParts.yaml, /^model: opencode\/claude-fable-5-2#high$/m)
    assert.ok(runnerParts.body.includes("pstack `arena runners` worker"))

    const judge = fs.readFileSync(path.join(configDir, "agents/pstack-role-arena-cross-judge-pool-2.md"), "utf8")
    const judgeParts = splitFrontmatter(judge, "judge role")
    assert.match(judgeParts.yaml, /^model: opencode\/gemini-4-neon#xhigh$/m)
    assert.match(judgeParts.yaml, /action: edit/)
    assert.match(judge, /never edit or write project files/)

    const summary = fs.readFileSync(path.join(configDir, "pstack/pstack-models.md"), "utf8")
    assert.ok(summary.includes("# budget: large (xhigh)"))
    assert.ok(summary.includes("arena runners: pstack-role-arena-runners-1 (opencode/claude-fable-5-2#high)"))

    const manifest = JSON.parse(fs.readFileSync(path.join(configDir, "pstack/manifest.json"), "utf8"))
    assert.ok(manifest.files["agents/pstack-role-feature-refactoring.md"])
    assert.ok(manifest.files["pstack/pstack-models.md"])

    const regenerated = generateOpenCode({ configDir, outDir: path.join(root, "regen") })
    assert.equal(regenerated.modelsConfigured, true)
    assert.equal(regenerated.counts.roleAgents, 14)
    for (const rel of [
      "agents/pstack-role-feature-refactoring.md",
      "agents/pstack-role-arena-runners-1.md",
      "pstack/pstack-models.md",
    ]) {
      assert.equal(sha256(fs.readFileSync(path.join(configDir, rel))), regenerated.manifest.files[rel])
    }
    const reinstall = installOpenCode({ configDir, homeDir })
    assert.equal(reinstall.added, 0)

    const aliasConfig = {
      schema: 1,
      adapter: "opencode",
      budget: "large",
      defaults: 3,
      roles: { "bug-fix": ["inherit-parent"] },
    }
    const aliasApplied = applyModels({ configDir, config: aliasConfig, available })
    assert.deepEqual(aliasApplied.files, ["agents/pstack-role-bug-fix.md", "pstack/pstack-models.md"])
    const aliasAgent = fs.readFileSync(path.join(configDir, "agents/pstack-role-bug-fix.md"), "utf8")
    assert.doesNotMatch(splitFrontmatter(aliasAgent, "alias").yaml, /^model:/m)
    assert.ok(!fs.existsSync(path.join(configDir, "agents/pstack-role-feature-refactoring.md")))
    assert.ok(!fs.existsSync(path.join(configDir, "agents/pstack-role-arena-runners-1.md")))
  } finally {
    fs.rmSync(root, { recursive: true, force: true })
  }
})

test("official cursor-team-kit deslop overrides an existing global deslop", () => {
  const root = tempDir("pstack-deslop-")
  try {
    const homeDir = path.join(root, "home")
    const configDir = path.join(homeDir, ".config/opencode")
    writeTree(path.join(homeDir, ".agents/skills/deslop"), {
      "SKILL.md": "---\nname: deslop\ndescription: local deslop\n---\nlocal body\n",
    })
    const installed = installOpenCode({ configDir, homeDir })
    assert.equal(installed.counts.skills, 61)
    assert.ok(
      installed.warnings.some((warning) => warning.includes("deslop") && warning.includes("overrides existing")),
    )
    assert.equal(
      fs.readFileSync(path.join(configDir, "skills/deslop/SKILL.md"), "utf8"),
      fs.readFileSync(path.join(PACKAGE_DIR, "vendor/cursor-team-kit/deslop/SKILL.md"), "utf8"),
    )
  } finally {
    fs.rmSync(root, { recursive: true, force: true })
  }
})

test("installer rejects unsafe manifest paths and preserves outside files", () => {
  const root = tempDir("pstack-traversal-")
  try {
    const homeDir = path.join(root, "home")
    const configDir = path.join(homeDir, ".config/opencode")
    installOpenCode({ configDir, homeDir })
    const victim = path.join(configDir, "..", "victim.txt")
    fs.writeFileSync(victim, "keep me\n")
    const manifestPath = path.join(configDir, "pstack/manifest.json")
    const manifest = JSON.parse(fs.readFileSync(manifestPath, "utf8"))
    manifest.files["../victim.txt"] = sha256("keep me\n")
    fs.writeFileSync(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`)

    assert.throws(
      () => installOpenCode({ configDir, homeDir }),
      /existing manifest is not a valid pstack OpenCode manifest/,
    )
    assert.equal(fs.readFileSync(victim, "utf8"), "keep me\n")
    installOpenCode({ configDir, homeDir, force: true })
    assert.equal(fs.readFileSync(victim, "utf8"), "keep me\n")
  } finally {
    fs.rmSync(root, { recursive: true, force: true })
  }
})

test("installer flags unmanaged pstack role agent files", () => {
  const root = tempDir("pstack-unmanaged-role-")
  try {
    const homeDir = path.join(root, "home")
    const configDir = path.join(homeDir, ".config/opencode")
    installOpenCode({ configDir, homeDir })
    writeTree(configDir, { "agents/pstack-role-rogue.md": "---\nname: pstack-role-rogue\n---\n" })
    assert.throws(
      () => installOpenCode({ configDir, homeDir }),
      /agents\/pstack-role-rogue\.md: unmanaged pstack role agent file/,
    )
  } finally {
    fs.rmSync(root, { recursive: true, force: true })
  }
})

test("apply-models refuses to orphan locally modified obsolete role files", () => {
  const root = tempDir("pstack-obsolete-role-")
  try {
    const homeDir = path.join(root, "home")
    const configDir = path.join(homeDir, ".config/opencode")
    installOpenCode({ configDir, homeDir })
    const available = [
      { providerID: "opencode", modelID: "claude-opus-5-5", variants: ["low", "medium", "high", "xhigh", "max"] },
      { providerID: "opencode", modelID: "gemini-4-neon", variants: ["low", "medium", "high", "xhigh"] },
    ]
    applyModels({
      configDir,
      available,
      config: {
        schema: 1,
        adapter: "opencode",
        budget: "large",
        defaults: 3,
        roles: {
          "bug-fix": ["opencode/claude-opus-5-5#xhigh"],
          hillclimb: ["opencode/gemini-4-neon#xhigh"],
        },
      },
    })
    const hillclimbPath = path.join(configDir, "agents/pstack-role-hillclimb.md")
    fs.appendFileSync(hillclimbPath, "\nlocal edit\n")
    const manifestPath = path.join(configDir, "pstack/manifest.json")
    const before = fs.readFileSync(manifestPath, "utf8")
    assert.throws(
      () =>
        applyModels({
          configDir,
          available,
          config: {
            schema: 1,
            adapter: "opencode",
            budget: "large",
            defaults: 3,
            roles: { "bug-fix": ["opencode/claude-opus-5-5#high"] },
          },
        }),
      /obsolete role files were modified locally: agents\/pstack-role-hillclimb\.md/,
    )
    assert.equal(fs.readFileSync(manifestPath, "utf8"), before)
    assert.ok(fs.existsSync(hillclimbPath))
    assert.equal(JSON.parse(before).files["agents/pstack-role-hillclimb.md"] !== undefined, true)
  } finally {
    fs.rmSync(root, { recursive: true, force: true })
  }
})

test("budget changes preserve customized role models", () => {
  const available = [
    { providerID: "opencode", modelID: "claude-opus-5-5", variants: ["low", "medium", "high", "xhigh", "max"] },
    { providerID: "opencode", modelID: "claude-fable-5-2", variants: ["low", "medium", "high", "xhigh", "max"] },
    { providerID: "opencode", modelID: "gemini-4-neon", variants: ["low", "medium", "high", "xhigh"] },
  ]
  const current = {
    schema: 1,
    adapter: "opencode",
    budget: "large",
    defaults: 3,
    roles: {
      "bug-fix": ["opencode-go/kimi-k3.1-pro#high"],
      "feature, refactoring": ["opencode/claude-opus-5-5#xhigh"],
    },
  }
  const next = buildDefaults("medium", available, current)
  assert.deepEqual(next.config.roles["bug-fix"], ["opencode-go/kimi-k3.1-pro#high"])
  assert.deepEqual(next.config.roles["feature, refactoring"], ["opencode/claude-opus-5-5#high"])

  const root = tempDir("pstack-defaults-cli-")
  try {
    const homeDir = path.join(root, "home")
    const configDir = path.join(homeDir, ".config/opencode")
    const binDir = path.join(root, "bin")
    fs.mkdirSync(binDir, { recursive: true })
    const fakeOpenCode = path.join(binDir, "opencode")
    fs.writeFileSync(
      fakeOpenCode,
      `#!/bin/sh\ncat <<'JSON'\n${JSON.stringify({
        data: available.map((model) => ({
          providerID: model.providerID,
          modelID: model.modelID,
          type: "chat",
          variants: model.variants.map((id) => ({ id })),
        })),
      })}\nJSON\n`,
    )
    fs.chmodSync(fakeOpenCode, 0o755)
    writeTree(configDir, { "pstack/models.json": `${JSON.stringify(current, null, 2)}\n` })
    const cli = spawnSync(
      process.execPath,
      [path.join(PACKAGE_DIR, "apply-models.mjs"), "defaults", "--budget", "medium", "--config-dir", configDir],
      {
        encoding: "utf8",
        env: { ...process.env, PATH: `${binDir}${path.delimiter}${process.env.PATH}` },
      },
    )
    assert.equal(cli.status, 0, cli.stderr)
    const proposed = JSON.parse(cli.stdout)
    assert.deepEqual(proposed.roles["bug-fix"], ["opencode-go/kimi-k3.1-pro#high"])
  } finally {
    fs.rmSync(root, { recursive: true, force: true })
  }
})

test("generated setup-pstack commands quote config paths with spaces", () => {
  const root = tempDir("pstack-quoting-")
  try {
    const configDir = path.join(root, "fake home with spaces/opencode")
    const outDir = path.join(root, "out")
    generateOpenCode({ configDir, outDir })
    const skill = fs.readFileSync(path.join(outDir, "skills/setup-pstack/SKILL.md"), "utf8")
    const commandLines = skill
      .split("\n")
      .filter((line) => line.startsWith("node ") && line.includes("apply-models.mjs"))
    assert.ok(commandLines.length >= 5)
    for (const line of commandLines) {
      assert.match(line, /^node "[^"]*apply-models\.mjs" /)
    }
    assert.ok(skill.includes(`node "${path.join(configDir, "pstack/tool/apply-models.mjs")}" detect`))
  } finally {
    fs.rmSync(root, { recursive: true, force: true })
  }
})

test("official check warns about duplicate Codex plugins even when the official plugin is absent", () => {
  const root = tempDir("pstack-official-")
  try {
    const binDir = path.join(root, "bin")
    fs.mkdirSync(binDir, { recursive: true })
    const fakeClaude = path.join(binDir, "claude")
    fs.writeFileSync(
      fakeClaude,
      `#!/bin/sh
if [ "$1" = "--version" ]; then echo "2.1.287"; exit 0; fi
if [ "$1" = "plugin" ] && [ "$2" = "list" ]; then echo "[]"; exit 0; fi
exit 1
`,
    )
    const fakeCodex = path.join(binDir, "codex")
    fs.writeFileSync(
      fakeCodex,
      `#!/bin/sh
if [ "$1" = "--version" ]; then echo "codex-cli 0.178.0"; exit 0; fi
if [ "$1" = "plugin" ] && [ "$2" = "list" ]; then
cat <<'JSON'
${JSON.stringify({
  installed: [
    {
      pluginId: "pstack@pstack",
      name: "pstack",
      marketplaceName: "pstack",
      version: "1.2.1",
      installed: true,
      enabled: true,
    },
  ],
  available: [],
})}
JSON
exit 0
fi
exit 1
`,
    )
    fs.chmodSync(fakeClaude, 0o755)
    fs.chmodSync(fakeCodex, 0o755)
    const result = spawnSync(process.execPath, [path.join(PACKAGE_DIR, "official.mjs")], {
      encoding: "utf8",
      env: { ...process.env, PATH: `${binDir}${path.delimiter}${process.env.PATH}` },
    })
    assert.equal(result.status, 0, result.stderr)
    assert.match(result.stdout, /codex: not installed \(pstack@cursor-plugins is not installed\)/)
    assert.match(result.stderr, /warning: another enabled pstack plugin exists in Codex: pstack@pstack 1\.2\.1/)
  } finally {
    fs.rmSync(root, { recursive: true, force: true })
  }
})

test("generates a native Antigravity plugin from official pstack", () => {
  const root = tempDir("pstack-agy-generate-")
  try {
    const configDir = path.join(root, ".gemini/config")
    const pluginDir = path.join(configDir, "plugins/pstack")
    const out1 = path.join(root, "out1")
    const out2 = path.join(root, "out2")
    const result1 = generateAntigravity({ configDir, pluginDir, outDir: out1 })
    const result2 = generateAntigravity({ configDir, pluginDir, outDir: out2 })

    assert.equal(result1.counts.skills, 60)
    assert.equal(result1.counts.agents, 2)
    assert.equal(result1.manifest.adapter, "antigravity")
    assert.equal(result1.manifest.source.commit, lock.commit)
    assert.equal(result1.manifest.source.version, lock.version)
    assert.deepEqual(result1.manifest.files, result2.manifest.files)

    const pluginJson = JSON.parse(fs.readFileSync(path.join(out1, "plugin.json"), "utf8"))
    assert.equal(pluginJson.name, "pstack")
    assert.equal(pluginJson.$schema, undefined)
    assert.equal(pluginJson.logo, "assets/logo.png")
    assert.ok(fs.existsSync(path.join(out1, "assets/logo.png")))
    assert.ok(!fs.existsSync(path.join(out1, "skills/deslop")))

    const sourceSkills = fs
      .readdirSync(path.join(DEFAULT_SOURCE, "skills"), { withFileTypes: true })
      .filter((entry) => entry.isDirectory())
      .map((entry) => entry.name)
      .sort()
    const installedSkills = fs
      .readdirSync(path.join(out1, "skills"), { withFileTypes: true })
      .filter((entry) => entry.isDirectory())
      .map((entry) => entry.name)
      .sort()
    assert.deepEqual(installedSkills, sourceSkills)

    const adapterPath = path.join(pluginDir, "pstack/antigravity-tools.md")
    for (const id of sourceSkills) {
      const sourceDir = path.join(DEFAULT_SOURCE, "skills", id)
      const installedDir = path.join(out1, "skills", id)
      assert.deepEqual(listFiles(installedDir), listFiles(sourceDir), `file list mismatch for ${id}`)
      const generated = fs.readFileSync(path.join(installedDir, "SKILL.md"), "utf8")
      const original = fs.readFileSync(path.join(sourceDir, "SKILL.md"), "utf8")
      assert.equal(splitFrontmatter(generated, id).raw, splitFrontmatter(original, id).raw)
      assert.match(generated, /Antigravity adapter: read/)
      assert.ok(generated.includes(adapterPath))
    }

    const executable = path.join(out1, "skills/show-me-your-work/scripts/log.sh")
    assert.ok(fs.statSync(executable).mode & 0o111, "executable bit was not preserved")

    const adapter = fs.readFileSync(path.join(out1, "pstack/antigravity-tools.md"), "utf8")
    for (const token of [
      "invoke_subagent",
      "ask_question",
      "update_steps",
      "send_message",
      'environment: "cloud"',
      "Skipped in Antigravity:",
      "pstack-models.mdc",
      "pstack-models.md",
      "Bugbot",
      "Automations",
    ]) {
      assert.ok(adapter.includes(token), `Antigravity adapter mapping missing ${token}`)
    }
    assert.ok(!adapter.includes("{{"), "adapter template placeholders remain")

    const setupSkill = fs.readFileSync(path.join(out1, "skills/setup-pstack/SKILL.md"), "utf8")
    assert.ok(setupSkill.includes(path.join(configDir, "pstack-models.md")))
    assert.ok(!setupSkill.includes("{{"), "setup-pstack template placeholders remain")

    const potetoAgent = fs.readFileSync(path.join(out1, "agents/poteto-agent.md"), "utf8")
    assert.doesNotMatch(splitFrontmatter(potetoAgent, "poteto-agent").yaml, /^(model|is_background):/m)
    assert.ok(potetoAgent.includes(path.join(pluginDir, "skills/poteto-mode/SKILL.md")))
    assert.ok(!potetoAgent.includes("~/.cursor/plugins/"))

    const sickoAgent = fs.readFileSync(path.join(out1, "agents/comment-sicko.md"), "utf8")
    assert.doesNotMatch(splitFrontmatter(sickoAgent, "comment-sicko").yaml, /^(model|is_background|permissions):/m)
    assert.match(sickoAgent, /read-only in Antigravity/)
  } finally {
    fs.rmSync(root, { recursive: true, force: true })
  }
})

test("installs Antigravity plugin idempotently with conflict checks and preserves user models file", () => {
  const root = tempDir("pstack-agy-install-")
  try {
    const homeDir = path.join(root, "home")
    const configDir = path.join(homeDir, ".gemini/config")
    const pluginDir = path.join(configDir, "plugins/pstack")
    const modelsFile = path.join(configDir, "pstack-models.md")
    writeTree(configDir, { "pstack-models.md": "bug-fix: pro\n" })

    const dry = installAntigravity({ configDir, homeDir, dryRun: true })
    assert.equal(dry.dryRun, true)
    assert.ok(!fs.existsSync(pluginDir), "dry-run should not create plugin directory")

    const first = installAntigravity({ configDir, homeDir })
    assert.equal(first.counts.skills, 60)
    assert.equal(first.counts.agents, 2)
    assert.equal(fs.readFileSync(modelsFile, "utf8"), "bug-fix: pro\n")

    const second = installAntigravity({ configDir, homeDir })
    assert.equal(second.added, 0)
    assert.equal(second.updated, 0)
    assert.equal(second.removed, 0)

    const agentPath = path.join(pluginDir, "agents/poteto-agent.md")
    fs.appendFileSync(agentPath, "\nlocal edit\n")
    assert.throws(
      () => installAntigravity({ configDir, homeDir }),
      /agents\/poteto-agent\.md: managed file was modified locally/,
    )

    writeTree(path.join(homeDir, ".agents/skills"), { "why/SKILL.md": "duplicate\n" })
    assert.throws(
      () => installAntigravity({ configDir, homeDir }),
      /possible double installation/,
    )
    fs.rmSync(path.join(homeDir, ".agents"), { recursive: true, force: true })

    // Existing ~/.claude/skills copies should not block Antigravity installs.
    writeTree(path.join(homeDir, ".claude/skills"), { "why/SKILL.md": "claude copy\n" })
    installAntigravity({ configDir, homeDir, force: true })
    assert.ok(!fs.readFileSync(agentPath, "utf8").includes("local edit"))
    assert.equal(fs.readFileSync(modelsFile, "utf8"), "bug-fix: pro\n")

    const manifestPath = path.join(pluginDir, "pstack/manifest.json")
    const manifest = JSON.parse(fs.readFileSync(manifestPath, "utf8"))
    const obsoleteRel = "skills/why/obsolete.txt"
    const obsoleteContent = "old file\n"
    writeTree(pluginDir, { [obsoleteRel]: obsoleteContent })
    manifest.files[obsoleteRel] = sha256(obsoleteContent)
    fs.writeFileSync(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`)
    const cleaned = installAntigravity({ configDir, homeDir })
    assert.equal(cleaned.removed, 1)
    assert.ok(!fs.existsSync(path.join(pluginDir, obsoleteRel)))
  } finally {
    fs.rmSync(root, { recursive: true, force: true })
  }
})

test("install.mjs supports --harness antigravity CLI", () => {
  const root = tempDir("pstack-agy-cli-")
  try {
    const configDir = path.join(root, ".gemini/config")
    const cli = spawnSync(
      process.execPath,
      [path.join(PACKAGE_DIR, "install.mjs"), "--harness", "antigravity", "--config-dir", configDir],
      { encoding: "utf8", env: { ...process.env, HOME: root } },
    )
    assert.equal(cli.status, 0, cli.stderr)
    assert.match(cli.stdout, /Installed pstack .* for Antigravity/)
    assert.ok(fs.existsSync(path.join(configDir, "plugins/pstack/plugin.json")))
  } finally {
    fs.rmSync(root, { recursive: true, force: true })
  }
})
