# Changelog

All notable changes to CodeTidy AI are listed here. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and the project uses [Semantic Versioning](https://semver.org/).

## [0.1.1] - 2026-11-30

### Changed
- README: screenshots of linting, Fix All, and Add Comments (before and after), a Features section, and a Getting started guide for Marketplace users. No code changes.

## [0.1.0] - 2026-11-29

First release.

### Added
- **Add Comments** (`Cmd/Ctrl+Alt+C`): idiomatic doc comments for the selection or the whole file, applied as one undoable edit. Style setting: concise or detailed.
- **Lint Current File** (`Cmd/Ctrl+Alt+Shift+L`): AI review for bugs, edge cases, security, performance and error handling. Findings appear in the Problems panel and move with your edits.
- **Fixes**: a quick fix per finding, **AI fix all** in the lightbulb, the **Fix All AI Findings** command, and `codetidy.fixOnLint` (`ask` / `always` / `never`) to fix straight after a lint. One Undo reverts all fixes.
- **Format Current File**: uses your installed formatter; if there is none, offers to format with AI.
- **On save** (opt-in): `lintOnSave` skips files whose content has not changed; `formatOnSave` uses your installed formatter only.
- **Safety check** (`codetidy.verifyChanges`, on by default): AI comment and format results that change code are not applied until you review a diff and choose **Apply Anyway**.
- **AI providers** (`codetidy.provider`): Claude (Anthropic API key, stored in VS Code secret storage), the VS Code Language Model API (for example GitHub Copilot), or a local Ollama model.
- **Output → CodeTidy AI** log with findings, timings and token usage.
