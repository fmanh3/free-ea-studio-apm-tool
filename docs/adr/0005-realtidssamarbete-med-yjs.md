# ADR 0005: Realtidssamarbete med Yjs CRDT, rum per sida

- **Status:** Accepterat
- **Datum:** 2026-12-16
- **Beslutsfattare:** Systemets ägare
- **Berör moduler:** Ritmiljö (EA Studio), Plattform
- **Samverkar med:** [ADR 0003](0003-standardisering-pa-postgresql-och-jsonb.md), [ADR 0004](0004-ingen-tyst-in-memory-fallback.md)

## Sammanhang

EA Studio stöder samtidig ritning av flera användare på samma ritduk. Tidigt uppstod sammanblandning när rum delades över flera flikar, och en missuppfattning om hur Yjs hanterar nätverksbortfall ledde till att man skapade databas-fallback i backend.

Dessutom hålls aktiva `y-websocket`-rum i en enda Node-process minne. Även om Cloud Run använder `"run.googleapis.com/sessionAffinity" = "true"` (`terraform/main.tf`) binder sessionsaffinitet enbart återanslutningar från *samma webbläsare* till samma instans – två *olika* användare som öppnar samma tavla när `max_instances > 1` kan därför hamna på skilda instanser med isolerade Yjs-rum och missa varandras ändringar.

## Beslut

1. **Yjs CRDT med strikt flikisolering:** Realtidssynkronisering sker via `y-websocket` där varje rums-ID är isolerat per flik (`${boardId}-${pageId}`).
2. **Sessionsverifiering med kortlivad engångsbiljett och sanitering:** WebSocket-uppgradering på `/ws/*` verifieras mot PostgreSQL ([ADR 0021](0021-sessionshantering-i-postgresql.md)) via en kortlivad engångsbiljett (60 s TTL, `POST /api/auth/ws-ticket`, lagrad hashad i `ws_tickets` och förbrukad atomärt vid handskakning; rå 24 h-sessionstoken får aldrig skickas i `?token=`-URL:er; CLI/servertester kan fortsatt använda `Authorization: Bearer`). Obehörig eller återkallad anslutning stängs deterministiskt med WebSocket-stängningskod `4401` (`4503` vid databasbortfall) så klienten direkt bryter tysta återanslutningsloopar och exponerar status i EA Studio ([ADR 0004](0004-ingen-tyst-in-memory-fallback.md)). Skrivningar passerar `sanitizeNodeForYjs`/`sanitizeEdgeForYjs`, `.has()` på `Y.Map` undviks och lokala transaktioner filtreras (`if (event.transaction.local) return;`).
3. **Tydlig ansvarsgräns mellan CRDT och databas ([ADR 0004](0004-ingen-tyst-in-memory-fallback.md)):**
   - Yjs hanterar tillfälliga nätverksavbrott i webbläsaren och aktivt dokumenttillstånd under redigering.
   - Varaktig lagring av mappar, tavlor och versionsögonblicksbilder sker uteslutande i PostgreSQL via `workspaceRepo`. Kan en tavla inte sparas ska felet synas tydligt i EA Studio.
4. **En instans tills flerserver-synk via PostgreSQL `LISTEN / NOTIFY` finns på plats:**
   - `terraform/main.tf` håller `max_instances = "1"` så länge Yjs-rummen enbart bor i en process minne.
   - Innan horisontell skalning (`max_instances > 1`) tillåts igen ska aktiva Yjs-uppdateringar bryggas mellan instanser med **PostgreSQL `LISTEN / NOTIFY`** (utan att införa Redis) kombinerat med inkrementell sparning i `workspaceRepo`.

## Genomförande

1. Lås `max_instances = "1"` i `terraform/main.tf` (akut skydd så alla samtidiga ritare träffar samma instans).
2. Flytta varaktig lagring av `folders`, `boards` och `page_versions` till PostgreSQL via `workspaceRepo`.
3. Före eventuell uppskalning (`max_instances > 1`): implementera rumssynkronisering mellan instanser ovanpå PostgreSQL `LISTEN / NOTIFY` + integrationstest med två backend-processer mot samma tavla.

## Konsekvenser

**Positiva**
- Konfliktfri kollaborativ editering utan blandning mellan olika flikar på samma tavla eller skilda instanser.
- Ren separation mellan realtidssynk och varaktig persistens utan behov av separat Redis-infrastruktur.

**Negativa**
- Maximal instanskapacitet är begränsad till 1 instans tills `LISTEN / NOTIFY`-bryggan för Yjs är implementerad och testad.
