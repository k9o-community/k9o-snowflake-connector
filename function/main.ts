/**
 * Packaged sandbox function: serves the routes of src/routes.ts. Every vendor call is `k9o.credentials.send`.
 *
 * The registry client below is built from an inert boot context and does no I/O; the plugin token is minted per dispatch
 * and arrives on the frame, so each handler call builds its own client from `ctx.client`.
 */
import { createExtensionClient, startInvokeServer, type ExtensionClient } from "@k9o/extension-runtime";
import { emitOutboundCall } from "../src/audit.ts";
import { brokerSender, type CredentialsClient } from "../src/credentials.ts";
import { ROUTES } from "../src/routes.ts";
import { registerRoutes } from "../src/serve.ts";

const EXTENSION_SLUG = "snowflake-connector";

const registry = createExtensionClient({
  context: { pluginToken: "boot-inert", baseUrl: "http://127.0.0.1:0", projectId: "boot", projectSlug: "boot" },
});

registerRoutes(registry.bff, ROUTES, (ctx) => {
  const client: ExtensionClient = createExtensionClient({ context: { ...ctx.client, extensionSlug: ctx.client.extensionSlug ?? EXTENSION_SLUG } });
  return {
    send: brokerSender((client as unknown as { credentials: CredentialsClient }).credentials),
    audit: (e) => emitOutboundCall(client.audit, e),
  };
});

startInvokeServer(registry.functions, {
  bff: registry.bff,
  hooks: registry.hooks,
  webhookIngress: registry.webhookIngress,
});
