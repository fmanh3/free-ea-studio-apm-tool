import assert from "node:assert/strict";
import test from "node:test";
import zlib from "node:zlib";
import { PGlite } from "@electric-sql/pglite";
import { createPgliteDatabase, createRepositories, runPendingMigrations } from "../db";
import { parseXlsxWorkbook } from "../services/xlsxGridReader";
import {
  executeLandscapeWorkbookIngestInDb,
  planLandscapeWorkbookIngest
} from "../services/landscapeWorkbookIngestEngine";
import type { LandscapeWorkbookProfile } from "../services/landscapeWorkbookTypes";

function crc32(buf: Buffer): number {
  let crc = 0xffffffff;
  for (let i = 0; i < buf.length; i += 1) {
    crc ^= buf[i];
    for (let k = 0; k < 8; k += 1) {
      crc = (crc & 1) !== 0 ? 0xedb88320 ^ (crc >>> 1) : crc >>> 1;
    }
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function escapeXml(raw: string): string {
  return raw
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&apos;");
}

function toColLetter(idx0: number): string {
  let n = idx0 + 1;
  let out = "";
  while (n > 0) {
    const rem = (n - 1) % 26;
    out = String.fromCharCode(65 + rem) + out;
    n = Math.floor((n - 1) / 26);
  }
  return out;
}

function buildTestXlsxBuffer(
  sheets: Array<{ name: string; rows: Array<{ rowNum: number; cells: Record<number, string> }> }>
): Buffer {
  const sharedStrings: string[] = [];
  const sharedIdx = new Map<string, number>();
  const intern = (value: string): number => {
    const existing = sharedIdx.get(value);
    if (existing !== undefined) return existing;
    const idx = sharedStrings.length;
    sharedStrings.push(value);
    sharedIdx.set(value, idx);
    return idx;
  };

  const sheetFiles: Array<{ path: string; xml: string }> = [];
  const wbSheetsXml: string[] = [];
  const wbRelsXml: string[] = [];

  sheets.forEach((sh, i) => {
    const num = i + 1;
    wbSheetsXml.push(`<sheet name="${escapeXml(sh.name)}" sheetId="${num}" r:id="rId${num}"/>`);
    wbRelsXml.push(
      `<Relationship Id="rId${num}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${num}.xml"/>`
    );

    const rowsXml = sh.rows
      .map(r => {
        const cols = Object.keys(r.cells)
          .map(Number)
          .sort((a, b) => a - b);
        const cellsXml = cols
          .map(cIdx => {
            const val = r.cells[cIdx];
            const ref = `${toColLetter(cIdx)}${r.rowNum}`;
            if (/^\d+(?:\.\d+)?$/.test(val)) {
              return `<c r="${ref}"><v>${val}</v></c>`;
            }
            const sIdx = intern(val);
            return `<c r="${ref}" t="s"><v>${sIdx}</v></c>`;
          })
          .join("");
        return `<row r="${r.rowNum}">${cellsXml}</row>`;
      })
      .join("");

    sheetFiles.push({
      path: `xl/worksheets/sheet${num}.xml`,
      xml: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>${rowsXml}</sheetData></worksheet>`
    });
  });

  const sstXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><sst xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" count="${sharedStrings.length}" uniqueCount="${sharedStrings.length}">${sharedStrings
    .map(s => `<si><t>${escapeXml(s)}</t></si>`)
    .join("")}</sst>`;

  const entries: Array<{ name: string; data: Buffer }> = [
    {
      name: "xl/workbook.xml",
      data: Buffer.from(
        `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>${wbSheetsXml.join("")}</sheets></workbook>`,
        "utf8"
      )
    },
    {
      name: "xl/_rels/workbook.xml.rels",
      data: Buffer.from(
        `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${wbRelsXml.join("")}<Relationship Id="rId99" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/sharedStrings" Target="sharedStrings.xml"/></Relationships>`,
        "utf8"
      )
    },
    { name: "xl/sharedStrings.xml", data: Buffer.from(sstXml, "utf8") },
    ...sheetFiles.map(sf => ({ name: sf.path, data: Buffer.from(sf.xml, "utf8") }))
  ];

  const localParts: Buffer[] = [];
  const centralParts: Buffer[] = [];
  let offset = 0;

  for (const entry of entries) {
    const nameBuf = Buffer.from(entry.name, "utf8");
    const deflated = zlib.deflateRawSync(entry.data);
    const sum = crc32(entry.data);

    const localHeader = Buffer.alloc(30);
    localHeader.writeUInt32LE(0x04034b50, 0);
    localHeader.writeUInt16LE(20, 4);
    localHeader.writeUInt16LE(0, 6);
    localHeader.writeUInt16LE(8, 8);
    localHeader.writeUInt32LE(sum, 14);
    localHeader.writeUInt32LE(deflated.length, 18);
    localHeader.writeUInt32LE(entry.data.length, 22);
    localHeader.writeUInt16LE(nameBuf.length, 26);
    localHeader.writeUInt16LE(0, 28);
    localParts.push(localHeader, nameBuf, deflated);

    const centralHeader = Buffer.alloc(46);
    centralHeader.writeUInt32LE(0x02014b50, 0);
    centralHeader.writeUInt16LE(20, 4);
    centralHeader.writeUInt16LE(20, 6);
    centralHeader.writeUInt16LE(0, 8);
    centralHeader.writeUInt16LE(8, 10);
    centralHeader.writeUInt32LE(sum, 16);
    centralHeader.writeUInt32LE(deflated.length, 20);
    centralHeader.writeUInt32LE(entry.data.length, 24);
    centralHeader.writeUInt16LE(nameBuf.length, 28);
    centralHeader.writeUInt16LE(0, 30);
    centralHeader.writeUInt16LE(0, 32);
    centralHeader.writeUInt32LE(offset, 42);
    centralParts.push(centralHeader, nameBuf);

    offset += localHeader.length + nameBuf.length + deflated.length;
  }

  const centralBuf = Buffer.concat(centralParts);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(entries.length, 8);
  eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(centralBuf.length, 12);
  eocd.writeUInt32LE(offset, 16);

  return Buffer.concat([...localParts, centralBuf, eocd]);
}

function buildSyntheticSampleWorkbookAndProfile(): {
  buffer: Buffer;
  profile: LandscapeWorkbookProfile;
} {
  const buffer = buildTestXlsxBuffer([
    {
      name: "Domäner",
      rows: [
        { rowNum: 2, cells: { 0: "ID", 1: "Domän", 2: "Beskrivning", 4: "Lager", 5: "Ägare" } },
        {
          rowNum: 3,
          cells: {
            0: "DOM-01",
            1: "Kund och marknad",
            2: "Kunddata och sälj",
            4: "Göra affär",
            5: "Försäljningschef / Alex Exempel"
          }
        },
        {
          rowNum: 4,
          cells: {
            0: "DOM-02",
            1: "IT och teknik",
            2: "Gemensam plattform",
            4: "Möjliggöra",
            5: "IT-chef / ?"
          }
        }
      ]
    },
    {
      name: "Förmågor",
      rows: [
        { rowNum: 1, cells: { 0: "ID", 1: "Förmåga", 2: "Beskrivning", 3: "Lager" } },
        { rowNum: 2, cells: { 0: "CAP-01", 1: "Försäljning", 2: "Affärsmöjligheter", 3: "Göra affär" } },
        { rowNum: 3, cells: { 0: "CAP-02", 1: "Verksamhetsutveckling", 2: "Utveckla verksamhet", 3: "Styra" } },
        { rowNum: 4, cells: { 0: "CAP-03", 1: "IT", 2: "Drift och plattform", 3: "Möjliggöra" } }
      ]
    },
    {
      name: "Förmågor_Domäner",
      rows: [
        { rowNum: 2, cells: { 0: "ID", 1: "Förmåga", 2: "Kund och marknad", 3: "IT och teknik" } },
        { rowNum: 3, cells: { 0: "CAP-01", 1: "Försäljning", 2: "Äger" } },
        { rowNum: 4, cells: { 0: "CAP-03", 1: "IT", 3: "Äger" } }
      ]
    },
    {
      name: "System",
      rows: [
        {
          rowNum: 1,
          cells: { 0: "EXEMPEL", 1: "Mallsystem", 2: "Applikation", 3: "Extern SaaS" }
        },
        {
          rowNum: 3,
          cells: {
            0: "ID",
            1: "Systemnamn",
            2: "Typ",
            3: "Driftmiljö/plattform",
            4: "Syfte",
            5: "Status",
            6: "Produktägare",
            7: "Beslutsnivå",
            8: "Systemförvaltare",
            9: "Leverantör",
            10: "SSO",
            11: "Personuppgifter",
            13: "Kostnad tkr",
            19: "CMDB-ID",
            20: "CMDB-namn"
          }
        },
        {
          rowNum: 4,
          cells: {
            0: "SYS-001",
            1: "Demo CRM",
            2: "Applikation",
            3: "Extern SaaS",
            4: "Kundhantering",
            5: "I drift",
            6: "Alex Exempel",
            7: "Koncernbeslut",
            8: "Kim Exempel, Robin Exempel",
            9: "ExampleVendor AB",
            10: "Ja",
            11: "Ja",
            13: "120",
            19: "ASSET-10",
            20: "Example CRM"
          }
        },
        {
          rowNum: 5,
          cells: {
            0: "SYS-002",
            1: "Example Identity Hub",
            2: "Plattform",
            3: "Microsoft (M365/Azure)",
            4: "Identitet och katalog",
            5: "I drift",
            6: "Kim Exempel",
            7: "IT",
            8: "Kim Exempel",
            9: "CloudCorp",
            10: "Nej",
            11: "Nej"
          }
        },
        {
          rowNum: 6,
          cells: {
            0: "SYS-003",
            1: "Integration Runner",
            2: "Infrastruktur",
            3: "Microsoft (M365/Azure)",
            4: "Kör schemalagda integrationer",
            5: "I drift",
            6: "Kim Exempel",
            7: "IT",
            8: "Kim Exempel",
            9: "Internt"
          }
        },
        {
          rowNum: 7,
          cells: {
            0: "SYS-004",
            1: "Mystery Legacy Tool",
            2: "Vet ej",
            3: "Vet ej",
            4: "Okänt hjälpverktyg",
            5: "Vet ej"
          }
        }
      ]
    },
    {
      name: "System_Bolag",
      rows: [
        { rowNum: 1, cells: { 0: "ID", 1: "Systemnamn", 2: "Bolag Nord", 3: "Koncernstab" } },
        { rowNum: 2, cells: { 0: "SYS-001", 1: "Demo CRM", 2: "Affärskritiskt", 3: "Används" } },
        { rowNum: 3, cells: { 0: "SYS-002", 1: "Example Identity Hub", 2: "Används", 3: "Affärskritiskt" } }
      ]
    },
    {
      name: "System_Förmågor",
      rows: [
        {
          rowNum: 1,
          cells: {
            0: "ID",
            1: "Systemnamn",
            2: "Typ",
            3: "Försäljning",
            4: "Verksamhets-utveckling",
            5: "IT"
          }
        },
        { rowNum: 2, cells: { 0: "SYS-001", 1: "Demo CRM", 2: "Applikation", 3: "Ja", 4: "Ja" } },
        { rowNum: 3, cells: { 0: "SYS-002", 1: "Example Identity Hub", 2: "Plattform", 5: "Ja" } }
      ]
    },
    {
      name: "Integrationer",
      rows: [
        { rowNum: 1, cells: { 0: "EXEMPEL", 1: "A", 2: "B" } },
        {
          rowNum: 3,
          cells: {
            0: "ID",
            1: "Från",
            2: "Till",
            3: "Riktning",
            4: "Metod",
            5: "Frekvens",
            6: "Verktyg",
            7: "Ansvarig",
            8: "Kritikalitet",
            9: "Problem"
          }
        },
        {
          rowNum: 4,
          cells: {
            0: "INT-001",
            1: "Demo CRM",
            2: "Example Identity Hub",
            3: "Envägs (Från → Till)",
            4: "API/realtid",
            5: "Realtid",
            6: "Integration Runner",
            7: "IT",
            8: "Hög",
            9: "Saknar retry"
          }
        }
      ]
    },
    {
      name: "Informationsobjekt",
      rows: [
        {
          rowNum: 3,
          cells: { 0: "ID", 1: "Informationsobjekt", 2: "Definition", 3: "Domän", 5: "Personuppgifter" }
        },
        {
          rowNum: 4,
          cells: { 0: "IO-001", 1: "Kund", 2: "Juridisk kundorganisation", 3: "Kund och marknad", 5: "Nej" }
        },
        {
          rowNum: 5,
          cells: { 0: "IO-002", 1: "Kontaktperson", 2: "Person hos kund", 3: "Kund och marknad", 5: "Ja" }
        }
      ]
    },
    {
      name: "Informationsobjekt_Relationer",
      rows: [
        { rowNum: 3, cells: { 0: "ID", 1: "Informationsobjekt", 2: "Kund", 3: "Kontaktperson" } },
        { rowNum: 4, cells: { 0: "IO-001", 1: "Kund", 3: "Har (1:M)" } }
      ]
    },
    {
      name: "Workshop_Info",
      rows: [
        { rowNum: 4, cells: { 0: "ID", 1: "Informationsobjekt", 2: "Definition", 3: "Domän" } },
        // Deliberate ID collision: IO-001 in workshop has a different name!
        { rowNum: 5, cells: { 0: "IO-001", 1: "Kontaktperson", 2: "Person hos kund", 3: "Kund och marknad" } },
        {
          rowNum: 6,
          cells: {
            0: "Förslag 1",
            1: "Kundsignal",
            2: "Tidig köpindikator",
            3: "Kund och marknad"
          }
        }
      ]
    }
  ]);

  const profile: LandscapeWorkbookProfile = {
    profileName: "synthetic-example-profile",
    defaultOwnerTeamId: "team-it",
    staticTeams: [
      { id: "team-it", name: "IT", department: "Koncernfunktion", teamType: "Platform" },
      { id: "team-unit-nord", name: "Bolag Nord", department: "Dotterbolag", teamType: "Stream-aligned" },
      { id: "team-unit-stab", name: "Koncernstab", department: "Stab", teamType: "Enabling" }
    ],
    domainsSheet: {
      sheet: "Domäner",
      dataStartRow: 3,
      idCol: "A",
      nameCol: "B",
      descriptionCol: "C",
      ownerCol: "F"
    },
    capabilitiesSheet: {
      sheet: "Förmågor",
      dataStartRow: 2,
      idCol: "A",
      nameCol: "B",
      descriptionCol: "C",
      layerCol: "D",
      layerMap: {
        Styra: { capabilityCategory: "Management", domainCategory: "Styra" },
        "Göra affär": { capabilityCategory: "Core", domainCategory: "Göra affär" },
        Möjliggöra: { capabilityCategory: "Supporting", domainCategory: "Möjliggöra" }
      }
    },
    capabilityDomainMatrix: {
      sheet: "Förmågor_Domäner",
      colNameRow: 2,
      dataStartRow: 3,
      rowIdCol: "A",
      startCol: "C",
      endCol: "D",
      ownerCellValues: ["Äger"]
    },
    systemsSheet: {
      sheet: "System",
      dataStartRow: 4,
      idCol: "A",
      nameCol: "B",
      typeCol: "C",
      hostingCol: "D",
      purposeCol: "E",
      statusCol: "F",
      ownerCol: "G",
      decisionLevelCol: "H",
      managerCol: "I",
      vendorCol: "J",
      ssoCol: "K",
      gdprCol: "L",
      annualCostTkrCol: "N",
      externalIdCol: "T",
      externalNameCol: "U",
      internalVendorTokens: ["Internt"],
      defaultTypeBySourceType: {
        Applikation: { targetType: "Applikation", applicationRole: "Business", createCommercialProduct: true },
        Plattform: { targetType: "Service", serviceKind: "SharedPlatformService" },
        Infrastruktur: { targetType: "Komponent", componentType: "Tool" }
      },
      reviewUnknownTypeRows: true
    },
    systemOrgMatrix: {
      sheet: "System_Bolag",
      headerRow: 1,
      dataStartRow: 2,
      rowIdCol: "A",
      unitColumns: [
        { col: "C", teamId: "team-unit-nord", teamName: "Bolag Nord" },
        { col: "D", teamId: "team-unit-stab", teamName: "Koncernstab" }
      ],
      activeValues: ["Används", "Affärskritiskt"],
      criticalValues: ["Affärskritiskt"]
    },
    systemCapabilityMatrix: {
      sheet: "System_Förmågor",
      headerRow: 1,
      dataStartRow: 2,
      rowIdCol: "A",
      startCol: "D",
      endCol: "F",
      truthyValues: ["Ja"]
    },
    integrationsSheet: {
      sheet: "Integrationer",
      dataStartRow: 4,
      idCol: "A",
      fromSystemCol: "B",
      toSystemCol: "C",
      directionCol: "D",
      methodCol: "E",
      frequencyCol: "F",
      toolCol: "G",
      ownerCol: "H",
      criticalityCol: "I",
      knownIssuesCol: "J"
    },
    informationSheet: {
      sheet: "Informationsobjekt",
      dataStartRow: 4,
      idCol: "A",
      nameCol: "B",
      definitionCol: "C",
      domainCol: "D",
      personalDataCol: "F"
    },
    informationRelationsMatrix: {
      sheet: "Informationsobjekt_Relationer",
      headerRow: 3,
      dataStartRow: 4,
      rowIdCol: "A",
      startCol: "C",
      endCol: "D"
    },
    workshopInformationSheet: {
      sheet: "Workshop_Info",
      dataStartRow: 5,
      idCol: "A",
      nameCol: "B",
      definitionCol: "C",
      domainCol: "D"
    },
    curatedSystemInfoProposals: [
      {
        systemSourceId: "SYS-001",
        infoName: "Kund",
        rawEntityLabel: "Company",
        rationale: "Korrigerad koppling efter kolumnförskjutning i källa.",
        reads: true,
        updates: true
      }
    ]
  };

  return { buffer, profile };
}

test("planLandscapeWorkbookIngest classifies trefoil, preserves unknown tokens as undefined, and flags workshop ID collisions (#390)", () => {
  const { buffer, profile } = buildSyntheticSampleWorkbookAndProfile();
  const parsed = parseXlsxWorkbook(buffer);

  assert.equal(parsed.sheetOrder.includes("Domäner"), true);
  assert.equal(parsed.sheets.System?.[4]?.B, "Demo CRM");

  const plan = planLandscapeWorkbookIngest(parsed, profile);

  const crm = plan.nodes.find(n => n.name === "Demo CRM");
  assert.ok(crm && crm.type === "Applikation");
  assert.equal(crm.deliveryModel, "SaaS");
  assert.equal(crm.ssoStatus, "VerifiedEntraSso");
  assert.equal(crm.annualTcoSek, 120000);
  assert.equal(crm.criticality, "Critical");
  assert.equal(crm.externalKey, "cmdb:ASSET-10");
  assert.equal(crm.sourceOfTruth, "CMDB");

  const hub = plan.nodes.find(n => n.name === "Example Identity Hub");
  assert.ok(hub && hub.type === "Service");
  assert.equal(hub.serviceKind, "SharedPlatformService");

  const runner = plan.nodes.find(n => n.name === "Integration Runner");
  assert.ok(runner && runner.type === "Komponent");
  assert.equal(runner.componentType, "Tool");

  // Commercial product & vendor generated for Demo CRM
  const vendor = plan.nodes.find(n => n.type === "Leverantor" && n.name === "ExampleVendor AB");
  assert.ok(vendor);
  const product = plan.nodes.find(n => n.type === "Produkt" && n.vendorId === vendor.id);
  assert.ok(product);

  // "IT-chef / ?" should leave domainOwnerPersonId undefined (honest unknown)
  const techDomain = plan.nodes.find(n => n.type === "Produktomrade" && n.name === "IT och teknik");
  assert.ok(techDomain && techDomain.type === "Produktomrade");
  assert.equal(techDomain.domainOwnerPersonId, undefined);

  // Hyphenated header "Verksamhets-utveckling" still maps to Formaga "Verksamhetsutveckling"
  const capDev = plan.nodes.find(n => n.type === "Formaga" && n.name === "Verksamhetsutveckling");
  assert.ok(capDev);
  assert.equal(
    plan.edges.some(e => e.type === "REALISES" && e.sourceId === crm.id && e.targetId === capDev.id),
    true
  );

  // Unknown system type goes to Review Queue instead of direct graph node
  assert.equal(plan.nodes.some(n => n.name === "Mystery Legacy Tool"), false);
  assert.equal(
    plan.structuralProposalItems.some(
      p => p.proposalKind === "NyttObjekt" && p.nodePayload?.name === "Mystery Legacy Tool"
    ),
    true
  );

  // Workshop proposal & curated info link go to Review Queue; ID collision reported as anomaly
  assert.equal(
    plan.structuralProposalItems.some(
      p => p.proposalKind === "NyttObjekt" && p.nodePayload?.type === "Information" && p.nodePayload.name === "Kundsignal"
    ),
    true
  );
  assert.equal(
    plan.structuralProposalItems.some(
      p => p.proposalKind === "NyRelation" && p.edgePayload?.type === "ACCESSES" && p.edgePayload.sourceId === crm.id
    ),
    true
  );
  assert.equal(
    plan.anomalies.some(a => a.code === "WORKSHOP_ID_COLLISION"),
    true
  );

  // Integration connects source -> integration -> target via runner component
  const intNode = plan.nodes.find(n => n.type === "Integration" && n.name.includes("Demo CRM"));
  assert.ok(intNode && intNode.type === "Integration");
  assert.deepEqual(intNode.viaComponentIds, [runner.id]);
});

test("executeLandscapeWorkbookIngestInDb supports dryRun preview and idempotent PostgreSQL persistence (#390)", async () => {
  const pglite = new PGlite();
  const db = createPgliteDatabase(pglite);
  await runPendingMigrations(db);

  try {
    const { buffer, profile } = buildSyntheticSampleWorkbookAndProfile();
    const parsed = parseXlsxWorkbook(buffer);

    const dryReport = await executeLandscapeWorkbookIngestInDb(db, parsed, profile, {
      dryRun: true
    });
    assert.equal(dryReport.dryRun, true);
    assert.equal(dryReport.applied, undefined);

    const repos = createRepositories(db);
    assert.equal((await repos.graph.listNodes()).length, 0);

    const apply1 = await executeLandscapeWorkbookIngestInDb(db, parsed, profile, {
      dryRun: false,
      batchTitle: "Importtest Omgång 1"
    });
    assert.equal(apply1.dryRun, false);
    assert.ok(apply1.applied);
    assert.equal(apply1.applied.upsertedNodes > 0, true);
    assert.equal(apply1.applied.proposalsCreatedCount, 3);

    const countNodes1 = (await repos.graph.listNodes()).length;
    const countEdges1 = (await repos.graph.listEdges()).length;
    const countProps1 = (await repos.governance.listProposals({ category: "structural" })).length;
    assert.equal(countProps1, 3);

    // Second run with merge must be idempotent (no duplicate nodes, edges, or pending proposals)
    const apply2 = await executeLandscapeWorkbookIngestInDb(db, parsed, profile, {
      dryRun: false,
      batchTitle: "Importtest Omgång 2"
    });
    assert.ok(apply2.applied);
    assert.equal(apply2.applied.proposalsCreatedCount, 0);
    assert.equal((await repos.graph.listNodes()).length, countNodes1);
    assert.equal((await repos.graph.listEdges()).length, countEdges1);
    assert.equal((await repos.governance.listProposals({ category: "structural" })).length, countProps1);
  } finally {
    await db.close();
  }
});
