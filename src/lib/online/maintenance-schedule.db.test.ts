/**
 * The every-minute maintenance job must only be switched on while it has work (a running quick match, or a
 * reminder to send), so the backend can rest when nobody plays, without changing when the computer takes a turn.
 * Run with `bun run test:db` (throwaway local PostgreSQL; `cron` is the stand-in from scripts/test-db/shim.sql).
 */
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import postgres from "postgres";

const DB_URL = process.env["LUDO_TEST_DATABASE_URL"] ?? "";
const REST_URL = process.env["LUDO_TEST_REST_URL"] ?? "";
const isLocal = /@localhost:\d+\/ludo_test\?host=\/tmp\/ludo-testdb\./.test(DB_URL) && /^http:\/\/127\.0\.0\.1:\d+$/.test(REST_URL);
if (!isLocal) throw new Error("Refusing to run database tests: no throwaway local test database (use `bun run test:db`).");

import { testClient as client } from "../../test/db-admin-client";

const A = await import("./online-actions");
const { startState, TURN_SECONDS } = await import("./match-logic");
const { PUSH_PAUSED } = await import("@/lib/push/policy");

const u = new URL(DB_URL);
// eslint-disable-next-line @typescript-eslint/no-explicit-any -- test rows are read loosely
const sql: any = postgres({ host: u.searchParams.get("host")!, port: Number(u.port), database: "ludo_test", username: "ludo_test", max: 5, onnotice: () => {} });
afterAll(async () => { await sql.end(); });

const MINUTE_JOB = "ludo-maintenance-every-minute";
const job = async (name = MINUTE_JOB) => (await sql`select active, writes from cron.job where jobname = ${name}`)[0] as { active: boolean; writes: number };
const user = async () => {
  const id = randomUUID();
  await sql`insert into auth.users (id, raw_user_meta_data) values (${id}, ${sql.json({ display_name: "P" })})`;
  return id;
};
const code = () => Array.from({ length: 6 }, () => "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"[Math.floor(Math.random() * 32)]).join("");
const stateFor = (players: string[]) => startState(players.map((id, i) => ({ user_id: id, seat: i, display_name: "P" + i })), players.length);
/** A waiting room with its seats; `start` then begins it the way the server does (the `start_match` database call). */
async function lobby(players: string[], isPrivate = false) {
  const [m] = await sql`insert into matches (code, is_private, max_players, host_id) values (${code()}, ${isPrivate}, 4, ${players[0]}) returning id, version`;
  for (const [i, uid] of players.entries())
    await sql`insert into match_players (match_id, user_id, seat, color, display_name) values (${m.id}, ${uid}, ${i}, ${i}, ${"P" + i})`;
  return { id: m.id as string, version: m.version as number, players };
}
const start = async (m: { id: string; version: number; players: string[] }) =>
  (await sql`select public.start_match(${m.id}, ${m.version}, ${sql.json(stateFor(m.players) as never)}, ${m.players}::uuid[]) r`)[0].r as string;
const versionOf = async (id: string) => (await sql`select version from matches where id = ${id}`)[0].version as number;

beforeEach(async () => {
  await sql`update matches set status = 'abandoned' where status in ('waiting','playing')`;
  await sql`delete from push_sent`;
  await sql`delete from push_tokens`;
  await sql`update maintenance_schedule set job_id = 2, active = true`;
  await sql`update cron.job set active = true, writes = 0`;
});

describe("minute job rests when nobody plays", () => {
  it("a run with no quick match and no reminder switches the minute job off; the hourly clean-up job is never touched", async () => {
    const r = await A.runMaintenance();
    expect(r.pending).toBe(false);
    expect((await job()).active).toBe(false);
    expect(await job("ludo-stale-match-cleanup")).toEqual({ active: true, writes: 0 });
  });

  it("a waiting room or a running friend match is not work for the minute job", async () => {
    const [a, b] = [await user(), await user()];
    await lobby([a, b]);
    expect(await start(await lobby([a, b], true))).toBe("ok");
    await A.runMaintenance();
    expect((await job()).active).toBe(false);
  });

  it("stays off, without touching the scheduler again, on later idle clean-up runs", async () => {
    await A.runMaintenance();
    const writes = (await job()).writes;
    await sql`select public.cleanup_stale_matches()`;
    await sql`select public.maintenance_settle(false)`;
    expect(await job()).toEqual({ active: false, writes });
  });
});

