import assert from "node:assert/strict"
import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import test from "node:test"
import { fileURLToPath } from "node:url"
import { DEFAULT_SOURCE, generateOpenCode, sha256, splitFrontmatter } from "../generate.mjs"
import { installOpenCode } from "../install.mjs"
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
    assert.ok(setupSkill.includes("apply-models.mjs detect"))
    assert.ok(setupSkill.includes("apply-models.mjs defaults --budget"))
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
    assert.equal(second.updated, first.added)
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
