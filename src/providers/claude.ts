import * as vscode from "vscode";
import Anthropic from "@anthropic-ai/sdk";
import { betaZodOutputFormat } from "@anthropic-ai/sdk/helpers/beta/zod";
import { z } from "zod";
import { log } from "../util";
import { AiProvider, UserFacingError } from "./base";

const SECRET_KEY = "aiCodeHelper.anthropicApiKey";

type Effort = "low" | "medium" | "high" | "xhigh" | "max";

/**
 * Claude through the Anthropic SDK: owns the API key (SecretStorage),
 * builds the client lazily, and uses native structured outputs.
 */
export class ClaudeProvider implements AiProvider {
  readonly label = "Claude";
  private client?: Anthropic;
  private clientKey?: string;

  constructor(private readonly secrets: vscode.SecretStorage) {}

  async setApiKey(): Promise<boolean> {
    const key = await vscode.window.showInputBox({
      title: "Anthropic API key",
      prompt: "Stored in VS Code's encrypted secret storage.",
      password: true,
      ignoreFocusOut: true,
      validateInput: (v) => (v.trim() ? undefined : "Key cannot be empty"),
    });
    if (!key) {
      return false;
    }
    await this.secrets.store(SECRET_KEY, key.trim());
    vscode.window.showInformationMessage("AI Code Helper: API key saved.");
    return true;
  }

  private async getClient(): Promise<Anthropic> {
    let key = (await this.secrets.get(SECRET_KEY)) ?? process.env.ANTHROPIC_API_KEY;
    if (!key && (await this.setApiKey())) {
      key = await this.secrets.get(SECRET_KEY);
    }
    if (!key) {
      throw new UserFacingError("No Anthropic API key. Run “AI Code Helper: Set Anthropic API Key”, or switch provider.");
    }
    if (!this.client || this.clientKey !== key) {
      this.client = new Anthropic({ apiKey: key });
      this.clientKey = key;
    }
    return this.client;
  }

  /** Streams so that large files never hit the SDK's non-streaming timeout. */
  async structured<T extends z.ZodType>(
    system: string,
    user: string,
    schema: T,
    token?: vscode.CancellationToken,
  ): Promise<z.infer<T>> {
    const cfg = vscode.workspace.getConfiguration("aiCodeHelper");
    const client = await this.getClient();
    const controller = new AbortController();
    const sub = token?.onCancellationRequested(() => controller.abort());

    try {
      const stream = client.beta.messages.stream(
        {
          model: cfg.get<string>("claudeModel", "claude-opus-5-5"),
          max_tokens: 64000,
          system,
          messages: [{ role: "user", content: user }],
          output_config: {
            effort: cfg.get<Effort>("effort", "medium"),
            format: betaZodOutputFormat(schema),
          },
          // Retry on another model if a safety classifier declines the request.
          betas: ["server-side-fallback-2026-07-01"],
          fallbacks: "default",
        },
        { signal: controller.signal },
      );
      const message = await stream.finalMessage();
      log().info(
        `Claude ${message.model}: stop=${message.stop_reason}, input=${message.usage.input_tokens} tokens, output=${message.usage.output_tokens} tokens`,
      );

      if (message.stop_reason === "refusal") {
        throw new UserFacingError("Claude declined this request. The file was not changed.");
      }
      if (message.stop_reason === "max_tokens") {
        throw new UserFacingError("The response was too long. Try a smaller selection.");
      }
      if (message.parsed_output == null) {
        throw new UserFacingError("Claude returned an unexpected response. The file was not changed.");
      }
      return message.parsed_output as z.infer<T>;
    } catch (err) {
      throw toUserFacing(err);
    } finally {
      sub?.dispose();
    }
  }
}

function toUserFacing(err: unknown): Error {
  if (err instanceof UserFacingError) {
    return err;
  }
  if (err instanceof Anthropic.APIUserAbortError) {
    return new UserFacingError("Cancelled.");
  }
  if (err instanceof Anthropic.AuthenticationError) {
    return new UserFacingError("Invalid Anthropic API key. Run “AI Code Helper: Set Anthropic API Key”.");
  }
  if (err instanceof Anthropic.RateLimitError) {
    return new UserFacingError("Rate limited by the Anthropic API. Try again in a moment.");
  }
  if (err instanceof Anthropic.APIConnectionError) {
    return new UserFacingError("Could not reach the Anthropic API. Check your network connection.");
  }
  if (err instanceof Anthropic.APIError) {
    return new UserFacingError(`Anthropic API error ${err.status ?? ""}: ${err.message}`);
  }
  return err instanceof Error ? err : new Error(String(err));
}
