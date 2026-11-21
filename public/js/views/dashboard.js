// Dashboard screen: role-aware overview rendered in the shared shell.
import { shell } from "../components/shell.js";
import { topbar } from "../components/topbar.js";
import { renderApp } from "../core/render.js";
import { state } from "../core/state.js";
import {
  assessmentScore,
  completionLabel,
  completionPercent,
  currentUserRecord,
  nextAction,
  riskLevel,
  completedModuleCount,
  preTrainingComplete,
  postTrainingComplete,
  incidentReportingUnlocked,
  postTrainingUnlocked,
  trainingModulesUnlocked,
  lockFor
} from "../services/progress.js";
import { getPublishedModules } from "../services/modules.js";
import { escapeHtml } from "../lib/escape.js";
import { average, formatScore } from "../lib/format.js";

export function renderDashboard() {
  const user = currentUserRecord();
  if (!user) return;
  if (user.role === "Administrator") {
    state.view = "admin";
    renderApp();
    return;
  }
  if (user.role === "Incident Investigator") {
    renderInvestigatorDashboard();
    return;
  }
  renderEmployeeDashboard();
}

function metricCard(label, value, small, toneClass = "") {
  return `
    <div class="metric-card ${toneClass}">
      <span>${label}</span>
      <strong>${value}</strong>
      <small>${small}</small>
    </div>
  `;
}

function statusPill(status) {
  const map = {
    Completed: "green",
    "In progress": "amber",
    "Not started": "",
    Locked: ""
  };
  const cls = map[status] || "";
  return `<span class="pill ${cls}">${escapeHtml(status)}</span>`;
}

// ---------------- Employee dashboard ----------------

function renderEmployeeDashboard() {
  const user = currentUserRecord();
  const pre = assessmentScore(user.assessments.pre);
  const post = assessmentScore(user.assessments.post);
  const modules = getPublishedModules();
  const completed = completedModuleCount(user);
  const improvement = pre !== null && post !== null ? `${post - pre >= 0 ? "+" : ""}${post - pre}%` : "Pending";

  shell(`
    ${topbar(
      "My Overview",
      "Your personal training progress, assessment scores, and incident reports."
    )}
    <div class="notice good" style="margin-bottom:16px">
      <strong>Welcome back, ${escapeHtml(user.name)}.</strong>
      ${!preTrainingComplete(user)
        ? "Begin with the pre-training assessment to unlock your training modules."
        : completed < 3
        ? "Complete training modules to unlock incident reporting."
        : completed < 8
        ? "Keep training — all eight modules unlock the post-training assessment."
        : "You have full dashboard access. Keep your training current."}
    </div>
    <div class="grid cols-3">
      ${metricCard("Training completion", completionLabel(completionPercent(user)), `Across ${modules.length} modules`)}
      ${metricCard("Modules completed", completed, `${modules.length} published`)}
      ${metricCard("Assessment improvement", improvement, "Pre-training to post-training")}
    </div>
    <div class="grid cols-2" style="margin-top:16px">
      <section class="panel">
        <h2>Training modules</h2>
        <div class="grid">
          ${modules
            .map((module) => {
              const pct = moduleProgressValue(user, module.id);
              const status = pct >= 100 ? "Completed" : pct > 0 ? "In progress" : "Not started";
              const locked = !trainingModulesUnlocked(user);
              const { locked: moduleLocked, hint } = lockFor("modules", user);
              return `
                <article class="module-card ${moduleLocked ? "locked" : ""}">
                  <div class="pill-row">${statusPill(status)}${moduleLocked ? '<span class="pill" style="background:#e6ebf2;color:var(--muted)">Locked</span>' : ""}</div>
                  <h3>${escapeHtml(module.title)}</h3>
                  <p>${escapeHtml(module.summary)}</p>
                  <p><strong>Risk:</strong> ${escapeHtml(module.risk)} &bull; <strong>Time:</strong> ${escapeHtml(module.time)}</p>
                  <div class="progress-shell" style="margin-top:8px"><div class="progress-bar" style="width:${pct}%"></div></div>
                  <small>${escapeHtml(moduleLocked ? hint : `${pct}% complete`)}</small>
                </article>
              `;
            })
            .join("") || "<p>No published modules available.</p>"}
        </div>
      </section>
      <section class="panel">
        <h2>Next recommended action</h2>
        <p>${nextAction(user)}</p>
        <div class="button-row">
          <button class="btn" id="nextActionButton" type="button">${preTrainingComplete(user) ? "Continue training" : "Begin pre-training assessment"}</button>
        </div>
      </section>
    </div>
    <section class="panel" style="margin-top:16px">
      <h2>Assessment scores</h2>
      <div class="grid cols-2">
        ${metricCard("Pre-training", formatScore(pre), pre === null ? "Not attempted" : "Baseline score")}
        ${metricCard("Post-training", formatScore(post), post === null ? "Unlocks after eight modules" : "Improvement score")}
      </div>
    </section>
    <section class="panel" style="margin-top:16px">
      <h2>My Incidents</h2>
      <div class="grid">
        ${renderMyIncidents(user.id)}
      </div>
      <p style="margin-top:10px">${incidentReportingUnlocked(user) ? "" : "Report an incident is locked until you complete 3 training modules."}</p>
    </section>
  `);
  // Bind the incident tiles after the dashboard has inserted their HTML.
  bindIncidentSummaries();
  document.getElementById("nextActionButton").addEventListener("click", () => {
    if (!user.assessments.pre) {
      state.view = "assessment";
      state.assessmentMode = "pre";
    } else if (completionPercent(user) < 100) {
      state.view = "modules";
    } else if (user.scenarioResults.length < (state.data.scenarioIds || []).length) {
      state.view = "scenarios";
    } else if (!user.assessments.post) {
      state.view = "assessment";
      state.assessmentMode = "post";
    } else {
      state.view = "dashboard";
    }
    renderApp();
  });
}

