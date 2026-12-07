/**
 * SQL statements (Snowflake SQL API v2): submit, read, cancel. Values go as bind variables.
 *
 *   POST /api/v2/statements                        submit (`?async=true` answers at once with a handle)
 *   GET  /api/v2/statements/<handle>[?partition=n] status, or one partition of the result
 *   POST /api/v2/statements/<handle>/cancel        cancel
 */

import type { SnowflakeContext } from "./context.ts";
import { ExtensionError, SnowflakeErrorCode } from "./error.ts";
import {
  SNOWFLAKE_API_ROLE,
  type AuthenticatedSender,
  type SenderResponse,
} from "./outbound.ts";

export type StatementRequest = {
  /** SQL statement to execute */
  statement: string;
  /** Statement-execution timeout in seconds (synchronous mode). Defaults to 45. */
  timeout_seconds?: number;
  /** If true, treat as async — Snowflake returns 202 immediately with statement_handle */
  async?: boolean;
  /** Per-statement context overrides (rest fall back to the supplied context) */
  context?: Partial<SnowflakeContext>;
  /** Bind variables for parameterised statements (positional) */
  bindings?: Binding[];
};

export type Binding = { type: SnowflakeBindType; value: string | null };

const HEADERS = { Accept: "application/json", "Content-Type": "application/json" };
const HANDLE = /^[A-Za-z0-9][A-Za-z0-9-]{0,127}$/;

function statementPath(queryId: string): string {
  if (typeof queryId !== "string" || !HANDLE.test(queryId)) {
    throw new ExtensionError(SnowflakeErrorCode.VALIDATION_ERROR, "query_id is not a statement handle.");
  }
  return `/api/v2/statements/${queryId}`;
}

export type SnowflakeBindType =
  | "FIXED" | "TEXT" | "REAL" | "BOOLEAN"
  | "DATE" | "TIME" | "TIMESTAMP_LTZ" | "TIMESTAMP_NTZ" | "TIMESTAMP_TZ";

export type StatementResult = {
  /** True when the statement completed inline (200) ; false when async-pending (202) */
  completed: boolean;
  /** Snowflake-issued query ID; stable across polls */
  query_id: string;
  /** Status code (Snowflake-specific; "090001" = success) */
  code: string;
  /** SQL state ("00000" = success) */
  sql_state: string;
  /** Number of rows (when completed=true) */
  num_rows: number;
  /** Column metadata (when completed=true) */
  columns: Array<{ name: string; type: string; nullable: boolean }>;
  /** Row data (when completed=true); values are strings per Snowflake JSON contract, null for SQL NULL */
  rows: Array<Array<string | null>>;
  /** How many partitions the result has; read each with `partition` */
  partition_count: number;
};

/**
 * executeStatement: submit a SQL statement to Snowflake and parse the result.
 *
 * Throws on HTTP error (4xx/5xx). Returns `completed=false` when the
 * statement is still running (HTTP 202); caller polls via `pollStatement`.
 */
export async function executeStatement(
  ctx: SnowflakeContext,
  req: StatementRequest,
  sender: AuthenticatedSender,
): Promise<StatementResult> {
  const body = JSON.stringify({
    statement: req.statement,
    timeout: req.timeout_seconds ?? 45,
    warehouse: req.context?.warehouse ?? ctx.warehouse,
    database: req.context?.database ?? ctx.database,
    schema: req.context?.schema ?? ctx.schema,
    role: req.context?.role ?? ctx.role,
    ...(req.bindings ? { bindings: bindingsToWire(req.bindings) } : {}),
  });
  const response = await sender.send(SNOWFLAKE_API_ROLE, {
    method: "POST",
    url: `/api/v2/statements${req.async ? "?async=true" : ""}`,
    headers: HEADERS,
    body,
  });
  return parseStatementResponse(response);
}

/** pollStatement: the status of a statement, or one partition of its result. */
export async function pollStatement(queryId: string, sender: AuthenticatedSender, partition?: number): Promise<StatementResult> {
  if (partition !== undefined && (!Number.isSafeInteger(partition) || partition < 0)) {
    throw new ExtensionError(SnowflakeErrorCode.VALIDATION_ERROR, "partition must be 0 or a positive integer.");
  }
  const response = await sender.send(SNOWFLAKE_API_ROLE, {
    method: "GET",
    url: `${statementPath(queryId)}${partition === undefined ? "" : `?partition=${partition}`}`,
    headers: HEADERS,
  });
  return parseStatementResponse(response, queryId);
}

/** cancelStatement: ask Snowflake to cancel a running statement. */
export async function cancelStatement(queryId: string, sender: AuthenticatedSender): Promise<void> {
  const response = await sender.send(SNOWFLAKE_API_ROLE, { method: "POST", url: `${statementPath(queryId)}/cancel`, headers: HEADERS });
  if (response.status < 200 || response.status >= 300) throw failed(response.status);
}

