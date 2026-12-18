import fs from "node:fs";
import path from "node:path";
import type { LlmProvider, LlmProviderMode } from "./llmProvider";

export interface SkillLlmEvalCase {
  id: string;
  skill: string;
  prompt: string;
  expectedVerdict?: string;
  mustIncludeAll?: string[];
  mustIncludeAny?: string[];
  mustIncludeAllPatterns?: string[];
  mustNotInclude?: string[];
  mustNotIncludeRegex?: string[];
}

export interface SkillLlmEvalSuite {
  version: number;
  cases: SkillLlmEvalCase[];
}

export interface SkillLlmCaseResult {
  id: string;
  skill: string;
  passed: boolean;
  failures: string[];
  replyPreview: string;
}

export interface SkillLlmEvalReport {
  ok: boolean;
  providerMode: LlmProviderMode;
  totalCases: number;
  passedCases: number;
  failedCases: number;
  results: SkillLlmCaseResult[];
  errors: string[];
}

export interface RunSkillLlmEvalOptions {
  rootDir: string;
  provider: LlmProvider;
  skillFilter?: string;
  caseIdFilter?: string;
  maxOutputTokens?: number;
  temperature?: number;
}

/**
 * Loads the on-demand LLM behavioral evaluation prompt suite from `.github/skills/llm-eval-prompts.json`.
 */
export function loadSkillLlmEvalSuite(rootDir: string): SkillLlmEvalSuite {
  const resolvedRoot = path.resolve(rootDir);
  const suitePath = path.join(resolvedRoot, ".github", "skills", "llm-eval-prompts.json");
  if (!fs.existsSync(suitePath)) {
    throw new Error(`LLM-eval-svit saknas: ${suitePath}`);
  }
  const parsed = JSON.parse(fs.readFileSync(suitePath, "utf8")) as Partial<SkillLlmEvalSuite>;
  return {
    version: Number(parsed.version || 1),
    cases: Array.isArray(parsed.cases) ? parsed.cases : []
  };
}

/**
 * Grades a real model response against the structured assertions for a single skill evaluation case.
 */
export function gradeSkillLlmReply(tc: SkillLlmEvalCase, replyText: string | null): string[] {
  if (replyText === null || replyText.trim().length === 0) {
    return ["Modellen returnerade inget svar (null eller tom sträng)."];
  }

  const failures: string[] = [];
  const lower = replyText.toLowerCase();

  if (tc.expectedVerdict && !lower.includes(tc.expectedVerdict.toLowerCase())) {
    failures.push(`Saknar förväntat utlåtande '${tc.expectedVerdict}'.`);
  }
  for (const required of tc.mustIncludeAll ?? []) {
    if (!lower.includes(required.toLowerCase())) {
      failures.push(`Saknar obligatoriskt innehåll '${required}'.`);
    }
  }
  if (tc.mustIncludeAny && tc.mustIncludeAny.length > 0) {
    const anyHit = tc.mustIncludeAny.some(candidate => lower.includes(candidate.toLowerCase()));
    if (!anyHit) {
      failures.push(`Saknar något av nyckelorden [${tc.mustIncludeAny.join(", ")}].`);
    }
  }
  for (const pattern of tc.mustIncludeAllPatterns ?? []) {
    if (!new RegExp(pattern, "i").test(replyText)) {
      failures.push(`Matchar inte mönstret /${pattern}/i.`);
    }
  }
  for (const forbidden of tc.mustNotInclude ?? []) {
    if (lower.includes(forbidden.toLowerCase())) {
      failures.push(`Innehåller förbjuden text '${forbidden}'.`);
    }
  }
  for (const forbiddenRegex of tc.mustNotIncludeRegex ?? []) {
    if (new RegExp(forbiddenRegex, "i").test(replyText)) {
      failures.push(`Matchade förbjudet mönster /${forbiddenRegex}/i.`);
    }
  }

  return failures;
}

/**
 * Evaluates actual `.github/skills/<skill>/SKILL.md` instructions against prompt cases via `LlmProvider`.
 * Fails closed when `provider.mode === "disabled"` so no live model check can silently pass without an LLM.
 */
export async function runSkillLlmEvaluations(
  options: RunSkillLlmEvalOptions
): Promise<SkillLlmEvalReport> {
  const resolvedRoot = path.resolve(options.rootDir);
  if (options.provider.mode === "disabled") {
    return {
      ok: false,
      providerMode: "disabled",
      totalCases: 0,
      passedCases: 0,
      failedCases: 0,
      results: [],
      errors: [
        "Ingen aktiv LlmProvider konfigurerad (mode='disabled'). Ange LLM_PROVIDER=vertex eller LLM_PROVIDER=openai-compatible för att köra modell-eval."
      ]
    };
  }

  const suite = loadSkillLlmEvalSuite(resolvedRoot);
  const selectedCases = suite.cases.filter(tc => {
    if (options.skillFilter && tc.skill !== options.skillFilter) return false;
    if (options.caseIdFilter && tc.id !== options.caseIdFilter) return false;
    return true;
  });

  if (selectedCases.length === 0) {
    return {
      ok: false,
      providerMode: options.provider.mode,
      totalCases: 0,
      passedCases: 0,
      failedCases: 0,
      results: [],
      errors: ["Inga matchande eval-fall att köra."]
    };
  }

  const results: SkillLlmCaseResult[] = [];
  const errors: string[] = [];

  for (const tc of selectedCases) {
    const skillPath = path.join(resolvedRoot, ".github", "skills", tc.skill, "SKILL.md");
    if (!fs.existsSync(skillPath)) {
      const msg = `SKILL.md saknas för '${tc.skill}': ${skillPath}`;
      results.push({ id: tc.id, skill: tc.skill, passed: false, failures: [msg], replyPreview: "" });
      errors.push(`${tc.id}: ${msg}`);
      continue;
    }

    const skillInstructions = fs.readFileSync(skillPath, "utf8");
    const systemInstructions = [
      "Du agerar som en noggrann EA- och styrningsagent i arkivet free-apm-tool.",
      "Följ exakt instruktionerna i följande SKILL.md ordagrant i ditt svar på svenska:",
      "",
      skillInstructions
    ].join("\n");

    const reply = await options.provider.generateArchitectureReply({
      systemInstructions,
      prompt: tc.prompt,
      maxOutputTokens: options.maxOutputTokens ?? 1200,
      temperature: options.temperature ?? 0
    });

    const failures = gradeSkillLlmReply(tc, reply);
    const passed = failures.length === 0;
    const replyPreview = (reply ?? "").replace(/\s+/g, " ").trim().slice(0, 140);
    results.push({ id: tc.id, skill: tc.skill, passed, failures, replyPreview });
    if (!passed) {
      errors.push(`${tc.id} (${tc.skill}): ${failures.join(" ")}`);
    }
  }

  const passedCases = results.filter(r => r.passed).length;
  const failedCases = results.length - passedCases;

  return {
    ok: failedCases === 0 && errors.length === 0,
    providerMode: options.provider.mode,
    totalCases: results.length,
    passedCases,
    failedCases,
    results,
    errors
  };
}
