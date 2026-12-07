# Snowflake API reference

Base: `<gateway-url>/@<project-slug>/extensions/snowflake-connector/api`. Auth: an operator token with the project role PROJECT_ADMIN.

## statements.execute

`POST /execute`

Submits one statement. Values go as positional bind variables (`?`).

| Body field | Type | Required | Meaning |
| --- | --- | --- | --- |
| `context` | object | yes | `{ warehouse, database, schema, role }` |
| `statement` | string | yes | SQL text |
| `bindings` | array | no | `{ type, value }` in order |
| `async` | boolean | no | Default true |
| `timeout_seconds` | integer | no | Statement timeout |

Answer: `completed`, `query_id`, `code`, `sql_state`, `num_rows`, `columns`, `rows`, `partition_count`.

## rows.insert

`POST /rows`

Inserts a batch with one parameterised INSERT.

| Body field | Type | Required | Meaning |
| --- | --- | --- | --- |
| `context` | object | yes | `{ warehouse, database, schema, role }` |
| `table` | string | yes | Table identifier |
| `columns` | array | yes | Column identifiers |
| `rows` | array | yes | Objects keyed by column |

Answer: `submitted`, `completed`, `query_id`.

## statements.get

`GET /statements/:query_id`

Reads the state of a statement, or one partition of its result.

| Query field | Type | Required | Meaning |
| --- | --- | --- | --- |
| `partition` | integer | no | Result partition |

Answer: `completed`, `query_id`, `code`, `sql_state`, `num_rows`, `columns`, `rows`, `partition_count`.

## statements.cancel

`POST /statements/:query_id/cancel`

Asks Snowflake to cancel a running statement.

Answer: `cancel_requested`.

## Errors

Errors have the form `{ "error": { "code", "message", "context" } }`. No vendor response body is passed on.

| Code | Status | Meaning |
| --- | --- | --- |
| `SNOWFLAKE_VALIDATION_ERROR` | 400 | A field is missing or outside its rule. Nothing was sent. |
| `K9O_ACCESS_DENIED` | 403 | The platform refused the request for the bound credential. |
| `SNOWFLAKE_NOT_FOUND` | 404 | Snowflake has no such resource. |
| `K9O_STATE_CONFLICT` | 409 | Reason `credential_not_bound`: no credential is bound. |
| `SNOWFLAKE_TOO_LARGE` | 413 | The request or the answer is over what one call carries. |
| `K9O_RATE_LIMITED` | 429 | The platform's limit on sends is reached. |
| `SNOWFLAKE_AUTH_FAILED` | 502 | Snowflake refused the bound credential. |
| `SNOWFLAKE_API_ERROR` | 502 | Snowflake answered with an error; `context.status` holds the status. |
| `K9O_UPSTREAM_UNAVAILABLE` | 502 | Snowflake could not be reached. |
| `SNOWFLAKE_RATE_LIMITED` | 503 | Snowflake's rate limit was reached. |
