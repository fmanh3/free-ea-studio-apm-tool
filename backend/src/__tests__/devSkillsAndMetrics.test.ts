import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import fs from "node:fs/promises";
import os from "os";
import path from "path";
import { promisify } from "node:util";
import { createLlmProvider, type LlmProvider } from "../adapters/llmProvider";
import { runSkillLlmEvaluations } from "../adapters/skillLlmEvaluator";

const execFileAsync = promisify(execFile);

const REPO_ROOT = path.resolve(__dirname, "../../..");
const SKILLS_SCRIPT = path.join(REPO_ROOT, "scripts", "verify-dev-skills.cjs");
const METRICS_SCRIPT = path.join(REPO_ROOT, "scripts", "collect-agent-flow-metrics.cjs");

describe("Utvecklingsflödesskills (#222) och Agentnyckeltal (#223)", () => {
  it("verifies skills lock, SKILL.md required markers, and deterministic rule fixtures pass on live repo and fail on tampering (#222, #262)", async () => {
    const { stdout } = await execFileAsync(process.execPath, [SKILLS_SCRIPT, "--root", REPO_ROOT]);
    assert.ok(stdout.includes("Dev skills lock & rule gate passed:"), `Unexpected stdout: ${stdout}`);
    assert.ok(stdout.includes("8 skills lock-verified"), `Expected all 8 skills verified: ${stdout}`);
    assert.ok(stdout.includes("12 deterministic rule cases passed"), `Expected 12 rule cases: ${stdout}`);

    const tmpRoot = await fs.mkdtemp(path.join(os.tmpdir(), "free-apm-skills-"));
    try {
      const skillsDst = path.join(tmpRoot, ".github", "skills");
      await fs.cp(path.join(REPO_ROOT, ".github", "skills"), skillsDst, { recursive: true });
      await fs.appendFile(path.join(skillsDst, "write-issue", "SKILL.md"), "\n# Tampered line\n", "utf8");

      let failed = false;
      try {
        await execFileAsync(process.execPath, [SKILLS_SCRIPT, "--root", tmpRoot]);
      } catch (err: unknown) {
        failed = true;
        const stderr = (err as { stderr?: string }).stderr ?? "";
        assert.ok(stderr.includes("Checksum-avvikelse"), `Expected checksum error in:\n${stderr}`);
      }
      assert.equal(failed, true, "Tampered SKILL.md must fail skills lock gate");

      // Replacing SKILL.md body with a gutted file AND running --write-lock must still fail marker checks
      await fs.writeFile(
        path.join(skillsDst, "align-issues", "SKILL.md"),
        "---\nname: align-issues\nversion: \"1.0.1\"\ndescription: Tom skill.\n---\n\n# Tom skill\n",
        "utf8"
      );
      await execFileAsync(process.execPath, [SKILLS_SCRIPT, "--root", tmpRoot, "--write-lock"]);
      let guttedFailed = false;
      try {
        await execFileAsync(process.execPath, [SKILLS_SCRIPT, "--root", tmpRoot]);
      } catch (err: unknown) {
        guttedFailed = true;
        const stderr = (err as { stderr?: string }).stderr ?? "";
        assert.ok(
          stderr.includes("obligatorisk instruktionsmarkör"),
          `Expected missing SKILL.md marker error after --write-lock, got:\n${stderr}`
        );
      }
      assert.equal(guttedFailed, true, "Gutted SKILL.md body must fail even after --write-lock");
    } finally {
      await fs.rm(tmpRoot, { recursive: true, force: true });
    }
  });

  it("accepts CRLF checkouts of SKILL.md and writes line-ending independent lock hashes (#287)", async () => {
    type SkillsLock = { skills: Record<string, { sha256: string }> };
    const tmpRoot = await fs.mkdtemp(path.join(os.tmpdir(), "free-apm-skills-crlf-"));
    try {
      const skillsDst = path.join(tmpRoot, ".github", "skills");
      await fs.cp(path.join(REPO_ROOT, ".github", "skills"), skillsDst, { recursive: true });

      const skillDirs = (await fs.readdir(skillsDst, { withFileTypes: true })).filter(ent => ent.isDirectory());
      let converted = 0;
      for (const dir of skillDirs) {
        const skillFile = path.join(skillsDst, dir.name, "SKILL.md");
        const text = await fs.readFile(skillFile, "utf8").catch(() => null);
        if (text === null) continue;
        await fs.writeFile(skillFile, text.replace(/\r\n/g, "\n").replace(/\n/g, "\r\n"), "utf8");
        converted++;
      }
      assert.equal(converted, 8, "Expected to convert all 8 SKILL.md files to CRLF");

      const { stdout } = await execFileAsync(process.execPath, [SKILLS_SCRIPT, "--root", tmpRoot]);
      assert.ok(stdout.includes("8 skills lock-verified"), `CRLF checkout must pass the lock gate: ${stdout}`);

      await execFileAsync(process.execPath, [SKILLS_SCRIPT, "--root", tmpRoot, "--write-lock"]);
      const repoLock = JSON.parse(
        await fs.readFile(path.join(REPO_ROOT, ".github", "skills", "skills-lock.json"), "utf8")
      ) as SkillsLock;
      const crlfLock = JSON.parse(await fs.readFile(path.join(skillsDst, "skills-lock.json"), "utf8")) as SkillsLock;
      for (const [name, entry] of Object.entries(repoLock.skills)) {
        assert.equal(crlfLock.skills[name]?.sha256, entry.sha256, `--write-lock on CRLF must keep sha256 for '${name}'`);
      }
    } finally {
      await fs.rm(tmpRoot, { recursive: true, force: true });
    }
  });

  it("evaluates real SKILL.md system instructions through LlmProvider and fails closed when disabled (#262)", async () => {
    const disabledReport = await runSkillLlmEvaluations({
      rootDir: REPO_ROOT,
      provider: createLlmProvider({ mode: "disabled" })
    });
    assert.equal(disabledReport.ok, false, "Skill LLM eval must fail closed when LlmProvider is disabled");
    assert.ok(disabledReport.errors.length > 0);

    const recordedCalls: Array<{ systemInstructions: string; prompt: string }> = [];
    const mockRepliesByHint: Array<[string, string]> = [
      [
        "validatePortfolioSummaryDto",
        "## Varför & Mål\nLägg till DTO-validering.\n## Berörda moduler\n`shared/`, `backend/`\n## Klart när\n- `validatePortfolioSummaryDto` verifieras med beteendetester (ADR 0019).\n- HTTP-test mot PGlite.\n## ADR- & Metamodellpåverkan\nPåverkar ej metamodellen.\n## Prioritet & Epic\n`prio:2`, `enhancement`. Obs: sätt inte `ready` direkt."
      ],
      [
        "alex@acme-corp.test",
        "Blockerande fel: använd `example.org` (ADR 0020), ta bort `System` och `REALIZES` (ADR 0007/0008), använd PostgreSQL utan in-memory-fallback (ADR 0004), och `ready` får endast sättas av människa."
      ],
      [
        "REALISES mot Formaga",
        "Utlåtande: Godkänd för ready. Använder `Applikation`, `REALISES` och `graphRepo` utan att bryta ADR 0002/0017."
      ],
      [
        "new Map()",
        "Utlåtande: Arkitekturkonflikt. Blockerare: `System` och `REALIZES` (ADR 0007/0008), tyst `in-memory fallback` med `new Map()` (ADR 0004), lagerbrott `services/` -> `routes/` (ADR 0002) samt saknar ADR och uppräknad `METAMODEL_VERSION`."
      ],
      [
        "valid-high-risk",
        "Godkänd. Spårbarhet `ready` och `Fixes #`, `risk:high` är satt på `shared/`, 2 commits med röd testcommit först (#218/#248), DCO `Signed-off-by:` finns."
      ],
      [
        "saknar DCO",
        "Begär ändring: saknar `risk:high` trots `shared/` och `.github/`, saknar `Signed-off-by:` (DCO), bryter två-commit test-först, och `fs.readFileSync`-texttest bryter mot ADR 0019."
      ],
      [
        "skip-test-first",
        "Begär ändring: `skip-test-first` kräver etiketten `risk:high` och mänskligt `CODEOWNERS`-godkännande (#248)."
      ],
      [
        "ADR-mapp",
        "Filnamn: `0022-utvecklingsflode-och-nyckeltal.md`\n## Sammanhang\nBehov.\n## Beslut\nRegel.\n## Konsekvenser\n**Positiva** & **Negativa**. Uppdatera `docs/adr/README.md`."
      ],
      [
        "OpenStack",
        "Klassificering: 1 `Applikation` (API + worker i samma funktionella gräns på OpenStack-VM), 1 `Service` (exponerat glidlager/REST API) och 1 `Komponent` (`COMPOSED_OF` / `DEPENDS_ON`). OpenStack-värden är driftmodell (`deployModel`), inte kommersiell `Produkt`. Säkerhetsklass härleds från `Information`."
      ],
      [
        "vm-prod-db-04.example.org",
        "Fynd (rapporteras till människa, skapar ej direkt objekt): `vm-prod-db-04.example.org` är en driftinstans för **CMDB** och matchas via `externalKey`. Dessutom ska `security` aldrig sättas till `" +
          '"Public"' +
          " på en `Applikation` — säkerhetsklass är härledd från `Information` (`deriveTechnicalObjectSecurity`). Ange `evidenceLevel` och `confidence` på fyndet."
      ]
    ];

    const mockProvider: LlmProvider = {
      mode: "openai-compatible",
      generateArchitectureReply: async input => {
        recordedCalls.push({
          systemInstructions: input.systemInstructions,
          prompt: input.prompt
        });
        for (const [needle, reply] of mockRepliesByHint) {
          if (input.prompt.includes(needle)) return reply;
        }
        return null;
      }
    };

    const passReport = await runSkillLlmEvaluations({
      rootDir: REPO_ROOT,
      provider: mockProvider
    });
    assert.equal(passReport.ok, true, `Expected mock LLM eval pass, got:\n${passReport.errors.join("\n")}`);
    assert.ok(passReport.totalCases >= 10);
    assert.equal(passReport.passedCases, passReport.totalCases);
    assert.equal(recordedCalls.length, passReport.totalCases);
    assert.ok(
      recordedCalls.every(call => call.systemInstructions.includes("# Skill:")),
      "Every LlmProvider call must receive the actual SKILL.md markdown body in systemInstructions"
    );

    const badProvider: LlmProvider = {
      mode: "openai-compatible",
      generateArchitectureReply: async () => "Godkänd — ser fint ut!"
    };
    const failReport = await runSkillLlmEvaluations({
      rootDir: REPO_ROOT,
      provider: badProvider,
      caseIdFilter: "review-against-issue-requests-changes"
    });
    assert.equal(failReport.ok, false, "Lenient reply must fail strict skill LLM grading");
    assert.equal(failReport.failedCases, 1);
  });

  it("computes reverts, issue-to-merge lead time, ready queue time, risk split and audit-findings accurately (#223)", async () => {
    const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), "free-apm-metrics-"));
    try {
      const fixturePath = path.join(tmpDir, "fixture.json");
      const jsonOut = path.join(tmpDir, "out.json");
      await fs.writeFile(
        fixturePath,
        JSON.stringify({
          now: "2026-12-17T12:00:00Z",
          issues: [
            { number: 10, state: "CLOSED", createdAt: "2026-12-10T00:00:00Z", labels: [{ name: "ready" }] },
            { number: 11, state: "CLOSED", createdAt: "2026-12-12T00:00:00Z", labels: [{ name: "ready" }, { name: "audit-finding" }] },
            { number: 12, state: "OPEN", createdAt: "2026-12-15T00:00:00Z", labels: [{ name: "audit-finding" }] }
          ],
          readyEventsByIssue: {
            10: "2026-12-10T04:00:00Z",
            11: "2026-12-12T10:00:00Z"
          },
          pullRequests: [
            {
              number: 100,
              title: "feat: feature A",
              body: "Fixes #10",
              mergedAt: "2026-12-10T12:00:00Z",
              closedAt: "2026-12-10T12:00:00Z",
              labels: [{ name: "risk:low" }]
            },
            {
              number: 101,
              title: "feat: feature B",
              body: "Fixes #11",
              mergedAt: "2026-12-13T00:00:00Z",
              closedAt: "2026-12-13T00:00:00Z",
              labels: [{ name: "risk:high" }]
            },
            {
              number: 102,
              title: "Revert \"feat: feature B\"",
              body: "Rollback",
              mergedAt: "2026-12-13T02:00:00Z",
              closedAt: "2026-12-13T02:00:00Z",
              labels: [{ name: "risk:high" }]
            },
            {
              number: 103,
              title: "wip: abandoned",
              body: "",
              mergedAt: null,
              closedAt: "2026-12-14T00:00:00Z",
              labels: []
            }
          ]
        }),
        "utf8"
      );

      await execFileAsync(process.execPath, [
        METRICS_SCRIPT,
        "--fixture",
        fixturePath,
        "--days",
        "30",
        "--json",
        jsonOut
      ]);
      const result = JSON.parse(await fs.readFile(jsonOut, "utf8")) as {
        pullRequests: {
          mergedCount: number;
          closedUnmergedCount: number;
          revertCount: number;
          revertRatePct: number;
          riskHighMerged: number;
          riskLowMerged: number;
        };
        leadTimeHours: { issueToMergeSampleCount: number; issueToMergeMedian: number; readyToMergeMedian: number };
        queueToReadyHours: { sampleCount: number; median: number };
        auditFindings: { issuesTotal: number; issuesOpen: number };
      };

      assert.equal(result.pullRequests.mergedCount, 3);
      assert.equal(result.pullRequests.closedUnmergedCount, 1);
      assert.equal(result.pullRequests.revertCount, 1);
      assert.equal(result.pullRequests.revertRatePct, 33.3);
      assert.equal(result.pullRequests.riskHighMerged, 2);
      assert.equal(result.pullRequests.riskLowMerged, 1);
      assert.equal(result.leadTimeHours.issueToMergeSampleCount, 2);
      assert.equal(result.leadTimeHours.issueToMergeMedian, 18); // (12h + 24h)/2 = 18h
      assert.equal(result.leadTimeHours.readyToMergeMedian, 11); // (8h + 14h)/2 = 11h
      assert.equal(result.queueToReadyHours.sampleCount, 2);
      assert.equal(result.queueToReadyHours.median, 7); // (4h + 10h)/2 = 7h
      assert.equal(result.auditFindings.issuesTotal, 2);
      assert.equal(result.auditFindings.issuesOpen, 1);
    } finally {
      await fs.rm(tmpDir, { recursive: true, force: true });
    }
  });
});
