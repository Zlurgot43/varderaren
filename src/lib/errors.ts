/**
 * The requested company can't be valued: unknown ticker, unsupported
 * exchange, a fund instead of a stock, figures in another currency than the
 * share price, and so on. The message is written for the end user. Every
 * other error is treated as an upstream failure.
 */
export class NotValuableError extends Error {
  name = "NotValuableError";
}

/** The symbol exists but isn't covered by a data source's free plan; another source may have it. */
export class NotInFreePlanError extends NotValuableError {
  name = "NotInFreePlanError";
}

export function errorMessage(error: unknown, fallback = "okänt fel"): string {
  return error instanceof Error ? error.message : fallback;
}
