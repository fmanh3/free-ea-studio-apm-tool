import { describe, it } from "node:test";
import assert from "node:assert/strict";
import type { AddressInfo } from "node:net";
import { PGlite } from "@electric-sql/pglite";
import { createAppBundle } from "../app";
import {
  createPgliteDatabase,
  createRepositories,
  runPendingMigrations,
  seedDatabase
} from "../db";
import { createSignedSessionToken } from "../services/securityEngine";
import { buildDataQualityAndLeverageReport } from "../services/questionRegistryEngine";
import { generateDecoupledLandscape } from "../services/seedLandscape";

interface QualityFieldMeasurementShape {
  objectType: string;
  fieldName: string;
  label: string;
  isMust: boolean;
  totalEligible: number;
  filledValid: number;
  unknownCount?: number;
  missingCount: number;
  placeholderCount: number;
  distinctValuesCount: number;
  coveragePct: number;
  category: string;
  missingObjectIds: string[];
  unlockedQuestionsCount: number;
}

interface PriorityActionShape extends QualityFieldMeasurementShape {
  rank: number;
  priorityClass: string;
  priorityClassLabel: string;
  explorerCondition: string;
  explorerUrlQuery: string;
}

interface TrustProfileShape {
  objectType: string;
  total: number;
  missingSourceOfTruth?: number;
  missingSourceRef?: number;
  missingLastVerifiedAt?: number;
  staleVerificationCount?: number;
  lowConfidenceCount?: number;
  missingConfidenceCount?: number;
  inferredCount?: number;
  placeholderOwnerCount?: number;
  noOwnerCount?: number;
}

interface KnownExceptionShape {
  id: string;
  objectType: string;
  fieldName: string;
  reason: string;
  affectedCount: number;
}

interface DataQualityReportV2Shape {
  contractViolationsCount: number;
  decisionGapsCount: number;
  trustGapsCount?: number;
  meaninglessFieldsCount?: number;
  knownExceptionsCount?: number;
  componentHygiene?: {
    totalTechnicalApps: number;
    exemptSaasOrReviewedCount: number;
    missingBreakdownIds: string[];
  };
  trustProfile: TrustProfileShape[];
  knownExceptions?: KnownExceptionShape[];
  priorityActions?: PriorityActionShape[];
  allFieldMeasurements: QualityFieldMeasurementShape[];
}

