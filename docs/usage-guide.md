# Snowflake usage guide

## Bind the credential

1. Install the extension.
2. In the install's credential settings, bind `snowflake-api`: the account origin, `https://<account-identifier>.snowflakecomputing.com`, optionally with the path prefix `/api/v2/`.
3. Enter the credential: a bearer token: a programmatic access token or an OAuth access token.

A path prefix narrows the calls the binding admits; a call outside it is refused with `K9O_ACCESS_DENIED`.

## Call it

```ts
import { createClient } from "@k9o/core";

const k9o = createClient({
  apiKey: process.env.K9O_API_KEY,
  orgSlug: "<org-slug>",
  projectSlug: "<project-slug>",
});

const snowflake = k9o.extensions.get("snowflake-connector");
```

### Run a SQL statement

```ts
await snowflake.statements.execute({ body: { context: { warehouse: "<warehouse>", database: "<database>", schema: "<schema>", role: "<role>" }, statement: "SELECT * FROM orders WHERE region = ?", bindings: [{ type: "TEXT", value: "eu" }] } });
```

### Insert rows

```ts
await snowflake.rows.insert({ body: { context: { warehouse: "<warehouse>", database: "<database>", schema: "<schema>", role: "<role>" }, table: "orders", columns: ["id", "region"], rows: [{ id: 1, region: "eu" }] } });
```

### Read a statement

```ts
await snowflake.statements.get({ pathParam: { queryId: "<query-id>" }, query: { partition: 0 } });
```

### Cancel a statement

```ts
await snowflake.statements.cancel({ pathParam: { queryId: "<query-id>" } });
```

## Limits

Statements are submitted asynchronously unless `async` is `false`; read the result with `statements.get`, one `partition` at a time. One call carries at most 512 KiB and lasts at most 30 seconds. A request or an answer is at most 512 KiB, a call lasts at most 30 seconds and redirects are not followed.

## More operations

| Operation | Route | Platform SDK | curl |
|---|---|---|---|
| `rows.insert` | `POST /rows` | see above | [curl](snippets/illustrative/rows-insert.sh) |
| `statements.get` | `GET /statements/{query_id}` | see above | [curl](snippets/illustrative/statements-get.sh) |
| `statements.cancel` | `POST /statements/{query_id}/cancel` | see above | [curl](snippets/illustrative/statements-cancel.sh) |
