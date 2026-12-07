/** The routes mounted on the real `k9o.bff` namespace over a fake `credentials.send`. Nothing here reaches a network. */
import { createExtensionClient, type BffRequest, type DispatchContext } from "@k9o/extension-runtime";
import type { AuditEvent } from "../src/audit.ts";
import { brokerSender, type SendRequest, type SendResult } from "../src/credentials.ts";
import { ROUTES } from "../src/routes.ts";
import { registerRoutes } from "../src/serve.ts";

export const ADMIN = { sub: "usr_1", roles: ["PROJECT_ADMIN"], org_id: "o", project_id: "p", request_id: "r" };
const ctx: DispatchContext = { kind: "bff", client: {} };

export class KErr extends Error {
  constructor(readonly code: string, readonly context: Record<string, unknown> = {}) {
    super(code);
  }
}

export const ok = (body: unknown, status = 200, headers: Record<string, string> = {}): SendResult => ({
  status,
  headers,
  body: new TextEncoder().encode(typeof body === "string" ? body : JSON.stringify(body)),
});

export function mount(answers: Array<SendResult | Error> = [ok({})]) {
  const sent: Array<SendRequest & { role: string }> = [];
  const audits: AuditEvent[] = [];
  let i = 0;
  const send = brokerSender({
    async send(role, request) {
      sent.push({ role, ...request });
      const a = answers[Math.min(i++, answers.length - 1)]!;
      if (a instanceof Error) throw a;
      return a;
    },
  });
  const bff = createExtensionClient({ context: { pluginToken: "t", baseUrl: "http://127.0.0.1:0", projectId: "p", projectSlug: "p" } }).bff;
  registerRoutes(bff, ROUTES, () => ({ send, audit: async (e) => void audits.push(e) }));
  const call = (
    method: string,
    path: string,
    o: { params?: Record<string, string>; query?: Record<string, string>; body?: unknown; operator?: BffRequest["operator"] | null } = {},
  ) => {
    const operator = o.operator === undefined ? ADMIN : o.operator;
    return bff.dispatch({ path, params: o.params ?? {}, method, query: o.query ?? {}, headers: {}, body: o.body ?? null, ...(operator !== null ? { operator } : {}) }, ctx);
  };
  return { call, sent, audits };
}

export const errOf = (r: { body?: unknown }): { code: string; message: string; context?: Record<string, unknown> } =>
  (r.body as { error: { code: string; message: string; context?: Record<string, unknown> } }).error;
