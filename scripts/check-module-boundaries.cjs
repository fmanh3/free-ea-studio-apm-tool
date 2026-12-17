"use strict";

const fs = require("fs");
const path = require("path");
const ts = require("../backend/node_modules/typescript");

function toPosix(p) {
  return p.split(path.sep).join("/");
}

function walkSourceFiles(dir, out = []) {
  if (!fs.existsSync(dir)) return out;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === "node_modules" || entry.name === "dist" || entry.name === ".git") {
      continue;
    }
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      walkSourceFiles(full, out);
    } else if (/\.(ts|tsx|mts|cts|js|mjs|cjs)$/.test(entry.name) && !entry.name.endsWith(".d.ts")) {
      out.push(full);
    }
  }
  return out;
}

function collectImports(filePath, sourceText) {
  const sf = ts.createSourceFile(filePath, sourceText, ts.ScriptTarget.Latest, true);
  const imports = [];

  function addSpec(specifier, node, isTypeOnly) {
    const pos = sf.getLineAndCharacterOfPosition(node.getStart(sf));
    imports.push({
      specifier,
      line: pos.line + 1,
      isTypeOnly
    });
  }

  function visit(node) {
    if (ts.isImportDeclaration(node) && node.moduleSpecifier && ts.isStringLiteral(node.moduleSpecifier)) {
      const clause = node.importClause;
      let isTypeOnly = false;
      if (clause) {
        if (clause.isTypeOnly) {
          isTypeOnly = true;
        } else if (
          !clause.name &&
          clause.namedBindings &&
          ts.isNamedImports(clause.namedBindings) &&
          clause.namedBindings.elements.length > 0 &&
          clause.namedBindings.elements.every(el => el.isTypeOnly)
        ) {
          isTypeOnly = true;
        }
      }
      addSpec(node.moduleSpecifier.text, node, isTypeOnly);
    } else if (
      ts.isExportDeclaration(node) &&
      node.moduleSpecifier &&
      ts.isStringLiteral(node.moduleSpecifier)
    ) {
      addSpec(node.moduleSpecifier.text, node, Boolean(node.isTypeOnly));
    } else if (
      ts.isCallExpression(node) &&
      ts.isIdentifier(node.expression) &&
      node.expression.text === "require" &&
      node.arguments.length === 1 &&
      ts.isStringLiteral(node.arguments[0])
    ) {
      addSpec(node.arguments[0].text, node, false);
    }

    ts.forEachChild(node, visit);
  }

  visit(sf);
  return imports;
}

function normalizeTarget(rootDir, fromFile, specifier) {
  if (specifier === "@shared" || specifier.startsWith("@shared/")) {
    return { kind: "internal", target: specifier === "@shared" ? "shared" : `shared/src/${specifier.slice(8)}` };
  }
  if (specifier.startsWith(".")) {
    const resolved = path.resolve(path.dirname(fromFile), specifier);
    const rel = toPosix(path.relative(rootDir, resolved));
    return { kind: "internal", target: rel };
  }
  const pkgName = specifier.startsWith("@")
    ? specifier.split("/").slice(0, 2).join("/")
    : specifier.split("/")[0];
  return { kind: "package", target: pkgName };
}

function matchesPrefix(value, prefixes) {
  return Array.isArray(prefixes) && prefixes.some(prefix => value === prefix || value.startsWith(prefix));
}

function evaluateRule(rule, fromRel, imp, resolved) {
  if (!matchesPrefix(fromRel, rule.fromPrefixes)) {
    return null;
  }
  if (Array.isArray(rule.excludeFiles) && rule.excludeFiles.includes(fromRel)) {
    return null;
  }

  if (resolved.kind === "package") {
    if (Array.isArray(rule.forbidPackages) && rule.forbidPackages.includes(resolved.target)) {
      return `förbjudet paketberoende '${resolved.target}'`;
    }
    return null;
  }

  const target = resolved.target;

  if (Array.isArray(rule.allowInternalPrefixes) && !matchesPrefix(target, rule.allowInternalPrefixes)) {
    return `intern import '${target}' ligger utanför tillåtna moduler (${rule.allowInternalPrefixes.join(", ")})`;
  }

  if (matchesPrefix(target, rule.forbidTargetPrefixes)) {
    return `otillåtet beroende till '${target}'`;
  }

  if (!imp.isTypeOnly && matchesPrefix(target, rule.forbidValueTargetPrefixes)) {
    return `otillåten runtime-import till '${target}' (endast import type tillåts)`;
  }

  if (rule.forbidSiblingRouteModules && target.startsWith("backend/src/routes/")) {
    const allowedRouteHelper = target === "backend/src/routes/routeContext" || target === "backend/src/routes/routeContext.ts";
    if (!allowedRouteHelper && target !== fromRel && `${target}.ts` !== fromRel) {
      return `routrar får inte importera syskonroutern '${target}' (dela via routeContext.ts)`;
    }
  }

  return null;
}

function checkModuleBoundaries({ rootDir, configPath }) {
  const resolvedRoot = path.resolve(rootDir);
  const resolvedConfig = path.resolve(configPath || path.join(resolvedRoot, "architecture-boundaries.json"));
  const config = JSON.parse(fs.readFileSync(resolvedConfig, "utf8"));

  const files = [];
  for (const scanRoot of config.scanRoots || []) {
    walkSourceFiles(path.join(resolvedRoot, scanRoot), files);
  }

  const violations = [];
  let checkedCount = 0;

  for (const absFile of files) {
    const fromRel = toPosix(path.relative(resolvedRoot, absFile));
    if (matchesPrefix(fromRel, config.ignorePrefixes)) {
      continue;
    }
    checkedCount += 1;
    const text = fs.readFileSync(absFile, "utf8");
    const imports = collectImports(absFile, text);

    for (const imp of imports) {
      const resolved = normalizeTarget(resolvedRoot, absFile, imp.specifier);
      for (const rule of config.rules || []) {
        const reason = evaluateRule(rule, fromRel, imp, resolved);
        if (reason) {
          violations.push({
            file: fromRel,
            line: imp.line,
            specifier: imp.specifier,
            target: resolved.target,
            ruleId: rule.id,
            reason
          });
        }
      }
    }
  }

  return { checkedCount, violations };
}

if (require.main === module) {
  const args = process.argv.slice(2);
  let rootDir = path.resolve(__dirname, "..");
  let configPath = path.join(path.resolve(__dirname, ".."), "architecture-boundaries.json");

  for (let i = 0; i < args.length; i += 1) {
    if (args[i] === "--root" && args[i + 1]) {
      rootDir = args[i + 1];
      i += 1;
    } else if (args[i] === "--config" && args[i + 1]) {
      configPath = args[i + 1];
      i += 1;
    }
  }

  const { checkedCount, violations } = checkModuleBoundaries({ rootDir, configPath });
  if (violations.length > 0) {
    for (const v of violations) {
      console.error(`[BOUNDARY VIOLATION] ${v.file}:${v.line} -> ${v.specifier} [${v.ruleId}]: ${v.reason}`);
    }
    console.error(`Found ${violations.length} module boundary violation(s) across ${checkedCount} files.`);
    process.exit(1);
  }

  console.log(`Module boundary check passed: 0 violations across ${checkedCount} files.`);
}

module.exports = { checkModuleBoundaries };
