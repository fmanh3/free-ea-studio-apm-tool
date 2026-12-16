# ADR 0012: Moln- och AI-portabilitet (identitet och LLM bortom GCP)

- **Status:** Accepterat (delbeslut för datalagring via ADR 0003; pågående för identitet och AI)
- **Datum:** 2026-12-16
- **Beslutsfattare:** Systemets ägare
- **Berör moduler:** AI- och agentgränssnitt, Plattform
- **Samverkar med:** [ADR 0003](0003-portabel-lagringsstrategi-och-data-adaptrar.md), [ADR 0020](0020-leverantorsneutral-kodbas-och-exempeldata.md)

## Sammanhang

Prototypen har byggts tätt mot Google Cloud Platform: Firestore för dokument, Google `tokeninfo` för SSO och `@google-cloud/vertexai` (Gemini) för inbyggd copilot och AI-omvärldsradar. För organisationer inom offentlig sektor, reglerade branscher eller miljöer med egna moln/on-premise-krav är sådan leverantörsinlåsning ett hinder för användning av ett open source-verktyg.

Genom [ADR 0003](0003-portabel-lagringsstrategi-och-data-adaptrar.md) är datalagringen redan frikopplad från GCP via PostgreSQL (`GRAPH_STORE=postgres`, `STATE_STORE=postgres`). Kvar att frikoppla är autentisering och AI-modellstöd.

## Beslut

1. **Datalagring portabel genom PostgreSQL:**
   PostgreSQL är standard för produktion utanför GCP-sandlådan ([ADR 0003](0003-portabel-lagringsstrategi-och-data-adaptrar.md)), så att hela systemet kan köras med en vanlig container och PostgreSQL i Docker Compose, Kubernetes, AWS, Azure eller on-premise.

2. **Standardiserad OIDC-autentisering i plattformslagret:**
   Inloggning abstraheras från Google-specifik `tokeninfo`-validering till standardbaserad OpenID Connect (OIDC med konfigurerbar `OIDC_ISSUER`, `OIDC_AUDIENCE` och JWKS-verifiering), så att Microsoft Entra ID, Keycloak, Okta, BankID-anslutna IdP:er och Google Workspace fungerar likvärdigt utan kodändringar.

3. **AI-funktionalitet bakom en tunn `LlmProvider`-port:**
   All användning av generativ AI kapslas bakom ett smalt gränssnitt i backend som väljs via miljövariabel:
   - `LLM_PROVIDER=vertex` (GCP Vertex AI / Gemini)
   - `LLM_PROVIDER=openai-compatible` (Azure OpenAI, lokala Ollama/vLLM-kluster eller europeiska LLM-API:er)
   - `LLM_PROVIDER=disabled` (air-gapped eller AI-fri drift där plattformens deterministiska APM-, rit- och MCP-funktioner fungerar till 100 % utan externa AI-anrop)

4. **Inga molnspecifika SDK-anrop i domänmotorer:**
   Tjänsterna under `backend/src/services/` får aldrig importera moln-SDK:er direkt; all I/O går genom definierade portar.

## Konsekvenser

**Positiva**
- Hela systemet kan köras helt utan Google Cloud-konto, exempelvis i en svensk myndighets egna datacentrum.
- En organisation kan välja att stänga av extern AI helt (`LLM_PROVIDER=disabled`) eller peka mot egen godkänd modell.

**Negativa**
- Kräver testbara kontrakt för både OIDC-tokenverifiering och `LlmProvider` innan GCP-beroendena är helt bortkopplade i koden.