describe("Epic #320 Del Q1 (#321): Context-Aware Data Quality Engine v2, Trust Matrix & Known Exceptions", () => {
  it("enforces SaaS technicalControl=None rules, separates Unknown counts, computes 9-field TrustProfileDto, isolates Known Exceptions and ranks PriorityActions against PGlite", async () => {
    const pgLite = new PGlite();
    const sqlDb = createPgliteDatabase(pgLite);

    try {
      await runPendingMigrations(sqlDb);
      await seedDatabase(sqlDb);

      const sessionSecret = "dq-v2-secret-0123456789abcdef";
      const bundle = createAppBundle({
        sqlDb,
        requireDatabase: true,
        nodeEnv: "production",
        sharedPassword: "dq-v2-shared-password",
        rootAdminEmails: ["dq@example.org"],
        sessionSecret
      });

      const server = await new Promise<import("http").Server>(resolve => {
        const s = bundle.app.listen(0, () => resolve(s));
      });

      try {
        const baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
        const oidcUser = { name: "Kvalitetstestare", email: "dq@example.org", authMethod: "oidc" as const };
        const token = createSignedSessionToken(oidcUser, sessionSecret, 3_600_000);
        await createRepositories(sqlDb).session.createSession(
          token,
          oidcUser,
          new Date(Date.now() + 3_600_000).toISOString()
        );
        const headers = { Authorization: `Bearer ${token}`, "Content-Type": "application/json" };

        // 1. Lägg till en SaaS-applikation utan intern kodkontroll men med saknat MUST-fält (workState),
        //    ett fält på en App med låg confidence (< 50), gammal verifiering (> 180d) & saknad sourceRef,
        //    samt en Service med explicit sloClass = "Undefined".
        const postNode = async (node: Record<string, unknown>) => {
          const r = await fetch(`${baseUrl}/api/graph/nodes`, {
            method: "POST",
            headers,
            body: JSON.stringify(node)
          });
          assert.equal(r.status, 200, `Expected 200 for node ${String(node.id)}, got ${r.status}`);
        };

        await postNode({
          id: "app-saas-test",
          type: "Applikation",
          name: "Extern SaaS-Tjänst",
          description: "SaaS utan intern kodkontroll",
          applicationType: "API",
          deliveryModel: "SaaS",
          deployModel: "SaaS",
          technicalControl: "None",
          domainId: "dom-1",
          ownerTeamId: "team-1",
          architectureState: "AsIs",
          operationalState: "Active",
          portfolioAction: "Tolerate",
          criticality: "Medium",
          tempo: 12,
          // workState utelämnas avsiktligt -> ska bli Kontraktsbrott!
          // techDebt, developedByTeamId, operatedByTeamId utelämnas -> ska INTE straffas för SaaS/None!
          sourceOfTruth: "APM",
          sourceRef: "https://vendor.example.org/trust-center",
          lastVerifiedAt: new Date(Date.now() - 200 * 86400 * 1000).toISOString(),
          evidenceLevel: "Inferred",
          confidence: 35
        });

        await postNode({
          id: "svc-undefined-slo",
          type: "Service",
          name: "Legacy Batch Tjänst",
          description: "Tjänst med ärligt Undefined på sloClass",
          serviceType: "BatchQueue",
          contractRef: "asyncapi://legacy-batch",
          ownerTeamId: "team-1",
          domainId: "dom-1",
          tempo: 24,
          sloClass: "Undefined"
          // Proveniens saknas avsiktligt -> ska synas i TrustProfileDto
        });

        const dqRes = await fetch(`${baseUrl}/api/data-quality`, { headers });
        assert.equal(dqRes.status, 200);
        const dq = (await dqRes.json()) as DataQualityReportV2Shape;

        // 1. SaaS technicalControl=None: ska ej flagga techDebt/developedByTeamId, men ska flagga workState som Kontraktsbrott
        const techDebtMetric = dq.allFieldMeasurements.find(
          m => m.objectType === "Applikation" && m.fieldName === "techDebt"
        );
        assert.ok(techDebtMetric, "techDebt measurement must exist");
        assert.equal(
          techDebtMetric.missingObjectIds.includes("app-saas-test"),
          false,
          "SaaS app with technicalControl=None must be exempt from techDebt gap"
        );

        const workStateMetric = dq.allFieldMeasurements.find(
          m => m.objectType === "Applikation" && m.fieldName === "workState"
        );
        assert.ok(workStateMetric, "workState MUST contract measurement must exist");
        assert.equal(workStateMetric.isMust, true);
        assert.equal(workStateMetric.category, "Kontraktsbrott");
        assert.ok(workStateMetric.missingObjectIds.includes("app-saas-test"));

        assert.ok(dq.componentHygiene, "componentHygiene summary must exist");
        assert.equal(
          dq.componentHygiene.missingBreakdownIds.includes("app-saas-test"),
          false,
          "SaaS app with technicalControl=None must not be flagged for missing component breakdown"
        );

        // 2. Ärlig Unknown / Undefined-separering (unknownCount)
        const sloMetric = dq.allFieldMeasurements.find(
          m => m.objectType === "Service" && m.fieldName === "sloClass"
        );
        assert.ok(sloMetric, "Service.sloClass measurement must exist");
        assert.ok((sloMetric.unknownCount ?? 0) >= 1, "Explicit Undefined must increment unknownCount");
        assert.equal(
          sloMetric.missingObjectIds.includes("svc-undefined-slo"),
          false,
          "Explicit Undefined must NOT be penalized in missingObjectIds"
        );
        assert.equal(
          sloMetric.filledValid + (sloMetric.unknownCount ?? 0) + sloMetric.missingCount,
          sloMetric.totalEligible,
          "filledValid + unknownCount + missingCount must equal totalEligible"
        );

        // 3. 9-fälts TrustProfileDto per objekttyp
        const appTrust = dq.trustProfile.find(t => t.objectType === "Applikation");
        const svcTrust = dq.trustProfile.find(t => t.objectType === "Service");
        assert.ok(appTrust && svcTrust);
        assert.ok((appTrust.staleVerificationCount ?? 0) >= 1, "app-saas-test (>180d) must increment staleVerificationCount");
        assert.ok((appTrust.lowConfidenceCount ?? 0) >= 1, "app-saas-test (confidence=35 < 50) must increment lowConfidenceCount");
        assert.ok((appTrust.inferredCount ?? 0) >= 1, "app-saas-test (Inferred) must increment inferredCount");
        assert.ok((svcTrust.missingSourceOfTruth ?? 0) >= 1, "svc-undefined-slo must increment missingSourceOfTruth");
        assert.ok((svcTrust.missingSourceRef ?? 0) >= 1, "svc-undefined-slo must increment missingSourceRef");
        assert.ok((svcTrust.missingLastVerifiedAt ?? 0) >= 1, "svc-undefined-slo must increment missingLastVerifiedAt");
        assert.ok((svcTrust.missingConfidenceCount ?? 0) >= 1, "svc-undefined-slo must increment missingConfidenceCount");

        // 4. Kända undantag i egen lista och exkluderade från aktiva priorityActions
        assert.ok(Array.isArray(dq.knownExceptions) && dq.knownExceptions.length > 0, "knownExceptions must be populated");
        assert.ok((dq.knownExceptionsCount ?? 0) >= 1);
        const commercialProdMetric = dq.allFieldMeasurements.find(
          m => m.objectType === "Applikation" && m.fieldName === "commercialProductId"
        );
        assert.ok(commercialProdMetric);
        assert.equal(commercialProdMetric.category, "Kända undantag");
        assert.ok(Array.isArray(dq.priorityActions) && dq.priorityActions.length > 0);
        assert.equal(
          dq.priorityActions.some(a => a.category === "Kända undantag"),
          false,
          "Kända undantag must be isolated from active priorityActions"
        );

        // 5. Objektiv ranking i priorityActions + Explorer-djuplänk
        const classOrder: Record<string, number> = {
          Kontraktsbrott: 0,
          UtsvultenVy: 1,
          PartielltBeslutsunderlag: 2,
          Tillit: 3,
          Intetsägande: 4
        };
        for (let i = 1; i < dq.priorityActions.length; i++) {
          const prev = dq.priorityActions[i - 1];
          const curr = dq.priorityActions[i];
          assert.ok(
            classOrder[prev.priorityClass] <= classOrder[curr.priorityClass],
            `priorityActions out of order: ${prev.priorityClass} before ${curr.priorityClass}`
          );
          if (prev.priorityClass === curr.priorityClass) {
            assert.ok(
              prev.unlockedQuestionsCount >= curr.unlockedQuestionsCount,
              "Within the same priorityClass, higher unlockedQuestionsCount must rank first"
            );
          }
          assert.ok(curr.explorerUrlQuery.includes(`type=${curr.objectType}`));
          assert.ok(curr.explorerUrlQuery.includes(`field=${curr.fieldName}`));
        }
      } finally {
        await new Promise<void>(resolve => server.close(() => resolve()));
      }
    } finally {
      await sqlDb.close();
    }
  });

  it("flags Intetsägande when a field has 100% coverage and only 1 distinct value across >= 3 objects", () => {
    const { nodes, edges } = generateDecoupledLandscape();
    for (const n of nodes) {
      if (n.type === "Komponent") {
        n.techRadarStatus = "Adopt";
      }
    }
    const report = buildDataQualityAndLeverageReport(nodes, edges) as unknown as DataQualityReportV2Shape;
    const radarMetric = report.allFieldMeasurements.find(
      m => m.objectType === "Komponent" && m.fieldName === "techRadarStatus"
    );
    assert.ok(radarMetric);
    assert.equal(radarMetric.category, "Intetsägande");
    assert.equal(radarMetric.distinctValuesCount, 1);
    const priorityEntry = report.priorityActions?.find(
      p => p.objectType === "Komponent" && p.fieldName === "techRadarStatus"
    );
    assert.ok(priorityEntry, "Intetsägande field must appear in priorityActions with equals condition");
    assert.equal(priorityEntry.priorityClass, "Intetsägande");
  });
});
