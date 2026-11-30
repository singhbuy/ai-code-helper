# AI Code Helper — Requirements

Nov 29, 2026 · Yogendra · Living version: https://claude.ai/artifact/KdA7k4hd8dCH1jZNTn56Fd

## Scope and glossary

v0.1 delivers three capabilities in VS Code 1.90 or later: AI commenting, AI linting with quick fixes, and formatting. Each works on one file at a time. Requirement IDs use MUST for v0.1 and SHOULD for nice-to-have. The roadmap and non-goals are in the companion [vision document](VISION.md).

| Term | Meaning |
| --- | --- |
| Claude | Anthropic's model, called through the official `@anthropic-ai/sdk` |
| Finding | One issue from an AI lint run, shown as a VS Code diagnostic |
| Quick fix | A code action that applies a finding's suggested replacement |
| Native formatter | Any formatter extension registered for the language, such as Prettier or Black |
| On-save run | A lint or format triggered by saving a file, enabled per setting |

## Functional requirements: commenting

| ID | Priority | Requirement |
| --- | --- | --- |
| CM-1 | MUST | The command adds comments to the current selection, or to the whole file when nothing is selected. |
| CM-2 | MUST | Comments use the language's idiomatic style: JSDoc, Python docstrings, Javadoc, `///` in Rust, and so on. |
| CM-3 | MUST | Only comments are added or improved. Code tokens, logic, names and ordering stay unchanged. |
| CM-4 | MUST | The result is applied as one edit, so a single Undo restores the original. |
| CM-5 | MUST | Existing accurate comments are kept. Wrong or stale ones are corrected. |
| CM-6 | MUST | The `commentStyle` setting switches between concise and detailed. |
| CM-7 | MUST | If the document changed while Claude was working, the edit is not applied and the user is told. |
| CM-8 | SHOULD | Show a diff preview before applying (planned for v0.2). |
| CM-9 | MUST | Reject the result if stripping comments and docstrings from the output does not match the input code; offer Show Diff and Apply Anyway. Same check for AI formatting, ignoring whitespace, semicolons, trailing commas and quote style. Setting `aiCodeHelper.verifyChanges`. Languages without a known comment syntax are not checked. |

## Functional requirements: AI linting and quick fixes

| ID | Priority | Requirement |
| --- | --- | --- |
| LN-1 | MUST | The lint command sends the file to Claude and receives findings as structured JSON validated against a schema. |
| LN-2 | MUST | Each finding has a line range, severity (error, warning, info, hint), category, message and optional fix. |
| LN-3 | MUST | Findings appear in the Problems panel and as squiggles, with source `AI Code Helper`. |
| LN-4 | MUST | A finding with a fix offers a quick fix that replaces the flagged lines with the suggested code. |
| LN-5 | MUST | Categories cover bugs, security, performance, error handling, readability and best practice. |
| LN-6 | MUST | Style issues that a formatter fixes are not reported. |
| LN-7 | MUST | With `lintOnSave` on, saving a file runs the lint. A file whose content hash matches the last run is not re-sent. |
| LN-8 | MUST | Findings shift with inserted or deleted lines, and are cleared when the file closes. A command clears all findings. |
| LN-9 | MUST | Only one lint runs per file at a time. A newer save cancels the older request. |

## Functional requirements: formatting

| ID | Priority | Requirement |
| --- | --- | --- |
| FM-1 | MUST | The format command uses the native formatter registered for the language. |
| FM-2 | MUST | If no native formatter exists and `aiFormatFallback` is on, Claude formats the file following the language's common style guide. |
| FM-3 | MUST | AI formatting changes whitespace, line breaks and layout only, never logic or names. |
| FM-4 | MUST | With `formatOnSave` on, the native formatter runs before the save. AI formatting never runs on save. |
| FM-5 | MUST | The extension respects `editor.tabSize` and `editor.insertSpaces` for the document. |
| FM-6 | SHOULD | Show which formatter was used in the status bar message. |

## Functional requirements: setup, settings and commands

| ID | Priority | Requirement |
| --- | --- | --- |
| ST-1 | MUST | `Set Anthropic API Key` stores the key in VS Code SecretStorage, never in settings files. |
| ST-2 | MUST | If no key is stored, the extension falls back to the `ANTHROPIC_API_KEY` environment variable, then prompts the user. |
| ST-3 | MUST | Every command shows progress in a notification and can be cancelled. |
| ST-4 | MUST | Errors are shown in plain language: invalid key, rate limit, network, file too large. |
| ST-5 | MUST | Commands appear in the palette, the editor right-click menu and as keybindings. |

| Command | Mac | Windows / Linux |
| --- | --- | --- |
| Add Comments (Selection or File) | Cmd+Alt+C | Ctrl+Alt+C |
| Lint Current File | Cmd+Alt+Shift+L | Ctrl+Alt+Shift+L |
| Format Current File | palette / menu | palette / menu |
| Clear AI Lint Results | palette | palette |
| Set Anthropic API Key | palette | palette |

