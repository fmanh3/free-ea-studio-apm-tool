# ADR 0028: Instanslokal behörighetshantering (IAM/RBAC), Root-konton & Miljöåtkomst

**Status:** Accepterat  
**Datum:** 2026-12-31  
**Berörda moduler:** Modul 7 (Plattform, säkerhet & auth), `shared/`, `fleet-control/`  
**Relaterade ADR:er:** [ADR 0003](0003-standardisering-pa-postgresql-och-jsonb.md), [ADR 0009](0009-granskningsko-sessionsattestering-och-agentsparr.md), [ADR 0016](0016-metamodellversionering-och-migreringar.md), [ADR 0017](0017-gemensam-stangd-metamodell.md), [ADR 0021](0021-sessionshantering-i-postgresql.md), [ADR 0022](0022-csp-och-kortlivade-mcp-tokens.md), [ADR 0023](0023-multi-instans-och-separata-miljoer.md), [ADR 0024](0024-fleet-control-plane-ttl-och-sso-broker.md)

---

## 1. Bakgrund och problemställning

Tidigare räckte en matchande e-postdomän i `ALLOWED_DOMAINS` för att ge samtliga användare full läs-, skriv-, gransknings- och administrationsåtkomst i både **APM Lens** och **EA Studio**, och i **Fleet Controller** hade alla adresser i `CONTROL_ADMIN_EMAILS` identiska obegränsade rättigheter. I en multi-instans- och kundmiljö ([ADR 0023](0023-multi-instans-och-separata-miljoer.md), [ADR 0024](0024-fleet-control-plane-ttl-och-sso-broker.md)) krävs tydlig åtskillnad mellan:

1. **Root-konton** (miljöns yttersta förvaltare med ofrånkomligt anti-lockout-skydd),
2. **Behörighetsstyrda användare och roller** i respektive kärninstans (`APM Lens` + `EA Studio`), samt
3. **Brukskonton** i `Fleet Controller` separerade från `CONTROL_ADMIN_EMAILS`.

Samtidigt får **vanliga innehållspromoteringar (`dev → prod`)** via portabel databasbackup ([`portableSnapshot.ts`](../../backend/src/db/portableSnapshot.ts)) aldrig skriva över mottagande miljös användare, roller eller åtkomstläge, medan **kundarkivering (*offboard → re-hydrate*)** måste kunna bevara hela instansens IAM-konfiguration förlustfritt.

---

## 2. Arkitekturbeslut

### 2.1 Stängda behörighetsmängder (`shared/src/iam.ts` & `fleet-control/`)
Alla rättigheter i kodbasen uttrycks som slutna unioner utan öppna strängtyper (`| (string & {})` är förbjudet enligt [ADR 0017](0017-gemensam-stangd-metamodell.md)):

- **7 fasta kärnapp-behörigheter (`APP_PERMISSIONS`):**
  1. `apm.read` — Läsa bestånd, analyser, kvalitet och Zon 4 i APM Lens.
  2. `apm.write` — Skapa/uppdatera objekt, livscykel, förslag, initiativ och upphandlingar.
  3. `apm.govern` — Fatta granskningsbeslut, sigill och P25-prövning (tillsammans med mänsklig sessionsspärr i [ADR 0009](0009-granskningsko-sessionsattestering-och-agentsparr.md)).
  4. `apm.mcp` — Utfärda kortlivade MCP-tokens ([ADR 0022](0022-csp-och-kortlivade-mcp-tokens.md)) och anropa MCP.
  5. `studio.read` — Öppna tavlor, flikar, linser och Yjs läs-anslutning i EA Studio.
  6. `studio.write` — Redigera/spara ritytor, flikar och Yjs-mutationer i EA Studio.
  7. `instance.admin` — Styra åtkomstpolicy, användare/inbjudningar, roller, rollgrupper samt seed/bulk-import.
- **5 fasta Fleet-behörigheter (`FLEET_PERMISSIONS`):**
  - `fleet.read`, `fleet.ephemeral.manage`, `fleet.customer.manage`, `fleet.rollout.execute`, `fleet.iam.admin`.
  - Med hänsyn till `fleet-no-core-src-coupling` ([ADR 0002](0002-monorepo-och-modulara-paketgranser.md), [ADR 0024](0024-fleet-control-plane-ttl-och-sso-broker.md)) speglas `FLEET_PERMISSIONS` utan direkt `shared/`-import i `fleet-control/`.

