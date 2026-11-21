// Admin screen: create, edit, publish and archive training modules.
import { shell } from "../components/shell.js";
import { topbar } from "../components/topbar.js";
import { renderApp } from "../core/render.js";
import { state } from "../core/state.js";
import { escapeHtml } from "../lib/escape.js";
import { LIMITS, findModule, getAllModules, saveModule, setStatus } from "../services/modules.js";
import { saveData } from "../services/store.js";

// Screen status kept in this file: null = list, "new" = blank form, or a module id.
let editing = null;
let draftInput = null; // what the admin typed, kept so a validation error does not wipe the form
let errors = [];
let notice = "";
let owner = null;

const EMPTY_QUESTION = { q: "", options: ["", "", ""], answer: 0, explanation: "" };

export function renderTrainingAdmin() {
  if (owner !== state.currentUser.id) {
    // A different admin signed in: never show the previous admin's half-finished form.
    editing = null;
    draftInput = null;
    errors = [];
    notice = "";
    owner = state.currentUser.id;
  }
  shell(`
    ${topbar("Training management", "Create, review, publish and archive billing-security training modules.")}
    ${
      errors.length
        ? `<div class="notice" role="alert"><strong>A few things to check:</strong><ul>${errors.map((e) => `<li>${escapeHtml(e)}</li>`).join("")}</ul></div>`
        : ""
    }
    ${notice ? `<div class="notice good">${escapeHtml(notice)}</div>` : ""}
    ${editing ? formHtml() : listHtml()}
  `);
  wire();
}

function userName(id) {
  if (id === "system") return "System";
  return state.data.users.find((user) => user.id === id)?.name ?? id;
}

function listHtml() {
  const investigator = state.currentUser?.role === "Incident Investigator";
  const administrator = state.currentUser?.role === "Administrator";
  const pendingReviews = (state.data.moduleReviewRequests || []).filter((request) => request.status === "pending");
  const pendingDeletionCount = getAllModules().filter((module) => module.pending_deletion).length;
  const rows = getAllModules()
    .map(
      (module) => {
        const review = (state.data.moduleReviewRequests || []).find((request) => request.module_id === module.id && request.status === "pending");
        const canEdit = investigator || (administrator && module.status === "draft" && module.createdBy === state.currentUser.id);
        return `
      <tr>
        <td>${escapeHtml(module.title)}</td>
        <td><span class="pill">${escapeHtml(module.status)}</span>${review ? ' <span class="pill">Review requested</span>' : ""}${module.pending_deletion ? ' <span class="pill amber">Scheduled for deletion — archived over 30 days ago.</span>' : ""}</td>
        <td>v${module.version}</td>
        <td>${module.questions.length}</td>
        <td>${escapeHtml(new Date(module.updatedAt).toLocaleString())}</td>
        <td>
          ${investigator && module.status !== "published" ? `<button class="btn success" type="button" data-publish="${escapeHtml(module.id)}">Review and publish</button>` : ""}
          ${canEdit && module.status !== "published" ? `<button class="btn secondary" type="button" data-edit="${escapeHtml(module.id)}">${module.status === "archived" ? "Review draft" : "Edit"}</button>` : ""}
          ${administrator && module.status === "published" ? `<button class="btn secondary" type="button" data-archive="${escapeHtml(module.id)}">Archive & request review</button>` : ""}
        </td>
      </tr>`;
      }
    )
    .join("");
  const log = state.data.auditLog
    .slice(0, 10)
    .map(
      (entry) =>
        `<li>${escapeHtml(new Date(entry.at).toLocaleString())}: ${escapeHtml(userName(entry.actor_id ?? entry.actorId))} ${escapeHtml(entry.action)} "${escapeHtml(entry.title || entry.entity_id || entry.entityId || "record")}"${entry.details?.version ? ` (v${entry.details.version})` : ""}</li>`
    )
    .join("");
  const versions = (state.data.moduleVersions || [])
    .map((entry) => `<li><strong>${escapeHtml(findModule(entry.module_id)?.title || entry.module_id)}</strong> v${entry.version} created by ${escapeHtml(userName(entry.created_by))} on ${escapeHtml(new Date(entry.created_at).toLocaleString())}</li>`)
    .join("");
  return `
    <section class="panel">
      ${investigator && pendingReviews.length ? `<div class="notice good">${pendingReviews.length} module${pendingReviews.length === 1 ? " is" : "s are"} waiting for investigator review.</div>` : ""}
      ${pendingDeletionCount ? '<div class="notice">Scheduled deletion is a flag only in this prototype; no modules are deleted automatically. A backend scheduler is planned for a future improvement.</div>' : ""}
      ${investigator ? '<div class="button-row"><button class="btn" id="addModule" type="button">Add module</button></div>' : '<div class="button-row"><button class="btn" id="addModule" type="button">Create draft module</button></div><div class="notice">Administrators can create and edit their own draft modules. Publishing is reserved for the Incident Investigator.</div>'}
      <div class="table-wrap">
        <table>
          <thead><tr><th>Title</th><th>Status</th><th>Version</th><th>Questions</th><th>Updated</th><th>Actions</th></tr></thead>
          <tbody>${rows}</tbody>
        </table>
      </div>
    </section>
    <section class="panel" style="margin-top:16px">
      <h2>Recent administrative actions</h2>
      ${log ? `<ul class="lesson-list" id="auditLog">${log}</ul>` : "<p>No actions recorded yet.</p>"}
    </section>
    <section class="panel" style="margin-top:16px">
      <h2>Module version history</h2>
      ${versions ? `<ul class="lesson-list">${versions}</ul>` : "<p>No module versions recorded yet.</p>"}
    </section>`;
}

