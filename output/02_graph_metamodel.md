# Enterprise Architecture Graph Metamodel Specification

This document details the Graph Metamodel (Nodes, Edges, Properties) for our Enterprise Architecture Management Tool. The metamodel is designed to answer our **Question-Driven Views** while mirroring the semantics of the source Jira Asset sandbox data model and our advanced local planning capabilities.

---

## 1. Core Principles of the Graph Metamodel
1. **Directional Semantics:** All relationships (edges) are strongly typed and directional. Traversal can be done in both directions to calculate blast radius, overlaps, and redundancy.
2. **Metadata Wrapper (for AI & Trust):** Every single node and edge has auditability metadata.
   * `source_of_truth` (Enum: Pipeline, Manual, Import, Discovery)
   * `evidence_level` (Enum: Observed, Declared, Inferred)
   * `confidence` (Integer: 0-100)
   * `last_verified_at` (DateTime)
3. **Hierarchy Representation:** Self-referential edges (e.g., `PARENT_OF`) represent hierarchical breakdowns (e.g., Capability L1 -> L2 -> L3, Information Overdomain -> Subdomain, Verksamhetsprodukt Overproduct -> Subproduct).

---

## 2. Node Types (Labels)

### 2.1 Verksamhetsprodukt (Business Product)
Represents the primary logical layer of business functionality and capabilities.
*   **Attributes:**
    *   `id`: Unique Identifier
    *   `key`: Human-readable key (e.g., `VP-1.1`)
    *   `name`: String
    *   `description`: Text
    *   `product_owner`: String (Email or Name)
    *   `business_criticality`: Enum (Low, Medium, High, Critical)
    *   `delivery_role`: Enum (Core, Support, Enabler, Governance)
    *   `lifecycle_state`: Enum (Candidate, Active, Consolidating, Retired)

### 2.2 Förmåga (Capability)
Represents business and platform capabilities with unified L1-L3 hierarchy.
*   **Attributes:**
    *   `id`: Unique Identifier
    *   `key`: Short key (e.g., `CAP-01`)
    *   `name`: String
    *   `capability_type`: Enum (core, supporting, generic)
    *   `level`: Integer (1, 2, 3)
    *   `parent_capability_id`: String (Self-reference)
    *   `maturity_now`: Integer (1-5)
    *   `maturity_target_2028`: Integer (1-5)

### 2.3 System
Represents a logical management unit and TIME governance view under a commercial Product or standalone.
*   **Attributes:**
    *   `id`: Unique Identifier
    *   `key`: Short key (e.g., `SYS-101`)
    *   `name`: String
    *   `description`: Text
    *   `architecture_state`: Enum (AsIs, Transition, Target)
    *   `operational_state`: Enum (Active, Inactive, Closed)
    *   `portfolio_action`: Enum (Tolerate, Invest, Migrate, Eliminate) [TIME model]
    *   `tech_debt_level`: Enum (Low, Medium, High, Critical)
    *   `slo`: String (e.g., "99.95%")
    *   `hosting_model`: Enum (cloud_gcp, cloud_aws, cloud_azure, onprem, hybrid, saas)
    *   `ontology_domain`: String
    *   `security_classification`: Enum (Public, Internal, Confidential, Restricted)
    *   `target_date`: DateTime

### 2.4 Applikation (Application)
Represents the deployable, runtime software entity.
*   **Attributes:**
    *   `id`: Unique Identifier
    *   `key`: String
    *   `name`: String
    *   `description`: Text
    *   `application_type`: Enum (API, Worker, Frontend, Batch, Function, ContainerApp, Other)
    *   `runtime`: String (e.g., "Node.js 20", "Go 1.22", "Java 21")
    *   `framework`: String (e.g., "Express", "Spring Boot", "React")
    *   `repo_url`: String (Git repository URL)
    *   `deploy_model`: Enum (AppService, Functions, ContainerApp, VM, SaaS, Other)
    *   `deploy_frequency_days`: Integer (tau: 1..60 days)
    *   `environment_scope`: List of Enums (dev, test, prod)

### 2.5 Produkt (Commercial Product)
Tracks commercial contracts, licensing models, and supplier relationships.
*   **Attributes:**
    *   `id`: Unique Identifier
    *   `name`: String
    *   `lifecycle_state`: Enum (Planned, Live, Sunset, Retired)
    *   `business_owner`: String (Jira User AccountId)
    *   `contract_ref`: URL
    *   `sla_availability`: String (e.g., "99.9%")
    *   `sla_support_hours`: Enum (24/7, OfficeHours, BestEffort)

### 2.6 Scenario (Omställning)
Logical workspace representing a migration, transition, or campaign.
*   **Attributes:**
    *   `id`: Unique Identifier
    *   `name`: String
    *   `background`: Text
    *   `status`: Enum (Identifierad, UnderUtredning, Beslutad, Paende, Genomford, Avbruten)
    *   `start_date`: DateTime
    *   `target_date`: DateTime

