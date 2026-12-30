-- ============================================================================
-- Migration 0010: Normaliserad Zon 4-datamodell (Epic M3 / Del M3.1 #348)
-- ============================================================================
-- 1. Enhetligt Beslut (decisions, decision_options, decision_option_objects,
--    decision_capabilities, decision_criteria, decision_option_scores) +
--    partiellt unikt index för max 1 referensalternativ per beslut.
-- 2. Scenarier utan payload JSONB (scenarios, scenario_decisions,
--    scenario_affected_systems).
-- 3. Initiativ utan payload JSONB (initiatives, initiative_steps med FK till
--    board_pages, initiative_scope_anchors med polymorf FK mot ea_objects,
--    initiative_impacts med typat Masterskap -> information_assets,
--    initiative_roles -> persons, frysta baslinjer, document_links med XOR
--    och HTTP(S)-kontroll).
-- 4. Kravkatalog (requirement_library_versions, library_requirements) &
--    custom_requirements med TEXT[], Redogör, vikt, planDependency och status.
-- 5. Upphandling/Prövning (procurements + 5 barntabeller), bedömningar
--    (assessments med option_id XOR reviewed_object_id), belägg
--    (assessment_evidences) & marknadssonderingar (market_soundings) utan JSONB.
-- 6. Kors-modul FK architecture_exceptions.decision_id -> decisions(id).
-- ============================================================================

-- --------------------------------------------------------------------------
-- 1. Enhetligt Beslut (decisions & barntabeller)
-- --------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS decisions (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  question TEXT NOT NULL DEFAULT '',
  decision_scope TEXT NOT NULL CHECK (
    decision_scope IN (
      'Architecture',
      'Scenario',
      'Initiative',
      'ProcurementGoNoGo',
      'ProcurementSelection'
    )
  ),
  status TEXT NOT NULL DEFAULT 'Utredning' CHECK (
    status IN ('Utredning', 'Beslutat', 'Avbrutet')
  ),
  decided_option_id TEXT,
  decided_by TEXT,
  decided_at TIMESTAMPTZ,
  rationale TEXT,
  revision INTEGER NOT NULL DEFAULT 1 CHECK (revision >= 1),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS decision_options (
  id TEXT PRIMARY KEY,
  decision_id TEXT NOT NULL REFERENCES decisions(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  delivery_form TEXT CHECK (
    delivery_form IS NULL OR delivery_form IN ('SaaS', 'Egen drift', 'On-prem')
  ),
  summary TEXT NOT NULL DEFAULT '',
  estimated_tco_sek_per_year DOUBLE PRECISION,
  estimated_months DOUBLE PRECISION,
  vendor_id TEXT REFERENCES vendors(id) ON DELETE SET NULL DEFERRABLE INITIALLY DEFERRED,
  target_object_id TEXT REFERENCES ea_objects(id) ON DELETE SET NULL DEFERRABLE INITIALLY DEFERRED,
  is_recommended BOOLEAN NOT NULL DEFAULT FALSE,
  is_approved BOOLEAN NOT NULL DEFAULT FALSE,
  conflict_affected BOOLEAN NOT NULL DEFAULT FALSE,
  is_reference BOOLEAN NOT NULL DEFAULT FALSE,
  sort_order INTEGER NOT NULL DEFAULT 0
);

CREATE INDEX IF NOT EXISTS idx_decision_options_decision
  ON decision_options (decision_id, sort_order ASC, id ASC);

CREATE UNIQUE INDEX IF NOT EXISTS idx_decision_options_one_ref
  ON decision_options (decision_id)
  WHERE is_reference = TRUE;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'fk_decisions_decided_option'
      AND conrelid = 'decisions'::regclass
  ) THEN
    ALTER TABLE decisions
      ADD CONSTRAINT fk_decisions_decided_option
      FOREIGN KEY (decided_option_id)
      REFERENCES decision_options(id)
      ON DELETE SET NULL
      DEFERRABLE INITIALLY DEFERRED;
  END IF;
END $$;

CREATE TABLE IF NOT EXISTS decision_option_objects (
  option_id TEXT NOT NULL REFERENCES decision_options(id) ON DELETE CASCADE,
  object_id TEXT NOT NULL,
  object_type TEXT NOT NULL,
  role_note TEXT,
  sort_order INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (option_id, object_id),
  FOREIGN KEY (object_id, object_type)
    REFERENCES ea_objects(id, object_type)
    ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS decision_capabilities (
  decision_id TEXT NOT NULL REFERENCES decisions(id) ON DELETE CASCADE,
  capability_id TEXT NOT NULL REFERENCES capabilities(id) ON DELETE CASCADE,
  PRIMARY KEY (decision_id, capability_id)
);

CREATE TABLE IF NOT EXISTS decision_criteria (
  decision_id TEXT NOT NULL REFERENCES decisions(id) ON DELETE CASCADE,
  criterion_key TEXT NOT NULL,
  name TEXT NOT NULL,
  sort_order INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (decision_id, criterion_key)
);

CREATE TABLE IF NOT EXISTS decision_option_scores (
  option_id TEXT NOT NULL REFERENCES decision_options(id) ON DELETE CASCADE,
  decision_id TEXT NOT NULL,
  criterion_key TEXT NOT NULL,
  score INTEGER NOT NULL,
  rationale TEXT NOT NULL DEFAULT '',
  PRIMARY KEY (option_id, criterion_key),
  FOREIGN KEY (decision_id, criterion_key)
    REFERENCES decision_criteria(decision_id, criterion_key)
    ON DELETE CASCADE
);

-- --------------------------------------------------------------------------
-- 2. Scenarier (scenarios, scenario_decisions, scenario_affected_systems)
-- --------------------------------------------------------------------------
ALTER TABLE scenarios
  ADD COLUMN IF NOT EXISTS background TEXT NOT NULL DEFAULT '';

CREATE TABLE IF NOT EXISTS scenario_decisions (
  scenario_id TEXT NOT NULL REFERENCES scenarios(id) ON DELETE CASCADE,
  decision_id TEXT NOT NULL REFERENCES decisions(id) ON DELETE CASCADE,
  sort_order INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (scenario_id, decision_id)
);

CREATE TABLE IF NOT EXISTS scenario_affected_systems (
  scenario_id TEXT NOT NULL REFERENCES scenarios(id) ON DELETE CASCADE,
  system_name TEXT NOT NULL,
  sort_order INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (scenario_id, system_name)
);

DO $$
DECLARE
  v_has_payload BOOLEAN;
  v_scen RECORD;
  v_payload JSONB;
  v_dec JSONB;
  v_crit JSONB;
  v_alt JSONB;
  v_score JSONB;
  v_dec_idx INTEGER;
  v_crit_idx INTEGER;
  v_alt_idx INTEGER;
  v_sys_idx INTEGER;
  v_sys_name TEXT;
  v_dec_id TEXT;
  v_dec_status TEXT;
  v_alt_id TEXT;
  v_approved_opt_id TEXT;
BEGIN
  SELECT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = current_schema()
      AND table_name = 'scenarios'
      AND column_name = 'payload'
  ) INTO v_has_payload;

  IF NOT v_has_payload THEN
    RETURN;
  END IF;

  FOR v_scen IN
    SELECT id, name, description, status, payload, created_at, updated_at
    FROM scenarios
  LOOP
    v_payload := COALESCE(v_scen.payload, '{}'::jsonb);

    UPDATE scenarios
    SET background = COALESCE(NULLIF(v_payload->>'background', ''), background, '')
    WHERE id = v_scen.id;

    IF jsonb_typeof(v_payload->'affectedSystems') = 'array' THEN
      v_sys_idx := 0;
      FOR v_sys_name IN
        SELECT jsonb_array_elements_text(v_payload->'affectedSystems')
      LOOP
        INSERT INTO scenario_affected_systems (scenario_id, system_name, sort_order)
        VALUES (v_scen.id, v_sys_name, v_sys_idx)
        ON CONFLICT (scenario_id, system_name) DO UPDATE SET sort_order = EXCLUDED.sort_order;
        v_sys_idx := v_sys_idx + 1;
      END LOOP;
    END IF;

    IF jsonb_typeof(v_payload->'decisions') = 'array' THEN
      v_dec_idx := 0;
      FOR v_dec IN
        SELECT value FROM jsonb_array_elements(v_payload->'decisions')
      LOOP
        v_dec_id := COALESCE(NULLIF(v_dec->>'id', ''), v_scen.id || '-dec-' || v_dec_idx::text);
        v_dec_status := CASE
          WHEN (v_dec->>'status') = 'Beslutat' THEN 'Beslutat'
          WHEN (v_dec->>'status') = 'Avbrutet' THEN 'Avbrutet'
          ELSE 'Utredning'
        END;
        v_approved_opt_id := NULL;

        INSERT INTO decisions (id, title, question, decision_scope, status, created_at, updated_at)
        VALUES (
          v_dec_id,
          COALESCE(v_dec->>'title', ''),
          COALESCE(v_dec->>'question', ''),
          'Scenario',
          v_dec_status,
          v_scen.created_at,
          v_scen.updated_at
        )
        ON CONFLICT (id) DO UPDATE SET
          title = EXCLUDED.title,
          question = EXCLUDED.question,
          status = EXCLUDED.status;

        IF jsonb_typeof(v_dec->'criteria') = 'array' THEN
          v_crit_idx := 0;
          FOR v_crit IN
            SELECT value FROM jsonb_array_elements(v_dec->'criteria')
          LOOP
            INSERT INTO decision_criteria (decision_id, criterion_key, name, sort_order)
            VALUES (
              v_dec_id,
              COALESCE(NULLIF(v_crit->>'key', ''), 'crit-' || v_crit_idx::text),
              COALESCE(v_crit->>'name', ''),
              v_crit_idx
            )
            ON CONFLICT (decision_id, criterion_key) DO UPDATE SET
              name = EXCLUDED.name,
              sort_order = EXCLUDED.sort_order;
            v_crit_idx := v_crit_idx + 1;
          END LOOP;
        END IF;

        IF jsonb_typeof(v_dec->'alternatives') = 'array' THEN
          v_alt_idx := 0;
          FOR v_alt IN
            SELECT value FROM jsonb_array_elements(v_dec->'alternatives')
          LOOP
            v_alt_id := COALESCE(NULLIF(v_alt->>'id', ''), v_dec_id || '-alt-' || v_alt_idx::text);
            IF COALESCE((v_alt->>'isApproved')::boolean, FALSE) THEN
              v_approved_opt_id := v_alt_id;
            END IF;

            INSERT INTO decision_options (
              id, decision_id, name, delivery_form, summary, vendor_id, target_object_id,
              is_recommended, is_approved, sort_order
            )
            VALUES (
              v_alt_id,
              v_dec_id,
              COALESCE(v_alt->>'name', ''),
              CASE
                WHEN (v_alt->>'deliveryForm') IN ('SaaS', 'Egen drift', 'On-prem') THEN (v_alt->>'deliveryForm')
                ELSE NULL
              END,
              COALESCE(v_alt->>'description', v_alt->>'summary', ''),
              CASE
                WHEN NULLIF(v_alt->>'vendorId', '') IS NOT NULL
                  AND EXISTS (SELECT 1 FROM vendors v WHERE v.id = v_alt->>'vendorId')
                THEN v_alt->>'vendorId'
                ELSE NULL
              END,
              CASE
                WHEN NULLIF(v_alt->>'targetObjectId', '') IS NOT NULL
                  AND EXISTS (SELECT 1 FROM ea_objects o WHERE o.id = v_alt->>'targetObjectId')
                THEN v_alt->>'targetObjectId'
                ELSE NULL
              END,
              COALESCE((v_alt->>'isRecommended')::boolean, FALSE),
              COALESCE((v_alt->>'isApproved')::boolean, FALSE),
              v_alt_idx
            )
            ON CONFLICT (id) DO UPDATE SET
              name = EXCLUDED.name,
              summary = EXCLUDED.summary,
              is_recommended = EXCLUDED.is_recommended,
              is_approved = EXCLUDED.is_approved,
              sort_order = EXCLUDED.sort_order;

            IF jsonb_typeof(v_alt->'bedomningar') = 'array' THEN
              FOR v_score IN
                SELECT value FROM jsonb_array_elements(v_alt->'bedomningar')
              LOOP
                IF EXISTS (
                  SELECT 1 FROM decision_criteria dc
                  WHERE dc.decision_id = v_dec_id
                    AND dc.criterion_key = COALESCE(v_score->>'criterionKey', '')
                ) THEN
                  INSERT INTO decision_option_scores (
                    option_id, decision_id, criterion_key, score, rationale
                  )
                  VALUES (
                    v_alt_id,
                    v_dec_id,
                    v_score->>'criterionKey',
                    COALESCE((v_score->>'score')::integer, 0),
                    COALESCE(v_score->>'motivering', v_score->>'rationale', '')
                  )
                  ON CONFLICT (option_id, criterion_key) DO UPDATE SET
                    score = EXCLUDED.score,
                    rationale = EXCLUDED.rationale;
                END IF;
              END LOOP;
            END IF;

            v_alt_idx := v_alt_idx + 1;
          END LOOP;
        END IF;

        IF v_approved_opt_id IS NOT NULL THEN
          UPDATE decisions SET decided_option_id = v_approved_opt_id WHERE id = v_dec_id;
        END IF;

        INSERT INTO scenario_decisions (scenario_id, decision_id, sort_order)
        VALUES (v_scen.id, v_dec_id, v_dec_idx)
        ON CONFLICT (scenario_id, decision_id) DO UPDATE SET sort_order = EXCLUDED.sort_order;

        v_dec_idx := v_dec_idx + 1;
      END LOOP;
    END IF;
  END LOOP;
END $$;

ALTER TABLE scenarios DROP COLUMN IF EXISTS payload;

-- --------------------------------------------------------------------------
-- 3. Initiativ, Övergångssteg, Ankare, Påverkan, Roller, Baslinjer & Länkar
-- --------------------------------------------------------------------------
ALTER TABLE initiatives
  ADD COLUMN IF NOT EXISTS description TEXT NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS effect_goals TEXT NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS start_quarter TEXT,
  ADD COLUMN IF NOT EXISTS end_quarter TEXT,
  ADD COLUMN IF NOT EXISTS primary_decision_id TEXT,
  ADD COLUMN IF NOT EXISTS selected_option_id TEXT,
  ADD COLUMN IF NOT EXISTS p25_status TEXT NOT NULL DEFAULT 'Ej prövad',
  ADD COLUMN IF NOT EXISTS p25_reviewer_person_id TEXT,
  ADD COLUMN IF NOT EXISTS p25_reviewer_name TEXT,
  ADD COLUMN IF NOT EXISTS p25_decided_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS p25_comment TEXT;

-- Rensa ev. ogiltiga referenser på äldre initiativrader före FK-skärpning
UPDATE initiatives
SET parent_initiative_id = NULL
WHERE parent_initiative_id = id
   OR (
     parent_initiative_id IS NOT NULL
     AND NOT EXISTS (SELECT 1 FROM initiatives p WHERE p.id = initiatives.parent_initiative_id)
   );

UPDATE initiatives
SET owner_team_id = NULL
WHERE owner_team_id IS NOT NULL
  AND NOT EXISTS (SELECT 1 FROM teams t WHERE t.id = initiatives.owner_team_id);

DO $$
DECLARE
  v_con TEXT;
BEGIN
  FOR v_con IN
    SELECT c.conname
    FROM pg_constraint c
    JOIN pg_class t ON t.oid = c.conrelid
    JOIN pg_attribute a ON a.attrelid = t.oid AND a.attnum = ANY(c.conkey)
    WHERE t.oid = 'initiatives'::regclass
      AND c.contype = 'f'
      AND a.attname IN ('parent_initiative_id', 'owner_team_id', 'primary_decision_id', 'selected_option_id', 'p25_reviewer_person_id')
  LOOP
    EXECUTE format('ALTER TABLE initiatives DROP CONSTRAINT %I', v_con);
  END LOOP;
END $$;

CREATE TABLE IF NOT EXISTS initiative_decisions (
  initiative_id TEXT NOT NULL REFERENCES initiatives(id) ON DELETE CASCADE,
  decision_id TEXT NOT NULL REFERENCES decisions(id) ON DELETE CASCADE,
  sort_order INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (initiative_id, decision_id)
);

CREATE TABLE IF NOT EXISTS initiative_steps (
  id TEXT PRIMARY KEY,
  initiative_id TEXT NOT NULL REFERENCES initiatives(id) ON DELETE CASCADE,
  sort_order INTEGER NOT NULL DEFAULT 0,
  title TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'Planerad' CHECK (status IN ('Planerad', 'Pågående', 'Klar')),
  start_date TEXT,
  target_date TEXT,
  ea_board_page_id TEXT REFERENCES board_pages(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_initiative_steps_init
  ON initiative_steps (initiative_id, sort_order ASC, id ASC);

CREATE TABLE IF NOT EXISTS initiative_scope_anchors (
  initiative_id TEXT NOT NULL REFERENCES initiatives(id) ON DELETE CASCADE,
  anchor_id TEXT NOT NULL,
  anchor_type TEXT NOT NULL CHECK (
    anchor_type IN ('Formaga', 'Information', 'Process', 'Produktomrade')
  ),
  sort_order INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (initiative_id, anchor_id),
  FOREIGN KEY (anchor_id, anchor_type)
    REFERENCES ea_objects(id, object_type)
    ON DELETE CASCADE
);

ALTER TABLE initiative_impacts
  ADD COLUMN IF NOT EXISTS step_id TEXT REFERENCES initiative_steps(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS option_id TEXT REFERENCES decision_options(id) ON DELETE RESTRICT,
  ADD COLUMN IF NOT EXISTS replaces_object_id TEXT REFERENCES ea_objects(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS has_mastership_change BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS information_id TEXT REFERENCES information_assets(id) ON DELETE RESTRICT,
  ADD COLUMN IF NOT EXISTS rationale TEXT,
  ADD COLUMN IF NOT EXISTS sort_order INTEGER NOT NULL DEFAULT 0;

CREATE TABLE IF NOT EXISTS initiative_impact_categories (
  impact_id TEXT NOT NULL REFERENCES initiative_impacts(id) ON DELETE CASCADE,
  category TEXT NOT NULL CHECK (
    category IN (
      'Nybyggnation',
      'Konfiguration',
      'Integration',
      'Datamigrering',
      'Licensavveckling',
      'Kontraktsändring',
      'Masterskap'
    )
  ),
  sort_order INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (impact_id, category)
);

CREATE TABLE IF NOT EXISTS initiative_impact_options (
  impact_id TEXT NOT NULL REFERENCES initiative_impacts(id) ON DELETE CASCADE,
  option_id TEXT NOT NULL REFERENCES decision_options(id) ON DELETE RESTRICT,
  sort_order INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (impact_id, option_id)
);

CREATE TABLE IF NOT EXISTS initiative_roles (
  id TEXT PRIMARY KEY,
  initiative_id TEXT NOT NULL REFERENCES initiatives(id) ON DELETE CASCADE,
  person_id TEXT NOT NULL REFERENCES persons(id) ON DELETE RESTRICT,
  person_name TEXT NOT NULL,
  role TEXT NOT NULL CHECK (
    role IN ('Initiativägare', 'Lösningsarkitekt', 'Kravställare', 'Granskare_P25', 'Leverantörskontakt')
  ),
  conflict_declared BOOLEAN NOT NULL DEFAULT FALSE,
  conflict_note TEXT,
  sort_order INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS initiative_library_selections (
  initiative_id TEXT NOT NULL REFERENCES initiatives(id) ON DELETE CASCADE,
  req_id TEXT NOT NULL,
  sort_order INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (initiative_id, req_id)
);

CREATE TABLE IF NOT EXISTS frozen_requirement_baselines (
  id TEXT PRIMARY KEY,
  initiative_id TEXT NOT NULL REFERENCES initiatives(id) ON DELETE CASCADE,
  baseline_version INTEGER NOT NULL,
  frozen_at TIMESTAMPTZ NOT NULL,
  frozen_by TEXT NOT NULL,
  delivery_form TEXT NOT NULL CHECK (delivery_form IN ('SaaS', 'Egen drift', 'On-prem')),
  library_version_number INTEGER NOT NULL,
  sha256_hash TEXT NOT NULL,
  UNIQUE (initiative_id, baseline_version)
);

CREATE TABLE IF NOT EXISTS frozen_baseline_items (
  baseline_id TEXT NOT NULL REFERENCES frozen_requirement_baselines(id) ON DELETE CASCADE,
  sort_order INTEGER NOT NULL DEFAULT 0,
  req_id TEXT NOT NULL,
  source_type TEXT NOT NULL CHECK (source_type IN ('Härledd', 'Bibliotek', 'Manuell')),
  area TEXT NOT NULL,
  title TEXT NOT NULL,
  requirement_text TEXT NOT NULL,
  must_or_should TEXT NOT NULL CHECK (must_or_should IN ('Skall', 'Bör', 'Redogör')),
  rationale_or_origin TEXT NOT NULL DEFAULT '',
  PRIMARY KEY (baseline_id, sort_order)
);

CREATE TABLE IF NOT EXISTS document_links (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  document_kind TEXT NOT NULL CHECK (
    document_kind IN ('Behovsanalys', 'RFI', 'Svar', 'Rapport', 'Ovrigt')
  ),
  url TEXT NOT NULL CHECK (url ~* '^https?://'),
  initiative_id TEXT REFERENCES initiatives(id) ON DELETE CASCADE,
  decision_id TEXT REFERENCES decisions(id) ON DELETE CASCADE,
  added_by TEXT NOT NULL,
  added_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT chk_document_links_owner_xor CHECK (
    (initiative_id IS NOT NULL)::int + (decision_id IS NOT NULL)::int = 1
  )
);

CREATE INDEX IF NOT EXISTS idx_document_links_init ON document_links (initiative_id) WHERE initiative_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_document_links_dec ON document_links (decision_id) WHERE decision_id IS NOT NULL;

-- Migrera befintliga initiatives.payload och initiative_impacts.payload förlustfritt
DO $$
DECLARE
  v_has_init_payload BOOLEAN;
  v_has_imp_payload BOOLEAN;
  v_init RECORD;
  v_payload JSONB;
  v_p25 JSONB;
  v_opt JSONB;
  v_role JSONB;
  v_bl JSONB;
  v_item JSONB;
  v_imp RECORD;
  v_imp_payload JSONB;
  v_dec_id TEXT;
  v_sel_opt TEXT;
  v_anchor_id TEXT;
  v_anchor_type TEXT;
  v_req_id TEXT;
  v_cat TEXT;
  v_opt_ref TEXT;
  v_primary_opt TEXT;
  v_replaces_id TEXT;
  v_info_id TEXT;
  v_idx INTEGER;
  v_item_idx INTEGER;
  v_bl_id TEXT;
  v_norm_change TEXT;
BEGIN
  SELECT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = current_schema()
      AND table_name = 'initiatives'
      AND column_name = 'payload'
  ) INTO v_has_init_payload;

  SELECT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = current_schema()
      AND table_name = 'initiative_impacts'
      AND column_name = 'payload'
  ) INTO v_has_imp_payload;

  IF v_has_init_payload THEN
    FOR v_init IN
      SELECT id, payload, created_at, updated_at FROM initiatives
    LOOP
      v_payload := COALESCE(v_init.payload, '{}'::jsonb);
      v_p25 := COALESCE(v_payload->'p25Review', '{}'::jsonb);

      v_dec_id := NULL;
      v_sel_opt := NULLIF(v_payload->>'selectedOptionId', '');

      IF (jsonb_typeof(v_payload->'options') = 'array' AND jsonb_array_length(v_payload->'options') > 0)
         OR NULLIF(v_payload->>'primaryDecisionId', '') IS NOT NULL THEN
        v_dec_id := COALESCE(NULLIF(v_payload->>'primaryDecisionId', ''), 'dec-init-' || v_init.id);

        INSERT INTO decisions (id, title, question, decision_scope, status, created_at, updated_at)
        VALUES (
          v_dec_id,
          COALESCE(v_payload->>'name', v_init.id),
          'Val av lösningsalternativ för initiativ',
          'Initiative',
          CASE WHEN v_sel_opt IS NOT NULL THEN 'Beslutat' ELSE 'Utredning' END,
          v_init.created_at,
          v_init.updated_at
        )
        ON CONFLICT (id) DO NOTHING;

        IF jsonb_typeof(v_payload->'options') = 'array' THEN
          v_idx := 0;
          FOR v_opt IN
            SELECT value FROM jsonb_array_elements(v_payload->'options')
          LOOP
            INSERT INTO decision_options (
              id, decision_id, name, delivery_form, summary,
              estimated_tco_sek_per_year, estimated_months, is_recommended, is_approved, sort_order
            )
            VALUES (
              v_opt->>'id',
              v_dec_id,
              COALESCE(v_opt->>'name', ''),
              CASE
                WHEN (v_opt->>'deliveryForm') IN ('SaaS', 'Egen drift', 'On-prem') THEN (v_opt->>'deliveryForm')
                ELSE NULL
              END,
              COALESCE(v_opt->>'summary', ''),
              (v_opt->>'estimatedTcoSekPerYear')::double precision,
              (v_opt->>'estimatedMonths')::double precision,
              COALESCE((v_opt->>'isRecommended')::boolean, FALSE),
              (v_sel_opt IS NOT NULL AND v_sel_opt = (v_opt->>'id')),
              v_idx
            )
            ON CONFLICT (id) DO UPDATE SET
              name = EXCLUDED.name,
              delivery_form = EXCLUDED.delivery_form,
              summary = EXCLUDED.summary,
              estimated_tco_sek_per_year = EXCLUDED.estimated_tco_sek_per_year,
              estimated_months = EXCLUDED.estimated_months,
              is_recommended = EXCLUDED.is_recommended,
              is_approved = EXCLUDED.is_approved,
              sort_order = EXCLUDED.sort_order;
            v_idx := v_idx + 1;
          END LOOP;
        END IF;

        IF v_sel_opt IS NOT NULL AND EXISTS (SELECT 1 FROM decision_options o WHERE o.id = v_sel_opt) THEN
          UPDATE decisions SET decided_option_id = v_sel_opt WHERE id = v_dec_id;
        END IF;

        INSERT INTO initiative_decisions (initiative_id, decision_id, sort_order)
        VALUES (v_init.id, v_dec_id, 0)
        ON CONFLICT (initiative_id, decision_id) DO NOTHING;
      END IF;

      UPDATE initiatives
      SET
        description = COALESCE(v_payload->>'description', ''),
        effect_goals = COALESCE(v_payload->>'effectGoals', ''),
        start_quarter = NULLIF(v_payload->>'startQuarter', ''),
        end_quarter = NULLIF(v_payload->>'endQuarter', ''),
        primary_decision_id = v_dec_id,
        selected_option_id = CASE
          WHEN v_sel_opt IS NOT NULL AND EXISTS (SELECT 1 FROM decision_options o WHERE o.id = v_sel_opt)
          THEN v_sel_opt
          ELSE NULL
        END,
        p25_status = CASE
          WHEN (v_p25->>'status') IN ('Ej prövad', 'Godkänd', 'Återremitterad') THEN (v_p25->>'status')
          ELSE 'Ej prövad'
        END,
        p25_reviewer_person_id = CASE
          WHEN NULLIF(v_p25->>'reviewerPersonId', '') IS NOT NULL
            AND EXISTS (SELECT 1 FROM persons p WHERE p.id = v_p25->>'reviewerPersonId')
          THEN v_p25->>'reviewerPersonId'
          ELSE NULL
        END,
        p25_reviewer_name = NULLIF(v_p25->>'reviewerName', ''),
        p25_decided_at = CASE
          WHEN NULLIF(v_p25->>'decidedAt', '') IS NOT NULL THEN (v_p25->>'decidedAt')::timestamptz
          ELSE NULL
        END,
        p25_comment = NULLIF(v_p25->>'comment', '')
      WHERE id = v_init.id;

      IF jsonb_typeof(v_payload->'scopeAnchorIds') = 'array' THEN
        v_idx := 0;
        FOR v_anchor_id IN
          SELECT jsonb_array_elements_text(v_payload->'scopeAnchorIds')
        LOOP
          SELECT object_type INTO v_anchor_type
          FROM ea_objects
          WHERE id = v_anchor_id
            AND object_type IN ('Formaga', 'Information', 'Process', 'Produktomrade');

          IF v_anchor_type IS NOT NULL THEN
            INSERT INTO initiative_scope_anchors (initiative_id, anchor_id, anchor_type, sort_order)
            VALUES (v_init.id, v_anchor_id, v_anchor_type, v_idx)
            ON CONFLICT (initiative_id, anchor_id) DO NOTHING;
          END IF;
          v_idx := v_idx + 1;
        END LOOP;
      END IF;

      IF jsonb_typeof(v_payload->'roles') = 'array' THEN
        v_idx := 0;
        FOR v_role IN
          SELECT value FROM jsonb_array_elements(v_payload->'roles')
        LOOP
          IF EXISTS (SELECT 1 FROM persons p WHERE p.id = COALESCE(v_role->>'personId', '')) THEN
            INSERT INTO initiative_roles (
              id, initiative_id, person_id, person_name, role, conflict_declared, conflict_note, sort_order
            )
            VALUES (
              COALESCE(NULLIF(v_role->>'id', ''), v_init.id || '-role-' || v_idx::text),
              v_init.id,
              v_role->>'personId',
              COALESCE(v_role->>'personName', ''),
              COALESCE(v_role->>'role', 'Initiativägare'),
              COALESCE((v_role->>'conflictDeclared')::boolean, FALSE),
              NULLIF(v_role->>'conflictNote', ''),
              v_idx
            )
            ON CONFLICT (id) DO NOTHING;
          END IF;
          v_idx := v_idx + 1;
        END LOOP;
      END IF;

      IF jsonb_typeof(v_payload->'selectedLibraryReqIds') = 'array' THEN
        v_idx := 0;
        FOR v_req_id IN
          SELECT jsonb_array_elements_text(v_payload->'selectedLibraryReqIds')
        LOOP
          INSERT INTO initiative_library_selections (initiative_id, req_id, sort_order)
          VALUES (v_init.id, v_req_id, v_idx)
          ON CONFLICT (initiative_id, req_id) DO NOTHING;
          v_idx := v_idx + 1;
        END LOOP;
      END IF;

      IF jsonb_typeof(v_payload->'frozenBaselines') = 'array' THEN
        FOR v_bl IN
          SELECT value FROM jsonb_array_elements(v_payload->'frozenBaselines')
        LOOP
          v_bl_id := v_init.id || '-bl-' || COALESCE(v_bl->>'baselineVersion', '1');
          INSERT INTO frozen_requirement_baselines (
            id, initiative_id, baseline_version, frozen_at, frozen_by, delivery_form, library_version_number, sha256_hash
          )
          VALUES (
            v_bl_id,
            v_init.id,
            COALESCE((v_bl->>'baselineVersion')::integer, 1),
            COALESCE(NULLIF(v_bl->>'frozenAt', '')::timestamptz, NOW()),
            COALESCE(v_bl->>'frozenBy', 'System'),
            COALESCE(v_bl->>'deliveryForm', 'SaaS'),
            COALESCE((v_bl->>'libraryVersionNumber')::integer, 1),
            COALESCE(v_bl->>'sha256Hash', '')
          )
          ON CONFLICT (id) DO NOTHING;

          IF jsonb_typeof(v_bl->'items') = 'array' THEN
            v_item_idx := 0;
            FOR v_item IN
              SELECT value FROM jsonb_array_elements(v_bl->'items')
            LOOP
              INSERT INTO frozen_baseline_items (
                baseline_id, sort_order, req_id, source_type, area, title, requirement_text, must_or_should, rationale_or_origin
              )
              VALUES (
                v_bl_id,
                v_item_idx,
                COALESCE(v_item->>'reqId', ''),
                COALESCE(v_item->>'sourceType', 'Bibliotek'),
                COALESCE(v_item->>'area', ''),
                COALESCE(v_item->>'title', ''),
                COALESCE(v_item->>'requirementText', ''),
                CASE
                  WHEN (v_item->>'mustOrShould') IN ('Skall', 'Bör', 'Redogör') THEN (v_item->>'mustOrShould')
                  ELSE 'Skall'
                END,
                COALESCE(v_item->>'rationaleOrOrigin', '')
              )
              ON CONFLICT (baseline_id, sort_order) DO NOTHING;
              v_item_idx := v_item_idx + 1;
            END LOOP;
          END IF;
        END LOOP;
      END IF;
    END LOOP;
  END IF;

  IF v_has_imp_payload THEN
    DELETE FROM initiative_impacts imp
    WHERE NOT EXISTS (
      SELECT 1 FROM ea_objects o WHERE o.id = imp.object_id AND o.object_type = imp.object_type
    );

    v_idx := 0;
    FOR v_imp IN
      SELECT id, initiative_id, change_type, payload FROM initiative_impacts ORDER BY initiative_id, id
    LOOP
      v_imp_payload := COALESCE(v_imp.payload, '{}'::jsonb);

      v_norm_change := CASE v_imp.change_type
        WHEN 'Add' THEN 'Införs'
        WHEN 'New' THEN 'Införs'
        WHEN 'Modify' THEN 'Förändras'
        WHEN 'Change' THEN 'Förändras'
        WHEN 'Retire' THEN 'Avvecklas'
        WHEN 'Decommission' THEN 'Avvecklas'
        WHEN 'TakeOver' THEN 'Tar över'
        WHEN 'Unchanged' THEN 'Ej påverkad'
        ELSE v_imp.change_type
      END;

      v_replaces_id := NULLIF(v_imp_payload->>'replacesObjectId', '');
      IF v_replaces_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM ea_objects o WHERE o.id = v_replaces_id) THEN
        v_replaces_id := NULL;
      END IF;

      v_info_id := NULLIF(v_imp_payload->>'informationId', '');
      IF v_info_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM information_assets ia WHERE ia.id = v_info_id) THEN
        v_info_id := NULL;
      END IF;

      v_primary_opt := NULLIF(v_imp_payload->>'optionId', '');
      IF v_primary_opt IS NULL AND jsonb_typeof(v_imp_payload->'optionIds') = 'array' AND jsonb_array_length(v_imp_payload->'optionIds') > 0 THEN
        v_primary_opt := NULLIF(v_imp_payload->'optionIds'->>0, '');
      END IF;
      IF v_primary_opt IS NOT NULL AND NOT EXISTS (SELECT 1 FROM decision_options o WHERE o.id = v_primary_opt) THEN
        v_primary_opt := NULL;
      END IF;

      UPDATE initiative_impacts
      SET
        change_type = v_norm_change,
        option_id = v_primary_opt,
        replaces_object_id = v_replaces_id,
        has_mastership_change = (v_info_id IS NOT NULL AND COALESCE((v_imp_payload->>'hasMastershipChange')::boolean, TRUE)),
        information_id = v_info_id,
        rationale = NULLIF(v_imp_payload->>'rationale', ''),
        sort_order = v_idx
      WHERE id = v_imp.id;

      IF jsonb_typeof(v_imp_payload->'changeCategories') = 'array' THEN
        v_item_idx := 0;
        FOR v_cat IN
          SELECT jsonb_array_elements_text(v_imp_payload->'changeCategories')
        LOOP
          IF v_cat IN ('Nybyggnation', 'Konfiguration', 'Integration', 'Datamigrering', 'Licensavveckling', 'Kontraktsändring', 'Masterskap') THEN
            INSERT INTO initiative_impact_categories (impact_id, category, sort_order)
            VALUES (v_imp.id, v_cat, v_item_idx)
            ON CONFLICT (impact_id, category) DO NOTHING;
            v_item_idx := v_item_idx + 1;
          END IF;
        END LOOP;
      END IF;

      IF jsonb_typeof(v_imp_payload->'optionIds') = 'array' THEN
        v_item_idx := 0;
        FOR v_opt_ref IN
          SELECT jsonb_array_elements_text(v_imp_payload->'optionIds')
        LOOP
          IF EXISTS (SELECT 1 FROM decision_options o WHERE o.id = v_opt_ref) THEN
            INSERT INTO initiative_impact_options (impact_id, option_id, sort_order)
            VALUES (v_imp.id, v_opt_ref, v_item_idx)
            ON CONFLICT (impact_id, option_id) DO NOTHING;
            v_item_idx := v_item_idx + 1;
          END IF;
        END LOOP;
      END IF;

      v_idx := v_idx + 1;
    END LOOP;
  END IF;
END $$;

ALTER TABLE initiatives DROP COLUMN IF EXISTS payload;
ALTER TABLE initiative_impacts DROP COLUMN IF EXISTS payload;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'initiatives_status_chk' AND conrelid = 'initiatives'::regclass
  ) THEN
    ALTER TABLE initiatives
      ADD CONSTRAINT initiatives_status_chk
      CHECK (status IN ('Idé', 'Utredning', 'Beslutad', 'Pågående', 'Genomförd', 'Avbruten'));
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'initiatives_p25_status_chk' AND conrelid = 'initiatives'::regclass
  ) THEN
    ALTER TABLE initiatives
      ADD CONSTRAINT initiatives_p25_status_chk
      CHECK (p25_status IN ('Ej prövad', 'Godkänd', 'Återremitterad'));
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'initiatives_no_self_parent_chk' AND conrelid = 'initiatives'::regclass
  ) THEN
    ALTER TABLE initiatives
      ADD CONSTRAINT initiatives_no_self_parent_chk
      CHECK (parent_initiative_id IS NULL OR parent_initiative_id <> id);
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'initiatives_parent_fkey' AND conrelid = 'initiatives'::regclass
  ) THEN
    ALTER TABLE initiatives
      ADD CONSTRAINT initiatives_parent_fkey
      FOREIGN KEY (parent_initiative_id) REFERENCES initiatives(id) ON DELETE RESTRICT;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'initiatives_owner_team_fkey' AND conrelid = 'initiatives'::regclass
  ) THEN
    ALTER TABLE initiatives
      ADD CONSTRAINT initiatives_owner_team_fkey
      FOREIGN KEY (owner_team_id) REFERENCES teams(id) ON DELETE SET NULL DEFERRABLE INITIALLY DEFERRED;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'initiatives_primary_decision_fkey' AND conrelid = 'initiatives'::regclass
  ) THEN
    ALTER TABLE initiatives
      ADD CONSTRAINT initiatives_primary_decision_fkey
      FOREIGN KEY (primary_decision_id) REFERENCES decisions(id) ON DELETE SET NULL DEFERRABLE INITIALLY DEFERRED;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'initiatives_selected_option_fkey' AND conrelid = 'initiatives'::regclass
  ) THEN
    ALTER TABLE initiatives
      ADD CONSTRAINT initiatives_selected_option_fkey
      FOREIGN KEY (selected_option_id) REFERENCES decision_options(id) ON DELETE SET NULL DEFERRABLE INITIALLY DEFERRED;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'initiatives_p25_reviewer_fkey' AND conrelid = 'initiatives'::regclass
  ) THEN
    ALTER TABLE initiatives
      ADD CONSTRAINT initiatives_p25_reviewer_fkey
      FOREIGN KEY (p25_reviewer_person_id) REFERENCES persons(id) ON DELETE SET NULL DEFERRABLE INITIALLY DEFERRED;
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'chk_initiative_impacts_change_type'
      AND conrelid = 'initiative_impacts'::regclass
  ) THEN
    ALTER TABLE initiative_impacts
      ADD CONSTRAINT chk_initiative_impacts_change_type
      CHECK (change_type IN ('Införs', 'Förändras', 'Avvecklas', 'Tar över', 'Ej påverkad'));
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'fk_initiative_impacts_object'
      AND conrelid = 'initiative_impacts'::regclass
  ) THEN
    ALTER TABLE initiative_impacts
      ADD CONSTRAINT fk_initiative_impacts_object
      FOREIGN KEY (object_id, object_type)
      REFERENCES ea_objects(id, object_type)
      ON DELETE CASCADE;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'chk_initiative_impacts_mastership'
      AND conrelid = 'initiative_impacts'::regclass
  ) THEN
    ALTER TABLE initiative_impacts
      ADD CONSTRAINT chk_initiative_impacts_mastership
      CHECK (NOT has_mastership_change OR information_id IS NOT NULL);
  END IF;
