import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const root = join(import.meta.dir, "..");
const NAME = /^[a-z][A-Za-z0-9]*\.[a-z][A-Za-z0-9]*$/;
const FORBIDDEN = ["then", "constructor", "prototype", "toString", "valueOf", "hasOwnProperty", "__proto__", "toJSON"];
const HTTP = ["get", "put", "post", "delete", "options", "head", "patch", "trace"];

type Op = { route: string; verb: string; operationId: string; method: string | undefined };

// Minimal line-based reader: operations are the HTTP-method keys (four-space indent) under each path
// (two-space indent) inside the top-level `paths:` block.
function operations(): Op[] {
  const lines = readFileSync(join(root, "openapi.yaml"), "utf8").split("\n");
  const ops: Op[] = [];
  let inPaths = false;
  let route = "";
  let cur: Op | undefined;
  for (const line of lines) {
    if (/^\S/.test(line)) { inPaths = /^paths:\s*$/.test(line); cur = undefined; continue; }
    if (!inPaths) continue;
    const p = /^ {2}(\/\S*):\s*$/.exec(line);
    if (p) { route = p[1]!; cur = undefined; continue; }
    const m = /^ {4}([a-z]+):\s*$/.exec(line);
    if (m && HTTP.includes(m[1]!)) { cur = { route, verb: m[1]!, operationId: "", method: undefined }; ops.push(cur); continue; }
    if (!cur) continue;
    const id = /^ {6}operationId:\s*(\S+)\s*$/.exec(line);
    if (id) cur.operationId = id[1]!;
    const x = /^ {6}x-k9o-method:\s*"?([^"\s]+)"?\s*$/.exec(line);
    if (x) cur.method = x[1]!;
  }
  return ops;
}

describe("x-k9o-method declarations", () => {
  const ops = operations();

  test("the reader finds the operations", () => {
    expect(ops.length).toBeGreaterThan(0);
  });

  test("every operation declares a name of the form group.verb", () => {
    for (const o of ops) {
      expect({ op: `${o.verb} ${o.route}`, declared: o.method !== undefined }).toEqual({ op: `${o.verb} ${o.route}`, declared: true });
      expect({ op: o.operationId, valid: NAME.test(o.method ?? "") }).toEqual({ op: o.operationId, valid: true });
    }
  });

  test("no group or verb is a forbidden name", () => {
    for (const o of ops) {
      for (const part of (o.method ?? "").split(".")) expect({ op: o.operationId, part, forbidden: FORBIDDEN.includes(part) }).toEqual({ op: o.operationId, part, forbidden: false });
    }
  });

  test("no two operations share a name", () => {
    const names = ops.map((o) => o.method);
    expect(new Set(names).size).toBe(names.length);
  });
});