### 2.7 Decision (Beslut / ADR)
Architectural decision registry node associated with a Scenario.
*   **Attributes:**
    *   `id`: Unique Identifier
    *   `title`: String
    *   `question`: Text
    *   `background`: Text
    *   `status`: Enum (Förslag, UnderUtredning, Beslutat, Genomfört, Avbrutet)

### 2.8 Komponent (Component)
Represents reusable modules, databases, brokers, or framework dependencies.
*   **Attributes:**
    *   `id`: Unique Identifier
    *   `name`: String
    *   `component_type`: Enum (database, broker, framework, library, middleware)
    *   `tech_radar_status`: Enum (adopt, trial, assess, hold)
    *   `version`: String
    *   `eol_date`: DateTime
    *   `sbom_license`: String (e.g., "MIT", "Apache-2.0", "GPL-3.0")

### 2.9 Information (Informationsobjekt)
Represents canonical data entities (GDPR, Security, NIS2, System of Record).
*   **Attributes:**
    *   `id`: Unique Identifier
    *   `name`: String
    *   `description`: Text
    *   `confidentiality`: Integer (1-3, K)
    *   `integrity`: Integer (1-3, R)
    *   `availability`: Integer (1-3, T)
    *   `gdpr_sensitive_art9`: Boolean
    *   `nis2_critical`: Boolean
    *   `retention_period_months`: Integer
    *   `master_app_id`: String (System of Record)

### 2.10 Team & Person
*   **Team:** Bär Team Topologies (`stream-aligned`, `platform`, `enabling`, `complicated-subsystem`), kontaktvägar och multi-ansvarsroller (`OPERATED_BY`, `DEVELOPED_BY`, `SECURED_BY`, `INTEGRATED_BY`, `SUPPORTED_BY`).
*   **Person:** Begränsad till governance-roller (CISO, Informationsägare, Systemägare).

---

## 3. Relationships (Edges)

| Source Node | Edge (Relationship) | Target Node | Description |
| :--- | :--- | :--- | :--- |
| `Verksamhetsprodukt` | `CHILD_OF` | `Verksamhetsprodukt` | Hierarchical breakdown of business products |
| `Verksamhetsprodukt` | `REQUIRES` | `Förmåga` | Business product capability requirements |
| `Förmåga` | `CHILD_OF` | `Förmåga` | Capability hierarchy (L1 -> L2 -> L3) |
| `System` / `Applikation` | `REALISES` | `Förmåga` | Systems and applications realizing capabilities |
| `Applikation` | `BELONGS_TO` | `System` | Inner technical decomposition |
| `Integration` | `TRANSPORTS` | `Information` | Data transmitted over integration contracts |
| `Applikation` | `MASTER_OF` | `Information` | System of Record designation |
| `Information` | `PERSISTS` | `Komponent` | Physical storage in databases/datastores |
| `System` / `Applikation` / `Komponent` | `OWNED_BY` | `Team` | Primary operational ownership |
| `System` | `OPERATED_BY` / `DEVELOPED_BY` | `Team` | Multi-team ITIL / enterprise responsibility |
| `Scenario` | `AFFECTS_SYSTEM` | `System` | The systems slated for transition/avveckling |
| `Scenario` | `HAS_DECISION` | `Decision` | Ties decisions (ADR) to transition scenarios |
| `Decision` | `CONSIDERS_ALTERNATIVE` | `Alternative` | Connects options (including Make vs Buy) to decisions |
| `System` | `TRANSITION_TARGET` | `System` | Set once `Alternative` is approved (committed path) |

---

## 4. Scenario Planning Graph Traversal (Cypher Example)

### 4.1 Side-by-Side Alternative Comparison
How to fetch and display all parallel alternatives for a decision, alongside their criteria scores:
```cypher
MATCH (d:Decision {id: "D-101"})-[:CONSIDERS_ALTERNATIVE]->(a:Alternative)
OPTIONAL MATCH (a)-[e:EVALUATED_AGAINST]->(criterion)
RETURN a.name AS AlternativeName, a.is_recommended AS Recommended, 
       criterion.name AS Criterion, e.score AS Score, e.motivering AS Motivering
ORDER BY AlternativeName, Score DESC
```

### 4.2 Activating the Chosen Path
When a decision is approved, the `TRANSITION_TARGET` and `PortfolioAction` properties are propagated across the graph:
```cypher
MATCH (d:Decision {id: "D-101"})-[:HAS_ALTERNATIVE]->(a:Alternative {id: "ALT-2"})
SET d.status = "Beslutat"
SET a.is_approved = true
WITH a
MATCH (s:System)-[:PART_OF_SCENARIO]->(sc:Scenario)<-[:HAS_DECISION]-(d)
MATCH (target:System {name: "CloudPay (Mål)"})
CREATE (s)-[:TRANSITION_TARGET {target_date: date("2027-03-01")}]->(target)
SET s.portfolio_action = "Migrate"
RETURN s.name, s.portfolio_action, target.name
```