### 2.2 Balanserad tilldelning (`groupIds[]` + valfria `directRoleIds[]`) & Systemstandard
- En **Roll** binder `1..N` fasta behörigheter inom sitt `appScope` (`apm | studio | shared`).
- En **Rollgrupp** buntar `1..N` roller.
- En **Användare** kopplas primärt till rollgrupper (`groupIds[]`) och kan kompletteras med valfria enskilda direktroller (`directRoleIds[]`). Effektiv behörighetsmängd är alltid unionen av samtliga roller från `groupIds[] ∪ directRoleIds[]` (eller alla 7 behörigheter för `isRoot = true`).
- **Systemstandard (`is_system = true`) vs Space-lokal konfiguration (`is_system = false`):**
  - 6 systemroller (`sys-role-apm-reader`, `sys-role-apm-architect`, `sys-role-apm-governor`, `sys-role-studio-reader`, `sys-role-studio-modeler`, `sys-role-instance-admin`) och 4 systemgrupper (`sys-grp-readers`, `sys-grp-architects`, `sys-grp-lead-architects`, `sys-grp-admins`) synkas idempotent vid uppstart.
  - Systemroller/-grupper är skrivskyddade mot ändring/radering (`403`) men kan dupliceras till egna redigerbara (`is_system = false`). Space-lokala roller/grupper och ändrad `iam_access_policy` skrivs aldrig över vid synk.

### 2.3 Fail-closed hybridåtkomst (`invite_only` som standard vs `domain_open`) & anti-lockout
- Nya instanser startar alltid med `iam_access_policy.access_mode = 'invite_only'` och `default_group_id = 'sys-grp-readers'` (inga oinbjudna användare släpps in, **noll fail-open**).
- En instans-Root kan medvetet växla till `domain_open`, där oinbjudna användare i `ALLOWED_DOMAINS` tilldelas behörigheterna i `defaultGroupId` (`Läsare` som förval) medan individuellt inbjudna användare även utanför domänen får sina tilldelade roller.
- Konton med `status = 'disabled'` nekas alltid (`403`), och det sista aktiva Root-kontot samt miljöns `ROOT_ADMIN_EMAILS`-konton skyddas transaktionellt (`SELECT ... FOR UPDATE` → `409 Conflict`) mot radering, spärrning eller nedgradering.
- Delat utvecklingslösenord (`APP_SHARED_PASSWORD` / `dev_password`) ger i icke-produktion samtliga 7 behörigheter för lokal utveckling, men begränsas i `NODE_ENV === "production"` till läs/skriv/MCP utan `apm.govern` ([ADR 0009](0009-granskningsko-sessionsattestering-och-agentsparr.md)) eller `instance.admin`.

### 2.4 PostgreSQL-schemats avgränsning & Snapshot-isolering
- IAM-tabellerna (`iam_roles`, `iam_role_groups`, `iam_access_policy`, `iam_users`) införs i **Modul 7** via `backend/src/db/migrations/0011_iam_rbac.sql` och `iamRepo.ts`.
- Enligt [ADR 0016](0016-metamodellversionering-och-migreringar.md) avsnitt 2 lämnas `system_metadata.metamodel_version` (`4`) **oförändrad**, eftersom detta är en ren plattforms-/auth-utbyggnad och inte en EA-metamodelländring.
- `SNAPSHOT_EXCLUDED_TABLES` exkluderar som standard alla `iam_*`-tabeller utöver transienta sessionstabeller (`user_sessions`, `ws_tickets`, `broker_ticket_nonces`) så att `dev → prod`-promotering aldrig skriver över `prod`:s IAM-uppsättning. Kundarkivering använder uttrycklig opt-in (`includeIamState: true` / `restoreIamState: true`) medan sessionstabellerna förblir strikt förbjudna.

---

## 3. Konsekvenser

- **Positivt:** Instansisolerad åtkomstkontroll utan extern IdP-gruppsynk, tydlig gräns mellan innehåll (`dev → prod`) och miljöns användare/roller, samt noll utelåsningsrisk tack vare `ROOT_ADMIN_EMAILS`, `seedInitialTargetRootInDb` och `409`-vakt på sista Root.
- **Kräver uppmärksamhet:** Kanoniska `dev`- och `prod`-instanser måste tilldelas `root_admin_emails` / `ROOT_ADMIN_EMAILS` innan inloggning mot uppgraderad instans i `invite_only`-läge.
