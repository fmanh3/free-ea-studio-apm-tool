import type { InstanceSecretRefs, SecretStorePort } from "../ports/fleetPorts";
import type { GcpTokenProvider } from "./gcpAccessToken";

export interface GcpSecretManagerAdapterOptions {
  projectId: string;
  fetchImpl?: typeof fetch;
  tokenProvider: GcpTokenProvider;
}

export function getInstanceSecretIds(
  instanceId: string,
  includeSharedPassword = false
): InstanceSecretRefs {
  return {
    databaseUrlSecretId: `apm-inst-${instanceId}-db-url`,
    databaseUrlUnpooledSecretId: `apm-inst-${instanceId}-db-url-unpooled`,
    sessionSecretId: `apm-inst-${instanceId}-session-secret`,
    ...(includeSharedPassword ? { sharedPasswordSecretId: `apm-inst-${instanceId}-shared-pw` } : {})
  };
}

export function createGcpSecretManagerAdapter(
  options: GcpSecretManagerAdapterOptions
): SecretStorePort {
  const projectId = options.projectId.trim();
  const fetchFn = options.fetchImpl ?? fetch;
  const baseUrl = `https://secretmanager.googleapis.com/v1/projects/${encodeURIComponent(projectId)}`;

  async function upsertSecret(
    token: string,
    secretId: string,
    value: string,
    accessorServiceAccountEmail: string
  ): Promise<void> {
    const createRes = await fetchFn(`${baseUrl}/secrets?secretId=${encodeURIComponent(secretId)}`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json"
      },
      body: JSON.stringify({ replication: { automatic: {} } })
    });
    if (!createRes.ok && createRes.status !== 409) {
      throw new Error(`Secret Manager create '${secretId}' misslyckades (HTTP ${createRes.status}).`);
    }

    const addVerRes = await fetchFn(`${baseUrl}/secrets/${encodeURIComponent(secretId)}:addVersion`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json"
      },
      body: JSON.stringify({
        payload: { data: Buffer.from(value, "utf8").toString("base64") }
      })
    });
    if (!addVerRes.ok) {
      throw new Error(`Secret Manager addVersion '${secretId}' misslyckades (HTTP ${addVerRes.status}).`);
    }

    const iamRes = await fetchFn(`${baseUrl}/secrets/${encodeURIComponent(secretId)}:setIamPolicy`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json"
      },
      body: JSON.stringify({
        policy: {
          bindings: [
            {
              role: "roles/secretmanager.secretAccessor",
              members: [`serviceAccount:${accessorServiceAccountEmail}`]
            }
          ]
        }
      })
    });
    if (!iamRes.ok) {
      throw new Error(`Secret Manager setIamPolicy '${secretId}' misslyckades (HTTP ${iamRes.status}).`);
    }
  }

  return {
    async ensureInstanceSecrets(input): Promise<InstanceSecretRefs> {
      const token = await options.tokenProvider();
      const refs = getInstanceSecretIds(input.instanceId, Boolean(input.sharedPassword));

      await upsertSecret(token, refs.databaseUrlSecretId, input.databaseUrl, input.accessorServiceAccountEmail);
      await upsertSecret(
        token,
        refs.databaseUrlUnpooledSecretId,
        input.databaseUrlUnpooled,
        input.accessorServiceAccountEmail
      );
      await upsertSecret(token, refs.sessionSecretId, input.sessionSecret, input.accessorServiceAccountEmail);

      if (input.sharedPassword && refs.sharedPasswordSecretId) {
        await upsertSecret(
          token,
          refs.sharedPasswordSecretId,
          input.sharedPassword,
          input.accessorServiceAccountEmail
        );
      }

      return refs;
    },

    async readSecretVersion(secretId: string): Promise<string | null> {
      const token = await options.tokenProvider();
      const res = await fetchFn(
        `${baseUrl}/secrets/${encodeURIComponent(secretId)}/versions/latest:access`,
        {
          method: "GET",
          headers: { Authorization: `Bearer ${token}` }
        }
      );
      if (res.status === 404) return null;
      if (!res.ok) {
        throw new Error(`Secret Manager access '${secretId}' misslyckades (HTTP ${res.status}).`);
      }
      const body = (await res.json()) as { payload?: { data?: string } };
      if (!body.payload?.data) return null;
      return Buffer.from(body.payload.data, "base64").toString("utf8");
    },

    async deleteInstanceSecrets(instanceId: string): Promise<void> {
      const token = await options.tokenProvider();
      const allIds = getInstanceSecretIds(instanceId, true);
      const candidateIds = [
        allIds.databaseUrlSecretId,
        allIds.databaseUrlUnpooledSecretId,
        allIds.sessionSecretId,
        ...(allIds.sharedPasswordSecretId ? [allIds.sharedPasswordSecretId] : [])
      ];

      for (const secretId of candidateIds) {
        const res = await fetchFn(`${baseUrl}/secrets/${encodeURIComponent(secretId)}`, {
          method: "DELETE",
          headers: { Authorization: `Bearer ${token}` }
        });
        if (!res.ok && res.status !== 404) {
          throw new Error(`Secret Manager delete '${secretId}' misslyckades (HTTP ${res.status}).`);
        }
      }
    }
  };
}
