# ADR 0005: Realtidssamarbete med Yjs CRDT, rum per sida

- **Status:** Accepterat (Reviderat i Del S1 / #352)
- **Datum:** 2026-12-30
- **Beslutsfattare:** Systemets ägare
- **Berör moduler:** Ritmiljö (EA Studio), Plattform
- **Samverkar med:** [ADR 0003](0003-standardisering-pa-postgresql-och-jsonb.md), [ADR 0004](0004-ingen-tyst-in-memory-fallback.md), [ADR 0027](0027-diskret-relationsmodell-cti-och-metamodell-v4.md)

## Sammanhang

EA Studio stöder samtidig ritning av flera användare på samma ritduk. Tidigt uppstod sammanblandning när rum delades över flera flikar, och en missuppfattning om hur Yjs hanterar nätverksbortfall ledde till att man skapade databas-fallback i backend.

Dessutom hålls aktiva `y-websocket`-rum i en enda Node-process minne. Även om Cloud Run använder `"run.googleapis.com/sessionAffinity" = "true"` (`terraform/main.tf`) binder sessionsaffinitet enbart återanslutningar från *samma webbläsare* till samma instans – två *olika* användare som öppnar samma tavla när `max_instances > 1` kan därför hamna på skilda instanser med isolerade Yjs-rum och missa varandras ändringar.

Vid datamodellsgenomlysningen i [ADR 0027](0027-diskret-relationsmodell-cti-och-metamodell-v4.md) konstaterades dessutom att `boards.pages JSONB` blandade flikarnas revisionslås, att oanvända `boards.yjs_state BYTEA` och `props JSONB` låg kvar samt att `yjs_room_updates` och `page_versions` saknade kaskadkopplad `FOREIGN KEY` till ritytans flikar.

## Beslut

1. **Yjs CRDT med strikt flikisolering:** Realtidssynkronisering sker via `y-websocket` där varje rums-ID är isolerat per flik (`${boardId}-${pageId}`).
2. **Sessionsverifiering med kortlivad engångsbiljett och sanitering:** WebSocket-uppgradering på `/ws/*` verifieras mot PostgreSQL ([ADR 0021](0021-sessionshantering-i-postgresql.md)) via en kortlivad engångsbiljett (60 s TTL, `POST /api/auth/ws-ticket`, lagrad hashad i `ws_tickets` och förbrukad atomärt vid handskakning; rå 24 h-sessionstoken får aldrig skickas i `?token=`-URL:er; CLI/servertester kan fortsatt använda `Authorization: Bearer`). Obehörig eller återkallad anslutning stängs deterministiskt med WebSocket-stängningskod `4401` (`4503` vid databasbortfall) så klienten direkt bryter tysta återanslutningsloopar och exponerar status i EA Studio ([ADR 0004](0004-ingen-tyst-in-memory-fallback.md)). Skrivningar passerar `sanitizeNodeForYjs`/`sanitizeEdgeForYjs`, `.has()` på `Y.Map` undviks och lokala transaktioner filtreras (`if (event.transaction.local) return;`).
3. **Normaliserad Modul 5-persistens i PostgreSQL (`0009_normalized_ea_studio_schema.sql`):**
   - `folders` och `boards` saknar `props JSONB`; `boards` saknar `pages JSONB` och döda `yjs_state BYTEA`. `folders.parent_id` använder `ON DELETE RESTRICT` med cykelskydd.
   - Varje ritflik lagras som en förstaklassrad i **`board_pages`** (med egen `revision`, harmoniserad `architecture_state` i `('AsIs','Transition','Target')` och `review_status` i `('Draft','InReview','Approved')`), och varje ritat element synkas transaktionellt till **`board_page_elements`** med äkta sammansatt `FOREIGN KEY (apm_object_id, apm_object_type) REFERENCES ea_objects(id, object_type) ON DELETE SET NULL`.
   - **`page_versions`** och **`yjs_room_updates`** bär **`(board_id, page_id)`** med **`FOREIGN KEY (board_id, page_id) REFERENCES board_pages(board_id, id) ON DELETE CASCADE`** så versionshistorik och CRDT-uppdateringar städas automatiskt när en flik eller tavla tas bort (`yjsSyncBridge.ts` skriver `(board_id, page_id)` vid lokal uppdatering och kompaktering).
4. **Flerserver-synk via PostgreSQL `LISTEN / NOTIFY` + `yjs_room_updates`:**
   - Yjs hanterar aktivt dokumenttillstånd under redigering; uppdateringar lagras i `yjs_room_updates` och distribueras mellan instanser via PostgreSQL `LISTEN / NOTIFY` (`yjsSyncBridge.ts`).
   - Varaktig lagring av mappar, tavlor, flikar, katalogkopplingar och versionsögonblicksbilder sker uteslutande i PostgreSQL via `workspaceRepo`. Kan en tavla eller flik inte sparas ska felet synas tydligt i EA Studio ([ADR 0004](0004-ingen-tyst-in-memory-fallback.md)).

## Genomförande

1. Håll `folders`, `boards`, `board_pages`, `board_page_elements`, `page_versions` och `yjs_room_updates` i PostgreSQL via `0009_normalized_ea_studio_schema.sql` och `workspaceRepo`.
2. Dela kanoniska EA Studio-kontrakt i `shared/src/studioTypes.ts` (`StudioArchitectureState`, `PageReviewStatus`, `StudioCanvasNode` med `apmObjectId`, `BoardPageRecord`, `DiagramOccurrenceDto`).
3. Brygga rumssynkronisering mellan instanser ovanpå PostgreSQL `LISTEN / NOTIFY` (`yjsSyncBridge.ts`) med kaskadkoppling mot `board_pages` och multi-instans-integrationstest mot två backend-processer.

## Konsekvenser

**Positiva**
- Konfliktfri kollaborativ editering med flikgranulär `revision`, noll föräldralösa Yjs-rader vid borttagna flikar/tavlor och äkta SQL `FOREIGN KEY`-integritet mellan EA Studio och APM Lens (`ea_objects`).
- Ren separation mellan realtidssynk och varaktig persistens utan behov av separat Redis-infrastruktur.

**Negativa**
- Kräver transaktionell synk av `board_page_elements` och `(board_id, page_id)`-uppslag i `yjsSyncBridge.ts`.
