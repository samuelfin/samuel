import { expect, it } from "vitest";
import { readAll } from "./read-all";

const table = (rows: number, cap: number) => {
  const calls: number[] = [];
  return { calls, page: async (from: number, to: number) => {
    calls.push(from);
    return { data: Array.from({ length: rows }, (_, i) => i).slice(from, Math.min(to + 1, from + cap)), error: null, count: rows };
  } };
};

it("reads past the database row limit, whatever that limit is", async () => {
  for (const cap of [1000, 300]) {
    const { page } = table(1350, cap);
    const result = await readAll(page);
    expect(result.data).toEqual(Array.from({ length: 1350 }, (_, i) => i));
    expect(result.error).toBeNull();
  }
  const empty = table(0, 1000);
  expect((await readAll(empty.page)).data).toEqual([]);
  expect(empty.calls).toEqual([0]);
});

it("reports a failed page, and stops when rows disappear while reading", async () => {
  const failed = await readAll(async from => from ? { data: null, error: { message: "x" }, count: null } : { data: [1], error: null, count: 2 });
  expect(failed.error).toEqual({ message: "x" });
  const shrunk = await readAll(async from => ({ data: from ? [] : [1], error: null, count: 2 }));
  expect(shrunk).toEqual({ data: [1], error: null });
});
