import * as vscode from "vscode";
import { AiClient } from "./ai";
import { CodeResult } from "./providers/base";
import { applyChecked } from "./review";
import { checkSize, config, fullRange, withProgress } from "./util";

function formattingOptions(doc: vscode.TextDocument): vscode.FormattingOptions {
  const editor = vscode.window.visibleTextEditors.find((e) => e.document === doc);
  const editorCfg = vscode.workspace.getConfiguration("editor", doc);
  return {
    tabSize: Number(editor?.options.tabSize ?? editorCfg.get<number>("tabSize", 4)),
    insertSpaces: Boolean(editor?.options.insertSpaces ?? editorCfg.get<boolean>("insertSpaces", true)),
  };
}

/** Edits from whichever formatter extension is registered for the language. */
export async function nativeFormatEdits(doc: vscode.TextDocument): Promise<vscode.TextEdit[] | undefined> {
  return vscode.commands.executeCommand<vscode.TextEdit[] | undefined>(
    "vscode.executeFormatDocumentProvider",
    doc.uri,
    formattingOptions(doc),
  );
}

export async function formatFile(editor: vscode.TextEditor, ai: AiClient): Promise<void> {
  const doc = editor.document;
  const edits = await nativeFormatEdits(doc);
  if (edits && edits.length > 0) {
    const we = new vscode.WorkspaceEdit();
    we.set(doc.uri, edits);
    await vscode.workspace.applyEdit(we);
    vscode.window.setStatusBarMessage("AI Code Helper: formatted with your installed formatter", 3000);
    return;
  }
  if (!config().get<boolean>("aiFormatFallback", true)) {
    vscode.window.showInformationMessage("AI Code Helper: no formatter changes for this file.");
    return;
  }

  // VS Code reports "no formatter" and "already formatted" the same way, so ask.
  const choice = await vscode.window.showInformationMessage(
    `No formatter changes for ${doc.languageId}. Format with ${ai.label} instead?`,
    "Format with AI",
  );
  if (choice !== "Format with AI") {
    return;
  }

  const opts = formattingOptions(doc);
  const indent = opts.insertSpaces ? `${opts.tabSize} spaces` : "tabs";
  const system = [
    `You are a ${doc.languageId} code formatter.`,
    `Reformat the code to the language's most common style guide, indenting with ${indent}.`,
    "Change only whitespace, line breaks, and layout. Never change identifiers, literals, comments' wording, order, or logic.",
  ].join("\n");

  const version = doc.version;
  const range = fullRange(doc);
  const text = doc.getText();

  await withProgress(`AI Code Helper: formatting with ${ai.label}…`, async (token) => {
    checkSize(text);
    const result = await ai.structured(system, text, CodeResult, token);
    if (!token.isCancellationRequested) {
      await applyChecked(doc, version, range, text, result.code, "whitespace");
    }
  });
}