END $$;

-- --------------------------------------------------------------------------
-- 4. Kravkatalog (requirement_library_versions & library_requirements) + custom_requirements
-- --------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS requirement_library_versions (
  version_number INTEGER PRIMARY KEY,
  version_label TEXT NOT NULL,
  published_at TIMESTAMPTZ NOT NULL,
  published_by TEXT NOT NULL,
  change_summary TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS library_requirements (
  version_number INTEGER NOT NULL REFERENCES requirement_library_versions(version_number) ON DELETE CASCADE,
  req_id TEXT NOT NULL,
  area TEXT NOT NULL,
  title TEXT NOT NULL,
  requirement_text TEXT NOT NULL,
  must_or_should TEXT NOT NULL CHECK (must_or_should IN ('Skall', 'Bör', 'Redogör')),
  weight SMALLINT CHECK (weight IS NULL OR weight BETWEEN 1 AND 5),
  plan_dependency TEXT CHECK (plan_dependency IS NULL OR plan_dependency IN ('Included', 'AddOn', 'Unknown')),
  previous_req_id TEXT,
  delivery_forms TEXT[] NOT NULL DEFAULT '{}'::text[],
  equivalents TEXT[] NOT NULL DEFAULT '{}'::text[],
  ai_screenable BOOLEAN NOT NULL DEFAULT TRUE,
  verification_evidence TEXT NOT NULL DEFAULT '',
  ai_prompt_hint TEXT NOT NULL DEFAULT '',
  disqualifying_if_missing BOOLEAN NOT NULL DEFAULT FALSE,
  sort_order INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (version_number, req_id)
);

DO $$
DECLARE
  v_lib RECORD;
  v_req JSONB;
  v_idx INTEGER;
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.tables
    WHERE table_schema = current_schema()
      AND table_name = 'requirement_libraries'
  ) THEN
    FOR v_lib IN
      SELECT version_number, version_label, published_at, published_by, change_summary, requirements
      FROM requirement_libraries
    LOOP
      INSERT INTO requirement_library_versions (
        version_number, version_label, published_at, published_by, change_summary
      )
      VALUES (
        v_lib.version_number,
        v_lib.version_label,
        v_lib.published_at,
        v_lib.published_by,
        v_lib.change_summary
      )
      ON CONFLICT (version_number) DO UPDATE SET
        version_label = EXCLUDED.version_label,
        published_at = EXCLUDED.published_at,
        published_by = EXCLUDED.published_by,
        change_summary = EXCLUDED.change_summary;

      IF jsonb_typeof(v_lib.requirements) = 'array' THEN
        v_idx := 0;
        FOR v_req IN
          SELECT value FROM jsonb_array_elements(v_lib.requirements)
        LOOP
          INSERT INTO library_requirements (
            version_number, req_id, area, title, requirement_text, must_or_should,
            weight, plan_dependency, previous_req_id, delivery_forms, equivalents,
            ai_screenable, verification_evidence, ai_prompt_hint, disqualifying_if_missing, sort_order
          )
          VALUES (
            v_lib.version_number,
            v_req->>'id',
            COALESCE(v_req->>'area', ''),
            COALESCE(v_req->>'title', ''),
            COALESCE(v_req->>'requirementText', ''),
            CASE
              WHEN (v_req->>'mustOrShould') IN ('Skall', 'Bör', 'Redogör') THEN (v_req->>'mustOrShould')
              ELSE 'Skall'
            END,
            CASE WHEN NULLIF(v_req->>'weight', '') IS NOT NULL THEN (v_req->>'weight')::smallint ELSE NULL END,
            NULLIF(v_req->>'planDependency', ''),
            NULLIF(v_req->>'previousReqId', ''),
            COALESCE(
              ARRAY(
                SELECT jsonb_array_elements_text(
                  COALESCE(v_req->'deliveryForms', v_req->'leveransformer', '[]'::jsonb)
                )
              ),
              '{}'::text[]
            ),
            COALESCE(
              ARRAY(
                SELECT jsonb_array_elements_text(
                  COALESCE(v_req->'equivalents', v_req->'motsvarigheter', '[]'::jsonb)
                )
              ),
              '{}'::text[]
            ),
            COALESCE((v_req->>'aiScreenable')::boolean, TRUE),
            COALESCE(v_req->>'verificationEvidence', ''),
            COALESCE(v_req->>'aiPromptHint', ''),
            COALESCE((v_req->>'disqualifyingIfMissing')::boolean, FALSE),
            v_idx
          )
          ON CONFLICT (version_number, req_id) DO NOTHING;
          v_idx := v_idx + 1;
        END LOOP;
      END IF;
    END LOOP;

    DROP TABLE requirement_libraries;
  END IF;
