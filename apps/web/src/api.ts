const API_URL = (import.meta.env.VITE_API_URL as string | undefined) ?? "http://localhost:3000";

export async function api<T>(path: string, options: RequestInit = {}, token?: string): Promise<T> {
  const headers = new Headers(options.headers);
  if (token) {
    headers.set("Authorization", `Bearer ${token}`);
  }
  if (options.body && !headers.has("Content-Type")) {
    headers.set("Content-Type", "application/json");
  }
  const response = await fetch(`${API_URL}${path}`, {
    ...options,
    headers,
  });
  const body = (await response.json().catch(() => ({}))) as { message?: string };
  if (!response.ok) throw new Error(body.message ?? `HTTP ${response.status}`);
  return body as T;
}

export function login(email: string, password: string) {
  return api<{
    token: string;
    user: { id: string; email: string; name: string; role: string; teamId: string | null };
  }>("/auth/login", { method: "POST", body: JSON.stringify({ email, password }) });
}
