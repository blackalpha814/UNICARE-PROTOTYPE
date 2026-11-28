// Admin overview screen.
import { shell } from "../components/shell.js";
import { topbar } from "../components/topbar.js";
import { state } from "../core/state.js";
import { escapeHtml } from "../lib/escape.js";
import { average, formatScore } from "../lib/format.js";
import { assessmentScore, completionLabel, completionPercent, riskLevel } from "../services/progress.js";
import { loadData } from "../services/store.js";

let userNotice = "";
let userError = "";
let incidentNotice = "";
let incidentError = "";
let managementNotice = "";
let managementError = "";
let assignmentNotice = "";
let assignmentError = "";

export function renderAdmin() {
  if (state.currentUser?.role === "Incident Investigator") return renderInvestigatorIncidents();
  const isUsersView = state.view === "users";
  const isAuditView = state.view === "audit-log";
  const isIncidentView = ["incidents", "assigned-incidents", "assign-incidents"].includes(state.view);
  const users = state.data.users;
  const incidents = incidentsForView();
  const averageCompletion = average(users.map((user) => completionPercent(user)));
  const completedPost = users.filter((user) => user.assessments.post).length;
  const highRisks = users.filter((user) => riskLevel(user) === "High").length;

  shell(`
    ${topbar(
      isUsersView ? "User Management" : isAuditView ? "Access Log" : isIncidentView ? (state.view === "assigned-incidents" ? "Incident Assignment Workload" : state.view === "assign-incidents" ? "Resolved Incidents" : "Incident Records") : "Administrator dashboard",
      isUsersView ? "View accounts, add users, edit details, and manage account access." : isAuditView ? "Review recorded account, training, assessment, and incident activity." : isIncidentView ? "Review incident records and investigator assignments." : "Administrator workspace."
    )}
    <div class="grid cols-3" hidden>
      <div class="metric-card"><span>Average training completion</span><strong>${averageCompletion}%</strong><small>${users.length} enrolled users</small></div>
      <div class="metric-card"><span>Post-training assessments</span><strong>${completedPost}/${users.length}</strong><small>Evidence captured</small></div>
      <div class="metric-card"><span>High-risk users</span><strong>${highRisks}</strong><small>Need follow-up coaching</small></div>
    </div>
    <section id="admin-training-evidence" class="panel" ${isUsersView ? "" : "hidden"} style="margin-top:16px">
      <h2>Training and assessment evidence</h2>
      <div class="table-wrap">
        <table>
          <thead><tr><th>Staff member</th><th>Role</th><th>Training</th><th>Overdue</th><th>Pre</th><th>Post</th><th>Risk</th></tr></thead>
          <tbody>
            ${users
              .map(
                (user) => `
                <tr>
                  <td>${escapeHtml(user.name)}</td>
                  <td>${escapeHtml(user.role)}</td>
                 <td>${completionLabel(completionPercent(user))}</td>
                  <td>${overdueCount(user)}</td>
                  <td>${formatScore(assessmentScore(user.assessments.pre))}</td>
                  <td>${formatScore(assessmentScore(user.assessments.post))}</td>
                  <td class="risk-${riskLevel(user).toLowerCase()}">${riskLevel(user)}</td>
                </tr>
              `
              )
              .join("")}
          </tbody>
        </table>
      </div>
    </section>
    <section id="admin-add-user" class="panel" ${isUsersView ? "" : "hidden"} style="margin-top:16px">
      <h2>Add a user</h2>
      <p>Create an account and assign the appropriate Unicare role. A unique user ID will be generated automatically and shown after saving. The system supports up to 60 registered users.</p>
      ${userError ? `<div class="notice" role="alert">${escapeHtml(userError)}</div>` : ""}
      ${userNotice ? `<div class="notice good" role="status">${escapeHtml(userNotice)}</div>` : ""}
      <form id="userForm" class="form-grid">
        <div class="grid cols-2">
          <div class="field">
            <label for="userName">Full name</label>
            <input id="userName" name="name" type="text" maxlength="160" required />
          </div>
          <div class="field">
            <label for="userEmail">Email address</label>
            <input id="userEmail" name="email" type="email" maxlength="254" required />
          </div>
        </div>
        <div class="grid cols-2">
          <div class="field">
            <label for="userRole">Role</label>
            <select id="userRole" name="role" required>
              <option value="Employee">Employee</option>
              <option value="Incident Investigator">Incident Investigator</option>
              <option value="Administrator">Administrator</option>
            </select>
          </div>
          <div class="field">
            <label for="userPassword">Temporary password</label>
            <input id="userPassword" name="password" type="password" minlength="8" autocomplete="new-password" required />
          </div>
        </div>
        <div class="button-row"><button class="btn success" type="submit">Add user</button></div>
      </form>
    </section>
    <section id="admin-users" class="panel" ${isUsersView ? "" : "hidden"} style="margin-top:16px">
      <h2>Registered users</h2>
      <div class="table-wrap">
        <table>
          <thead><tr><th>User ID</th><th>Name</th><th>Email</th><th>Role</th><th>Status</th><th>Manage</th></tr></thead>
          <tbody>${users.map((user) => `
            <tr><td><code>${escapeHtml(user.id)}</code></td><td>${escapeHtml(user.name)}</td><td>${escapeHtml(user.email)}</td><td>${escapeHtml(user.role)}</td><td>${user.is_active === false ? "Inactive" : "Active"}</td><td><button class="btn secondary" type="button" data-manage-user="${escapeHtml(user.id)}">Edit</button></td></tr>
          `).join("")}</tbody>
        </table>
      </div>
    </section>
    <section id="admin-user-management" class="panel" ${isUsersView ? "" : "hidden"} style="margin-top:16px">
      <h2>User lifecycle management</h2>
      ${managementError ? `<div class="notice" role="alert">${escapeHtml(managementError)}</div>` : ""}
      ${managementNotice ? `<div class="notice good" role="status">${escapeHtml(managementNotice)}</div>` : ""}
      <form id="userManagementForm" class="form-grid">
        <div class="field"><label for="managedUser">User</label><select id="managedUser" name="id">${users.map((user) => `<option value="${escapeHtml(user.id)}">${escapeHtml(user.name)} (${escapeHtml(user.email)})</option>`).join("")}</select></div>
        <div class="grid cols-2"><div class="field"><label for="managedName">Name</label><input id="managedName" name="name" required maxlength="160" /></div><div class="field"><label for="managedEmail">Email</label><input id="managedEmail" name="email" type="email" required maxlength="254" /></div></div>
        <div class="grid cols-2"><div class="field"><label for="managedRole">Role</label><select id="managedRole" name="role"><option>Employee</option><option>Incident Investigator</option><option>Administrator</option></select></div><div class="field"><label for="managedStatus">Account status</label><select id="managedStatus" name="active"><option value="true">Active</option><option value="false">Inactive</option></select></div></div>
        <div class="field"><label for="managedPassword">New password (leave blank to keep current)</label><input id="managedPassword" name="password" type="password" minlength="8" autocomplete="new-password" /></div>
        <div class="button-row"><button class="btn" type="submit">Save user changes</button></div>
      </form>
    </section>
    <section id="admin-training-assignments" class="panel" hidden style="margin-top:16px">
      <h2>Training assignments</h2>
      ${assignmentError ? `<div class="notice" role="alert">${escapeHtml(assignmentError)}</div>` : ""}
      ${assignmentNotice ? `<div class="notice good" role="status">${escapeHtml(assignmentNotice)}</div>` : ""}
      <form id="assignmentForm" class="form-grid"><div class="grid cols-2"><div class="field"><label for="assignmentUser">Employee</label><select id="assignmentUser" name="userId"><option value="">All active employees</option>${users.filter((user) => user.role === "Employee" && user.is_active !== false).map((user) => `<option value="${escapeHtml(user.id)}">${escapeHtml(user.name)}</option>`).join("")}</select></div><div class="field"><label for="assignmentModule">Published module</label><select id="assignmentModule" name="moduleId">${state.data.modules.filter((module) => module.status === "published").map((module) => `<option value="${escapeHtml(module.id)}">${escapeHtml(module.title)}</option>`).join("")}</select></div></div><div class="field"><label for="assignmentDue">Due date (optional)</label><input id="assignmentDue" name="dueAt" type="date" /></div><button class="btn" type="submit">Assign training</button></form>
    </section>
    <section id="admin-audit-log" class="panel" ${isAuditView ? "" : "hidden"} style="margin-top:16px">
      <h2>Recent audit activity</h2>
      ${isAuditView ? auditSummary() : ""}
      <ul class="lesson-list">${(state.data.auditLog || []).slice(0, 15).map((entry) => `<li>${escapeHtml(new Date(entry.at).toLocaleString())}: ${escapeHtml(entry.action)} — ${escapeHtml(entry.entity_id || "record")}</li>`).join("") || "<li>No audit activity recorded.</li>"}</ul>
    </section>
    <section id="admin-incident-records" class="panel" ${isIncidentView ? "" : "hidden"} style="margin-top:16px">
      ${isIncidentView ? incidentSummary(incidents) : ""}
      <h2>Reported incidents</h2>
      ${incidentError ? `<div class="notice" role="alert">${escapeHtml(incidentError)}</div>` : ""}
      ${incidentNotice ? `<div class="notice good" role="status">${escapeHtml(incidentNotice)}</div>` : ""}
      <div class="grid">${incidents.map(incidentCard).join("") || "<p>No incidents have been reported.</p>"}</div>
    </section>
  `);
  document.getElementById("userForm")?.addEventListener("submit", createUser);
  document.querySelectorAll("[data-incident-form]").forEach((form) => form.addEventListener("submit", updateIncident));
  bindIncidentSummaries();
  document.getElementById("userManagementForm")?.addEventListener("submit", manageUser);
  document.getElementById("managedUser")?.addEventListener("change", (event) => populateUserForm(event.target.value));
  document.querySelectorAll("[data-manage-user]").forEach((button) => button.addEventListener("click", () => { document.getElementById("managedUser").value = button.dataset.manageUser; populateUserForm(button.dataset.manageUser); document.getElementById("managedName")?.focus(); }));
  document.getElementById("assignmentForm")?.addEventListener("submit", assignTraining);
  populateUserForm(document.getElementById("managedUser")?.value);
}

