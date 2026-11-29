import * as vscode from "vscode";
import { createHash } from "crypto";
import { z } from "zod";
import { AiClient } from "./ai";
import { checkSize, config, log, reportError, withProgress } from "./util";

const SOURCE = "AI Code Helper";

const LintResult = z.object({
  findings: z.array(
    z.object({
      startLine: z.number().int().describe("1-based first line of the issue"),
      endLine: z.number().int().describe("1-based last line of the issue (inclusive)"),
      severity: z.enum(["error", "warning", "info", "hint"]),
      category: z.enum(["bug", "security", "performance", "error-handling", "readability", "best-practice"]),
      message: z.string().describe("One or two sentences: what is wrong and why it matters"),
      fix: z
        .string()
        .nullable()
        .describe("Replacement for the whole of lines startLine..endLine, without line-number prefixes; null if no safe fix"),
    }),
  ),
});

type Finding = z.infer<typeof LintResult>["findings"][number];

const SYSTEM = [
  "You are a senior code reviewer acting as a linter.",
  "Each input line is prefixed with its 1-based line number and '| '. Report line numbers from those prefixes.",
  "Review the whole file and report EVERY distinct problem you find, one finding per problem. Do not stop after the first; a file often has several.",
  "Look for: bugs, unhandled edge cases (empty input, null/undefined, off-by-one, division by zero), security issues, performance traps, swallowed or missing error handling, misleading names, and clear best-practice violations.",
  "Existing comments that point out a problem do not make it acceptable; report it anyway.",
  "Do NOT report formatting or whitespace issues (a formatter handles those) or matters of taste.",
  "Severity: error = will misbehave; warning = likely to misbehave or unsafe; info = worth improving; hint = minor.",
  "Give a fix only when it is safe and self-contained; it replaces the reported lines exactly, with their indentation.",
  "Only if the code truly has no problems, return an empty list; never report something that is not actually a problem.",
].join("\n");

const SEVERITY: Record<Finding["severity"], vscode.DiagnosticSeverity> = {
  error: vscode.DiagnosticSeverity.Error,
  warning: vscode.DiagnosticSeverity.Warning,
  info: vscode.DiagnosticSeverity.Information,
  hint: vscode.DiagnosticSeverity.Hint,
};

interface Entry {
  diagnostic: vscode.Diagnostic;
  fix: string | null;
}

/** Runs AI lint passes and keeps their results in the Problems panel. */
export class Linter implements vscode.CodeActionProvider {
  static readonly providedCodeActionKinds = [vscode.CodeActionKind.QuickFix];

  private readonly collection = vscode.languages.createDiagnosticCollection("aiCodeHelper");
  private readonly entries = new Map<string, Entry[]>();
  private readonly lastHash = new Map<string, string>();
  private readonly running = new Map<string, vscode.CancellationTokenSource>();

  constructor(private readonly ai: AiClient) {}

  /** Manual command: always runs, with a cancellable notification, then offers or applies fixes. */
  async lintWithProgress(doc: vscode.TextDocument): Promise<void> {
    const count = await withProgress("AI Code Helper: linting…", (token) => this.lint(doc, token));
    if (count === undefined) {
      return;
    }
    const fixes = fixable(this.entries.get(doc.uri.toString()) ?? []).length;
    const summary = `${count} issue${count === 1 ? "" : "s"}, ${fixes} fixable`;
    const mode = config().get<"ask" | "always" | "never">("fixOnLint", "ask");

    if (fixes === 0 || mode === "never") {
      vscode.window.setStatusBarMessage(`AI Code Helper: ${count === 0 ? "no issues found" : summary}`, 5000);
      return;
    }
    if (mode === "always") {
      const applied = await this.fixAll(doc);
      vscode.window.setStatusBarMessage(`AI Code Helper: ${summary}, ${applied} fixed (Cmd+Z to undo)`, 5000);
      return;
    }
    const choice = await vscode.window.showInformationMessage(`AI Code Helper: ${summary}.`, "Fix All", "Review");
    if (choice === "Fix All") {
      const applied = await this.fixAll(doc);
      vscode.window.setStatusBarMessage(`AI Code Helper: ${applied} fixed (Cmd+Z to undo)`, 5000);
    } else if (choice === "Review") {
      await vscode.commands.executeCommand("workbench.actions.view.problems");
    }
  }

