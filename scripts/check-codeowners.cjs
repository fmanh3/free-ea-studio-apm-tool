"use strict";

const fs = require("fs");
const path = require("path");

const FORBIDDEN_LAYER_PATTERNS = new Set([
  "/backend/src/db",
  "/backend/src/db/",
  "/backend/src/db/repos",
  "/backend/src/db/repos/",
  "/backend/src/services",
  "/backend/src/services/",
  "/backend/src/routes",
  "/backend/src/routes/",
  "/backend/src/adapters",
  "/backend/src/adapters/",
  "/frontend/src/apm-lens",
  "/frontend/src/apm-lens/"
]);

const REQUIRED_MODULE_ANCHORS = {
  1: ["/shared/", "/backend/src/db/repos/graphRepo.ts", "/backend/src/routes/graphRoutes.ts"],
  2: ["/backend/src/db/repos/portfolioRepo.ts", "/backend/src/routes/stewardshipAndLifecycleRoutes.ts"],
  3: [
    "/backend/src/db/repos/governanceRepo.ts",
    "/backend/src/services/proposalsEngine.ts",
    "/backend/src/routes/governanceRoutes.ts"
  ],
  4: [
    "/backend/src/db/repos/transformationRepo.ts",
    "/backend/src/services/transformationProposalEffects.ts",
    "/backend/src/routes/procurementRoutes.ts"
  ],
  5: [
    "/backend/src/db/repos/workspaceRepo.ts",
    "/backend/src/routes/workspaceRoutes.ts",
    "/frontend/src/ea-studio/"
  ],
  6: ["/backend/src/mcp/", "/backend/src/adapters/llmProvider.ts"],
  7: ["/backend/src/db/repos/sessionRepo.ts", "/backend/src/routes/authRoutes.ts"]
};

function isAgentOrBotHandle(handle) {
  return /(?:-agent|-bot|\[bot\])$/i.test(String(handle || "").trim());
}

