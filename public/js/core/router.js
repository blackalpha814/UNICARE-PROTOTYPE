// Chooses which screen to draw (with role-based guards).
import { state } from "./state.js";
import { incidentReportingUnlocked, postTrainingUnlocked, preTrainingComplete } from "../services/progress.js";
import { renderAdmin, renderInvestigatorIncidents } from "../views/admin.js";
import { renderAssessment } from "../views/assessment.js";
import { renderRoleOverview } from "../views/overview.js";
import { renderPreTrainingScores } from "../views/investigator.js";
import { renderIncidentReport } from "../views/incidents.js";
import { renderModules } from "../views/modules.js";
import { renderScenarios } from "../views/scenarios.js";
import { renderTrainingAdmin } from "../views/training-admin.js";
import { renderSecurity } from "../views/security.js";
import { renderProgress } from "../views/progress.js";
import { renderCompliance } from "../views/compliance.js";
import { renderRetakeApprovals } from "../views/retake-approvals.js";

const MANAGEMENT_ROLES = ["Administrator", "Incident Investigator"];
const ADMIN_ONLY = ["Administrator"];

const MANAGEMENT_VIEWS = [
  "admin",
  "training-admin",
  "pre-scores",
  "assigned-incidents",
  "retake-approvals",
  "compliance",
  "users",
  "assign-incidents",
  "audit-log"
];

const INVESTIGATOR_VIEWS = [
  "dashboard",
  "pre-scores",
  "modules",
  "assigned-incidents",
  "incidents",
  "training-admin",
  "retake-approvals",
  "compliance",
  "security"
];

const EMPLOYEE_VIEWS = [
  "dashboard",
  "modules",
  "scenarios",
  "assessment",
  "post-assessment",
  "report",
  "progress",
  "incidents",
  "security"
];

export function renderRoute() {
  const user = state.currentUser;
  const role = user?.role;

  // Enforce employee progression when a view is restored or entered directly,
  // not only when its sidebar link is clicked.
  if (role === "Employee") {
    if (["modules", "scenarios"].includes(state.view) && !preTrainingComplete()) {
      state.view = "assessment";
      state.assessmentMode = "pre";
    } else if (state.view === "report" && !incidentReportingUnlocked()) {
      state.view = "dashboard";
    } else if (state.view === "post-assessment" && !postTrainingUnlocked()) {
      state.view = "dashboard";
    }
  }

  const routes = {
    dashboard: renderRoleOverview,
    modules: renderModules,
    scenarios: renderScenarios,
    assessment: () => { state.assessmentMode = "pre"; renderAssessment(); },
    "post-assessment": () => { state.assessmentMode = "post"; renderAssessment(); },
    report: renderIncidentReport,
    progress: renderProgress,
    "pre-scores": renderPreTrainingScores,
    "assigned-incidents": () => role === "Administrator"
      ? renderAdmin()
      : renderInvestigatorIncidents({ activeOnly: true }),
    "retake-approvals": renderRetakeApprovals,
    compliance: renderCompliance,
    admin: renderRoleOverview,
    "training-admin": renderTrainingAdmin,
    users: renderAdmin,
    incidents: () => {
      if (role === "Employee") renderIncidentReport();
      else if (role === "Incident Investigator") renderInvestigatorIncidents();
      else renderAdmin();
    },
    "assign-incidents": renderAdmin,
    "audit-log": renderAdmin,
    security: renderSecurity
  };

  // Role-based view access guards.
  if (role === "Employee") {
    if (!EMPLOYEE_VIEWS.includes(state.view)) state.view = "dashboard";
  } else if (role === "Incident Investigator") {
    if (!INVESTIGATOR_VIEWS.includes(state.view)) state.view = "dashboard";
  } else if (role === "Administrator") {
    // Admins can access all views.
  } else {
    state.view = "dashboard";
  }

  if (MANAGEMENT_VIEWS.includes(state.view) && !MANAGEMENT_ROLES.includes(role)) {
    state.view = "dashboard";
  }

  const route = routes[state.view] || renderRoleOverview;
  route();
}
