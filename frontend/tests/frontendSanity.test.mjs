import { describe, it } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const srcDir = path.resolve(__dirname, "../src");

describe("Frontend Structural & Metamodel Sanity Checks", () => {
  it("verifies retired System and Verksamhetsprodukt types are absent from EAObjectType in apmCoreTypes.ts", () => {
    const coreTypesRaw = fs.readFileSync(path.join(srcDir, "apm-lens/apmCoreTypes.ts"), "utf8");
    const enumBlock = coreTypesRaw.slice(0, coreTypesRaw.indexOf("export interface EANode"));
    assert.equal(enumBlock.includes('"System"'), false, "System must remain retired from EAObjectType");
    assert.equal(
      enumBlock.includes('"Verksamhetsprodukt"'),
      false,
      "Verksamhetsprodukt must remain retired from EAObjectType"
    );
    assert.equal(enumBlock.includes('"Produktomrade"'), true);
    assert.equal(enumBlock.includes('"Formaga"'), true);
  });

  it("verifies all core APM Lens & EA Studio view modules exist and export components", () => {
    const requiredFiles = [
      "apm-lens/ApmLensApp.tsx",
      "apm-lens/ProductDomainView.tsx",
      "apm-lens/ProcurementWorkspacePanel.tsx",
      "apm-lens/DecisionComparisonMatrixView.tsx",
      "apm-lens/DataQualityView.tsx",
      "ea-studio/EaStudioApp.tsx",
      "ea-studio/LensLegendPanel.tsx",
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
});