describe("minute job runs while a quick match is being played", () => {
  it("a quick match that starts switches the job on at once, and it stays on for as long as the match runs", async () => {
    const humans = [await user(), await user()];
    await A.runMaintenance();
    expect((await job()).active).toBe(false);

    const m = await lobby(humans);
    expect(await start(m)).toBe("ok");
    expect((await job()).active).toBe(true);

    const writes = (await job()).writes;
    await sql`update match_players set last_seen = now() where match_id = ${m.id}`;
    expect((await A.runMaintenance()).pending).toBe(true);
    expect((await A.runMaintenance()).pending).toBe(true);
    expect(await job()).toEqual({ active: true, writes }); // no needless scheduler writes while it runs
  });

  it("the computer still takes an idle turn after exactly the same time as before", async () => {
    const humans = [await user(), await user()];
    const m = await lobby(humans);
    await start(m);
    await sql`update match_players set last_seen = now() where match_id = ${m.id}`;
    const v = await versionOf(m.id);

    await sql`update matches set turn_started_at = now() - ${`${TURN_SECONDS - 5} seconds`}::interval where id = ${m.id}`;
    expect((await A.runMaintenance()).advanced).toBe(0);
    expect(await versionOf(m.id)).toBe(v);

    await sql`update matches set turn_started_at = now() - ${`${TURN_SECONDS + 1} seconds`}::interval where id = ${m.id}`;
    expect((await A.runMaintenance()).advanced).toBe(1);
    expect(await versionOf(m.id)).toBe(v + 1);
    expect((await job()).active).toBe(true);
  });

  it("moves inside a running match never write to the scheduler", async () => {
    const humans = [await user(), await user()];
    const m = await lobby(humans);
    await start(m);
    const writes = (await job()).writes;
    const v = await versionOf(m.id);
    const ok = (await sql`select public.commit_match(${m.id}, ${v}, ${sql.json(stateFor(humans) as never)}, false, false, '{}'::jsonb) r`)[0].r;
    expect(ok).toBe(true);
    expect((await job()).writes).toBe(writes);
  });

  it("when the last quick match ends, the next run switches the job off again", async () => {
    const humans = [await user(), await user()];
    const m = await lobby(humans);
    await start(m);
    await sql`update matches set status = 'finished', finished_at = now() where id = ${m.id}`;
    expect((await A.runMaintenance()).pending).toBe(false);
    expect((await job()).active).toBe(false);
  });

  it("a deserted quick match is closed by the running job, which then switches itself off", async () => {
    const humans = [await user(), await user()];
    const m = await lobby(humans);
    await start(m);
    await sql`update matches set created_at = now() - interval '30 minutes' where id = ${m.id}`;
    await sql`update match_players set last_seen = now() - interval '12 minutes' where match_id = ${m.id}`;
    await A.runMaintenance();
    expect((await sql`select status from matches where id = ${m.id}`)[0].status).toBe("abandoned");
    expect((await job()).active).toBe(false);
  });

  it("the hourly clean-up switches the job back on if a quick match is running while it is off", async () => {
    const humans = [await user(), await user()];
    const m = await lobby(humans);
    await start(m);
    await sql`update match_players set last_seen = now() where match_id = ${m.id}`;
    await sql`select public.set_minute_maintenance(false)`;
    expect((await job()).active).toBe(false);
    await sql`select public.cleanup_stale_matches()`;
    expect((await job()).active).toBe(true);
  });

  it("a forced write repairs a switch that was changed behind our back", async () => {
    await sql`update cron.job set active = false where jobname = ${MINUTE_JOB}`; // record still says "on"
    await sql`select public.set_minute_maintenance(true)`;
    expect((await job()).active).toBe(false);
    await sql`select public.set_minute_maintenance(true, true)`;
    expect((await job()).active).toBe(true);
  });

  it("a match still starts if the scheduler job cannot be found", async () => {
    await A.runMaintenance();
    await sql`update maintenance_schedule set job_id = 99`;
    const m = await lobby([await user(), await user()]);
    expect(await start(m)).toBe("ok");
    expect((await sql`select status from matches where id = ${m.id}`)[0].status).toBe("playing");
  });
});

