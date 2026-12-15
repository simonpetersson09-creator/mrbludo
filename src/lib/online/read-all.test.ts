import { expect, it } from "vitest";
import { readAll } from "./read-all";

const source = (total: number, cap: number) => (from: number, to: number) =>
  Promise.resolve({ data: Array.from({ length: Math.max(0, Math.min(total, to + 1, from + cap) - from) }, (_, i) => from + i), error: null });

it("reads past the 1,000-row response cap", async () => {
  expect((await readAll(source(2500, 1000))).length).toBe(2500);
});
it("keeps reading when the server returns shorter pages than asked for", async () => {
  const rows = await readAll(source(1200, 500));
  expect([rows.length, new Set(rows).size]).toEqual([1200, 1200]);
});
it("a failed page is an error, never a short total", async () => {
  await expect(readAll(() => Promise.resolve({ data: null, error: new Error("down") }))).rejects.toThrow("down");
});
