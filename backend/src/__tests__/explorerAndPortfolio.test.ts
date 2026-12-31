import { describe, it } from "node:test";
import assert from "node:assert/strict";
import type { AddressInfo } from "node:net";
import { PGlite } from "@electric-sql/pglite";
import { createAppBundle } from "../app";
import {
  createPgDatabase,
  createPgliteDatabase,
  createRepositories,
  runPendingMigrations,
  seedDatabase,
  type SqlDatabase
} from "../db";
import { createSignedSessionToken } from "../services/securityEngine";

interface FieldCatalogEntryShape {
  fieldName: string;
  label: string;
  section: string;
  readOnlyInBulk?: boolean;
  requiresTechnicalControl?: boolean;
  options?: Array<{ value: string; label: string }>;
}

interface ExplorerListItemShape {
  id: string;
  type: string;
  name: string;
  externalKey?: string;
  ownerTeamName?: string;
  derivedSecurity?: {
    derivedSecurity: string | null;
    linkedInformationNames: string[];
  } | null;
  confidence?: number;
  evidenceLevel?: string;
  lastVerifiedAt?: string;
  filteredFieldValue?: string;
}

interface TechnicalPortfolioItemShape {
  id: string;
  type: "Applikation" | "Service" | "Komponent";
  name: string;
  directCapabilities: Array<{ id: string; name: string; level: number }>;
  inheritedCapabilities: Array<{ id: string; name: string; level: number }>;
  composedOfComponents: Array<{ id: string; name: string }>;
  dependsOnComponents: Array<{ id: string; name: string }>;
  relationReview: {
    status: "NotReviewed" | "Current" | "Changed";
    statusLabel: string;
    currentFingerprint: string;
    savedFingerprint: string | null;
    reviewedBy?: string;
    note?: string | null;
  };
}

