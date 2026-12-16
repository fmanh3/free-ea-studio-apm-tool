# ADR 0021: Sessionshantering i PostgreSQL i stället för RAM (`user_sessions`)

- **Status:** Accepterat
- **Datum:** 2026-12-16
- **Beslutsfattare:** Systemets ägare
- **Berör moduler:** Plattform, Förvaltning & kvalitet
- **Samverkar med:** [ADR 0003](0003-standardisering-pa-postgresql-och-jsonb.md), [ADR 0004](0004-ingen-tyst-in-memory-fallback.md), [ADR 0009](0009-granskningsko-sessionsattestering-och-agentsparr.md)

## Sammanhang

Trots att sessionstokens signeras med HMAC-SHA256 i `securityEngine.ts` håller `backend/src/index.ts` fortfarande en lokal cache i processminnet (`ACTIVE_SESSIONS = new Map()`). Det skapar två problem i produktion:

1. Om servern faller tillbaka på en minnes-`Map` växer minnet okontrollerat utan rensning vid omstart eller flera instanser, vilket strider mot principen i [ADR 0004](0004-ingen-tyst-in-memory-fallback.md) (inget varaktigt eller säkerhetskritiskt tillstånd i enskild Node-process).
2. Med enbart statslösa HMAC-tokens (eller lokal `Map` per instans) går det **inte** att återkalla en aktiv session på serversidan tvärs över alla instanser vid utloggning eller vid en misstänkt läckt token.

## Beslut

1. **Avveckla `ACTIVE_SESSIONS = new Map()` helt:**
   Ingen sessionskarta eller lokal in-memory-cache för sessioner får finnas i backend-processen.
2. **Lagra sessioner i PostgreSQL (`user_sessions`) via `sessionRepo`:**
   Sessioner hanteras i tabellen `user_sessions (id, token_hash, user_email, user_name, auth_method, created_at, expires_at, revoked_at)` i PostgreSQL med index på `token_hash` och `expires_at`:
   - Klienten får en kryptografiskt slumpad eller signerad sessionstoken, och endast dess **SHA-256-hash (`token_hash`)** lagras i databasen.
   - Vid varje autentiserat API- eller WebSocket-anrop verifieras att sessionen finns i `user_sessions`, att `revoked_at IS NULL` och att `expires_at > now()`.
   - Utloggning (`POST /api/auth/logout`) sätter `revoked_at = now()`, vilket omedelbart ogiltigförklarar sessionen i alla instanser.
   - Kolumnen `auth_method` (`oidc` | `dev_password`) används direkt av granskningskön för att spärra opersonliga demokonton i produktion ([ADR 0009](0009-granskningsko-sessionsattestering-och-agentsparr.md)).

## Konsekvenser

**Positiva**
- Full server-side utloggning, återkallelse och spårbarhet över omstarter, scale-to-zero och flera instanser.
- Inget säkerhetstillstånd i applikationsminnet.

**Negativa**
- Varje autentiserat anrop gör en snabb indexerad primär-/uniknyckelslagning i `user_sessions` (enkel att hålla under 1 ms i PostgreSQL).