END $$;

ALTER TABLE custom_requirements
  ADD COLUMN IF NOT EXISTS status TEXT NOT NULL DEFAULT 'Local',
  ADD COLUMN IF NOT EXISTS catalog_req_id TEXT,
  ADD COLUMN IF NOT EXISTS weight SMALLINT,
  ADD COLUMN IF NOT EXISTS plan_dependency TEXT;

UPDATE custom_requirements
SET initiative_id = NULL
WHERE initiative_id IS NOT NULL
  AND NOT EXISTS (SELECT 1 FROM initiatives i WHERE i.id = custom_requirements.initiative_id);

DO $$
DECLARE
  v_con TEXT;
  v_forms_type TEXT;
BEGIN
  FOR v_con IN
    SELECT c.conname
    FROM pg_constraint c
    JOIN pg_class t ON t.oid = c.conrelid
    WHERE t.oid = 'custom_requirements'::regclass
      AND c.contype = 'c'
      AND pg_get_constraintdef(c.oid) LIKE '%must_or_should%'
  LOOP
    EXECUTE format('ALTER TABLE custom_requirements DROP CONSTRAINT %I', v_con);
  END LOOP;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'chk_custom_requirements_sharpness' AND conrelid = 'custom_requirements'::regclass
  ) THEN
    ALTER TABLE custom_requirements
      ADD CONSTRAINT chk_custom_requirements_sharpness
      CHECK (must_or_should IN ('Skall', 'Bör', 'Redogör'));
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'chk_custom_requirements_status' AND conrelid = 'custom_requirements'::regclass
  ) THEN
    ALTER TABLE custom_requirements
      ADD CONSTRAINT chk_custom_requirements_status
      CHECK (status IN ('Local', 'Proposed', 'InCatalog', 'Retired'));
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'chk_custom_requirements_weight' AND conrelid = 'custom_requirements'::regclass
  ) THEN
    ALTER TABLE custom_requirements
      ADD CONSTRAINT chk_custom_requirements_weight
      CHECK (weight IS NULL OR weight BETWEEN 1 AND 5);
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'chk_custom_requirements_plan_dep' AND conrelid = 'custom_requirements'::regclass
  ) THEN
    ALTER TABLE custom_requirements
      ADD CONSTRAINT chk_custom_requirements_plan_dep
      CHECK (plan_dependency IS NULL OR plan_dependency IN ('Included', 'AddOn', 'Unknown'));
  END IF;

  SELECT data_type INTO v_forms_type
  FROM information_schema.columns
  WHERE table_schema = current_schema()
    AND table_name = 'custom_requirements'
    AND column_name = 'delivery_forms';

  IF v_forms_type = 'jsonb' THEN
    ALTER TABLE custom_requirements
      ADD COLUMN IF NOT EXISTS delivery_forms_arr TEXT[] NOT NULL DEFAULT '{}'::text[];

    UPDATE custom_requirements
    SET delivery_forms_arr = CASE
      WHEN jsonb_typeof(delivery_forms) = 'array'
        THEN COALESCE(ARRAY(SELECT jsonb_array_elements_text(delivery_forms)), '{}'::text[])
      ELSE '{}'::text[]
    END;

    ALTER TABLE custom_requirements DROP COLUMN delivery_forms;
    ALTER TABLE custom_requirements RENAME COLUMN delivery_forms_arr TO delivery_forms;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'fk_custom_requirements_initiative' AND conrelid = 'custom_requirements'::regclass
  ) THEN
    ALTER TABLE custom_requirements
      ADD CONSTRAINT fk_custom_requirements_initiative
      FOREIGN KEY (initiative_id) REFERENCES initiatives(id) ON DELETE SET NULL DEFERRABLE INITIALLY DEFERRED;
  END IF;
