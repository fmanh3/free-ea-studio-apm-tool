(function () {
  "use strict";

  const TOKEN_KEY = "fleet_control_admin_token";
  let authToken = localStorage.getItem(TOKEN_KEY) || "";
  let publicConfig = null;
  let currentUser = null;
  let activeTab = "fleet";
  let gsiInitialized = false;

  const loginView = document.getElementById("login-view");
  const adminView = document.getElementById("admin-view");
  const userBar = document.getElementById("user-bar");
  const userLabel = document.getElementById("user-label");
  const roleBadge = document.getElementById("role-badge");
  const driverBadge = document.getElementById("driver-badge");
  const reapNowBtn = document.getElementById("reap-now-btn");
  const tabBtnFleet = document.getElementById("tab-btn-fleet");
  const tabBtnIam = document.getElementById("tab-btn-iam");
  const fleetPanel = document.getElementById("fleet-panel");
  const iamPanel = document.getElementById("iam-panel");
  const createInstanceCard = document.getElementById("create-instance-card");
  const rolloutCard = document.getElementById("rollout-card");
  const statusBanner = document.getElementById("status-banner");
  const loginHint = document.getElementById("login-hint");
  const generatedPwBox = document.getElementById("generated-pw-box");

  const kindSelect = document.getElementById("kind-select");
  const instanceIdInput = document.getElementById("instance-id-input");
  const ttlField = document.getElementById("ttl-field");
  const testPwRow = document.getElementById("test-pw-row");
  const sampleSeedOption = document.getElementById("sample-seed-option");
  const seedSelect = document.getElementById("seed-select");
  const snapshotField = document.getElementById("snapshot-field");
  const snapshotFile = document.getElementById("snapshot-file");
  const channelSelect = document.getElementById("channel-select");
  const releaseShaInput = document.getElementById("release-sha-input");
  const rolloutShaInput = document.getElementById("rollout-sha");
  const rootEmailInput = document.getElementById("root-email-input");
  const rootEmailLabel = document.getElementById("root-email-label");

  function showNotice(message, kind) {
    if (!message) {
      statusBanner.className = "notice hidden";
      statusBanner.textContent = "";
      return;
    }
    const cls = kind === "error" ? "notice notice-error" : kind === "ok" ? "notice notice-ok" : "notice";
    statusBanner.className = cls;
    statusBanner.textContent = message;
  }

  function clearChildren(el) {
    while (el.firstChild) {
      el.removeChild(el.firstChild);
    }
  }

  function createTextEl(tag, text, className) {
    const el = document.createElement(tag);
    if (className) el.className = className;
    el.textContent = text;
    return el;
  }

  function isSafeHttpUrl(raw) {
    if (!raw) return false;
    try {
      const u = new URL(raw);
      return u.protocol === "https:" || u.protocol === "http:";
    } catch {
      return false;
    }
  }

  function readFileAsBase64(file) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => {
        const result = String(reader.result || "");
        const comma = result.indexOf(",");
        resolve(comma >= 0 ? result.slice(comma + 1) : result);
      };
      reader.onerror = () => reject(new Error("Kunde inte läsa vald snapshot-fil."));
      reader.readAsDataURL(file);
    });
  }

  async function apiFetch(path, opts) {
    const headers = Object.assign(
      { "Content-Type": "application/json" },
      authToken ? { Authorization: "Bearer " + authToken } : {},
      (opts && opts.headers) || {}
    );
    const res = await fetch(path, Object.assign({}, opts || {}, { headers }));
    if (res.status === 401 && path.startsWith("/api/admin/") && path !== "/api/admin/auth/oidc") {
      authToken = "";
      localStorage.removeItem(TOKEN_KEY);
      renderAuthState(null);
      throw new Error("Sessionen har gått ut. Logga in igen.");
    }
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error(data.error || "Anropet misslyckades (HTTP " + res.status + ").");
    }
    return data;
  }

  function syncFormKind() {
    const isEphem = kindSelect.value === "ephemeral";
    ttlField.classList.toggle("hidden", !isEphem);
    testPwRow.classList.toggle("hidden", !isEphem);
    sampleSeedOption.disabled = !isEphem;
    if (!isEphem && seedSelect.value === "sample-landscape") {
      seedSelect.value = "empty";
    }
    if (!instanceIdInput.value || instanceIdInput.value === "ephem-demo" || instanceIdInput.value === "cust-demo") {
      instanceIdInput.placeholder = isEphem ? "ephem-demo" : "cust-demo";
    }
    if (!isEphem && channelSelect.value === "pinned") {
      channelSelect.value = "stable";
    } else if (isEphem) {
      channelSelect.value = "pinned";
    }
    if (rootEmailLabel) {
      rootEmailLabel.textContent = isEphem
        ? "Root-konto i målinstansen (förifyllt med skapare)"
        : "Root-konto i målinstansen (obligatorisk kund-Root)";
    }
    if (isEphem && currentUser && (!rootEmailInput.value || rootEmailInput.dataset.autoFilled === "true")) {
      rootEmailInput.value = currentUser.email || "";
      rootEmailInput.dataset.autoFilled = "true";
    } else if (!isEphem && rootEmailInput.dataset.autoFilled === "true") {
      rootEmailInput.value = "";
      rootEmailInput.dataset.autoFilled = "false";
    }
  }

  function syncSeedField() {
    snapshotField.classList.toggle("hidden", seedSelect.value !== "archive-snapshot");
  }

  function hasPerm(perm) {
    return Boolean(currentUser && Array.isArray(currentUser.permissions) && currentUser.permissions.includes(perm));
  }

  function setActiveTab(nextTab) {
    activeTab = nextTab === "iam" && hasPerm("fleet.iam.admin") ? "iam" : "fleet";
    const showIam = activeTab === "iam";
    fleetPanel.classList.toggle("hidden", showIam);
    iamPanel.classList.toggle("hidden", !showIam);
    tabBtnFleet.classList.toggle("active", !showIam);
    tabBtnIam.classList.toggle("active", showIam);
  }

  function renderAuthState(user) {
    currentUser = user && authToken ? user : null;
    if (currentUser) {
      loginView.classList.add("hidden");
      adminView.classList.remove("hidden");
      userBar.classList.remove("hidden");
      userLabel.textContent = currentUser.name + " (" + currentUser.email + ")";
      roleBadge.textContent = currentUser.isRoot
        ? "Root"
        : (currentUser.roleLabels || []).join(", ") || "Begränsad";
      roleBadge.className = currentUser.isRoot ? "badge badge-prod" : "badge badge-stage";

      const canEphem = hasPerm("fleet.ephemeral.manage");
      const canCust = hasPerm("fleet.customer.manage");
      const canRollout = hasPerm("fleet.rollout.execute");
      const canIam = hasPerm("fleet.iam.admin");

      reapNowBtn.classList.toggle("hidden", !canEphem);
      createInstanceCard.classList.toggle("hidden", !canEphem && !canCust);
      rolloutCard.classList.toggle("hidden", !canRollout);
      tabBtnIam.classList.toggle("hidden", !canIam);

      const ephemOpt = kindSelect.querySelector("option[value='ephemeral']");
      const custOpt = kindSelect.querySelector("option[value='customer']");
      if (ephemOpt) ephemOpt.disabled = !canEphem;
      if (custOpt) custOpt.disabled = !canCust;
      if (kindSelect.value === "ephemeral" && !canEphem && canCust) {
        kindSelect.value = "customer";
        syncFormKind();
      } else if (kindSelect.value === "customer" && !canCust && canEphem) {
        kindSelect.value = "ephemeral";
        syncFormKind();
      }

      if (!canIam && activeTab === "iam") {
        setActiveTab("fleet");
      }
      syncFormKind();
    } else {
      loginView.classList.remove("hidden");
      adminView.classList.add("hidden");
      userBar.classList.add("hidden");
      userLabel.textContent = "";
      roleBadge.textContent = "";
      roleBadge.className = "badge hidden";
      tabBtnIam.classList.add("hidden");
      setActiveTab("fleet");
      if (iamController) {
        iamController.reset();
      }
    }
  }

  function formatRemainingTtl(expiresAtIso) {
    if (!expiresAtIso) return "Ingen TTL";
    const diffMs = Date.parse(expiresAtIso) - Date.now();
    if (!Number.isFinite(diffMs)) return expiresAtIso;
    if (diffMs <= 0) return "Utgången (" + new Date(expiresAtIso).toLocaleString("sv-SE") + ")";
    const mins = Math.round(diffMs / 60000);
    if (mins < 120) return mins + " min kvar";
    return (diffMs / 3600000).toFixed(1) + " h kvar";
  }

  function addActionButton(container, label, className, handler) {
    const btn = createTextEl("button", label, className);
    btn.type = "button";
    btn.addEventListener("click", handler);
    container.appendChild(btn);
  }

  async function runInstanceAction(path, body, okMessage) {
    try {
      showNotice("Arbetar...", "info");
      await apiFetch(path, {
        method: "POST",
        body: body ? JSON.stringify(body) : "{}"
      });
      showNotice(okMessage, "ok");
      await loadOverview();
    } catch (err) {
      showNotice(err.message || String(err), "error");
    }
  }

  function renderInstances(instances) {
    const tbody = document.getElementById("instances-tbody");
    clearChildren(tbody);
    if (!instances || instances.length === 0) {
      const tr = document.createElement("tr");
      const td = createTextEl("td", "Inga instanser registrerade ännu.", "muted");
      td.colSpan = 5;
      tr.appendChild(td);
      tbody.appendChild(tr);
      return;
    }

    for (const inst of instances) {
      const tr = document.createElement("tr");

      // Col 1: ID + badge
      const tdId = document.createElement("td");
      tdId.appendChild(createTextEl("div", inst.displayName));
      const badgeCls = inst.kind === "ephemeral" ? "badge badge-stage" : "badge badge-prod";
      const prefix = inst.appEnv === "staging" ? "STAGE" : "PROD";
      tdId.appendChild(createTextEl("span", prefix + " · " + inst.instanceId, badgeCls));
      tr.appendChild(tdId);

      // Col 2: Status + URL
      const tdUrl = document.createElement("td");
      const statusCls =
        inst.status === "failed" || inst.status === "expired_cleaned" || inst.status === "decommissioned"
          ? "badge badge-warn"
          : "badge";
      tdUrl.appendChild(createTextEl("div", inst.status, statusCls));
      if (isSafeHttpUrl(inst.serviceUrl)) {
        const link = createTextEl("a", inst.serviceUrl, "btn-link");
        link.href = inst.serviceUrl;
        link.target = "_blank";
        link.rel = "noopener noreferrer";
        link.style.display = "inline-block";
        link.style.marginTop = "6px";
        tdUrl.appendChild(link);
      }
      tr.appendChild(tdUrl);

      // Col 3: Channel + SHA
      const tdSha = document.createElement("td");
      tdSha.appendChild(createTextEl("div", "kanal: " + inst.releaseChannel, "muted"));
      tdSha.appendChild(createTextEl("div", (inst.currentReleaseSha || "").slice(0, 7), "mono"));
      tr.appendChild(tdSha);

      // Col 4: TTL or Archive receipt
      const tdMeta = document.createElement("td");
      if (inst.kind === "ephemeral") {
        tdMeta.appendChild(createTextEl("div", formatRemainingTtl(inst.expiresAt)));
        if (inst.expiresAt) {
          tdMeta.appendChild(createTextEl("div", new Date(inst.expiresAt).toLocaleString("sv-SE"), "muted"));
        }
      } else if (inst.archiveGcsUri) {
        tdMeta.appendChild(createTextEl("div", "Arkiv: " + inst.archiveGcsUri, "mono"));
        if (inst.archiveSha256) {
          tdMeta.appendChild(createTextEl("div", "SHA-256: " + inst.archiveSha256.slice(0, 16) + "...", "muted mono"));
        }
      } else {
        tdMeta.appendChild(createTextEl("div", "Domäner: " + (inst.allowedDomains || []).join(", "), "muted"));
      }
      tr.appendChild(tdMeta);

      // Col 5: Actions
      const tdAct = document.createElement("td");
      const row = document.createElement("div");
      row.className = "actions-row";
      row.style.marginTop = "0";

      const canManageKind =
        inst.kind === "ephemeral" ? hasPerm("fleet.ephemeral.manage") : hasPerm("fleet.customer.manage");

      if (inst.status === "active") {
        if (hasPerm("fleet.read")) {
          addActionButton(row, "Hälsocheck", "", async () => {
            try {
              const h = await apiFetch("/api/admin/instances/" + encodeURIComponent(inst.instanceId) + "/health");
              showNotice(
                inst.instanceId + ": ready=" + String(h.ready) + " (sha=" + (h.releaseSha ? String(h.releaseSha).slice(0, 7) : "-") + ")",
                h.ready ? "ok" : "error"
              );
            } catch (err) {
              showNotice(err.message || String(err), "error");
            }
          });
        }
        if (canManageKind) {
          addActionButton(row, "Pausa", "", () =>
            runInstanceAction("/api/admin/instances/" + encodeURIComponent(inst.instanceId) + "/suspend", {}, "Pausade " + inst.instanceId)
          );
        }
      } else if (inst.status === "suspended" && canManageKind) {
        addActionButton(row, "Återuppta", "primary", () =>
          runInstanceAction("/api/admin/instances/" + encodeURIComponent(inst.instanceId) + "/resume", {}, "Återupptog " + inst.instanceId)
        );
      }

      if (inst.kind === "ephemeral" && (inst.status === "active" || inst.status === "suspended") && hasPerm("fleet.ephemeral.manage")) {
        addActionButton(row, "+4h TTL", "", () =>
          runInstanceAction(
            "/api/admin/instances/" + encodeURIComponent(inst.instanceId) + "/extend-ttl",
            { additionalHours: 4 },
            "Förlängde TTL med 4h för " + inst.instanceId
          )
        );
        addActionButton(row, "Radera nu", "danger", () =>
          runInstanceAction(
            "/api/admin/instances/" + encodeURIComponent(inst.instanceId) + "/delete-ephemeral",
            {},
            "Raderade throwaway-miljön " + inst.instanceId
          )
        );
      }

      if (inst.kind === "customer" && (inst.status === "active" || inst.status === "suspended") && hasPerm("fleet.customer.manage")) {
        addActionButton(row, "Avveckla med arkiv", "danger", () =>
          runInstanceAction(
            "/api/admin/instances/" + encodeURIComponent(inst.instanceId) + "/offboard",
            {},
            "Avvecklade " + inst.instanceId + " med verifierad GCS-backup"
          )
        );
      }

      if (inst.kind === "customer" && inst.status === "decommissioned" && inst.archiveGcsUri && hasPerm("fleet.customer.manage")) {
        addActionButton(row, "Återöppna (Re-hydrate)", "primary", () =>
          runInstanceAction(
            "/api/admin/instances/" + encodeURIComponent(inst.instanceId) + "/rehydrate",
            {},
            "Återöppnade " + inst.instanceId + " från GCS-arkiv"
          )
        );
      }

      tdAct.appendChild(row);
      tr.appendChild(tdAct);
      tbody.appendChild(tr);
    }
  }

  function renderAuditEvents(events) {
    const tbody = document.getElementById("audit-tbody");
    clearChildren(tbody);
    if (!events || events.length === 0) {
      const tr = document.createElement("tr");
      const td = createTextEl("td", "Inga händelser loggade ännu.", "muted");
      td.colSpan = 5;
      tr.appendChild(td);
      tbody.appendChild(tr);
      return;
    }
    for (const evt of events.slice(0, 30)) {
      const tr = document.createElement("tr");
      tr.appendChild(createTextEl("td", new Date(evt.createdAt).toLocaleString("sv-SE"), "muted"));
      tr.appendChild(createTextEl("td", evt.instanceId, "mono"));
      tr.appendChild(createTextEl("td", evt.eventType, "badge"));
      tr.appendChild(createTextEl("td", evt.actorEmail));
      tr.appendChild(createTextEl("td", JSON.stringify(evt.details || {}), "mono muted"));
      tbody.appendChild(tr);
    }
  }

  function renderChannels(channels) {
    const el = document.getElementById("channels-summary");
    if (!channels || channels.length === 0) {
      el.textContent = "Inga utrullningar har körts via kanaler ännu.";
      return;
    }
    el.textContent = channels
      .map(c => c.channel + ": " + c.targetReleaseSha.slice(0, 7) + " (" + c.updatedBy + ")")
      .join(" | ");
  }

  async function loadOverview() {
    const data = await apiFetch("/api/admin/overview");
    renderInstances(data.instances);
    renderAuditEvents(data.auditEvents);
    renderChannels(data.channels);
    if (data.defaultReleaseSha && !releaseShaInput.value) {
      releaseShaInput.value = data.defaultReleaseSha;
    }
    if (data.defaultReleaseSha && !rolloutShaInput.value) {
      rolloutShaInput.value = data.defaultReleaseSha;
    }
  }

  function initGoogleButton() {
    if (gsiInitialized || !publicConfig || !publicConfig.googleClientId) return;
    if (!window.google || !window.google.accounts || !window.google.accounts.id) return;
    gsiInitialized = true;
    window.google.accounts.id.initialize({
      client_id: publicConfig.googleClientId,
      callback: async function (response) {
        try {
          showNotice("Verifierar adminbehörighet...", "info");
          const data = await apiFetch("/api/admin/auth/oidc", {
            method: "POST",
            body: JSON.stringify({ idToken: response.credential })
          });
          authToken = data.token;
          localStorage.setItem(TOKEN_KEY, authToken);
          renderAuthState(data.user);
          showNotice("", "");
          await loadOverview();
        } catch (err) {
          showNotice(err.message || "Inloggning misslyckades.", "error");
        }
      }
    });
    window.google.accounts.id.renderButton(document.getElementById("google-signin-button"), {
      theme: "outline",
      size: "large",
      text: "signin_with",
      width: 280
    });
  }

  document.getElementById("create-form").addEventListener("submit", async function (e) {
    e.preventDefault();
    generatedPwBox.classList.add("hidden");
    const kind = kindSelect.value;
    const submitBtn = document.getElementById("create-submit-btn");
    submitBtn.disabled = true;
    try {
      showNotice("Provisionerar miljö (DB + secrets + Cloud Run + /readyz)...", "info");
      let snapshotBase64;
      if (seedSelect.value === "archive-snapshot") {
        const file = snapshotFile.files && snapshotFile.files[0];
        if (!file) throw new Error("Välj en .json.gz-snapshot-fil först.");
        snapshotBase64 = await readFileAsBase64(file);
      }
      const payload = {
        instanceId: instanceIdInput.value.trim(),
        kind: kind,
        displayName: document.getElementById("display-name-input").value.trim(),
        allowedDomains: document.getElementById("domains-input").value.trim(),
        rootAdminEmail: rootEmailInput.value.trim(),
        releaseSha: releaseShaInput.value.trim(),
        releaseChannel: channelSelect.value,
        ttlHours: kind === "ephemeral" ? Number(document.getElementById("ttl-input").value) : undefined,
        seedMode: seedSelect.value,
        snapshotBase64: snapshotBase64,
        enableTestPassword: kind === "ephemeral" && document.getElementById("test-pw-checkbox").checked
      };
      const res = await apiFetch("/api/admin/instances", {
        method: "POST",
        body: JSON.stringify(payload)
      });
      if (res.generatedTestPassword) {
        generatedPwBox.textContent =
          "Engångs-testlösenord för " + res.instance.instanceId + ": " + res.generatedTestPassword;
        generatedPwBox.classList.remove("hidden");
      }
      showNotice("Miljön " + res.instance.instanceId + " är nu redo!", "ok");
      await loadOverview();
    } catch (err) {
      showNotice(err.message || String(err), "error");
    } finally {
      submitBtn.disabled = false;
    }
  });

  document.getElementById("rollout-form").addEventListener("submit", async function (e) {
    e.preventDefault();
    const btn = document.getElementById("rollout-submit-btn");
    btn.disabled = true;
    try {
      showNotice("Kör vågutrullning...", "info");
      const res = await apiFetch("/api/admin/rollouts", {
        method: "POST",
        body: JSON.stringify({
          channel: document.getElementById("rollout-channel").value,
          targetSha: rolloutShaInput.value.trim(),
          batchSize: Number(document.getElementById("rollout-batch").value)
        })
      });
      showNotice(
        "Utrullning klar (" +
          res.channel +
          "): uppdaterade=" +
          res.updated.length +
          ", återställda=" +
          res.rolledBack.length,
        res.rolledBack.length > 0 ? "error" : "ok"
      );
      await loadOverview();
    } catch (err) {
      showNotice(err.message || String(err), "error");
    } finally {
      btn.disabled = false;
    }
  });

  const iamController =
    typeof window.initFleetIamPanel === "function"
      ? window.initFleetIamPanel({
          apiFetch,
          showNotice,
          clearChildren,
          createTextEl,
          addActionButton
        })
      : null;

  tabBtnFleet.addEventListener("click", () => {
    setActiveTab("fleet");
  });
  tabBtnIam.addEventListener("click", async () => {
    setActiveTab("iam");
    if (iamController) {
      try {
        await iamController.loadSummary();
      } catch (err) {
        showNotice(err.message || String(err), "error");
      }
    }
  });

  document.getElementById("refresh-btn").addEventListener("click", () => {
    const loader =
      activeTab === "iam" && iamController ? iamController.loadSummary() : loadOverview();
    loader.catch(err => showNotice(err.message || String(err), "error"));
  });
  document.getElementById("reap-now-btn").addEventListener("click", async () => {
    try {
      const res = await apiFetch("/api/admin/reap-expired", { method: "POST", body: "{}" });
      showNotice("TTL-städning slutförd: " + res.cleanedInstanceIds.length + " utgångna miljöer raderade.", "ok");
      await loadOverview();
    } catch (err) {
      showNotice(err.message || String(err), "error");
    }
  });
  document.getElementById("logout-btn").addEventListener("click", async () => {
    try {
      await apiFetch("/api/admin/auth/logout", { method: "POST", body: "{}" });
    } catch {
      // Ignore network errors when clearing local token
    }
    authToken = "";
    localStorage.removeItem(TOKEN_KEY);
    renderAuthState(null);
    initGoogleButton();
  });

  kindSelect.addEventListener("change", syncFormKind);
  seedSelect.addEventListener("change", syncSeedField);
  rootEmailInput.addEventListener("input", () => {
    rootEmailInput.dataset.autoFilled = "false";
  });
  syncFormKind();
  syncSeedField();

  (async function bootstrap() {
    try {
      publicConfig = await apiFetch("/api/public/config");
      if (publicConfig.dbDriver) {
        driverBadge.textContent = "DB: " + publicConfig.dbDriver;
        driverBadge.classList.remove("hidden");
      }
      if (!publicConfig.googleClientId) {
        loginHint.textContent = "GOOGLE_CLIENT_ID är inte konfigurerad i kontrollplanet.";
      } else if (!publicConfig.adminAllowlistConfigured) {
        loginHint.textContent = "Varning: CONTROL_ADMIN_EMAILS är tom — alla inloggningar nekas.";
      }

      if (authToken) {
        try {
          const me = await apiFetch("/api/admin/auth/me");
          renderAuthState(me.user);
          await loadOverview();
          return;
        } catch {
          authToken = "";
          localStorage.removeItem(TOKEN_KEY);
        }
      }
      renderAuthState(null);
      const timer = setInterval(() => {
        if (gsiInitialized) {
          clearInterval(timer);
          return;
        }
        initGoogleButton();
      }, 250);
      initGoogleButton();
    } catch (err) {
      showNotice(err.message || "Kunde inte kontakta kontrollplanet.", "error");
    }
  })();
})();
