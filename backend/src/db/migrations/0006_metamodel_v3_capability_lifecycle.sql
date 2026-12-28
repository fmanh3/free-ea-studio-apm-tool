-- Metamodel v3: Capability Map & change-driven TIME/State override metadata
-- (ADR 0008 rev, ADR 0026, ADR 0016).

-- 1. Rensa eventuella feltypade override-nycklar i ea_nodes.props
UPDATE ea_nodes
SET props = props - 'actionManualOverride'
WHERE props ? 'actionManualOverride'
  AND jsonb_typeof(props->'actionManualOverride') <> 'boolean';

UPDATE ea_nodes
SET props = props - 'stateManualOverride'
WHERE props ? 'stateManualOverride'
  AND jsonb_typeof(props->'stateManualOverride') <> 'boolean';

UPDATE ea_nodes
SET props = props - 'lifecycleOverrideReason'
WHERE props ? 'lifecycleOverrideReason'
  AND jsonb_typeof(props->'lifecycleOverrideReason') <> 'string';

UPDATE ea_nodes
SET props = props - 'lifecycleOverrideBy'
WHERE props ? 'lifecycleOverrideBy'
  AND jsonb_typeof(props->'lifecycleOverrideBy') <> 'string';

UPDATE ea_nodes
SET props = props - 'lifecycleOverrideAt'
WHERE props ? 'lifecycleOverrideAt'
  AND jsonb_typeof(props->'lifecycleOverrideAt') <> 'string';

-- 2. Räkna upp domänmetamodellens version till 3 (ADR 0016)
INSERT INTO system_metadata (key, value, updated_at)
VALUES ('metamodel_version', '3', NOW())
ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = NOW();
