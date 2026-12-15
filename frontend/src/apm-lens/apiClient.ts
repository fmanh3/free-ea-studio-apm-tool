/**
 * Centraliserad API-klienthjälpare för hela frontend-applikationen (Issue #129).
 * Ersätter 17 duplicerade lokala `getApiUrl`-definitioner.
 */
export function getApiUrl(path: string): string {
  const isDev =
    typeof window !== "undefined" &&
    window.location.hostname === "localhost" &&
    window.location.port !== "8080";
  const base = isDev ? "http://localhost:8080" : "";
  return `${base}${path}`;
}

export function getAuthHeaders(includeJsonContentType = true): Record<string, string> {
  const headers: Record<string, string> = {};
  if (includeJsonContentType) {
    headers["Content-Type"] = "application/json";
  }
  if (typeof localStorage !== "undefined") {
    const token = localStorage.getItem("labb_token");
    if (token) {
      headers.Authorization = `Bearer ${token}`;
    }
  }
  return headers;
}
