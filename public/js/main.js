
// Entry point: wires the renderers, loads data, and restores authentication.
import {
  registerRenderers,
  renderApp,
  showLogin,
  restoreNavigationState
} from "./core/render.js";

import { renderRoute } from "./core/router.js";
import { loadData } from "./services/store.js";
import { renderLogin } from "./views/login.js";
import { state } from "./core/state.js";

registerRenderers({ app: renderRoute, login: renderLogin });

async function boot() {
  try {
    const response = await fetch("/api/auth/session", {
      method: "GET",
      credentials: "same-origin"
    });

    if (response.status === 401) {
      showLogin();
      return;
    }

    const result = await response.json();

    if (!response.ok) {
      throw new Error(result.error || `Session check failed with HTTP ${response.status}`);
    }

    const authenticatedUser = result.user;

    if (!authenticatedUser?.id || !authenticatedUser?.role) {
      throw new Error("The server returned an invalid session record.");
    }

    state.currentUser = {
      id: authenticatedUser.id,
      name: authenticatedUser.name,
      email: authenticatedUser.email,
      role: authenticatedUser.role,
      isAdmin: authenticatedUser.isAdmin
    };

    // Establish the authenticated identity before loading protected data.
    await loadData();

    // Restore the user's previous screen after authentication.
    restoreNavigationState();

    renderApp();
  } catch (error) {
    console.error("Application startup failed:", error);
    showLogin("Unable to verify your session. Please check that the server is running and try again.");
  }
}

boot();
