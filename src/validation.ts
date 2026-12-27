import { z } from "zod";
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

const positiveNumberPattern = /^[1-9]\d*$/;

/** Returns the id in a URL, or `undefined` for other text, such as `1.0`. */
export function parseId(text: string): number | undefined {
  return positiveNumberPattern.test(text) ? Number(text) : undefined;
}

/** A positive whole number in a URL query, where every value is text. */
export const queryNumber = z
  .string()
  .regex(positiveNumberPattern, "Must be a positive whole number")
  .transform(Number);
