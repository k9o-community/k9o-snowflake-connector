/**
 * What every route shares: the operator check, the closed set of errors and the audit event.
 *
 * Errors have the form `{ error: { code, message, context? } }`. A message is fixed per code (a validation message is the
 * extension's own text); nothing a vendor or the platform wrote is passed on.
 */
import type { BffNamespace, BffRequest, BffResponse, DispatchContext } from "@k9o/extension-runtime";
import type { AuditEvent } from "./audit.ts";
import { ExtensionError } from "./error.ts";
import type { AuthenticatedSender } from "./outbound.ts";

const VENDOR = "Snowflake";
const CODE_PREFIX = "SNOWFLAKE";

export type Route = {
  method: "GET" | "POST" | "DELETE";
  /** The declared path template, exactly as in the manifest. */
  path: string;
  /** The `x-k9o-method` name, used in the audit event. */
  operation: string;
  run: (req: BffRequest, send: AuthenticatedSender) => Promise<unknown>;
};

export type RouteDeps = {
  send: AuthenticatedSender;
  /** Best effort: a rejection is swallowed. */
  audit?: (event: AuditEvent) => Promise<void>;
};
export type DepsFor = (ctx: DispatchContext) => RouteDeps | Promise<RouteDeps>;

/** The verified roles that may use these routes. The manifest says PROJECT_ADMIN and the host enforces it; the handler checks again and fails closed. */
export const ADMIN_ROLES: ReadonlySet<string> = new Set(["PROJECT_ADMIN", "ORG_ADMIN", "ORG_OWNER"]);
export const OPERATOR_BFF_MAX_BYTES = 1024 * 1024;

const refuse = (status: number, code: string, message: string, context?: Record<string, unknown>): BffResponse => ({
  status,
  body: { error: { code, message, ...(context !== undefined ? { context } : {}) } },
});

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

// ---- request fields ---------------------------------------------------------------------------------------------------------

export const invalid = (message: string): ExtensionError => new ExtensionError(`${CODE_PREFIX}_VALIDATION_ERROR`, message);

export function bodyOf(req: BffRequest): Record<string, unknown> {
  if (!isObj(req.body)) throw invalid("A JSON object body is required.");
  return req.body;
}

export function queryOf(req: BffRequest, name: string): string | undefined {
  const v = req.query[name];
  return Array.isArray(v) ? v[0] : v;
}

// ---- errors -----------------------------------------------------------------------------------------------------------------

function extensionFailure(e: ExtensionError): BffResponse {
  const status = typeof e.details?.["status"] === "number" ? { status: e.details["status"] } : undefined;
  if (e.code.endsWith("_VALIDATION_ERROR") || e.code.endsWith("_URL_INVALID")) return refuse(400, e.code, e.message);
  if (e.code.endsWith("_EXPORT_INVALID")) return refuse(400, e.code, `${VENDOR} refused the export.`);
  if (e.code.endsWith("_NOT_FOUND")) return refuse(404, e.code, `${VENDOR} has no such resource.`);
  if (e.code.endsWith("_RATE_LIMITED")) return refuse(503, e.code, `${VENDOR}'s rate limit was reached.`);
  if (e.code.endsWith("_AUTH_FAILED")) return refuse(502, e.code, `${VENDOR} refused the bound credential for this request.`);
  return refuse(502, e.code, `${VENDOR} answered with an error.`, status);
}

