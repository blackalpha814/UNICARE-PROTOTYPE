import { state } from "./state.js";

// Render hooks keep screens independent of the router.
const handlers = { app: () => {}, login: () => {} };

const NAVIGATION_KEY = "unicare_navigation_v1";

const VALID_VIEWS = [
  "dashboard",
  "modules",
  "scenarios",
  "assessment",
  "post-assessment",
  "report",
  "progress",
  "incidents",
  "pre-scores",
  "assigned-incidents",
  "retake-approvals",
  "compliance",
  "admin",
  "training-admin",
  "users",
  "assign-incidents",
  "audit-log",
  "security"
];

const MANAGEMENT_ROLES = ["Administrator", "Incident Investigator"];

function canAccessManagement(view, user) {
  return view !== "admin" && view !== "training-admin"
    ? true
    : MANAGEMENT_ROLES.includes(user?.role);
}

export function registerRenderers({ app, login }) {
  handlers.app = app;
  handlers.login = login;
}

// Save navigation separately for each authenticated user.
function saveNavigationState() {
  if (!state.currentUser?.id) return;

  const key = `${NAVIGATION_KEY}:${state.currentUser.id}`;

  const navigation = {
    view: state.view,
    activeModule: state.activeModule,
    activeScenario: state.activeScenario,
    assessmentMode: state.assessmentMode
  };

  try {
    sessionStorage.setItem(key, JSON.stringify(navigation));
  } catch (error) {
    console.warn("Unable to save navigation state:", error);
  }
}

// Restore navigation only after backend authentication succeeds.
export function restoreNavigationState() {
  if (!state.currentUser?.id) return;

  // Always start from a safe default.
  state.view = "dashboard";
  state.activeModule = null;
  state.activeScenario = 0;
  state.assessmentMode = "pre";

  const key = `${NAVIGATION_KEY}:${state.currentUser.id}`;

  try {
    const saved = JSON.parse(sessionStorage.getItem(key) || "null");

    if (!saved || typeof saved !== "object") return;

    state.view = VALID_VIEWS.includes(saved.view)
      ? saved.view
      : "dashboard";

    // Only management roles can restore management screens. Investigators
    // are allowed to restore Training management even though they are not
    // administrators.
    if (!canAccessManagement(state.view, state.currentUser)) {
      state.view = "dashboard";
    }

    state.activeModule =
      typeof saved.activeModule === "string"
        ? saved.activeModule
        : null;

    state.activeScenario =
      Number.isInteger(saved.activeScenario) &&
      saved.activeScenario >= 0 &&
      saved.activeScenario < (state.data.scenarios || []).length
        ? saved.activeScenario
        : 0;

    state.assessmentMode =
      ["pre", "post"].includes(saved.assessmentMode)
        ? saved.assessmentMode
        : "pre";
  } catch (error) {
    console.warn("Unable to restore navigation state:", error);
  }
}

// Remove the current user's saved navigation on logout.
export function clearNavigationState(userId) {
  if (!userId) return;

  try {
    sessionStorage.removeItem(`${NAVIGATION_KEY}:${userId}`);
  } catch (error) {
    console.warn("Unable to clear navigation state:", error);
  }
}

export function renderApp() {
  handlers.app();

  // Save after routing so permission-based redirects are respected.
  saveNavigationState();
}

export function showLogin(message = "") {
  handlers.login(message);
}
