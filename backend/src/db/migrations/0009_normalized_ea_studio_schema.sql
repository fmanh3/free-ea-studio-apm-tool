-- ============================================================================
-- Migration 0009: Normaliserad datamodell för EA Studio (Epic S / Del S1 #352)
-- ============================================================================
-- 1. folders: avveckla props JSONB, cykelskydd & parent_id ON DELETE RESTRICT.
-- 2. boards: lägg till created_by, packa upp pages JSONB till board_pages +
--    board_page_elements (med äkta FK mot ea_objects ON DELETE SET NULL),
--    och droppa pages, props och döda yjs_state.
-- 3. page_versions & yjs_room_updates: lägg till (board_id, page_id) FK med
--    ON DELETE CASCADE mot board_pages(board_id, id) + rensa föräldralösa rader.
-- ============================================================================

-- --------------------------------------------------------------------------
-- 1. folders: rensa ev. ogiltiga föräldralänkar, inför ON DELETE RESTRICT & droppa props
-- --------------------------------------------------------------------------
UPDATE folders SET parent_id = NULL WHERE parent_id = id;

UPDATE folders f
SET parent_id = NULL
WHERE parent_id IS NOT NULL
  AND NOT EXISTS (SELECT 1 FROM folders p WHERE p.id = f.parent_id);

DO $$
DECLARE
  v_con TEXT;
BEGIN
  FOR v_con IN
    SELECT c.conname
    FROM pg_constraint c
    JOIN pg_class t ON t.oid = c.conrelid
    JOIN pg_attribute a ON a.attrelid = t.oid AND a.attnum = ANY(c.conkey)
    WHERE t.oid = 'folders'::regclass
      AND c.contype = 'f'
      AND a.attname = 'parent_id'
  LOOP
    EXECUTE format('ALTER TABLE folders DROP CONSTRAINT %I', v_con);
  END LOOP;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'folders_parent_id_fkey' AND conrelid = 'folders'::regclass
  ) THEN
    ALTER TABLE folders
      ADD CONSTRAINT folders_parent_id_fkey
      FOREIGN KEY (parent_id) REFERENCES folders(id) ON DELETE RESTRICT;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'folders_no_self_parent_chk' AND conrelid = 'folders'::regclass
  ) THEN
    ALTER TABLE folders
      ADD CONSTRAINT folders_no_self_parent_chk
      CHECK (parent_id IS NULL OR parent_id <> id);
  END IF;
END $$;

ALTER TABLE folders DROP COLUMN IF EXISTS props;

-- --------------------------------------------------------------------------
-- 2. boards, board_pages & board_page_elements
-- --------------------------------------------------------------------------
ALTER TABLE boards ADD COLUMN IF NOT EXISTS created_by TEXT;

CREATE TABLE IF NOT EXISTS board_pages (
  id TEXT PRIMARY KEY,
  board_id TEXT NOT NULL REFERENCES boards(id) ON DELETE CASCADE,
  sort_order INTEGER NOT NULL DEFAULT 0,
  name TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  architecture_state TEXT NOT NULL DEFAULT 'Target'
    CHECK (architecture_state IN ('AsIs', 'Transition', 'Target')),
  review_status TEXT NOT NULL DEFAULT 'Draft'
    CHECK (review_status IN ('Draft', 'InReview', 'Approved')),
  default_lens TEXT,
  default_lens_parameter_id TEXT,
  default_lens_option_id TEXT,
  viewport JSONB,
  nodes JSONB NOT NULL DEFAULT '[]'::jsonb,
  edges JSONB NOT NULL DEFAULT '[]'::jsonb,
  revision INTEGER NOT NULL DEFAULT 1 CHECK (revision >= 1),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (board_id, id)
);

CREATE INDEX IF NOT EXISTS idx_board_pages_board_order
  ON board_pages (board_id, sort_order ASC, id ASC);

