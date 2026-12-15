import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { signHubToken } from "@/lib/admin/hub-token";
import { Route } from "@/routes/api/public/native";

const mocks = vi.hoisted(() => ({
  overview: vi.fn(async () => ({ marker: "admin-data" })),
  getUser: vi.fn(async () => ({ data: { user: { id: "test-player" } }, error: null })),
}));
vi.mock("@tanstack/react-router", () => ({ createFileRoute: () => (options: unknown) => options }));
vi.mock("@supabase/supabase-js", () => ({ createClient: () => ({ auth: { getUser: mocks.getUser } }) }));
vi.mock("@/lib/online/online-actions", () => ({ adminOverviewData: mocks.overview }));
vi.mock("@/lib/online/online-inputs", () => ({}));
vi.mock("@/lib/online/server-timing", () => ({ timed: (_name: string, run: () => unknown) => run() }));

const post = (Route as unknown as { server: { handlers: { POST: (ctx: { request: Request }) => Promise<Response> } } }).server.handlers.POST;
const secret = "native-hub-test-secret";
const call = (token: unknown, authenticated = true) => post({ request: new Request("https://mrbludo.lovable.app/api/public/native", {
  method: "POST", headers: authenticated ? { Authorization: "Bearer test-session" } : {},
  body: JSON.stringify({ operation: "adminOverviewHub", data: { token } }),
}) });
beforeEach(() => {
  vi.clearAllMocks();
  vi.stubEnv("SUPABASE_URL", "https://example.invalid");
  vi.stubEnv("SUPABASE_PUBLISHABLE_KEY", "test-publishable-key");
  vi.stubEnv("HUB_SHARED_SECRET", secret);
});
afterEach(() => vi.unstubAllEnvs());

it("returns the same admin overview for a valid hub token", async () => {
  const response = await call(await signHubToken(secret, Date.now() + 60_000));
  expect(response.status).toBe(200);
  expect(await response.json()).toEqual({ marker: "admin-data" });
  expect(mocks.overview).toHaveBeenCalledOnce();
});
it.each(["wrong signature", "expired", "missing token", "missing secret"])("rejects %s before reading admin data", async (reason) => {
  const token = reason === "missing token" ? undefined : await signHubToken(reason === "wrong signature" ? "other-secret" : secret, Date.now() + (reason === "expired" ? -60_000 : 60_000));
  if (reason === "missing secret") vi.stubEnv("HUB_SHARED_SECRET", "");
  expect((await call(token)).status).toBe(403);
  expect(mocks.overview).not.toHaveBeenCalled();
});
it("retains native bearer authentication even with a valid hub token", async () => {
  expect((await call(await signHubToken(secret, Date.now() + 60_000), false)).status).toBe(401);
  expect(mocks.overview).not.toHaveBeenCalled();
});