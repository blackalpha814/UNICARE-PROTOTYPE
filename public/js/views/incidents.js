// Incident report screen.
import { shell } from "../components/shell.js";
import { topbar } from "../components/topbar.js";
import { state } from "../core/state.js";
import { escapeHtml } from "../lib/escape.js";
import { loadData } from "../services/store.js";

export function renderIncidentReport() {
  if (state.view === "incidents" && state.currentUser?.role === "Employee") {
    renderMyIncidentList();
    return;
  }
  shell(`
    ${topbar("Report a billing security incident", "Capture suspicious events early so the organization can contain risk and preserve evidence.")}
    <section class="panel">
      <form id="incidentForm" class="form-grid">
        <div class="grid cols-2">
          <div class="field">
            <label for="category">Incident category</label>
            <select id="category" name="category" required>
              <option>Suspicious billing email</option>
              <option>Unauthorized billing change</option>
              <option>Patient billing data exposure</option>
              <option>Lost or misdirected billing document</option>
              <option>Unusual account activity</option>
            </select>
          </div>
          <div class="field">
            <label for="severity">Severity</label>
            <select id="severity" name="severity" required>
              <option>Low</option>
              <option>Medium</option>
              <option>High</option>
            </select>
          </div>
        </div>
        <div class="field">
          <label for="summary">What happened?</label>
          <textarea id="summary" name="summary" placeholder="Include date, system, account, patient or payer data involved, and the action already taken." required></textarea>
        </div>
        <button class="btn" type="submit">Submit incident report</button>
      </form>
      <div id="incidentSaved"></div>
    </section>
    <section class="panel" style="margin-top:16px">
      <h2>My submitted incidents</h2>
      ${state.data.incidents.length ? `<div class="grid">${state.data.incidents.map(renderReportedIncident).join("")}</div>` : "<p>No incidents submitted by you yet.</p>"}
    </section>
  `);
  bindIncidentSummaries();
  document.getElementById("incidentForm").addEventListener("submit", async (event) => {
    event.preventDefault();
    const form = new FormData(event.target);
    const response = await fetch("/api/incidents", { method: "POST", headers: { "Content-Type": "application/json" }, credentials: "same-origin", body: JSON.stringify({ category: form.get("category"), severity: form.get("severity"), summary: form.get("summary") }) });
    if (!response.ok) { document.getElementById("incidentSaved").innerHTML = '<div class="notice">Unable to save the incident report.</div>'; return; }
    await loadData();
    renderIncidentReport();
    document.getElementById("incidentSaved").innerHTML = '<div class="notice good">Incident report submitted. The admin dashboard can now monitor it.</div>';
  });
}

function renderMyIncidentList() {
  const incidents = (state.data.incidents || []).filter((incident) => incident.reporter_id === state.currentUser.id);
  shell(`${topbar("My Incidents", "Follow updates, investigation notes, and resolutions for incidents you reported.")}
    <div class="grid">${incidents.length ? incidents.map(renderReportedIncident).join("") : "<p>No incidents reported yet.</p>"}</div>`);
  bindIncidentSummaries();
}

function renderReportedIncident(incident) {
  // Show identity in the tile and keep the existing report details in the expandable area.
  const reporter = state.data.users.find((user) => user.id === incident.reporter_id);
  const investigator = state.data.users.find((user) => user.id === incident.assigned_investigator);
  return `<article class="incident-card">
    <div class="incident-summary" data-incident-summary role="button" tabindex="0" aria-expanded="false">
      <div><div class="pill-row"><span class="pill">${escapeHtml(incident.id)}</span><span class="pill">${escapeHtml(incident.severity)}</span><span class="pill">${escapeHtml(incident.status)}</span></div><h3>${escapeHtml(incident.category)}</h3><p>Reported by: ${escapeHtml(reporter?.name || state.currentUser?.name || "You")}</p></div>
      <span class="incident-chevron" aria-hidden="true">⌄</span>
    </div>
    <div class="incident-detail"><div>
      <p>${escapeHtml(incident.summary)}</p>
      <p><strong>Submitted:</strong> ${escapeHtml(new Date(incident.created_at).toLocaleString())}${investigator ? `<br /><strong>Assigned investigator:</strong> ${escapeHtml(investigator.name)}` : ""}</p>
      ${incident.investigation_notes ? `<p><strong>Investigation notes:</strong> ${escapeHtml(incident.investigation_notes)}</p>` : ""}
      ${incident.actions ? `<p><strong>Latest action:</strong> ${escapeHtml(incident.actions)}</p>` : ""}
      ${incident.resolution ? `<p><strong>Resolution:</strong> ${escapeHtml(incident.resolution)}</p>` : ""}
      ${incident.closed_at ? `<p><strong>Closed:</strong> ${escapeHtml(new Date(incident.closed_at).toLocaleString())}</p>` : ""}
    </div></div>
  </article>`;
}

function bindIncidentSummaries() {
  // Keep only one incident detail open at a time in this list.
  document.querySelectorAll("[data-incident-summary]").forEach((summary) => {
    const toggle = () => {
      const card = summary.closest(".incident-card");
      const detail = card.querySelector(".incident-detail");
      const wasOpen = card.classList.contains("is-expanded");
      document.querySelectorAll(".incident-card.is-expanded").forEach((openCard) => {
        openCard.classList.remove("is-expanded");
        openCard.querySelector("[data-incident-summary]")?.setAttribute("aria-expanded", "false");
        openCard.querySelector(".incident-detail").style.maxHeight = "0px";
      });
      if (!wasOpen) {
        card.classList.add("is-expanded");
        summary.setAttribute("aria-expanded", "true");
        detail.style.maxHeight = `${detail.scrollHeight}px`;
      }
    };
    summary.addEventListener("click", toggle);
    summary.addEventListener("keydown", (event) => {
      // Enter and Space make the tile usable without a mouse.
      if (event.key === "Enter" || event.key === " ") { event.preventDefault(); toggle(); }
    });
  });
}