CREATE TABLE IF NOT EXISTS board_page_elements (
  id TEXT PRIMARY KEY,
  page_id TEXT NOT NULL REFERENCES board_pages(id) ON DELETE CASCADE,
  canvas_node_id TEXT NOT NULL,
  node_kind TEXT NOT NULL,
  label TEXT NOT NULL,
  apm_object_id TEXT,
  apm_object_type TEXT,
  local_change_status TEXT
    CHECK (local_change_status IS NULL OR local_change_status IN ('Oförändrad', 'Införs', 'Förändras', 'Avvecklas')),
  CHECK ((apm_object_id IS NULL) = (apm_object_type IS NULL)),
  FOREIGN KEY (apm_object_id, apm_object_type) REFERENCES ea_objects(id, object_type) ON DELETE SET NULL,
  UNIQUE (page_id, canvas_node_id)
);

CREATE INDEX IF NOT EXISTS idx_board_page_elements_page
  ON board_page_elements (page_id);
CREATE INDEX IF NOT EXISTS idx_board_page_elements_apm
  ON board_page_elements (apm_object_id)
  WHERE apm_object_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_board_page_elements_label_lower
  ON board_page_elements ((LOWER(label)));

-- --------------------------------------------------------------------------
-- 3. Förlustfri uppackning av boards.pages -> board_pages + board_page_elements
-- --------------------------------------------------------------------------
DO $$
DECLARE
  v_has_pages_col BOOLEAN;
  v_board RECORD;
  v_page_row RECORD;
  v_node_row RECORD;
  v_raw_page_id TEXT;
  v_new_page_id TEXT;
  v_collision BOOLEAN;
  v_arch_state TEXT;
  v_review_status TEXT;
  v_norm_nodes JSONB;
  v_norm_edges JSONB;
  v_viewport JSONB;
  v_revision INT;
  v_canvas_node_id TEXT;
  v_node_data JSONB;
  v_raw_apm_id TEXT;
  v_apm_obj_type TEXT;
