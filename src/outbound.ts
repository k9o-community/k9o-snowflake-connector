/**
 * The sender types of the Snowflake SQL API calls (query.ts).
 *
 * Each operation builds a path-relative request and hands it to an `AuthenticatedSender` (credentials.ts), which is
 * one `k9o.credentials.send` on the role. The operator binds the origin and the credential; the platform attaches the
 * credential and sends. Nothing here reads, builds or sets a credential or a host. No vendor body is passed on.
 */

/** Credential role name the install descriptor binds for Snowflake API calls. */
export const SNOWFLAKE_API_ROLE = "snowflake-api";

export type SenderRequest = {
  method: string;
  /**
   * Path-relative request target (e.g. `/api/v2/statements`). The destination
   * host is bound by the install; a sender must ignore any host.
   */
  url: string;
  headers?: Record<string, string>;
  body?: string;
};

export type SenderResponse = {
  status: number;
  headers: Record<string, string>;
  body: string;
};

/** Mirrors the oracle verb `authenticated_send(role, request)`. */
export interface AuthenticatedSender {
  send(role: string, request: SenderRequest): Promise<SenderResponse>;
}
