-- Metamodel v2: Trefoil (Applikation, Service, Komponent), CMDB boundary, 5 LCM axes,
-- ProvenanceFields, COMPOSED_OF edge & technical_relation_reviews (ADR 0006 rev, ADR 0025, ADR 0016).

DO $$
DECLARE
  r RECORD;
BEGIN
  FOR r IN
    SELECT conname
    FROM pg_constraint
    WHERE conrelid = 'ea_edges'::regclass
      AND contype = 'c'
      AND pg_get_constraintdef(oid) LIKE '%REALISES%'
  LOOP
    EXECUTE format('ALTER TABLE ea_edges DROP CONSTRAINT IF EXISTS %I', r.conname);
  END LOOP;
END $$;

ALTER TABLE ea_edges DROP CONSTRAINT IF EXISTS ea_edges_type_check;
ALTER TABLE ea_edges
  ADD CONSTRAINT ea_edges_type_check CHECK (type IN (
    'REALISES',
    'BELONGS_TO_DOMAIN',
    'BELONGS_TO',
    'EXPOSES_SERVICE',
    'CONSUMES_SERVICE',
    'COMMERCIALIZED_AS',
    'COMPOSED_OF',
    'INTEGRATES',
    'MASTERED_BY',
    'OWNED_BY',
    'OWNS',
    'OPERATES',
    'DEVELOPS',
    'SECURES',
    'SUPPORTS',
    'SUPPLIED_BY',
    'SUPPLIES',
    'MEMBER_OF',
    'EXPOSED_BY',
    'FLOWS_TO',
    'HOLDS_ROLE',
    'CHILD_OF',
    'PARENT_OF',
    'DEPENDS_ON',
    'RUNS_ON_VERSION',
    'HOSTED_ON',
    'TRANSPORTS',
    'MASTER_OF',
    'READS',
    'WRITES',
    'ACCESSES',
    'PERSISTS',
    'BACKS_UP',
    'USES_PRODUCT',
    'OPERATED_BY',
    'DEVELOPED_BY',
    'SECURED_BY',
    'INTEGRATED_BY',
    'SUPPORTED_BY'
  ));

-- 1. Flytta state -> architectureState, action -> portfolioAction, operationalStatus -> operationalState
UPDATE ea_nodes
SET props = jsonb_set(props, '{architectureState}', props->'state', true)
WHERE NOT (props ? 'architectureState')
  AND (props->>'state') IN ('AsIs', 'Transition', 'Target');

UPDATE ea_nodes
SET props = jsonb_set(props, '{portfolioAction}', props->'action', true)
WHERE NOT (props ? 'portfolioAction')
  AND (props->>'action') IN ('Tolerate', 'Invest', 'Migrate', 'Eliminate');

UPDATE ea_nodes
SET props = jsonb_set(props, '{operationalState}', props->'operationalStatus', true)
WHERE NOT (props ? 'operationalState')
  AND (props->>'operationalStatus') IN ('Active', 'Inactive', 'Closed');

-- 2. Normalisera deliveryModel på Applikation och ta bort felplacerad deliveryModel på övriga typer
UPDATE ea_nodes
SET props = CASE
  WHEN (props->>'deliveryModel') IN ('SaaS', 'CustomBuilt', 'PurchasedOnPrem', 'PaaSBased') THEN props
  WHEN (props->>'deliveryModel') = 'PaaS_Cloud' THEN jsonb_set(props, '{deliveryModel}', '"PaaSBased"'::jsonb, true)
  WHEN (props->>'deliveryModel') IN ('OnPremise', 'Hybrid') THEN jsonb_set(props, '{deliveryModel}', '"PurchasedOnPrem"'::jsonb, true)
  WHEN (props->>'deliveryModel') IN ('Inhouse', 'Konsult', 'Offshore') THEN jsonb_set(props, '{deliveryModel}', '"CustomBuilt"'::jsonb, true)
  ELSE props - 'deliveryModel'
END
WHERE type = 'Applikation'
  AND props ? 'deliveryModel';

UPDATE ea_nodes
SET props = props - 'deliveryModel'
WHERE type <> 'Applikation'
  AND props ? 'deliveryModel';

-- 3. Normalisera componentType på Komponent mot den stängda v2-skalan
UPDATE ea_nodes
SET props = CASE
  WHEN (props->>'componentType') IN ('Language', 'Runtime', 'FrameworkLibrary', 'Tool', 'PlatformService', 'ProductModule', 'Other') THEN props
  WHEN (props->>'componentType') IN ('SharedLibrary', 'Framework') THEN jsonb_set(props, '{componentType}', '"FrameworkLibrary"'::jsonb, true)
  WHEN (props->>'componentType') IN ('Database_RDBMS', 'Database_NoSQL', 'MessageBroker', 'ApiGateway') THEN jsonb_set(props, '{componentType}', '"PlatformService"'::jsonb, true)
  ELSE jsonb_set(props, '{componentType}', '"Other"'::jsonb, true)
END
WHERE type = 'Komponent'
  AND props ? 'componentType';

-- 4. Ta bort direkt security på alla objekt utom Information
UPDATE ea_nodes
SET props = props - 'security'
WHERE type <> 'Information'
  AND props ? 'security';

-- 5. Rensa pensionerade CMDB- och v1-nycklar från ea_nodes.props
UPDATE ea_nodes
SET props = props - ARRAY[
  'state',
  'action',
  'operationalStatus',
  'primaryLanguage',
  'runtimeFramework',
  'runtimeEnvironment',
  'containerImage',
  'gitRepoUrl',
  'subpath',
  'defaultBranch',
  'ciPipelineUrl',
  'deploymentFrequency',
  'hostingLocation',
  'sbomArtifactUrl',
  'hostingEnvironment',
  'purl'
]
WHERE props ?| ARRAY[
  'state',
  'action',
  'operationalStatus',
  'primaryLanguage',
  'runtimeFramework',
  'runtimeEnvironment',
  'containerImage',
  'gitRepoUrl',
  'subpath',
  'defaultBranch',
  'ciPipelineUrl',
  'deploymentFrequency',
  'hostingLocation',
  'sbomArtifactUrl',
  'hostingEnvironment',
  'purl'
];

-- 6. Uppdatera eventuella fältförslag i granskningskön som pekar på state/action
UPDATE proposals
SET payload = jsonb_set(payload, '{field}', '"portfolioAction"'::jsonb, true)
WHERE proposal_category = 'field'
  AND (payload->>'field') = 'action';

UPDATE proposals
SET payload = jsonb_set(payload, '{field}', '"architectureState"'::jsonb, true)
WHERE proposal_category = 'field'
  AND (payload->>'field') = 'state';

-- 7. Tabell för granskning av tekniska objekts relationer (inkl. medvetet tom komponentlista på t.ex. SaaS)
CREATE TABLE IF NOT EXISTS technical_relation_reviews (
  object_id TEXT PRIMARY KEY REFERENCES ea_nodes(id) ON DELETE CASCADE,
  object_type TEXT NOT NULL CHECK (object_type IN ('Applikation', 'Service', 'Komponent')),
  fingerprint TEXT NOT NULL,
  reviewed_by TEXT NOT NULL,
  reviewed_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  note TEXT
);

-- 8. Räkna upp domänmetamodellens version till 2 (ADR 0016)
INSERT INTO system_metadata (key, value, updated_at)
VALUES ('metamodel_version', '2', NOW())
ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = NOW();
