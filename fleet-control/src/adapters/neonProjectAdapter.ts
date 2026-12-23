import type { DatabaseProvisionerPort, ProvisionedDatabase } from "../ports/fleetPorts";

export interface NeonProjectAdapterOptions {
  apiKey: string;
  orgId?: string;
  regionId?: string;
  pgVersion?: number;
  apiBaseUrl?: string;
  fetchImpl?: typeof fetch;
}

interface NeonCreateProjectResponse {
  project?: { id?: string };
  connection_uris?: Array<{
    connection_uri?: string;
    connection_parameters?: { host?: string };
  }>;
}

function trimEndSlashes(raw: string): string {
  let end = raw.length;
  while (end > 0 && raw.charCodeAt(end - 1) === 47) {
    end -= 1;
  }
  return raw.slice(0, end);
}

function derivePooledNeonUri(directUri: string): string {
  if (!directUri) return "";
  try {
    const parsed = new URL(directUri);
    const dotIdx = parsed.hostname.indexOf(".");
    if (dotIdx > 0) {
      parsed.hostname = `${parsed.hostname.slice(0, dotIdx)}-pooler${parsed.hostname.slice(dotIdx)}`;
      return parsed.toString();
    }
  } catch {
    // Return empty when directUri is not a valid URL
  }
  return "";
}

export function createNeonProjectAdapter(options: NeonProjectAdapterOptions): DatabaseProvisionerPort {
  const apiKey = options.apiKey.trim();
  const orgId = options.orgId?.trim();
  const regionId = options.regionId?.trim() || "aws-eu-central-1";
  const pgVersion = options.pgVersion ?? 18;
  const apiBaseUrl = trimEndSlashes(options.apiBaseUrl || "https://console.neon.tech/api/v2");
  const fetchFn = options.fetchImpl ?? fetch;

  return {
    driver: "neon-project",

    async provisionDatabase(instanceId: string): Promise<ProvisionedDatabase> {
      if (!apiKey) {
        throw new Error("NEON_API_KEY saknas för neon-project-drivrutinen.");
      }

      const bodyPayload: Record<string, unknown> = {
        project: {
          ...(orgId ? { org_id: orgId } : {}),
          name: `free-apm-${instanceId}`,
          region_id: regionId,
          pg_version: pgVersion,
          default_endpoint_settings: {
            autoscaling_limit_min_cu: 0.25,
            autoscaling_limit_max_cu: 2
          }
        }
      };

      const res = await fetchFn(`${apiBaseUrl}/projects`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${apiKey}`,
          "Content-Type": "application/json",
          Accept: "application/json"
        },
        body: JSON.stringify(bodyPayload)
      });

      if (!res.ok) {
        const errText = await res.text();
        throw new Error(`Neon API create project misslyckades (HTTP ${res.status}): ${errText}`);
      }

      const data = (await res.json()) as NeonCreateProjectResponse;
      const neonProjectId = data.project?.id?.trim();
      const uris = Array.isArray(data.connection_uris) ? data.connection_uris : [];
      const directUri =
        uris.find(u => u.connection_uri && !String(u.connection_parameters?.host || u.connection_uri).includes("-pooler"))
          ?.connection_uri || "";
      const pooledUri =
        uris.find(u => u.connection_uri && String(u.connection_parameters?.host || u.connection_uri).includes("-pooler"))
          ?.connection_uri ||
        derivePooledNeonUri(directUri);

      if (!neonProjectId || !pooledUri || !directUri) {
        throw new Error("Neon API returnerade ofullständiga projekt- eller anslutningsuppgifter.");
      }

      return {
        driver: "neon-project",
        pooledUrl: pooledUri,
        unpooledUrl: directUri,
        providerMeta: {
          neonProjectId,
          regionId,
          pgVersion
        }
      };
    },

    async deprovisionDatabase(_instanceId: string, providerMeta: Record<string, unknown>): Promise<void> {
      if (!apiKey) {
        throw new Error("NEON_API_KEY saknas för avveckling av Neon-projekt.");
      }
      const projectId = String(providerMeta.neonProjectId || "").trim();
      if (!projectId) return;

      const res = await fetchFn(`${apiBaseUrl}/projects/${encodeURIComponent(projectId)}`, {
        method: "DELETE",
        headers: {
          Authorization: `Bearer ${apiKey}`,
          Accept: "application/json"
        }
      });

      if (res.status === 404) {
        return;
      }
      if (!res.ok) {
        const errText = await res.text();
        throw new Error(`Neon API delete project '${projectId}' misslyckades (HTTP ${res.status}): ${errText}`);
      }
    }
  };
}
