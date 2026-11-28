// Login and logout logic using the backend authentication API.
import {
  renderApp,
  showLogin,
  restoreNavigationState,
  clearNavigationState
} from "../core/render.js";

import { state } from "../core/state.js";
import { loadData } from "./store.js";
import { api, ApiError } from "./api.js";

export async function requestPasswordReset(event) {
  event.preventDefault();
  const form = new FormData(event.target);
  const email = form.get("resetEmail").toString().trim().toLowerCase();
  const status = document.getElementById("resetRequestStatus");
  try {
    const result = await api.post("/api/auth/password-reset-request", { email });
    status.textContent = result.token ? `${result.message} Token: ${result.token}` : result.message;
    status.className = "notice good";
  } catch (error) {
    status.textContent = error.message || "Unable to contact the authentication server. Please try again.";
    status.className = "notice";
  }
}

export async function resetPassword(event) {
  event.preventDefault();
  const form = new FormData(event.target);
  const password = form.get("newPassword").toString();
  const confirmation = form.get("confirmPassword").toString();
  const status = document.getElementById("resetPasswordStatus");
  if (password !== confirmation) {
    status.textContent = "The passwords do not match.";
    status.className = "error";
    return;
  }

  try {
    const result = await api.post("/api/auth/password-reset", { token: form.get("token").toString(), password });
    window.history.replaceState({}, "", window.location.pathname);
    showLogin(result.message);
  } catch (error) {
    status.textContent = error.message || "Unable to contact the authentication server.";
    status.className = "error";
  }
}

export async function handleLogin(event) {
  event.preventDefault();

  const form = new FormData(event.target);
  const email = form.get("email").toString().trim().toLowerCase();
  const password = form.get("password").toString();

  try {
    let result;
    try {
      result = await api.post("/api/auth/login", { email, password });
    } catch (error) {
      if (!(error instanceof ApiError) || error.status !== 403 || error.data?.code !== "MFA_REQUIRED") {
        showLogin(error.message || "Invalid email or password.");
        return;
      }
      result = error.data;
    }

    let authenticated = Boolean(result.user);
    if (result.code === "MFA_REQUIRED") {
      const code = window.prompt("Enter the six-digit code from your authenticator app:");
      if (!code) { showLogin("MFA verification is required to continue."); return; }
      let mfaResult;
      try {
        mfaResult = await api.post("/api/auth/mfa", { challengeId: result.challengeId, code });
      } catch (error) {
        showLogin(error.message || "Invalid MFA code.");
        return;
      }
      result.user = mfaResult.user;
      authenticated = true;
    }

    if (!authenticated) {
      showLogin(result.error || "Invalid email or password.");
      return;
    }

    const authenticatedUser = result.user;

    if (!authenticatedUser?.id || !authenticatedUser?.role) {
      showLogin("The server returned an invalid user record.");
      return;
    }

    // Access permissions come from the backend.
    state.currentUser = {
      id: authenticatedUser.id,
      name: authenticatedUser.name,
      email: authenticatedUser.email,
      role: authenticatedUser.role,
      isAdmin: authenticatedUser.isAdmin
    };

    await loadData();

    // Restore this user's previous screen after successful authentication.
    restoreNavigationState();

    renderApp();
  } catch (error) {
    console.error("Login request failed:", error);
    showLogin("Unable to contact the authentication server. Please try again.");
  }
}

export async function logout() {
  try {
    await api.post("/api/auth/logout");

    // Clear only the navigation belonging to the logged-in user.
    const userId = state.currentUser?.id;
    clearNavigationState(userId);

    state.currentUser = null;

    // Reset view state for the next login.
    state.view = "dashboard";
    state.activeModule = null;
    state.activeScenario = 0;
    state.assessmentMode = "pre";

    showLogin();
  } catch (error) {
    console.error("Logout request failed:", error);
    window.alert("Unable to contact the server to end your session. Please try again.");
  }
}
