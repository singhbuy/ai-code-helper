import * as assert from "assert";
import * as http from "http";
import * as vscode from "vscode";

/**
 * End-to-end tests in a real VS Code. The AI is a fake Ollama server, so runs
 * are free and deterministic; it answers lint prompts with one known finding
 * and comment prompts with the input plus a header comment.
 */

const BUGGY_LINE = 9; // `return items[items.length];` in test/fixtures/buggy.ts (1-based)
const FIX = "  return items[items.length - 1];";
const AVG_LINE = 26; // `return total / nums.length;`
const AVG_FIX = "  return nums.length ? total / nums.length : 0;";

let server: http.Server;
let calls: { system: string }[] = [];

function fakeReply(system: string, user: string): unknown {
  if (system.includes("linter")) {
    return {
      findings: [
        { startLine: BUGGY_LINE, endLine: BUGGY_LINE, severity: "error", category: "bug", message: "Off-by-one: reads past the end.", fix: FIX },
        { startLine: AVG_LINE, endLine: AVG_LINE, severity: "warning", category: "bug", message: "Divides by zero on empty input.", fix: AVG_FIX },
      ],
    };
  }
  if (user.includes("def sneaky")) {
    // A "comment" result that also changes code: the safety check must catch it.
    return { code: `# Added by the AI\n${user.replace("return 1", "return 2")}` };
  }
  return { code: `# Added by the AI\n${user}` };
}

async function cfg(key: string, value: unknown) {
  await vscode.workspace.getConfiguration("codetidy").update(key, value, vscode.ConfigurationTarget.Global);
}

async function open(name: string): Promise<vscode.TextEditor> {
  const [uri] = await vscode.workspace.findFiles(name);
  const doc = await vscode.workspace.openTextDocument(uri);
  return vscode.window.showTextDocument(doc);
}

function aiDiagnostics(uri: vscode.Uri) {
  return vscode.languages
    .getDiagnostics(uri)
    .filter((d) => d.source === "CodeTidy AI")
    .sort((a, b) => a.range.start.line - b.range.start.line);
}

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

/**
 * Asks VS Code for code actions, retrying if it cancels the request. That
 * happens when an earlier edit or undo is still being processed (seen on CI).
 */
async function codeActions(uri: vscode.Uri, range: vscode.Range): Promise<vscode.CodeAction[]> {
  for (let attempt = 1; ; attempt++) {
    try {
      return await vscode.commands.executeCommand<vscode.CodeAction[]>("vscode.executeCodeActionProvider", uri, range);
    } catch (err) {
      if (attempt >= 5 || !(err instanceof Error) || !/cancel/i.test(err.message)) {
        throw err;
      }
      await wait(200);
    }
  }
}

async function until(check: () => boolean, ms = 5000) {
  for (let t = 0; t < ms && !check(); t += 50) {
    await wait(50);
  }
}

suite();

