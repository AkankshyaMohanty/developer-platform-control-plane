const API_URL = (import.meta.env.VITE_API_URL as string | undefined) ?? "http://localhost:3000";

export async function api<T>(path: string, options: RequestInit = {}, token?: string): Promise<T> {
  const response = await fetch(`${API_URL}${path}`, {
    ...options,
    headers: {
      "Content-Type": "application/json",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(options.headers ?? {}),
    },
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