function moduleProgressValue(user, moduleId) {
  return (user.progress && user.progress[moduleId]) ?? 0;
}

function renderMyIncidents(reporterId) {
  const incidents = (state.data.incidents || []).filter((i) => i.reporter_id === reporterId);
  if (!incidents.length) return "<p>No incidents reported yet.</p>";
  return incidents.map(renderDashboardIncident).join("");
}

// ---------------- Investigator dashboard ----------------

function renderInvestigatorDashboard() {
  const user = currentUserRecord();
  const users = state.data.users || [];
  const preScores = users.map((u) => ({
    name: u.name,
    email: u.email,
    score: assessmentScore(u.assessments.pre),
    completed: completedModuleCount(u)
  }));
  const avgPre = average(preScores.map((s) => s.score ?? 0).filter((s) => s !== null));
  const totalModules = (state.data.modules || []).length;
  const publishedModules = (state.data.modules || []).filter((m) => m.status === "published").length;
  const assignedIncidents = (state.data.incidents || []).filter((i) => i.assigned_investigator === user.id);
  const allIncidents = (state.data.incidents || []).length;

  shell(`
    ${topbar(
      "My Overview",
      "Review pre-training scores, training modules, and incidents assigned to you."
    )}
    <div class="grid cols-3">
      ${metricCard("Pre-training scores reviewed", preScores.length, "All users")}
      ${metricCard("Average pre-training score", avgPre === null ? "—" : `${avgPre.toFixed(0)}%`, "Baseline awareness")}
      ${metricCard("Assigned incidents", assignedIncidents.length, "Your active caseload")}
    </div>
    <section id="investigator-pre-scores" class="panel" style="margin-top:16px">
      <h2>Pre-Training Scores (all users)</h2>
      <div class="table-wrap">
        <table>
          <thead><tr><th>Staff member</th><th>Role</th><th>Pre-training score</th><th>Modules completed</th></tr></thead>
          <tbody>
            ${preScores
              .map((s) => `
                <tr>
                  <td>${escapeHtml(s.name)}</td>
                  <td>${escapeHtml(state.data.users.find((u) => u.name === s.name)?.role || "")}</td>
                  <td>${formatScore(s.score)}</td>
                  <td>${s.completed}</td>
                </tr>
              `)
              .join("") || "<tr><td colspan='4'>No users found.</td></tr>"}
          </tbody>
        </table>
      </div>
    </section>
    <section class="panel" style="margin-top:16px">
      <h2>Training Modules (read, review, publish)</h2>
      <div class="grid cols-3">
        ${metricCard("Total modules", totalModules, "In the system")}
        ${metricCard("Published", publishedModules, "Available to learners")}
        ${metricCard("Drafts / archived", totalModules - publishedModules, "Under review")}
      </div>
      <p>Use Module Management to create, publish, or archive modules.</p>
    </section>
    <section id="investigator-assigned-incidents" class="panel" style="margin-top:16px">
      <h2>Assigned Incidents</h2>
      <div class="grid">
        ${assignedIncidents.length ? assignedIncidents.map(incidentCardSummary).join("") : "<p>No incidents assigned to you.</p>"}
      </div>
    </section>
  `);
  // Bind the assigned incident tiles after the investigator dashboard has inserted them.
  bindIncidentSummaries();
}