  /** On-save: quiet, and skipped when the content is unchanged since the last run. */
  async lintOnSave(doc: vscode.TextDocument): Promise<void> {
    if (this.lastHash.get(doc.uri.toString()) === hash(doc.getText())) {
      return;
    }
    try {
      await vscode.window.withProgress(
        { location: vscode.ProgressLocation.Window, title: "AI lint" },
        () => this.lint(doc),
      );
    } catch (err) {
      reportError(err);
    }
  }

  private async lint(doc: vscode.TextDocument, outer?: vscode.CancellationToken): Promise<number | undefined> {
    const key = doc.uri.toString();
    const text = doc.getText();
    checkSize(text);

    // One run per file: a newer run cancels the older one.
    this.running.get(key)?.cancel();
    const cts = new vscode.CancellationTokenSource();
    this.running.set(key, cts);
    const sub = outer?.onCancellationRequested(() => cts.cancel());

    try {
      const version = doc.version;
      const numbered = text
        .split(/\r?\n/)
        .map((line, i) => `${i + 1}| ${line}`)
        .join("\n");
      const file = vscode.workspace.asRelativePath(doc.uri);
      const started = Date.now();
      log().info(`Lint ${file} (${doc.lineCount} lines) with ${this.ai.label}`);
      const result = await this.ai.structured(
        SYSTEM,
        `Language: ${doc.languageId}\nFile: ${file}\n\n${numbered}`,
        LintResult,
        cts.token,
      );
      if (cts.token.isCancellationRequested || doc.version !== version) {
        log().info(`Lint ${file}: discarded (cancelled or file edited meanwhile)`);
        return undefined;
      }
      this.lastHash.set(key, hash(text));
      const entries = result.findings.map((f) => toEntry(doc, f)).filter((e): e is Entry => e !== undefined);
      this.set(doc.uri, entries);
      log().info(
        `Lint ${file}: ${result.findings.length} finding(s) returned, ${entries.length} shown, ${((Date.now() - started) / 1000).toFixed(1)}s`,
      );
      for (const f of result.findings) {
        log().info(`  line ${f.startLine}-${f.endLine} ${f.severity}/${f.category}: ${f.message}`);
      }
      return result.findings.length;
    } finally {
      sub?.dispose();
      if (this.running.get(key) === cts) {
        this.running.delete(key);
      }
      cts.dispose();
    }
  }

  private set(uri: vscode.Uri, entries: Entry[]): void {
    this.entries.set(uri.toString(), entries);
    this.collection.set(uri, entries.map((e) => e.diagnostic));
  }

  /** Moves findings below an edit by the number of lines it added or removed; drops ones it touched. */
  onDidChange(e: vscode.TextDocumentChangeEvent): void {
    const key = e.document.uri.toString();
    let entries = this.entries.get(key);
    if (!entries?.length || e.contentChanges.length === 0) {
      return;
    }
    const before = entries.length;
    for (const change of e.contentChanges) {
      const delta = (change.text.match(/\n/g)?.length ?? 0) - (change.range.end.line - change.range.start.line);
      entries = entries.flatMap((entry) => {
        const r = entry.diagnostic.range;
        if (r.end.line < change.range.start.line) {
          return [entry];
        }
        if (r.start.line > change.range.end.line) {
          if (delta !== 0) {
            entry.diagnostic.range = new vscode.Range(r.start.translate(delta), r.end.translate(delta));
          }
          return [entry];
        }
        return [];
      });
    }
    // A dropped finding must be re-found on the next save, even if the text ends up identical.
    if (entries.length < before) {
      this.lastHash.delete(key);
    }
    this.set(e.document.uri, entries);
  }