export function renderInvestigatorIncidents({ activeOnly = false } = {}) {
  const incidents = (state.data.incidents || []).filter((incident) =>
    incident.assigned_investigator === state.currentUser.id &&
    (!activeOnly || !["Resolved", "Closed"].includes(incident.status))
  );
  shell(`
    ${topbar(activeOnly ? "Assigned Incidents" : "All Incident Records", activeOnly ? "Work active cases assigned to you and record investigation updates." : "Review active and previously resolved incidents assigned to you.")}
    <section class="panel"><h2>${activeOnly ? "Active assignments" : "Assigned incident history"}</h2>
      ${incidentError ? `<div class="notice" role="alert">${escapeHtml(incidentError)}</div>` : ""}
      ${incidentNotice ? `<div class="notice good" role="status">${escapeHtml(incidentNotice)}</div>` : ""}
      <div class="grid">${incidents.map(incidentCard).join("") || (activeOnly ? "<p>No active incidents are currently assigned to you.</p>" : "<p>No assigned incidents are available.</p>")}</div>
    </section>
  `);
  document.querySelectorAll("[data-incident-form]").forEach((form) => form.addEventListener("submit", updateIncident));
  bindIncidentSummaries();
}

function overdueCount(user) {
  return (user.assignments || []).filter((assignment) => assignment.status !== "completed" && assignment.due_at && new Date(assignment.due_at).getTime() < Date.now()).length;
}

