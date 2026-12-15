import { afterAll, expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import postgres from "postgres";
import { testClient } from "../../test/db-admin-client";
import { logEventAction } from "./online-actions";
import { logEventInput } from "./online-inputs";

const url = process.env["LUDO_TEST_DATABASE_URL"] ?? "";
if (!/@localhost:\d+\/ludo_test\?host=\/tmp\/ludo-testdb\./.test(url)) throw new Error("Requires isolated test database");
const u = new URL(url);
const sql = postgres({ host: u.searchParams.get("host") ?? "", port: Number(u.port), database: "ludo_test", username: "ludo_test" });
afterAll(() => sql.end());

it("acknowledges retries only once and preserves the offline occurrence date", async () => {
  const id = randomUUID(), reportId = randomUUID();
  await sql`insert into auth.users (id) values (${id})`;
  const context = { userId: id, supabase: testClient({ role: "authenticated", sub: id }) } as unknown as Parameters<typeof logEventAction>[0]["context"];
  const occurredAt = new Date(Date.now() - 86_400_000).toISOString();
  const data = logEventInput({ kind: "local_game", platform: "android", deviceId: "d", reportId, occurredAt, detail: { phase: "finish", gid: "g1", humans: 1, bots: 2 } });
  expect(await logEventAction({ data, context })).toEqual({ ok: true });
  expect(await logEventAction({ data, context })).toEqual({ ok: true });
  const rows = await sql`select created_at from app_events where user_id = ${id} and detail->>'mrb_report_id' = ${reportId}`;
  expect(rows).toHaveLength(1);
  expect(new Date(rows[0]!["created_at"]).toISOString()).toBe(occurredAt);
});
it("does not acknowledge a report when the database rejects it", async () => {
  const id = "invalid-uuid"; // Force a real database rejection without assuming a foreign key exists.
  const context = { userId: id, supabase: testClient({ role: "authenticated", sub: id }) } as unknown as Parameters<typeof logEventAction>[0]["context"];
  await expect(logEventAction({ data: logEventInput({ kind: "ad", detail: { name: "shown" } }), context })).rejects.toMatchObject({ code: "22P02" });
});