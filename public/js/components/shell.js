// Application layout manager: controls systems navigation sidebar and handles view routing for authenticated users.
import { app } from "../core/dom.js";
import { renderApp } from "../core/render.js";
import { state } from "../core/state.js";
import { escapeHtml } from "../lib/escape.js";
import { logout } from "../services/auth.js";
import { currentUserRecord, lockFor } from "../services/progress.js";

const EMPLOYEE_NAV = [
  { id: "dashboard", label: "Overview" },
  { id: "modules", label: "My Training" },
  { id: "scenarios", label: "Billing Scenarios" },
  { id: "assessment", label: "Pre-Training Assessment" },
  { id: "post-assessment", label: "Post-Training Assessment" },
  { id: "progress", label: "My Progress" },
  { id: "report", label: "Report an Incident" },
  { id: "incidents", label: "My Incidents" },
  { id: "security", label: "My Profile" }
];

const INVESTIGATOR_NAV = [
  { id: "dashboard", label: "My Overview" },
  { id: "pre-scores", label: "Pre-Training Scores" },
  { id: "modules", label: "Training Modules" },
  { id: "assigned-incidents", label: "Assigned Incidents" },
  { id: "incidents", label: "All Incident Records" },
  { id: "training-admin", label: "Module Management" },
  { id: "retake-approvals", label: "Retake Approvals" },
  { id: "compliance", label: "Compliance Score" },
  { id: "security", label: "My Profile" }
];

const ADMIN_NAV = [
  { id: "admin", label: "System Overview" },
  { id: "modules", label: "My Training" },
  { id: "progress", label: "My Progress" },
  { id: "training-admin", label: "Module Management" },
  { id: "users", label: "User Management" },
  { id: "incidents", label: "Incident Records" },
  { id: "assigned-incidents", label: "Assigned Incidents" },
  { id: "assign-incidents", label: "Resolved Incidents" },
  { id: "audit-log", label: "Access Log" },
  { id: "security", label: "My Profile" }
];

function navItemsFor(role, user) {
  const base = role === "Employee" ? EMPLOYEE_NAV : role === "Incident Investigator" ? INVESTIGATOR_NAV : ADMIN_NAV;
  return base.map((item) => {
    const { locked, hint } = lockFor(item.id, user);
    return { ...item, locked, hint };
  });
}

let navigationEventsBound = false;

function bindNavigationEvents() {
  if (navigationEventsBound) return;
  navigationEventsBound = true;

  app.addEventListener("click", (event) => {
    const button = event.target.closest("[data-view]");
    if (!button || !app.contains(button)) return;
    event.preventDefault();

    const id = button.dataset.view;
    if (button.classList.contains("locked")) {
      const message = document.getElementById("navLockMessage");
      if (!message) return;
      message.textContent = `${button.dataset.lockLabel}: ${button.dataset.lockHint}`;
      message.hidden = false;
      if (shell.lockMessageTimeout) clearTimeout(shell.lockMessageTimeout);
      shell.lockMessageTimeout = setTimeout(() => {
        message.hidden = true;
        message.textContent = "";
      }, 4000);
      return;
    }

    state.view = id;
    state.activeModule = null;
    renderApp();
  });
}

export function shell(content) {
  const user = currentUserRecord();
  const navItems = navItemsFor(user.role, user);
  bindNavigationEvents();

  app.innerHTML = `
    <section class="layout">
      <aside class="sidebar" aria-label="Primary navigation">
        <div class="sidebar-title">
          <a class="brand" href="#" data-view="dashboard" aria-label="Go to overview">Unicare <span>Secure Billing</span></a>
          <span>${escapeHtml(user.role)}</span>
        </div>
        <nav class="nav-list" aria-label="Application sections">
          ${navItems
            .map(
              ({ id, label, locked, hint }) => {
                const active = state.view === id;
                const classes = [locked ? "locked" : "", active ? "active" : ""].filter(Boolean).join(" ");
                const mutedStyle = locked ? ' style="color:rgba(255,255,255,0.48);cursor:help"' : "";
                return `<button type="button" data-view="${id}" class="${classes}"${active ? ' aria-current="page"' : ""}${locked ? ` aria-disabled="true" data-lock-hint="${escapeHtml(hint)}" data-lock-label="${escapeHtml(label)}"` : ""}${mutedStyle}>${escapeHtml(label)}</button>`;
              }
            )
            .join("")}
        </nav>
        <p id="navLockMessage" class="nav-lock-message" role="status" aria-live="polite" hidden></p>
        <div class="sidebar-footer">
          Signed in as ${escapeHtml(user.name)}<br />
          <button class="btn secondary" type="button" id="logoutButton">Log out</button>
        </div>
      </aside>
      <section class="content">${content}</section>
    </section>
  `;

  document.getElementById("logoutButton").addEventListener("click", logout);
}