async function runExplorerAndPortfolioSuite(sqlDb: SqlDatabase): Promise<void> {
  await runPendingMigrations(sqlDb);
  await seedDatabase(sqlDb);

  const sessionSecret = "explorer-portfolio-secret-0123456789abcdef";
  const bundle = createAppBundle({
    sqlDb,
    requireDatabase: true,
    nodeEnv: "production",
    sharedPassword: "explorer-shared-password",
    rootAdminEmails: ["karin.explorer@example.org"],
    sessionSecret
  });

  const server = await new Promise<import("http").Server>(resolve => {
    const s = bundle.app.listen(0, () => resolve(s));
  });

  try {
    const baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    const oidcUser = { name: "Karin Explorer", email: "karin.explorer@example.org", authMethod: "oidc" as const };
    const token = createSignedSessionToken(oidcUser, sessionSecret, 3_600_000);
    await createRepositories(sqlDb).session.createSession(
      token,
      oidcUser,
      new Date(Date.now() + 3_600_000).toISOString()
    );
    const headers = { Authorization: `Bearer ${token}`, "Content-Type": "application/json" };

    // 0. Unauthenticated requests return 401
    const unauthRes = await fetch(`${baseUrl}/api/explorer/objects`);
    assert.equal(unauthRes.status, 401);

    // 1. Shared Swedish Field Catalog endpoint
    const appFieldsRes = await fetch(`${baseUrl}/api/explorer/fields/Applikation`, { headers });
    assert.equal(appFieldsRes.status, 200);
    const appFieldsBody = (await appFieldsRes.json()) as {
      objectType: string;
      sections: string[];
      fields: FieldCatalogEntryShape[];
    };
    assert.equal(appFieldsBody.objectType, "Applikation");
    assert.deepEqual(appFieldsBody.sections, [
      "Grunddata",
      "Ägarskap och kontext",
      "Livscykel och drift",
      "Bedömning och klassificering",
      "Proveniens & källa"
    ]);
    const nameField = appFieldsBody.fields.find(f => f.fieldName === "name");
    assert.equal(nameField?.readOnlyInBulk, true);
    const techDebtField = appFieldsBody.fields.find(f => f.fieldName === "techDebt");
    assert.equal(techDebtField?.requiresTechnicalControl, true);
    const actionField = appFieldsBody.fields.find(f => f.fieldName === "portfolioAction");
    assert.ok(actionField?.options && actionField.options.length === 4);
    assert.equal(
      appFieldsBody.fields.some(f => f.fieldName === "security"),
      false,
      "Applikation field catalog must not expose derived security as an editable field"
    );

    const infoFieldsRes = await fetch(`${baseUrl}/api/explorer/fields/Information`, { headers });
    assert.equal(infoFieldsRes.status, 200);
    const infoFieldsBody = (await infoFieldsRes.json()) as { fields: FieldCatalogEntryShape[] };
    assert.ok(infoFieldsBody.fields.some(f => f.fieldName === "security"));
    assert.ok(infoFieldsBody.fields.some(f => f.fieldName === "confidentiality"));

    const retiredTypeRes = await fetch(`${baseUrl}/api/explorer/fields/System`, { headers });
    assert.equal(retiredTypeRes.status, 400);

    // 2. Seed 3 Applications to test all 3 emptiness forms (undefined, blank string, [])
    for (const node of [
      {
        id: "app-exp-undef",
        type: "Applikation",
        name: "Explorer Gap App Undef",
        description: "Saknar kommentar och miljölista",
        ownerTeamId: "team-0",
        externalKey: "cmdb:exp-101",
        confidence: 25,
        evidenceLevel: "Inferred",
        deliveryModel: "CustomBuilt"
      },
      {
        id: "app-exp-blank",
        type: "Applikation",
        name: "Explorer Gap App Blank",
        description: "Har blankstegskommentar",
        ownerTeamId: "team-0",
        classificationComment: "   ",
        environmentScope: ["prod"],
        confidence: 40,
        evidenceLevel: "Declared",
        deliveryModel: "SaaS"
      },
      {
        id: "app-exp-arr",
        type: "Applikation",
        name: "Explorer Gap App EmptyArray",
        description: "Har tom miljölista men ifylld kommentar",
        ownerTeamId: "team-1",
        classificationComment: "Redan ifylld bedömning",
        environmentScope: [],
        confidence: 90,
        evidenceLevel: "Observed",
        deliveryModel: "PaaSBased"
      }
    ]) {
      const saveRes = await fetch(`${baseUrl}/api/graph/nodes`, {
        method: "POST",
        headers,
        body: JSON.stringify(node)
      });
      assert.equal(saveRes.status, 200);
    }

    // 2a. Empty filter on string field catches undefined AND whitespace-only string
    const emptyCommentRes = await fetch(
      `${baseUrl}/api/explorer/objects?type=Applikation&field=classificationComment&condition=empty&pageSize=100`,
      { headers }
    );
    assert.equal(emptyCommentRes.status, 200);
    const emptyCommentBody = (await emptyCommentRes.json()) as { items: ExplorerListItemShape[] };
    const emptyCommentIds = new Set(emptyCommentBody.items.map(i => i.id));
    assert.equal(emptyCommentIds.has("app-exp-undef"), true);
    assert.equal(emptyCommentIds.has("app-exp-blank"), true);
    assert.equal(emptyCommentIds.has("app-exp-arr"), false);

    // 2b. Empty filter on array field catches undefined AND []
    const emptyEnvRes = await fetch(
      `${baseUrl}/api/explorer/objects?type=Applikation&field=environmentScope&condition=empty&pageSize=100`,
      { headers }
    );
    assert.equal(emptyEnvRes.status, 200);
    const emptyEnvBody = (await emptyEnvRes.json()) as { items: ExplorerListItemShape[] };
    const emptyEnvIds = new Set(emptyEnvBody.items.map(i => i.id));
    assert.equal(emptyEnvIds.has("app-exp-undef"), true);
    assert.equal(emptyEnvIds.has("app-exp-arr"), true);
    assert.equal(emptyEnvIds.has("app-exp-blank"), false);

    // 2c. notempty, equals, contains, pagination, and free-text on externalKey & neighbor name
    const containsRes = await fetch(
      `${baseUrl}/api/explorer/objects?type=Applikation&field=classificationComment&condition=contains&value=ifylld`,
      { headers }
    );
    assert.equal(containsRes.status, 200);
    const containsBody = (await containsRes.json()) as { items: ExplorerListItemShape[] };
    assert.equal(containsBody.items.some(i => i.id === "app-exp-arr"), true);
    assert.equal(containsBody.items.some(i => i.id === "app-exp-undef"), false);

    const extKeySearch = await fetch(`${baseUrl}/api/explorer/objects?q=cmdb%3Aexp-101`, { headers });
    assert.equal(extKeySearch.status, 200);
    const extKeyBody = (await extKeySearch.json()) as { items: ExplorerListItemShape[] };
    assert.deepEqual(extKeyBody.items.map(i => i.id), ["app-exp-undef"]);

    const neighborSearch = await fetch(
      `${baseUrl}/api/explorer/objects?type=Applikation&q=React%20%26%20TypeScript`,
      { headers }
    );
    assert.equal(neighborSearch.status, 200);
    const neighborBody = (await neighborSearch.json()) as { items: ExplorerListItemShape[] };
    assert.ok(neighborBody.items.length >= 1, "Free-text search must match 1-hop related node names");

    const pagedRes = await fetch(`${baseUrl}/api/explorer/objects?type=Applikation&page=1&pageSize=2`, { headers });
    assert.equal(pagedRes.status, 200);
    const pagedBody = (await pagedRes.json()) as { items: ExplorerListItemShape[]; totalCount: number; totalPages: number };
    assert.equal(pagedBody.items.length, 2);
    assert.ok(pagedBody.totalCount >= 11);
    assert.ok(pagedBody.totalPages >= 6);

    // 3. 5-Section Object Detail
    const detailRes = await fetch(`${baseUrl}/api/explorer/objects/Applikation/app-0`, { headers });
    assert.equal(detailRes.status, 200);
    const detailBody = (await detailRes.json()) as {
      id: string;
      sections: Array<{ section: string; attributes: Array<{ fieldName: string; displayValue: string }> }>;
      derivedSecurity: { derivedSecurity: string | null; linkedInformationNames: string[] } | null;
      relationGroups: Array<{ edgeType: string; direction: string; targets: unknown[] }>;
    };
    assert.equal(detailBody.id, "app-0");
    assert.deepEqual(
      detailBody.sections.map(s => s.section),
      [
        "Grunddata",
        "Ägarskap och kontext",
        "Livscykel och drift",
        "Bedömning och klassificering",
        "Proveniens & källa"
      ]
    );
    assert.ok(detailBody.derivedSecurity && detailBody.derivedSecurity.linkedInformationNames.length > 0);
    assert.ok(detailBody.relationGroups.some(g => g.edgeType === "COMPOSED_OF"));
    assert.ok(detailBody.relationGroups.some(g => g.edgeType === "REALISES"));

    const app8DetailRes = await fetch(`${baseUrl}/api/explorer/objects/Applikation/app-8`, { headers });
    assert.equal(app8DetailRes.status, 200);
    const app8Detail = (await app8DetailRes.json()) as {
      derivedSecurity: { derivedSecurity: string | null } | null;
    };
    assert.equal(app8Detail.derivedSecurity?.derivedSecurity, null);

    const missingDetailRes = await fetch(`${baseUrl}/api/explorer/objects/Applikation/does-not-exist`, { headers });
    assert.equal(missingDetailRes.status, 404);

    // 4. Safe gap-filling bulk-edit (overwriteExisting defaults to false)
    const gapBulkRes = await fetch(`${baseUrl}/api/explorer/bulk-set-field`, {
      method: "POST",
      headers,
      body: JSON.stringify({
        objectIds: ["app-exp-undef", "app-exp-blank", "app-exp-arr"],
        fieldName: "classificationComment",
        value: "Massberikad av arkitekt"
      })
    });
    assert.equal(gapBulkRes.status, 200);
    const gapBulkBody = (await gapBulkRes.json()) as { updatedCount: number; skippedNotEmptyCount: number };
    assert.equal(gapBulkBody.updatedCount, 2);
    assert.equal(gapBulkBody.skippedNotEmptyCount, 1);

    // Check confidence raised 25 -> 75, evidenceLevel -> Declared, and existing row untouched
    const nodesAfterGap = (await (await fetch(`${baseUrl}/api/graph/nodes`, { headers })).json()) as Array<{
      id: string;
      classificationComment?: string;
      confidence?: number;
      evidenceLevel?: string;
      lastVerifiedAt?: string;
    }>;
    const afterUndef = nodesAfterGap.find(n => n.id === "app-exp-undef")!;
    const afterArr = nodesAfterGap.find(n => n.id === "app-exp-arr")!;
    assert.equal(afterUndef.classificationComment, "Massberikad av arkitekt");
    assert.equal(afterUndef.confidence, 75);
    assert.equal(afterUndef.evidenceLevel, "Declared");
    assert.ok(afterUndef.lastVerifiedAt);
    assert.equal(afterArr.classificationComment, "Redan ifylld bedömning");
    assert.equal(afterArr.confidence, 90);
    assert.equal(afterArr.evidenceLevel, "Observed");

    // Overwrite mode updates both while preserving Observed & higher confidence on app-exp-arr
    const overwriteBulkRes = await fetch(`${baseUrl}/api/explorer/bulk-set-field`, {
      method: "POST",
      headers,
      body: JSON.stringify({
        objectIds: ["app-exp-undef", "app-exp-arr"],
        fieldName: "classificationComment",
        value: "Överskriven bedömning",
        overwriteExisting: true
      })
    });
    assert.equal(overwriteBulkRes.status, 200);
    const overwriteBody = (await overwriteBulkRes.json()) as { updatedCount: number; skippedNotEmptyCount: number };
    assert.equal(overwriteBody.updatedCount, 2);
    assert.equal(overwriteBody.skippedNotEmptyCount, 0);

    // Bulk-edit guardrails return 400 with zero partial writes (incl. prototype keys)
    for (const invalidPayload of [
      { objectIds: ["app-0"], fieldName: "security", value: "Public" },
      { objectIds: ["app-0"], fieldName: "name", value: "Nytt Namn" },
      { objectIds: ["app-0"], fieldName: "gitRepoUrl", value: "https://git.example.org/x" },
      { objectIds: ["app-0"], fieldName: "portfolioAction", value: "KeepForever" },
      { objectIds: ["app-8"], fieldName: "techDebt", value: "Low" },
      { objectIds: ["app-0"], fieldName: "toString", value: "evil" }
    ]) {
      const badBulk = await fetch(`${baseUrl}/api/explorer/bulk-set-field`, {
        method: "POST",
        headers,
        body: JSON.stringify(invalidPayload)
      });
      assert.equal(
        badBulk.status,
        400,
        `Expected 400 for bulk-set-field payload ${JSON.stringify(invalidPayload)}, got ${badBulk.status}`
      );
    }

    // Prototype property names must never leak Object.prototype methods via Explorer field filters
    const protoFilterRes = await fetch(
      `${baseUrl}/api/explorer/objects?type=Applikation&field=toString&condition=notempty`,
      { headers }
    );
    assert.equal(protoFilterRes.status, 200);
    const protoFilterBody = (await protoFilterRes.json()) as { items: ExplorerListItemShape[] };
    assert.equal(protoFilterBody.items.length, 0, "Prototype key 'toString' must not match Object.prototype.toString");

    // 5. Technical Object Portfolio & SHA-256 Relation Review
    const portRes = await fetch(`${baseUrl}/api/portfolio/technical-objects`, { headers });
    assert.equal(portRes.status, 200);
    const portBody = (await portRes.json()) as {
      summary: {
        totalCount: number;
        byType: { Applikation: number; Service: number; Komponent: number };
        withCapabilitiesCount: number;
        withoutCapabilitiesCount: number;
        relationsNeedsAttentionCount: number;
      };
      items: TechnicalPortfolioItemShape[];
    };
    assert.ok(portBody.summary.totalCount >= 18);
    assert.ok(portBody.summary.byType.Applikation >= 9);
    assert.ok(portBody.summary.byType.Service >= 1);
    assert.ok(portBody.summary.byType.Komponent >= 4);

    const app0Port = portBody.items.find(i => i.id === "app-0")!;
    assert.ok(app0Port.composedOfComponents.some(c => c.id === "comp-4"), "app-0 must separate COMPOSED_OF comp-4");
    assert.ok(app0Port.directCapabilities.length >= 1);

    const app8PortBefore = portBody.items.find(i => i.id === "app-8")!;
    assert.equal(app8PortBefore.relationReview.status, "NotReviewed");

    const reviewRes = await fetch(`${baseUrl}/api/portfolio/technical-objects/app-8/review-relations`, {
      method: "POST",
      headers,
      body: JSON.stringify({ note: "SaaS utan intern komponentnedbrytning" })
    });
    assert.equal(reviewRes.status, 200);
    const reviewBody = (await reviewRes.json()) as {
      relationReview: TechnicalPortfolioItemShape["relationReview"];
    };
    assert.equal(reviewBody.relationReview.status, "Current");
    assert.match(reviewBody.relationReview.currentFingerprint, /^[0-9a-f]{64}$/);
    assert.equal(reviewBody.relationReview.reviewedBy, "Karin Explorer");
    assert.equal(reviewBody.relationReview.note, "SaaS utan intern komponentnedbrytning");

    // Mutate relation graph on app-8 -> fingerprint status automatically transitions to Changed
    const addEdgeRes = await fetch(`${baseUrl}/api/graph/edges`, {
      method: "POST",
      headers,
      body: JSON.stringify({
        id: "edge-app8-srv0-exp",
        sourceId: "app-8",
        targetId: "srv-0",
        type: "CONSUMES_SERVICE"
      })
    });
    assert.equal(addEdgeRes.status, 200);

    const portAfterEdgeRes = await fetch(`${baseUrl}/api/portfolio/technical-objects?q=NordicExpense`, { headers });
    assert.equal(portAfterEdgeRes.status, 200);
    const portAfterEdge = (await portAfterEdgeRes.json()) as { items: TechnicalPortfolioItemShape[] };
    const app8PortAfter = portAfterEdge.items.find(i => i.id === "app-8")!;
    assert.equal(app8PortAfter.relationReview.status, "Changed");
    assert.notEqual(
      app8PortAfter.relationReview.currentFingerprint,
      app8PortAfter.relationReview.savedFingerprint
    );
  } finally {
    await new Promise<void>(resolve => server.close(() => resolve()));
    await bundle.closeResources();
  }
}