function incidentsForView() {
  const incidents = state.data.incidents || [];
  if (state.view === "assigned-incidents") {
    return incidents.filter((incident) => incident.assigned_investigator && !["Resolved", "Closed"].includes(incident.status));
  }
  if (state.view === "assign-incidents") {
    return incidents.filter((incident) => ["Resolved", "Closed"].includes(incident.status));
  }
  return incidents;
}

function incidentSummary(incidents) {
  const active = incidents.filter((incident) => !["Resolved", "Closed"].includes(incident.status)).length;
  const resolved = incidents.filter((incident) => ["Resolved", "Closed"].includes(incident.status)).length;
  const high = incidents.filter((incident) => incident.severity === "High").length;
  const statuses = ["New", "Acknowledged", "Under investigation", "Action required", "Resolved", "Closed"];
  const investigators = state.data.users.filter((user) => user.role === "Incident Investigator");
  return `
    <div class="grid cols-3 section-gap">
      <article class="metric-card"><span>Visible incidents</span><strong>${incidents.length}</strong><small>Current view</small></article>
      <article class="metric-card"><span>Active cases</span><strong>${active}</strong><small>${resolved} resolved or closed</small></article>
      <article class="metric-card"><span>High severity</span><strong>${high}</strong><small>Priority follow-up</small></article>
    </div>
    <div class="grid cols-2 section-gap">
      <section class="panel"><h3>Status distribution</h3><div class="table-wrap"><table><thead><tr><th>Status</th><th>Count</th><th>Share</th></tr></thead><tbody>${statuses.map((status) => { const count = incidents.filter((incident) => incident.status === status).length; const share = incidents.length ? Math.round(count / incidents.length * 100) : 0; return `<tr><td>${escapeHtml(status)}</td><td>${count}</td><td><div class="progress-shell" role="progressbar" aria-valuenow="${share}" aria-valuemin="0" aria-valuemax="100"><div class="progress-bar" style="width:${share}%"></div></div></td></tr>`; }).join("")}</tbody></table></div></section>
      <section class="panel"><h3>Investigator workload</h3>${investigators.map((investigator) => { const count = incidents.filter((incident) => incident.assigned_investigator === investigator.id && !["Resolved", "Closed"].includes(incident.status)).length; const share = Math.min(100, count * 33); return `<div class="bar-row"><span>${escapeHtml(investigator.name)}</span><div class="progress-shell"><div class="progress-bar" style="width:${share}%"></div></div><strong>${count}</strong></div>`; }).join("") || "<p>No investigators registered.</p>"}</section>
    </div>`;
}

