import crypto from "crypto";
import type { SqlExecutor } from "../db/database";
import type { DatabaseProvisionerPort, ProvisionedDatabase } from "../ports/fleetPorts";

export interface PostgresLogicalDbAdapterOptions {
  adminBaseUrl: string;
  executor: SqlExecutor;
}

function isValidPgIdentifier(raw: string): boolean {
  if (typeof raw !== "string" || raw.length < 1 || raw.length > 58) return false;
  const first = raw.charCodeAt(0);
  const firstAlpha = (first >= 97 && first <= 122) || first === 95;
  if (!firstAlpha) return false;
  for (let i = 1; i < raw.length; i += 1) {
    const code = raw.charCodeAt(i);
    const ok = (code >= 97 && code <= 122) || (code >= 48 && code <= 57) || code === 95;
    if (!ok) return false;
  }
  return true;
}

function sanitizeInstanceForPgIdent(instanceId: string): string {
  let out = "";
  for (let i = 0; i < instanceId.length; i += 1) {
    const ch = instanceId[i].toLowerCase();
    const code = ch.charCodeAt(0);
    if ((code >= 97 && code <= 122) || (code >= 48 && code <= 57)) {
      out += ch;
    } else {
      out += "_";
    }
  }
  return out;
}

export function createPostgresLogicalDbAdapter(
  options: PostgresLogicalDbAdapterOptions
): DatabaseProvisionerPort {
  const parsedAdmin = new URL(options.adminBaseUrl);

  return {
    driver: "postgres-logical-db",

    async provisionDatabase(instanceId: string): Promise<ProvisionedDatabase> {
      const suffix = crypto.randomBytes(4).toString("hex");
      const baseSlug = sanitizeInstanceForPgIdent(instanceId);
      const dbName = `apm_inst_${baseSlug}_${suffix}`.slice(0, 58);
      const roleName = `apm_role_${baseSlug}_${suffix}`.slice(0, 58);

      if (!isValidPgIdentifier(dbName) || !isValidPgIdentifier(roleName)) {
        throw new Error(`Ogiltig PostgreSQL-identifierare genererad för '${instanceId}'.`);
      }

      const password = crypto.randomBytes(24).toString("hex");

      await options.executor.exec(`CREATE ROLE "${roleName}" LOGIN PASSWORD '${password}';`);
      await options.executor.exec(`GRANT "${roleName}" TO CURRENT_USER;`);
      await options.executor.exec(`CREATE DATABASE "${dbName}" OWNER "${roleName}";`);
      await options.executor.exec(`REVOKE ALL ON DATABASE "${dbName}" FROM PUBLIC;`);

      const connUrl = new URL(parsedAdmin.toString());
      connUrl.username = roleName;
      connUrl.password = password;
      connUrl.pathname = `/${dbName}`;
      const connectionString = connUrl.toString();

      return {
        driver: "postgres-logical-db",
        pooledUrl: connectionString,
        unpooledUrl: connectionString,
        providerMeta: {
          dbName,
          roleName
        }
      };
    },

    async deprovisionDatabase(_instanceId: string, providerMeta: Record<string, unknown>): Promise<void> {
      const dbName = String(providerMeta.dbName || "").trim();
      const roleName = String(providerMeta.roleName || "").trim();

      if (dbName) {
        if (!isValidPgIdentifier(dbName)) {
          throw new Error(`Ogiltigt databasnamn i db_provider_meta: '${dbName}'.`);
        }
        await options.executor.query(
          "SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = $1 AND pid <> pg_backend_pid()",
          [dbName]
        );
        await options.executor.exec(`DROP DATABASE IF EXISTS "${dbName}";`);
      }

      if (roleName) {
        if (!isValidPgIdentifier(roleName)) {
          throw new Error(`Ogiltigt rollnamn i db_provider_meta: '${roleName}'.`);
        }
        await options.executor.exec(`DROP ROLE IF EXISTS "${roleName}";`);
      }
    }
  };
}
