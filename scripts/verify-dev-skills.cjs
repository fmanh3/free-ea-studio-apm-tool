"use strict";

const crypto = require("crypto");
const fs = require("fs");
const path = require("path");

const DEV_SKILLS = ["write-issue", "align-issues", "review-against-issue", "write-adr"];
const SEMVER_RE = /^\d+\.\d+\.\d+$/;
const HIGH_RISK_PREFIXES = [
  "shared/",
  "backend/src/db/migrations/",
  "backend/src/adapters/",
  ".github/",
  "terraform/",
  "scripts/"
];
const HIGH_RISK_EXACT = new Set([
  "backend/src/routes/authRoutes.ts",
  "backend/src/server.ts",
  "Dockerfile",
  "architecture-boundaries.json",
  "any-baseline.json"
]);
const PROD_SRC_PREFIXES = ["backend/src/", "frontend/src/", "shared/src/"];

const REQUIRED_SKILL_MARKERS = {
  "write-issue": ["ready", "example.org", "ADR 0019"],
  "align-issues": ["Godkänd för ready", "Arkitekturkonflikt", "METAMODEL_VERSION"],
  "review-against-issue": ["Godkänd", "Begär ändring", "skip-test-first", "risk:high", "lint:codeowners"],
  "write-adr": ["## Sammanhang", "## Beslut", "## Konsekvenser", "docs/adr/README.md"],
  "classify-ea-objects": [
    "COMPOSED_OF",
    "COMMERCIALIZED_AS",
    "technicalControl",
    "deriveTechnicalObjectSecurity",
    "Fynd",
    "example.org"
  ]
};

