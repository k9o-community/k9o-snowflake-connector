# Illustrative: shows the shape of the call. Replace the placeholders for your project.

# Read a statement.
curl -X GET "<gateway-url>/@<project-slug>/extensions/snowflake-connector/api/statements/<query-id>" \
  -H "Authorization: Bearer <operator-token>"
