import * as vscode from "vscode";
import { AiClient } from "./ai";
import { commentCode } from "./comment";
import { formatFile, nativeFormatEdits } from "./format";
import { Linter } from "./lint";
import { registerReview } from "./review";
import { config, languageEnabled } from "./util";

export function activate(context: vscode.ExtensionContext): void {
  const ai = new AiClient(context.secrets);
  const linter = new Linter(ai);
  registerReview(context);

  const withEditor = (fn: (editor: vscode.TextEditor) => unknown) => () => {
    const editor = vscode.window.activeTextEditor;
    if (!editor) {
      vscode.window.showWarningMessage("AI Code Helper: open a file first.");
      return;
    }
    return fn(editor);
  };

  context.subscriptions.push(
    linter,
    vscode.commands.registerCommand("aiCodeHelper.setApiKey", () => ai.claude.setApiKey()),
    vscode.commands.registerCommand("aiCodeHelper.commentCode", withEditor((e) => commentCode(e, ai))),
    vscode.commands.registerCommand("aiCodeHelper.lintFile", withEditor((e) => linter.lintWithProgress(e.document))),
    vscode.commands.registerCommand("aiCodeHelper.formatFile", withEditor((e) => formatFile(e, ai))),
    vscode.commands.registerCommand("aiCodeHelper.fixAll", withEditor((e) => linter.fixAll(e.document))),
    vscode.commands.registerCommand("aiCodeHelper.clearDiagnostics", () => linter.clearAll()),
    vscode.commands.registerCommand("aiCodeHelper.selectProvider", () => ai.pickProvider()),

    vscode.languages.registerCodeActionsProvider({ scheme: "file" }, linter, {
      providedCodeActionKinds: Linter.providedCodeActionKinds,
    }),

    // Native formatter only: AI formatting never runs on save.
    vscode.workspace.onWillSaveTextDocument((e) => {
      if (config().get<boolean>("formatOnSave", false) && languageEnabled(e.document)) {
        e.waitUntil(nativeFormatEdits(e.document).then((edits) => edits ?? []));
      }
    }),
    vscode.workspace.onDidSaveTextDocument((doc) => {
      if (config().get<boolean>("lintOnSave", false) && languageEnabled(doc)) {
        void linter.lintOnSave(doc);
      }
    }),
    vscode.workspace.onDidChangeTextDocument((e) => linter.onDidChange(e)),
    vscode.workspace.onDidCloseTextDocument((doc) => linter.forget(doc)),
  );
}

export function deactivate(): void {}
