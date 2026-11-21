// Investigator-only record views that are separate from the overview summary.
import { shell } from "../components/shell.js";
import { topbar } from "../components/topbar.js";
import { state } from "../core/state.js";
import { assessmentScore, completedModuleCount } from "../services/progress.js";
import { escapeHtml } from "../lib/escape.js";
import { formatScore } from "../lib/format.js";

export function renderPreTrainingScores() {
  const users = state.data.users || [];
  shell(`
    ${topbar("Pre-Training Scores", "Review baseline assessment results for all system users.")}
    <section class="panel"><div class="table-wrap"><table>
      <thead><tr><th>Staff member</th><th>Email</th><th>Role</th><th>Pre-training score</th><th>Modules completed</th></tr></thead>
      <tbody>${users.map((user) => `
        <tr><td>${escapeHtml(user.name)}</td><td>${escapeHtml(user.email)}</td><td>${escapeHtml(user.role)}</td><td>${formatScore(assessmentScore(user.assessments?.pre))}</td><td>${completedModuleCount(user)}</td></tr>
      `).join("") || "<tr><td colspan='5'>No users found.</td></tr>"}</tbody>
    </table></div></section>
  `);
}
