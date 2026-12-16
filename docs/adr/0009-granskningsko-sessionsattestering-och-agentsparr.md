# ADR 0009: Granskningskö – sessionsattestering och teknisk agentspärr

- **Status:** Accepterat (skärpt 2026-12-16)
- **Datum:** 2026-12-16
- **Beslutsfattare:** Systemets ägare
- **Berör moduler:** Förvaltning & kvalitet, AI- och agentgränssnitt, Plattform
- **Samverkar med:** [ADR 0003](0003-standardisering-pa-postgresql-och-jsonb.md), [ADR 0011](0011-mcp-som-primart-agentgranssnitt.md), [ADR 0020](0020-leverantorsneutral-kodbas-och-exempeldata.md), [ADR 0021](0021-sessionshantering-i-postgresql.md)

## Sammanhang

Plattformens viktigaste styrningsmekanism är tvåstegsgranskning (*Human-in-the-Loop*): AI-agenter och maskinella skannrar föreslår ändringar, medan en ansvarig människa granskar och godkänner eller avslår dem.

Granskning av `backend/src/index.ts` och `backend/src/routes/zon4AndProposalsRoutes.ts` visar dock allvarliga brister i spårbarhet och ansvarsutkrävande:

1. Godkännande-endpoints tar granskarens namn från anropskroppen före sessionen (`reviewerName || req.user?.name || "Arkitekt"`). En klient kan därmed stämpla beslut i godtyckligt namn.
2. Inloggning med delat lösenord ger alla användare samma generiska identitet, vilket omöjliggör personlig attestering.
3. Teknisk spärr saknas i beslutsrutterna mot att anrop autentiserade med maskinnyckel (`MCP_API_KEY`) eller anonyma/delade konton anropar `/decide`.

## Beslut

1. **Agenter föreslår, människor beslutar:**
   AI-agenter via MCP eller automatiska ingest-jobb får endast skapa eller simulera förslag (`dryRun: true` som standard) och aldrig fatta beslut i granskningskön.

2. **Identiteten tas uteslutande från den verifierade PostgreSQL-sessionen:**
   Vid varje anrop till `POST /api/proposals/:id/decide`, `POST /api/structural-proposals/:id/decide` och batchbeslut tas beslutsfattarens identitet (`email`, `name` och `authMethod`) enbart från den verifierade sessionen i `user_sessions` (`req.user`, [ADR 0021](0021-sessionshantering-i-postgresql.md)). Fältet `reviewerName` i `req.body` ignoreras helt (eller ger `400 Bad Request` vid försök att ange annan person).

3. **Hård teknisk spärr (`403 Forbidden`) mot maskiner och delade konton:**
   - Anrop autentiserade med `MCP_API_KEY` eller annan maskinidentitet nekas alltid med `403 Forbidden` på beslutsendpoints.
   - Sessioner från det opersonliga delade lösenordskontot tillåts inte fatta styrningsbeslut i produktion (`NODE_ENV=production`); personlig OIDC-/SSO-inloggning krävs.

4. **Atomär statuskontroll, avslagsminne och oföränderlig revisionslogg:**
   - Ett förslag kan bara beslutas när `status === "pending"` (optimistisk låsning ger `409 Conflict` vid dubbelbeslut).
   - Avslag lagrar `dedupKey` i `governanceRepo` (PostgreSQL) så att samma agentförslag inte återuppstår automatiskt.
   - Varje beslut loggas i samma ACID-transaktion i en tilläggsbaserad (*append-only*) `audit_events`-tabell med `proposalId`, `decision`, `actorEmail`, `actorName`, `timestamp` och `comment`.

5. **Neutral exempeldata:**
   Hårdkodade beslutsfattare i seed- och exempeldata rensas från organisationsspecifika namn/domäner enligt [ADR 0020](0020-leverantorsneutral-kodbas-och-exempeldata.md).

## Konsekvenser

**Positiva**
- Varje ändring i produktionsgrafen kan spåras till en verifierad fysisk person och tidpunkt.
- Äkta teknisk ansvarsgräns mellan AI-stöd och mänsklig beslutsfattare, även om en MCP-klient eller anropare försöker manipulera anropsdata.

**Negativa**
- Användare som enbart loggar in med delat labblösenord kan inte godkänna förslag i produktion utan personlig OIDC-/SSO-inloggning (kan kringgås enbart med uttrycklig testprofil lokalt).