function incidentCardSummary(incident) {
  const reporter = state.data.users.find((u) => u.id === incident.reporter_id);
  return `
    <article class="incident-card">
      <div class="incident-summary" data-incident-summary role="button" tabindex="0" aria-expanded="false">
        <div><div class="pill-row"><span class="pill">${escapeHtml(incident.id)}</span><span class="pill">${escapeHtml(incident.severity)}</span><span class="pill">${escapeHtml(incident.status)}</span></div><h3>${escapeHtml(incident.category)}</h3><p>Reported by: ${escapeHtml(reporter?.name || incident.reporter_id || "Unknown")}</p></div>
        <span class="incident-chevron" aria-hidden="true">⌄</span>
      </div>
      <div class="incident-detail"><div>
        <p>${escapeHtml(incident.summary)}</p>
        ${incident.investigation_notes ? `<p><strong>Notes:</strong> ${escapeHtml(incident.investigation_notes)}</p>` : ""}
        ${incident.actions ? `<p><strong>Actions:</strong> ${escapeHtml(incident.actions)}</p>` : ""}
        ${incident.resolution ? `<p><strong>Resolution:</strong> ${escapeHtml(incident.resolution)}</p>` : ""}
      </div></div>
    </article>
  `;
}

function renderDashboardIncident(incident) {
  // Reported incidents use the same compact tile pattern as management screens.
  const reporter = state.data.users.find((user) => user.id === incident.reporter_id);
  return `<article class="incident-card">
    <div class="incident-summary" data-incident-summary role="button" tabindex="0" aria-expanded="false">
      <div><div class="pill-row"><span class="pill">${escapeHtml(incident.id)}</span><span class="pill">${escapeHtml(incident.severity)}</span><span class="pill">${escapeHtml(incident.status)}</span></div><h3>${escapeHtml(incident.category)}</h3><p>Reported by: ${escapeHtml(reporter?.name || state.currentUser?.name || "You")}</p></div>
      <span class="incident-chevron" aria-hidden="true">⌄</span>
    </div>
    <div class="incident-detail"><div>
      <p>${escapeHtml(incident.summary)}</p>
      ${incident.investigation_notes ? `<p><strong>Investigation notes:</strong> ${escapeHtml(incident.investigation_notes)}</p>` : ""}
      ${incident.actions ? `<p><strong>Latest action:</strong> ${escapeHtml(incident.actions)}</p>` : ""}
      ${incident.resolution ? `<p><strong>Resolution:</strong> ${escapeHtml(incident.resolution)}</p>` : ""}
      ${incident.closed_at ? `<p><strong>Closed:</strong> ${escapeHtml(new Date(incident.closed_at).toLocaleString())}</p>` : ""}
    </div></div>
  </article>`;
}

function bindIncidentSummaries() {
  // Opening a tile closes the previously open tile on this dashboard.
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
      // Enter and Space make the tile usable with a keyboard.
      if (event.key === "Enter" || event.key === " ") { event.preventDefault(); toggle(); }
    });
  });
}
