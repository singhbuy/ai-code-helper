import * as vscode from "vscode";
import { z } from "zod";
import { AiProvider, UserFacingError, jsonInstructions, withJsonRetry } from "./base";

interface OllamaChatResponse {
  message?: { content?: string };
  error?: string;
}

/** A local model served by Ollama (https://ollama.com). Code never leaves the machine. */
export class OllamaProvider implements AiProvider {
  readonly label = "Ollama (local)";

  async structured<T extends z.ZodType>(
    system: string,
    user: string,
    schema: T,
    token?: vscode.CancellationToken,
  ): Promise<z.infer<T>> {
    const cfg = vscode.workspace.getConfiguration("aiCodeHelper");
    const baseUrl = cfg.get<string>("ollamaUrl", "http://localhost:11434").replace(/\/+$/, "");
    const model = cfg.get<string>("ollamaModel", "qwen2.5-coder:7b");

    const controller = new AbortController();
    const sub = token?.onCancellationRequested(() => controller.abort());

    try {
      return await withJsonRetry(schema, async (retryNote) => {
        const messages = [
          { role: "system", content: `${system}\n\n${jsonInstructions(schema)}` },
          { role: "user", content: user },
        ];
        if (retryNote) {
          messages.push({ role: "user", content: retryNote });
        }

        let res: Response;
        try {
          res = await fetch(`${baseUrl}/api/chat`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              model,
              messages,
              stream: false,
              // Ollama constrains the output to this schema.
              format: z.toJSONSchema(schema),
              // The default context window is too small for whole files.
              options: { temperature: 0, num_ctx: 32768 },
            }),
            signal: controller.signal,
          });
        } catch (err) {
          if (controller.signal.aborted) {
            throw new UserFacingError("Cancelled.");
          }
          throw new UserFacingError(`Could not reach Ollama at ${baseUrl}. Is it running? Start it with “ollama serve”.`);
        }

        const body = (await res.json().catch(() => ({}))) as OllamaChatResponse;
        if (res.status === 404) {
          throw new UserFacingError(`Ollama model “${model}” is not installed. Run “ollama pull ${model}”.`);
        }
        if (!res.ok) {
          throw new UserFacingError(`Ollama error ${res.status}: ${body.error ?? res.statusText}`);
        }
        return body.message?.content ?? "";
      });
    } finally {
      sub?.dispose();
    }
  }
}