END $$;

-- --------------------------------------------------------------------------
-- 5. Upphandling & Prövning (procurements + 5 barntabeller)
-- --------------------------------------------------------------------------
ALTER TABLE procurements
  ADD COLUMN IF NOT EXISTS description TEXT NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS created_by TEXT NOT NULL DEFAULT 'System',
  ADD COLUMN IF NOT EXISTS stayed_at_version_before INTEGER,
  ADD COLUMN IF NOT EXISTS version_decision_rationale TEXT,
  ADD COLUMN IF NOT EXISTS frozen_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS frozen_by TEXT,
  ADD COLUMN IF NOT EXISTS reviewed_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS reviewed_by TEXT,
  ADD COLUMN IF NOT EXISTS go_no_go_decision_id TEXT,
  ADD COLUMN IF NOT EXISTS val_decision_id TEXT;

DELETE FROM procurements p
WHERE NOT EXISTS (SELECT 1 FROM initiatives i WHERE i.id = p.initiative_id);

CREATE TABLE IF NOT EXISTS procurement_scope_impacts (
  procurement_id TEXT NOT NULL REFERENCES procurements(id) ON DELETE CASCADE,
  impact_id TEXT NOT NULL,
  sort_order INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (procurement_id, impact_id)
);

CREATE TABLE IF NOT EXISTS procurement_scope_capabilities (
  procurement_id TEXT NOT NULL REFERENCES procurements(id) ON DELETE CASCADE,
  capability_id TEXT NOT NULL,
  sort_order INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (procurement_id, capability_id)
);

