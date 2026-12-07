/**
 * How a request reaches the vendor: one `k9o.credentials.send` on the role the install's operator bound.
 *
 * The role is bound by origin, so a request names a path and never a url or a host. The platform adds the bound
 * credential and sends to the bound origin; this extension holds no credential and sets no credential header.
 */
import type { AuthenticatedSender } from "./outbound.ts";

export type SendRequest = { method: string; path: string; headers?: Record<string, string>; body?: string };
export type SendResult = { status: number; headers: Record<string, string>; body: Uint8Array };

/** The runtime's `k9o.credentials` namespace, as far as this extension uses it. */
export type CredentialsClient = { send(role: string, request: SendRequest): Promise<SendResult> };

const USER_AGENT = "kilimanjaro-extension";

export function brokerSender(credentials: CredentialsClient): AuthenticatedSender {
  return {
    async send(role, request) {
      const headers: Record<string, string> = { "user-agent": USER_AGENT };
      for (const [k, v] of Object.entries(request.headers ?? {})) headers[k.toLowerCase()] = v;
      const res = await credentials.send(role, {
        method: request.method,
        path: request.url,
        headers,
        ...(request.body !== undefined ? { body: request.body } : {}),
      });
      return { status: res.status, headers: res.headers, body: new TextDecoder().decode(res.body) };
    },
  };
}
