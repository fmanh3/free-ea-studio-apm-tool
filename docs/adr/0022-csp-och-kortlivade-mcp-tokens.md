# ADR 0022: Strikt Content-Security-Policy och kortlivade MCP-tokens utan statisk produktionsnyckel

- **Status:** Accepterat
- **Datum:** 2026-12-21
- **Beslutsfattare:** Systemets ägare
- **Berör moduler:** AI- och agentgränssnitt (Modul 6), Plattform & säkerhet (Modul 7)
- **Samverkar med:** [ADR 0009](0009-granskningsko-sessionsattestering-och-agentsparr.md), [ADR 0011](0011-mcp-som-primart-agentgranssnitt.md), [ADR 0012](0012-moln-och-ai-portabilitet.md), [ADR 0019](0019-beteendetester-och-databastester.md), [ADR 0021](0021-sessionshantering-i-postgresql.md)

## Sammanhang

Två säkerhetsiakttagelser identifierades vid granskning av autentisering och HTTP-härdning inför bredare användning:

1. **Sessionstoken i `localStorage` utan `Content-Security-Policy`:** Frontend lagrar användarens sessionstoken (`labb_token`) i `localStorage` för API- och WebSocket-biljettflödet, samtidigt som Express-servern saknade `Content-Security-Policy`. Utan strikt CSP kan injicerad XSS-kod exekvera godtyckligt skript och läsa ut `localStorage`.
2. **`MCP_API_KEY` saknas i `terraform/main.tf`:** Cloud Run-tjänsten är publikt nåbar på internet (`allUsers` över HTTPS) och `/api/mcp` exponerar både granskningsköns förslagsverktyg (`propose_*`) och verktyg som direkt förändrar ritytor (`apply_spec`, `delete_items`, `restore_version`). En odiffierad, långlivad statisk `MCP_API_KEY` i Terraform innebär en onödig sprängradie i ett läge där verktyget drivs utan obevakade nattliga maskinkörningar.

## Beslut

### 1. Strikt `Content-Security-Policy` (Alternativ 1A)
`buildStandardSecurityHeaders({ nodeEnv })` i `backend/src/services/securityEngine.ts` skickar alltid en `Content-Security-Policy`-header på samtliga HTTP-svar:
- `default-src 'self'`
- `script-src 'self' https://accounts.google.com` *(helt utan `'unsafe-inline'` och `'unsafe-eval'`)*
- `style-src 'self' 'unsafe-inline' https://accounts.google.com` *(behövs för React Flow inline-mått och Google-knappen)*
- `img-src 'self' data: blob: https://*.googleusercontent.com`
- `connect-src 'self' wss: https://accounts.google.com` i `production` *(samt `ws:` och `localhost`/`127.0.0.1` utanför produktion)*
- `font-src 'self' data:`, `frame-src https://accounts.google.com`, `frame-ancestors 'self'`, `base-uri 'self'`, `form-action 'self'`, `object-src 'none'`

*(Valet att eventuellt migrera `labb_token` från `localStorage` till `HttpOnly`-cookie + CSRF-skydd hålls öppet som framtida fördjupning om hotmodellen kräver det.)*

### 2. Medvetet ingen statisk `MCP_API_KEY` i publik produktion — kortlivade MCP-tokens i stället (Alternativ B)
- `terraform/main.tf` sätter **medvetet inte** `MCP_API_KEY` i publik produktion.
- I `NODE_ENV=production` ignoreras eventuell statisk `MCP_API_KEY` på `/api/mcp` (`401`), medan `403 Forbidden`-spärren på mänskliga beslutsendpoints enligt [ADR 0009](0009-granskningsko-sessionsattestering-och-agentsparr.md) ligger kvar. Statisk `MCP_API_KEY` kvarstår enbart för lokal utveckling och test.
- En autentiserad människa kan i stället hämta en **kortlivad, återkallningsbar MCP-token** (`5–120` minuter, standard `60` min) via `POST /api/auth/mcp-token` (samt direkt via knappen **`MCP-token (1h)`** i gränssnittet). Tokenen signeras med `scope: "mcp"`, sparas som SHA-256-hash i `user_sessions` ([ADR 0021](0021-sessionshantering-i-postgresql.md)), gäller **enbart** för `/api/mcp` och `POST /api/auth/logout`, nekas med `403 Forbidden` på alla vanliga REST-, beslut-, `ws-ticket`- och `mcp-token`-endpoints, och skyddas mot gissningsangrepp av IP-baserad rate-limiting (`429 Retry-After` efter 15 misslyckade försök/minut).

## Utvärderade alternativ för MCP-autentisering i produktion

För fortsatt styrning och tydlig utvecklingsväg dokumenteras samtliga tre utvärderade alternativ:

| Alternativ | Upplägg | Status | När passar det? |
|---|---|---|---|
| **Alternativ A — Opt-in statisk `MCP_API_KEY` i Terraform** | Lägg till `variable "mcp_api_key"` (`sensitive = true`) i Terraform + krav på `>= 32` teckens entropi i `production` + rate-limiting på `/api/mcp`. | **Avvisat för publik prod** | Enkel att aktivera vid behov i sluten nätverksmiljö, men ger en delad, långlivad och oattribuerad nyckel utan granulerat scope. |
| **Alternativ B — Ingen statisk `MCP_API_KEY` i publik prod; kortlivade `scope: "mcp"`-tokens** | Statisk nyckel spärras på `/api/mcp` i `production`. Inloggad användare utfärdar kortlivad (5–120 min), PostgreSQL-återkallningsbar `scope: "mcp"`-token via `POST /api/auth/mcp-token`. | **Valt beslut nu** | Människa arbetar aktivt tillsammans med AI-agent (Copilot/IDE/CLI) mot publik Cloud Run utan långlivade maskinhemligheter. |
| **Alternativ C — Databaslagrade, namngivna agentnycklar med granularitet** | Egen PostgreSQL-tabell med hashade maskinnycklar kopplade till namngiven agentidentitet, scope (`read` / `propose` / `canvas`), utgångsdatum och individuell återkallelse utan omdeploy, spårbar i `audit_events`. | **Planerad målbild** | När plattformen bevisat sitt värde och flera team eller obevakade bakgrundsjobb (t.ex. schemalagda skannrar) behöver egen agentåtkomst i produktion. |

## Konsekvenser

**Positiva**
- Betydligt höjt XSS-skydd genom strikt `script-src` utan `'unsafe-inline'` eller `'unsafe-eval'`, utan att bryta React Flow eller Google Identity Services.
- Noll långlivade statiska maskinnycklar exponerade i produktionskonfigurationen; varje produktionstoken för `/api/mcp` är personligt attribuerad, tidsbegränsad (`5–120` min) och omedelbart återkallningsbar via `/api/auth/logout`.
- Tydlig uppgraderingsstig mot Alternativ C dokumenterad utan att bygga förtida komplexitet nu.

**Negativa**
- Obevakade schemalagda agentjobb utan interaktiv användarsession kan inte autentisera mot `/api/mcp` i publik produktion förrän **Alternativ C** (databaslagrade namngivna agentnycklar) införs.
- Eventuella framtida externa CDN-resurser eller OIDC-leverantörer kräver explicit uppdatering av direktiven i `buildContentSecurityPolicy`.