CREATE TABLE IF NOT EXISTS procurement_requirements (
  id TEXT PRIMARY KEY,
  procurement_id TEXT NOT NULL REFERENCES procurements(id) ON DELETE CASCADE,
  sort_order INTEGER NOT NULL DEFAULT 0,
  source TEXT NOT NULL CHECK (source IN ('Bibliotek', 'Härledd', 'Manuell')),
  req_key TEXT,
  title TEXT NOT NULL,
  sheet TEXT NOT NULL,
  area TEXT NOT NULL,
  requirement_text TEXT NOT NULL,
  catalog_typ TEXT CHECK (catalog_typ IS NULL OR catalog_typ IN ('Skall', 'Bör', 'Redogör')),
  typ TEXT NOT NULL CHECK (typ IN ('Skall', 'Bör', 'Redogör')),
  typ_changed BOOLEAN NOT NULL DEFAULT FALSE,
  typ_motivering TEXT,
  comment_text TEXT,
  is_driver BOOLEAN NOT NULL DEFAULT FALSE,
  acceptance_criterion TEXT
);

CREATE INDEX IF NOT EXISTS idx_procurement_requirements_proc
  ON procurement_requirements (procurement_id, sort_order ASC, id ASC);

CREATE TABLE IF NOT EXISTS procurement_reviewed_objects (
  procurement_id TEXT NOT NULL REFERENCES procurements(id) ON DELETE CASCADE,
  object_id TEXT NOT NULL,
  object_name TEXT NOT NULL,
  object_type TEXT NOT NULL,
  trigger_reason TEXT NOT NULL,
  added_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  sort_order INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (procurement_id, object_id),
  FOREIGN KEY (object_id, object_type) REFERENCES ea_objects(id, object_type) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS procurement_events (
  id TEXT PRIMARY KEY,
  procurement_id TEXT NOT NULL REFERENCES procurements(id) ON DELETE CASCADE,
  sort_order INTEGER NOT NULL DEFAULT 0,
  event_at TIMESTAMPTZ NOT NULL,
  event_name TEXT NOT NULL,
  actor TEXT NOT NULL,
  source TEXT NOT NULL,
  comment_text TEXT
);

DO $$
DECLARE
  v_has_payload BOOLEAN;
  v_proc RECORD;
  v_payload JSONB;
  v_gate JSONB;
  v_gate_id TEXT;
  v_gng_id TEXT;
  v_val_id TEXT;
  v_opt JSONB;
  v_req JSONB;
  v_rev JSONB;
  v_evt JSONB;
  v_str TEXT;
  v_idx INTEGER;
  v_sel_opt TEXT;
  v_tgt_type TEXT;
BEGIN
  SELECT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = current_schema()
      AND table_name = 'procurements'
      AND column_name = 'payload'
  ) INTO v_has_payload;

  IF NOT v_has_payload THEN
    RETURN;
  END IF;

  FOR v_proc IN
    SELECT id, title, payload, created_at, updated_at FROM procurements
  LOOP
    v_payload := COALESCE(v_proc.payload, '{}'::jsonb);

    -- Migrera Go/No-Go och Val-beslut till decisions + decision_options
    v_gng_id := NULL;
    IF jsonb_typeof(v_payload->'goNoGoDecision') = 'object' THEN
      v_gate := v_payload->'goNoGoDecision';
      v_gate_id := COALESCE(NULLIF(v_gate->>'id', ''), 'dec-gng-' || v_proc.id);
      v_gng_id := v_gate_id;
      v_sel_opt := NULLIF(v_gate->>'selectedOptionId', '');

      INSERT INTO decisions (
        id, title, question, decision_scope, status, decided_by, decided_at, created_at, updated_at
      )
      VALUES (
        v_gate_id,
        COALESCE(v_gate->>'title', 'Go/No-Go'),
        '',
        'ProcurementGoNoGo',
        CASE
          WHEN (v_gate->>'status') IN ('Utredning', 'Beslutat', 'Avbrutet') THEN (v_gate->>'status')
          ELSE 'Utredning'
        END,
        NULLIF(v_gate->>'decidedBy', ''),
        CASE WHEN NULLIF(v_gate->>'decidedAt', '') IS NOT NULL THEN (v_gate->>'decidedAt')::timestamptz ELSE NULL END,
        v_proc.created_at,
        v_proc.updated_at
      )
      ON CONFLICT (id) DO UPDATE SET
        title = EXCLUDED.title,
        status = EXCLUDED.status,
        decided_by = EXCLUDED.decided_by,
        decided_at = EXCLUDED.decided_at;

      IF jsonb_typeof(v_gate->'options') = 'array' THEN
        v_idx := 0;
        FOR v_opt IN
          SELECT value FROM jsonb_array_elements(v_gate->'options')
        LOOP
          INSERT INTO decision_options (
            id, decision_id, name, delivery_form, target_object_id, vendor_id,
            is_recommended, is_approved, conflict_affected, is_reference, sort_order
          )
          VALUES (
            v_opt->>'id',
            v_gate_id,
            COALESCE(v_opt->>'name', ''),
            CASE
              WHEN (v_opt->>'deliveryForm') IN ('SaaS', 'Egen drift', 'On-prem') THEN (v_opt->>'deliveryForm')
              ELSE NULL
            END,
            CASE
              WHEN NULLIF(v_opt->>'targetObjectId', '') IS NOT NULL
                AND EXISTS (SELECT 1 FROM ea_objects o WHERE o.id = v_opt->>'targetObjectId')
              THEN v_opt->>'targetObjectId'
              ELSE NULL
            END,
            CASE
              WHEN NULLIF(v_opt->>'vendorId', '') IS NOT NULL
                AND EXISTS (SELECT 1 FROM vendors v WHERE v.id = v_opt->>'vendorId')
              THEN v_opt->>'vendorId'
              ELSE NULL
            END,
            COALESCE((v_opt->>'isRecommended')::boolean, FALSE),
            (v_sel_opt IS NOT NULL AND v_sel_opt = (v_opt->>'id')),
            COALESCE((v_opt->>'conflictAffected')::boolean, FALSE),
            COALESCE((v_opt->>'isReference')::boolean, FALSE),
            v_idx
          )
          ON CONFLICT (id) DO NOTHING;
          v_idx := v_idx + 1;
        END LOOP;
      END IF;

      IF v_sel_opt IS NOT NULL AND EXISTS (SELECT 1 FROM decision_options o WHERE o.id = v_sel_opt) THEN
        UPDATE decisions SET decided_option_id = v_sel_opt WHERE id = v_gate_id;
      END IF;
    END IF;

    v_val_id := NULL;
    IF jsonb_typeof(v_payload->'valDecision') = 'object' THEN
      v_gate := v_payload->'valDecision';
      v_gate_id := COALESCE(NULLIF(v_gate->>'id', ''), 'dec-val-' || v_proc.id);
      v_val_id := v_gate_id;
      v_sel_opt := NULLIF(v_gate->>'selectedOptionId', '');

      INSERT INTO decisions (
        id, title, question, decision_scope, status, decided_by, decided_at, created_at, updated_at
      )
      VALUES (
        v_gate_id,
        COALESCE(v_gate->>'title', 'Val'),
        '',
        'ProcurementSelection',
        CASE
          WHEN (v_gate->>'status') IN ('Utredning', 'Beslutat', 'Avbrutet') THEN (v_gate->>'status')
          ELSE 'Utredning'
        END,
        NULLIF(v_gate->>'decidedBy', ''),
        CASE WHEN NULLIF(v_gate->>'decidedAt', '') IS NOT NULL THEN (v_gate->>'decidedAt')::timestamptz ELSE NULL END,
        v_proc.created_at,
        v_proc.updated_at
      )
      ON CONFLICT (id) DO UPDATE SET
        title = EXCLUDED.title,
        status = EXCLUDED.status,
        decided_by = EXCLUDED.decided_by,
        decided_at = EXCLUDED.decided_at;

      IF jsonb_typeof(v_gate->'options') = 'array' THEN
        v_idx := 0;
        FOR v_opt IN
          SELECT value FROM jsonb_array_elements(v_gate->'options')
        LOOP
          INSERT INTO decision_options (
            id, decision_id, name, delivery_form, target_object_id, vendor_id,
            is_recommended, is_approved, conflict_affected, is_reference, sort_order
          )
          VALUES (
            v_opt->>'id',
            v_gate_id,
            COALESCE(v_opt->>'name', ''),
            CASE
              WHEN (v_opt->>'deliveryForm') IN ('SaaS', 'Egen drift', 'On-prem') THEN (v_opt->>'deliveryForm')
              ELSE NULL
            END,
            CASE
              WHEN NULLIF(v_opt->>'targetObjectId', '') IS NOT NULL
                AND EXISTS (SELECT 1 FROM ea_objects o WHERE o.id = v_opt->>'targetObjectId')
              THEN v_opt->>'targetObjectId'
              ELSE NULL
            END,
            CASE
              WHEN NULLIF(v_opt->>'vendorId', '') IS NOT NULL
                AND EXISTS (SELECT 1 FROM vendors v WHERE v.id = v_opt->>'vendorId')
              THEN v_opt->>'vendorId'
              ELSE NULL
            END,
            COALESCE((v_opt->>'isRecommended')::boolean, FALSE),
            (v_sel_opt IS NOT NULL AND v_sel_opt = (v_opt->>'id')),
            COALESCE((v_opt->>'conflictAffected')::boolean, FALSE),
            COALESCE((v_opt->>'isReference')::boolean, FALSE),
            v_idx
          )
          ON CONFLICT (id) DO NOTHING;

          IF NULLIF(v_opt->>'targetObjectId', '') IS NOT NULL THEN
            SELECT object_type INTO v_tgt_type FROM ea_objects WHERE id = v_opt->>'targetObjectId';
            IF v_tgt_type IS NOT NULL THEN
              INSERT INTO decision_option_objects (option_id, object_id, object_type, sort_order)
              VALUES (v_opt->>'id', v_opt->>'targetObjectId', v_tgt_type, 0)
              ON CONFLICT (option_id, object_id) DO NOTHING;
            END IF;
          END IF;

          v_idx := v_idx + 1;
        END LOOP;
      END IF;

      IF v_sel_opt IS NOT NULL AND EXISTS (SELECT 1 FROM decision_options o WHERE o.id = v_sel_opt) THEN
        UPDATE decisions SET decided_option_id = v_sel_opt WHERE id = v_gate_id;
      END IF;
    END IF;

    -- Fallback om äldre payload saknade GoNoGo / Val-objekt
    IF v_gng_id IS NULL THEN
      v_gng_id := 'dec-gng-' || v_proc.id;
      INSERT INTO decisions (id, title, question, decision_scope, status, created_at, updated_at)
      VALUES (v_gng_id, 'Go/No-Go', '', 'ProcurementGoNoGo', 'Utredning', v_proc.created_at, v_proc.updated_at)
      ON CONFLICT (id) DO NOTHING;
    END IF;
    IF v_val_id IS NULL THEN
      v_val_id := 'dec-val-' || v_proc.id;
      INSERT INTO decisions (id, title, question, decision_scope, status, created_at, updated_at)
      VALUES (v_val_id, 'Val', '', 'ProcurementSelection', 'Utredning', v_proc.created_at, v_proc.updated_at)
      ON CONFLICT (id) DO NOTHING;
    END IF;

    UPDATE procurements
    SET
      description = COALESCE(v_payload->>'description', ''),
      created_by = COALESCE(NULLIF(v_payload->>'createdBy', ''), 'System'),
      created_at = CASE
        WHEN NULLIF(v_payload->>'createdAt', '') IS NOT NULL THEN (v_payload->>'createdAt')::timestamptz
        ELSE created_at
      END,
      stayed_at_version_before = CASE
        WHEN (v_payload->>'stayedAtVersionBefore') IS NOT NULL THEN (v_payload->>'stayedAtVersionBefore')::integer
        ELSE NULL
      END,
      version_decision_rationale = NULLIF(v_payload->>'versionDecisionRationale', ''),
      frozen_at = CASE
        WHEN NULLIF(v_payload->>'frozenAt', '') IS NOT NULL THEN (v_payload->>'frozenAt')::timestamptz
        ELSE NULL
      END,
      frozen_by = NULLIF(v_payload->>'frozenBy', ''),
      reviewed_at = CASE
        WHEN NULLIF(v_payload->>'reviewedAt', '') IS NOT NULL THEN (v_payload->>'reviewedAt')::timestamptz
        ELSE NULL
      END,
      reviewed_by = NULLIF(v_payload->>'reviewedBy', ''),
      go_no_go_decision_id = v_gng_id,
      val_decision_id = v_val_id
    WHERE id = v_proc.id;

    IF jsonb_typeof(v_payload->'selectedImpactIds') = 'array' THEN
      v_idx := 0;
      FOR v_str IN SELECT jsonb_array_elements_text(v_payload->'selectedImpactIds') LOOP
        INSERT INTO procurement_scope_impacts (procurement_id, impact_id, sort_order)
        VALUES (v_proc.id, v_str, v_idx)
        ON CONFLICT (procurement_id, impact_id) DO NOTHING;
        v_idx := v_idx + 1;
      END LOOP;
    END IF;

    IF jsonb_typeof(v_payload->'selectedCapabilityIds') = 'array' THEN
      v_idx := 0;
      FOR v_str IN SELECT jsonb_array_elements_text(v_payload->'selectedCapabilityIds') LOOP
        INSERT INTO procurement_scope_capabilities (procurement_id, capability_id, sort_order)
        VALUES (v_proc.id, v_str, v_idx)
        ON CONFLICT (procurement_id, capability_id) DO NOTHING;
        v_idx := v_idx + 1;
      END LOOP;
    END IF;

    IF jsonb_typeof(v_payload->'requirements') = 'array' THEN
      v_idx := 0;
      FOR v_req IN SELECT value FROM jsonb_array_elements(v_payload->'requirements') LOOP
        INSERT INTO procurement_requirements (
          id, procurement_id, sort_order, source, req_key, title, sheet, area, requirement_text,
          catalog_typ, typ, typ_changed, typ_motivering, comment_text, is_driver, acceptance_criterion
        )
        VALUES (
          COALESCE(NULLIF(v_req->>'id', ''), v_proc.id || '-req-' || v_idx::text),
          v_proc.id,
          v_idx,
          COALESCE(v_req->>'source', 'Manuell'),
          NULLIF(v_req->>'key', ''),
          COALESCE(v_req->>'title', ''),
          COALESCE(v_req->>'sheet', '1 Baskrav'),
          COALESCE(v_req->>'area', ''),
          COALESCE(v_req->>'requirementText', ''),
          COALESCE(NULLIF(v_req->>'catalogType', ''), NULLIF(v_req->>'catalogTyp', '')),
          COALESCE(NULLIF(v_req->>'requirementType', ''), NULLIF(v_req->>'typ', ''), 'Skall'),
          COALESCE((v_req->>'typeChanged')::boolean, (v_req->>'typChanged')::boolean, FALSE),
          COALESCE(NULLIF(v_req->>'typeOverrideRationale', ''), NULLIF(v_req->>'typMotivering', '')),
          NULLIF(v_req->>'comment', ''),
          COALESCE((v_req->>'isDriver')::boolean, FALSE),
          NULLIF(v_req->>'acceptanceCriterion', '')
        )
        ON CONFLICT (id) DO NOTHING;
        v_idx := v_idx + 1;
      END LOOP;
    END IF;

    IF jsonb_typeof(v_payload->'reviewedObjects') = 'array' THEN
      v_idx := 0;
      FOR v_rev IN SELECT value FROM jsonb_array_elements(v_payload->'reviewedObjects') LOOP
        IF EXISTS (
          SELECT 1 FROM ea_objects o
          WHERE o.id = COALESCE(v_rev->>'objectId', '')
            AND o.object_type = COALESCE(v_rev->>'objectType', '')
        ) THEN
          INSERT INTO procurement_reviewed_objects (
            procurement_id, object_id, object_name, object_type, trigger_reason, added_at, sort_order
          )
          VALUES (
            v_proc.id,
            v_rev->>'objectId',
            COALESCE(v_rev->>'objectName', ''),
            v_rev->>'objectType',
            COALESCE(v_rev->>'triggerReason', ''),
            COALESCE(NULLIF(v_rev->>'addedAt', '')::timestamptz, NOW()),
            v_idx
          )
          ON CONFLICT (procurement_id, object_id) DO NOTHING;
        END IF;
        v_idx := v_idx + 1;
      END LOOP;
    END IF;

    IF jsonb_typeof(v_payload->'events') = 'array' THEN
      v_idx := 0;
      FOR v_evt IN SELECT value FROM jsonb_array_elements(v_payload->'events') LOOP
        INSERT INTO procurement_events (
          id, procurement_id, sort_order, event_at, event_name, actor, source, comment_text
        )
        VALUES (
          v_proc.id || '-evt-' || v_idx::text,
          v_proc.id,
          v_idx,
          COALESCE(NULLIF(v_evt->>'timestamp', '')::timestamptz, NOW()),
          COALESCE(v_evt->>'event', ''),
          COALESCE(v_evt->>'actor', 'System'),
          COALESCE(v_evt->>'source', 'System'),
          NULLIF(v_evt->>'comment', '')
        )
        ON CONFLICT (id) DO NOTHING;
        v_idx := v_idx + 1;
      END LOOP;
    END IF;
  END LOOP;