/** What a thrown send error is: the platform's own refusal. Only fixed words leave this function. */
function platformFailure(e: unknown): BffResponse {
  const code = e instanceof Error ? (e as { code?: unknown }).code : undefined;
  const ctx = e instanceof Error && isObj((e as { context?: unknown }).context) ? (e as unknown as { context: Record<string, unknown> }).context : {};
  const reason = ctx["reason"];
  if (code === "K9O_CREDENTIAL_ROLE_UNBOUND") {
    return refuse(409, "K9O_STATE_CONFLICT", `No ${VENDOR} credential is bound to this install. Nothing was sent.`, { reason: "credential_not_bound" });
  }
  if (code === "K9O_ACCESS_DENIED") {
    const detail = ctx["detail"];
    const word = detail === "path_outside_prefix" || reason === "operator_origin_required" ? (detail ?? reason) : "destination_refused";
    return refuse(403, "K9O_ACCESS_DENIED", `The platform refused this request for the bound ${VENDOR} credential. Nothing was sent.`, { reason: word });
  }
  if (code === "K9O_INVALID_FIELD_VALUE" && (reason === "too_large" || reason === "body_too_large")) {
    return refuse(413, `${CODE_PREFIX}_TOO_LARGE`, "The request is over the size the platform carries in one call. Nothing was sent.", { reason: "send_body_cap" });
  }
  if (code === "K9O_UPSTREAM_UNAVAILABLE" && reason === "response_too_large") {
    return refuse(413, `${CODE_PREFIX}_TOO_LARGE`, "The answer is over the size the platform carries in one call. Ask for less in one call.", { reason: "response_too_large" });
  }
  if (code === "K9O_RATE_LIMITED") return refuse(429, "K9O_RATE_LIMITED", "The platform's limit on sends is reached. Nothing was sent.", { reason: "platform_send_limit" });
  return refuse(502, "K9O_UPSTREAM_UNAVAILABLE", `${VENDOR} could not be reached.`);
}

// ---- registration -----------------------------------------------------------------------------------------------------------

async function runRoute(route: Route, req: BffRequest, deps: RouteDeps): Promise<BffResponse> {
  let outcome: string | undefined;
  let bytes = 0;
  let sendError: unknown;
  const send: AuthenticatedSender = {
    async send(role, request) {
      outcome = "unsent";
      bytes += Buffer.byteLength(request.body ?? "", "utf8");
      try {
        const res = await deps.send.send(role, request);
        outcome = String(res.status);
        bytes += Buffer.byteLength(res.body, "utf8");
        return res;
      } catch (e) {
        sendError = e;
        throw e;
      }
    },
  };
  let answer: BffResponse;
  try {
    answer = { status: 200, body: await route.run(req, send) };
  } catch (e) {
    if (sendError !== undefined && e === sendError) answer = platformFailure(e);
    else if (e instanceof ExtensionError) answer = extensionFailure(e);
    else answer = refuse(500, "INTERNAL_ERROR", "The request could not be completed.");
  }
  if (outcome !== undefined) {
    try {
      await deps.audit?.({ operation: route.operation, outcome, bytes });
    } catch {
      // Best effort.
    }
  }
  return answer;
}

/**
 * One handler per path (`k9o.bff` keys by path only) that switches on the method. Every route needs a verified operator
 * with an admin role.
 */
export function registerRoutes(bff: BffNamespace, routes: readonly Route[], depsFor: DepsFor): void {
  const byPath = new Map<string, Map<string, Route>>();
  for (const r of routes) {
    const m = byPath.get(r.path) ?? new Map<string, Route>();
    m.set(r.method, r);
    byPath.set(r.path, m);
  }
  for (const [path, methods] of byPath) {
    bff.handle(path, async (req, ctx): Promise<BffResponse> => {
      const route = methods.get(req.method.toUpperCase());
      if (route === undefined) return refuse(405, "METHOD_NOT_ALLOWED", `${req.method} is not served on ${path}`);
      if (req.operator === undefined) return refuse(401, "OPERATOR_REQUIRED", "this route needs a signed-in operator");
      if (!req.operator.roles.some((r) => ADMIN_ROLES.has(r))) return refuse(403, "FORBIDDEN", "this route needs the project role PROJECT_ADMIN");
      if (req.body !== null && req.body !== undefined && Buffer.byteLength(JSON.stringify(req.body), "utf8") > OPERATOR_BFF_MAX_BYTES) {
        return refuse(413, "REQUEST_TOO_LARGE", "the request body is over the 1 MiB limit for a request to this route");
      }
      try {
        return await runRoute(route, req, await depsFor(ctx));
      } catch {
        // Never echo what was thrown: it could hold a body.
        return refuse(500, "INTERNAL_ERROR", "the request could not be completed");
      }
    });
  }
}