function checkCodeowners({ rootDir, codeownersPath, requireTwoOwners = false } = {}) {
  const resolvedRoot = path.resolve(rootDir || path.resolve(__dirname, ".."));
  const resolvedCodeowners = path.resolve(
    codeownersPath || path.join(resolvedRoot, ".github", "CODEOWNERS")
  );
  const errors = [];

  if (!fs.existsSync(resolvedCodeowners)) {
    return {
      ok: false,
      mode: requireTwoOwners ? "multi-owner" : "solo-owner",
      humanOwners: [],
      coveredModules: [],
      checkedRules: 0,
      errors: [`CODEOWNERS-fil saknas: '${resolvedCodeowners}'.`]
    };
  }

  const raw = fs.readFileSync(resolvedCodeowners, "utf8");
  const lines = raw.split(/\r?\n/);

  const rulesByModule = new Map();
  for (let m = 1; m <= 7; m += 1) {
    rulesByModule.set(m, []);
  }

  const distinctHumanOwners = new Set();
  let currentModule = null;
  let checkedRules = 0;

  for (let idx = 0; idx < lines.length; idx += 1) {
    const lineNo = idx + 1;
    const rawLine = lines[idx];
    const trimmed = rawLine.trim();
    if (!trimmed) continue;

    if (trimmed.startsWith("#")) {
      const modMatch = trimmed.match(/^#\s*Modul\s+([1-7])\b/i);
      if (modMatch) {
        currentModule = Number(modMatch[1]);
      } else if (/^#\s*(?:Övergripande|Overgripande|Fallback)\b/i.test(trimmed)) {
        currentModule = null;
      }
      continue;
    }

    const codePart = rawLine.split("#")[0].trim();
    if (!codePart) continue;

    const tokens = codePart.split(/\s+/).filter(Boolean);
    const pattern = tokens[0];
    const ownerTokens = tokens.slice(1);
    checkedRules += 1;

    if (ownerTokens.length === 0) {
      errors.push(`Rad ${lineNo} ('${pattern}'): saknar ägare (@användare).`);
      continue;
    }

    if (FORBIDDEN_LAYER_PATTERNS.has(pattern)) {
      errors.push(
        `Rad ${lineNo}: horisontell lagermall '${pattern}' är förbjuden i CODEOWNERS — lista konkreta domänfiler under Modul 1–7.`
      );
    }

    const ruleHumanSet = new Set();
    for (const ownerToken of ownerTokens) {
      if (!ownerToken.startsWith("@") || ownerToken.length < 2) {
        errors.push(`Rad ${lineNo} ('${pattern}'): ogiltig ägarreferens '${ownerToken}' (måste börja med @).`);
        continue;
      }
      const handle = ownerToken.slice(1);
      if (isAgentOrBotHandle(handle)) {
        errors.push(
          `Rad ${lineNo} ('${pattern}'): agent- eller botkonto '${ownerToken}' får aldrig anges i CODEOWNERS (ADR 0009).`
        );
        continue;
      }
      if (!/^[A-Za-z0-9][A-Za-z0-9_-]*(?:\/[A-Za-z0-9][A-Za-z0-9_-]*)?$/.test(handle)) {
        errors.push(`Rad ${lineNo} ('${pattern}'): ogiltigt GitHub-kontonamn '${ownerToken}'.`);
        continue;
      }
      const normalized = handle.toLowerCase();
      ruleHumanSet.add(normalized);
      distinctHumanOwners.add(normalized);
    }

    if (pattern !== "*") {
      if (!pattern.startsWith("/")) {
        errors.push(`Rad ${lineNo} ('${pattern}'): sökvägar i CODEOWNERS måste börja med '/'.`);
      } else if (/[*?]/.test(pattern)) {
        errors.push(`Rad ${lineNo} ('${pattern}'): jokertecken (* eller ?) är inte tillåtna i konkreta domänregler.`);
      } else {
        const relPath = pattern.replace(/^\/+/, "").replace(/\/+$/, "");
        const absTarget = path.resolve(resolvedRoot, relPath);
        if (!absTarget.startsWith(resolvedRoot + path.sep)) {
          errors.push(`Rad ${lineNo} ('${pattern}'): sökväg pekar utanför repots rot.`);
        } else if (!fs.existsSync(absTarget)) {
          errors.push(`Rad ${lineNo} ('${pattern}'): sökvägen finns inte på disk (${relPath}).`);
        } else {
          const stat = fs.statSync(absTarget);
          if (pattern.endsWith("/") && !stat.isDirectory()) {
            errors.push(`Rad ${lineNo} ('${pattern}'): slutar med '/' men är inte en katalog.`);
          } else if (!pattern.endsWith("/") && stat.isDirectory()) {
            errors.push(`Rad ${lineNo} ('${pattern}'): är en katalog och måste sluta med '/'.`);
          }
        }
      }

      if (currentModule === null) {
        errors.push(
          `Rad ${lineNo} ('${pattern}'): ligger utanför '# Modul 1'..'# Modul 7'-sektion (alla domänsökvägar ska höra till en modul).`
        );
      }
    }

    if (currentModule !== null) {
      rulesByModule.get(currentModule).push({
        lineNo,
        pattern,
        humanOwners: Array.from(ruleHumanSet).sort()
      });
    }
  }

  const coveredModules = [];
  for (let m = 1; m <= 7; m += 1) {
    const modRules = rulesByModule.get(m);
    if (modRules.length === 0) {
      errors.push(`Saknar regler för Modul ${m} i CODEOWNERS (# Modul ${m}: ...).`);
      continue;
    }
    coveredModules.push(m);
    const modPatterns = new Set(modRules.map(r => r.pattern));
    for (const anchor of REQUIRED_MODULE_ANCHORS[m] || []) {
      if (!modPatterns.has(anchor)) {
        errors.push(`Modul ${m}: saknar obligatorisk kanonisk sökväg '${anchor}'.`);
      }
    }
  }

  const humanOwners = Array.from(distinctHumanOwners).sort();
  const enforceTwoOwners = Boolean(requireTwoOwners) || humanOwners.length >= 2;
  const mode = enforceTwoOwners ? "multi-owner" : "solo-owner";

  if (enforceTwoOwners) {
    if (humanOwners.length < 2) {
      errors.push(
        `Kräver minst 2 mänskliga ägare per domänmodul (--require-two-owners), men CODEOWNERS innehåller endast ${humanOwners.length} mänsklig ägare.`
      );
    }
    for (let m = 1; m <= 7; m += 1) {
      for (const rule of rulesByModule.get(m)) {
        if (rule.humanOwners.length < 2) {
          errors.push(
            `Modul ${m} rad ${rule.lineNo} ('${rule.pattern}'): har ${rule.humanOwners.length} mänsklig ägare — minst 2 mänskliga ägare krävs (#214).`
          );
        }
      }
    }
  }

  return {
    ok: errors.length === 0,
    mode,
    humanOwners,
    coveredModules,
    checkedRules,
    errors
  };
}

if (require.main === module) {
  const args = process.argv.slice(2);
  let rootDir = path.resolve(__dirname, "..");
  let codeownersPath = "";
  let requireTwoOwners = false;
  let outputJson = false;

  for (let i = 0; i < args.length; i += 1) {
    if (args[i] === "--root" && args[i + 1]) {
      rootDir = args[i + 1];
      i += 1;
    } else if (args[i] === "--codeowners" && args[i + 1]) {
      codeownersPath = args[i + 1];
      i += 1;
    } else if (args[i] === "--require-two-owners") {
      requireTwoOwners = true;
    } else if (args[i] === "--json") {
      outputJson = true;
    }
  }

  const result = checkCodeowners({ rootDir, codeownersPath, requireTwoOwners });
  if (outputJson) {
    console.log(JSON.stringify(result));
  }
  if (!result.ok) {
    for (const err of result.errors) {
      console.error(`[CODEOWNERS GATE] ${err}`);
    }
    process.exit(1);
  }
  if (!outputJson) {
    console.log(
      `CODEOWNERS gate passed (${result.mode}): ${result.coveredModules.length}/7 modules, ${result.checkedRules} rules, ${result.humanOwners.length} human owner(s).`
    );
  }
}

module.exports = {
  FORBIDDEN_LAYER_PATTERNS,
  REQUIRED_MODULE_ANCHORS,
  checkCodeowners,
  isAgentOrBotHandle
};
