---
name: review-against-issue
version: "1.2.0"
description: Strukturerad kod- och PR-granskning mot issuets acceptanskriterier, riskklassning, DCO, innehållsstyrd test-först-grind och CI-grindar (#222, #248).
---

# Skill: Granska PR mot issue (`review-against-issue`)

Använd denna skill när en Pull Request ska granskas innan merge till `main`.

## 1. Kontrollpunkter
1. **Spårbarhet & `ready`-grind:** Refererar PR:en till ett issue (`Fixes #N`) som har haft etiketten `ready`? Täcks samtliga *"Klart när"*-kriterier av diffen och testerna?
2. **Riskklassning (`#221`, `#244`, `#248`):** Om diffen berör känsliga sökvägar (`shared/`, `backend/src/db/migrations/`, `backend/src/routes/authRoutes.ts`, `backend/src/server.ts`, `backend/src/adapters/`, `.github/`, `terraform/`, `scripts/`, `Dockerfile`, `architecture-boundaries.json`, `any-baseline.json`), ändrar `> 400` rader eller `> 12` filer, **eller** bär undantagsetiketten `skip-test-first`, måste etiketten **`risk:high`** vara satt och mänskligt CODEOWNERS-godkännande krävs på aktuell `head.sha`.
3. **Test först i två commits (`#218`, `#248`):** Så fort PR:en ändrar produktionskod under `backend/src/`, `frontend/src/` eller `shared/src/` (eller bär `enhancement`) måste commit-historiken innehålla minst 2 commits där första committen enbart rör testfiler som är röda mot `main` — såvida inte PR:en uttryckligen har etiketten `skip-test-first` (som automatiskt eskaleras till `risk:high`).
4. **DCO & Licens (`#204`, `#207`):** Giltig `Signed-off-by:` i commit eller PR-beskrivning samt endast godkända licenser enligt `allow-licenses`.
5. **Kodkvalitet & Arkitekturgrindar (`#209`, `#212`, `#213`, `ADR 0004`, `ADR 0019`, `ADR 0020`):**
   - Inga tomma `catch {}`, inga nya in-memory-fallbacks, inga `fs.readFileSync`-texttester.
   - Inga modulgränsbrott (`lint:boundaries`, inkl. domänregler #258), domänindelad `CODEOWNERS` (`lint:codeowners`, `#259`), ingen ökning av `explicit any` (`lint:any`), inga `.ts`- eller `.tsx`-filer över 800 rader (`lint:size`, `#253`), inga organisationsdomäner (`example.org`).

## 2. Utfall
- Rapportera `Godkänd` eller `Begär ändring` (med exakt fil, rad och bruten regel/ADR).
- Vid upptäckt stickprovsavvikelse efter/under granskning: märk PR eller uppföljningsissue med etiketten `audit-finding` (`#223`).
