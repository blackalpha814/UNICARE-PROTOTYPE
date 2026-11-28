// Training modules screen. Staff only sees PUBLISHED modules.
import { shell } from "../components/shell.js";
import { topbar } from "../components/topbar.js";
import { renderApp } from "../core/render.js";
import { state } from "../core/state.js";
import { escapeHtml } from "../lib/escape.js";
import { findModule, getPublishedModules, recordModuleQuiz } from "../services/modules.js";
import { currentUserRecord, moduleProgress, moduleStatus } from "../services/progress.js";
import { loadData } from "../services/store.js";
import { api } from "../services/api.js";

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
  const latestAttempt = [...(user.moduleResults || [])].reverse().find(
    (result) => result.moduleId === module.id && result.version === module.version
  );
  const isComplete = moduleProgress(user, module.id) >= 100;
  const canComplete = !hasQuiz || latestAttempt?.passed;
  const completionControl = isComplete
    ? '<span class="notice good" role="status">Module completed.</span>'
    : canComplete
      ? '<button class="btn success" id="completeModule" type="button">Mark module complete</button>'
      : "";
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
      <p id="moduleActionMessage" class="notice" role="status" aria-live="polite" hidden></p>
      <div class="button-row" style="margin-top:18px">
        ${completionControl}
        <button class="btn secondary" id="backModules" type="button">Back to modules</button>
      </div>
    </section>
  `);

  document.getElementById("completeModule")?.addEventListener("click", async (event) => {
    const button = event.currentTarget;
    const message = document.getElementById("moduleActionMessage");
    button.disabled = true;
    message.hidden = false;
    message.textContent = "Saving module completion...";
    try {
      await api.post("/api/modules/complete", { moduleId: module.id });
      await loadData();
      state.activeModule = null;
      renderApp();
    } catch (error) {
      message.textContent = error.message || "Unable to save module completion.";
      button.disabled = false;
    }
  });
  document.getElementById("moduleQuiz")?.addEventListener("submit", async (event) => {
    event.preventDefault();
    const form = new FormData(event.target);
    const answers = module.questions.map((_, index) => Number(form.get(`mq${index}`)));
    const result = recordModuleQuiz(user, module, answers);
    if (result.errors) return; // radios are required, so this is only a safety net
    const button = event.currentTarget.querySelector('button[type="submit"]');
    const message = document.getElementById("moduleActionMessage");
    button.disabled = true;
    message.hidden = false;
    message.textContent = "Submitting answers...";
    try {
      await api.post("/api/modules/attempt", { moduleId: module.id, answers });
      await loadData();
      renderApp();
    } catch (error) {
      message.textContent = error.message || "Unable to save module assessment.";
      button.disabled = false;
    }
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
    resultHtml = `<div class="notice ${last.passed ? "good" : ""}">Latest result: ${last.score}% on version ${last.version}. ${last.passed ? "Passed." : "Not passed; score at least 80% to complete this module."}${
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