function auditSummary() {
  const entries = state.data.auditLog || [];
  const groups = entries.reduce((summary, entry) => { const key = String(entry.action || "other").split(".")[0]; summary[key] = (summary[key] || 0) + 1; return summary; }, {});
  const rows = Object.entries(groups).sort(([, a], [, b]) => b - a);
  return `<div class="grid cols-3 section-gap">${["user", "training", "incident"].map((key) => `<article class="metric-card"><span>${escapeHtml(key)} activity</span><strong>${groups[key] || 0}</strong><small>Recorded events</small></article>`).join("")}</div><div class="table-wrap section-gap"><table><thead><tr><th>Activity area</th><th>Events</th><th>Share</th></tr></thead><tbody>${rows.map(([key, count]) => { const share = entries.length ? Math.round(count / entries.length * 100) : 0; return `<tr><td>${escapeHtml(key)}</td><td>${count}</td><td><div class="progress-shell" role="progressbar" aria-valuenow="${share}" aria-valuemin="0" aria-valuemax="100"><div class="progress-bar" style="width:${share}%"></div></div></td></tr>`; }).join("") || "<tr><td colspan=\"3\">No audit activity recorded.</td></tr>"}</tbody></table></div>`;
}

function populateUserForm(id) {
  const user = state.data.users.find((item) => item.id === id);
  if (!user) return;
  document.getElementById("managedName").value = user.name;
  document.getElementById("managedEmail").value = user.email;
  document.getElementById("managedRole").value = user.role;
  document.getElementById("managedStatus").value = user.is_active === false ? "false" : "true";
  document.getElementById("managedPassword").value = "";
}

async function manageUser(event) {
  event.preventDefault();
  managementError = "";
  managementNotice = "";
  const payload = Object.fromEntries(new FormData(event.target).entries());
  const existing = state.data.users.find((user) => user.id === payload.id);
  try {
    let response = await fetch("/api/users/update", { method: "POST", headers: { "Content-Type": "application/json" }, credentials: "same-origin", body: JSON.stringify({ id: payload.id, name: payload.name.toString().trim(), email: payload.email.toString().trim().toLowerCase(), role: payload.role }) });
    let result = await response.json();
    if (!response.ok) throw new Error(result.error || "Unable to update the user.");
    if ((payload.active === "true") !== (existing.is_active !== false)) {
      response = await fetch("/api/users/status", { method: "POST", headers: { "Content-Type": "application/json" }, credentials: "same-origin", body: JSON.stringify({ id: payload.id, active: payload.active === "true" }) });
      result = await response.json();
      if (!response.ok) throw new Error(result.error || "Unable to change account status.");
    }
    if (payload.password) {
      response = await fetch("/api/users/password", { method: "POST", headers: { "Content-Type": "application/json" }, credentials: "same-origin", body: JSON.stringify({ userId: payload.id, password: payload.password }) });
      result = await response.json();
      if (!response.ok) throw new Error(result.error || "Unable to reset the password.");
    }
    await loadData();
    managementNotice = "User changes saved.";
  } catch (caught) { managementError = caught.message; }
  renderAdmin();
}

