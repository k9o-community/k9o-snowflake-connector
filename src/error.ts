/**
 * ExtensionError: typed error envelope. Extension-emitted errors carry a
 * typed `SNOWFLAKE_*` code. Gateway-substrate errors use the `K9O_*` prefix
 * (this extension does not emit those).
 */

export class ExtensionError extends Error {
  constructor(
    public readonly code: string,
    message?: string,
    public readonly details?: Record<string, unknown>,
  ) {
    super(message ?? code);
    this.name = "ExtensionError";
  }
}

/** SNOWFLAKE_* codes emitted by this package. */
export const SnowflakeErrorCode = {
  VALIDATION_ERROR: "SNOWFLAKE_VALIDATION_ERROR",
  AUTH_FAILED: "SNOWFLAKE_AUTH_FAILED",
  NOT_FOUND: "SNOWFLAKE_NOT_FOUND",
  RATE_LIMITED: "SNOWFLAKE_RATE_LIMITED",
  API_ERROR: "SNOWFLAKE_API_ERROR",
} as const;
