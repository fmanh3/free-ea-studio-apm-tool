CREATE TABLE IF NOT EXISTS fleet_iam_roles (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL UNIQUE,
  description TEXT NOT NULL DEFAULT '',
  permissions JSONB NOT NULL DEFAULT '[]'::jsonb,
  is_system BOOLEAN NOT NULL DEFAULT FALSE,
  created_by TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS fleet_iam_role_groups (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL UNIQUE,
  description TEXT NOT NULL DEFAULT '',
  role_ids JSONB NOT NULL DEFAULT '[]'::jsonb,
  is_system BOOLEAN NOT NULL DEFAULT FALSE,
  created_by TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS fleet_iam_users (
  id TEXT PRIMARY KEY,
  email TEXT NOT NULL UNIQUE,
  display_name TEXT,
  status TEXT NOT NULL DEFAULT 'invited' CHECK (status IN ('invited', 'active', 'disabled')),
  group_ids JSONB NOT NULL DEFAULT '[]'::jsonb,
  direct_role_ids JSONB NOT NULL DEFAULT '[]'::jsonb,
  oidc_subject TEXT,
  last_login_at TIMESTAMPTZ,
  invited_by TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_fleet_iam_users_email ON fleet_iam_users (email);
CREATE INDEX IF NOT EXISTS idx_fleet_iam_users_status ON fleet_iam_users (status);

INSERT INTO fleet_iam_roles (id, name, description, permissions, is_system, created_by)
VALUES
  (
    'sys-fleet-role-reader',
    'Fleet Läsare',
    'Läsrättighet för hela Fleet-flottan, hälsa, releasekanaler och granskningsloggar.',
    '["fleet.read"]'::jsonb,
    TRUE,
    'system'
  ),
  (
    'sys-fleet-role-sandbox-op',
    'Sandbox-operatör',
    'Hanterar tillfälliga ephem-*-miljöer (skapa, förlänga TTL, pausa/återuppta, ta bort).',
    '["fleet.read", "fleet.ephemeral.manage"]'::jsonb,
    TRUE,
    'system'
  ),
  (
    'sys-fleet-role-customer-op',
    'Kundoperatör',
    'Hanterar kundmiljöer cust-* (skapa, pausa/återuppta, offboarda, återaktivera).',
    '["fleet.read", "fleet.customer.manage"]'::jsonb,
    TRUE,
    'system'
  ),
  (
    'sys-fleet-role-release-mgr',
    'Releaseansvarig',
    'Läser flotta och kör vågutrullningar för releasekanaler (canary/stable).',
    '["fleet.read", "fleet.rollout.execute"]'::jsonb,
    TRUE,
    'system'
  )
ON CONFLICT (id) DO NOTHING;

INSERT INTO fleet_iam_role_groups (id, name, description, role_ids, is_system, created_by)
VALUES
  (
    'sys-fleet-grp-dev-demo',
    'Utvecklare / Demo',
    'Skapar och hanterar egna tillfälliga ephem-*-miljöer utan åtkomst till kundmiljöer eller utrullningar.',
    '["sys-fleet-role-sandbox-op"]'::jsonb,
    TRUE,
    'system'
  ),
  (
    'sys-fleet-grp-delivery',
    'Uppdragsledare / Leverans',
    'Skapar och förvaltar kundmiljöer (cust-*) utan åtkomst till kanalutrullningar eller Fleet IAM.',
    '["sys-fleet-role-customer-op"]'::jsonb,
    TRUE,
    'system'
  ),
  (
    'sys-fleet-grp-platform-ops',
    'Plattformsdrift',
    'Full teknisk drift av tillfälliga miljöer, kundmiljöer och utrullningar utan att kunna ändra Fleet IAM.',
    '["sys-fleet-role-sandbox-op", "sys-fleet-role-customer-op", "sys-fleet-role-release-mgr"]'::jsonb,
    TRUE,
    'system'
  )
ON CONFLICT (id) DO NOTHING;
