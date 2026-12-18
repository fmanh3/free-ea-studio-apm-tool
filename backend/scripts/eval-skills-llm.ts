import fs from "node:fs";
import path from "node:path";
import { createLlmProvider } from "../src/adapters/llmProvider";
import { loadSkillLlmEvalSuite, runSkillLlmEvaluations } from "../src/adapters/skillLlmEvaluator";

interface CliOptions {
  rootDir: string;
  provider?: string;
  model?: string;
  skillFilter?: string;
  caseIdFilter?: string;
  listOnly: boolean;
  outputJson: boolean;
}

function parseCliArgs(argv: string[]): CliOptions {
  const opts: CliOptions = {
    rootDir: path.resolve(__dirname, "../.."),
    listOnly: false,
    outputJson: false
  };

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "--root" && argv[i + 1]) {
      opts.rootDir = path.resolve(argv[i + 1]);
      i += 1;
    } else if (arg === "--provider" && argv[i + 1]) {
      opts.provider = argv[i + 1];
      i += 1;
    } else if (arg === "--model" && argv[i + 1]) {
      opts.model = argv[i + 1];
      i += 1;
    } else if (arg === "--skill" && argv[i + 1]) {
      opts.skillFilter = argv[i + 1];
      i += 1;
    } else if (arg === "--case" && argv[i + 1]) {
      opts.caseIdFilter = argv[i + 1];
      i += 1;
    } else if (arg === "--list") {
      opts.listOnly = true;
    } else if (arg === "--json") {
      opts.outputJson = true;
    }
  }
  return opts;
}

async function main(): Promise<void> {
  const opts = parseCliArgs(process.argv.slice(2));

  if (opts.listOnly) {
    const suite = loadSkillLlmEvalSuite(opts.rootDir);
    const missingSkills: string[] = [];
    const filtered = suite.cases.filter(tc => {
      if (opts.skillFilter && tc.skill !== opts.skillFilter) return false;
      if (opts.caseIdFilter && tc.id !== opts.caseIdFilter) return false;
      return true;
    });
    for (const tc of filtered) {
      const skillFile = path.join(opts.rootDir, ".github", "skills", tc.skill, "SKILL.md");
      if (!fs.existsSync(skillFile)) {
        missingSkills.push(skillFile);
      }
    }
    if (missingSkills.length > 0) {
      console.error(`[SKILL LLM EVAL] Saknade SKILL.md-filer: ${missingSkills.join(", ")}`);
      process.exit(1);
    }
    if (opts.outputJson) {
      console.log(JSON.stringify({ totalCases: filtered.length, cases: filtered }, null, 2));
    } else {
      console.log(`Loaded ${filtered.length} on-demand skill LLM evaluation case(s):`);
      for (const tc of filtered) {
        console.log(`- ${tc.id} (${tc.skill})`);
      }
    }
    return;
  }

  const provider = createLlmProvider({
    mode: opts.provider,
    openAiModel: opts.model,
    vertexModel: opts.model
  });

  const report = await runSkillLlmEvaluations({
    rootDir: opts.rootDir,
    provider,
    skillFilter: opts.skillFilter,
    caseIdFilter: opts.caseIdFilter
  });

  if (opts.outputJson) {
    console.log(JSON.stringify(report, null, 2));
  } else {
    for (const res of report.results) {
      const tag = res.passed ? "[PASS]" : "[FAIL]";
      console.log(`${tag} ${res.id} (${res.skill})${res.passed ? "" : ` -> ${res.failures.join(" ")}`}`);
    }
    for (const err of report.errors) {
      console.error(`[SKILL LLM EVAL] ${err}`);
    }
    console.log(
      `Skill LLM eval finished (provider=${report.providerMode}): ${report.passedCases}/${report.totalCases} passed.`
    );
  }

  if (!report.ok) {
    process.exit(1);
  }
}

void main();