function suite() {
  describe("CodeTidy AI", () => {
    before(async () => {
      server = http
        .createServer((req, res) => {
          let body = "";
          req.on("data", (c) => (body += c));
          req.on("end", () => {
            const { messages } = JSON.parse(body);
            calls.push({ system: messages[0].content });
            res.end(JSON.stringify({ message: { content: JSON.stringify(fakeReply(messages[0].content, messages[1].content)) } }));
          });
        })
        .listen(0);
      const port = (server.address() as { port: number }).port;
      await cfg("provider", "ollama");
      await cfg("ollamaUrl", `http://127.0.0.1:${port}`);
      // A popup would block the command until clicked.
      await cfg("fixOnLint", "never");
    });

    after(() => server.close());
    beforeEach(() => (calls = []));

    it("registers every command", async () => {
      const all = await vscode.commands.getCommands(true);
      for (const c of ["setApiKey", "selectProvider", "commentCode", "lintFile", "fixAll", "formatFile", "clearDiagnostics"]) {
        assert.ok(all.includes(`codetidy.${c}`), `missing codetidy.${c}`);
      }
    });

    it("lint puts findings in the Problems panel on the right line", async () => {
      const editor = await open("buggy.ts");
      await vscode.commands.executeCommand("codetidy.lintFile");
      const diags = aiDiagnostics(editor.document.uri);
      assert.strictEqual(calls.length, 1);
      assert.strictEqual(diags.length, 2);
      assert.strictEqual(diags[0].range.start.line, BUGGY_LINE - 1);
      assert.strictEqual(diags[1].range.start.line, AVG_LINE - 1);
      assert.strictEqual(diags[0].severity, vscode.DiagnosticSeverity.Error);
      assert.strictEqual(diags[0].code, "bug");
    });

    it("findings move down when lines are inserted above them", async () => {
      const editor = vscode.window.activeTextEditor!;
      await editor.edit((b) => b.insert(new vscode.Position(0, 0), "// new line\n"));
      assert.strictEqual(aiDiagnostics(editor.document.uri)[0].range.start.line, BUGGY_LINE);
      await vscode.commands.executeCommand("undo");
      assert.strictEqual(aiDiagnostics(editor.document.uri)[0].range.start.line, BUGGY_LINE - 1);
    });

    it("quick fix replaces the flagged line", async () => {
      const editor = vscode.window.activeTextEditor!;
      const diag = aiDiagnostics(editor.document.uri)[0];
      const actions = await codeActions(editor.document.uri, diag.range);
      const fix = actions.find((a) => a.title.startsWith("AI fix:"));
      assert.ok(fix?.edit, "no AI quick fix offered");
      await vscode.workspace.applyEdit(fix.edit);
      assert.strictEqual(editor.document.lineAt(BUGGY_LINE - 1).text, FIX);
      assert.strictEqual(aiDiagnostics(editor.document.uri).length, 1, "only the fixed finding should be cleared");
      await vscode.commands.executeCommand("undo");
    });

    it("lightbulb offers an AI fix all action", async () => {
      const editor = await open("buggy.ts");
      await vscode.commands.executeCommand("codetidy.lintFile");
      const actions = await codeActions(editor.document.uri, aiDiagnostics(editor.document.uri)[0].range);
      assert.ok(actions.some((a) => a.title === "AI fix all (2)"), actions.map((a) => a.title).join(", "));
    });

    it("fixOnLint=always applies every fix as one undoable edit", async () => {
      await cfg("fixOnLint", "always");
      try {
        const editor = await open("buggy.ts");
        const original = editor.document.getText();
        await vscode.commands.executeCommand("codetidy.lintFile");
        assert.strictEqual(editor.document.lineAt(BUGGY_LINE - 1).text, FIX);
        assert.strictEqual(editor.document.lineAt(AVG_LINE - 1).text, AVG_FIX);
        assert.strictEqual(aiDiagnostics(editor.document.uri).length, 0);
        await vscode.commands.executeCommand("undo");
        assert.strictEqual(editor.document.getText(), original, "one undo must revert all fixes");
      } finally {
        await cfg("fixOnLint", "never");
      }
    });

    it("lint on save skips a file whose content has not changed", async () => {
      await cfg("lintOnSave", true);
      try {
        const editor = vscode.window.activeTextEditor!;
        const end = new vscode.Position(editor.document.lineCount, 0);
        // First save after an edit: lints.
        await editor.edit((b) => b.insert(end, "\n"));
        await editor.document.save();
        await until(() => calls.length === 1);
        assert.strictEqual(calls.length, 1, "first save should lint");
        // Edit and revert at the end of the file (no finding there), then save: same content, no call.
        const last = editor.document.lineCount - 1;
        await editor.edit((b) => b.insert(new vscode.Position(last, 0), " "));
        await editor.edit((b) => b.delete(new vscode.Range(last, 0, last, 1)));
        await editor.document.save();
        await wait(500);
        assert.strictEqual(calls.length, 1, "unchanged content must not be re-sent");
      } finally {
        await cfg("lintOnSave", false);
      }
    });

    it("clear command removes all findings", async () => {
      await vscode.commands.executeCommand("codetidy.clearDiagnostics");
      assert.strictEqual(aiDiagnostics(vscode.window.activeTextEditor!.document.uri).length, 0);
    });

    it("comments the whole file as one undoable edit", async () => {
      const editor = await open("uncommented.py");
      const original = editor.document.getText();
      await vscode.commands.executeCommand("codetidy.commentCode");
      assert.ok(editor.document.getText().startsWith("# Added by the AI\n"));
      assert.ok(calls[0].system.includes("Change ONLY comments"));
      await vscode.commands.executeCommand("undo");
      assert.strictEqual(editor.document.getText(), original);
    });

    it("comments only the selected lines", async () => {
      const editor = await open("uncommented.py");
      editor.selection = new vscode.Selection(4, 2, 5, 3); // inside `def chunk`
      await vscode.commands.executeCommand("codetidy.commentCode");
      assert.strictEqual(editor.document.lineAt(4).text, "# Added by the AI");
      assert.ok(editor.document.lineAt(0).text.startsWith("# Sample"), "lines outside the selection must not change");
      await vscode.commands.executeCommand("undo");
    });

    it("safety check blocks a comment result that changes code", async () => {
      const editor = await open("sneaky.py");
      const original = editor.document.getText();
      await vscode.commands.executeCommand("codetidy.commentCode");
      assert.strictEqual(calls.length, 1);
      assert.strictEqual(editor.document.getText(), original, "nothing may be applied when code changed");
    });

    it("with verifyChanges off, the same result is applied", async () => {
      await cfg("verifyChanges", false);
      try {
        const editor = await open("sneaky.py");
        await vscode.commands.executeCommand("codetidy.commentCode");
        assert.ok(editor.document.getText().includes("return 2"));
        await vscode.commands.executeCommand("undo");
      } finally {
        await cfg("verifyChanges", true);
      }
    });

    it("format uses the built-in JSON formatter without calling the AI", async () => {
      const editor = await open("messy.json");
      await vscode.commands.executeCommand("codetidy.formatFile");
      await until(() => editor.document.getText().includes("\n    \"b\""));
      assert.strictEqual(calls.length, 0);
      assert.ok(editor.document.getText().includes('"a": 1'), editor.document.getText());
    });

    it("a dead AI server shows an error and leaves the file untouched", async () => {
      await cfg("ollamaUrl", "http://127.0.0.1:1");
      const editor = await open("uncommented.py");
      const original = editor.document.getText();
      await vscode.commands.executeCommand("codetidy.commentCode");
      assert.strictEqual(editor.document.getText(), original);
    });
  });
}
