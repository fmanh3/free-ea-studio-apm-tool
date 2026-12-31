import type { WsTicketResponseDto } from "./dto";

export const WS_CLOSE_UNAUTHORIZED = 4401;
export const WS_CLOSE_FORBIDDEN = 4403;
export const WS_CLOSE_SERVICE_UNAVAILABLE = 4503;
export const WS_TICKET_TTL_MS = 60_000;

export type WsCollabStatus =
  | "connecting"
  | "synced"
  | "disconnected"
  | "unauthorized"
  | "unavailable";

export type TicketFetchOutcome =
  | { ok: true; ticket: string; expiresInMs: number }
  | { ok: false; kind: "unauthorized" | "unavailable" | "network"; message: string };

export interface ManagedWsProviderLike {
  params: Record<string, string>;
  synced: boolean;
  connect(): void;
  disconnect(): void;
  destroy(): void;
  on(event: string, cb: (...args: unknown[]) => void): void;
}

export interface StartTicketedYjsConnectionOptions {
  hasSessionToken: boolean;
  fetchTicket: () => Promise<TicketFetchOutcome>;
  provider: ManagedWsProviderLike;
  onStatusChange: (status: WsCollabStatus, errorMessage: string | null) => void;
  onUnauthorized?: () => void;
  initialRetryDelayMs?: number;
  maxRetryDelayMs?: number;
}

export interface TicketedYjsConnectionHandle {
  retryNow: () => void;
  destroy: () => void;
}

export function normalizeWsBaseUrl(rawWsUrl: string): string {
  let end = rawWsUrl.length;
  while (end > 0 && rawWsUrl.charCodeAt(end - 1) === 47) {
    end -= 1;
  }
  return rawWsUrl.slice(0, end);
}

export function buildYjsRoomName(boardId: string, pageId: string): string {
  return `${boardId}-${pageId}`;
}

export async function fetchWsTicketFromApi(params: {
  apiTicketUrl: string;
  sessionToken: string | null | undefined;
  fetchImpl?: typeof fetch;
}): Promise<TicketFetchOutcome> {
  const token = typeof params.sessionToken === "string" ? params.sessionToken.trim() : "";
  if (!token) {
    return {
      ok: false,
      kind: "unauthorized",
      message: "Ingen aktiv session – logga in för realtidssamarbete."
    };
  }

  const doFetch = params.fetchImpl ?? fetch;
  try {
    const res = await doFetch(params.apiTicketUrl, {
      method: "POST",
      headers: { Authorization: `Bearer ${token}` }
    });

    if (res.status === 401 || res.status === 403) {
      return {
        ok: false,
        kind: "unauthorized",
        message: "Sessionen har löpt ut eller återkallats. Logga in på nytt för realtidssamarbete."
      };
    }

    if (res.status === 503) {
      return {
        ok: false,
        kind: "unavailable",
        message: "Realtidssynk är tillfälligt otillgänglig (503) – ändringar lagras lokalt i fliken."
      };
    }

    if (!res.ok) {
      return {
        ok: false,
        kind: "network",
        message: `Kunde inte hämta WebSocket-biljett (HTTP ${res.status}) – försöker återansluta…`
      };
    }

    const body = (await res.json()) as Partial<WsTicketResponseDto>;
    if (
      typeof body?.ticket !== "string" ||
      body.ticket.trim().length === 0 ||
      typeof body.expiresInMs !== "number"
    ) {
      return {
        ok: false,
        kind: "network",
        message: "Ogiltigt svar vid hämtning av WebSocket-biljett."
      };
    }

    return { ok: true, ticket: body.ticket, expiresInMs: body.expiresInMs };
  } catch {
    return {
      ok: false,
      kind: "network",
      message: "Nätverksfel vid hämtning av WebSocket-biljett – försöker återansluta…"
    };
  }
}

function extractCloseCode(closeEventArg: unknown): number {
  if (closeEventArg && typeof closeEventArg === "object" && "code" in closeEventArg) {
    const code = (closeEventArg as { code?: unknown }).code;
    if (typeof code === "number" && Number.isFinite(code)) {
      return code;
    }
  }
  return 1006;
}

/**
 * Hanterar hela livscykeln för biljettbaserad Yjs WebSocket-anslutning:
 * hämtar ny engångsbiljett inför varje anslutning och återanslutning, stoppar
 * tysta loopar vid 4401 och exponerar tydlig anslutningsstatus (ADR 0004 & 0005).
 */
