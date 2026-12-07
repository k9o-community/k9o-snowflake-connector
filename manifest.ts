/**
 * k9o-snowflake-connector: Snowflake operations for operators, through the platform's brokered send.
 *
 * The extension holds no Snowflake credential and names no host. The operator binds an exact https origin, an optional path
 * prefix and the secret to the `snowflake-api` role at install; each route is one `credentials.send` of a path on that role.
 * No tables, no settings, no webhooks.
 */

import type { Manifest } from "@k9o/extension-manifest";
import { MANIFEST_VERSION_V2_LAUNCH } from "@k9o/extension-manifest";

export const manifest: Manifest = {
  manifest_version: MANIFEST_VERSION_V2_LAUNCH,
  slug: "snowflake-connector",
  name: "Snowflake",
  version: "1.2.0",
  publisher: { name: "Kilimanjaro", url: "https://kilimanjaro.dev" },
  description: "Runs parameterised SQL on Snowflake and inserts rows with bind variables. The operator binds the account and the token; the platform sends each call and the extension never holds it.",
  requires: [
    {
      role: "snowflake-api",
      shape: "bearer",
      issuer: "operator-endpoint",
      purpose: "The tenant's Snowflake account, such as https://org-account.snowflakecomputing.com",
    },
  ],
  permissions: [
    { domain: "egress", action: "authenticated_send", qualifier: ["snowflake-api"] },
    // One content-free event per call.
    { domain: "audit", action: "write", qualifier: "_self" },
  ],
  external_endpoints: [
    { method: "POST", path: "/execute", auth: "operator-jwt", min_role: "PROJECT_ADMIN", description: "Submits one statement. Values go as positional bind variables (?). One Snowflake call." },
    { method: "POST", path: "/rows", auth: "operator-jwt", min_role: "PROJECT_ADMIN", description: "Inserts a batch with one parameterised INSERT. One Snowflake call." },
    { method: "GET", path: "/statements/:query_id", auth: "operator-jwt", min_role: "PROJECT_ADMIN", description: "Reads the state of a statement, or one partition of its result. One Snowflake call." },
    { method: "POST", path: "/statements/:query_id/cancel", auth: "operator-jwt", min_role: "PROJECT_ADMIN", description: "Asks Snowflake to cancel a running statement. One Snowflake call." },
  ],
  surfaces: {
    console: null,
    runtime_api: { spec: "./openapi.yaml", function: "host" },
    background_logic: {
      runtime_tier: "wasm",
      functions: [{ name: "host", runtime: "bun", tier: "sandbox", entry_point: "function/main.ts", description: "Serves the Snowflake routes; stateless." }],
    },
  },
  attribution: {
    built_by: "kilimanjaro",
  },
  listing: {
    tagline: "Run Snowflake SQL and insert rows.",
    long_description: "**Snowflake for Kilimanjaro.** Runs parameterised SQL on Snowflake and inserts rows with bind variables. The operator binds the account and the token; the platform sends each call and the extension never holds it. Statements are submitted asynchronously unless `async` is `false`; read the result with `statements.get`, one `partition` at a time. One call carries at most 512 KiB and lasts at most 30 seconds. Every route needs the project role PROJECT_ADMIN.",
    categories_secondary: ["analytics", "data-warehouse", "etl"],
    keywords: ["snowflake", "data-warehouse", "analytics", "sql", "etl"],
    documentation_url: "https://github.com/k9o-community/k9o-snowflake-connector/docs/",
  } as Manifest["listing"] & {
    readonly appIconUrl?: string;
    readonly bannerUrl?: string;
    readonly previewUrls?: readonly string[];
  },
};