BEGIN
  SELECT EXISTS (
    SELECT 1
    FROM information_schema.columns
    WHERE table_schema = current_schema()
      AND table_name = 'boards'
      AND column_name = 'pages'
  ) INTO v_has_pages_col;

  IF NOT v_has_pages_col THEN
    RETURN;
  END IF;

  FOR v_board IN
    SELECT id, pages, created_at, updated_at
    FROM boards
    ORDER BY id ASC
  LOOP
    FOR v_page_row IN
      SELECT value AS page_json, ordinality::int AS ord
      FROM jsonb_array_elements(
        CASE WHEN jsonb_typeof(v_board.pages) = 'array' THEN v_board.pages ELSE '[]'::jsonb END
      ) WITH ORDINALITY
    LOOP
      v_raw_page_id := COALESCE(NULLIF(btrim(v_page_row.page_json->>'id'), ''), 'page-' || v_page_row.ord::text);
      v_new_page_id := v_raw_page_id;

      SELECT EXISTS (SELECT 1 FROM board_pages WHERE id = v_new_page_id) INTO v_collision;
      IF v_collision THEN
        v_new_page_id := v_board.id || '__' || v_raw_page_id;
        SELECT EXISTS (SELECT 1 FROM board_pages WHERE id = v_new_page_id) INTO v_collision;
        IF v_collision THEN
          v_new_page_id := v_board.id || '__' || v_raw_page_id || '__' || v_page_row.ord::text;
        END IF;
      END IF;

      v_arch_state := CASE lower(COALESCE(NULLIF(btrim(v_page_row.page_json->>'architectureState'), ''), 'target'))
        WHEN 'current' THEN 'AsIs'
        WHEN 'asis' THEN 'AsIs'
        WHEN 'as-is' THEN 'AsIs'
        WHEN 'as_is' THEN 'AsIs'
        WHEN 'nuläge' THEN 'AsIs'
        WHEN 'transition' THEN 'Transition'
        WHEN 'omställning' THEN 'Transition'
        ELSE 'Target'
      END;

      v_review_status := CASE lower(COALESCE(NULLIF(btrim(v_page_row.page_json->>'reviewStatus'), ''), 'draft'))
        WHEN 'review' THEN 'InReview'
        WHEN 'inreview' THEN 'InReview'
        WHEN 'in_review' THEN 'InReview'
        WHEN 'in-review' THEN 'InReview'
        WHEN 'reviewed' THEN 'Approved'
        WHEN 'approved' THEN 'Approved'
        WHEN 'godkänd' THEN 'Approved'
        WHEN 'fastställd' THEN 'Approved'
        ELSE 'Draft'
      END;

      v_viewport := CASE
        WHEN jsonb_typeof(v_page_row.page_json->'viewport') = 'object' THEN v_page_row.page_json->'viewport'
        ELSE NULL
      END;

      v_revision := CASE
        WHEN COALESCE(v_page_row.page_json->>'revision', '') ~ '^\d+$'
          THEN GREATEST(1, (v_page_row.page_json->>'revision')::int)
        ELSE 1
      END;

      v_norm_nodes := '[]'::jsonb;
      FOR v_node_row IN
        SELECT value AS node_json, ordinality::int AS node_ord
        FROM jsonb_array_elements(
          CASE
            WHEN jsonb_typeof(v_page_row.page_json->'nodes') = 'array' THEN v_page_row.page_json->'nodes'
            ELSE '[]'::jsonb
          END
        ) WITH ORDINALITY
      LOOP
        v_canvas_node_id := COALESCE(
          NULLIF(btrim(v_node_row.node_json->>'id'), ''),
          'node-' || v_node_row.node_ord::text
        );
        v_node_data := CASE
          WHEN jsonb_typeof(v_node_row.node_json->'data') = 'object' THEN v_node_row.node_json->'data'
          ELSE '{}'::jsonb
        END;
        v_raw_apm_id := COALESCE(
          NULLIF(btrim(v_node_data->>'apmObjectId'), ''),
          NULLIF(btrim(v_node_data->>'reference'), ''),
          NULLIF(btrim(v_node_data->>'apmId'), '')
        );

        IF v_raw_apm_id IS NOT NULL THEN
          SELECT object_type INTO v_apm_obj_type FROM ea_objects WHERE id = v_raw_apm_id LIMIT 1;
          IF NOT FOUND THEN
            v_raw_apm_id := NULL;
            v_apm_obj_type := NULL;
          END IF;
        ELSE
          v_apm_obj_type := NULL;
        END IF;

        v_node_data := v_node_data - 'reference' - 'apmId' - 'tempo' - 'criticality' - 'apmObjectId';
        IF v_raw_apm_id IS NOT NULL THEN
          v_node_data := v_node_data || jsonb_build_object('apmObjectId', v_raw_apm_id);
        END IF;

        v_norm_nodes := v_norm_nodes || jsonb_build_array(
          v_node_row.node_json || jsonb_build_object('id', v_canvas_node_id, 'data', v_node_data)
        );
      END LOOP;

      v_norm_edges := CASE
        WHEN jsonb_typeof(v_page_row.page_json->'edges') = 'array' THEN v_page_row.page_json->'edges'
        ELSE '[]'::jsonb
      END;

      INSERT INTO board_pages (
        id, board_id, sort_order, name, description,
        architecture_state, review_status,
        default_lens, default_lens_parameter_id, default_lens_option_id,
        viewport, nodes, edges, revision, created_at, updated_at
      )
      VALUES (
        v_new_page_id,
        v_board.id,
        v_page_row.ord - 1,
        COALESCE(NULLIF(btrim(v_page_row.page_json->>'name'), ''), 'Flik ' || v_page_row.ord::text),
        COALESCE(v_page_row.page_json->>'description', ''),
        v_arch_state,
        v_review_status,
        NULLIF(btrim(v_page_row.page_json->>'defaultLens'), ''),
        NULLIF(btrim(v_page_row.page_json->>'defaultLensParameterId'), ''),
        NULLIF(btrim(v_page_row.page_json->>'defaultLensOptionId'), ''),
        v_viewport,
        v_norm_nodes,
        v_norm_edges,
        v_revision,
        v_board.created_at,
        v_board.updated_at
      )
      ON CONFLICT (id) DO NOTHING;

      INSERT INTO board_page_elements (
        id, page_id, canvas_node_id, node_kind, label, apm_object_id, apm_object_type, local_change_status
      )
      SELECT
        v_new_page_id || '::' || (elem->>'id'),
        v_new_page_id,
        elem->>'id',
        COALESCE(NULLIF(btrim(elem->>'type'), ''), 'node'),
        COALESCE(
          NULLIF(btrim(elem->'data'->>'label'), ''),
          NULLIF(btrim(elem->>'name'), ''),
          elem->>'id'
        ),
        eo.id,
        eo.object_type,
        CASE
          WHEN (elem->'data'->>'changeStatus') IN ('Oförändrad', 'Införs', 'Förändras', 'Avvecklas')
            THEN elem->'data'->>'changeStatus'
          ELSE NULL
        END
      FROM jsonb_array_elements(v_norm_nodes) AS elem
      LEFT JOIN ea_objects eo
        ON eo.id = NULLIF(btrim(elem->'data'->>'apmObjectId'), '')
      WHERE COALESCE(NULLIF(btrim(elem->>'type'), ''), 'node')
        NOT IN ('swimlaneNode', 'swimlane', 'groupNode', 'group', 'stickyNode')
      ON CONFLICT (page_id, canvas_node_id) DO UPDATE SET
        node_kind = EXCLUDED.node_kind,
        label = EXCLUDED.label,
        apm_object_id = EXCLUDED.apm_object_id,
        apm_object_type = EXCLUDED.apm_object_type,
        local_change_status = EXCLUDED.local_change_status;

      IF v_new_page_id <> v_raw_page_id THEN
        UPDATE page_versions
        SET page_id = v_new_page_id
        WHERE board_id = v_board.id AND page_id = v_raw_page_id;

        UPDATE yjs_room_updates
        SET room_key = v_board.id || '-' || v_new_page_id
        WHERE room_key = v_board.id || '-' || v_raw_page_id;
      END IF;
    END LOOP;
  END LOOP;
