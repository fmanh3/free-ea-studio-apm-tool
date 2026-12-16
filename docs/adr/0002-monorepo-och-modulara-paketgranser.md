# ADR 0002: Monorepo med `shared/`, `backend/` och `frontend/` samt modulära gränser

- **Status:** Accepterat
- **Datum:** 2026-12-16
- **Beslutsfattare:** Systemets ägare
- **Berör moduler:** Alla moduler
- **Samverkar med:** [ADR 0003](0003-portabel-lagringsstrategi-och-data-adaptrar.md), [ADR 0017](0017-gemensam-stangd-metamodell.md)

## Sammanhang

Kodbasen innehåller både backend (`backend/`), React-frontend (`frontend/`) och Terraform-infrastruktur (`terraform/`). Samtidigt har stora monoliter uppstått (`backend/src/index.ts` med 47 kvarvarande routes, `EaStudioApp.tsx` och `ApmLensApp.tsx` med tiotals lokala tillstånd), och domänroutrar blandar olika affärsområden (t.ex. Zon 4 upphandling tillsammans med granskningskön).

## Beslut

1. **Monorepo nu:** Projektet fortsätter i ett gemensamt monorepo med tre tydliga kodpaket:
   - `shared/`: Gemensam stängd metamodell, schemavalidering och DTO-kontrakt ([ADR 0017](0017-gemensam-stangd-metamodell.md)).
   - `backend/`: Express-transportlager, domänroutrar per modul, tillståndslösa domänmotorer, fyra repository-portar och MCP-server.
   - `frontend/`: React 19 + Vite 8-klient uppdelad per modul med centraliserad `apiClient.ts`.
2. **Sju kanoniska domänmoduler:** Koden och routrarna ska successivt organiseras längs de sju domänmodulerna (*Metamodell & graf*, *Portfölj & livscykel*, *Förvaltning & kvalitet*, *Initiativ, krav & upphandling*, *Ritmiljö (EA Studio)*, *AI- och agentgränssnitt*, *Plattform*).
3. **Stegvis nedmontering av monoliter:** Nya endpoints läggs aldrig direkt i `index.ts`; befintliga blandade routrar och stora UI-komponenter bryts ut modulvis så att parallellt arbete och framtida paket-/tjänsteuppdelning blir enkel.

## Konsekvenser

**Positiva**
- Atomära ändringar över backend, frontend och delad datamodell i en och samma PR.
- Klara modulgränser underlättar både testning och förvaltning.

**Negativa**
- Kräver konsekvent städning av äldre monolitfiler (`index.ts`, `EaStudioApp.tsx`, `ApmLensApp.tsx`, `zon4AndProposalsRoutes.ts`) i planerade delsteg.
