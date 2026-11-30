import * as vscode from "vscode";
import { CheckMode, sameCode } from "./codeCheck";
import { applyIfUnchanged, config, log } from "./util";

const SCHEME = "ai-code-helper";
const contents = new Map<string, string>();
let counter = 0;

/** Serves read-only documents for the review diff, so closing it never asks to save. */
export function registerReview(context: vscode.ExtensionContext): void {
  context.subscriptions.push(
    vscode.workspace.registerTextDocumentContentProvider(SCHEME, {
      provideTextDocumentContent: (uri) => contents.get(uri.path) ?? "",
    }),
  );
}

const WHAT: Record<CheckMode, string> = {
  comments: "changed code, not just comments",
  whitespace: "changed more than formatting",
};

/**
 * Applies an AI rewrite of `range` if the safety check passes. If the AI
 * changed what it was not allowed to, nothing is applied and the user is
 * offered a diff and an explicit "Apply Anyway". Returns without waiting for
 * that choice, so the calling command (and its progress bar) can finish.
 */
export async function applyChecked(
  doc: vscode.TextDocument,
  version: number,
  range: vscode.Range,
  before: string,
  after: string,
  mode: CheckMode,
): Promise<void> {
  const file = vscode.workspace.asRelativePath(doc.uri);
  const same = config().get<boolean>("verifyChanges", true) ? sameCode(doc.languageId, before, after, mode) : undefined;

  if (same === false) {
    log().warn(`Safety check failed for ${file} (${mode}): the AI ${WHAT[mode]}. Nothing applied.`);
    void offerReview(doc, version, range, before, after, mode);
    return;
  }
  if (same === undefined) {
    log().info(`Safety check skipped for ${file}: not enabled or ${doc.languageId} is not supported.`);
  }
  await applyIfUnchanged(doc, version, range, after);
}

async function offerReview(
  doc: vscode.TextDocument,
  version: number,
  range: vscode.Range,
  before: string,
  after: string,
  mode: CheckMode,
): Promise<void> {
  let choice = await vscode.window.showWarningMessage(
    `AI Code Helper: the AI ${WHAT[mode]}, so nothing was applied.`,
    "Show Diff",
    "Apply Anyway",
  );
  if (choice === "Show Diff") {
    await showDiff(doc, before, after);
    choice = await vscode.window.showWarningMessage("Apply the AI result anyway?", "Apply Anyway");
  }
  if (choice === "Apply Anyway") {
    log().info(`Applied AI result to ${vscode.workspace.asRelativePath(doc.uri)} despite the safety check.`);
    await applyIfUnchanged(doc, version, range, after);
  }
}

async function showDiff(doc: vscode.TextDocument, before: string, after: string): Promise<void> {
  const id = ++counter;
  const ext = doc.uri.path.match(/\.[^./]+$/)?.[0] ?? "";
  const left = vscode.Uri.from({ scheme: SCHEME, path: `/original-${id}${ext}` });
  const right = vscode.Uri.from({ scheme: SCHEME, path: `/ai-result-${id}${ext}` });
  contents.set(left.path, before);
  contents.set(right.path, after);
  const name = doc.uri.path.split("/").pop();
  await vscode.commands.executeCommand("vscode.diff", left, right, `${name}: original ↔ AI result`);
}