END $$;

ALTER TABLE procurements DROP COLUMN IF EXISTS payload;

ALTER TABLE procurements
  ALTER COLUMN go_no_go_decision_id SET NOT NULL,
  ALTER COLUMN val_decision_id SET NOT NULL;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'chk_procurements_type' AND conrelid = 'procurements'::regclass
  ) THEN
    ALTER TABLE procurements
      ADD CONSTRAINT chk_procurements_type
      CHECK (type IN ('SaaS-upphandling', 'Intern prövning', 'Hybrid utvärdering'));
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'fk_procurements_initiative' AND conrelid = 'procurements'::regclass
  ) THEN
    ALTER TABLE procurements
      ADD CONSTRAINT fk_procurements_initiative
      FOREIGN KEY (initiative_id) REFERENCES initiatives(id) ON DELETE CASCADE;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'fk_procurements_gng_decision' AND conrelid = 'procurements'::regclass
  ) THEN
    ALTER TABLE procurements
      ADD CONSTRAINT fk_procurements_gng_decision
      FOREIGN KEY (go_no_go_decision_id) REFERENCES decisions(id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'fk_procurements_val_decision' AND conrelid = 'procurements'::regclass
  ) THEN
    ALTER TABLE procurements
      ADD CONSTRAINT fk_procurements_val_decision
      FOREIGN KEY (val_decision_id) REFERENCES decisions(id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;
  END IF;
END $$;

-- --------------------------------------------------------------------------
-- 6. Cellbedömningar (assessments + assessment_evidences) & market_soundings
-- --------------------------------------------------------------------------
ALTER TABLE assessments
  ADD COLUMN IF NOT EXISTS reviewed_object_id TEXT REFERENCES ea_objects(id) ON DELETE CASCADE,
  ADD COLUMN IF NOT EXISTS atgard TEXT CHECK (atgard IS NULL OR atgard IN ('RFI-fråga', 'Uteslutning')),
  ADD COLUMN IF NOT EXISTS motivering TEXT,
  ADD COLUMN IF NOT EXISTS bedomd_av TEXT,
  ADD COLUMN IF NOT EXISTS bedomd_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS bekraftad_av TEXT,
  ADD COLUMN IF NOT EXISTS bekraftad_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS nya_belagg_efter_bekraftelse INTEGER NOT NULL DEFAULT 0;

DO $$
DECLARE
  v_con TEXT;
BEGIN
  FOR v_con IN
    SELECT c.conname
    FROM pg_constraint c
    WHERE c.conrelid = 'assessments'::regclass
      AND c.contype = 'u'
  LOOP
    EXECUTE format('ALTER TABLE assessments DROP CONSTRAINT %I', v_con);
  END LOOP;
END $$;

ALTER TABLE assessments ALTER COLUMN decision_id DROP NOT NULL;
ALTER TABLE assessments ALTER COLUMN option_id DROP NOT NULL;

CREATE TABLE IF NOT EXISTS assessment_evidences (
  id TEXT PRIMARY KEY,
  assessment_id TEXT NOT NULL REFERENCES assessments(id) ON DELETE CASCADE,
  sort_order INTEGER NOT NULL DEFAULT 0,
  varde TEXT NOT NULL CHECK (varde IN ('Uppfyllt', 'Delvis', 'Ej uppfyllt', 'Okänt', 'Ej bedömt')),
  kalla TEXT NOT NULL,
  citat TEXT,
  url TEXT,
  datum TEXT,
  konfidens TEXT NOT NULL CHECK (konfidens IN ('Hög', 'Medel', 'Låg')),
  ursprung TEXT NOT NULL CHECK (
    ursprung IN ('Sondering', 'RFI', 'Demo', 'Befintligt avtal', 'Egen prövning', 'Självbedömning', 'EntraIngest')
  ),
  kallklass TEXT NOT NULL CHECK (kallklass IN ('Oberoende', 'Leverantörens', 'Egen')),
  registered_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_assessment_evidences_ass
  ON assessment_evidences (assessment_id, sort_order ASC, id ASC);

DO $$
DECLARE
  v_has_payload BOOLEAN;
  v_ass RECORD;
  v_payload JSONB;
  v_bel JSONB;
  v_idx INTEGER;
  v_opt_id TEXT;
  v_dec_id TEXT;
BEGIN
  SELECT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = current_schema()
      AND table_name = 'assessments'
      AND column_name = 'payload'
  ) INTO v_has_payload;

  IF NOT v_has_payload THEN
    RETURN;
  END IF;

  FOR v_ass IN
    SELECT id, decision_id, option_id, payload FROM assessments
  LOOP
    v_payload := COALESCE(v_ass.payload, '{}'::jsonb);

    v_dec_id := NULLIF(v_ass.decision_id, '');
    IF v_dec_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM decisions d WHERE d.id = v_dec_id) THEN
      v_dec_id := NULL;
    END IF;

    v_opt_id := NULLIF(v_ass.option_id, '');
    IF v_opt_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM decision_options o WHERE o.id = v_opt_id) THEN
      v_opt_id := NULL;
    END IF;

    UPDATE assessments
    SET
      decision_id = v_dec_id,
      option_id = v_opt_id,
      reviewed_object_id = CASE
        WHEN v_opt_id IS NULL
          AND NULLIF(v_payload->>'reviewedObjectId', '') IS NOT NULL
          AND EXISTS (SELECT 1 FROM ea_objects o WHERE o.id = v_payload->>'reviewedObjectId')
        THEN v_payload->>'reviewedObjectId'
        ELSE reviewed_object_id
      END,
      atgard = NULLIF(v_payload->>'atgard', ''),
      motivering = NULLIF(v_payload->>'motivering', ''),
      bedomd_av = NULLIF(v_payload->>'bedomdAv', ''),
      bedomd_at = CASE
        WHEN NULLIF(v_payload->>'bedomdAt', '') IS NOT NULL THEN (v_payload->>'bedomdAt')::timestamptz
        ELSE NULL
      END,
      bekraftad_av = NULLIF(v_payload->>'bekraftadAv', ''),
      bekraftad_at = CASE
        WHEN NULLIF(v_payload->>'bekraftadAt', '') IS NOT NULL THEN (v_payload->>'bekraftadAt')::timestamptz
        ELSE NULL
      END,
      nya_belagg_efter_bekraftelse = COALESCE((v_payload->>'nyaBelaggEfterBekraftelse')::integer, 0)
    WHERE id = v_ass.id;

    IF jsonb_typeof(v_payload->'belagg') = 'array' THEN
      v_idx := 0;
      FOR v_bel IN SELECT value FROM jsonb_array_elements(v_payload->'belagg') LOOP
        INSERT INTO assessment_evidences (
          id, assessment_id, sort_order, varde, kalla, citat, url, datum, konfidens, ursprung, kallklass, registered_at
        )
        VALUES (
          COALESCE(NULLIF(v_bel->>'id', ''), v_ass.id || '-bel-' || v_idx::text),
          v_ass.id,
          v_idx,
          COALESCE(v_bel->>'varde', 'Okänt'),
          COALESCE(v_bel->>'kalla', ''),
          NULLIF(v_bel->>'citat', ''),
          NULLIF(v_bel->>'url', ''),
          NULLIF(v_bel->>'datum', ''),
          COALESCE(v_bel->>'konfidens', 'Medel'),
          COALESCE(v_bel->>'ursprung', 'Egen prövning'),
          COALESCE(v_bel->>'kallklass', 'Egen'),
          COALESCE(NULLIF(v_bel->>'registeredAt', '')::timestamptz, NOW())
        )
        ON CONFLICT (id) DO NOTHING;
        v_idx := v_idx + 1;
      END LOOP;
    END IF;
  END LOOP;

  -- Rensa ev. ogiltiga förhistoriska test-bedömningar som saknar både giltig option och reviewed_object
  DELETE FROM assessments WHERE option_id IS NULL AND reviewed_object_id IS NULL;
