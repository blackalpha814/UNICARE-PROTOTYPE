// Training module management: read, validate, save, publish and archive.
// Backend records are authoritative. These helpers update the in-memory view
// only after the corresponding protected API request succeeds.
import { state } from "../core/state.js";
import { TRAINING_MODULES } from "../data/modules.js";
import { api } from "./api.js";

export const LIMITS = {
  title: 80,
  summary: 300,
  objective: 200,
  lesson: 500,
  question: 300,
  option: 150,
  explanation: 300,
  maxQuestions: 5
};

const RISK_LEVELS = ["High", "Medium", "Low"];
const OPTION_COUNT = 3;

// Turns the built-in modules in data/modules.js into editable, published records.
export function seedModules() {
  const now = new Date().toISOString();
  return TRAINING_MODULES.map((module) => ({
    id: module.id,
    title: module.title,
    summary: module.summary,
    risk: module.risk,
    time: module.time,
    minutes: Number.parseInt(module.time, 10) || 15,
    objectives: [...(module.objectives ?? [])],
    lessons: [...module.lessons],
    questions: (module.questions ?? []).map((question) => ({ ...question, options: [...question.options] })),
    status: "published",
    version: 1,
    createdBy: "system",
    createdAt: now,
    updatedBy: "system",
    updatedAt: now
  }));
}

export function getAllModules() {
  return state.data.modules;
}

// Staff only ever see these. Drafts and archived modules are filtered out here.
export function getPublishedModules() {
  return state.data.modules.filter((module) => module.status === "published");
}

export function findModule(id) {
  return state.data.modules.find((module) => module.id === id) || null;
}

function between(text, min, max) {
  return typeof text === "string" && text.length >= min && text.length <= max;
}

// Returns a list of error messages. An empty list means the module is valid.
// forPublish = true applies the stricter "ready for staff" rules.
export function validateModule(module, { forPublish = false } = {}) {
  const errors = [];
  const objectives = Array.isArray(module.objectives) ? module.objectives : [];
  const lessons = Array.isArray(module.lessons) ? module.lessons : [];
  const questions = Array.isArray(module.questions) ? module.questions : [];

  if (!between(module.title, 3, LIMITS.title)) errors.push(`Please give the module a title (3 to ${LIMITS.title} characters).`);
  if (!between(module.summary, 10, LIMITS.summary)) errors.push(`Please add a short description (10 to ${LIMITS.summary} characters).`);
  if (!RISK_LEVELS.includes(module.risk)) errors.push("Please choose a risk level.");
  if (!Number.isInteger(module.minutes) || module.minutes < 1 || module.minutes > 120) {
    errors.push("Please enter the time in whole minutes (1 to 120).");
  }

  objectives.forEach((text, index) => {
    if (!between(text, 1, LIMITS.objective)) errors.push(`Learning objective ${index + 1} needs 1 to ${LIMITS.objective} characters.`);
  });
  lessons.forEach((text, index) => {
    if (!between(text, 1, LIMITS.lesson)) errors.push(`Training content line ${index + 1} needs 1 to ${LIMITS.lesson} characters.`);
  });

  if (questions.length > LIMITS.maxQuestions) errors.push(`A module can have up to ${LIMITS.maxQuestions} questions.`);
  questions.forEach((question, index) => {
    const label = `Question ${index + 1}`;
    if (!between(question.q, 5, LIMITS.question)) errors.push(`${label}: please write the question (5 to ${LIMITS.question} characters).`);
    const options = Array.isArray(question.options) ? question.options : [];
    if (options.length !== OPTION_COUNT || !options.every((option) => between(option, 1, LIMITS.option))) {
      errors.push(`${label}: please fill in all ${OPTION_COUNT} answer options.`);
    } else if (new Set(options).size !== OPTION_COUNT) {
      errors.push(`${label}: each answer option should be different.`);
    }
    if (!Number.isInteger(question.answer) || question.answer < 0 || question.answer >= OPTION_COUNT) {
      errors.push(`${label}: please choose which option is correct.`);
    }
    if (typeof question.explanation !== "string" || question.explanation.length > LIMITS.explanation) {
      errors.push(`${label}: the explanation can be up to ${LIMITS.explanation} characters.`);
    }
    if (forPublish && !between(question.explanation, 1, LIMITS.explanation)) {
      errors.push(`${label}: please add an explanation before publishing.`);
    }
  });

  if (forPublish) {
    if (objectives.length === 0) errors.push("Please add at least one learning objective before publishing.");
    if (lessons.length === 0) errors.push("Please add some training content before publishing.");
    if (questions.length === 0) errors.push("Please add at least one assessment question before publishing.");
  }
  return errors;
}

