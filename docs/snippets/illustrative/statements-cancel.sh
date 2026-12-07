# Illustrative: shows the shape of the call. Replace the placeholders for your project.

# Cancel a statement.
curl -X POST "<gateway-url>/@<project-slug>/extensions/snowflake-connector/api/statements/<query-id>/cancel" \
  -H "Authorization: Bearer <operator-token>"
