"use strict";

const REGEX_PRECEDING_PUNCT = new Set([
  "(", ",", "=", ":", "[", "!", "&", "|", "?", "{", "}", ";", "+", "-", "*", "%", "<", ">", "~", "^", "=>"
]);

const REGEX_PRECEDING_KEYWORDS = new Set([
  "return", "case", "throw", "in", "of", "typeof", "instanceof", "void", "delete", "new", "yield", "await"
]);

function canStartRegex(tokens) {
  if (tokens.length === 0) return true;
  const prev = tokens[tokens.length - 1];
  if (prev.type === "punct") return REGEX_PRECEDING_PUNCT.has(prev.value);
  if (prev.type === "ident") return REGEX_PRECEDING_KEYWORDS.has(prev.value);
  return false;
}

function tokenizeTs(source) {
  const tokens = [];
  const len = source.length;
  const templateBraceDepthStack = [];
  let i = 0;
  let line = 1;
  let braceDepth = 0;

  function advance(count = 1) {
    for (let k = 0; k < count && i < len; k += 1, i += 1) {
      if (source.charCodeAt(i) === 10) line += 1;
    }
  }

  function scanTemplateRest() {
    while (i < len) {
      if (source[i] === "\\") {
        advance(2);
        continue;
      }
      if (source[i] === "`") {
        advance(1);
        return;
      }
      if (source[i] === "$" && source[i + 1] === "{") {
        advance(2);
        templateBraceDepthStack.push(braceDepth);
        braceDepth += 1;
        return;
      }
      advance(1);
    }
  }

  while (i < len) {
    const ch = source[i];
    const next = source[i + 1];

    if (ch === " " || ch === "\t" || ch === "\r" || ch === "\n") {
      advance(1);
      continue;
    }
    if (ch === "/" && next === "/") {
      while (i < len && source[i] !== "\n") advance(1);
      continue;
    }
    if (ch === "/" && next === "*") {
      advance(2);
      while (i < len && !(source[i] === "*" && source[i + 1] === "/")) advance(1);
      advance(2);
      continue;
    }
    if (ch === '"' || ch === "'") {
      const quote = ch;
      const startLine = line;
      let val = "";
      advance(1);
      while (i < len && source[i] !== quote && source[i] !== "\n") {
        if (source[i] === "\\") {
          advance(1);
          if (i < len) {
            val += source[i];
            advance(1);
          }
        } else {
          val += source[i];
          advance(1);
        }
      }
      if (source[i] === quote) advance(1);
      tokens.push({ type: "string", value: val, line: startLine });
      continue;
    }
    if (ch === "`") {
      advance(1);
      scanTemplateRest();
      continue;
    }
    if (ch === "{") {
      braceDepth += 1;
      tokens.push({ type: "punct", value: "{", line });
      advance(1);
      continue;
    }
    if (ch === "}") {
      braceDepth -= 1;
      if (
        templateBraceDepthStack.length > 0 &&
        braceDepth === templateBraceDepthStack[templateBraceDepthStack.length - 1]
      ) {
        templateBraceDepthStack.pop();
        advance(1);
        scanTemplateRest();
        continue;
      }
      tokens.push({ type: "punct", value: "}", line });
      advance(1);
      continue;
    }
    if (ch === "/" && next !== "/" && next !== "*" && canStartRegex(tokens)) {
      const startLine = line;
      let inCharClass = false;
      advance(1);
      while (i < len && source[i] !== "\n") {
        if (source[i] === "\\") {
          advance(2);
          continue;
        }
        if (source[i] === "[") inCharClass = true;
        else if (source[i] === "]") inCharClass = false;
        else if (source[i] === "/" && !inCharClass) {
          advance(1);
          while (i < len && /[a-z]/i.test(source[i])) advance(1);
          break;
        }
        advance(1);
      }
      tokens.push({ type: "regex", value: "", line: startLine });
      continue;
    }
    if (/[A-Za-z_$]/.test(ch)) {
      const startLine = line;
      let ident = "";
      while (i < len && /[A-Za-z0-9_$]/.test(source[i])) {
        ident += source[i];
        advance(1);
      }
      tokens.push({ type: "ident", value: ident, line: startLine });
      continue;
    }
    if (/[0-9]/.test(ch)) {
      const startLine = line;
      while (i < len && /[0-9a-fA-FxXoObBn_.]/.test(source[i])) advance(1);
      tokens.push({ type: "number", value: "", line: startLine });
      continue;
    }
    if (ch === "?" && next === ".") {
      tokens.push({ type: "punct", value: "?.", line });
      advance(2);
      continue;
    }
    if (ch === "=" && next === ">") {
      tokens.push({ type: "punct", value: "=>", line });
      advance(2);
      continue;
    }
    if (ch === "." && next === "." && source[i + 2] === ".") {
      tokens.push({ type: "punct", value: "...", line });
      advance(3);
      continue;
    }

    tokens.push({ type: "punct", value: ch, line });
    advance(1);
  }

  return tokens;
}

module.exports = { tokenizeTs };
