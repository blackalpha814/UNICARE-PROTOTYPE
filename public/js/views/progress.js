// My Progress screen: employee's own module-by-module completion and assessment history.
import { shell } from "../components/shell.js";
import { topbar } from "../components/topbar.js";
import { state } from "../core/state.js";
import { escapeHtml } from "../lib/escape.js";
import {
  currentUserRecord,
  moduleProgress,
  moduleStatus,
  assessmentScore
} from "../services/progress.js";
import { formatScore } from "../lib/format.js";
import { getPublishedModules } from "../services/modules.js";

export function renderProgress() {
  const user = currentUserRecord();
  const modules = getPublishedModules();

  shell(`
    ${topbar(
      "My Progress",
      "Track your completion of each published training module and your assessment results."
    )}
    <div class="grid cols-2">
      <div class="metric-card"><span>Modules completed</span><strong>${modules.filter((m) => moduleProgress(user, m.id) >= 100).length}/${modules.length}</strong><small>Published modules</small></div>
      <div class="metric-card"><span>Pre-training</span><strong>${formatScore(assessmentScore(user.assessments.pre))}</strong><small>Baseline</small></div>
    </div>
    <section class="panel" style="margin-top:16px">
      <h2>Module progress</h2>
      <div class="table-wrap">
        <table>
          <thead><tr><th>Module</th><th>Status</th><th>Progress</th><th>Score</th></tr></thead>
          <tbody>
            ${modules
              .map((module) => {
                const pct = moduleProgress(user, module.id);
                const status = moduleStatus(pct);
                const attempt = (user.moduleResults || []).find((r) => r.moduleId === module.id);
                return `
                  <tr>
                    <td>${escapeHtml(module.title)}</td>
                    <td>${statusPill(status)}</td>
                    <td>${pct}%</td>
                    <td>${attempt ? formatScore(attempt.score) : "—"}</td>
                  </tr>
                `;
              })
              .join("") || "<tr><td colspan='4'>No published modules.</td></tr>"}
          </tbody>
        </table>
      </div>
    </section>
    <section class="panel" style="margin-top:16px">
      <h2>Assessment attempts</h2>
      <div class="table-wrap">
        <table>
          <thead><tr><th>Assessment</th><th>Score</th><th>Attempts</th></tr></thead>
          <tbody>
            <tr><td>Pre-training</td><td>${formatScore(assessmentScore(user.assessments.pre))}</td><td>${(user.assessments.pre ? 1 : 0)}</td></tr>
            <tr><td>Post-training</td><td>${formatScore(assessmentScore(user.assessments.post))}</td><td>${(user.assessments.post ? 1 : 0)}</td></tr>
          </tbody>
        </table>
      </div>
    </section>
  `);
}

function statusPill(status) {
  const map = { Completed: "green", "In progress": "amber", "Not started": "" };
  const cls = map[status] || "";
  return `<span class="pill ${cls}">${escapeHtml(status)}</span>`;
}
