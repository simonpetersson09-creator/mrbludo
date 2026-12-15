import { readFileSync } from "node:fs";
import { afterEach, expect, it, vi } from "vitest";
import * as native from "./online-client";

vi.mock("@/lib/auth/player", () => ({ ensurePlayerSession: async () => ({ access_token: "test-session" }) }));
vi.mock("./origin", () => ({ nativeOnlineOrigin: () => "https://mrbludo.lovable.app" }));
afterEach(() => vi.unstubAllGlobals());

it("provides every web function through the native API with authenticated transport", async () => {
  const webSource = readFileSync("src/lib/online/online.functions.ts", "utf8");
  const webExports = [...webSource.matchAll(/export const (\w+) = createServerFn/g)].map(m => m[1]).sort();
  expect(Object.keys(native).sort()).toEqual(webExports);
  const apiSource = readFileSync("src/routes/api/public/native.ts", "utf8");
  const operations = [...apiSource.matchAll(/case "(\w+)":/g)].map(m => m[1]).sort();
  expect(operations).toEqual(webExports);
  const fetchMock = vi.fn(async () => Response.json({ ok: true }));
  vi.stubGlobal("fetch", fetchMock);
  for (const [operation, fn] of Object.entries(native)) {
    await (fn as (args: { data: unknown }) => Promise<unknown>)({ data: { token: "test-hub-token" } });
    const [url, options] = fetchMock.mock.lastCall! as unknown as [string, RequestInit];
    expect(url).toBe("https://mrbludo.lovable.app/api/public/native");
    expect(options.headers).toMatchObject({ Authorization: "Bearer test-session" });
    expect(JSON.parse(options.body as string).operation).toBe(operation);
    if (operation === "adminOverviewHub") expect(JSON.parse(options.body as string).data).toEqual({ token: "test-hub-token" });
  }
});

it("propagates a rejected hub token without returning admin data", async () => {
  vi.stubGlobal("fetch", vi.fn(async () => Response.json({ error: "err:forbidden" }, { status: 403 })));
  await expect(native.adminOverviewHub({ data: { token: "invalid" } })).rejects.toThrow("err:forbidden");
});