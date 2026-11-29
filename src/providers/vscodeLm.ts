import * as vscode from "vscode";
import { z } from "zod";
import { AiProvider, UserFacingError, jsonInstructions, withJsonRetry } from "./base";

/**
 * Whatever chat model another installed extension (such as GitHub Copilot)
 * exposes through VS Code's Language Model API. No API key of our own.
 */
export class VsCodeLmProvider implements AiProvider {
  readonly label = "VS Code built-in model";

  private async pickModel(): Promise<vscode.LanguageModelChat> {
    const wanted = vscode.workspace.getConfiguration("aiCodeHelper").get<string>("vscodeModel", "").trim();
    const models = await vscode.lm.selectChatModels();
    if (models.length === 0) {
      throw new UserFacingError(
        "No VS Code language model is available. Install and sign in to a chat extension such as GitHub Copilot, or switch provider.",
      );
    }
    if (!wanted) {
      return models[0];
    }
    const match = models.find((m) => m.id === wanted || m.family === wanted || m.name === wanted);
    if (!match) {
      const names = models.map((m) => m.family).join(", ");
      throw new UserFacingError(`Model “${wanted}” not found. Available: ${names}. Fix aiCodeHelper.vscodeModel.`);
    }
    return match;
  }

  async structured<T extends z.ZodType>(
    system: string,
    user: string,
    schema: T,
    token?: vscode.CancellationToken,
  ): Promise<z.infer<T>> {
    const model = await this.pickModel();
    const cancel = token ?? new vscode.CancellationTokenSource().token;

    return withJsonRetry(schema, async (retryNote) => {
      // The API has no system role, so instructions lead the first user message.
      const messages = [vscode.LanguageModelChatMessage.User(`${system}\n\n${jsonInstructions(schema)}`)];
      messages.push(vscode.LanguageModelChatMessage.User(user));
      if (retryNote) {
        messages.push(vscode.LanguageModelChatMessage.User(retryNote));
      }
      try {
        const response = await model.sendRequest(
          messages,
          { justification: "AI Code Helper uses a language model to comment, lint and format your code." },
          cancel,
        );
        let text = "";
        for await (const chunk of response.text) {
          text += chunk;
        }
        return text;
      } catch (err) {
        if (cancel.isCancellationRequested) {
          throw new UserFacingError("Cancelled.");
        }
        if (err instanceof vscode.LanguageModelError) {
          if (err.code === vscode.LanguageModelError.NoPermissions.name) {
            throw new UserFacingError("Permission to use the language model was not granted. Run a command manually once to approve it.");
          }
          if (err.code === vscode.LanguageModelError.Blocked.name) {
            throw new UserFacingError("The language model request was blocked (quota or policy). Try again later.");
          }
          throw new UserFacingError(`Language model error: ${err.message}`);
        }
        throw err;
      }
    });
  }
}