END $$;

ALTER TABLE assessments DROP COLUMN IF EXISTS payload;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'fk_assessments_decision' AND conrelid = 'assessments'::regclass
  ) THEN
    ALTER TABLE assessments
      ADD CONSTRAINT fk_assessments_decision
      FOREIGN KEY (decision_id) REFERENCES decisions(id) ON DELETE CASCADE;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'fk_assessments_option' AND conrelid = 'assessments'::regclass
  ) THEN
    ALTER TABLE assessments
      ADD CONSTRAINT fk_assessments_option
      FOREIGN KEY (option_id) REFERENCES decision_options(id) ON DELETE CASCADE;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'chk_assessments_varde' AND conrelid = 'assessments'::regclass
  ) THEN
    ALTER TABLE assessments
      ADD CONSTRAINT chk_assessments_varde
      CHECK (varde IN ('Uppfyllt', 'Delvis', 'Ej uppfyllt', 'Okänt', 'Ej bedömt'));
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'chk_assessments_target_xor' AND conrelid = 'assessments'::regclass
  ) THEN
    ALTER TABLE assessments
      ADD CONSTRAINT chk_assessments_target_xor
      CHECK ((option_id IS NOT NULL)::int + (reviewed_object_id IS NOT NULL)::int = 1);
  END IF;
