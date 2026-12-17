/**
 * Centraliserad API-klienthjälpare för hela frontend-applikationen (Issue #129 & #139).
 * Ersätter duplicerade lokala `getApiUrl`-definitioner och hanterar Bearer-headers,
 * autentiserade binärnedladdningar (.xlsx) samt utgångna sessioner (401).
 */
export const AUTH_EXPIRED_EVENT = "free-apm:auth-expired";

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

/**
 * Rensar utgången lokal session och meddelar rot-appen vid HTTP 401.
 */
export function notifyIfUnauthorized(res: Response): boolean {
  if (res.status === 401) {
    if (typeof localStorage !== "undefined") {
      localStorage.removeItem("labb_token");
      localStorage.removeItem("labb_user");
    }
    if (typeof window !== "undefined") {
      window.dispatchEvent(new CustomEvent(AUTH_EXPIRED_EVENT));
    }
    return true;
  }
  return false;
}

/**
 * Laddar ned en binärfil (t.ex. .xlsx RFI-kravmatris) med giltig Authorization Bearer-header
 * så att webbläsaren inte avvisas med HTTP 401 som vid oskyddade `<a href>`-länkar.
 */
export async function downloadAuthenticatedFile(path: string, fallbackFileName: string): Promise<void> {
  const res = await fetch(getApiUrl(path), {
    method: "GET",
    headers: getAuthHeaders(false)
  });

  if (notifyIfUnauthorized(res)) {
    throw new Error("Din session har löpt ut. Vänligen logga in på nytt.");
  }

  if (!res.ok) {
    let errText = `Nedladdning misslyckades (HTTP ${res.status}).`;
    try {
      const errJson = await res.json();
      if (errJson?.error) errText = String(errJson.error);
    } catch (parseErr) {
      console.warn("[downloadAuthenticatedFile] Kunde inte parsa JSON-felsvar:", parseErr);
      if (res.statusText) {
        errText = `${errText} (${res.statusText})`;
      }
    }
    throw new Error(errText);
  }

  let resolvedName = fallbackFileName;
  const disposition = res.headers.get("Content-Disposition") || "";
  const match = disposition.match(/filename="?([^";]+)"?/i);
  if (match && match[1]) {
    resolvedName = match[1].trim();
  }

  const blob = await res.blob();
  const objectUrl = URL.createObjectURL(blob);
  try {
    const link = document.createElement("a");
    link.href = objectUrl;
    link.download = resolvedName;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  } finally {
    setTimeout(() => URL.revokeObjectURL(objectUrl), 1000);
  }
}
