// Loads authoritative application data from the backend. Browser storage is not used for records.
import { state } from "../core/state.js";
import { api } from "./api.js";

export async function loadData() {
  const result = await api.get("/api/state");
  state.data = { ...result, users: result.users || [result.currentUser] };
  state.data.users = state.data.users.map(user => user.id === result.currentUser.id ? result.currentUser : user);
}

export function saveData() {
  // Authoritative records are persisted by protected backend commands.
}