END $$;

CREATE UNIQUE INDEX IF NOT EXISTS idx_assessments_option_req
  ON assessments (procurement_id, COALESCE(decision_id, ''), option_id, requirement_id)
  WHERE option_id IS NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS idx_assessments_reviewed_obj_req
  ON assessments (procurement_id, COALESCE(decision_id, ''), reviewed_object_id, requirement_id)
  WHERE reviewed_object_id IS NOT NULL;

ALTER TABLE market_soundings
  ADD COLUMN IF NOT EXISTS legal_name TEXT,
  ADD COLUMN IF NOT EXISTS parent_vendor_id TEXT,
  ADD COLUMN IF NOT EXISTS infra_owner_id TEXT,
  ADD COLUMN IF NOT EXISTS note TEXT,
  ADD COLUMN IF NOT EXISTS source_url TEXT,
  ADD COLUMN IF NOT EXISTS assessment_count INTEGER NOT NULL DEFAULT 0;

DO $$
DECLARE
  v_has_payload BOOLEAN;
  v_ms RECORD;
  v_payload JSONB;
BEGIN
  SELECT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = current_schema()
      AND table_name = 'market_soundings'
      AND column_name = 'payload'
  ) INTO v_has_payload;

  IF NOT v_has_payload THEN
    RETURN;
  END IF;

  FOR v_ms IN
    SELECT id, decision_id, payload FROM market_soundings
  LOOP
    v_payload := COALESCE(v_ms.payload, '{}'::jsonb);

    UPDATE market_soundings
    SET
      decision_id = CASE
        WHEN v_ms.decision_id IS NOT NULL AND EXISTS (SELECT 1 FROM decisions d WHERE d.id = v_ms.decision_id)
        THEN v_ms.decision_id
        ELSE NULL
      END,
      legal_name = NULLIF(v_payload->>'legalName', ''),
      parent_vendor_id = CASE
        WHEN NULLIF(v_payload->>'parentVendorId', '') IS NOT NULL
          AND EXISTS (SELECT 1 FROM vendors v WHERE v.id = v_payload->>'parentVendorId')
        THEN v_payload->>'parentVendorId'
        ELSE NULL
      END,
      infra_owner_id = CASE
        WHEN NULLIF(v_payload->>'infraOwnerId', '') IS NOT NULL
          AND EXISTS (SELECT 1 FROM vendors v WHERE v.id = v_payload->>'infraOwnerId')
        THEN v_payload->>'infraOwnerId'
        ELSE NULL
      END,
      note = NULLIF(v_payload->>'note', ''),
      source_url = NULLIF(v_payload->>'sourceUrl', ''),
      assessment_count = CASE
        WHEN jsonb_typeof(v_payload->'assessments') = 'array' THEN jsonb_array_length(v_payload->'assessments')
        ELSE COALESCE((v_payload->>'assessmentCount')::integer, 0)
      END
    WHERE id = v_ms.id;
  END LOOP;
END $$;

ALTER TABLE market_soundings DROP COLUMN IF EXISTS payload;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'fk_market_soundings_decision' AND conrelid = 'market_soundings'::regclass
  ) THEN
    ALTER TABLE market_soundings
      ADD CONSTRAINT fk_market_soundings_decision
      FOREIGN KEY (decision_id) REFERENCES decisions(id) ON DELETE SET NULL;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'fk_market_soundings_parent_vendor' AND conrelid = 'market_soundings'::regclass
  ) THEN
    ALTER TABLE market_soundings
      ADD CONSTRAINT fk_market_soundings_parent_vendor
      FOREIGN KEY (parent_vendor_id) REFERENCES vendors(id) ON DELETE SET NULL DEFERRABLE INITIALLY DEFERRED;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'fk_market_soundings_infra_owner' AND conrelid = 'market_soundings'::regclass
  ) THEN
    ALTER TABLE market_soundings
      ADD CONSTRAINT fk_market_soundings_infra_owner
      FOREIGN KEY (infra_owner_id) REFERENCES vendors(id) ON DELETE SET NULL DEFERRABLE INITIALLY DEFERRED;
  END IF;
END $$;

-- --------------------------------------------------------------------------
-- 7. Kors-modul FK: architecture_exceptions.decision_id -> decisions(id)
-- --------------------------------------------------------------------------
UPDATE architecture_exceptions ae
SET decision_id = NULL
WHERE decision_id IS NOT NULL
  AND NOT EXISTS (SELECT 1 FROM decisions d WHERE d.id = ae.decision_id);

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'fk_architecture_exceptions_decision'
      AND conrelid = 'architecture_exceptions'::regclass
  ) THEN
    ALTER TABLE architecture_exceptions
      ADD CONSTRAINT fk_architecture_exceptions_decision
      FOREIGN KEY (decision_id)
      REFERENCES decisions(id)
      ON DELETE SET NULL
      DEFERRABLE INITIALLY DEFERRED;
  END IF;
END $$;
