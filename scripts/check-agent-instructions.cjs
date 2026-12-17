"use strict";

const fs = require("fs");
const path = require("path");

const POINTER_FILES = [
  "CLAUDE.md",
  "GEMINI.md",
  ".github/copilot-instructions.md"
];

const INSTRUCTION_FILES = [
  "AGENTS.md",
  "CLAUDE.md",
  "GEMINI.md",
  ".github/copilot-instructions.md",
  "backend/AGENTS.md",
  "frontend/AGENTS.md",
  "shared/AGENTS.md"
];

const FORBIDDEN_RULE_DIRS = [
  ".cursor/rules",
  ".agents/rules",
  ".windsurf/rules"
];

function stripFencedCodeBlocks(markdown) {
  return markdown.replace(/```[\s\S]*?```/g, "");
}

function extractMarkdownLinks(markdown) {
  const cleaned = stripFencedCodeBlocks(markdown);
  const links = [];
  const regex = /\[[^\]]*\]\(([^)\s]+)\)/g;
  let match;
  while ((match = regex.exec(cleaned)) !== null) {
    links.push(match[1]);
  }
  return links;
}

function extractRepoPathCodeSpans(markdown, relInstructionFile) {
  const cleaned = stripFencedCodeBlocks(markdown);
  const paths = [];
  const regex = /`([^`\r\n]+)`/g;
  const packagePrefixMatch = relInstructionFile.match(/^(backend|frontend|shared)\//);
  let match;
  while ((match = regex.exec(cleaned)) !== null) {
    const token = match[1].trim();
    if (!token || /\s/.test(token) || token.includes("*") || token.includes("<") || token.includes("{")) {
      continue;
    }
    if (/^(?:\.github|backend|frontend|shared|docs|scripts|terraform)(?:\/[A-Za-z0-9_.-]+)+\/?$/.test(token)) {
      paths.push({ token, base: "root" });
    } else if (packagePrefixMatch && /^src(?:\/[A-Za-z0-9_.-]+)+\/?$/.test(token)) {
      paths.push({ token, base: "fileDir" });
    }
  }
  return paths;
}

function checkAgentInstructions({ rootDir }) {
  const resolvedRoot = path.resolve(rootDir);
  const errors = [];
  let checkedPointers = 0;
  let checkedInstructionFiles = 0;
  let checkedReferences = 0;

  for (const relDir of FORBIDDEN_RULE_DIRS) {
    if (fs.existsSync(path.join(resolvedRoot, relDir))) {
      errors.push(`Otillåten verktygsspecifik regelkatalog '${relDir}' kräver föregående ADR (AGENTS.md är enda källan).`);
    }
  }

  for (const relPointer of POINTER_FILES) {
    const absPointer = path.join(resolvedRoot, relPointer);
    if (!fs.existsSync(absPointer)) {
      errors.push(`Pekarfil saknas: '${relPointer}'.`);
      continue;
    }
    checkedPointers += 1;
    const raw = fs.readFileSync(absPointer, "utf8");
    const nonEmptyLines = raw
      .split(/\r?\n/)
      .map(line => line.trim())
      .filter(Boolean);

    if (!raw.includes("AGENTS.md")) {
      errors.push(`Pekarfilen '${relPointer}' måste hänvisa till AGENTS.md.`);
    }
    if (nonEmptyLines.length > 8) {
      errors.push(`Pekarfilen '${relPointer}' har ${nonEmptyLines.length} rader (max 8 rader — lägg inga egna regler i pekarfiler).`);
    }
    if (nonEmptyLines.some(line => /^#{2,}\s/.test(line))) {
      errors.push(`Pekarfilen '${relPointer}' får inte innehålla underrubriker (##) eller egna regelavsnitt.`);
    }
    if (nonEmptyLines.some(line => /^(?:[-*]|\d+\.)\s/.test(line))) {
      errors.push(`Pekarfilen '${relPointer}' får inte innehålla punkt- eller nummerlistor med egna regler.`);
    }
  }

  for (const relFile of INSTRUCTION_FILES) {
    const absFile = path.join(resolvedRoot, relFile);
    if (!fs.existsSync(absFile)) {
      errors.push(`Instruktionsfil saknas: '${relFile}'.`);
      continue;
    }
    checkedInstructionFiles += 1;
    const content = fs.readFileSync(absFile, "utf8");
    const fileDir = path.dirname(absFile);

    for (const target of extractMarkdownLinks(content)) {
      if (
        target.startsWith("http://") ||
        target.startsWith("https://") ||
        target.startsWith("mailto:") ||
        target.startsWith("#")
      ) {
        continue;
      }
      const cleanTarget = target.split("#")[0].split("?")[0];
      if (!cleanTarget) continue;
      checkedReferences += 1;
      const resolvedTarget = path.resolve(fileDir, cleanTarget);
      if (!fs.existsSync(resolvedTarget)) {
        errors.push(`${relFile}: trasig Markdown-länk '${target}' (filen/katalogen saknas).`);
      }
    }

    for (const span of extractRepoPathCodeSpans(content, relFile)) {
      const cleanPath = span.token.replace(/\/$/, "");
      checkedReferences += 1;
      const baseDir = span.base === "fileDir" ? fileDir : resolvedRoot;
      const resolvedPath = path.resolve(baseDir, cleanPath);
      if (!fs.existsSync(resolvedPath)) {
        errors.push(`${relFile}: hänvisning i backticks '\`${span.token}\`' pekar på en sökväg som saknas.`);
      }
    }
  }

  return {
    ok: errors.length === 0,
    checkedPointers,
    checkedInstructionFiles,
    checkedReferences,
    errors
  };
}

if (require.main === module) {
  const args = process.argv.slice(2);
  let rootDir = path.resolve(__dirname, "..");
  for (let i = 0; i < args.length; i += 1) {
    if (args[i] === "--root" && args[i + 1]) {
      rootDir = args[i + 1];
      i += 1;
    }
  }

  const result = checkAgentInstructions({ rootDir });
  if (!result.ok) {
    for (const err of result.errors) {
      console.error(`[AGENT INSTRUCTIONS GATE] ${err}`);
    }
    process.exit(1);
  }

  console.log(
    `Agent instruction gate passed: ${result.checkedPointers} pointers, ${result.checkedInstructionFiles} instruction files, ${result.checkedReferences} references verified.`
  );
}

module.exports = { checkAgentInstructions };
