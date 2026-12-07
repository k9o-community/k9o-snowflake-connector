/** The routes. Each is one Snowflake SQL API call and answers a closed set of fields. */
import { executeRequest, runOutboundSync, type ExecuteRequestPayload } from "./main.ts";
import { cancelStatement, pollStatement } from "./query.ts";
import { bodyOf, invalid, queryOf, type Route } from "./serve.ts";
import type { SnowflakeContext } from "./context.ts";

function executeOf(b: Record<string, unknown>): ExecuteRequestPayload {
  if (typeof b["statement"] !== "string" || b["statement"].trim() === "") throw invalid("statement is required.");
  const p: ExecuteRequestPayload = { context: b["context"] as SnowflakeContext, statement: b["statement"] };
  if (b["timeout_seconds"] !== undefined) p.timeout_seconds = b["timeout_seconds"] as number;
  if (b["async"] !== undefined) p.async = b["async"] === true;
  if (b["bindings"] !== undefined) {
    const list = b["bindings"];
    if (!Array.isArray(list) || !list.every((x) => typeof x === "object" && x !== null && typeof x.type === "string" && (typeof x.value === "string" || x.value === null))) {
      throw invalid("bindings must be a list of { type, value }.");
    }
    p.bindings = list as NonNullable<ExecuteRequestPayload["bindings"]>;
  }
  return p;
}

export const ROUTES: readonly Route[] = [
  { method: "POST", path: "/execute", operation: "statements.execute", run: (req, send) => executeRequest(executeOf(bodyOf(req)), send) },
  {
    method: "POST",
    path: "/rows",
    operation: "rows.insert",
    run: (req, send) => {
      const b = bodyOf(req);
      const { table, columns, rows } = b;
      if (typeof table !== "string") throw invalid("table is required.");
      if (!Array.isArray(columns) || !columns.every((c) => typeof c === "string")) throw invalid("columns must be a list of names.");
      if (!Array.isArray(rows) || !rows.every((r) => typeof r === "object" && r !== null && !Array.isArray(r))) throw invalid("rows must be a list of objects.");
      return runOutboundSync({ context: b["context"] as SnowflakeContext, table, columns: columns as string[], rows: rows as Array<Record<string, unknown>> }, send);
    },
  },
  {
    method: "GET",
    path: "/statements/:query_id",
    operation: "statements.get",
    run: (req, send) => {
      const p = queryOf(req, "partition");
      return pollStatement(req.params["query_id"]!, send, p === undefined ? undefined : /^[0-9]+$/.test(p) ? Number(p) : Number.NaN);
    },
  },
  {
    method: "POST",
    path: "/statements/:query_id/cancel",
    operation: "statements.cancel",
    run: async (req, send) => {
      await cancelStatement(req.params["query_id"]!, send);
      return { cancel_requested: true };
    },
  },
];
