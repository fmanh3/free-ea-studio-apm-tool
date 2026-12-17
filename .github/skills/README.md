# Skills för domän- och utvecklingsflöde (`.github/skills`)

## Beslut om placering och versionslåsning (#222)
Projektets både **domänspecifika skills** och **utvecklingsflödesskills** bor tillsammans i `.github/skills/<skill-namn>/SKILL.md` direkt i detta arkiv så att:
1. Alla agentverktyg (Copilot, Antigravity, Claude Code, Cursor, Codex) läser exakt samma regler och version i samma PR/branch som kodändringarna.
2. Varje `SKILL.md` har ett semantiskt versionsnummer (`version: "X.Y.Z"`) i sin YAML-frontmatter och låses kryptografiskt (SHA-256) i [skills-lock.json](skills-lock.json).
3. Ändringar i skills eller låsfil verifieras automatiskt i CI via `node ./scripts/verify-dev-skills.cjs` mot den deterministiska testsviten i [eval-fixtures.json](eval-fixtures.json).

## Skills i arkivet
- **Utvecklingsflöde (`#222`):**
  - `write-issue` — skriv kompletta, testbara GitHub-issues med avgränsade moduler, acceptanskriterier och ADR-/metamodellbedömning inför `ready`-granskning.
  - `align-issues` — stäm av öppna issues mot `docs/PRINCIPLES.md`, `AGENTS.md`, `architecture-boundaries.json` och gällande ADR:er (`0001`–`0021`).
  - `review-against-issue` — granska PR-diff mot issue-acceptanskriterier, riskklassning (`risk:high`/`risk:low`), DCO, test-först-två-commits (`#218`), modulgränser (`#209`), `any`-tak (`#213`) och neutralitetsregel (`ADR 0020`).
  - `write-adr` — dokumentera nya arkitekturbeslut med rätt sekvensnummer (`0022+`), full ADR-mall och uppdaterad `docs/adr/README.md`.
- **Domänflöde (EA / APM via MCP):**
  - `horizon-scanning`, `kravurval`, `paverkansanalys`.