  forget(doc: vscode.TextDocument): void {
    const key = doc.uri.toString();
    this.running.get(key)?.cancel();
    this.entries.delete(key);
    this.lastHash.delete(key);
    this.collection.delete(doc.uri);
  }

  clearAll(): void {
    this.entries.clear();
    this.lastHash.clear();
    this.collection.clear();
  }

  provideCodeActions(doc: vscode.TextDocument, range: vscode.Range | vscode.Selection): vscode.CodeAction[] {
    const entries = this.entries.get(doc.uri.toString()) ?? [];
    const actions = entries
      .filter((e) => e.fix !== null && e.diagnostic.range.intersection(range) !== undefined)
      .map((e) => {
        const action = new vscode.CodeAction(`AI fix: ${e.diagnostic.message}`, vscode.CodeActionKind.QuickFix);
        action.diagnostics = [e.diagnostic];
        action.isPreferred = true;
        action.edit = new vscode.WorkspaceEdit();
        action.edit.replace(doc.uri, lineRange(doc, e.diagnostic.range), e.fix!);
        return action;
      });
    const all = fixable(entries);
    if (actions.length > 0 && all.length > 1) {
      const action = new vscode.CodeAction(`AI fix all (${all.length})`, vscode.CodeActionKind.QuickFix);
      action.edit = this.fixAllEdit(doc, all);
      actions.push(action);
    }
    return actions;
  }

  /** Applies every stored fix for the document as one undoable edit. Returns how many were applied. */
  async fixAll(doc: vscode.TextDocument): Promise<number> {
    const all = fixable(this.entries.get(doc.uri.toString()) ?? []);
    if (all.length === 0) {
      return 0;
    }
    const applied = await vscode.workspace.applyEdit(this.fixAllEdit(doc, all));
    log().info(`Fix all ${vscode.workspace.asRelativePath(doc.uri)}: ${applied ? all.length : 0} fix(es) applied`);
    return applied ? all.length : 0;
  }

  private fixAllEdit(doc: vscode.TextDocument, all: Entry[]): vscode.WorkspaceEdit {
    const edit = new vscode.WorkspaceEdit();
    for (const e of all) {
      edit.replace(doc.uri, lineRange(doc, e.diagnostic.range), e.fix!);
    }
    return edit;
  }

  dispose(): void {
    this.running.forEach((c) => c.cancel());
    this.collection.dispose();
  }
}

function toEntry(doc: vscode.TextDocument, f: Finding): Entry | undefined {
  const last = doc.lineCount - 1;
  const start = Math.min(Math.max(f.startLine - 1, 0), last);
  const end = Math.min(Math.max(f.endLine - 1, start), last);
  if (f.startLine < 1 || f.startLine - 1 > last) {
    return undefined;
  }
  const startLine = doc.lineAt(start);
  const range = new vscode.Range(start, startLine.firstNonWhitespaceCharacterIndex, end, doc.lineAt(end).text.length);
  const diagnostic = new vscode.Diagnostic(range, f.message, SEVERITY[f.severity]);
  diagnostic.source = SOURCE;
  diagnostic.code = f.category;
  return { diagnostic, fix: f.fix };
}

/** The whole lines a finding covers, which is what its fix replaces. */
function lineRange(doc: vscode.TextDocument, r: vscode.Range): vscode.Range {
  return new vscode.Range(r.start.line, 0, r.end.line, doc.lineAt(r.end.line).text.length);
}

/** Findings with a fix, in line order, skipping any that overlap an earlier one. */
function fixable(entries: Entry[]): Entry[] {
  const sorted = entries.filter((e) => e.fix !== null).sort((a, b) => a.diagnostic.range.start.line - b.diagnostic.range.start.line);
  const out: Entry[] = [];
  for (const e of sorted) {
    const prev = out.at(-1);
    if (!prev || e.diagnostic.range.start.line > prev.diagnostic.range.end.line) {
      out.push(e);
    }
  }
  return out;
}

function hash(text: string): string {
  return createHash("sha256").update(text).digest("hex");
}
