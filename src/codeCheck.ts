/**
 * Checks that an AI rewrite changed only what it was allowed to change:
 * comments (when commenting) or whitespace (when formatting).
 *
 * It reduces both versions to a "code signature" with a small scanner that
 * knows each language family's comment and string syntax, then compares the
 * signatures. No vscode import, so it is easy to unit-test.
 */

interface Syntax {
  line: string[]; // line-comment starters, e.g. "//"
  block: [string, string][]; // block comments, e.g. ["/*", "*/"]
  quotes: string[]; // single-line string delimiters
  multiline: string[]; // string delimiters that may span lines, e.g. "`", '"""'
  indent?: boolean; // indentation is significant (Python, YAML)
  docstrings?: boolean; // a triple-quoted string starting a line is documentation
}

const C_LIKE: Syntax = { line: ["//"], block: [["/*", "*/"]], quotes: ['"', "'"], multiline: [] };
const JS_LIKE: Syntax = { ...C_LIKE, multiline: ["`"] };
const HASH: Syntax = { line: ["#"], block: [], quotes: ['"', "'"], multiline: [] };

const LANGUAGES: Record<string, Syntax> = {
  javascript: JS_LIKE,
  javascriptreact: JS_LIKE,
  typescript: JS_LIKE,
  typescriptreact: JS_LIKE,
  java: C_LIKE,
  c: C_LIKE,
  cpp: C_LIKE,
  csharp: C_LIKE,
  "objective-c": C_LIKE,
  go: { ...C_LIKE, multiline: ["`"] },
  // Single quotes are lifetimes as well as chars in Rust, so only " delimits strings.
  rust: { ...C_LIKE, quotes: ['"'] },
  swift: { ...C_LIKE, multiline: ['"""'] },
  kotlin: { ...C_LIKE, multiline: ['"""'] },
  scala: { ...C_LIKE, multiline: ['"""'] },
  dart: { ...C_LIKE, multiline: ['"""', "'''"] },
  groovy: C_LIKE,
  php: { ...C_LIKE, line: ["//", "#"] },
  jsonc: C_LIKE,
  css: { ...C_LIKE, line: [] },
  scss: C_LIKE,
  less: C_LIKE,
  python: { ...HASH, multiline: ['"""', "'''"], indent: true, docstrings: true },
  yaml: { ...HASH, indent: true },
  ruby: HASH,
  shellscript: HASH,
  perl: HASH,
  r: HASH,
  toml: HASH,
  powershell: { ...HASH, block: [["<#", "#>"]] },
  dockerfile: HASH,
  makefile: HASH,
  elixir: { ...HASH, multiline: ['"""'] },
  sql: { line: ["--"], block: [["/*", "*/"]], quotes: ["'", '"'], multiline: [] },
  lua: { line: ["--"], block: [["--[[", "]]"]], quotes: ['"', "'"], multiline: [] },
  haskell: { line: ["--"], block: [["{-", "-}"]], quotes: ['"'], multiline: [] },
  html: { line: [], block: [["<!--", "-->"]], quotes: ['"', "'"], multiline: [] },
  xml: { line: [], block: [["<!--", "-->"]], quotes: ['"', "'"], multiline: [] },
};

export type CheckMode = "comments" | "whitespace";

/**
 * True if `after` has the same code as `before`, false if code changed,
 * undefined if the language is not supported (caller should not block).
 */
export function sameCode(languageId: string, before: string, after: string, mode: CheckMode): boolean | undefined {
  const syntax = LANGUAGES[languageId];
  if (!syntax) {
    return undefined;
  }
  return signature(before, syntax, mode) === signature(after, syntax, mode);
}

export function isCheckable(languageId: string): boolean {
  return languageId in LANGUAGES;
}

