import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { generateDecoupledLandscape } from "../services/seedLandscape";
import {
  getObjectContractTemplate,
  listObjectContractTemplates
} from "../services/dataQualityEngine";
import {
  buildDataQualityAndLeverageReport,
  buildQuestionRegistryReport,
  getQuestionDetailById
} from "../services/questionRegistryEngine";

describe("Question Registry (>=50% Rule), Placeholder Detection & Leverage (#115–#116)", () => {
  it("dynamically transitions question status Blockerad -> Delvis -> Besvaras at 50% field coverage", () => {
    const { nodes, edges } = generateDecoupledLandscape();

    const blocked = getQuestionDetailById("A1-15", nodes, edges)!;
    assert.equal(blocked.question.status, "Blockerad");
    assert.ok(blocked.lasesUppTillsammansMed.some(s => s.id === "A5-08"));

    const apps = nodes.filter(n => n.type === "Applikation");
    apps[0].decommissionTargetYear = "2028";
    const partial = getQuestionDetailById("A1-15", nodes, edges)!;
    assert.equal(partial.question.status, "Delvis");

    for (let i = 1; i < Math.ceil(apps.length * 0.5); i++) {
      apps[i].decommissionTargetYear = "2029";
    }
    const answered = getQuestionDetailById("A1-15", nodes, edges)!;
    assert.equal(answered.question.status, "Besvaras");
  });

  it("detects sham placeholder owners, ranks leverage actions, and serves all 13 EAObjectType templates", () => {
    const { nodes, edges } = generateDecoupledLandscape();
    const app0 = nodes.find(n => n.id === "app-0")!;
    if (app0.type !== "Applikation") assert.fail("Expected Applikation node");
    app0.ownerTeamId = "TBD";

    const dq = buildDataQualityAndLeverageReport(nodes, edges);
    assert.ok(dq.placeholderAnomalies.some(a => a.objectId === "app-0" && a.fieldName === "ownerTeamId"));
    assert.ok(dq.leverageActionList[0].unlockedQuestionsCount >= 2);

    const templates = listObjectContractTemplates();
    assert.equal(templates.length, 13);
    assert.ok(getObjectContractTemplate("Applikation")?.fields.some(f => f.fieldName === "domainId"));

    const reg = buildQuestionRegistryReport(nodes, edges, { personas: ["A8"] });
    assert.ok(reg.totalCount >= 5);
  });
});