async function assignTraining(event) {
  event.preventDefault();
  assignmentError = "";
  assignmentNotice = "";
  const payload = Object.fromEntries(new FormData(event.target).entries());
  if (!payload.moduleId) { assignmentError = "No published modules are available."; renderAdmin(); return; }
  if (!payload.userId) delete payload.userId;
  try {
    const response = await fetch("/api/assignments", { method: "POST", headers: { "Content-Type": "application/json" }, credentials: "same-origin", body: JSON.stringify(payload) });
    const result = await response.json();
    if (!response.ok) throw new Error(result.error || "Unable to assign training.");
    await loadData();
    assignmentNotice = `Training assigned to ${result.assigned} employee${result.assigned === 1 ? "" : "s"}.`;
  } catch (caught) { assignmentError = caught.message; }
  renderAdmin();
}

function incidentCard(incident) {
  const reporter = state.data.users.find((user) => user.id === incident.reporter_id);
  const investigator = state.data.users.find((user) => user.id === incident.assigned_investigator);
  const statuses = ["New", "Acknowledged", "Under investigation", "Action required", "Resolved", "Closed"];
  const categories = ["Suspicious billing email", "Unauthorized billing change", "Patient billing data exposure", "Lost or misdirected billing document", "Unusual account activity"];
  const severities = ["Low", "Medium", "High"];
  const investigators = state.data.users.filter((user) => user.role === "Incident Investigator" && user.is_active !== false);
  return `
    <article class="incident-card">
      <!-- The summary stays visible while the editable incident details start closed. -->
      <div class="incident-summary" data-incident-summary role="button" tabindex="0" aria-expanded="false">
        <div><div class="pill-row"><span class="pill">${escapeHtml(incident.id)}</span><span class="pill">${escapeHtml(incident.severity)}</span><span class="pill">${escapeHtml(incident.status)}</span></div><h3>${escapeHtml(incident.category)}</h3><p>Reported by: ${escapeHtml(reporter?.name || incident.reporter_id || "Unknown")}</p></div>
        <span class="incident-chevron" aria-hidden="true">⌄</span>
      </div>
      <div class="incident-detail">
        <div>
          <!-- Existing incident information and form fields remain unchanged inside this panel. -->
          <p>${escapeHtml(incident.summary)}</p>
          <p><strong>Assigned investigator:</strong> ${escapeHtml(investigator?.name || "Unassigned")}</p>
          <form class="form-grid" data-incident-form data-incident-id="${escapeHtml(incident.id)}">
        <div class="grid cols-3">
          <div class="field"><label>Category</label><select name="category">${categories.map((category) => `<option ${category === incident.category ? "selected" : ""}>${category}</option>`).join("")}</select></div>
          <div class="field"><label>Severity</label><select name="severity">${severities.map((severity) => `<option ${severity === incident.severity ? "selected" : ""}>${severity}</option>`).join("")}</select></div>
          <div class="field"><label>Status</label><select name="status">${statuses.map((status) => `<option ${status === incident.status ? "selected" : ""}>${status}</option>`).join("")}</select></div>
        </div>
        ${state.currentUser?.role === "Administrator" ? `<div class="field"><label>Assign investigator</label><select name="assignedInvestigator"><option value="__unassigned">Unassigned</option>${investigators.map((user) => `<option value="${escapeHtml(user.id)}" ${user.id === incident.assigned_investigator ? "selected" : ""}>${escapeHtml(user.name)}</option>`).join("")}</select></div>` : `<input type="hidden" name="assignedInvestigator" value="${escapeHtml(incident.assigned_investigator || "__unassigned")}" />`}
        <div class="field"><label>Investigation notes</label><textarea name="notes" maxlength="5000" placeholder="Record findings, evidence, or follow-up needed.">${escapeHtml(incident.investigation_notes || "")}</textarea></div>
        <div class="field"><label>Actions</label><textarea name="actions" maxlength="5000" placeholder="Record containment or corrective action.">${escapeHtml(incident.actions || "")}</textarea></div>
        <div class="field"><label>Resolution</label><textarea name="resolution" maxlength="5000" placeholder="Record how the incident was resolved.">${escapeHtml(incident.resolution || "")}</textarea></div>
        ${incident.closed_at ? `<p><strong>Closed:</strong> ${escapeHtml(new Date(incident.closed_at).toLocaleString())}</p>` : ""}
        <div class="button-row"><button class="btn" type="submit">Save incident update</button></div>
          </form>
          ${incidentHistory(incident.id)}
        </div>
      </div>
    </article>`;
}

