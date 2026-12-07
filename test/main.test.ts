import { existsSync } from "node:fs";
import { describe, expect, test } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { manifest } from "../manifest.ts";
import {
  executeRequest,
  runOutboundSync,
  collectionRowsToInsertSql,
  pollStatement,
  cancelStatement,
  SNOWFLAKE_API_ROLE,
  type AuthenticatedSender,
  type SenderRequest,
} from "../src/main.ts";
import { validateContextShape, type SnowflakeContext } from "../src/context.ts";
import { ExtensionError, SnowflakeErrorCode } from "../src/error.ts";

const root = join(import.meta.dir, "..");

const CTX: SnowflakeContext = {
  warehouse: "K9O_WH",
  database: "K9O_DB",
  schema: "PUBLIC",
  role: "K9O_INTEGRATION_ROLE",
};

type Sent = { role: string; request: SenderRequest };

function fakeSender(status = 200, body: object = {
  resultSetMetaData: { numRows: 1, format: "jsonv2", rowType: [{ name: "VERSION", type: "TEXT", nullable: true }] },
  data: [["8.40.0"]],
  code: "090001",
  sqlState: "00000",
  statementHandle: "01b34567-0000-1234-0000-000000abcdef",
  message: "Statement executed successfully.",
}): { sender: AuthenticatedSender; sent: Sent[] } {
  const sent: Sent[] = [];
  return {
    sent,
    sender: {
      async send(role, request) {
        sent.push({ role, request });
        return { status, headers: {}, body: JSON.stringify(body) };
      },
    },
  };
}

async function rejection(p: Promise<unknown>): Promise<ExtensionError> {
  try {
    await p;
  } catch (e) {
    return e as ExtensionError;
  }
  throw new Error("expected rejection");
}

function sourceFiles(dir: string): string[] {
  const out: string[] = [];
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    if (e.name === "node_modules" || e.name === ".git") continue;
    const p = join(dir, e.name);
    if (e.isDirectory()) out.push(...sourceFiles(p));
    else if (p.endsWith(".ts")) out.push(p);
  }
  return out;
}

// ---------------------------------------------------------------------------
// Manifest
// ---------------------------------------------------------------------------

describe("k9o-snowflake manifest", () => {
  test("slug is 'snowflake-connector'", () => {
    expect(manifest.slug).toBe("snowflake-connector");
    expect(Object.keys(manifest.surfaces.runtime_api ?? {})).not.toContain("prefix");
  });

  test("attribution.built_by is 'kilimanjaro'", () => {
    expect(manifest.attribution?.built_by).toBe("kilimanjaro");
  });

  test("declares no schema, tables, migrations or personal_data: the extension owns no data", () => {
    expect(manifest.schema).toBeUndefined();
    expect((manifest as Record<string, unknown>)["personal_data"]).toBeUndefined();
  });

  test("has no migrations directory", () => {
    expect(existsSync(new URL("../migrations", import.meta.url).pathname)).toBe(false);
  });



  test("the manifest has no pricing block", () => {
    expect("pricing" in manifest).toBe(false);
  });

  test("surfaces.console is null and background_logic is wasm", () => {
    expect(manifest.surfaces?.console).toBeNull();
    expect(manifest.surfaces?.background_logic?.runtime_tier).toBe("wasm");
  });
});

// ---------------------------------------------------------------------------
// No credential held: source sweep
// ---------------------------------------------------------------------------

