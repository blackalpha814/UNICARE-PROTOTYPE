// Role-specific account summaries. Detailed records remain on their own pages.
import { shell } from "../components/shell.js";
import { topbar } from "../components/topbar.js";
import { state } from "../core/state.js";
import { currentUserRecord, assessmentScore, completedModuleCount, completionPercent, nextAction } from "../services/progress.js";
import { getPublishedModules } from "../services/modules.js";
import { escapeHtml } from "../lib/escape.js";
import { renderApp } from "../core/render.js";

function metric(label, value, detail) {
  return `<article class="metric-card"><span>${escapeHtml(label)}</span><strong>${escapeHtml(String(value))}</strong><small>${escapeHtml(detail)}</small></article>`;
}

function bars(title, rows, emptyText = "No data to display yet.") {
  const content = rows.length ? rows.map((row, index) => `
    <div class="bar-row">
      <span>${escapeHtml(row.label)}</span>
      <div class="progress-shell"><div class="progress-bar" style="width:${Math.max(0, Math.min(100, row.percent))}%;background:${index % 2 ? "var(--green)" : "var(--teal)"}"></div></div>
      <strong>${escapeHtml(row.value)}</strong>
    </div>`).join("") : `<p>${emptyText}</p>`;
  return `<section class="panel"><h2>${escapeHtml(title)}</h2>${content}</section>`;
}

function donut(title, value, label, color = "var(--teal)") {
  const clamped = Math.max(0, Math.min(100, value));
  const circumference = 2 * Math.PI * 42;
  const dash = circumference * clamped / 100;
  return `<section class="panel"><h2>${escapeHtml(title)}</h2>
    <div class="donut-summary">
      <svg width="120" height="120" viewBox="0 0 120 120" role="img" aria-label="${escapeHtml(`${label}: ${clamped}%`)}">
        <circle cx="60" cy="60" r="42" fill="none" stroke="#e6ebf2" stroke-width="14"></circle>
        <circle cx="60" cy="60" r="42" fill="none" stroke="${color}" stroke-width="14" stroke-dasharray="${dash} ${circumference - dash}" transform="rotate(-90 60 60)" stroke-linecap="round"></circle>
        <text x="60" y="65" text-anchor="middle" fill="var(--ink)" font-size="20" font-weight="700">${clamped}%</text>
      </svg>
      <div><strong>${escapeHtml(label)}</strong><p class="muted">${clamped}% complete</p></div>
    </div>
  </section>`;
}

export function renderRoleOverview() {
  const user = currentUserRecord();
  if (user.role === "Administrator") return renderAdminOverview();
  if (user.role === "Incident Investigator") return renderInvestigatorOverview();
  return renderEmployeeOverview();
}

function renderEmployeeOverview() {
  const user = currentUserRecord();
  const modules = getPublishedModules();
  const incidents = (state.data.incidents || []).filter((incident) => incident.reporter_id === user.id);
  const completed = completedModuleCount(user);
  const pre = assessmentScore(user.assessments.pre);
  const post = assessmentScore(user.assessments.post);
  const moduleRows = modules.map((module) => {
    const percent = user.progress?.[module.id] || 0;
    return { label: module.title, percent, value: `${percent}%` };
  });
  const trainingCopy = !user.assessments.pre
    ? "Start the pre-training assessment to unlock your training modules."
    : completed < 3
      ? "Complete three modules to unlock incident reporting."
      : completed < 8
        ? "Complete all eight modules to unlock your post-training assessment."
        : "Your training path is complete. Review your progress and keep your skills current.";

  shell(`
    ${topbar("Overview", `Your account summary, ${escapeHtml(user.name)}.`)}
    <div class="notice good section-gap"><strong>${escapeHtml(trainingCopy)}</strong></div>
    <div class="grid cols-3">
      ${metric("Training completion", `${completionPercent(user)}%`, `${completed} of ${modules.length} modules completed`)}
      ${metric("Assessment scores", pre === null ? "Not started" : `${pre}% / ${post === null ? "—" : `${post}%`}`, "Pre-training / post-training")}
      ${metric("My incidents", incidents.length, "Reports filed by your account")}
    </div>
    <div class="grid cols-2 section-gap">
      ${donut("Overall training progress", completionPercent(user), "Modules")}
      ${bars("Assessment results", [
        { label: "Pre-training", percent: pre ?? 0, value: pre === null ? "Not attempted" : `${pre}%` },
        { label: "Post-training", percent: post ?? 0, value: post === null ? (completed >= 8 ? "Ready" : "Locked") : `${post}%` }
      ], "Complete an assessment to see your score.")}
    </div>
    <div class="section-gap">${bars("Module completion", moduleRows, "Published training modules will appear here.")}</div>
    <section class="panel section-gap"><h2>Recommended next step</h2><p>${escapeHtml(nextAction(user))}</p>
      <button class="btn" id="overviewNextAction" type="button">${user.assessments.pre ? "Continue training" : "Begin pre-training assessment"}</button>
      <p id="overviewActionStatus" role="status" aria-live="polite" class="muted"></p>
    </section>
  `);

  document.getElementById("overviewNextAction").addEventListener("click", () => {
    const button = document.getElementById("overviewNextAction");
    const status = document.getElementById("overviewActionStatus");
    button.disabled = true;
    button.textContent = user.assessments.pre ? "Opening your next step…" : "Opening pre-training assessment…";
    status.textContent = "Loading your training activity…";

    if (!user.assessments.pre) {
      state.view = "assessment";
      state.assessmentMode = "pre";
    } else if (completionPercent(user) < 100) {
      state.view = "modules";
    } else if (user.scenarioResults.length < (state.data.scenarioIds || []).length) {
      state.view = "scenarios";
    } else if (!user.assessments.post) {
      state.view = "post-assessment";
      state.assessmentMode = "post";
    } else {
      state.view = "dashboard";
    }
    window.requestAnimationFrame(() => {
      try {
        renderApp();
      } catch (error) {
        console.error("Unable to open the selected training activity:", error);
        button.disabled = false;
        button.textContent = user.assessments.pre ? "Continue training" : "Begin pre-training assessment";
        status.textContent = "We could not open the training activity. Please try again or reload the page.";
      }
    });
  });
}

