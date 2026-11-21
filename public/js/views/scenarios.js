// Scenario practice screen.
import { shell } from "../components/shell.js";
import { topbar } from "../components/topbar.js";
import { renderApp } from "../core/render.js";
import { state } from "../core/state.js";
import { currentUserRecord } from "../services/progress.js";
import { loadData } from "../services/store.js";

export function renderScenarios() {
  const user = currentUserRecord();
  const scenarios = state.data.scenarios || [];
  const scenario = scenarios[state.activeScenario];
  const alreadyDone = user.scenarioResults.some((result) => result.id === scenario.id);
  shell(`
    ${topbar("Realistic billing scenarios", "Practice decisions that reduce phishing, payment diversion, privacy, and refund abuse risks.")}
    <section class="scenario-stage">
      <div class="pill-row"><span class="pill">Scenario ${state.activeScenario + 1} of ${scenarios.length}</span></div>
      <h2>${scenario.title}</h2>
      <p>${scenario.setup}</p>
      <div class="choice-list">
        ${scenario.choices
          .map((choice, index) => `<button class="choice" type="button" data-choice="${index}" ${alreadyDone ? "disabled" : ""}>${choice.text}</button>`)
          .join("")}
      </div>
      <div id="scenarioFeedback">${renderScenarioFeedback(user, scenario)}</div>
      <div class="button-row">
        <button class="btn secondary" id="prevScenario" type="button">Previous</button>
        <button class="btn" id="nextScenario" type="button">Next</button>
      </div>
    </section>
  `);

  document.querySelectorAll("[data-choice]").forEach((button) => {
    button.addEventListener("click", () => {
      const choice = scenario.choices[Number(button.dataset.choice)];
      fetch("/api/scenarios", { method: "POST", headers: { "Content-Type": "application/json" }, credentials: "same-origin", body: JSON.stringify({ scenarioId: scenario.id, selectedIndex: Number(button.dataset.choice) }) }).then(() => loadData()).then(() => renderApp());
    });
  });
  document.getElementById("prevScenario").addEventListener("click", () => {
    state.activeScenario = Math.max(0, state.activeScenario - 1);
    renderApp();
  });
  document.getElementById("nextScenario").addEventListener("click", () => {
    state.activeScenario = Math.min(scenarios.length - 1, state.activeScenario + 1);
    renderApp();
  });
}

function renderScenarioFeedback(user, scenario) {
  const result = user.scenarioResults.find((item) => item.id === scenario.id);
  if (!result) return `<div class="notice">Choose the action you would take in the billing office.</div>`;
  return `<div class="notice ${result.safe ? "good" : ""}">${result.feedback}</div>`;
}