| Setting | Default | Purpose |
| --- | --- | --- |
| `aiCodeHelper.provider` | `claude` | `claude`, `vscode` (Language Model API) or `ollama` (local) |
| `aiCodeHelper.claudeModel` | `claude-opus-5-5` | Claude model ID |
| `aiCodeHelper.vscodeModel` | empty | Model family for the `vscode` provider |
| `aiCodeHelper.ollamaModel` | `qwen2.5-coder:7b` | Model for the `ollama` provider |
| `aiCodeHelper.ollamaUrl` | `http://localhost:11434` | Ollama server URL |
| `aiCodeHelper.effort` | `medium` | Thinking depth: low to max |
| `aiCodeHelper.commentStyle` | `concise` | Concise or detailed comments |
| `aiCodeHelper.verifyChanges` | `true` | Block AI comment/format results that change code |
| `aiCodeHelper.lintOnSave` | `false` | Lint on every save |
| `aiCodeHelper.formatOnSave` | `false` | Native format before save |
| `aiCodeHelper.aiFormatFallback` | `true` | Claude formats when no formatter exists |
| `aiCodeHelper.maxFileSize` | `200000` | Character limit per file |
| `aiCodeHelper.languages` | `[]` (all) | Languages for on-save runs |

## Non-functional requirements

| ID | Area | Requirement |
| --- | --- | --- |
| NF-1 | Performance | Activation adds under 100 ms to VS Code startup. No API call happens at activation. |
| NF-2 | Performance | The editor never blocks. All API calls are async with a progress notification. |
| NF-3 | Cost | Files over `maxFileSize` are skipped with a message. Unchanged files are never re-linted. |
| NF-4 | Cost | On-save runs are off by default and can be limited to listed languages. |
| NF-5 | Security | The API key is held only in SecretStorage and is never logged or written to disk. |
| NF-6 | Privacy | Code is sent only to the Anthropic API, only on a user command or an opted-in save. No telemetry in v0.1. |
| NF-7 | Reliability | Network errors, rate limits and refusals are handled without crashing. The SDK retries transient failures twice. |
| NF-8 | Reliability | A malformed or refused model response leaves the document untouched. |
| NF-9 | Accessibility | All features work from the keyboard and the command palette; messages use standard VS Code notifications. |
| NF-10 | Compatibility | Works on macOS, Windows and Linux, VS Code 1.90 or later, any language ID. |

## Technical constraints and architecture

```mermaid
flowchart TB
    vs["VS Code: commands, keybindings, right-click menu, save events"] --> ext["extension.ts<br/>Registers commands and save hooks"]
    ext --> cm["comment.ts<br/>Adds comments as one edit"]
    ext --> ln["lint.ts<br/>Findings to Problems panel"]
    ext --> fm["format.ts<br/>Native first, AI fallback"]
    cm --> cl["claude.ts<br/>Anthropic SDK, JSON schema"]
    ln --> cl
    fm -. fallback .-> cl
    fm --> nf["Native formatter<br/>Prettier, Black, etc."]
    ss["SecretStorage<br/>API key, encrypted"] -- key --> cl
    cl --> api["Anthropic Messages API<br/>claude-opus-5-5 by default"]
```

- **Language and build:** TypeScript compiled with `tsc` to `out/`, packaged with `@vscode/vsce`. VS Code engine `^1.90.0`.
- **Claude access:** the official `@anthropic-ai/sdk` only; no raw HTTP. Responses use structured outputs (`messages.parse` with a Zod schema), so lint findings and edited code arrive as validated JSON.
- **Model defaults:** `claude-opus-5-5` with effort `medium`. Thinking stays adaptive; effort is the only depth control.
- **Refusals:** a `refusal` stop reason is shown to the user and the document is left unchanged.
- **VS Code APIs:** `DiagnosticCollection` for findings, `CodeActionProvider` for quick fixes, `vscode.executeFormatDocumentProvider` to find a native formatter, `onWillSaveTextDocument` for format on save, `SecretStorage` for the key.

## Acceptance criteria and test plan

v0.1 is accepted when every check below passes in the Extension Development Host (F5) on macOS and one other OS.

- [ ] Compiles with `npm run compile` with no TypeScript errors
- [ ] Set API key, reload VS Code: commands work without asking again
- [ ] Comment a TypeScript function and a Python file: comments match each language's style, one Undo restores the original
- [ ] Comment run on 5 sample files: code with comments stripped is identical to the input
- [ ] Lint a file with a planted off-by-one and an unchecked null: both appear in Problems with the right lines
- [ ] Apply a quick fix: flagged lines are replaced and the file still compiles
- [ ] Save an unchanged file twice with `lintOnSave` on: only one API call is made
- [ ] Format a JS file with Prettier installed: Prettier's output, no API call
- [ ] Format a language with no formatter: Claude formats it, logic unchanged
- [ ] Invalid key, no network, and a file over `maxFileSize` each show a clear message and leave the file untouched
- [ ] Package with `npx vsce package` and install the `.vsix` on a clean profile

## Open questions and risks

| Item | Type | Mitigation or decision needed |
| --- | --- | --- |
| Claude changes code during a comment run | Risk | Prompt forbids it, and the CM-9 safety check blocks any result whose code differs, with a diff to review |
| Cost of lint on save in large projects | Risk | Hash cache, size limit, language filter, `effort` setting; consider a cheaper model option |
| Lint line numbers drift after edits | Risk | Code is sent with line numbers; diagnostics move with edits |
| Company policy on sending code to an external API | Risk | Document data flow; on-save off by default |
| Default model: Opus 5.5 for quality or Haiku 5.5 for cost? | Question | Decide after measuring cost per lint run |
| Marketplace publisher name and licence | Question | Needed before v1.0 |
| Should team rules (v0.3) live in `.aicodehelper.json` or settings? | Question | Decide in v0.3 design |
