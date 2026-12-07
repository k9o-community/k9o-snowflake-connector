// Illustrative: shows the shape of the call. Replace the placeholders for your project.
import { createClient } from "@k9o/core";

const k9o = createClient({
  apiKey: process.env.K9O_API_KEY,
  orgSlug: "<org-slug>",
  projectSlug: "<project-slug>",
});

const snowflake = k9o.extensions.get("snowflake-connector");

try {
  console.log(await snowflake.statements.execute({ body: { context: { warehouse: "<warehouse>", database: "<database>", schema: "<schema>", role: "<role>" }, statement: "SELECT * FROM orders WHERE region = ?", bindings: [{ type: "TEXT", value: "eu" }] } }));
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
}
