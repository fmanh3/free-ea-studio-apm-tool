# ADR 0005: Realtidssamarbete med Yjs CRDT, rum per sida

- **Status:** Accepterat
- **Datum:** 2026-12-16
- **Beslutsfattare:** Systemets ägare
- **Berör moduler:** Ritmiljö (EA Studio), Plattform
- **Samverkar med:** [ADR 0003](0003-portabel-lagringsstrategi-och-data-adaptrar.md), [ADR 0004](0004-ingen-tyst-in-memory-fallback.md)

## Sammanhang

EA Studio stöder samtidig ritning av flera användare på samma ritduk. Tidigt uppstod sammanblandning när rum delades över flera flikar, och en missuppfattning om hur Yjs hanterar nätverksbortfall ledde till att man skapade databas-fallback i backend.

## Beslut

1. **Yjs CRDT med strikt flikisolering:** Realtidssynkronisering sker via `y-websocket` där varje rums-ID är isolerat per flik (`${boardId}-${pageId}`).
2. **Sessionsverifiering och sanitering:** WebSocket-uppgradering verifierar giltig användarsession, skrivningar passerar `sanitizeNodeForYjs`/`sanitizeEdgeForYjs`, `.has()` på `Y.Map` undviks och lokala transaktioner filtreras (`if (event.transaction.local) return;`).
3. **Tydlig ansvarsgräns mellan CRDT och databas ([ADR 0004](0004-ingen-tyst-in-memory-fallback.md)):**
   - Yjs hanterar tillfälliga nätverksavbrott i webbläsaren och sessionscache under pågående redigering.
   - Varaktig lagring av mappar, tavlor och versionsögonblicksbilder sker uteslutande via `WorkspaceRepository` (PostgreSQL eller Firestore). Kan en tavla inte sparas ska felet synas tydligt i EA Studio.

## Konsekvenser

**Positiva**
- Konfliktfri kollaborativ editering utan blandning mellan olika flikar på samma tavla.
- Ren separation mellan realtidssynk och varaktig persistens.

**Negativa**
- Cloud Run med flera instanser kräver sessionsaffinitet (eller delad Yjs-pub/sub om horisontell skalning ska bära samma aktiva rums-session mellan instanser).