function failed(status: number): ExtensionError {
  const code =
    status === 401 || status === 403
      ? SnowflakeErrorCode.AUTH_FAILED
      : status === 404
        ? SnowflakeErrorCode.NOT_FOUND
        : status === 429
          ? SnowflakeErrorCode.RATE_LIMITED
          : SnowflakeErrorCode.API_ERROR;
  return new ExtensionError(code, `Snowflake statement call failed (${status}).`, { status });
}

function parseStatementResponse(response: SenderResponse, queryId_ = ""): StatementResult {
  let raw: Record<string, unknown> = {};
  try {
    const parsed: unknown = JSON.parse(response.body);
    if (parsed !== null && typeof parsed === "object" && !Array.isArray(parsed)) {
      raw = parsed as Record<string, unknown>;
    }
  } catch {
    raw = {};
  }

  if (response.status < 200 || response.status >= 300) throw failed(response.status);

  const queryId = String(raw["statementHandle"] ?? queryId_);
  const word = (v: unknown): string => (typeof v === "string" && /^[A-Z0-9]{1,16}$/.test(v) ? v : "");
  const code = word(raw["code"]);
  const sqlState = word(raw["sqlState"]);

  // 202 = still running; the answer is the handle only
  if (response.status === 202) {
    return { completed: false, query_id: queryId, code, sql_state: sqlState, num_rows: 0, columns: [], rows: [], partition_count: 0 };
  }

  const meta = (raw["resultSetMetaData"] as Record<string, unknown> | undefined) ?? {};
  const rowType = (meta["rowType"] as Array<Record<string, unknown>> | undefined) ?? [];
  const columns = rowType.map((c) => ({
    name: String(c["name"] ?? ""),
    type: String(c["type"] ?? ""),
    nullable: c["nullable"] !== false,
  }));
  const numRows = Number(meta["numRows"] ?? 0);

  const dataRaw = raw["data"];
  const rows = Array.isArray(dataRaw)
    ? (dataRaw as unknown[]).map((row) =>
        Array.isArray(row) ? (row as unknown[]).map((v) => (v === null ? null : String(v))) : [],
      )
    : [];

  const partitions = meta["partitionInfo"];
  const partition_count = Array.isArray(partitions) ? partitions.length : 1;
  return { completed: true, query_id: queryId, code, sql_state: sqlState, num_rows: numRows, columns, rows, partition_count };
}

function bindingsToWire(bindings: Binding[]): Record<string, Binding> {
  // Snowflake REST API expects bindings as { "1": {type, value}, "2": {...}, ... }
  const out: Record<string, Binding> = {};
  bindings.forEach((b, i) => {
    out[String(i + 1)] = { type: b.type, value: b.value };
  });
  return out;
}

// ---------------------------------------------------------------------------
// Sync helpers
// ---------------------------------------------------------------------------

/**
 * collectionRowsToInsertSql — build a parameterised INSERT statement from
 * K9O collection rows.
 *
 * Returns the statement + ordered bindings array. Bindings preserve the
 * caller-supplied column order; values are stringified (Snowflake JSON
 * contract treats all bind values as strings).
 *
 * NOTE: This is the simple straight-INSERT shape.
 */
export function collectionRowsToInsertSql(
  tableName: string,
  columns: string[],
  rows: Array<Record<string, unknown>>,
): { statement: string; bindings: Binding[] } {
  if (!tableName) throw new ExtensionError(SnowflakeErrorCode.VALIDATION_ERROR, "tableName is required.");
  if (columns.length === 0) throw new ExtensionError(SnowflakeErrorCode.VALIDATION_ERROR, "columns must be non-empty.");
  if (rows.length === 0) throw new ExtensionError(SnowflakeErrorCode.VALIDATION_ERROR, "rows must be non-empty.");

  // Validate identifier shape (defense against SQL injection on identifiers — bindings cover values)
  for (const ident of [tableName, ...columns]) {
    if (!/^[A-Za-z_][A-Za-z0-9_$.]*$/.test(ident)) {
      throw new ExtensionError(SnowflakeErrorCode.VALIDATION_ERROR, `Invalid Snowflake identifier: ${ident}`);
    }
  }

  const placeholders = rows
    .map(
      () =>
        "(" +
        columns.map(() => "?").join(", ") +
        ")",
    )
    .join(", ");

  const statement = `INSERT INTO ${tableName} (${columns.join(", ")}) VALUES ${placeholders}`;

  const bindings: Binding[] = [];
  for (const row of rows) {
    for (const col of columns) {
      const v = row[col];
      bindings.push(stringifyForBind(v));
    }
  }

  return { statement, bindings };
}

function stringifyForBind(v: unknown): Binding {
  if (v === null || v === undefined) return { type: "TEXT", value: null };
  if (typeof v === "boolean") return { type: "BOOLEAN", value: v ? "TRUE" : "FALSE" };
  if (typeof v === "number") {
    return Number.isInteger(v)
      ? { type: "FIXED", value: String(v) }
      : { type: "REAL", value: String(v) };
  }
  if (v instanceof Date) return { type: "TIMESTAMP_NTZ", value: v.toISOString() };
  return { type: "TEXT", value: String(v) };
}