describe("no module holds a Snowflake credential", () => {
  const files = [join(root, "manifest.ts"), ...sourceFiles(join(root, "src"))];

  test("sweep finds the source modules", () => {
    expect(files.length).toBeGreaterThanOrEqual(5);
  });

  test("no module imports or calls kibo encrypt/decrypt", () => {
    for (const f of files) {
      const text = readFileSync(f, "utf8");
      expect({ f, hit: /kibo\s*\.\s*(encrypt|decrypt)|\/kibo\/(encrypt|decrypt)|\bk9o\.kibo\b/.test(text) }).toEqual({ f, hit: false });
    }
  });

  test("no module builds an Authorization header or reads a token field", () => {
    for (const f of files) {
      const text = readFileSync(f, "utf8");
      const code = text.split("\n").filter((l) => !/^\s*(\/?\*|\/\/)/.test(l)).join("\n");
      expect({ f, hit: /Authorization:|"authorization"|Bearer \$|patCipher/i.test(code) }).toEqual({ f, hit: false });
    }
  });

  test("no module calls fetch or the extension client directly", () => {
    for (const f of files) {
      const code = readFileSync(f, "utf8").split("\n").filter((l) => !/^\s*(\/?\*|\/\/)/.test(l)).join("\n");
      expect({ f, hit: /\bfetch\(|createExtensionClient/.test(code) }).toEqual({ f, hit: false });
    }
  });
});

// ---------------------------------------------------------------------------
// Refusals (production default)
// ---------------------------------------------------------------------------


// ---------------------------------------------------------------------------
// Request building through an injected sender
// ---------------------------------------------------------------------------

describe("k9o-snowflake session context", () => {
  test("validateContextShape rejects a missing field", () => {
    expect(() => validateContextShape({ ...CTX, role: "" })).toThrow("role is required");
    expect(() => validateContextShape(CTX)).not.toThrow();
  });
});

describe("k9o-snowflake executeRequest", () => {
  test("sends a path-relative async POST for the snowflake-api role and parses rows", async () => {
    const { sender, sent } = fakeSender();
    const r = await executeRequest({ context: CTX, statement: "SELECT CURRENT_VERSION() AS version" }, sender);
    expect(r.completed).toBe(true);
    expect(r.rows).toEqual([["8.40.0"]]);
    expect(r.columns[0]?.name).toBe("VERSION");
    expect(sent).toHaveLength(1);
    expect(sent[0]?.role).toBe("snowflake-api");
    expect(sent[0]?.request.method).toBe("POST");
    expect(sent[0]?.request.url).toBe("/api/v2/statements?async=true");
    expect(JSON.parse(sent[0]?.request.body ?? "{}")).toMatchObject(CTX);
    expect(sent[0]?.request.url.startsWith("http")).toBe(false);
    expect(Object.keys(sent[0]?.request.headers ?? {}).some((k) => /authorization/i.test(k))).toBe(false);
    expect(JSON.parse(sent[0]?.request.body ?? "{}").statement).toContain("CURRENT_VERSION");
  });

  test("async=true adds the query string; 202 returns completed=false", async () => {
    const { sender, sent } = fakeSender(202, { statementHandle: "h1", code: "333334", message: "running" });
    const r = await executeRequest({ context: CTX, statement: "SELECT 1", async: true }, sender);
    expect(r.completed).toBe(false);
    expect(r.query_id).toBe("h1");
    expect(sent[0]?.request.url).toBe("/api/v2/statements?async=true");
  });

  test("throws a typed API error on 4xx without the vendor body", async () => {
    const { sender } = fakeSender(422, { code: "000904", message: "invalid identifier" });
    const e = await rejection(executeRequest({ context: CTX, statement: "SELECT bad" }, sender));
    expect(e.code).toBe("SNOWFLAKE_API_ERROR");
    expect(e.message).not.toContain("invalid identifier");
  });

  test("poll and cancel use the statement handle path", async () => {
    const { sender, sent } = fakeSender();
    await pollStatement("01-ab", sender, 1);
    await cancelStatement("01-ab", sender);
    expect(sent[0]?.request.url).toBe("/api/v2/statements/01-ab?partition=1");
    expect(sent[1]?.request.url).toBe("/api/v2/statements/01-ab/cancel");
    await rejection(pollStatement("..", sender));
    await rejection(cancelStatement("a/b", sender));
    expect(sent).toHaveLength(2);
  });
});

describe("k9o-snowflake collectionRowsToInsertSql", () => {
  test("builds INSERT with row-major placeholders + ordered bindings", () => {
    const { statement, bindings } = collectionRowsToInsertSql(
      "K9O_DB.PUBLIC.USERS",
      ["id", "email", "is_admin"],
      [
        { id: 1, email: "alice@example.com", is_admin: true },
        { id: 2, email: "bob@example.com", is_admin: false },
      ],
    );
    expect(statement).toBe(
      "INSERT INTO K9O_DB.PUBLIC.USERS (id, email, is_admin) VALUES (?, ?, ?), (?, ?, ?)",
    );
    expect(bindings).toHaveLength(6);
    expect(bindings[0]).toEqual({ type: "FIXED", value: "1" });
    expect(bindings[1]).toEqual({ type: "TEXT", value: "alice@example.com" });
    expect(bindings[2]).toEqual({ type: "BOOLEAN", value: "TRUE" });
    expect(bindings[5]).toEqual({ type: "BOOLEAN", value: "FALSE" });
  });

  test("rejects identifiers containing SQL-injection characters", () => {
    expect(() =>
      collectionRowsToInsertSql("USERS; DROP TABLE x; --", ["id"], [{ id: 1 }]),
    ).toThrow("Invalid Snowflake identifier");
    expect(() =>
      collectionRowsToInsertSql("USERS", ["id, extra"], [{ id: 1 }]),
    ).toThrow("Invalid Snowflake identifier");
  });

  test("infers FIXED vs REAL types based on Number.isInteger", () => {
    const { bindings } = collectionRowsToInsertSql(
      "USERS", ["int_col", "real_col"], [{ int_col: 42, real_col: 3.14 }],
    );
    expect(bindings[0]).toEqual({ type: "FIXED", value: "42" });
    expect(bindings[1]).toEqual({ type: "REAL", value: "3.14" });
  });

  test("converts null/undefined values to SQL NULL bindings", () => {
    const { bindings } = collectionRowsToInsertSql(
      "USERS", ["a", "b"], [{ a: null, b: undefined }],
    );
    expect(bindings[0]).toEqual({ type: "TEXT", value: null });
    expect(bindings[1]).toEqual({ type: "TEXT", value: null });
  });

  test("converts Date to TIMESTAMP_NTZ in ISO format", () => {
    const d = new Date("2026-05-16T12:00:00.000Z");
    const { bindings } = collectionRowsToInsertSql("USERS", ["created_at"], [{ created_at: d }]);
    expect(bindings[0]?.type).toBe("TIMESTAMP_NTZ");
    expect(bindings[0]?.value).toBe("2026-05-16T12:00:00.000Z");
  });

  test("throws when rows or columns is empty", () => {
    expect(() => collectionRowsToInsertSql("USERS", ["id"], [])).toThrow("rows must be non-empty");
    expect(() => collectionRowsToInsertSql("USERS", [], [{ id: 1 }])).toThrow("columns must be non-empty");
  });
});

// ---------------------------------------------------------------------------
// runOutboundSync
// ---------------------------------------------------------------------------

describe("k9o-snowflake runOutboundSync", () => {
  test("returns submitted=0 with empty rows and sends nothing", async () => {
    const { sender, sent } = fakeSender();
    const r = await runOutboundSync({ context: CTX, table: "T", columns: ["a"], rows: [] }, sender);
    expect(r).toEqual({ submitted: 0, completed: true, query_id: "" });
    expect(sent).toHaveLength(0);
  });

  test("submits one INSERT for the batch and reports the count", async () => {
    const { sender, sent } = fakeSender();
    const r = await runOutboundSync(
      { context: CTX, table: "K9O_DB.PUBLIC.USERS", columns: ["id", "email"], rows: [{ id: 1, email: "a@x.io" }, { id: 2, email: "b@x.io" }] },
      sender,
    );
    expect(r.submitted).toBe(2);
    const body = JSON.parse(sent[0]?.request.body ?? "{}");
    expect(body.statement).toBe("INSERT INTO K9O_DB.PUBLIC.USERS (id, email) VALUES (?, ?), (?, ?)");
    expect(body.bindings["1"]).toEqual({ type: "FIXED", value: "1" });
  });

  test("rejects a bad identifier before any send", async () => {
    const { sender, sent } = fakeSender();
    const e = await rejection(runOutboundSync({ context: CTX, table: "T; DROP", columns: ["a"], rows: [{ a: 1 }] }, sender));
    expect(e.code).toBe("SNOWFLAKE_VALIDATION_ERROR");
    expect(sent).toHaveLength(0);
  });
});
