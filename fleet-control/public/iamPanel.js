(function () {
  "use strict";

  window.initFleetIamPanel = function initFleetIamPanel(deps) {
    const { apiFetch, showNotice, clearChildren, createTextEl, addActionButton } = deps;

    const userForm = document.getElementById("iam-invite-form");
    const userEmailInput = document.getElementById("iam-user-email");
    const userNameInput = document.getElementById("iam-user-name");
    const userGroupsBox = document.getElementById("iam-invite-groups");
    const userRolesBox = document.getElementById("iam-invite-roles");
    const userSubmitBtn = document.getElementById("iam-user-submit-btn");
    const userCancelBtn = document.getElementById("iam-user-cancel-btn");
    const usersTbody = document.getElementById("iam-users-tbody");

    const groupForm = document.getElementById("iam-group-form");
    const groupNameInput = document.getElementById("iam-group-name");
    const groupDescInput = document.getElementById("iam-group-desc");
    const groupRolesBox = document.getElementById("iam-group-roles");
    const groupSubmitBtn = document.getElementById("iam-group-submit-btn");
    const groupCancelBtn = document.getElementById("iam-group-cancel-btn");
    const groupsTbody = document.getElementById("iam-groups-tbody");

    const roleForm = document.getElementById("iam-role-form");
    const roleNameInput = document.getElementById("iam-role-name");
    const roleDescInput = document.getElementById("iam-role-desc");
    const rolePermsBox = document.getElementById("iam-role-perms");
    const roleSubmitBtn = document.getElementById("iam-role-submit-btn");
    const roleCancelBtn = document.getElementById("iam-role-cancel-btn");
    const rolesTbody = document.getElementById("iam-roles-tbody");

    let summaryState = null;
    let editingUserId = null;
    let editingGroupId = null;
    let editingRoleId = null;

    function readCheckedValues(container) {
      const inputs = container.querySelectorAll("input[type='checkbox']");
      const values = [];
      for (const input of inputs) {
        if (input.checked) {
          values.push(input.value);
        }
      }
      return values;
    }

    function renderCheckboxGrid(container, items, selectedValues) {
      clearChildren(container);
      const selected = new Set(selectedValues || []);
      for (const item of items) {
        const label = document.createElement("label");
        label.className = "checkbox-chip";
        const cb = document.createElement("input");
        cb.type = "checkbox";
        cb.value = item.value;
        cb.checked = selected.has(item.value);
        label.appendChild(cb);
        label.appendChild(createTextEl("span", item.label));
        container.appendChild(label);
      }
    }

    function resetUserForm() {
      editingUserId = null;
      userEmailInput.disabled = false;
      userEmailInput.value = "";
      userNameInput.value = "";
      userSubmitBtn.textContent = "Bjud in brukskonto";
      userCancelBtn.classList.add("hidden");
      if (summaryState) {
        renderUserSelectors([], []);
      }
    }

    function resetGroupForm() {
      editingGroupId = null;
      groupNameInput.value = "";
      groupDescInput.value = "";
      groupSubmitBtn.textContent = "Skapa rollgrupp";
      groupCancelBtn.classList.add("hidden");
      if (summaryState) {
        renderGroupSelectors([]);
      }
    }

    function resetRoleForm() {
      editingRoleId = null;
      roleNameInput.value = "";
      roleDescInput.value = "";
      roleSubmitBtn.textContent = "Skapa roll";
      roleCancelBtn.classList.add("hidden");
      if (summaryState) {
        renderRoleSelectors([]);
      }
    }

    function renderUserSelectors(selectedGroupIds, selectedRoleIds) {
      const groups = (summaryState && summaryState.roleGroups) || [];
      const roles = (summaryState && summaryState.roles) || [];
      renderCheckboxGrid(
        userGroupsBox,
        groups.map(g => ({ value: g.id, label: g.name })),
        selectedGroupIds
      );
      renderCheckboxGrid(
        userRolesBox,
        roles.map(r => ({ value: r.id, label: r.name })),
        selectedRoleIds
      );
    }

    function renderGroupSelectors(selectedRoleIds) {
      const roles = (summaryState && summaryState.roles) || [];
      renderCheckboxGrid(
        groupRolesBox,
        roles.map(r => ({ value: r.id, label: r.name })),
        selectedRoleIds
      );
    }

    function renderRoleSelectors(selectedPerms) {
      const perms = (summaryState && summaryState.permissions) || [];
      renderCheckboxGrid(
        rolePermsBox,
        perms.map(p => ({ value: p.key, label: p.label + " (" + p.key + ")" })),
        selectedPerms
      );
    }

    function renderUsersTable() {
      clearChildren(usersTbody);
      const users = (summaryState && summaryState.users) || [];
      if (users.length === 0) {
        const tr = document.createElement("tr");
        const td = createTextEl("td", "Inga brukskonton inbjudna ännu.", "muted");
        td.colSpan = 5;
        tr.appendChild(td);
        usersTbody.appendChild(tr);
        return;
      }

      const groupMap = new Map(((summaryState && summaryState.roleGroups) || []).map(g => [g.id, g.name]));
      const roleMap = new Map(((summaryState && summaryState.roles) || []).map(r => [r.id, r.name]));

      for (const user of users) {
        const tr = document.createElement("tr");
        const tdUser = document.createElement("td");
        tdUser.appendChild(createTextEl("div", user.displayName || user.email));
        tdUser.appendChild(createTextEl("div", user.email, "muted mono"));
        tr.appendChild(tdUser);

        const tdStatus = document.createElement("td");
        const statusCls =
          user.status === "active"
            ? "badge badge-prod"
            : user.status === "disabled"
            ? "badge badge-warn"
            : "badge badge-stage";
        tdStatus.appendChild(createTextEl("span", user.status, statusCls));
        tr.appendChild(tdStatus);

        const tdAssign = document.createElement("td");
        const labels = [
          ...user.groupIds.map(id => "Grupp: " + (groupMap.get(id) || id)),
          ...user.directRoleIds.map(id => "Roll: " + (roleMap.get(id) || id))
        ];
        tdAssign.appendChild(createTextEl("div", labels.length > 0 ? labels.join(", ") : "Inga", "muted"));
        tr.appendChild(tdAssign);

        const tdLast = document.createElement("td");
        tdLast.appendChild(
          createTextEl(
            "div",
            user.lastLoginAt ? new Date(user.lastLoginAt).toLocaleString("sv-SE") : "Aldrig inloggad",
            "muted"
          )
        );
        tr.appendChild(tdLast);

        const tdAct = document.createElement("td");
        const row = document.createElement("div");
        row.className = "actions-row";
        row.style.marginTop = "0";
        addActionButton(row, "Redigera", "", () => {
          editingUserId = user.id;
          userEmailInput.value = user.email;
          userEmailInput.disabled = true;
          userNameInput.value = user.displayName || "";
          userSubmitBtn.textContent = "Spara ändringar";
          userCancelBtn.classList.remove("hidden");
          renderUserSelectors(user.groupIds, user.directRoleIds);
        });
        if (user.status !== "disabled") {
          addActionButton(row, "Inaktivera", "danger", async () => {
            try {
              await apiFetch("/api/admin/iam/users/" + encodeURIComponent(user.id), {
                method: "PATCH",
                body: JSON.stringify({ status: "disabled" })
              });
              showNotice("Inaktiverade " + user.email + " och återkallade aktiva sessioner.", "ok");
              await loadSummary();
            } catch (err) {
              showNotice(err.message || String(err), "error");
            }
          });
        } else {
          addActionButton(row, "Aktivera", "primary", async () => {
            try {
              await apiFetch("/api/admin/iam/users/" + encodeURIComponent(user.id), {
                method: "PATCH",
                body: JSON.stringify({ status: "active" })
              });
              showNotice("Återaktiverade " + user.email + ".", "ok");
              await loadSummary();
            } catch (err) {
              showNotice(err.message || String(err), "error");
            }
          });
        }
        addActionButton(row, "Ta bort", "danger", async () => {
          try {
            await apiFetch("/api/admin/iam/users/" + encodeURIComponent(user.id), {
              method: "DELETE"
            });
            showNotice("Tog bort brukskontot " + user.email + ".", "ok");
            if (editingUserId === user.id) resetUserForm();
            await loadSummary();
          } catch (err) {
            showNotice(err.message || String(err), "error");
          }
        });
        tdAct.appendChild(row);
        tr.appendChild(tdAct);
        usersTbody.appendChild(tr);
      }
    }

    function renderGroupsTable() {
      clearChildren(groupsTbody);
      const groups = (summaryState && summaryState.roleGroups) || [];
      const roleMap = new Map(((summaryState && summaryState.roles) || []).map(r => [r.id, r.name]));
      for (const grp of groups) {
        const tr = document.createElement("tr");
        const tdName = document.createElement("td");
        tdName.appendChild(createTextEl("div", grp.name));
        if (grp.isSystem) {
          tdName.appendChild(createTextEl("span", "System", "badge badge-stage"));
        }
        if (grp.description) {
          tdName.appendChild(createTextEl("div", grp.description, "muted"));
        }
        tr.appendChild(tdName);

        const tdRoles = document.createElement("td");
        tdRoles.appendChild(
          createTextEl("div", grp.roleIds.map(id => roleMap.get(id) || id).join(", "), "muted")
        );
        tr.appendChild(tdRoles);

        const tdAct = document.createElement("td");
        const row = document.createElement("div");
        row.className = "actions-row";
        row.style.marginTop = "0";
        addActionButton(row, "Duplicera", "", async () => {
          try {
            await apiFetch("/api/admin/iam/groups/" + encodeURIComponent(grp.id) + "/duplicate", {
              method: "POST",
              body: "{}"
            });
            showNotice("Duplicerade rollgruppen " + grp.name + ".", "ok");
            await loadSummary();
          } catch (err) {
            showNotice(err.message || String(err), "error");
          }
        });
        if (!grp.isSystem) {
          addActionButton(row, "Redigera", "", () => {
            editingGroupId = grp.id;
            groupNameInput.value = grp.name;
            groupDescInput.value = grp.description || "";
            groupSubmitBtn.textContent = "Spara grupp";
            groupCancelBtn.classList.remove("hidden");
            renderGroupSelectors(grp.roleIds);
          });
          addActionButton(row, "Ta bort", "danger", async () => {
            try {
              await apiFetch("/api/admin/iam/groups/" + encodeURIComponent(grp.id), {
                method: "DELETE"
              });
              showNotice("Tog bort rollgruppen " + grp.name + ".", "ok");
              if (editingGroupId === grp.id) resetGroupForm();
              await loadSummary();
            } catch (err) {
              showNotice(err.message || String(err), "error");
            }
          });
        }
        tdAct.appendChild(row);
        tr.appendChild(tdAct);
        groupsTbody.appendChild(tr);
      }
    }

    function renderRolesTable() {
      clearChildren(rolesTbody);
      const roles = (summaryState && summaryState.roles) || [];
      for (const role of roles) {
        const tr = document.createElement("tr");
        const tdName = document.createElement("td");
        tdName.appendChild(createTextEl("div", role.name));
        if (role.isSystem) {
          tdName.appendChild(createTextEl("span", "System", "badge badge-stage"));
        }
        if (role.description) {
          tdName.appendChild(createTextEl("div", role.description, "muted"));
        }
        tr.appendChild(tdName);

        const tdPerms = document.createElement("td");
        tdPerms.appendChild(createTextEl("div", role.permissions.join(", "), "mono muted"));
        tr.appendChild(tdPerms);

        const tdAct = document.createElement("td");
        const row = document.createElement("div");
        row.className = "actions-row";
        row.style.marginTop = "0";
        addActionButton(row, "Duplicera", "", async () => {
          try {
            await apiFetch("/api/admin/iam/roles/" + encodeURIComponent(role.id) + "/duplicate", {
              method: "POST",
              body: "{}"
            });
            showNotice("Duplicerade rollen " + role.name + ".", "ok");
            await loadSummary();
          } catch (err) {
            showNotice(err.message || String(err), "error");
          }
        });
        if (!role.isSystem) {
          addActionButton(row, "Redigera", "", () => {
            editingRoleId = role.id;
            roleNameInput.value = role.name;
            roleDescInput.value = role.description || "";
            roleSubmitBtn.textContent = "Spara roll";
            roleCancelBtn.classList.remove("hidden");
            renderRoleSelectors(role.permissions);
          });
          addActionButton(row, "Ta bort", "danger", async () => {
            try {
              await apiFetch("/api/admin/iam/roles/" + encodeURIComponent(role.id), {
                method: "DELETE"
              });
              showNotice("Tog bort rollen " + role.name + ".", "ok");
              if (editingRoleId === role.id) resetRoleForm();
              await loadSummary();
            } catch (err) {
              showNotice(err.message || String(err), "error");
            }
          });
        }
        tdAct.appendChild(row);
        tr.appendChild(tdAct);
        rolesTbody.appendChild(tr);
      }
    }

    async function loadSummary() {
      summaryState = await apiFetch("/api/admin/iam/summary");
      if (!editingUserId) renderUserSelectors([], []);
      if (!editingGroupId) renderGroupSelectors([]);
      if (!editingRoleId) renderRoleSelectors([]);
      renderUsersTable();
      renderGroupsTable();
      renderRolesTable();
    }

    userForm.addEventListener("submit", async function (e) {
      e.preventDefault();
      userSubmitBtn.disabled = true;
      try {
        const payload = {
          email: userEmailInput.value.trim(),
          displayName: userNameInput.value.trim() || null,
          groupIds: readCheckedValues(userGroupsBox),
          directRoleIds: readCheckedValues(userRolesBox)
        };
        if (editingUserId) {
          await apiFetch("/api/admin/iam/users/" + encodeURIComponent(editingUserId), {
            method: "PATCH",
            body: JSON.stringify({
              displayName: payload.displayName,
              groupIds: payload.groupIds,
              directRoleIds: payload.directRoleIds
            })
          });
          showNotice("Uppdaterade brukskonto.", "ok");
        } else {
          await apiFetch("/api/admin/iam/users", {
            method: "POST",
            body: JSON.stringify(payload)
          });
          showNotice("Bjudit in " + payload.email + ".", "ok");
        }
        resetUserForm();
        await loadSummary();
      } catch (err) {
        showNotice(err.message || String(err), "error");
      } finally {
        userSubmitBtn.disabled = false;
      }
    });

    groupForm.addEventListener("submit", async function (e) {
      e.preventDefault();
      groupSubmitBtn.disabled = true;
      try {
        const payload = {
          name: groupNameInput.value.trim(),
          description: groupDescInput.value.trim(),
          roleIds: readCheckedValues(groupRolesBox)
        };
        if (editingGroupId) {
          await apiFetch("/api/admin/iam/groups/" + encodeURIComponent(editingGroupId), {
            method: "PATCH",
            body: JSON.stringify(payload)
          });
          showNotice("Uppdaterade rollgrupp.", "ok");
        } else {
          await apiFetch("/api/admin/iam/groups", {
            method: "POST",
            body: JSON.stringify(payload)
          });
          showNotice("Skapade rollgruppen " + payload.name + ".", "ok");
        }
        resetGroupForm();
        await loadSummary();
      } catch (err) {
        showNotice(err.message || String(err), "error");
      } finally {
        groupSubmitBtn.disabled = false;
      }
    });

    roleForm.addEventListener("submit", async function (e) {
      e.preventDefault();
      roleSubmitBtn.disabled = true;
      try {
        const payload = {
          name: roleNameInput.value.trim(),
          description: roleDescInput.value.trim(),
          permissions: readCheckedValues(rolePermsBox)
        };
        if (editingRoleId) {
          await apiFetch("/api/admin/iam/roles/" + encodeURIComponent(editingRoleId), {
            method: "PATCH",
            body: JSON.stringify(payload)
          });
          showNotice("Uppdaterade roll.", "ok");
        } else {
          await apiFetch("/api/admin/iam/roles", {
            method: "POST",
            body: JSON.stringify(payload)
          });
          showNotice("Skapade rollen " + payload.name + ".", "ok");
        }
        resetRoleForm();
        await loadSummary();
      } catch (err) {
        showNotice(err.message || String(err), "error");
      } finally {
        roleSubmitBtn.disabled = false;
      }
    });

    userCancelBtn.addEventListener("click", resetUserForm);
    groupCancelBtn.addEventListener("click", resetGroupForm);
    roleCancelBtn.addEventListener("click", resetRoleForm);

    return {
      loadSummary,
      reset() {
        summaryState = null;
        resetUserForm();
        resetGroupForm();
        resetRoleForm();
      }
    };
  };
})();
