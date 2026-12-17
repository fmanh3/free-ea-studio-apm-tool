"use strict";

const fs = require("fs");
const path = require("path");
const { tokenizeTs } = require("./tsLiteLexer.cjs");

const TYPE_POSITION_PRECEDERS = new Set([
  ":",
  "<",
  ",",
  "[",
  "(",
  "=>",
  "|",
  "&",
  "=",
  "?",
  "as",
  "extends",
  "satisfies",
  "readonly"
]);

function walkTsFiles(dir, out = []) {
  if (!fs.existsSync(dir)) return out;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === "node_modules" || entry.name === "dist" || entry.name === ".git") {
      continue;
    }
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      walkTsFiles(full, out);
    } else if (/\.(ts|tsx|mts|cts)$/.test(entry.name) && !entry.name.endsWith(".d.ts")) {
      out.push(full);
    }
  }
  return out;
}

function countExplicitAnyInFile(absPath) {
  const sourceText = fs.readFileSync(absPath, "utf8");
  const tokens = tokenizeTs(sourceText);
  let count = 0;

  for (let i = 0; i < tokens.length; i += 1) {
    const tok = tokens[i];
    if (tok.type !== "ident" || tok.value !== "any") continue;

    const prev = i > 0 ? tokens[i - 1] : null;
    const next = i + 1 < tokens.length ? tokens[i + 1] : null;
    if (!prev || !TYPE_POSITION_PRECEDERS.has(prev.value)) continue;
    if (next && next.value === ":" && (prev.value === "{" || prev.value === ",")) continue;

    count += 1;
  }

  return count;
}

function checkAnyRatchet({ rootDir, configPath }) {
  const resolvedRoot = path.resolve(rootDir);
  const resolvedConfig = path.resolve(configPath || path.join(resolvedRoot, "any-baseline.json"));
  const config = JSON.parse(fs.readFileSync(resolvedConfig, "utf8"));

  const packageCounts = {};
  let totalAny = 0;
  let scannedFiles = 0;

  for (const relDir of Object.keys(config.packages || {})) {
    const absDir = path.join(resolvedRoot, relDir);
    const files = walkTsFiles(absDir);
    let count = 0;
    for (const file of files) {
      scannedFiles += 1;
      count += countExplicitAnyInFile(file);
    }
    packageCounts[relDir] = count;
    totalAny += count;
  }

  const violations = [];
  if (typeof config.maxTotalAny === "number" && totalAny > config.maxTotalAny) {
    violations.push(`Totalt antal explicit 'any' är ${totalAny} > tak ${config.maxTotalAny} (baslinjereferens: ${config.baselineReference ?? config.maxTotalAny}).`);
  }

  for (const [pkg, maxPkg] of Object.entries(config.packages || {})) {
    if (packageCounts[pkg] > maxPkg) {
      violations.push(`Paketet '${pkg}' har ${packageCounts[pkg]} explicit 'any' > tak ${maxPkg}.`);
    }
  }

  return {
    ok: violations.length === 0,
    totalAny,
    maxTotalAny: config.maxTotalAny,
    scannedFiles,
    packageCounts,
    violations
  };
}

if (require.main === module) {
  const args = process.argv.slice(2);
  let rootDir = path.resolve(__dirname, "..");
  let configPath = path.join(path.resolve(__dirname, ".."), "any-baseline.json");

  for (let i = 0; i < args.length; i += 1) {
    if (args[i] === "--root" && args[i + 1]) {
      rootDir = args[i + 1];
      i += 1;
    } else if (args[i] === "--config" && args[i + 1]) {
      configPath = args[i + 1];
      i += 1;
    }
  }

  const result = checkAnyRatchet({ rootDir, configPath });
  if (!result.ok) {
    for (const v of result.violations) {
      console.error(`[ANY RATCHET VIOLATION] ${v}`);
    }
    process.exit(1);
  }

  console.log(
    `Any ratchet passed: ${result.totalAny}/${result.maxTotalAny} explicit 'any' across ${result.scannedFiles} files (${JSON.stringify(result.packageCounts)}).`
  );
}

module.exports = { checkAnyRatchet, countExplicitAnyInFile };
