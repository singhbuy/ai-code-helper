# AI Code Helper — Vision

Nov 29, 2026 · Yogendra · Living version: https://claude.ai/artifact/7npG8nSfJDQRB8YesLfiJN

## Problem

Comments, consistent formatting and lint hygiene are the first things dropped under deadline pressure, and they are expensive to add back later.

- **Comments go stale or never get written.** Writing doc comments is slow, so most functions ship without them, and reviewers inherit code they cannot read quickly.
- **Formatting depends on setup.** Each language needs its own formatter installed and configured. Projects without one end up with mixed styles.
- **Rule-based linters miss intent.** ESLint, Pylint and similar tools catch syntax and style rules. They do not catch a wrong boundary condition, a swallowed error or a misleading name.
- **Help arrives too late.** Problems are usually found in code review or production instead of while the code is still open in the editor.

## Vision statement

Every file a developer saves in VS Code is readable, consistently formatted and reviewed, without them leaving the editor or changing how they work.

AI Code Helper is a VS Code extension that works like a reviewer sitting beside you. It writes clear comments on request, formats code with the tools you already use, and flags logic problems that rule-based linters miss. Results appear in the editor's own Problems panel, quick fixes and undo history, so the help feels native rather than bolted on.

## Target users

| User | Main need | What the extension gives them |
| --- | --- | --- |
| Individual developer | Ship readable code without spending time on comments | One-keystroke comments for a selection or file |
| Student or new developer | Understand why code is wrong, not just that it is | Lint findings with a plain-language explanation and a suggested fix |
| Team lead or reviewer | Fewer style and readability comments in pull requests | Consistent formatting and pre-review lint on save |
| Polyglot developer | One workflow across many languages | Works for any language VS Code opens, with an AI fallback where no formatter exists |

## Core pillars

```mermaid
flowchart TB
    goal["Goal: a reviewer beside you, inside VS Code"]
    goal --> c["AI comments<br/>Doc comments for a selection or file<br/>Code logic untouched<br/><i>Manual, one keystroke</i>"]
    goal --> f["Formatting<br/>Installed formatter used first<br/>Claude as fallback<br/><i>Optional on save</i>"]
    goal --> l["AI linting<br/>Bugs, security, logic in the Problems panel<br/>One-click quick fixes<br/><i>Manual or on save</i>"]
    goal --> a["Always on<br/>Runs on save when the user opts in<br/>Unchanged files skipped<br/><i>Per-language filter</i>"]
    c & f & l & a --> base["Foundation: Claude API, encrypted key storage, cost controls"]
```

Comments and formatting change code only when the user asks. Linting reports and suggests but never edits on its own.

## Principles

1. **The developer stays in control.** Nothing rewrites code silently. Comments and AI formatting arrive as a single undoable edit. On-save behaviour is off by default.
2. **Native, not bolted on.** Findings use VS Code diagnostics, quick fixes, the formatter API and the command palette.
3. **Reuse existing tools first.** If Prettier, Black or another formatter is installed, use it. Claude fills the gaps; it does not replace them.
4. **Cost-aware by design.** Unchanged files are never re-sent. Large files are skipped. Effort level is a setting.
5. **Private by default.** The API key lives in VS Code's encrypted secret storage. Code is sent only to the Anthropic API, and only when the user runs a command or turns on an on-save option.

## Non-goals for v1

- Replacing ESLint, Pylint or other rule-based linters. The AI lint runs beside them.
- Code generation, chat or autocomplete.
- Whole-repository analysis. v1 works one file at a time.
- Self-hosted or offline models.
- Automatic comments on save. Commenting is always a manual action.

## Success measures

Targets are proposed starting points to confirm after the first month of use.

| Measure | Target |
| --- | --- |
| AI comments kept without undo | 80% of runs |
| Lint findings judged useful (not dismissed as wrong) | 70% |
| Comment run changes code logic | 0 cases; any case is a bug |
| Median time for lint on a 300-line file | Under 15 s |
| Repeat saves of an unchanged file that trigger an API call | 0 |
| Setup time from install to first result | Under 2 minutes |

## Roadmap

```mermaid
flowchart LR
    v01["v0.1 Core (now)<br/>Comment, lint, format<br/>Key in secret storage<br/>Opt-in on-save runs"]
    v02["v0.2 Trust<br/>Diff preview first<br/>Comment-only check<br/>Usage in status bar"]
    v03["v0.3 Teams<br/>Shared rules file<br/>Lint a selection<br/>Run on a folder"]
    v10["v1.0 Public<br/>Marketplace release<br/>Docs and walkthrough<br/>Opt-in telemetry"]
    v01 -- "Gate 1: 0 logic changes in comment runs" --> v02
    v02 -- "Gate 2: 80% of comments kept without undo" --> v03
    v03 -- "Gate 3: 70% of findings judged useful" --> v10
```

Each phase starts only when the gate before it is met. No dates are set yet; v0.1 is being built now.
