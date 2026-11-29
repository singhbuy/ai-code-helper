import * as vscode from "vscode";
import { z } from "zod";

/** An error whose message is safe and useful to show the user as-is. */
export class UserFacingError extends Error {}

/** One backend that can answer a prompt with JSON matching a schema. */
export interface AiProvider {
  readonly label: string;
  structured<T extends z.ZodType>(
    system: string,
    user: string,
    schema: T,
    token?: vscode.CancellationToken,
  ): Promise<z.infer<T>>;
}

/** Schema shared by every command that returns rewritten code. */
export const CodeResult = z.object({
  code: z.string().describe("The complete rewritten code, with no markdown fences."),
});

/** Prompt text telling a model without native schema support what JSON to return. */
export function jsonInstructions(schema: z.ZodType): string {
  return [
    "Respond with ONLY a JSON object, no prose and no markdown fences.",
    "It must match this JSON Schema:",
    JSON.stringify(z.toJSONSchema(schema)),
  ].join("\n");
}

/**
 * Calls `send` and validates its text against `schema`, asking once more
 * with the validation error if the first reply is not usable JSON.
 */
export async function withJsonRetry<T extends z.ZodType>(
  schema: T,
  send: (retryNote?: string) => Promise<string>,
): Promise<z.infer<T>> {
  let note: string | undefined;
  for (let attempt = 0; attempt < 2; attempt++) {
    const text = await send(note);
    const result = parseJson(text, schema);
    if (result.ok) {
      return result.value;
    }
    note = `Your previous reply was not valid (${result.error}). Reply again with only the JSON object.`;
  }
  throw new UserFacingError("The model did not return valid JSON. The file was not changed. Try again or pick another model.");
}

function parseJson<T extends z.ZodType>(
  text: string,
  schema: T,
): { ok: true; value: z.infer<T> } | { ok: false; error: string } {
  // Tolerate a fenced block or stray prose around the object.
  const start = text.indexOf("{");
  const end = text.lastIndexOf("}");
  if (start === -1 || end <= start) {
    return { ok: false, error: "no JSON object found" };
  }
  let raw: unknown;
  try {
    raw = JSON.parse(text.slice(start, end + 1));
  } catch (err) {
    return { ok: false, error: `invalid JSON: ${(err as Error).message}` };
  }
  const parsed = schema.safeParse(raw);
  return parsed.success
    ? { ok: true, value: parsed.data as z.infer<T> }
    : { ok: false, error: parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; ") };
}
