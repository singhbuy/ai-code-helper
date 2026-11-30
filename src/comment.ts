import * as vscode from "vscode";
import { AiClient } from "./ai";
import { CodeResult } from "./providers/base";
import { applyChecked } from "./review";
import { checkSize, config, fullRange, withProgress } from "./util";

const STYLES = {
  concise:
    "Add a doc comment to every function, method, class and exported symbol that lacks one, and a short inline comment only where the logic is non-obvious.",
  detailed:
    "Add a doc comment to every function, method, class and exported symbol (parameters, return value, errors thrown), and an inline comment explaining each significant block.",
};

function systemPrompt(languageId: string, style: keyof typeof STYLES): string {
  return [
    `You are an expert ${languageId} engineer who writes clear, accurate code comments.`,
    "You receive source code and return the same code with comments added or improved.",
    "",
    "Hard rules:",
    "- Change ONLY comments. Every non-comment character (identifiers, strings, operators, order, blank lines, indentation) must be byte-identical to the input.",
    "- Use the idiomatic doc comment format for the language (JSDoc/TSDoc, Python docstrings, Javadoc, Rust ///, Go doc comments, XML docs in C#, and so on).",
    "- Keep existing comments that are accurate; fix ones that are wrong or stale.",
    "- Explain why and intent, not a restatement of the code. No filler such as “This function…” when the name already says it.",
    "- The input may be a fragment; do not complete or wrap it.",
    "",
    STYLES[style],
  ].join("\n");
}

export async function commentCode(editor: vscode.TextEditor, ai: AiClient): Promise<void> {
  const doc = editor.document;
  const sel = editor.selection;
  // Widen a selection to whole lines so comments get the right indentation.
  const range = sel.isEmpty
    ? fullRange(doc)
    : new vscode.Range(sel.start.line, 0, sel.end.line, doc.lineAt(sel.end.line).text.length);
  const text = doc.getText(range);
  if (!text.trim()) {
    return;
  }

  const version = doc.version;
  const style = config().get<keyof typeof STYLES>("commentStyle", "concise");
  const scope = sel.isEmpty ? "file" : "selection";

  await withProgress(`AI Code Helper: commenting ${scope}…`, async (token) => {
    checkSize(text);
    const result = await ai.structured(systemPrompt(doc.languageId, style), text, CodeResult, token);
    if (token.isCancellationRequested) {
      return;
    }
    await applyChecked(doc, version, range, text, result.code, "comments");
  });
}