function renderInvestigatorOverview() {
  const user = currentUserRecord();
  const assigned = (state.data.incidents || []).filter((incident) => incident.assigned_investigator === user.id);
  const open = assigned.filter((incident) => !["Resolved", "Closed"].includes(incident.status));
  const resolved = assigned.filter((incident) => ["Resolved", "Closed"].includes(incident.status));
  const modules = state.data.modules || [];
  const published = modules.filter((module) => module.status === "published").length;
  const preScores = (state.data.users || []).map((staff) => staff.assessmentScores?.pre).filter((score) => score !== null && score !== undefined);
  const averageScore = preScores.length ? Math.round(preScores.reduce((sum, score) => sum + score, 0) / preScores.length) : 0;
  const incidentStatuses = ["New", "Acknowledged", "Under investigation", "Action required", "Resolved", "Closed"]
    .map((status) => ({ label: status, percent: assigned.length ? (assigned.filter((incident) => incident.status === status).length / assigned.length) * 100 : 0, value: assigned.filter((incident) => incident.status === status).length }));

  shell(`
    ${topbar("My Overview", `Investigation workload and account summary for ${escapeHtml(user.name)}.`)}
    <div class="grid cols-3">
      ${metric("Active assigned incidents", `${open.length} / 3`, "Investigator workload limit")}
      ${metric("Resolved incidents", resolved.length, "Assigned cases with a resolution")}
      ${metric("Published modules", published, `${modules.length} modules in the system`)}
    </div>
    <div class="grid cols-2 section-gap">
      ${donut("Assigned incident workload", Math.round(Math.min(open.length, 3) / 3 * 100), `${open.length} active cases`, open.length >= 3 ? "var(--amber)" : "var(--teal)")}
      ${metric("Average pre-training score", preScores.length ? `${averageScore}%` : "No scores yet", `${preScores.length} staff assessments recorded`)}
    </div>
    <div class="section-gap">${bars("My assigned incident status", incidentStatuses.map((row) => ({ ...row, value: String(row.value) })), "No incidents are currently assigned to you.")}</div>
  `);
}

function renderAdminOverview() {
  const users = state.data.users || [];
  const incidents = state.data.incidents || [];
  const completion = users.map((user) => Math.round(user.assignments?.length ? user.assignments.reduce((total, item) => total + (item.progress || 0), 0) / user.assignments.length : 0));
  const averageCompletion = completion.length ? Math.round(completion.reduce((sum, value) => sum + value, 0) / completion.length) : 0;
  const completeUsers = completion.filter((value) => value >= 100).length;
  const activeIncidents = incidents.filter((incident) => !["Resolved", "Closed"].includes(incident.status)).length;
  const roles = ["Employee", "Incident Investigator", "Administrator"].map((role) => {
    const count = users.filter((user) => user.role === role).length;
    return { label: role, percent: users.length ? count / users.length * 100 : 0, value: String(count) };
  });
  const staffProgress = users.filter((user) => user.role === "Employee").slice(0, 8).map((user) => {
    const value = Math.round(user.assignments?.length ? user.assignments.reduce((total, item) => total + (item.progress || 0), 0) / user.assignments.length : 0);
    return { label: user.name, percent: value, value: `${value}%` };
  });

  shell(`
    ${topbar("System Overview", "A visual summary of training participation, accounts, and incidents across UniCare.")}
    <div class="grid cols-3">
      ${metric("Average training completion", `${averageCompletion}%`, `${completeUsers} users at 100%`)}
      ${metric("User accounts", users.length, "Active and inactive accounts")}
      ${metric("Open incidents", activeIncidents, `${incidents.length} incident records total`)}
    </div>
    <div class="grid cols-2 section-gap">
      ${donut("System training completion", averageCompletion, "Average completion")}
      ${bars("Accounts by role", roles)}
    </div>
    <div class="section-gap">${bars("Employee training progress", staffProgress, "No employee accounts to summarize.")}</div>
  `);
}
