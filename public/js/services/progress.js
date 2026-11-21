// Progress, score and risk calculations.
import { state } from "../core/state.js";
import { average } from "../lib/format.js";
import { getPublishedModules } from "./modules.js";

export function currentUserRecord() {
  return state.data.currentUser || state.data.users.find((user) => user.id === state.currentUser.id);
}

// Progress for one module (0 to 100).
// If the user has never opened the module, there is no saved value, so use 0.
export function moduleProgress(user, moduleId) {
  return user.progress?.[moduleId] ?? 0;
}

// The words shows on a module card instead of a bare number.
export function moduleStatus(percent) {
  if (percent >= 100) return "Completed";   // finished
  if (percent > 0) return "In progress";    // started but not finished
  return "Not started";                     // never opened
}

// The text shows for overall completion. Shows "Not started" instead of 0%.
export function completionLabel(percent) {
  return percent > 0 ? `${percent}%` : "Not started";
}

// Overall completion, counted only over modules that staff can currently see (published).
export function completionPercent(user = currentUserRecord()) {
  return average(getPublishedModules().map((module) => moduleProgress(user, module.id)));
}

export function assessmentScore(answers) {
  if (!answers) return null;
  const questions = state.data.assessmentQuestions || [];
  if (!questions.length) return null;
  const selected = Array.isArray(answers) ? answers : Object.values(answers);
  if (selected.length !== questions.length) return null;
  return Math.round(questions.reduce((total, question, index) => (
    total + (Number(selected[index]) === question.answer ? 1 : 0)
  ), 0) / questions.length * 100);
}

export function riskLevel(user) {
  const post = assessmentScore(user.assessments.post) ?? 0; // no post-test counts as 0
  const complete = completionPercent(user);
  if (post >= 80 && complete >= 80) return "Low";
  if (post >= 60 || complete >= 50) return "Medium";
  return "High";
}

export function nextAction(user) {
  if (!user.assessments.pre) return "Start with the pre-training assessment so the system can capture your baseline awareness.";
  if (completionPercent(user) < 100) return "Continue the billing-focused modules. Each one is short and tied to a real financial risk.";
  if (user.scenarioResults.length < (state.data.scenarioIds || []).length) return "Work through the decision scenarios to practice safe action under pressure.";
  if (!user.assessments.post) return "Take the post-training assessment to measure improvement.";
  return "Training cycle complete. Keep reporting suspicious billing events and refresh modules monthly.";
}

export function nextIncidentId() {
  const highest = state.data.incidents.reduce(
    (max, incident) => Math.max(max, Number(incident.id.replace("INC-", "")) || 0),
    1000
  );
  return `INC-${highest + 1}`;
}

// Number of published modules the user has completed (progress 100 / status completed).
export function completedModuleCount(user = currentUserRecord()) {
  return new Set((user.assignments || [])
    .filter((assignment) => assignment.status === "completed" && (assignment.progress ?? 0) >= 100)
    .map((assignment) => assignment.module_id)).size;
}

// Pre-training assessment has been attempted at least once.
export function preTrainingComplete(user = currentUserRecord()) {
  return Boolean(user.assessments?.pre);
}

// Post-training assessment has been attempted at least once.
export function postTrainingComplete(user = currentUserRecord()) {
  return Boolean(user.assessments?.post);
}

// Incident reporting unlocks after 3 completed training modules.
export function incidentReportingUnlocked(user = currentUserRecord()) {
  return completedModuleCount(user) >= 3;
}

// Post-training assessment unlocks after all 8 completed training modules.
export function postTrainingUnlocked(user = currentUserRecord()) {
  return completedModuleCount(user) >= 8;
}

// Training modules unlock after pre-training is complete.
export function trainingModulesUnlocked(user = currentUserRecord()) {
  return preTrainingComplete(user);
}

// Returns lock info for a nav item: { locked, hint }.
export function lockFor(view, user = currentUserRecord()) {
  const role = user.role;
  if (role === "Employee") {
    switch (view) {
      case "modules":
      case "scenarios":
        return { locked: !preTrainingComplete(user), hint: "Complete the pre-training assessment first to unlock training modules." };
      case "report":
        return { locked: !incidentReportingUnlocked(user), hint: "Complete 3 training modules before reporting an incident." };
      case "post-assessment":
        return { locked: !postTrainingUnlocked(user), hint: "Complete all eight training modules to unlock the post-training assessment." };
      default:
        return { locked: false, hint: "" };
    }
  }
  return { locked: false, hint: "" };
}
