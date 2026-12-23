const GCP_METADATA_TOKEN_URL =
  "http://metadata.google.internal/computeMetadata/v1/instance/service-accounts/default/token";

export type GcpTokenProvider = () => Promise<string>;

export function createMetadataGcpTokenProvider(
  fetchImpl: typeof fetch = fetch
): GcpTokenProvider {
  let cachedToken = "";
  let cachedExpiresAtMs = 0;

  return async () => {
    const envToken = process.env.GCP_ACCESS_TOKEN?.trim();
    if (envToken) {
      return envToken;
    }

    const now = Date.now();
    if (cachedToken && now + 60_000 < cachedExpiresAtMs) {
      return cachedToken;
    }

    const res = await fetchImpl(GCP_METADATA_TOKEN_URL, {
      headers: { "Metadata-Flavor": "Google" }
    });
    if (!res.ok) {
      throw new Error(`Kunde inte hämta GCP metadata access token (HTTP ${res.status}).`);
    }
    const body = (await res.json()) as { access_token?: string; expires_in?: number };
    if (!body.access_token) {
      throw new Error("GCP metadata-servern returnerade ingen access_token.");
    }
    cachedToken = body.access_token;
    cachedExpiresAtMs = now + Number(body.expires_in ?? 300) * 1000;
    return cachedToken;
  };
}
