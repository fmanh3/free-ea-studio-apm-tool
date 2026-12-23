(function () {
  "use strict";

  const statusEl = document.getElementById("broker-status");
  const badgeEl = document.getElementById("broker-instance-badge");
  const descEl = document.getElementById("broker-target-desc");
  const btnEl = document.getElementById("broker-google-button");
  let brokerContext = null;

  function showStatus(msg, isError) {
    if (!msg) {
      statusEl.className = "notice hidden";
      statusEl.textContent = "";
      return;
    }
    statusEl.className = isError ? "notice notice-error" : "notice notice-ok";
    statusEl.textContent = msg;
  }

  async function completeBrokerLogin(idToken) {
    try {
      showStatus("Utfärdar 60s engångsbiljett...", false);
      const res = await fetch("/auth/broker/complete", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          instanceId: brokerContext.instanceId,
          idToken: idToken,
          returnOrigin: brokerContext.expectedOrigin
        })
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.success || !data.redirectUrl) {
        throw new Error(data.error || "Kunde inte utfärda SSO-biljett.");
      }
      const targetUrl = new URL(data.redirectUrl);
      if (targetUrl.origin !== brokerContext.expectedOrigin) {
        throw new Error("Omdirigeringsursprung matchar inte verifierad instans.");
      }
      window.location.replace(targetUrl.toString());
    } catch (err) {
      showStatus(err.message || String(err), true);
    }
  }

  (async function initBroker() {
    const params = new URLSearchParams(window.location.search);
    const instanceId = params.get("instance") || "";
    const returnOrigin = params.get("return_origin") || "";
    const ctxUrl = new URL("/api/public/broker-context", window.location.origin);
    ctxUrl.searchParams.set("instance", instanceId);
    if (returnOrigin) {
      ctxUrl.searchParams.set("return_origin", returnOrigin);
    }

    try {
      const res = await fetch(ctxUrl.toString());
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.error || "Målinstansen kunde inte verifieras.");
      }
      brokerContext = data;
      const prefix = data.appEnv === "staging" ? "STAGE" : "PROD";
      badgeEl.className = data.kind === "ephemeral" ? "badge badge-stage" : "badge badge-prod";
      badgeEl.textContent = prefix + " · " + data.instanceId;
      descEl.textContent = "Logga in med Google för att fortsätta till " + data.displayName + " (" + data.expectedOrigin + ").";

      if (!data.googleClientId) {
        throw new Error("GOOGLE_CLIENT_ID är inte konfigurerad i kontrollplanet.");
      }

      const timer = setInterval(() => {
        if (!window.google || !window.google.accounts || !window.google.accounts.id) return;
        clearInterval(timer);
        window.google.accounts.id.initialize({
          client_id: data.googleClientId,
          callback: function (resp) {
            void completeBrokerLogin(resp.credential);
          }
        });
        window.google.accounts.id.renderButton(btnEl, {
          theme: "outline",
          size: "large",
          text: "signin_with",
          width: 280
        });
      }, 200);
    } catch (err) {
      badgeEl.className = "badge badge-warn";
      badgeEl.textContent = "Ogiltig begäran";
      showStatus(err.message || String(err), true);
    }
  })();
})();
