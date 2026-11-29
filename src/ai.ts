import * as vscode from "vscode";
import { z } from "zod";
import { AiProvider } from "./providers/base";
import { ClaudeProvider } from "./providers/claude";
import { OllamaProvider } from "./providers/ollama";
import { VsCodeLmProvider } from "./providers/vscodeLm";

export type ProviderId = "claude" | "vscode" | "ollama";

/** Routes each request to the provider chosen in `aiCodeHelper.provider`. */
export class AiClient implements AiProvider {
  readonly claude: ClaudeProvider;
  private readonly providers: Record<ProviderId, AiProvider>;

  constructor(secrets: vscode.SecretStorage) {
    this.claude = new ClaudeProvider(secrets);
    this.providers = {
      claude: this.claude,
      vscode: new VsCodeLmProvider(),
      ollama: new OllamaProvider(),
    };
  }

  private get current(): AiProvider {
    const id = vscode.workspace.getConfiguration("aiCodeHelper").get<ProviderId>("provider", "claude");
    return this.providers[id] ?? this.claude;
  }

  get label(): string {
    return this.current.label;
  }

  structured<T extends z.ZodType>(
    system: string,
    user: string,
    schema: T,
    token?: vscode.CancellationToken,
  ): Promise<z.infer<T>> {
    return this.current.structured(system, user, schema, token);
  }

  async pickProvider(): Promise<void> {
    const items: (vscode.QuickPickItem & { id: ProviderId })[] = [
      { id: "claude", label: "Claude", description: "Anthropic API key, best quality" },
      { id: "vscode", label: "VS Code built-in", description: "Uses an installed chat extension such as GitHub Copilot" },
      { id: "ollama", label: "Ollama (local)", description: "Free and private; needs Ollama running" },
    ];
    const pick = await vscode.window.showQuickPick(items, { title: "AI Code Helper: choose AI provider" });
    if (pick) {
      await vscode.workspace
        .getConfiguration("aiCodeHelper")
        .update("provider", pick.id, vscode.ConfigurationTarget.Global);
      vscode.window.showInformationMessage(`AI Code Helper: now using ${pick.label}.`);
    }
  }
}
