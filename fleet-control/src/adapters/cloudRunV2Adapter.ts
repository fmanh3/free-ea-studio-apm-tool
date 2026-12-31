import type { ComputeProvisionerPort, DeployedServiceInfo } from "../ports/fleetPorts";
import type { GcpTokenProvider } from "./gcpAccessToken";

export interface CloudRunV2AdapterOptions {
  projectId: string;
  region: string;
  fetchImpl?: typeof fetch;
  tokenProvider: GcpTokenProvider;
  pollIntervalMs?: number;
  pollMaxAttempts?: number;
}

interface CloudRunOperation {
  name?: string;
  done?: boolean;
  error?: { message?: string };
  response?: { uri?: string };
}

export function createCloudRunV2Adapter(options: CloudRunV2AdapterOptions): ComputeProvisionerPort {
  const projectId = options.projectId.trim();
  const region = options.region.trim();
  const fetchFn = options.fetchImpl ?? fetch;
  const pollIntervalMs = options.pollIntervalMs ?? 2_000;
  const pollMaxAttempts = options.pollMaxAttempts ?? 60;
  const parentPath = `projects/${encodeURIComponent(projectId)}/locations/${encodeURIComponent(region)}`;
  const baseUrl = `https://run.googleapis.com/v2/${parentPath}`;

  async function waitForOperation(token: string, opName: string): Promise<CloudRunOperation> {
    const normalizedPath = opName.startsWith("projects/") ? opName : `${parentPath}/operations/${opName}`;
    for (let attempt = 0; attempt < pollMaxAttempts; attempt += 1) {
      const res = await fetchFn(`https://run.googleapis.com/v2/${normalizedPath}`, {
        headers: { Authorization: `Bearer ${token}` }
      });
      if (!res.ok) {
        throw new Error(`Cloud Run operation check misslyckades (HTTP ${res.status}).`);
      }
      const op = (await res.json()) as CloudRunOperation;
      if (op.done) {
        if (op.error?.message) {
          throw new Error(`Cloud Run operation misslyckades: ${op.error.message}`);
        }
        return op;
      }
      if (pollIntervalMs > 0) {
        await new Promise(resolve => setTimeout(resolve, pollIntervalMs));
      }
    }
    throw new Error(`Cloud Run operation '${opName}' nådde timeout.`);
  }

  async function setPublicInvoker(instanceId: string, enabled: boolean): Promise<void> {
    const token = await options.tokenProvider();
    const serviceName = `free-apm-${instanceId}`;
    const bindings = enabled ? [{ role: "roles/run.invoker", members: ["allUsers"] }] : [];
    const res = await fetchFn(`${baseUrl}/services/${encodeURIComponent(serviceName)}:setIamPolicy`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json"
      },
      body: JSON.stringify({ policy: { bindings } })
    });
    if (!res.ok) {
      throw new Error(`Cloud Run setIamPolicy '${serviceName}' misslyckades (HTTP ${res.status}).`);
    }
  }

  return {
    async deployService(input): Promise<DeployedServiceInfo> {
      const token = await options.tokenProvider();
      const serviceName = `free-apm-${input.instanceId}`;
      const envEntries: Array<Record<string, unknown>> = [
        { name: "NODE_ENV", value: "production" },
        { name: "APP_ENV", value: input.appEnv },
        { name: "INSTANCE_ID", value: input.instanceId },
        { name: "APP_RELEASE_SHA", value: input.releaseSha },
        { name: "ALLOWED_DOMAINS", value: input.allowedDomains.join(",") },
        { name: "AUTH_BROKER_URL", value: input.authBrokerUrl },
        { name: "AUTH_BROKER_PUBLIC_KEY", value: input.authBrokerPublicKey },
        { name: "LLM_PROVIDER", value: "vertex" },
        { name: "VERTEX_AI_MODEL", value: "gemini-2.5-flash" },
        {
          name: "DATABASE_URL",
          valueSource: { secretKeyRef: { secret: input.secretRefs.databaseUrlSecretId, version: "latest" } }
        },
        {
          name: "SESSION_SECRET",
          valueSource: { secretKeyRef: { secret: input.secretRefs.sessionSecretId, version: "latest" } }
        }
      ];

      if (input.secretRefs.sharedPasswordSecretId) {
        envEntries.push({
          name: "APP_SHARED_PASSWORD",
          valueSource: { secretKeyRef: { secret: input.secretRefs.sharedPasswordSecretId, version: "latest" } }
        });
      }
      if (input.rootAdminEmail && input.rootAdminEmail.trim()) {
        envEntries.push({
          name: "ROOT_ADMIN_EMAILS",
          value: input.rootAdminEmail.trim().toLowerCase()
        });
      }

      const payload = {
        ingress: "INGRESS_TRAFFIC_ALL",
        template: {
          serviceAccount: input.runtimeServiceAccountEmail,
          sessionAffinity: true,
          maxInstanceRequestConcurrency: 80,
          timeout: "300s",
          scaling: {
            minInstanceCount: input.minInstances ?? 0,
            maxInstanceCount: input.maxInstances ?? 2
          },
          containers: [
            {
              image: input.imageUri,
              ports: [{ name: "http1", containerPort: 8080 }],
              resources: { limits: { cpu: "1000m", memory: "512Mi" } },
              env: envEntries,
              startupProbe: {
                httpGet: { path: "/readyz", port: 8080 },
                initialDelaySeconds: 2,
                periodSeconds: 10,
                timeoutSeconds: 10,
                failureThreshold: 12
              },
              livenessProbe: {
                httpGet: { path: "/livez", port: 8080 },
                initialDelaySeconds: 15,
                periodSeconds: 30,
                timeoutSeconds: 5,
                failureThreshold: 3
              }
            }
          ]
        }
      };

      const patchRes = await fetchFn(
        `${baseUrl}/services/${encodeURIComponent(serviceName)}?allowMissing=true`,
        {
          method: "PATCH",
          headers: {
            Authorization: `Bearer ${token}`,
            "Content-Type": "application/json"
          },
          body: JSON.stringify(payload)
        }
      );

      if (!patchRes.ok) {
        const errText = await patchRes.text();
        throw new Error(`Cloud Run deploy '${serviceName}' misslyckades (HTTP ${patchRes.status}): ${errText}`);
      }

      const op = (await patchRes.json()) as CloudRunOperation;
      const doneOp = op.name && !op.done ? await waitForOperation(token, op.name) : op;
      let serviceUrl = doneOp.response?.uri || "";

      if (!serviceUrl) {
        const getRes = await fetchFn(`${baseUrl}/services/${encodeURIComponent(serviceName)}`, {
          headers: { Authorization: `Bearer ${token}` }
        });
        if (getRes.ok) {
          const svcBody = (await getRes.json()) as { uri?: string };
          serviceUrl = svcBody.uri || "";
        }
      }

      if (!serviceUrl) {
        throw new Error(`Cloud Run returnerade ingen URI för '${serviceName}'.`);
      }

      await setPublicInvoker(input.instanceId, input.allowPublicAccess);
      return { serviceName, serviceUrl };
    },

    setPublicInvokerAccess: setPublicInvoker,

    async deleteService(instanceId: string): Promise<void> {
      const token = await options.tokenProvider();
      const serviceName = `free-apm-${instanceId}`;
      const res = await fetchFn(`${baseUrl}/services/${encodeURIComponent(serviceName)}`, {
        method: "DELETE",
        headers: { Authorization: `Bearer ${token}` }
      });
      if (res.status === 404) return;
      if (!res.ok) {
        throw new Error(`Cloud Run delete '${serviceName}' misslyckades (HTTP ${res.status}).`);
      }
      const op = (await res.json()) as CloudRunOperation;
      if (op.name && !op.done) {
        await waitForOperation(token, op.name);
      }
    }
  };
}
