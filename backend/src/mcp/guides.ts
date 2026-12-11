export const AGENT_GUIDE = `# EA-Studio för autonoma arkitekturagenter

EA-Studio är den gemensamma rit- och modelleringsmiljön för enterprise-arkitektur. Människor modellerar i webbläsaren och agenter via dessa MCP-verktyg, på samma tavlor och i realtid.

## Grundläggande principer
- **Tavlor (Boards) & Flikar (Pages):** En board har en eller flera flikar. En flik representerar en ritduk/canvas.
- **Arkitekturobjekt:** Har en typ (kind), t.ex. \`process\`, \`application\`, \`component\`, \`capability\`.
- **Kanoniska APM-objekt:** Objekt knutna till APM-registret bär \`[APM]\`-märket och deras namn/attribut ägs av registret.
- **Relationer:** Har en typ (kind), t.ex. \`precedes\`, \`serves\`, \`realizes\`, \`dependsOn\`, \`composition\`.
- **Simbanor & Grupper:** Simbanor knyts till en roll eller aktör; grupper ger visuella inramningar; lappar är fria text-anteckningar.
- **Arkitekturstatus:** Flikar har \`architectureState\` (\`current\`, \`transition\`, \`target\`) och \`reviewStatus\` (\`draft\`, \`review\`, \`reviewed\`).

## Arbetsslinga för agenter
1. \`list_boards\` – Hitta rätt tavla och flik.
2. \`describe_page\` – Få en läsbar sammanfattning av element och kopplingar på fliken.
3. \`apply_spec\` – Bygg eller uppdatera en hel flik deklarativt från en JSON-spec.
4. \`find_apm\` – Sök bland officiella system och förmågor i APM-registret.
5. \`compare_apm\` – Jämför flikens ritade relationer med registrets sanning för att hitta dolda beroenden.
6. \`undo\` – Ångra en tidigare ändring med hjälp av \`changeId\`.

## Exempel på CanvasSpec för apply_spec:
\`\`\`json
{
  "board": "Digital Kundresa",
  "page": { "name": "1. Målbild Onboarding", "architectureState": "target", "reviewStatus": "draft" },
  "lanes": [ { "name": "Kundcenter", "roleKind": "role", "x": 40, "y": 40, "width": 1000, "height": 200 } ],
  "groups": [ { "name": "Kärnsystem", "x": 40, "y": 280, "width": 600, "height": 220 } ],
  "nodes": [
    { "key": "reg", "kind": "process", "name": "Registrera kund", "x": 80, "y": 90 },
    { "key": "crm", "kind": "application", "name": "CRM Core", "x": 80, "y": 330, "apm": "sys-4" }
  ],
  "edges": [
    { "from": "reg", "to": "crm", "kind": "serves", "routing": "orthogonal" }
  ],
  "notes": [
    { "text": "Antagande:\\n- CRM Core hanterar alla kundprofiler.", "x": 700, "y": 280, "width": 260, "height": 140 }
  ]
}
\`\`\`
`;

export const MODEL_GUIDE = `# Arkitekturmetamodell för agenter

## Klassning: Applikation, Service eller Komponent
Allt digitalt stöd ska klassas enligt följande principer:

1. **Applikation (application / appNode):**
   - En logisk, avgränsad programvarulösning med egen livscykel, ansvarig och konsumentgrupp.
   - Kan vara frontend, backend-monolit, eller mikrotjänstapplikation.

2. **Service (applicationService / appServiceNode):**
   - En exponerad tjänst eller anropbart kontrakt (REST, gRPC, event-kontrakt) som konsumeras av andra.
   - Bär SLO-klass och dataklassning.

3. **Komponent (component / componentNode):**
   - Återanvändbar logisk byggsten (ramverk, integrationsadapter, intern modul, databas).

4. **Förmåga (capability / capabilityNode):**
   - Vad verksamheten behöver kunna, oberoende av organisation eller teknik.

5. **Process (process / processNode):**
   - Verksamhetens arbetsflöde och processordning (kopplas ofta med \`precedes\`).

## Tillåtna Relationstyper
- \`precedes\`: Processordning (före -> efter)
- \`serves\`: En tjänst/applikation betjänar en process eller roll, eller Team förvaltar portföljobjekt
- \`ownedBy\` / \`OWNED_BY\`: Direkt förvaltnings- och ägaransvar från Team till godtyckligt portföljobjekt (System, Applikation, Integration, Komponent, Produkt)
- \`realizes\`: En komponent/applikation realiserar en tjänst eller förmåga
- \`supports\`: Stödjande relation
- \`dependsOn\`: Kritiskt arkitekturberoende (används för Blast Radius-analys)
- \`dataFlow\`: Informationsutbyte / integration
- \`composition\`: Består av (delkomponenter, förmågeträd)
- \`association\`: Fri koppling
`;
