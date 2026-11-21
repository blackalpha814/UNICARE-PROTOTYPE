// Small fetch wrapper used by browser services. Keeping transport concerns in
// one place makes API calls consistent and gives every screen useful errors.
export class ApiError extends Error {
  constructor(message, { status = 0, data = null } = {}) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.data = data;
  }
}

async function readPayload(response) {
  const text = await response.text();
  if (!text) return null;
  try { return JSON.parse(text); } catch { return { message: text }; }
}

export async function request(path, { method = "GET", body, ...options } = {}) {
  const headers = new Headers(options.headers);
  if (body !== undefined && !headers.has("Content-Type")) headers.set("Content-Type", "application/json");

  let response;
  try {
    response = await fetch(path, {
      ...options,
      method,
      headers,
      credentials: "same-origin",
      body: body === undefined ? undefined : JSON.stringify(body)
    });
  } catch (error) {
    throw new ApiError("Unable to contact the server. Please try again.", { cause: error });
  }

  const data = await readPayload(response);
  if (!response.ok) {
    throw new ApiError(data?.error || data?.message || `Request failed with HTTP ${response.status}`, {
      status: response.status,
      data
    });
  }
  return data;
}

export const api = {
  get: (path, options) => request(path, { ...options, method: "GET" }),
  post: (path, body, options) => request(path, { ...options, method: "POST", body })
};