END $$;

-- --------------------------------------------------------------------------
-- 4. Kaskadskydd på page_versions & yjs_room_updates + droppa legacy-kolumner på boards
-- --------------------------------------------------------------------------
DELETE FROM page_versions pv
WHERE NOT EXISTS (
  SELECT 1 FROM board_pages bp WHERE bp.board_id = pv.board_id AND bp.id = pv.page_id
);

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'page_versions_board_page_fkey' AND conrelid = 'page_versions'::regclass
  ) THEN
    ALTER TABLE page_versions
      ADD CONSTRAINT page_versions_board_page_fkey
      FOREIGN KEY (board_id, page_id) REFERENCES board_pages(board_id, id) ON DELETE CASCADE;
  END IF;
END $$;

ALTER TABLE yjs_room_updates ADD COLUMN IF NOT EXISTS board_id TEXT;
ALTER TABLE yjs_room_updates ADD COLUMN IF NOT EXISTS page_id TEXT;

UPDATE yjs_room_updates yru
SET board_id = bp.board_id,
    page_id = bp.id
FROM board_pages bp
WHERE (yru.board_id IS NULL OR yru.page_id IS NULL)
  AND yru.room_key = (bp.board_id || '-' || bp.id);

DELETE FROM yjs_room_updates
WHERE board_id IS NULL
   OR page_id IS NULL
   OR NOT EXISTS (
     SELECT 1
     FROM board_pages bp
     WHERE bp.board_id = yjs_room_updates.board_id
       AND bp.id = yjs_room_updates.page_id
   );

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'yjs_room_updates_board_page_pair_chk' AND conrelid = 'yjs_room_updates'::regclass
  ) THEN
    ALTER TABLE yjs_room_updates
      ADD CONSTRAINT yjs_room_updates_board_page_pair_chk
      CHECK ((board_id IS NULL) = (page_id IS NULL));
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'yjs_room_updates_board_page_fkey' AND conrelid = 'yjs_room_updates'::regclass
  ) THEN
    ALTER TABLE yjs_room_updates
      ADD CONSTRAINT yjs_room_updates_board_page_fkey
      FOREIGN KEY (board_id, page_id) REFERENCES board_pages(board_id, id) ON DELETE CASCADE;
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS idx_yjs_room_updates_board_page
  ON yjs_room_updates (board_id, page_id)
  WHERE board_id IS NOT NULL;

ALTER TABLE boards DROP COLUMN IF EXISTS pages;
ALTER TABLE boards DROP COLUMN IF EXISTS props;
ALTER TABLE boards DROP COLUMN IF EXISTS yjs_state;
