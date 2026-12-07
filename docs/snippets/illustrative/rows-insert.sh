# Illustrative: shows the shape of the call. Replace the placeholders for your project.

# Insert rows.
curl -X POST "<gateway-url>/@<project-slug>/extensions/snowflake-connector/api/rows" \
  -H "Authorization: Bearer <operator-token>" \
  -H "Content-Type: application/json" \
  -d '{
  "context": {},
  "table": "<table>",
  "columns": [
    "<column>"
  ],
  "rows": [
    "<row>"
  ]
}'
