import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { manifest } from "../manifest.ts";

// The public text states only what the code does: it runs a SQL statement and inserts a batch of rows,
// through a sender that refuses until the platform can send authenticated Snowflake requests.
// These phrases came from the earlier listing and described features the code does not have.
const REMOVED_CLAIMS = [
  "federated", "scheduled", "scheduler", "webhook", "oauth", "bidirectional", "inbound", "pathmaker",
  "reverse-etl", "snapshot", "watermark", "programmatic access", "kibo", "sequestered", "marketplace",
  "coming soon", "product", "honest", "pull-only", "forward roadmap", "workflows",
];

const root = join(import.meta.dir, "..");

function publicText(): string {
  const pkg = JSON.parse(readFileSync(join(root, "package.json"), "utf8")) as { description?: string };
  // openapi: free text only (summaries and descriptions), not route or operation names.
  const api = readFileSync(join(root, "openapi.yaml"), "utf8")
    .split("\n").filter((l) => /^\s*(summary|description):/.test(l)).join("\n");
  return [manifest.description, JSON.stringify(manifest.listing), pkg.description, api].join("\n").toLowerCase();
}

describe("listing text matches the code", () => {
  test("none of the removed claims appear", () => {
    const text = publicText();
    for (const w of REMOVED_CLAIMS) expect({ w, found: text.includes(w) }).toEqual({ w, found: false });
  });
  test("the openapi declares no /webhook route", () => {
    expect(readFileSync(join(root, "openapi.yaml"), "utf8")).not.toMatch(/^\s*\/webhook/m);
  });
  test("the tagline is at most 64 characters", () => {
    const tagline = manifest.listing?.tagline ?? "";
    expect(tagline.length).toBeGreaterThan(0);
    expect(tagline.length).toBeLessThanOrEqual(64);
  });
  test("the versions in package.json, openapi.yaml and the manifest agree", () => {
    const pkg = JSON.parse(readFileSync(join(root, "package.json"), "utf8")) as { version: string };
    expect(readFileSync(join(root, "openapi.yaml"), "utf8")).toContain(`version: "${manifest.version}"`);
    expect(pkg.version).toBe(manifest.version);
  });
});
