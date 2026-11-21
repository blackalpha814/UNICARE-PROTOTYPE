// Retake Approvals screen: investigator reviews failed assessment retake requests.
import { shell } from "../components/shell.js";
import { topbar } from "../components/topbar.js";
import { state } from "../core/state.js";
import { escapeHtml } from "../lib/escape.js";
import { currentUserRecord } from "../services/progress.js";
import { loadData } from "../services/store.js";

export function renderRetakeApprovals() {
  const user = currentUserRecord();
  const users = (state.data.users || []).filter((u) => u.role === "Employee");
  const requests = state.data.retakeRequests || [];

  shell(`
    ${topbar(
      "Retake Approvals",
      "Review and approve or deny failed assessment retake requests from staff."
    )}
    <section class="panel">
      <h2>Pending retake requests</h2>
      <div class="table-wrap">
        <table>
          <thead><tr><th>Staff member</th><th>Assessment</th><th>Date requested</th><th>Action</th></tr></thead>
          <tbody>
            ${requests
              .map((request) => {
                const target = users.find((u) => u.id === request.user_id);
                if (!target) return "";
                return `
                  <tr>
                    <td>${escapeHtml(target.name)} (${escapeHtml(target.email)})</td>
                    <td>${escapeHtml(request.assessment_id)}</td>
                    <td>${escapeHtml(new Date(request.requested_at).toLocaleString())}</td>
                    <td>
                      <button class="btn" data-retake-approve="${request.id}" type="button">Approve</button>
                      <button class="btn secondary" data-retake-deny="${request.id}" type="button">Deny</button>
                    </td>
                  </tr>
                `;
              })
              .join("") || "<tr><td colspan='4'>No pending retake requests.</td></tr>"}
          </tbody>
        </table>
      </div>
      <h2 style="margin-top:24px">Exhausted attempts</h2>
      <div class="table-wrap"><table><thead><tr><th>Staff member</th><th>Attempts</th><th>Action</th></tr></thead><tbody>
        ${users.map((target) => { const attempts = target.assessmentAttempts?.pre || []; return attempts.length >= 3 && attempts.slice(0, 3).every((attempt) => !attempt.passed) ? `<tr><td>${escapeHtml(target.name)}</td><td>3 failed attempts</td><td><button class="btn" data-retake-grant="${escapeHtml(target.id)}" type="button">Grant additional system retake</button></td></tr>` : ""; }).join("") || "<tr><td colspan='3'>No exhausted users require a physical-assessment follow-up.</td></tr>"}
      </tbody></table></div>
      <p style="margin-top:10px;font-size:0.9rem;color:var(--muted)">Approval unlocks only the requested user and assessment. Every decision is recorded in the audit log.</p>
    </section>
  `);
  document.querySelectorAll("[data-retake-approve]").forEach((button) => {
    button.addEventListener("click", () => handleRetake(button.dataset.retakeApprove, true));
  });
  document.querySelectorAll("[data-retake-deny]").forEach((button) => {
    button.addEventListener("click", () => handleRetake(button.dataset.retakeDeny, false));
  });
  document.querySelectorAll("[data-retake-grant]").forEach((button) => {
    button.addEventListener("click", () => grantAdditionalRetake(button.dataset.retakeGrant));
  });
}

async function handleRetake(requestId, approve) {
  const action = approve ? "approve" : "deny";
  try {
    const response = await fetch(`/api/assessments/retake-${action}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      credentials: "same-origin",
      body: JSON.stringify({ requestId: Number(requestId) })
    });
    const result = await response.json();
    if (!response.ok) throw new Error(result.error || "Unable to process retake decision.");
    renderRetakeApprovals();
  } catch (error) {
    window.alert(error.message);
  }
}

async function grantAdditionalRetake(userId) {
  // The investigator may grant exactly one extra system attempt after three failures.
  try {
    const response = await fetch("/api/assessments/retake-grant", { method: "POST", headers: { "Content-Type": "application/json" }, credentials: "same-origin", body: JSON.stringify({ userId }) });
    const result = await response.json();
    if (!response.ok) throw new Error(result.error || "Unable to grant the additional retake.");
    await loadData();
    renderRetakeApprovals();
  } catch (error) {
    window.alert(error.message);
  }
}