describe("reminders count as work for the minute job", () => {
  const pending = async (reminders: boolean) => (await sql`select public.maintenance_work_pending(${reminders}) r`)[0].r as boolean;
  async function pausedFriendMatch(idle: string) {
    const [a, b] = [await user(), await user()];
    const m = await lobby([a, b], true);
    await start(m);
    await sql`update matches set turn_started_at = now() - ${idle}::interval where id = ${m.id}`;
    const turn = (await sql`select state->'players'->((state->>'current')::int)->>'id' id from matches where id = ${m.id}`)[0].id as string;
    await sql`insert into push_tokens (token, user_id) values (${randomUUID()}, ${turn})`;
    return { id: m.id, turn };
  }

  it("a friend match paused for 30 minutes is work until its reminder has gone out; earlier it is not", async () => {
    await pausedFriendMatch("29 minutes");
    expect(await pending(true)).toBe(false);
    await sql`update matches set status = 'abandoned' where status = 'playing'`;

    const m = await pausedFriendMatch("31 minutes");
    expect(await pending(true)).toBe(true);
    expect(await pending(false)).toBe(false); // reminders switched off: nothing to send

    await sql`insert into push_sent (key, user_id) values (${`remind:${m.id}:${m.turn}:1`}, ${m.turn})`;
    expect(await pending(true)).toBe(false);
    await sql`update push_sent set created_at = now() - interval '7 hours'`;
    expect(await pending(true)).toBe(true); // due again after six hours
  });

  it("a player who turned paused-match reminders off is not work", async () => {
    await pausedFriendMatch("2 hours");
    await sql`update push_tokens set nudges = false`;
    expect(await pending(true)).toBe(false);
  });

  it("a weekly reminder that is due is work, and not once it has been sent", async () => {
    const id = await user();
    await sql`insert into push_tokens (token, user_id) values (${randomUUID()}, ${id})`;
    await sql`update profiles set last_seen = now() - interval '7 days' where id = ${id}`;
    expect(await pending(true)).toBe(true);
    await sql`insert into push_sent (key, user_id) values (${`weekly:${id}:x`}, ${id})`;
    expect(await pending(true)).toBe(false);
  });

  it("the hourly clean-up switches the job on for a due reminder; the run that follows keeps it on only while push is allowed", async () => {
    await pausedFriendMatch("45 minutes");
    await sql`select public.set_minute_maintenance(false)`;
    await sql`select public.cleanup_stale_matches()`;
    expect((await job()).active).toBe(true);
    const r = await A.runMaintenance();
    expect(r.pending).toBe(!PUSH_PAUSED);
    expect((await job()).active).toBe(!PUSH_PAUSED);
  });
});

describe("only the server may switch the job", () => {
  it("players cannot call the switch or read its record", async () => {
    const id = await user();
    const c = client({ role: "authenticated", sub: id });
    for (const fn of ["maintenance_settle", "maintenance_work_pending", "set_minute_maintenance", "cleanup_stale_matches"] as const) {
      const { error } = await c.rpc(fn as never, (fn === "set_minute_maintenance" ? { _active: false } : {}) as never);
      expect(error, fn).not.toBeNull();
    }
    const { data } = await c.from("maintenance_schedule" as never).select("*");
    expect(data ?? []).toEqual([]);
    expect((await job()).active).toBe(true);
  });
});
