/**
 * The two operations a route composes: one SQL statement, and one parameterised INSERT of a batch of rows. Both are
 * submitted asynchronously unless the caller asks otherwise, so a long statement answers with its handle inside the time
 * one call may take.
 */

import { validateContextShape, type SnowflakeContext } from "./context.ts";
import { ExtensionError, SnowflakeErrorCode } from "./error.ts";
import type { AuthenticatedSender } from "./outbound.ts";
import {
  executeStatement,
  pollStatement,
  cancelStatement,
  collectionRowsToInsertSql,
  type StatementRequest,
  type StatementResult,
} from "./query.ts";

export type ExecuteRequestPayload = {
  /** Non-secret session context: warehouse, database, schema, role */
  context: SnowflakeContext;
  statement: string;
  timeout_seconds?: number;
  async?: boolean;
  bindings?: StatementRequest["bindings"];
};

export type OutboundSyncPayload = {
  /** Non-secret session context: warehouse, database, schema, role */
  context: SnowflakeContext;
  /** Rows being pushed to Snowflake */
  rows: Array<Record<string, unknown>>;
  /** Target Snowflake table identifier (identifier-safe; validated) */
  table: string;
  /** Ordered column list; must match table column ordering */
  columns: string[];
};

export type OutboundSyncResult = {
  /** Rows submitted in the INSERT */
  submitted: number;
  /** False while the INSERT is still running: read it with statements.get */
  completed: boolean;
  query_id: string;
};

export {
  executeStatement,
  pollStatement,
  cancelStatement,
  collectionRowsToInsertSql,
};
export { SNOWFLAKE_API_ROLE, type AuthenticatedSender, type SenderRequest, type SenderResponse } from "./outbound.ts";
export { ExtensionError, SnowflakeErrorCode } from "./error.ts";

/**
 * executeRequest: run one SQL statement through the sender.
 *
 * Callers MUST sanitise the SQL string. Bindings provide value-level
 * SQL-injection protection; identifiers (table / column names) embedded in
 * the SQL string are caller-validated.
 */
export async function executeRequest(
  payload: ExecuteRequestPayload,
  sender: AuthenticatedSender,
): Promise<StatementResult> {
  validateContextShape(payload.context);
  // Build StatementRequest with only-set optional fields, per exactOptionalPropertyTypes
  const req: StatementRequest = {
    statement: payload.statement,
    ...(payload.timeout_seconds !== undefined ? { timeout_seconds: payload.timeout_seconds } : {}),
    async: payload.async ?? true,
    ...(payload.bindings ? { bindings: payload.bindings } : {}),
  };
  return executeStatement(payload.context, req, sender);
}

/**
 * runOutboundSync: push a batch of rows to a Snowflake table.
 *
 * Builds a parameterised INSERT (bindings cover values; identifiers are
 * regex-validated by collectionRowsToInsertSql). The caller supplies the
 * batch; this function keeps no watermark.
 */
export async function runOutboundSync(
  payload: OutboundSyncPayload,
  sender: AuthenticatedSender,
): Promise<OutboundSyncResult> {
  validateContextShape(payload.context);
  if (payload.rows.length === 0) {
    return { submitted: 0, completed: true, query_id: "" };
  }
  const { statement, bindings } = collectionRowsToInsertSql(payload.table, payload.columns, payload.rows);
  const result = await executeStatement(payload.context, { statement, timeout_seconds: 60, bindings, async: true }, sender);
  return { submitted: payload.rows.length, completed: result.completed, query_id: result.query_id };
}
