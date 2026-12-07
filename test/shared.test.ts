/** What every route does the same way, and the agreement of the manifest, openapi.yaml and the route table. */
import { describe, expect, test } from "bun:test";
import { readFileSync, readdirSync } from "node:fs";
import { manifest } from "../manifest.ts";
import { ROUTES } from "../src/routes.ts";
import { errOf, KErr, mount, ok } from "./harness.ts";
import { SAMPLE } from "./sample.ts";

const spec = readFileSync(new URL("../openapi.yaml", import.meta.url), "utf8");
const key = (r: { method: string; path: string }) => `${r.method} ${r.path}`;

function specOperations(): string[] {
  const out: string[] = [];
  let path = "";
  for (const line of spec.slice(spec.indexOf("\npaths:")).split("\n")) {
    const p = /^ {2}(\/[^:]*):\s*$/.exec(line);
    if (p) path = p[1]!.replace(/\{([A-Za-z_]+)\}/g, ":$1");
    const m = /^ {4}(get|post|put|patch|delete):\s*$/.exec(line);
    if (m) out.push(`${m[1]!.toUpperCase()} ${path}`);
  }
  return out;
}

describe("declarations", () => {
  test("the manifest, openapi.yaml and the route table list the same routes", () => {
    const routes = ROUTES.map(key).sort();
    expect((manifest.external_endpoints ?? []).map(key).sort()).toEqual(routes);
    expect(specOperations().sort()).toEqual(routes);
    for (const r of ROUTES) expect(spec).toContain(`x-k9o-method: "${r.operation}"`);
  });

  test("every route is an operator route for PROJECT_ADMIN", () => {
    for (const e of manifest.external_endpoints ?? []) expect([e.path, e.auth, e.min_role]).toEqual([e.path, "operator-jwt", "PROJECT_ADMIN"]);
  });

  test("one operator-endpoint role, no hosts, one egress grant for it", () => {
    const roles = manifest.requires ?? [];
    expect(roles.length).toBe(1);
    expect(roles[0]!.issuer).toBe("operator-endpoint");
    expect(roles[0]!.destination_hosts).toBeUndefined();
    expect(manifest.permissions.filter((p) => p.domain === "egress")).toEqual([{ domain: "egress", action: "authenticated_send", qualifier: [roles[0]!.role] }]);
  });

  test("the sources build no credential header and make no network call", () => {
    for (const f of readdirSync(new URL("../src/", import.meta.url))) {
      const text = readFileSync(new URL(`../src/${f}`, import.meta.url), "utf8");
      expect([f, /authorization:|"authorization"|\bfetch\s*\(/i.test(text)]).toEqual([f, false]);
    }
  });
});

describe("every route", () => {
  const { method, path, opts } = SAMPLE;

  test("sends a path on the role, never a url, with only admitted headers", async () => {
    const m = mount([ok({})]);
    await m.call(method, path, opts);
    expect(m.sent.length).toBe(1);
    const s = m.sent[0]!;
    expect(s.role).toBe(manifest.requires![0]!.role);
    expect(s.path.startsWith("/")).toBe(true);
    expect("url" in s).toBe(false);
    for (const h of Object.keys(s.headers ?? {})) expect(["accept", "content-type", "user-agent"]).toContain(h);
  });

  test("refuses without an operator, and without the role, sending nothing", async () => {
    const m = mount();
    expect((await m.call(method, path, { ...opts, operator: null })).status).toBe(401);
    expect((await m.call(method, path, { ...opts, operator: { sub: "u", roles: ["PROJECT_VIEWER"], org_id: "o", project_id: "p", request_id: "r" } })).status).toBe(403);
    expect(m.sent.length).toBe(0);
  });

  test("an unbound role is credential_not_bound, audited as unsent", async () => {
    const m = mount([new KErr("K9O_CREDENTIAL_ROLE_UNBOUND")]);
    const r = await m.call(method, path, opts);
    expect(r.status).toBe(409);
    expect(errOf(r)).toMatchObject({ code: "K9O_STATE_CONFLICT", context: { reason: "credential_not_bound" } });
    expect(m.audits.map((a) => a.outcome)).toEqual(["unsent"]);
  });

  test("platform refusals are a closed set", async () => {
    const cases: Array<[KErr, number, string]> = [
      [new KErr("K9O_ACCESS_DENIED", { reason: "credential_destination_refused", detail: "path_outside_prefix" }), 403, "K9O_ACCESS_DENIED"],
      [new KErr("K9O_UPSTREAM_UNAVAILABLE", { reason: "response_too_large" }), 413, "_TOO_LARGE"],
      [new KErr("K9O_RATE_LIMITED"), 429, "K9O_RATE_LIMITED"],
      [new KErr("SOMETHING_ELSE", { secret: "x" }), 502, "K9O_UPSTREAM_UNAVAILABLE"],
    ];
    for (const [thrown, status, code] of cases) {
      const r = await mount([thrown]).call(method, path, opts);
      expect(r.status).toBe(status);
      expect(errOf(r).code).toEndWith(code);
    }
  });

  test("no vendor body reaches the caller, and the audit event holds only operation, outcome and bytes", async () => {
    for (const [status, expected] of [[401, 502], [404, 404], [429, 503], [500, 502]] as const) {
      const m = mount([ok({ message: "vendor-detail-canary" }, status)]);
      const r = await m.call(method, path, opts);
      expect([status, r.status === expected || (status === 404 && r.status === 502)]).toEqual([status, true]);
      expect(JSON.stringify(r.body)).not.toContain("canary");
      expect(Object.keys(m.audits[0]!).sort()).toEqual(["bytes", "operation", "outcome"]);
    }
  });
});
