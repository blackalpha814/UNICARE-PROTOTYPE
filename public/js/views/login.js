// Login screen.
import { app } from "../core/dom.js";
import { handleLogin, requestPasswordReset, resetPassword } from "../services/auth.js";
import { escapeHtml } from "../lib/escape.js";

export function renderLogin(message = "", resetToken = new URLSearchParams(window.location.search).get("reset")) {
  app.innerHTML = `
    <section class="auth-layout">
      <div class="auth-hero">
        <div class="brand-mark">Unicare Cyber Billing</div>
        <h1>Cybersecurity awareness training for safer healthcare billing.</h1>
        <p>
          A focused framework for reducing human-related billing risks: phishing, unauthorized payment changes,
          patient information exposure, weak reporting habits, and missing evidence of training improvement.
        </p>
        <div class="hero-points">
          <div class="hero-point"><strong>8</strong><span>Billing-focused modules</span></div>
          <div class="hero-point"><strong>3</strong><span>Realistic decision scenarios</span></div>
          <div class="hero-point"><strong>2</strong><span>Assessment points for evidence</span></div>
        </div>
      </div>
      <div class="auth-panel">
        <section class="login-card">
          <h2>Secure staff login</h2>
          <p>Your credentials are securely verified by the UniCare authentication server.</p>
          <form id="loginForm" class="form-grid">
            <div class="field">
              <label for="email">Email</label>
              <input id="email" name="email" type="email" autocomplete="username" required />
            </div>
            <div class="field">
              <label for="password">Password</label>
              <input id="password" name="password" type="password" autocomplete="current-password" required />
            </div>
            <div class="button-row">
              <button class="btn" type="submit">Log in</button>
              ${resetToken
                ? '<button class="btn secondary" id="cancelResetButton" type="button">Back to login</button>'
                : '<button class="btn secondary" id="forgotPasswordButton" type="button">Forgot password?</button>'}
            </div>
            <div class="error" role="alert">${escapeHtml(message)}</div>
          </form>
          ${resetToken
            ? `<form id="resetPasswordForm" class="form-grid" style="margin-top:20px">
                <h3>Choose a new password</h3>
                <input type="hidden" name="token" value="${escapeHtml(resetToken)}" />
                <div class="field"><label for="newPassword">New password</label><input id="newPassword" name="newPassword" type="password" minlength="12" autocomplete="new-password" required /><small>Use at least 12 characters.</small></div>
                <div class="field"><label for="confirmPassword">Confirm new password</label><input id="confirmPassword" name="confirmPassword" type="password" minlength="12" autocomplete="new-password" required /></div>
                <button class="btn" type="submit">Reset password</button>
                <div id="resetPasswordStatus" role="status"></div>
              </form>`
            : `<form id="forgotPasswordForm" class="form-grid" style="display:none;margin-top:20px">
                <h3>Reset your password</h3>
                <p>Enter your account email to request a one-time reset link. Email delivery must be configured; otherwise contact an administrator for help.</p>
                <div class="field"><label for="resetEmail">Account email</label><input id="resetEmail" name="resetEmail" type="email" autocomplete="email" required /></div>
                <div class="button-row"><button class="btn" type="submit">Send reset link</button><button class="btn secondary" id="cancelResetButton" type="button">Back to login</button></div>
                <div id="resetRequestStatus" role="status"></div>
              </form>`}
        </section>
      </div>
    </section>
  `;

  document.getElementById("loginForm").addEventListener("submit", handleLogin);
  document.getElementById("forgotPasswordButton")?.addEventListener("click", () => {
    document.getElementById("forgotPasswordForm").style.display = "grid";
    document.getElementById("resetEmail").focus();
  });
  document.getElementById("forgotPasswordForm")?.addEventListener("submit", requestPasswordReset);
  document.getElementById("cancelResetButton")?.addEventListener("click", () => {
    const forgotForm = document.getElementById("forgotPasswordForm");
    if (forgotForm) {
      forgotForm.style.display = "none";
      document.getElementById("resetRequestStatus").textContent = "";
    } else {
      window.history.replaceState({}, "", window.location.pathname);
      renderLogin();
    }
  });
  document.getElementById("resetPasswordForm")?.addEventListener("submit", resetPassword);
}
