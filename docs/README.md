# Snowflake connector

Runs parameterised SQL on Snowflake and inserts rows with bind variables. The operator binds the account and the token; the platform sends each call and the extension never holds it.

## How it works

Each route is one Snowflake request that Kilimanjaro sends for the extension. The operator binds the `snowflake-api` role at install: the origin (the account origin, `https://<account-identifier>.snowflakecomputing.com`, optionally with the path prefix `/api/v2/`) and the credential, a bearer token: a programmatic access token or an OAuth access token. The extension names only a path; it never sees, stores or sets the credential. Every route needs a signed-in operator with the project role PROJECT_ADMIN, and each call writes one audit event (`extensions.snowflake-connector.outbound_call`) holding the operation, the outcome and a byte count.

The request carries `Authorization: Bearer <token>` and no token-type header, so Snowflake identifies the token's type itself.

## Routes

| Method and path | SDK | Does |
| --- | --- | --- |
| `POST /execute` | `statements.execute` | Run a SQL statement |
| `POST /rows` | `rows.insert` | Insert rows |
| `GET /statements/:query_id` | `statements.get` | Read a statement |
| `POST /statements/:query_id/cancel` | `statements.cancel` | Cancel a statement |

Statements are submitted asynchronously unless `async` is `false`; read the result with `statements.get`, one `partition` at a time. One call carries at most 512 KiB and lasts at most 30 seconds.

## More

- [Usage guide](./usage-guide.md)
- [API reference](./api-reference.md)
