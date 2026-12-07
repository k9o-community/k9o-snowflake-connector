/**
 * The audit event for an outbound call, content-free and best effort: the operation, the outcome (the vendor's status
 * number, or `unsent` when no answer came back from a send) and the byte count of the bodies. Never a path, a name, a
 * statement, a body or any vendor answer. A failed emit never fails the call.
 */
import type { ExtensionClient } from "@k9o/extension-runtime";

/** The bare event name; the platform stores it as `extensions.<slug>.outbound_call`. */
export const OUTBOUND_CALL_EVENT = "outbound_call";

export type AuditEvent = { operation: string; outcome: string; bytes: number };

export function emitOutboundCall(audit: ExtensionClient["audit"], e: AuditEvent): Promise<void> {
  return audit.emit(OUTBOUND_CALL_EVENT, { operation: e.operation, outcome: e.outcome, bytes: e.bytes });
}
