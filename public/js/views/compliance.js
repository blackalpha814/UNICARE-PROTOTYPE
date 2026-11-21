// Compliance Score screen: system-wide training compliance overview.
import { shell } from "../components/shell.js";
import { topbar } from "../components/topbar.js";
import { state } from "../core/state.js";
import { escapeHtml } from "../lib/escape.js";
import { average } from "../lib/format.js";
import { completionPercent, riskLevel, currentUserRecord } from "../services/progress.js";

function metricCard(label, value, detail, tone = "") {
  return `<div class="metric-card ${tone}"><span>${escapeHtml(label)}</span><strong>${escapeHtml(String(value))}</strong><small>${escapeHtml(detail)}</small></div>`;
}

export function renderCompliance() {
  const user = currentUserRecord();
  const users = state.data.users || [];
  const avgCompletion = average(users.map((u) => completionPercent(u)));
  const completedPost = users.filter((u) => u.assessments.post).length;
  const highRisks = users.filter((u) => riskLevel(u) === "High").length;
  const lowRisks = users.filter((u) => riskLevel(u) === "Low").length;

  shell(`
    ${topbar(
      "Compliance Score",
      "System-wide view of training completion, assessment results, and risk distribution."
    )}
    <div class="grid cols-3">
      <div class="metric-card"><span>Average completion</span><strong>${avgCompletion}%</strong><small>${users.length} users</small></div>
      <div class="metric-card"><span>Post-training assessments</span><strong>${completedPost}/${users.length}</strong><small>Evidence captured</small></div>
      <div class="metric-card"><span>High-risk users</span><strong>${highRisks}</strong><small>Need follow-up coaching</small></div>
    </div>
    <div class="grid cols-2" style="margin-top:16px">
      <section class="panel">
        <h2>Risk distribution</h2>
        <div class="grid cols-2">
          ${metricCard("Low risk", lowRisks, "On track", "good")}
          ${metricCard("High risk", highRisks, "Needs coaching", "")}
        </div>
      </section>
      <section class="panel">
        <h2>Your standing</h2>
        <p>Role: ${escapeHtml(user.role)}</p>
        <p>Your completion: <strong>${completionPercent(user)}%</strong></p>
        <p>Your risk rating: <strong class="risk-${riskLevel(user).toLowerCase()}">${riskLevel(user)}</strong></p>
      </section>
    </div>
    <section class="panel" style="margin-top:16px">
      <h2>User risk table</h2>
      <div class="table-wrap">
        <table>
          <thead><tr><th>Staff member</th><th>Role</th><th>Completion</th><th>Risk</th></tr></thead>
          <tbody>
            ${users
              .map((u) => `
                <tr>
                  <td>${escapeHtml(u.name)}</td>
                  <td>${escapeHtml(u.role)}</td>
                  <td>${completionPercent(u)}%</td>
                  <td class="risk-${riskLevel(u).toLowerCase()}">${riskLevel(u)}</td>
                </tr>
              `)
              .join("") || "<tr><td colspan='4'>No users found.</td></tr>"}
          </tbody>
        </table>
      </div>
    </section>
  `);
}
