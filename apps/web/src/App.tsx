import { useEffect, useState } from "react";
import { api, login } from "./api";

type User = { id: string; email: string; name: string; role: string; teamId: string | null };
type Service = { id: string; name: string; runtime: string; repository: string; team_name: string };
type Deployment = { id: string; environment: string; version: string; status: string; service_name: string; team_name: string; created_at: string };

const demoUsers = ["admin@forgeflow.dev", "lead@forgeflow.dev", "developer@forgeflow.dev", "viewer@forgeflow.dev"];

export default function App() {
  const [token, setToken] = useState(() => localStorage.getItem("forgeflow.token") ?? "");
  const [user, setUser] = useState<User | null>(() => {
    try { const raw = localStorage.getItem("forgeflow.user"); return raw ? JSON.parse(raw) as User : null; }
    catch { return null; }
  });
  const [email, setEmail] = useState("developer@forgeflow.dev");
  const [password, setPassword] = useState("ForgeFlow123!");
  const [services, setServices] = useState<Service[]>([]);
  const [deployments, setDeployments] = useState<Deployment[]>([]);
  const [selectedService, setSelectedService] = useState("");
  const [environment, setEnvironment] = useState("staging");
  const [version, setVersion] = useState("2.8.1");
  const [rollbackVersion, setRollbackVersion] = useState("2.8.0");
  const [terraformRisk, setTerraformRisk] = useState(18);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  async function refresh(currentToken = token) {
    if (!currentToken) return;
    try {
      const [serviceResponse, deploymentResponse] = await Promise.all([
        api<{ items: Service[] }>("/services", {}, currentToken),
        api<{ items: Deployment[] }>("/deployments", {}, currentToken),
      ]);
      setServices(serviceResponse.items);
      setDeployments(deploymentResponse.items);
      setSelectedService((current) => current || serviceResponse.items[0]?.id || "");
    } catch (e) { setError(e instanceof Error ? e.message : "Refresh failed."); }
  }

  async function processDemoQueue(currentToken = token) {
    if (!currentToken) return;
    try {
      await api("/demo/process-queue", { method: "POST" }, currentToken);
    } catch {
      // Queue progression is best-effort in the free demo. Refresh still works.
    }
  }

  useEffect(() => {
    void refresh();
    const timer = window.setInterval(async () => {
      await processDemoQueue();
      await refresh();
    }, 3000);
    return () => window.clearInterval(timer);
  }, [token]);

  async function signIn() {
    setError(""); setMessage("");
    try {
      const result = await login(email, password);
      setToken(result.token); setUser(result.user);
      localStorage.setItem("forgeflow.token", result.token);
      localStorage.setItem("forgeflow.user", JSON.stringify(result.user));
      await refresh(result.token);
    } catch (e) { setError(e instanceof Error ? e.message : "Login failed."); }
  }

  function signOut() {
    setToken(""); setUser(null); setServices([]); setDeployments([]);
    localStorage.removeItem("forgeflow.token"); localStorage.removeItem("forgeflow.user");
  }

  async function requestDeployment() {
    if (!selectedService) return;
    setError(""); setMessage("");
    try {
      const key = `deploy-${selectedService}-${environment}-${version}`;
      const result = await api<{ deployment?: { id: string; status: string }; replayed?: boolean }>(
        "/deployments",
        {
          method: "POST",
          headers: { "Idempotency-Key": key },
          body: JSON.stringify({
            serviceId: selectedService,
            environment,
            version,
            testsPassed: true,
            imageScanned: true,
            rollbackVersion: environment === "production" ? rollbackVersion : undefined,
            terraformRiskScore: terraformRisk,
          }),
        },
        token,
      );
      setMessage(result.replayed ? `Idempotent replay returned ${result.deployment?.id}.` : `Deployment accepted: ${result.deployment?.id} (${result.deployment?.status}).`);
      await refresh();
    } catch (e) { setError(e instanceof Error ? e.message : "Deployment request failed."); }
  }

  async function approveDeployment(id: string) {
    setError(""); setMessage("");
    try {
      await api(`/deployments/${id}/approve`, { method: "POST" }, token);
      setMessage(`Deployment ${id} approved and queued.`);
      await refresh();
    } catch (e) { setError(e instanceof Error ? e.message : "Approval failed."); }
  }

  if (!token || !user) {
    return (
      <div className="min-h-screen bg-slate-950 px-4 py-12 text-white">
        <div className="mx-auto max-w-md">
          <p className="text-xs font-bold uppercase tracking-[0.18em] text-cyan-300">Developer Platform Control Plane</p>
          <h1 className="mt-3 text-4xl font-bold tracking-tight">ForgeFlow</h1>
          <p className="mt-3 text-sm leading-6 text-slate-400">Sign in as a seeded demo user to explore role-based platform behavior.</p>
          <div className="mt-8 rounded-3xl border border-slate-800 bg-slate-900 p-6">
            <label className="text-xs font-bold text-slate-400">Demo user</label>
            <select className="mt-2 w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2.5 text-sm" value={email} onChange={(e) => setEmail(e.target.value)}>
              {demoUsers.map((item) => <option key={item}>{item}</option>)}
            </select>
            <label className="mt-4 block text-xs font-bold text-slate-400">Password</label>
            <input className="mt-2 w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2.5 text-sm" type="password" value={password} onChange={(e) => setPassword(e.target.value)} />
            <button className="mt-5 w-full rounded-xl bg-cyan-400 px-4 py-3 text-sm font-bold text-slate-950 hover:bg-cyan-300" onClick={() => void signIn()}>Sign in</button>
            {error && <p className="mt-4 rounded-xl bg-red-950/50 p-3 text-sm text-red-300">{error}</p>}
          </div>
          <p className="mt-4 text-xs text-slate-500">Seeded demo password: ForgeFlow123!</p>
        </div>
      </div>
    );
  }

  const canProd = user.role === "PlatformAdmin" || user.role === "TeamLead";

  return (
    <div className="min-h-screen bg-[#f5f7fb]">
      <header className="border-b border-slate-200 bg-white">
        <div className="mx-auto flex max-w-7xl items-center justify-between gap-4 px-5 py-4">
          <div><p className="text-lg font-bold text-slate-950">ForgeFlow</p><p className="text-xs text-slate-500">Developer Platform Control Plane</p></div>
          <div className="flex items-center gap-3 text-right">
            <div><p className="text-sm font-semibold text-slate-800">{user.name}</p><p className="text-xs text-slate-400">{user.role}</p></div>
            <button className="rounded-xl border border-slate-200 px-3 py-2 text-xs font-bold text-slate-600" onClick={signOut}>Sign out</button>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-7xl px-5 py-8">
        <section>
          <p className="text-xs font-bold uppercase tracking-[0.18em] text-cyan-700">Self-service platform</p>
          <h1 className="mt-2 text-3xl font-bold tracking-tight text-slate-950">Deploy services through policy, quota and RBAC gates.</h1>
        </section>

        <div className="mt-6 grid gap-5 lg:grid-cols-3">
          <Metric label="Visible services" value={services.length} note="Scoped by role/team" />
          <Metric label="Deployments" value={deployments.length} note="Latest 100 visible deployments" />
          <Metric label="Role" value={user.role} note={canProd ? "Production deploy allowed" : "Production deploy denied"} />
        </div>

        <div className="mt-6 grid gap-6 lg:grid-cols-[1fr_1.25fr]">
          <section className="rounded-3xl border border-slate-200 bg-white p-5 shadow-sm">
            <h2 className="font-bold text-slate-950">Request deployment</h2>
            <p className="mt-1 text-xs text-slate-500">Requests are idempotent and may be blocked or routed to approval.</p>

            <label className="mt-5 block text-xs font-bold text-slate-400">Service</label>
            <select className="mt-2 w-full rounded-xl border border-slate-200 px-3 py-2.5 text-sm" value={selectedService} onChange={(e) => setSelectedService(e.target.value)}>
              {services.map((service) => <option key={service.id} value={service.id}>{service.name} · {service.team_name}</option>)}
            </select>

            <label className="mt-4 block text-xs font-bold text-slate-400">Environment</label>
            <select className="mt-2 w-full rounded-xl border border-slate-200 px-3 py-2.5 text-sm" value={environment} onChange={(e) => setEnvironment(e.target.value)}>
              <option value="development">development</option><option value="staging">staging</option><option value="production" disabled={!canProd}>production</option>
            </select>

            <label className="mt-4 block text-xs font-bold text-slate-400">Version</label>
            <input className="mt-2 w-full rounded-xl border border-slate-200 px-3 py-2.5 text-sm" value={version} onChange={(e) => setVersion(e.target.value)} />

            {environment === "production" && <><label className="mt-4 block text-xs font-bold text-slate-400">Rollback version</label><input className="mt-2 w-full rounded-xl border border-slate-200 px-3 py-2.5 text-sm" value={rollbackVersion} onChange={(e) => setRollbackVersion(e.target.value)} /></>}

            <label className="mt-4 block text-xs font-bold text-slate-400">Terraform risk score</label>
            <input className="mt-2 w-full" type="range" min="0" max="100" value={terraformRisk} onChange={(e) => setTerraformRisk(Number(e.target.value))} />
            <p className="text-right text-xs font-bold text-slate-500">{terraformRisk}/100</p>

            <button className="mt-5 w-full rounded-xl bg-slate-950 px-4 py-3 text-sm font-bold text-white hover:bg-slate-800" onClick={() => void requestDeployment()}>Request deployment</button>
            {message && <p className="mt-4 rounded-xl bg-emerald-50 p-3 text-sm text-emerald-700">{message}</p>}
            {error && <p className="mt-4 rounded-xl bg-red-50 p-3 text-sm text-red-700">{error}</p>}
          </section>

          <section className="overflow-hidden rounded-3xl border border-slate-200 bg-white shadow-sm">
            <div className="border-b border-slate-100 p-5"><h2 className="font-bold text-slate-950">Deployment activity</h2><p className="mt-1 text-xs text-slate-500">Free-demo queue progress advances while this portal is open.</p></div>
            <div className="divide-y divide-slate-100">
              {deployments.map((deployment) => (
                <div key={deployment.id} className="p-4">
                  <div className="flex items-start justify-between gap-4">
                    <div><p className="text-sm font-bold text-slate-900">{deployment.service_name}</p><p className="mt-1 text-xs text-slate-400">{deployment.environment} · {deployment.version}</p></div>
                    <Status value={deployment.status} />
                  </div>
                  <div className="mt-2 flex items-end justify-between gap-3">
                    <p className="font-mono text-[10px] text-slate-400">{deployment.id}</p>
                    {canProd && deployment.status === "awaiting_approval" && <button className="rounded-lg bg-amber-100 px-3 py-1.5 text-xs font-bold text-amber-800" onClick={() => void approveDeployment(deployment.id)}>Approve</button>}
                  </div>
                </div>
              ))}
              {!deployments.length && <div className="p-8 text-center text-sm text-slate-400">No deployments yet.</div>}
            </div>
          </section>
        </div>

        <section className="mt-6 rounded-3xl border border-blue-100 bg-blue-50 p-5">
          <p className="font-bold text-blue-950">API documentation</p>
          <p className="mt-1 text-sm text-blue-800">Local Swagger: <code>http://localhost:3000/docs</code> · Render Free may cold-start after idle time.</p>
        </section>
      </main>
    </div>
  );
}

function Metric({ label, value, note }: { label: string; value: string | number; note: string }) {
  return <article className="rounded-3xl border border-slate-200 bg-white p-5 shadow-sm"><p className="text-sm text-slate-500">{label}</p><p className="mt-3 text-2xl font-bold text-slate-950">{value}</p><p className="mt-2 text-xs text-slate-400">{note}</p></article>;
}

function Status({ value }: { value: string }) {
  const tone = value === "succeeded" ? "bg-emerald-50 text-emerald-700" : value === "failed" ? "bg-red-50 text-red-700" : value === "awaiting_approval" ? "bg-amber-50 text-amber-700" : "bg-blue-50 text-blue-700";
  return <span className={`rounded-full px-2.5 py-1 text-[10px] font-bold uppercase ${tone}`}>{value.replaceAll("_", " ")}</span>;
}
