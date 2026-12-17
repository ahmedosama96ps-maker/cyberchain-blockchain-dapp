// Calls to the Express verification backend (proxied by Vite at /api).
export async function api(path, token, body) {
  let response;
  try {
    response = await fetch("/api" + path, {
      method: body === undefined ? "GET" : "POST",
      headers: {
        ...(token ? { Authorization: "Bearer " + token } : {}),
        ...(body !== undefined ? { "Content-Type": "application/json" } : {}),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
  } catch {
    throw Object.assign(new Error("Verification backend is offline. Start it with npm start in the backend folder."), { status: 0 });
  }
  let data;
  try {
    data = await response.json();
  } catch {
    throw Object.assign(new Error("Verification backend is offline. Start it with npm start in the backend folder."), { status: response.status });
  }
  if (!response.ok) throw Object.assign(new Error(data.error || "Request failed."), { status: response.status });
  return data;
}