function blankModule() {
  return { title: "", summary: "", risk: "Medium", minutes: 15, objectives: [], lessons: [], questions: [] };
}

function formHtml() {
  const storedModule = editing === "new" ? blankModule() : findModule(editing);
  const module = draftInput ? { ...storedModule, ...draftInput } : storedModule;
  const adminLock = getAdminEditLock(module);
  const slots = Array.from({ length: LIMITS.maxQuestions }, (_, index) => module.questions[index] ?? EMPTY_QUESTION);
  const v = escapeHtml; // short alias: every value placed in the form is escaped
  return `
    <section class="panel">
      <h2>${editing === "new" ? "New module (saved as a draft)" : `Edit module${module.status ? ` (${v(module.status)})` : ""}`}</h2>
      ${adminLock.locked ? `<div class="notice" role="status">This module cannot be edited yet. Modules are locked for editing for 60 days after creation. It will become editable on ${escapeHtml(adminLock.unlockDate.toLocaleDateString())}.</div>` : ""}
      <form id="moduleForm" class="form-grid">
        <div class="field"><label for="title">Module title</label>
          <input id="title" name="title" maxlength="${LIMITS.title}" value="${v(module.title)}" /></div>
        <div class="field"><label for="summary">Description</label>
          <textarea id="summary" name="summary" maxlength="${LIMITS.summary}">${v(module.summary)}</textarea></div>
        <div class="grid cols-2">
          <div class="field"><label for="risk">Risk level</label>
            <select id="risk" name="risk">
              ${["High", "Medium", "Low"].map((r) => `<option ${module.risk === r ? "selected" : ""}>${r}</option>`).join("")}
            </select></div>
          <div class="field"><label for="minutes">Time (minutes)</label>
            <input id="minutes" name="minutes" type="number" min="1" max="120" value="${v(module.minutes)}" /></div>
        </div>
        <div class="field"><label for="objectives">Learning objectives (one per line)</label>
          <textarea id="objectives" name="objectives">${v(module.objectives.join("\n"))}</textarea></div>
        <div class="field"><label for="lessons">Training content (one point per line)</label>
          <textarea id="lessons" name="lessons">${v(module.lessons.join("\n"))}</textarea></div>
        ${slots
          .map(
            (question, i) => `
          <fieldset class="assessment-question">
            <legend>Question ${i + 1} (leave blank to skip)</legend>
            <div class="field"><label for="q${i}_text">Question</label>
              <input id="q${i}_text" name="q${i}_text" maxlength="${LIMITS.question}" value="${v(question.q)}" /></div>
            ${[0, 1, 2]
              .map(
                (j) => `<div class="field"><label for="q${i}_opt${j}">Option ${j + 1}</label>
              <input id="q${i}_opt${j}" name="q${i}_opt${j}" maxlength="${LIMITS.option}" value="${v(question.options[j] ?? "")}" /></div>`
              )
              .join("")}
            <div class="field"><label for="q${i}_correct">Correct option</label>
              <select id="q${i}_correct" name="q${i}_correct">
                ${[0, 1, 2].map((j) => `<option value="${j}" ${question.answer === j ? "selected" : ""}>Option ${j + 1}</option>`).join("")}
              </select></div>
            <div class="field"><label for="q${i}_expl">Explanation shown after answering</label>
              <input id="q${i}_expl" name="q${i}_expl" maxlength="${LIMITS.explanation}" value="${v(question.explanation)}" /></div>
          </fieldset>`
          )
          .join("")}
        <div class="button-row">
          <button class="btn success" type="submit" id="saveModule" ${adminLock.locked ? "disabled" : ""}>Save</button>
          <button class="btn secondary" type="button" id="cancelEdit">Cancel</button>
        </div>
      </form>
    </section>`;
}

