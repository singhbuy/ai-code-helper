import * as vscode from "vscode";
import { UserFacingError } from "./providers/base";

export function config() {
  return vscode.workspace.getConfiguration("aiCodeHelper");
}

let channel: vscode.LogOutputChannel | undefined;

/** The "AI Code Helper" panel under View → Output. */
export function log(): vscode.LogOutputChannel {
  return (channel ??= vscode.window.createOutputChannel("AI Code Helper", { log: true }));
}

export function fullRange(doc: vscode.TextDocument): vscode.Range {
  return new vscode.Range(0, 0, doc.lineCount, 0);
}

export function checkSize(text: string): void {
  const max = config().get<number>("maxFileSize", 200000);
  if (text.length > max) {
    throw new UserFacingError(
      `File is ${text.length.toLocaleString()} characters; the limit is ${max.toLocaleString()} (aiCodeHelper.maxFileSize).`,
    );
  }
}

/** True when on-save features should run for this document's language. */
export function languageEnabled(doc: vscode.TextDocument): boolean {
  if (doc.uri.scheme !== "file" && doc.uri.scheme !== "untitled") {
    return false;
  }
  const langs = config().get<string[]>("languages", []);
  return langs.length === 0 || langs.includes(doc.languageId);
}

/** Runs `task` behind a cancellable notification and reports failures. */
export async function withProgress<T>(
  title: string,
  task: (token: vscode.CancellationToken) => Promise<T>,
): Promise<T | undefined> {
  try {
    return await vscode.window.withProgress(
      { location: vscode.ProgressLocation.Notification, title, cancellable: true },
      (_progress, token) => task(token),
    );
  } catch (err) {
    reportError(err);
    return undefined;
  }
}

export function reportError(err: unknown): void {
  const msg = err instanceof Error ? err.message : String(err);
  log().error(err instanceof Error ? (err.stack ?? msg) : msg);
  if (msg !== "Cancelled.") {
    vscode.window.showErrorMessage(`AI Code Helper: ${msg}`);
  }
}

/** Replaces `range` with `code`, refusing if the document moved on meanwhile. */
export async function applyIfUnchanged(
  doc: vscode.TextDocument,
  version: number,
  range: vscode.Range,
  code: string,
): Promise<boolean> {
  if (doc.version !== version) {
    vscode.window.showWarningMessage("AI Code Helper: the file changed while the AI was working, so nothing was applied.");
    return false;
  }
  const edit = new vscode.WorkspaceEdit();
  edit.replace(doc.uri, range, code);
  return vscode.workspace.applyEdit(edit);
}
