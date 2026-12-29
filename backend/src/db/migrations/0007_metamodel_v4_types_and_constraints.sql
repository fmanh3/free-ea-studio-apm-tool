-- Metamodel v4 (Del M1.1 / #341): Process, Avvikelse, 5 nya kanoniska kanttyper,
-- städning av felplacerade fält på styrningsobjekt & uppräkning till metamodel_version = 4 (ADR 0016, ADR 0027).

DO $$
DECLARE
  r RECORD;
BEGIN
  FOR r IN
    SELECT conname
    FROM pg_constraint
    WHERE conrelid = 'ea_nodes'::regclass
      AND contype = 'c'
      AND pg_get_constraintdef(oid) LIKE '%Produktomrade%'
  LOOP
    EXECUTE format('ALTER TABLE ea_nodes DROP CONSTRAINT IF EXISTS %I', r.conname);
  END LOOP;
END $$;

ALTER TABLE ea_nodes DROP CONSTRAINT IF EXISTS ea_nodes_type_check;
ALTER TABLE ea_nodes
  ADD CONSTRAINT ea_nodes_type_check CHECK (type IN (
    'Produktomrade',
    'Formaga',
    'Process',
    'Information',
    'Avvikelse',
    'Applikation',
    'Service',
    'Komponent',
    'Integration',
    'Produkt',
    'Leverantor',
    'Team',
    'Person'
  ));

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
    'SUPPORTED_BY',
    'SUPPORTS_CAPABILITY',
    'USES_INFORMATION',
    'SUPPORTED_BY_TECH',
    'APPLIES_TO',
    'SERVICE_VENDOR'
  ));

-- Rensa tekniska/korsplacerade nycklar som tidigare läckt till styrningsobjekt i props JSONB
UPDATE ea_nodes
SET props = props - ARRAY['techDebt', 'tempo', 'operationalState', 'lifecycleState', 'workState', 'environmentScope', 'deployModel', 'deliveryModel']
WHERE type IN ('Produktomrade', 'Formaga', 'Process', 'Information', 'Avvikelse', 'Produkt', 'Leverantor', 'Team', 'Person')
  AND props ?| ARRAY['techDebt', 'tempo', 'operationalState', 'lifecycleState', 'workState', 'environmentScope', 'deployModel', 'deliveryModel'];

INSERT INTO system_metadata (key, value, updated_at)
VALUES ('metamodel_version', '4', NOW())
ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = NOW();
