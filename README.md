# free-apm-tool (v0.1-Prod)

> **Free Enterprise Architecture (EA) & Application Portfolio Management (APM) Tool**
> An advanced, modern, high-fidelity collaborative whiteboard (EA Studio) and dynamic portfolio lifecycle planner (APM Lens). Powered by a unified Node.js/Express backend, GCP Cloud Run, Firestore, Neo4j, and Yjs WebSockets.

🌐 **Live Production Deployment:** [https://free-apm-app-w7fsmra4yq-ew.a.run.app](https://free-apm-app-w7fsmra4yq-ew.a.run.app)

---

## 🏛️ Systemets Huvudmoduler

### 1. EA Studio (Kollaborativ Whiteboard & ArchiMate-modellering)
* **Realtidssamarbete:** Byggt på Yjs WebSockets med rumsisolering (`${boardId}-${pageId}`) och multi-cursor-stöd.
* **ArchiMate 3.2 & TOGAF Metamodell:** Full uppsättning lager och element:
  * *Business Layer:* Process, Actor, Role, Business Service, Business Object
  * *Application Layer:* Application Component, Application Interface, Application Service, Data Object
  * *Technology Layer:* Node, System Software, Technology Interface, Device, Artifact
  * *Strategy & Motivation:* Goal, Capability, Course of Action, Driver, Requirement
* **Formella Relationstyper:** `composition`, `aggregation`, `assignment`, `realization`, `serves`, `access`, `influence`, `triggers`, `flows_to` och `association`.
* **Simbanor (Swimlanes):** Strukturerade horisontella och vertikala simbanor för ansvars- och domängruppering.
* **SVG Exportmotor:** Exporterar diagram med professionell ortogonal routing och waypoints för direkt presentation och rapportering.

### 2. APM Lens (Livscykelhantering & Portföljstyrning)
* **TIME-matris & Scenarion:** Tolerate, Innovate, Migrate, Eliminate med stöd för att skapa och utvärdera alternativa framtida målbilder och ADR-beslut.
* **Interaktiv Tidslinje-Roadmap-Spelare:** Animerad tidsaxel (2026–2029) med Play/Pause och tidsreglage som visualiserar systemens avvecklingar, övergångar och målbilder över tid.
* **Ersättningsanalys & Impact Graph:** Identifierar ersättande system och beräknar beroendekedjor för att undvika överlappningar och "orphaned dependencies".
* **Dataklassning & GDPR Art. 9:** Märkning och filtrering för känsliga personuppgifter (hälsa, biometri, fackförening, politisk åskådning m.m.) och regelkrav.
* **Föråldringsrisk (End-Of-Life / EOL):** Riskanalys för underliggande teknologier (databaser, ramverk, servrar) för att proaktivt motverka teknisk skuld.
* **AURA AI & Executive Summary:** Intelligent sammanfattning av portföljstatus och arkitekturella flaskhalsar drivet av Google Vertex AI.

### 3. AI Governance & MCP Server (Model Context Protocol)
* **Inbyggd MCP-Server:** Exponerad på `/api/mcp` för anslutning från externa AI-assistenter och agenter (t.ex. Claude Desktop, Cursor, Gemini CLI).
* **MCP Verktyg:**
  * `apply_spec`: Föreslår och köar arkitekturförändringar via formell specifikation.
  * `find_apm`: Söker bland applikationer, förmågor, livscykelstatus och teknologier.
  * `compare_apm`: Jämför nuvarande läge (As-Is) mot föreslaget målläge (To-Be).
* **Agent Review Queue (`/api/proposals`):** Säker tvåstegsgodkännande (Human-in-the-Loop) där ändringsförslag från AI-agenter granskas, godkänns eller avslås av chefsarkitekter innan de slås samman med den centrala grafen.

---

## 🚀 System Roadmap (Vår TODO-lista)

- [x] 🤖 **Fas 5: Gemini LLM RAG-Säkring i Produktion (Säkrad med Vertex AI och ADC)**
  * *Mål:* Ansluta till Google Vertex AI via ett säkert dedikerat Service Account och Application Default Credentials (ADC). Detta låter chefsarkitekter ställa komplexa, djupt förankrade arkitekturfrågor direkt mot den faktiska Neo4j-grafen eller den in-memory fallback-grafen på ett enterprise-säkert sätt.
- [x] 📈 **Fas 6: Interaktiv Tidslinje-Roadmap-Spelare**
  * *Mål:* Skapa en interaktiv "Play"-knapp på TIME-tidslinjen i APM Lens. Denna animerar hur system avvecklas, ersätts och flyttas asynkront under åren 2026–2029 baserat på de beslut och ADR:er som fattats i Scenariomatrisen.
- [ ] 📦 **Fas 7: Storskalig Data-Import & Excel Ingestion**
  * *Status:* Backend har fullt stöd via `POST /api/graph/bulk-import` (både Neo4j och in-memory fallback), och frontend har en ODS/Excel-parser för 10 TOGAF-entitetstyper.
  * *Kvarstår:* Koppla ihop gränssnittets importdialog direkt till backendens bulk-import samt automatisera tempo- och kritikalitetsklassning under ingestion.

---

## 🤖 Meddelande till framtida AI-agenter (Developer & Agent Guardrails)

Om du är en AI-agent (t.ex. Gemini CLI, Claude Engineer, GitHub Copilot) som har fått i uppdrag att vidareutveckla eller refaktorera denna kodbas, **måste** du strikt hålla dig till följande källkodsregler och tekniska mönster:

1. **Bimodal / Hybrid Safety:**
   * Alla API-endpoints för grafer (noder/edges), whiteboards (tavlor) och mappar (folders) **måste** ha en robust in-memory-fallback integrerad direkt i källkoden. Om GCP Firestore eller Neo4j AuraDB kastar permission- eller anslutningsfel, ska appen logga en varning och **automatiskt failover-växla till in-memory-mocken** istället för att krascha eller returnera HTTP 500.
2. **Yjs State Synchronization & Circular References:**
   * React Flow-noder innehåller dolda, cirkulära DOM-referenser när de renderas eller markeras. Att serialisera dem direkt till Yjs kastar kraschande TypeErrors. Du **måste** alltid använda `sanitizeNodeForYjs` och `sanitizeEdgeForYjs` innan du skriver något till Y.Map (`ynodes`/`yedges`).
3. **Yjs API limiteringar:**
   * Yjs `Y.Map`-objekt har inget stöd för ES6-metoden `.has()`. Medlemskontroller **måste** ske via `.get(key) === undefined` eller genom att läsa av nyckel-arrayer.
4. **Isolering per sida/flik:**
   * Whiteboardens flikar på rittavlan synkas i **sid-isolerade realtidsrum** i WebSocket-skiktet. Rumsnamnet bildas genom `${activeBoardId}-${activePageId}`. Förändringar i flikar får aldrig blöda över till andra flikar.
5. **Filtrering av lokala transaktioner (Preventing Loops):**
   * Yjs-lyssnare i React (`ynodes.observe`) **måste** alltid ignorera lokala transaktioner: `if (event.transaction.local) return;`. Detta förhindrar oändliga beräknings- och ommätningsloopar mellan React Flows inbyggda måttberäknare och Yjs-servern.

---

## 🛠️ Lokal utvecklingsmiljö (Local Development Setup)

### 📦 Förutsättningar
* **Node.js** (v20+ rekommenderas)
* **Docker Desktop** (för container-paketering)
* **Google Chrome** (för headless Puppeteer-tester)

### ⚙️ Steg-för-steg-installation

1. **Klona och ställ dig i katalogen:**
   ```bash
   cd free-apm-tool
   ```

2. **Installera beroenden i backend & frontend:**
   ```bash
   # Backend
   cd backend && npm install
   
   # Frontend
   cd ../frontend && npm install
   ```

3. **Konfigurera miljövariabler:**
   Skapa en `.env`-fil i `backend/` och lägg in dina anslutningssträngar. Om du vill köra helt offline, lämnar du bara filen tom eller utelämnar den; backenden kommer då automatiskt att växla över till de in-memory-baserade fallback-databaserna!
   ```env
   PORT=8080
   # Valfritt: GCP-anslutning
   GOOGLE_APPLICATION_CREDENTIALS="path/to/gcp-sa-key.json"
   # Valfritt: Neo4j-anslutning
   NEO4J_URI="neo4j+s://<your-auradb-id>.databases.neo4j.io"
   NEO4J_USER="neo4j"
   NEO4J_PASSWORD="<your-password>"
   # Valfritt: Gemini-anslutning via Vertex AI (ADC)
   # Kör 'gcloud auth application-default login' lokalt på din maskin för att konfigurera ADC och ansluta till Vertex AI utan API-nyckel!
   ```

4. **Kompilera frontend:**
   För att Express-servern ska kunna tjäna ut gränssnittet i produktionsläge, måste du bygga frontenden:
   ```bash
   cd frontend
   npm run build
   ```

5. **Starta applikationen lokalt:**
   För att tvinga Express att tjäna ut de färskbyggda frontend-filerna på `http://localhost:8080`, startar du backenden med `NODE_ENV=production`:
   ```bash
   cd ../backend
   NODE_ENV=production npm run start
   ```

---

## 🧪 Automatiserad verifiering (E2E Testing)

Projektet innehåller en fullskalig, automatiserad verifieringssekvens skriven i Puppeteer som loggar in, testar Asset-katalogen, kör en live Blast Radius-traversering, utvärderar scenarios i matrisen och ritar Whiteboard-noder i EA Studio.

För att köra denna automatiska testsekvens:
1. Säkerställ att den lokala Express-servern körs (`http://localhost:8080`).
2. Kör följande kommando i projektets rotkatalog:
   ```bash
   node test_reproduce.js
   ```
3. Testet kommer att spara tre skärmdumpar i din rotkatalog för visuell bekräftelse:
   * `screenshot_blast_radius.png`
   * `screenshot_scenarios_dropdown.png`
   * `screenshot_ea_studio_no_wipe.png`

---

## 🤝 Bidra till projektet (Contribution Guidelines)

1. **Branching:** Skapa alltid en ny branch från `main` för alla nya funktioner eller buggfixar: `git checkout -b feature/ny-funktion`.
2. **Källkodsstandard:** Följ befintliga mönster gällande typ-säkerhet och inline SVG-ikoner för att bypassa OneDrive-synk-problem.
3. **Licensiering:** All källkod bidragits under villkoren för GNU General Public License v3.0 (GPL-3.0).

---

## ⚖️ Licens (License)

Detta projekt är licensierat under **GNU General Public License v3.0** (GPL-3.0). Se bifogad `LICENSE`-fil för fullständiga villkor.
