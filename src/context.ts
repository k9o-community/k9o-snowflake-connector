/**
 * The session context a statement runs under: warehouse, database, schema and role. It travels in the body of the
 * statement request.
 */
import { ExtensionError, SnowflakeErrorCode } from "./error.ts";

export type SnowflakeContext = { warehouse: string; database: string; schema: string; role: string };

export function validateContextShape(ctx: unknown): asserts ctx is SnowflakeContext {
  for (const field of ["warehouse", "database", "schema", "role"] as const) {
    const v = (ctx as Partial<Record<string, unknown>> | null | undefined)?.[field];
    if (typeof v !== "string" || v === "") {
      throw new ExtensionError(SnowflakeErrorCode.VALIDATION_ERROR, `context.${field} is required.`);
    }
  }
}