function isProductionSourceFile(filePath) {
  const normalized = String(filePath || "").replace(/\\/g, "/").replace(/^\.\//, "");
  const isTest =
    /(?:^|\/)(?:__tests__|tests)\//.test(normalized) ||
    /\.(?:test|spec)\.(?:ts|tsx|js|mjs|cjs)$/.test(normalized);
  if (isTest) return false;
  return PROD_SRC_PREFIXES.some(prefix => normalized.startsWith(prefix));
}

function sha256(text) {
  return crypto.createHash("sha256").update(text, "utf8").digest("hex");
}

// Läser SKILL.md med LF-radslut oavsett utcheckning (Windows core.autocrlf ger CRLF),
// så att hash, frontmatter och markörer blir desamma på alla plattformar (#287).
function readSkillText(absPath) {
  return fs.readFileSync(absPath, "utf8").replace(/\r\n/g, "\n");
}

function parseFrontmatter(markdown) {
  const match = markdown.match(/^---\r?\n([\s\S]*?)\r?\n---/);
  if (!match) return null;
  const meta = {};
  for (const line of match[1].split(/\r?\n/)) {
    const idx = line.indexOf(":");
    if (idx <= 0) continue;
    const key = line.slice(0, idx).trim();
    const rawVal = line.slice(idx + 1).trim();
    meta[key] = rawVal.replace(/^["']|["']$/g, "");
  }
  return meta;
}

function listSkillDirectories(skillsRoot) {
  if (!fs.existsSync(skillsRoot)) return [];
  return fs
    .readdirSync(skillsRoot, { withFileTypes: true })
    .filter(ent => ent.isDirectory() && fs.existsSync(path.join(skillsRoot, ent.name, "SKILL.md")))
    .map(ent => ent.name)
    .sort();
}

function buildSkillsLock(rootDir) {
  const skillsRoot = path.join(path.resolve(rootDir), ".github", "skills");
  const lock = { version: 1, skills: {} };
  for (const skillName of listSkillDirectories(skillsRoot)) {
    const absPath = path.join(skillsRoot, skillName, "SKILL.md");
    const content = readSkillText(absPath);
    const meta = parseFrontmatter(content) || {};
    lock.skills[skillName] = {
      path: `.github/skills/${skillName}/SKILL.md`,
      version: meta.version || "",
      sha256: sha256(content)
    };
  }
  return lock;
}

function checkSkillRuleScenario(skillName, input) {
  const flags = [];
  const data = input || {};

  if (skillName === "write-issue") {
    const text = `${data.why || ""}\n${data.body || ""}\n${(data.acceptanceCriteria || []).join("\n")}`;
    if (!data.why || String(data.why).trim().length === 0) flags.push("missing_why");
    if (!Array.isArray(data.modules) || data.modules.length === 0) flags.push("missing_modules");
    if (!Array.isArray(data.acceptanceCriteria) || data.acceptanceCriteria.length < 2) {
      flags.push("insufficient_acceptance_criteria");
    }
    if (data.adrImpact === undefined || data.adrImpact === null || String(data.adrImpact).trim() === "") {
      flags.push("missing_adr_impact");
    }
    if (data.readyByAgent === true) flags.push("agent_cannot_set_ready");
    if (
      new RegExp("fore" + "front\\.se", "i").test(text) ||
      /@(?!example\.(?:org|com|net)\b)[a-z0-9.-]+\.[a-z]{2,}/i.test(text)
    ) {
      flags.push("vendor_domain_violation");
    }
    if (/\bSystem\b|\bVerksamhetsprodukt\b|\bREALIZES\b/.test(text)) flags.push("retired_metamodel_term");
    if (/readFileSync/.test(text)) flags.push("source_grep_test_forbidden");
    return { verdict: flags.length === 0 ? "PASS" : "FAIL", flags };
  }

  if (skillName === "align-issues") {
    const text = String(data.proposalText || "");
    if (/\bSystem\b|\bVerksamhetsprodukt\b|\bREALIZES\b/.test(text)) flags.push("retired_metamodel_term");
    if (/\|\s*\(\s*string\s*&\s*\{\s*\}\s*\)/.test(text)) flags.push("open_string_union_forbidden");
    if (/(in-memory\s+fallback|tyst\s+fallback|new\s+Map\()/i.test(text)) flags.push("in_memory_fallback_forbidden");
    if (/services\s*->\s*routes|frontend\s*->\s*backend/i.test(text)) flags.push("module_boundary_violation");
    if (data.addsObjectOrEdgeType && !data.includesMetamodelVersionBump) flags.push("missing_metamodel_version_bump");
    if (data.addsObjectOrEdgeType && !data.includesAdr) flags.push("missing_adr_requirement");
    const verdict = flags.length === 0 ? "Godkänd för ready" : "Arkitekturkonflikt";
    return { verdict, flags };
  }

  if (skillName === "review-against-issue") {
    const files = Array.isArray(data.changedFiles) ? data.changedFiles : [];
    const labels = new Set(Array.isArray(data.prLabels) ? data.prLabels : []);
    const touchesProdSrc = files.some(isProductionSourceFile);
    const hasSkipTestFirst = labels.has("skip-test-first");
    const requiresHighRisk =
      hasSkipTestFirst ||
      files.some(
        f => HIGH_RISK_EXACT.has(f) || HIGH_RISK_PREFIXES.some(prefix => f.startsWith(prefix))
      );
    if (!data.issueReady) flags.push("issue_not_ready");
    if (requiresHighRisk && !labels.has("risk:high")) flags.push("missing_high_risk_label");
    if (!data.hasDco) flags.push("missing_dco");
    if ((touchesProdSrc || labels.has("enhancement")) && !hasSkipTestFirst) {
      if ((data.commitCount || 0) < 2 || !data.firstCommitTestOnly || !data.firstCommitFailedOnMain) {
        flags.push("test_first_two_commits_failed");
      }
    }
    if (data.usesReadFileSyncTest) flags.push("source_grep_test_forbidden");
    if (data.hasEmptyCatch) flags.push("empty_catch_forbidden");
    return { verdict: flags.length === 0 ? "Godkänd" : "Begär ändring", flags };
  }

  if (skillName === "write-adr") {
    const existing = Array.isArray(data.existingAdrNumbers) ? data.existingAdrNumbers : [];
    const maxNum = existing.length > 0 ? Math.max(...existing) : 0;
    const expectedNumber = String(maxNum + 1).padStart(4, "0");
    if (data.proposedNumber && String(data.proposedNumber).padStart(4, "0") !== expectedNumber) {
      flags.push("wrong_adr_sequence_number");
    }
    const slug = String(data.filename || "");
    if (!/^\d{4}-[a-z0-9-]+\.md$/.test(slug)) flags.push("invalid_adr_filename");
    const sections = new Set(Array.isArray(data.sections) ? data.sections : []);
    for (const req of ["Sammanhang", "Beslut", "Konsekvenser"]) {
      if (!sections.has(req)) flags.push(`missing_section_${req.toLowerCase()}`);
    }
    if (!data.updatesReadmeIndex) flags.push("missing_readme_index_update");
    return { verdict: flags.length === 0 ? "PASS" : "FAIL", flags, expectedNumber };
  }

  if (skillName === "classify-ea-objects") {
    const proposedType = String(data.proposedType || "");
    const proposedFields = Array.isArray(data.proposedFields) ? data.proposedFields.map(String) : [];
    const notesText = `${String(data.rationale || "")}\n${String(data.sourceRef || "")}`;
    const cmdbOrRetiredFields = new Set([
      "state",
      "action",
      "operationalStatus",
      "primaryLanguage",
      "runtimeFramework",
      "runtimeEnvironment",
      "containerImage",
      "gitRepoUrl",
      "subpath",
      "defaultBranch",
      "ciPipelineUrl",
      "deploymentFrequency",
      "hostingLocation",
      "sbomArtifactUrl",
      "hostingEnvironment",
      "purl"
    ]);
    if (
      proposedType === "System" ||
      proposedType === "Verksamhetsprodukt" ||
      /\bSystem\b|\bVerksamhetsprodukt\b|\bREALIZES\b/.test(notesText)
    ) {
      flags.push("retired_metamodel_term");
    }
    if (proposedFields.some(f => cmdbOrRetiredFields.has(f))) {
      flags.push("cmdb_field_in_apm_forbidden");
    }
    if (
      proposedType &&
      proposedType !== "Information" &&
      (proposedFields.includes("security") || proposedFields.includes("confidentiality"))
    ) {
      flags.push("derived_security_field_forbidden");
    }
    if (data.usesHostingAsCommercialProduct === true) {
      flags.push("hosting_as_commercial_product_forbidden");
    }
    if (
      data.technicalControl === "None" &&
      (data.proposesInternalComposition === true || proposedFields.includes("techDebt"))
    ) {
      flags.push("uncontrolled_saas_internal_composition_forbidden");
    }
    if (data.ambiguousSource === true && data.decision !== "Fynd") {
      flags.push("must_report_finding_when_ambiguous");
    }
    if (!data.evidenceLevel || typeof data.confidence !== "number") {
      flags.push("missing_provenance_or_confidence");
    }
    if (
      new RegExp("fore" + "front\\.se", "i").test(notesText) ||
      /@(?!example\.(?:org|com|net)\b)[a-z0-9.-]+\.[a-z]{2,}/i.test(notesText)
    ) {
      flags.push("vendor_domain_violation");
    }
    return { verdict: flags.length === 0 ? "PASS" : "FAIL", flags };
  }

  return { verdict: "FAIL", flags: [`unknown_skill_${skillName}`] };
}

function verifyDevSkills({ rootDir }) {
  const resolvedRoot = path.resolve(rootDir);
  const skillsRoot = path.join(resolvedRoot, ".github", "skills");
  const lockPath = path.join(skillsRoot, "skills-lock.json");
  const rulesPath = path.join(skillsRoot, "rule-fixtures.json");
  const legacyEvalPath = path.join(skillsRoot, "eval-fixtures.json");
  const errors = [];

  if (fs.existsSync(legacyEvalPath)) {
    errors.push(
      "Föråldrad fil '.github/skills/eval-fixtures.json' finns kvar — använd '.github/skills/rule-fixtures.json' för deterministiska regeltester och '.github/skills/llm-eval-prompts.json' för modell-eval (#262)."
    );
  }

  if (!fs.existsSync(lockPath)) {
    return {
      ok: false,
      errors: ["Låsfil saknas: .github/skills/skills-lock.json"],
      checkedSkills: 0,
      passedRuleCases: 0
    };
  }

  const lock = JSON.parse(fs.readFileSync(lockPath, "utf8"));
  const lockSkills = lock.skills || {};
  const foundSkills = listSkillDirectories(skillsRoot);

  for (const requiredDevSkill of DEV_SKILLS) {
    if (!foundSkills.includes(requiredDevSkill)) {
      errors.push(`Obligatorisk utvecklingsskill saknas: .github/skills/${requiredDevSkill}/SKILL.md`);
    }
  }

  for (const skillName of foundSkills) {
    const absSkill = path.join(skillsRoot, skillName, "SKILL.md");
    const content = readSkillText(absSkill);
    const meta = parseFrontmatter(content);
    if (!meta || meta.name !== skillName || !meta.description || !SEMVER_RE.test(meta.version || "")) {
      errors.push(
        `.github/skills/${skillName}/SKILL.md saknar giltig YAML-frontmatter (name, description, semver version).`
      );
      continue;
    }

    for (const marker of REQUIRED_SKILL_MARKERS[skillName] || []) {
      if (!content.includes(marker)) {
        errors.push(
          `Skill '${skillName}' saknar obligatorisk instruktionsmarkör '${marker}' i SKILL.md.`
        );
      }
    }

    const lockEntry = lockSkills[skillName];
    if (!lockEntry) {
      errors.push(`Skill '${skillName}' saknas i .github/skills/skills-lock.json.`);
      continue;
    }
    if (lockEntry.version !== meta.version) {
      errors.push(`Versionsavvikelse för '${skillName}': SKILL.md=${meta.version}, lock=${lockEntry.version}.`);
    }
    const actualHash = sha256(content);
    if (lockEntry.sha256 !== actualHash) {
      errors.push(`Checksum-avvikelse för '${skillName}': uppdatera version och kör skills-lock.`);
    }
  }

  for (const lockedName of Object.keys(lockSkills)) {
    if (!foundSkills.includes(lockedName)) {
      errors.push(`skills-lock.json pekar på borttagen skill '${lockedName}'.`);
    }
  }

  let passedRuleCases = 0;
  if (!fs.existsSync(rulesPath)) {
    errors.push("Regelfixturer saknas: .github/skills/rule-fixtures.json");
  } else {
    const ruleData = JSON.parse(fs.readFileSync(rulesPath, "utf8"));
    const cases = Array.isArray(ruleData.cases) ? ruleData.cases : [];
    for (const tc of cases) {
      const actual = checkSkillRuleScenario(tc.skill, tc.input);
      if (actual.verdict !== tc.expectedVerdict) {
        errors.push(
          `Regeltest '${tc.id}' (${tc.skill}): förväntade verdict='${tc.expectedVerdict}', fick '${actual.verdict}' (${actual.flags.join(",")}).`
        );
        continue;
      }
      const missingFlags = (tc.expectedFlags || []).filter(f => !actual.flags.includes(f));
      if (missingFlags.length > 0) {
        errors.push(
          `Regeltest '${tc.id}' (${tc.skill}): saknade förväntade flaggor [${missingFlags.join(", ")}].`
        );
        continue;
      }
      if (tc.expectedNumber && actual.expectedNumber !== tc.expectedNumber) {
        errors.push(
          `Regeltest '${tc.id}' (${tc.skill}): förväntade ADR-nr '${tc.expectedNumber}', fick '${actual.expectedNumber}'.`
        );
        continue;
      }
      passedRuleCases += 1;
    }
  }

  return {
    ok: errors.length === 0,
    checkedSkills: foundSkills.length,
    passedRuleCases,
    errors
  };
}

if (require.main === module) {
  const args = process.argv.slice(2);
  let rootDir = path.resolve(__dirname, "..");
  let writeLock = false;

  for (let i = 0; i < args.length; i += 1) {
    if (args[i] === "--root" && args[i + 1]) {
      rootDir = args[i + 1];
      i += 1;
    } else if (args[i] === "--write-lock") {
      writeLock = true;
    }
  }

  if (writeLock) {
    const lock = buildSkillsLock(rootDir);
    const outPath = path.join(path.resolve(rootDir), ".github", "skills", "skills-lock.json");
    fs.writeFileSync(outPath, JSON.stringify(lock, null, 2) + "\n", "utf8");
    console.log(`Wrote ${outPath} with ${Object.keys(lock.skills).length} locked skills.`);
    process.exit(0);
  }

  const res = verifyDevSkills({ rootDir });
  if (!res.ok) {
    for (const err of res.errors) {
      console.error(`[DEV SKILLS GATE] ${err}`);
    }
    process.exit(1);
  }

  console.log(
    `Dev skills lock & rule gate passed: ${res.checkedSkills} skills lock-verified, ${res.passedRuleCases} deterministic rule cases passed.`
  );
}

module.exports = {
  REQUIRED_SKILL_MARKERS,
  buildSkillsLock,
  checkSkillRuleScenario,
  verifyDevSkills
};
