import { describe, it } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  CANONICAL_EDGE_TYPES,
  EA_OBJECT_TYPES,
  validateEAEdgePayload,
  validateEANodePayload
} from "../../shared/dist/index.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const frontendRoot = path.resolve(__dirname, "..");
const srcDir = path.resolve(frontendRoot, "src");

describe("Frontend Structural, Metamodel & React 19 Best-Practice Checks", () => {
  it("consumes closed shared EAObjectType and CanonicalEdgeType excluding System, Verksamhetsprodukt and REALIZES (#167)", () => {
    assert.equal(EA_OBJECT_TYPES.includes("System"), false, "System must remain retired from EAObjectType");
    assert.equal(
      EA_OBJECT_TYPES.includes("Verksamhetsprodukt"),
      false,
      "Verksamhetsprodukt must remain retired from EAObjectType"
    );
    assert.equal(EA_OBJECT_TYPES.includes("Produktomrade"), true);
    assert.equal(EA_OBJECT_TYPES.includes("Formaga"), true);
    assert.equal(CANONICAL_EDGE_TYPES.includes("REALISES"), true);
    assert.equal(CANONICAL_EDGE_TYPES.includes("REALIZES"), false);

    assert.equal(
      validateEANodePayload({ id: "x", type: "System", name: "Old", description: "" }).valid,
      false
    );
    assert.equal(
      validateEAEdgePayload({ id: "e", sourceId: "a", targetId: "b", type: "REALIZES" }).valid,
      false
    );
    assert.equal(
      validateEAEdgePayload({ id: "e", sourceId: "a", targetId: "b", type: "REALISES" }).valid,
      true
    );
  });

  it("verifies all core APM Lens & EA Studio view modules exist and export components", () => {
    const requiredFiles = [
      "WorkspaceErrorBoundary.tsx",
      "apm-lens/ApmLensApp.tsx",
      "apm-lens/ProductDomainView.tsx",
      "apm-lens/ProcurementWorkspacePanel.tsx",
      "apm-lens/DecisionComparisonMatrixView.tsx",
      "apm-lens/DataQualityView.tsx",
      "ea-studio/EaStudioApp.tsx",
      "ea-studio/LensLegendPanel.tsx",
      "ea-studio/lensTypes.ts",
      "ea-studio/PageCompareModal.tsx"
    ];
    for (const rel of requiredFiles) {
      assert.equal(fs.existsSync(path.join(srcDir, rel)), true, `Missing required frontend module: ${rel}`);
    }
  });

  it("ensures getApiUrl is centralized in apiClient.ts without inline duplicates across views (#129)", () => {
    assert.equal(fs.existsSync(path.join(srcDir, "apm-lens/apiClient.ts")), true);
    assert.equal(fs.existsSync(path.join(srcDir, "apm-lens/ApmIcons.tsx")), true);

    const checkDirs = ["apm-lens", "ea-studio"];
    for (const dir of checkDirs) {
      for (const file of fs.readdirSync(path.join(srcDir, dir))) {
        if (!file.endsWith(".tsx") && !file.endsWith(".ts")) continue;
        if (file === "apiClient.ts") continue;
        const content = fs.readFileSync(path.join(srcDir, dir, file), "utf8");
        assert.equal(
          content.includes("const getApiUrl ="),
          false,
          `Duplicate inline getApiUrl found in ${dir}/${file} — import from apiClient.ts instead`
        );
      }
    }
  });

  it("enforces explicit TypeScript strict mode, ErrorBoundary around lazy routes, and authenticated binary downloads (#139)", () => {
    const tsconfigApp = fs.readFileSync(path.join(frontendRoot, "tsconfig.app.json"), "utf8");
    assert.equal(tsconfigApp.includes('"strict": true'), true, "tsconfig.app.json must explicitly set strict: true");

    const indexHtml = fs.readFileSync(path.join(frontendRoot, "index.html"), "utf8");
    assert.equal(indexHtml.includes('lang="sv"'), true, "index.html must declare Swedish document language");

    const appTsx = fs.readFileSync(path.join(srcDir, "App.tsx"), "utf8");
    assert.equal(appTsx.includes("WorkspaceErrorBoundary"), true, "App.tsx must wrap lazy views in WorkspaceErrorBoundary");

    const matrixView = fs.readFileSync(path.join(srcDir, "apm-lens/DecisionComparisonMatrixView.tsx"), "utf8");
    assert.equal(
      matrixView.includes("downloadAuthenticatedFile"),
      true,
      "DecisionComparisonMatrixView.tsx must use authenticated fetch+Blob download for .xlsx"
    );
    assert.equal(
      matrixView.includes('href={getApiUrl(`/api/procurements/'),
      false,
      "Direct unauthenticated <a href> to protected /api/ endpoints must not be used"
    );

    const frontendPkg = JSON.parse(fs.readFileSync(path.join(frontendRoot, "package.json"), "utf8"));
    assert.equal(
      Boolean(frontendPkg.dependencies?.xlsx),
      false,
      "Vulnerable xlsx package must remain removed from frontend/package.json (#145)"
    );
  });

  it("surfaces board save failures via role='alert' banner in EaStudioApp and forbids empty catch {} blocks (#175)", () => {
    const eaStudioSrc = fs.readFileSync(path.join(srcDir, "ea-studio/EaStudioApp.tsx"), "utf8");
    assert.equal(eaStudioSrc.includes("saveError"), true, "EaStudioApp.tsx must track saveError state");
    assert.equal(eaStudioSrc.includes('role="alert"'), true, "EaStudioApp.tsx must render role='alert' save-error banner");

    const collectSourceFiles = (dir) => {
      const out = [];
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) {
          out.push(...collectSourceFiles(full));
        } else if (entry.name.endsWith(".ts") || entry.name.endsWith(".tsx")) {
          out.push(full);
        }
      }
      return out;
    };

    const catchBlockRegex = /\bcatch(?:\s*\([^)]*\))?\s*\{([^}]*)\}/g;
    for (const file of collectSourceFiles(srcDir)) {
      const content = fs.readFileSync(file, "utf8");
      const emptyMatches = [...content.matchAll(catchBlockRegex)].filter(
        m => m[1].replace(/\/\/[^\n]*/g, "").trim().length === 0
      );
      assert.equal(
        emptyMatches.length,
        0,
        `Empty or comment-only catch block found in ${path.relative(frontendRoot, file)}`
      );
    }
  });
});