function signature(src: string, s: Syntax, mode: CheckMode): string {
  const keepComments = mode === "whitespace";
  const blockOpeners = [...s.block].sort((a, b) => b[0].length - a[0].length); // "--[[" before "--"
  let out = "";
  let i = 0;
  let lineStart = true; // only whitespace seen since the last newline
  let indentWidth = 0;
  let brackets = 0; // inside (), [] or {} indentation is not significant
  const indents = [0];

  const startsWith = (tok: string) => tok.length > 0 && src.startsWith(tok, i);

  // Called before emitting the first code character of a line.
  const markLine = () => {
    if (lineStart && s.indent && brackets === 0) {
      while (indents.length > 1 && indentWidth < indents[indents.length - 1]) {
        indents.pop();
      }
      if (indentWidth > indents[indents.length - 1]) {
        indents.push(indentWidth);
      }
      out += `\n${indents.length - 1}:`;
    }
    lineStart = false;
  };

  // Emits text with whitespace dropped (used for kept comments).
  const emitSquashed = (text: string) => {
    out += text.replace(/\s+/g, "");
  };

  while (i < src.length) {
    const ch = src[i];

    if (ch === "\n") {
      lineStart = true;
      indentWidth = 0;
      i++;
      continue;
    }
    if (ch === " " || ch === "\t" || ch === "\r" || ch === "\f") {
      if (lineStart) {
        indentWidth += ch === "\t" ? 8 - (indentWidth % 8) : 1;
      }
      i++;
      continue;
    }

    // Block comments.
    const block = blockOpeners.find(([open]) => startsWith(open));
    if (block) {
      const end = src.indexOf(block[1], i + block[0].length);
      const stop = end === -1 ? src.length : end + block[1].length;
      if (keepComments) {
        markLine();
        emitSquashed(src.slice(i, stop));
      }
      i = stop;
      continue;
    }

    // Line comments.
    if (s.line.some(startsWith)) {
      const end = src.indexOf("\n", i);
      const stop = end === -1 ? src.length : end;
      if (keepComments) {
        markLine();
        emitSquashed(src.slice(i, stop));
      }
      i = stop;
      continue;
    }

    // Python docstrings (optionally prefixed r/u/b) count as comments.
    if (s.docstrings && lineStart && brackets === 0) {
      const prefix = /^[rRuUbB]?/.exec(src.slice(i, i + 1))![0];
      const q = ['"""', "'''"].find((t) => src.startsWith(t, i + prefix.length));
      if (q) {
        const from = i + prefix.length + 3;
        const end = src.indexOf(q, from);
        const stop = end === -1 ? src.length : end + 3;
        if (keepComments) {
          markLine();
          out += src.slice(i, stop); // a formatter must not touch docstring text
        }
        i = stop;
        continue;
      }
    }

    // Strings are kept verbatim, including their whitespace.
    const multi = s.multiline.find(startsWith);
    const single = multi ? undefined : s.quotes.find(startsWith);
    const quote = multi ?? single;
    if (quote) {
      markLine();
      let j = i + quote.length;
      while (j < src.length && !src.startsWith(quote, j)) {
        if (src[j] === "\\") {
          j++;
        } else if (single && src[j] === "\n") {
          break; // unterminated single-line string: stop at end of line
        }
        j++;
      }
      const stop = Math.min(src.length, src.startsWith(quote, j) ? j + quote.length : j);
      // Formatters may switch 'x' to "x"; compare the contents, not the delimiter.
      out += keepComments && single ? `"${src.slice(i + quote.length, j)}"` : src.slice(i, stop);
      i = stop;
      continue;
    }

    // Formatters may add or drop semicolons and trailing commas.
    if (keepComments && (ch === ";" || (ch === "," && /^\s*[)\]}]/.test(src.slice(i + 1, i + 200))))) {
      i++;
      continue;
    }

    markLine();
    if (ch === "(" || ch === "[" || ch === "{") {
      brackets++;
    } else if ((ch === ")" || ch === "]" || ch === "}") && brackets > 0) {
      brackets--;
    }
    out += ch;
    i++;
  }
  return out;
}
