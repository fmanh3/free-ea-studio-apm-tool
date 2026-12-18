"use strict";

const fs = require("fs");
const path = require("path");
const { tokenizeTs } = require("./tsLiteLexer.cjs");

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

function areAllBraceBindingsTypeOnly(tokens, openBraceIdx, closeBraceIdx) {
  const elements = [];
  let current = [];
  for (let idx = openBraceIdx + 1; idx < closeBraceIdx; idx += 1) {
    const t = tokens[idx];
    if (t.value === ",") {
      if (current.length > 0) elements.push(current);
      current = [];
    } else {
      current.push(t);
    }
  }
  if (current.length > 0) elements.push(current);
  if (elements.length === 0) return false;
  return elements.every(
    seg => seg.length >= 2 && seg[0].type === "ident" && seg[0].value === "type" && seg[1].type === "ident"
  );
}

function findMatchingCloseBrace(tokens, openIdx) {
  let depth = 0;
  for (let idx = openIdx; idx < tokens.length; idx += 1) {
    if (tokens[idx].value === "{") depth += 1;
    else if (tokens[idx].value === "}") {
      depth -= 1;
      if (depth === 0) return idx;
    }
  }
  return -1;
}

function collectImports(_filePath, sourceText) {
  const tokens = tokenizeTs(sourceText);
  const imports = [];

  for (let i = 0; i < tokens.length; i += 1) {
    const tok = tokens[i];
    const prev = i > 0 ? tokens[i - 1] : null;
    if (prev && (prev.value === "." || prev.value === "?.")) continue;

    if (tok.type === "ident" && tok.value === "import") {
      const next = tokens[i + 1];
      if (!next || next.value === "(" || next.value === ".") continue;

      if (next.type === "string") {
        imports.push({ specifier: next.value, line: tok.line, isTypeOnly: false });
        i += 1;
        continue;
      }

      let cursor = i + 1;
      let isTypeOnly = false;
      if (
        tokens[cursor]?.type === "ident" &&
        tokens[cursor].value === "type" &&
        !(tokens[cursor + 1]?.type === "ident" && tokens[cursor + 1].value === "from")
      ) {
        isTypeOnly = true;
        cursor += 1;
      }

      let braceOnlyType = false;
      if (tokens[cursor]?.value === "{") {
        const closeIdx = findMatchingCloseBrace(tokens, cursor);
        if (closeIdx > cursor) {
          braceOnlyType = areAllBraceBindingsTypeOnly(tokens, cursor, closeIdx);
          cursor = closeIdx + 1;
        }
      }

      while (cursor < tokens.length) {
        const cur = tokens[cursor];
        if (cur.value === ";") break;
        if (cur.value === "{") {
          const closeIdx = findMatchingCloseBrace(tokens, cursor);
          if (closeIdx > cursor) {
            cursor = closeIdx + 1;
            continue;
          }
        }
        if (cur.type === "ident" && cur.value === "from" && tokens[cursor + 1]?.type === "string") {
          imports.push({
            specifier: tokens[cursor + 1].value,
            line: tok.line,
            isTypeOnly: isTypeOnly || braceOnlyType
          });
          i = cursor + 1;
          break;
        }
        cursor += 1;
      }
      continue;
    }

    if (tok.type === "ident" && tok.value === "export") {
      let cursor = i + 1;
      let isTypeOnly = false;
      if (tokens[cursor]?.type === "ident" && tokens[cursor].value === "type") {
        isTypeOnly = true;
        cursor += 1;
      }

      if (tokens[cursor]?.value === "*") {
        cursor += 1;
        if (tokens[cursor]?.type === "ident" && tokens[cursor].value === "as") {
          cursor += 2;
        }
        if (tokens[cursor]?.type === "ident" && tokens[cursor].value === "from" && tokens[cursor + 1]?.type === "string") {
          imports.push({ specifier: tokens[cursor + 1].value, line: tok.line, isTypeOnly });
          i = cursor + 1;
        }
        continue;
      }

      if (tokens[cursor]?.value === "{") {
        const closeIdx = findMatchingCloseBrace(tokens, cursor);
        if (closeIdx > cursor) {
          const braceType = areAllBraceBindingsTypeOnly(tokens, cursor, closeIdx);
          const after = cursor === closeIdx ? -1 : closeIdx + 1;
          if (
            after > 0 &&
            tokens[after]?.type === "ident" &&
            tokens[after].value === "from" &&
            tokens[after + 1]?.type === "string"
          ) {
            imports.push({
              specifier: tokens[after + 1].value,
              line: tok.line,
              isTypeOnly: isTypeOnly || braceType
            });
            i = after + 1;
          }
        }
      }
      continue;
    }

    if (
      tok.type === "ident" &&
      tok.value === "require" &&
      tokens[i + 1]?.value === "(" &&
      tokens[i + 2]?.type === "string" &&
      tokens[i + 3]?.value === ")"
    ) {
      imports.push({ specifier: tokens[i + 2].value, line: tok.line, isTypeOnly: false });
      i += 3;
    }
  }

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

  if (Array.isArray(rule.forbidExactTargets) && rule.forbidExactTargets.includes(target)) {
    return `otillåten paraplyimport till '${target}' (importera tillåtet domän-repository direkt)`;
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
