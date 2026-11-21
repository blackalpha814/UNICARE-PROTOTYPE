// Account security screen: self-service TOTP MFA enrollment.
import { shell } from "../components/shell.js";
import { topbar } from "../components/topbar.js";
import { state } from "../core/state.js";
import { escapeHtml } from "../lib/escape.js";

let owner = null;
let status = null;
let secret = "";
let notice = "";
let error = "";

export function renderSecurity() {
  if (owner !== state.currentUser?.id) {
    owner = state.currentUser?.id;
    status = null;
    secret = "";
    notice = "";
    error = "";
  }
  shell(`
    ${topbar("Account security", "Protect your Unicare account with an authenticator app and a second verification step.")}
    <section class="panel">
      <h2>Multi-factor authentication</h2>
      ${error ? `<div class="notice" role="alert">${escapeHtml(error)}</div>` : ""}
      ${notice ? `<div class="notice good" role="status">${escapeHtml(notice)}</div>` : ""}
      ${status === null ? "<p>Checking MFA status…</p>" : status.enabled ?
        '<div class="notice good">MFA is enabled for this account.</div>' :
        `<p>MFA is not enabled. Start enrollment, add the displayed secret to an authenticator app, then verify the generated six-digit code.</p>
         ${secret ? `<div class="field"><label for="mfaSecret">Authenticator secret</label><input id="mfaSecret" value="${escapeHtml(secret)}" readonly /></div>
           <form id="mfaVerifyForm" class="form-grid" style="margin-top:14px"><div class="field"><label for="mfaCode">Six-digit code</label><input id="mfaCode" name="code" inputmode="numeric" pattern="[0-9]{6}" maxlength="6" required /></div><button class="btn success" type="submit">Enable MFA</button></form>`
          : '<button class="btn" id="startMfa" type="button">Start MFA enrollment</button>'}`}
    </section>
  `);
  if (status === null) loadStatus();
  document.getElementById("startMfa")?.addEventListener("click", enroll);
  document.getElementById("mfaVerifyForm")?.addEventListener("submit", enable);
}

async function loadStatus() {
  try {
    const response = await fetch("/api/auth/mfa/status", { credentials: "same-origin" });
    const result = await response.json();
    if (!response.ok) throw new Error(result.error || "Unable to read MFA status.");
    status = result;
  } catch (caught) {
    error = caught.message;
    status = { enabled: false };
  }
  renderSecurity();
}

async function enroll() {
  error = "";
  try {
    const response = await fetch("/api/auth/mfa/enroll", { method: "POST", credentials: "same-origin" });
    const result = await response.json();
    if (!response.ok) throw new Error(result.error || "Unable to start MFA enrollment.");
    secret = result.secret;
    notice = "Enrollment started. Add the secret to your authenticator app.";
  } catch (caught) {
    error = caught.message;
  }
  renderSecurity();
}

async function enable(event) {
  event.preventDefault();
  error = "";
  const code = new FormData(event.target).get("code");
  try {
    const response = await fetch("/api/auth/mfa/enable", { method: "POST", headers: { "Content-Type": "application/json" }, credentials: "same-origin", body: JSON.stringify({ code }) });
    const result = await response.json();
    if (!response.ok) throw new Error(result.error || "The MFA code was not accepted.");
    status = { enabled: true };
    secret = "";
    notice = "MFA is now enabled for your account.";
  } catch (caught) {
    error = caught.message;
  }
  renderSecurity();
}