function getAdminEditLock(module) {
  if (state.currentUser?.role !== "Administrator" || !module?.createdAt || editing === "new") return { locked: false, unlockDate: null };
  const createdAt = new Date(module.createdAt);
  const unlockDate = new Date(createdAt.getTime() + 60 * 24 * 60 * 60 * 1000);
  return { locked: Number.isFinite(createdAt.getTime()) && Date.now() < unlockDate.getTime(), unlockDate };
}

// Reads the form into the same shape the service validates.
function readForm(form) {
  const data = new FormData(form);
  const get = (name) => (data.get(name) ?? "").toString();
  const lines = (name) => get(name).split("\n").map((line) => line.trim()).filter(Boolean);
  const questions = [];
  for (let i = 0; i < LIMITS.maxQuestions; i += 1) {
    const q = get(`q${i}_text`).trim();
    const options = [0, 1, 2].map((j) => get(`q${i}_opt${j}`).trim());
    const explanation = get(`q${i}_expl`).trim();
    if (!q && options.every((option) => !option) && !explanation) continue; // untouched slot
    questions.push({ q, options, answer: Number(get(`q${i}_correct`)), explanation });
  }
  return {
    title: get("title").trim(),
    summary: get("summary").trim(),
    risk: get("risk"),
    minutes: Number(get("minutes")),
    objectives: lines("objectives"),
    lessons: lines("lessons"),
    questions
  };
}

function reset(message = "") {
  editing = null;
  draftInput = null;
  errors = [];
  notice = message;
}

function wire() {
  document.getElementById("addModule")?.addEventListener("click", () => {
    reset();
    editing = "new";
    renderApp();
  });
  document.querySelectorAll("[data-edit]").forEach((button) => {
    button.addEventListener("click", () => {
      reset();
      editing = button.dataset.edit;
      renderApp();
    });
  });
  document.querySelectorAll("[data-publish]").forEach((button) => {
    button.addEventListener("click", () => changeStatus(button.dataset.publish, "published"));
  });
  document.querySelectorAll("[data-archive]").forEach((button) => {
    button.addEventListener("click", () => changeStatus(button.dataset.archive, "archived"));
  });
  document.getElementById("cancelEdit")?.addEventListener("click", () => {
    reset();
    renderApp();
  });
  document.getElementById("moduleForm")?.addEventListener("submit", async (event) => {
    event.preventDefault();
    const input = readForm(event.target);
    const result = await saveModule(input, editing === "new" ? null : editing);
    if (result.errors) {
      errors = result.errors;
      draftInput = input;
      notice = "";
      renderApp();
      return;
    }
    saveData();
    reset(`Saved "${result.module.title}" as ${result.module.status} (version ${result.module.version}).`);
    renderApp();
  });
}

async function changeStatus(id, status) {
  const result = await setStatus(id, status);
  if (result.errors) {
    reset();
    errors = result.errors;
  } else {
    saveData();
    reset(`"${result.module.title}" is now ${result.module.status}.`);
  }
  renderApp();
}
