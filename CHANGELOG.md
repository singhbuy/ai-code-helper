# Changelog

All notable changes to AI Code Helper are listed here. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and the project uses [Semantic Versioning](https://semver.org/).

## [0.1.0] - 2026-11-29

First release.

### Added
- **Add Comments** (`Cmd/Ctrl+Alt+C`): idiomatic doc comments for the selection or the whole file, applied as one undoable edit. Style setting: concise or detailed.
- **Lint Current File** (`Cmd/Ctrl+Alt+Shift+L`): AI review for bugs, edge cases, security, performance and error handling. Findings appear in the Problems panel and move with your edits.
- **Fixes**: a quick fix per finding, **AI fix all** in the lightbulb, the **Fix All AI Findings** command, and `aiCodeHelper.fixOnLint` (`ask` / `always` / `never`) to fix straight after a lint. One Undo reverts all fixes.
- **Format Current File**: uses your installed formatter; if there is none, offers to format with AI.
- **On save** (opt-in): `lintOnSave` skips files whose content has not changed; `formatOnSave` uses your installed formatter only.
- **Safety check** (`aiCodeHelper.verifyChanges`, on by default): AI comment and format results that change code are not applied until you review a diff and choose **Apply Anyway**.
- **AI providers** (`aiCodeHelper.provider`): Claude (Anthropic API key, stored in VS Code secret storage), the VS Code Language Model API (for example GitHub Copilot), or a local Ollama model.
- **Output → AI Code Helper** log with findings, timings and token usage.