function bindIncidentSummaries() {
  // Opening one summary closes the other summaries in the same incident list.
  document.querySelectorAll("[data-incident-summary]").forEach((summary) => {
    const toggle = () => {
      const card = summary.closest(".incident-card");
      const detail = card.querySelector(".incident-detail");
      const wasOpen = card.classList.contains("is-expanded");
      document.querySelectorAll(".incident-card.is-expanded").forEach((openCard) => {
        openCard.classList.remove("is-expanded");
        openCard.querySelector("[data-incident-summary]")?.setAttribute("aria-expanded", "false");
        openCard.querySelector(".incident-detail").style.maxHeight = "0px";
      });
      if (!wasOpen) {
        card.classList.add("is-expanded");
        summary.setAttribute("aria-expanded", "true");
        detail.style.maxHeight = `${detail.scrollHeight}px`;
      }
    };
    summary.addEventListener("click", toggle);
    summary.addEventListener("keydown", (event) => {
      // Keyboard users can use Enter or Space exactly like a mouse click.
      if (event.key === "Enter" || event.key === " ") { event.preventDefault(); toggle(); }
    });
  });
}

function incidentHistory(incidentId) {
  const events = (state.data.incidentEvents || []).filter((event) => event.incident_id === incidentId);
  if (!events.length) return "";
  return `<details style="margin-top:16px"><summary>Workflow history (${events.length})</summary><ul class="lesson-list">${events.map((event) => {
    const actor = state.data.users.find((user) => user.id === event.actor_id);
    const transition = event.from_status === event.to_status ? event.to_status : `${event.from_status} → ${event.to_status}`;
    return `<li><strong>${escapeHtml(transition)}</strong> by ${escapeHtml(actor?.name || event.actor_id)} on ${escapeHtml(new Date(event.created_at).toLocaleString())}${event.notes ? ` — ${escapeHtml(event.notes)}` : ""}</li>`;
  }).join("")}</ul></details>`;
}

async function updateIncident(event) {
  event.preventDefault();
  incidentNotice = "";
  incidentError = "";
  const form = new FormData(event.target);
  const payload = Object.fromEntries(form.entries());
  payload.id = event.target.dataset.incidentId;
  try {
    const response = await fetch("/api/incidents/update", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      credentials: "same-origin",
      body: JSON.stringify(payload)
    });
    const result = await response.json();
    if (!response.ok) throw new Error(result.error || "Unable to update the incident.");
    await loadData();
    incidentNotice = "Incident updated successfully.";
  } catch (error) {
    incidentError = error.message;
  }
  renderAdmin();
}

async function createUser(event) {
  event.preventDefault();
  userNotice = "";
  userError = "";
  const form = new FormData(event.target);
  const payload = Object.fromEntries(form.entries());
  payload.name = payload.name.toString().trim();
  payload.email = payload.email.toString().trim().toLowerCase();
  payload.password = payload.password.toString();

  try {
    const response = await fetch("/api/users", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      credentials: "same-origin",
      body: JSON.stringify(payload)
    });
    const result = await response.json();
    if (!response.ok) throw new Error(result.error || "Unable to add the user.");
    await loadData();
    userNotice = `User added successfully. Unique ID: ${result.id || "generated by the server"}.`;
    event.target.reset();
  } catch (error) {
    userError = error.message;
  }
  renderAdmin();
}