function canEditModules() {
  return ["Administrator", "Incident Investigator"].includes(state.currentUser?.role);
}

function logAction(action, module) {
  state.data.auditLog.unshift({
    at: new Date().toISOString(),
    actorId: state.currentUser.id,
    action,
    moduleId: module.id,
    title: module.title,
    version: module.version
  });
  state.data.auditLog = state.data.auditLog.slice(0, 200); // keep the log a sensible size
}

function newId() {
  return `custom-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
}

// Create a new draft (existingId = null) or update an existing module.
// Only the listed fields are copied, so unexpected extra fields are ignored.
export async function saveModule(input, existingId = null) {
  if (!canEditModules()) return { errors: ["Only administrators or the Incident Investigator can author modules."] };
  const errors = validateModule(input);
  if (errors.length) return { errors };

  const now = new Date().toISOString();
  const actor = state.currentUser.id;
  const fields = {
    title: input.title,
    summary: input.summary,
    risk: input.risk,
    minutes: input.minutes,
    time: `${input.minutes} min`,
    objectives: [...input.objectives],
    lessons: [...input.lessons],
    questions: input.questions.map((q) => ({
      q: q.q,
      options: [...q.options],
      answer: q.answer,
      explanation: q.explanation
    }))
  };

  if (existingId) {
    const module = findModule(existingId);
    if (!module) return { errors: ["Module not found."] };
    let result;
    try {
      result = await api.post("/api/modules", { ...fields, id: existingId });
    } catch (error) {
      return { errors: error.data?.errors || [error.message || "Module could not be saved."] };
    }
    Object.assign(module, fields, { status: result.status || module.status, version: result.version, updatedBy: actor, updatedAt: now });
    return { module };
  }

  const module = {
    id: newId(),
    ...fields,
    status: "draft",
    version: 1,
    createdBy: actor,
    createdAt: now,
    updatedBy: actor,
    updatedAt: now
  };
  let result;
  try {
    result = await api.post("/api/modules", module);
  } catch (error) {
    return { errors: error.data?.errors || [error.message || "Module could not be saved."] };
  }
  module.id = result.moduleId || module.id;
  module.version = result.version || module.version;
  state.data.modules.push(module);
  return { module };
}

export async function setStatus(id, status) {
  if (status === "archived") {
    if (!["Administrator", "Incident Investigator"].includes(state.currentUser?.role)) return { errors: ["Only administrators or the Incident Investigator can archive modules."] };
  } else if (!canEditModules()) {
    return { errors: ["Only the Incident Investigator can publish modules."] };
  }
  if (status !== "published" && status !== "archived") return { errors: ["That status is not recognised."] };
  const module = findModule(id);
  if (!module) return { errors: ["Module not found."] };
  if (status === "published") {
    const errors = validateModule(module, { forPublish: true });
    if (errors.length) return { errors };
  }
  let result;
  try {
    result = await api.post("/api/modules/status", { id, status });
  } catch (error) {
    return { errors: error.data?.errors || [error.message || "Module status could not be changed."] };
  }
  module.status = status;
  module.updatedBy = state.currentUser.id;
  module.updatedAt = new Date().toISOString();
  return { module };
}

// Scores a module quiz and stores the result WITH the module version taken.
// The score is saved as a number, so later edits never change past results.
export function recordModuleQuiz(user, module, answers) {
  const total = module.questions.length;
  const valid = answers.length === total && answers.every((a) => Number.isInteger(a) && a >= 0 && a < OPTION_COUNT);
  if (total === 0 || !valid) return { errors: ["Please answer every question before submitting."] };
  const correct = module.questions.filter((question, index) => answers[index] === question.answer).length;
  const result = {
    moduleId: module.id,
    version: module.version,
    correct,
    total,
    score: Math.round((correct / total) * 100),
    answers,
    at: new Date().toISOString()
  };
  return result;
}