export function startTicketedYjsConnection(
  options: StartTicketedYjsConnectionOptions
): TicketedYjsConnectionHandle {
  const initialDelay = options.initialRetryDelayMs ?? 300;
  const maxDelay = options.maxRetryDelayMs ?? 5_000;
  let destroyed = false;
  let connectInFlight = false;
  let attempt = 0;
  let consecutive4401 = 0;
  let retryTimer: ReturnType<typeof setTimeout> | null = null;

  function clearRetryTimer(): void {
    if (retryTimer !== null) {
      clearTimeout(retryTimer);
      retryTimer = null;
    }
  }

  function scheduleReconnect(delayOverrideMs?: number): void {
    if (destroyed) return;
    clearRetryTimer();
    const backoff = Math.min(maxDelay, initialDelay * Math.pow(2, Math.max(0, attempt - 1)));
    const delayMs = delayOverrideMs ?? backoff;
    retryTimer = setTimeout(() => {
      retryTimer = null;
      void connectWithFreshTicket();
    }, delayMs);
  }

  async function connectWithFreshTicket(): Promise<void> {
    if (destroyed || connectInFlight) return;
    connectInFlight = true;
    try {
      if (attempt === 0) {
        options.onStatusChange("connecting", null);
      }

      const outcome = await options.fetchTicket();
      if (destroyed) return;

      if (!outcome.ok) {
        if (outcome.kind === "unauthorized") {
          options.onStatusChange("unauthorized", outcome.message);
          options.onUnauthorized?.();
          return;
        }
        attempt += 1;
        if (outcome.kind === "unavailable") {
          options.onStatusChange("unavailable", outcome.message);
        } else {
          options.onStatusChange(
            "disconnected",
            attempt >= 2 ? outcome.message : "Realtidssynk ansluter…"
          );
        }
        scheduleReconnect();
        return;
      }

      const nextParams: Record<string, string> = { ...options.provider.params, ticket: outcome.ticket };
      delete nextParams.token;
      options.provider.params = nextParams;
      options.provider.connect();
    } finally {
      connectInFlight = false;
    }
  }

  options.provider.on("sync", (isSynced: unknown) => {
    if (destroyed) return;
    if (isSynced === true) {
      attempt = 0;
      consecutive4401 = 0;
      options.onStatusChange("synced", null);
    }
  });

  options.provider.on("connection-close", (closeEvent: unknown) => {
    if (destroyed) return;
    const code = extractCloseCode(closeEvent);

    if (code === WS_CLOSE_FORBIDDEN) {
      options.onStatusChange(
        "unauthorized",
        "Åtkomst nekad till ritytans realtidssynk (4403)."
      );
      options.onUnauthorized?.();
      return;
    }

    if (code === WS_CLOSE_UNAUTHORIZED) {
      if (consecutive4401 === 0) {
        consecutive4401 += 1;
        void connectWithFreshTicket();
        return;
      }
      options.onStatusChange(
        "unauthorized",
        "Realtidsanslutningen avvisades (4401). Logga in på nytt för att aktivera samtidig redigering."
      );
      options.onUnauthorized?.();
      return;
    }

    attempt += 1;
    if (code === WS_CLOSE_SERVICE_UNAVAILABLE) {
      options.onStatusChange(
        "unavailable",
        "Realtidssynk är tillfälligt otillgänglig (503) – återansluter automatiskt…"
      );
      scheduleReconnect();
      return;
    }

    options.onStatusChange(
      "disconnected",
      attempt >= 2
        ? "Realtidsanslutningen till Yjs är bruten – ändringar sparas lokalt tills synk återupprättas."
        : null
    );
    scheduleReconnect();
  });

  if (!options.hasSessionToken) {
    options.onStatusChange(
      "unauthorized",
      "Ingen aktiv session – logga in för att aktivera realtidssamarbete."
    );
  } else {
    void connectWithFreshTicket();
  }

  return {
    retryNow: () => {
      if (destroyed) return;
      clearRetryTimer();
      attempt = 0;
      consecutive4401 = 0;
      void connectWithFreshTicket();
    },
    destroy: () => {
      destroyed = true;
      clearRetryTimer();
      options.provider.destroy();
    }
  };
}
