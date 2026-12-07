/** Each route makes exactly the one vendor request it names. */
import { describe, expect, test } from "bun:test";
import { ROUTES } from "../src/routes.ts";
import { mount, ok } from "./harness.ts";

const CASES: Array<[string, string, Parameters<ReturnType<typeof mount>["call"]>[2], string, string]> = [
  ["POST", "/execute", { body: { context: { warehouse: "w", database: "d", schema: "s", role: "r" }, statement: "SELECT 1" } }, "POST", "/api/v2/statements?async=true"],
  ["POST", "/rows", { body: { context: { warehouse: "w", database: "d", schema: "s", role: "r" }, table: "t", columns: ["a"], rows: [{ a: 1 }] } }, "POST", "/api/v2/statements?async=true"],
  ["GET", "/statements/:query_id", { params: { query_id: "01-a" }, query: { partition: "1" } }, "GET", "/api/v2/statements/01-a?partition=1"],
  ["POST", "/statements/:query_id/cancel", { params: { query_id: "01-a" } }, "POST", "/api/v2/statements/01-a/cancel"],
];

describe("routes", () => {
  test("every route has a case", () => {
    expect(CASES.map((c) => `${c[0]} ${c[1]}`).sort()).toEqual(ROUTES.map((r) => `${r.method} ${r.path}`).sort());
  });

  test.each(CASES)("%s %s", async (method, path, opts, vendorMethod, vendorPath) => {
    const m = mount([ok({ id: "1", user: {}, images: {}, nodes: {} })]);
    expect((await m.call(method, path, opts)).status).toBe(200);
    expect(m.sent.map((s) => [s.method, s.path])).toEqual([[vendorMethod, vendorPath]]);
    expect(m.audits.map((a) => a.outcome)).toEqual(["200"]);
  });
});
