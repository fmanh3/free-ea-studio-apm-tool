-- ADR 0028: Instanslokal behörighetshantering (IAM/RBAC, Modul 7: Plattform)
-- Ren plattforms-/auth-migrering; påverkar ej system_metadata.metamodel_version (ADR 0016 §2).

CREATE TABLE IF NOT EXISTS iam_roles (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  app_scope TEXT NOT NULL CHECK (app_scope IN ('apm', 'studio', 'shared')),
  permissions JSONB NOT NULL DEFAULT '[]'::jsonb
    CHECK (jsonb_typeof(permissions) = 'array'),
  is_system BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS iam_role_groups (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  role_ids JSONB NOT NULL DEFAULT '[]'::jsonb
    CHECK (jsonb_typeof(role_ids) = 'array'),
  is_system BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS iam_access_policy (
  id TEXT PRIMARY KEY CHECK (id = 'default'),
  access_mode TEXT NOT NULL DEFAULT 'invite_only'
    CHECK (access_mode IN ('invite_only', 'domain_open')),
  default_group_id TEXT NOT NULL DEFAULT 'sys-grp-readers',
  updated_by TEXT,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS iam_users (
  email TEXT PRIMARY KEY CHECK (email = lower(btrim(email)) AND position('@' IN email) > 1),
  display_name TEXT,
  status TEXT NOT NULL DEFAULT 'invited'
    CHECK (status IN ('invited', 'active', 'disabled')),
  is_root BOOLEAN NOT NULL DEFAULT FALSE,
  is_env_bootstrapped_root BOOLEAN NOT NULL DEFAULT FALSE,
  group_ids JSONB NOT NULL DEFAULT '[]'::jsonb
    CHECK (jsonb_typeof(group_ids) = 'array'),
  direct_role_ids JSONB NOT NULL DEFAULT '[]'::jsonb
    CHECK (jsonb_typeof(direct_role_ids) = 'array'),
  invited_by TEXT,
  invited_at TIMESTAMPTZ,
  last_login_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_iam_users_root_status ON iam_users (is_root, status);

INSERT INTO iam_access_policy (id, access_mode, default_group_id, updated_by, updated_at)
VALUES ('default', 'invite_only', 'sys-grp-readers', 'system', NOW())
ON CONFLICT (id) DO NOTHING;
