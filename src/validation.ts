import type { z } from "zod";
import { HttpError } from "./errors.ts";

/** Describes every problem in one line, such as `name: Invalid input`. */
function describeIssues(error: z.ZodError) {
  return error.issues
    .map(({ path, message }) =>
      path.length > 0 ? `${path.join(".")}: ${message}` : message,
    )
    .join("; ");
}

/** Returns the validated input or throws a `400` error that names the problems. */
export function parseInput<T>(schema: z.ZodType<T>, input: unknown): T {
  const result = schema.safeParse(input);
  if (!result.success) {
    throw new HttpError(400, "BAD_REQUEST", describeIssues(result.error));
  }
  return result.data;
}

/** Returns the id in a URL, or `undefined` for other text, such as `1.0`. */
export function parseId(text: string): number | undefined {
  return /^[1-9]\d*$/.test(text) ? Number(text) : undefined;
}
