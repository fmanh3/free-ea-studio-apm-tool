# Skills för domän- och utvecklingsflöde (`.github/skills`)

## Beslut om placering, regeltester och modell-eval (#222, #262)
Projektets både **domänspecifika skills** och **utvecklingsflödesskills** bor tillsammans i `.github/skills/<skill-namn>/SKILL.md` direkt i detta arkiv så att:
1. Alla agentverktyg (Copilot, Antigravity, Claude Code, Cursor, Codex) läser exakt samma regler och version i samma PR/branch som kodändringarna.
2. Varje `SKILL.md` har ett semantiskt versionsnummer (`version: "X.Y.Z"`) i sin YAML-frontmatter, obligatoriska instruktionsmarkörer och kryptografisk låsning (SHA-256) i [skills-lock.json](skills-lock.json).
3. **Deterministiska lås- och regeltester (i varje PR/CI):** `node ./scripts/verify-dev-skills.cjs` (`npm --prefix backend run lint:skills`) verifierar SHA-256-lås, `SKILL.md`-markörer och den deterministiska JS-regelmotorn mot [rule-fixtures.json](rule-fixtures.json).
4. **Riktig on-demand modell-eval (`LlmProvider` mot verklig `SKILL.md`):** `npm --prefix backend run eval:skills` (`backend/scripts/eval-skills-llm.ts`) laddar den faktiska markdown-texten från `SKILL.md` till `systemInstructions`, anropar vald modell (`vertex` eller `openai-compatible`) mot fritextscenarierna i [llm-eval-prompts.json](llm-eval-prompts.json) och betygsätter agentens beteende (körs vid behov inför/efter skilländringar, ej på varje PR).

## Skills i arkivet
- **Utvecklingsflöde (`#222`):**
  - `write-issue` — skriv kompletta, testbara GitHub-issues med avgränsade moduler, acceptanskriterier och ADR-/metamodellbedömning inför `ready`-granskning.
  - `align-issues` — stäm av öppna issues mot `docs/PRINCIPLES.md`, `AGENTS.md`, `architecture-boundaries.json` och gällande ADR:er (`0001`–`0021`).
  - `review-against-issue` — granska PR-diff mot issue-acceptanskriterier, riskklassning (`risk:high`/`risk:low`), DCO, test-först-två-commits (`#218`, `#248`), modulgränser (`#209`, `#258`), `CODEOWNERS` (`#259`), filstorlek (`#212`, `#253`), `any`-tak (`#213`) och neutralitetsregel (`ADR 0020`).
  - `write-adr` — dokumentera nya arkitekturbeslut med rätt sekvensnummer (`0022+`), full ADR-mall och uppdaterad `docs/adr/README.md`.
- **Domänflöde (EA / APM via MCP):**
  - `classify-ea-objects`, `horizon-scanning`, `kravurval`, `paverkansanalys`.
