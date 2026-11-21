// Pre/post assessment screen.
import { shell } from "../components/shell.js";
import { topbar } from "../components/topbar.js";
import { renderApp } from "../core/render.js";
import { state } from "../core/state.js";
import { assessmentScore, currentUserRecord } from "../services/progress.js";
import { postTrainingUnlocked } from "../services/progress.js";
import { loadData } from "../services/store.js";
import { escapeHtml } from "../lib/escape.js";

export function renderAssessment() {
  const user = currentUserRecord();
  const mode = state.assessmentMode;
  if (user.role === "Employee" && mode === "post" && !postTrainingUnlocked(user)) {
    state.view = "dashboard";
    renderApp();
    return;
  }
  const existing = user.assessments[mode];
  // Attempt history comes from the database and is never reconstructed from browser state.
  const attempts = user.assessmentAttempts?.[mode] || [];
  const latestAttempt = attempts[attempts.length - 1];
  const approvedRetake = mode === "pre" && Boolean(user.retakeRequests?.some((request) => request.assessment_id === "pre" && request.status === "approved" && (!latestAttempt || new Date(request.reviewed_at) > new Date(latestAttempt.attemptedAt))));
  const pendingRetake = mode === "pre" && Boolean(user.retakeRequests?.some((request) => request.assessment_id === "pre" && request.status === "pending"));
  const muted = mode === "pre" && attempts.length > 0 && !approvedRetake;
  const exhausted = mode === "pre" && attempts.length >= 2 && attempts.slice(0, 2).every((attempt) => !attempt.passed);
  const questions = state.data.assessmentQuestions || [];
  shell(`
    ${topbar(
      mode === "pre" ? "Pre-training assessment" : "Post-training assessment",
      "Use the pre-test and post-test scores as evidence that training improved cybersecurity awareness."
    )}
    <section class="panel">
      <div class="button-row">
        <button class="btn ${mode === "pre" ? "" : "secondary"}" id="preMode" type="button">Pre-training</button>
        <button class="btn ${mode === "post" ? "" : "secondary"}" id="postMode" type="button">Post-training</button>
      </div>
      ${existing ? `<div class="notice good">Latest score: ${assessmentScore(existing)}%.</div>` : `<div class="notice">This ${mode}-training assessment has not been completed yet.</div>`}
      ${attempts.length ? `<div class="table-wrap"><table><thead><tr><th>Attempt</th><th>Score</th><th>Date</th><th>Result</th></tr></thead><tbody>${attempts.map((attempt) => `<tr><td>${attempt.attemptNumber}</td><td>${attempt.score}%</td><td>${escapeHtml(new Date(attempt.attemptedAt).toLocaleString())}</td><td>${attempt.passed ? "Passed" : "Failed"}</td></tr>`).join("")}</tbody></table></div>` : ""}
      ${muted && exhausted ? '<div class="notice" role="status">You have exhausted both initial scored attempts. Request or wait for an Investigator-approved retake.</div>' : muted ? '<div class="notice" role="status">This assessment is muted until an investigator approves a retake.</div>' : ""}
      ${muted && attempts.length >= 2 && attempts.length < 4 && !pendingRetake ? '<button class="btn secondary" id="requestRetake" type="button">Request retake</button>' : ""}
      ${pendingRetake ? '<div class="notice" role="status">Your retake request is pending investigator review.</div>' : ""}
      ${questions.length ? "" : '<div class="notice" role="status">Assessment questions are not available right now. Please reload the page; if the problem continues, contact an administrator.</div>'}
      <form id="assessmentForm" ${muted ? "hidden" : ""}>
        ${questions.map(
          (question, index) => `
          <div class="assessment-question">
            <strong>${index + 1}. ${question.q}</strong>
            <div class="radio-row">
              ${question.options
                .map(
                  (option, optionIndex) => `
                    <label>
                      <input type="radio" name="q${index}" value="${optionIndex}" required />
                      <span>${option}</span>
                    </label>
                  `
                )
                .join("")}
            </div>
          </div>
        `
        ).join("")}
        <div class="button-row" style="margin-top:18px">
          <button class="btn" type="submit" ${questions.length ? "" : "disabled"}>Submit ${mode}-training assessment</button>
        </div>
        <div id="assessmentSubmitStatus" role="status" aria-live="polite"></div>
      </form>
    </section>
  `);
  document.getElementById("preMode").addEventListener("click", () => {
    state.assessmentMode = "pre";
    renderApp();
  });
  document.getElementById("postMode").addEventListener("click", () => {
    state.assessmentMode = "post";
    renderApp();
  });
  document.getElementById("requestRetake")?.addEventListener("click", async () => {
    const button = document.getElementById("requestRetake");
    button.disabled = true;
    try {
      const response = await fetch("/api/assessments/retake-request", { method: "POST", headers: { "Content-Type": "application/json" }, credentials: "same-origin", body: JSON.stringify({ assessmentId: "pre" }) });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "Unable to request a retake.");
      await loadData();
      renderApp();
    } catch (error) {
      // Restore the button when the server could not save the request.
      button.disabled = false;
      window.alert(error.message);
    }
  });
  if (muted) return;
  document.getElementById("assessmentForm").addEventListener("submit", async (event) => {
    event.preventDefault();
    const submitButton = event.currentTarget.querySelector('button[type="submit"]');
    const status = document.getElementById("assessmentSubmitStatus");
    submitButton.disabled = true;
    submitButton.textContent = "Saving assessment...";
    status.textContent = "Your answers are being saved.";
    const form = new FormData(event.target);
    const answers = {};
    questions.forEach((_, index) => {
      answers[index] = Number(form.get(`q${index}`));
    });
    try {
      const response = await fetch("/api/assessments/submit", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "same-origin",
        body: JSON.stringify({ assessmentId: mode, answers: Object.values(answers) })
      });
      const result = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(result.error || "Unable to save assessment.");
      await loadData();
      renderApp();
    } catch (error) {
      console.error("Assessment submission failed:", error);
      status.textContent = `${error.message || "Unable to save assessment."} Your answers are still on this page; please try again.`;
      submitButton.disabled = false;
      submitButton.textContent = `Submit ${mode}-training assessment`;
    }
  });
}
