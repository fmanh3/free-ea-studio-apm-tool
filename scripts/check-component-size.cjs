"use strict";

const fs = require("fs");
const path = require("path");

function walkFrontendSourceFiles(dir, out = []) {
  if (!fs.existsSync(dir)) return out;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === "node_modules" || entry.name === "dist" || entry.name === ".git") {
      continue;
    }
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      walkFrontendSourceFiles(full, out);
    } else if ((entry.name.endsWith(".tsx") || entry.name.endsWith(".ts")) && !entry.name.endsWith(".d.ts")) {
      out.push(full);
    }
  }
  return out;
}

function checkComponentSize({ rootDir, scanDir = "frontend/src", maxLines = 800 }) {
  const resolvedRoot = path.resolve(rootDir);
  const absScanDir = path.join(resolvedRoot, scanDir);
  const files = walkFrontendSourceFiles(absScanDir);
  const violations = [];
  let maxObserved = 0;

  for (const absFile of files) {
    const content = fs.readFileSync(absFile, "utf8");
    const lineCount = content.length === 0 ? 0 : content.split(/\r?\n/).length;
    if (lineCount > maxObserved) maxObserved = lineCount;
    if (lineCount > maxLines) {
      violations.push({
        file: path.relative(resolvedRoot, absFile).split(path.sep).join("/"),
        lines: lineCount,
        maxLines
      });
    }
  }

  return {
    ok: violations.length === 0,
    checkedFiles: files.length,
    maxObserved,
    maxLines,
    violations
  };
}

if (require.main === module) {
  const args = process.argv.slice(2);
  let rootDir = path.resolve(__dirname, "..");
  let maxLines = 800;

  for (let i = 0; i < args.length; i += 1) {
    if (args[i] === "--root" && args[i + 1]) {
      rootDir = args[i + 1];
      i += 1;
    } else if (args[i] === "--max-lines" && args[i + 1]) {
      maxLines = Number(args[i + 1]) || 800;
      i += 1;
    }
  }

  const result = checkComponentSize({ rootDir, maxLines });
  if (!result.ok) {
    for (const v of result.violations) {
      console.error(`[COMPONENT SIZE VIOLATION] ${v.file}: ${v.lines} rader > max ${v.maxLines}`);
    }
    process.exit(1);
  }

  console.log(
    `Component size check passed: ${result.checkedFiles} .ts/.tsx files verified (max ${result.maxObserved}/${result.maxLines} lines).`
  );
}

module.exports = { checkComponentSize };
