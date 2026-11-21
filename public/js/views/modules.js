// Training modules screen. Staff only sees PUBLISHED modules.
import { shell } from "../components/shell.js";
import { topbar } from "../components/topbar.js";
import { renderApp } from "../core/render.js";
import { state } from "../core/state.js";
import { escapeHtml } from "../lib/escape.js";
import { findModule, getPublishedModules, recordModuleQuiz } from "../services/modules.js";
import { currentUserRecord, moduleProgress, moduleStatus } from "../services/progress.js";
import { loadData } from "../services/store.js";

export function renderModules() {
  const user = currentUserRecord();
  const active = state.activeModule ? findModule(state.activeModule) : null;
  if (active && active.status === "published") {
    renderModuleDetail(user, active);
    return;
  }
  state.activeModule = null; // unknown, draft or archived: fall back to the list
  renderModuleList(user);
}

function renderModuleList(user) {
  const modules = getPublishedModules();
  shell(`
    ${topbar("Training modules", "Focused lessons for the billing risks that most often start with human decisions.")}
    ${modules.length === 0 ? '<div class="notice">No training modules are published yet.</div>' : ""}
    <div class="grid cols-2">
      ${modules
        .map((module) => {
          const percent = moduleProgress(user, module.id);
          const status = moduleStatus(percent);
          return `
          <article class="module-card">
            <div class="pill-row"><span class="pill">${escapeHtml(module.risk)} risk</span><span class="pill">${escapeHtml(module.time)}</span><span class="pill">${status}</span></div>
            <h3>${escapeHtml(module.title)}</h3>
            <p>${escapeHtml(module.summary)}</p>
            <div class="progress-shell" role="progressbar" aria-label="${escapeHtml(module.title)} progress" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${percent}" aria-valuetext="${status}"><div class="progress-bar" style="width:${percent}%"></div></div>
            <div class="button-row">
              <button class="btn" data-module="${escapeHtml(module.id)}" type="button">${percent ? "Review" : "Start"}</button>
            </div>
          </article>`;
        })
        .join("")}
    </div>
  `);
  document.querySelectorAll("[data-module]").forEach((button) => {
    button.addEventListener("click", () => {
      state.activeModule = button.dataset.module;
      renderApp();
    });
  });
}

function renderModuleDetail(user, module) {
  const hasQuiz = module.questions.length > 0;
  const objectives = module.objectives.length
    ? `<h3>Learning objectives</h3><ul class="lesson-list">${module.objectives.map((item) => `<li>${escapeHtml(item)}</li>`).join("")}</ul>`
    : "";
  shell(`
    ${topbar(escapeHtml(module.title), `${escapeHtml(module.time)} awareness module for ${escapeHtml(module.risk.toLowerCase())} risk billing workflows.`)}
    <section class="module-detail">
      <p>${escapeHtml(module.summary)}</p>
      ${objectives}
      <h3>What staff should practice</h3>
      <ul class="lesson-list">${module.lessons.map((lesson) => `<li>${escapeHtml(lesson)}</li>`).join("")}</ul>
      <div class="notice good">
        Billing habit to keep: document who requested a change, how identity was verified, who approved it, and what system record was affected.
      </div>
      ${hasQuiz ? quizHtml(user, module) : ""}
      <div class="button-row" style="margin-top:18px">
        ${hasQuiz ? "" : '<button class="btn success" id="completeModule" type="button">Mark module complete</button>'}
        <button class="btn secondary" id="backModules" type="button">Back to modules</button>
      </div>
    </section>
  `);

  // Modules without questions keep the original "mark complete" button.
  document.getElementById("completeModule")?.addEventListener("click", () => {
    fetch("/api/modules/complete", { method: "POST", headers: { "Content-Type": "application/json" }, credentials: "same-origin", body: JSON.stringify({ moduleId: module.id }) }).then(async (response) => { if (!response.ok) throw new Error("Unable to save module completion."); await loadData(); }).then(() => { state.activeModule = null; renderApp(); }).catch((error) => console.error(error));
  });
  document.getElementById("moduleQuiz")?.addEventListener("submit", (event) => {
    event.preventDefault();
    const form = new FormData(event.target);
    const answers = module.questions.map((_, index) => Number(form.get(`mq${index}`)));
    const result = recordModuleQuiz(user, module, answers);
    if (result.errors) return; // radios are required, so this is only a safety net
    fetch("/api/modules/attempt", { method: "POST", headers: { "Content-Type": "application/json" }, credentials: "same-origin", body: JSON.stringify({ moduleId: module.id, answers }) }).then(async (response) => { if (!response.ok) throw new Error("Unable to save module assessment."); await loadData(); }).then(() => renderApp()).catch((error) => console.error(error));
  });
  document.getElementById("backModules").addEventListener("click", () => {
    state.activeModule = null;
    renderApp();
  });
}

function quizHtml(user, module) {
  const last = [...user.moduleResults].reverse().find((result) => result.moduleId === module.id);
  let resultHtml = "";
  if (last) {
    const sameVersion = last.version === module.version;
    resultHtml = `<div class="notice good">Latest result: ${last.correct}/${last.total} (${last.score}%) on version ${last.version}.${
      sameVersion ? "" : " This module was updated after your attempt; retake it to see the new questions."
    }</div>`;
    if (sameVersion) {
      resultHtml += module.questions
        .map((question, index) => {
          const right = last.answers[index] === question.answer;
          return `<p><strong>${escapeHtml(question.q)}</strong><br />${
            right ? "Correct." : `Not quite. Correct answer: ${escapeHtml(question.options[question.answer])}.`
          } ${escapeHtml(question.explanation)}</p>`;
        })
        .join("");
    }
  }
  return `
    ${resultHtml}
    <h3>Check your understanding</h3>
    <form id="moduleQuiz">
      ${module.questions
        .map(
          (question, index) => `
        <div class="assessment-question">
          <strong>${index + 1}. ${escapeHtml(question.q)}</strong>
          <div class="radio-row">
            ${question.options
              .map(
                (option, optionIndex) => `
              <label><input type="radio" name="mq${index}" value="${optionIndex}" required /><span>${escapeHtml(option)}</span></label>`
              )
              .join("")}
          </div>
        </div>`
        )
        .join("")}
      <div class="button-row" style="margin-top:18px">
        <button class="btn success" type="submit">Submit answers</button>
      </div>
    </form>`;
}