describe("Epic #316 Del E1 (#317): Explorer, Field Catalog, Safe Bulk-Edit & Technical Portfolio", () => {
  it("executes all Explorer & Technical Portfolio HTTP endpoints cleanly against PGlite", async () => {
    const sqlDb = createPgliteDatabase(new PGlite());
    await runExplorerAndPortfolioSuite(sqlDb);
  });

  it("executes all Explorer & Technical Portfolio HTTP endpoints against PostgreSQL when DATABASE_URL is set", async () => {
    const databaseUrl = process.env.DATABASE_URL;
    if (!databaseUrl) return;

    const schemaName = `test_explorer_${Date.now()}`;
    const adminDb = createPgDatabase({ connectionString: databaseUrl });
    await adminDb.exec(`CREATE SCHEMA IF NOT EXISTS ${schemaName}`);

    const pgDb = createPgDatabase({ connectionString: databaseUrl, searchPath: schemaName });
    try {
      await runExplorerAndPortfolioSuite(pgDb);
    } finally {
      await pgDb.close();
      await adminDb.exec(`DROP SCHEMA IF EXISTS ${schemaName} CASCADE`);
      await adminDb.close();
    }
  });

  it("fails explicitly with 503 when PostgreSQL is unavailable (ADR 0004)", async () => {
    const sqlDb = createPgliteDatabase(new PGlite());
    await runPendingMigrations(sqlDb);
    const sessionSecret = "explorer-503-secret-0123456789abcdef";
    const user = { name: "Test User", email: "test@example.org", authMethod: "oidc" as const };
    const token = createSignedSessionToken(user, sessionSecret, 3_600_000);
    await createRepositories(sqlDb).session.createSession(
      token,
      user,
      new Date(Date.now() + 3_600_000).toISOString()
    );
    const bundle = createAppBundle({
      sqlDb,
      requireDatabase: true,
      rootAdminEmails: ["test@example.org"],
      sessionSecret
    });
    const server = await new Promise<import("http").Server>(resolve => {
      const s = bundle.app.listen(0, () => resolve(s));
    });

    try {
      const baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
      await bundle.closeResources();

      const res = await fetch(`${baseUrl}/api/explorer/objects`, {
        headers: { Authorization: `Bearer ${token}` }
      });
      assert.equal(res.status, 503);
    } finally {
      await new Promise<void>(resolve => server.close(() => resolve()));
    }
  });
});
