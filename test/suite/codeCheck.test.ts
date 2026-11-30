import * as assert from "assert";
import * as fs from "fs";
import * as path from "path";
import { sameCode } from "../../src/codeCheck";

// Runs from out-test/test/suite; fixtures live in the source tree.
const fixtures = path.resolve(__dirname, "../../../test/fixtures");
const ts = fs.readFileSync(path.join(fixtures, "buggy.ts"), "utf8");
const py = fs.readFileSync(path.join(fixtures, "uncommented.py"), "utf8");
const pyCommented = py
  .replace("def chunk(items, size):\n", 'def chunk(items, size):\n    """Split items into lists of at most size elements."""\n')
  .replace("class RateLimiter:\n", 'class RateLimiter:\n    r"""Token bucket.\n\n    Allows `rate` calls per `per` seconds.\n    """\n\n')
  .replace("        if self.allowance < 1:", "        # Not enough tokens left.\n        if self.allowance < 1:");
const cases: [string, unknown, unknown][] = [
  ["ts: JSDoc + inline comments only", sameCode("typescript", ts, ts.replace("export function lastItem", "/**\n * Last element.\n * @param items list\n */\nexport function lastItem").replace("let total = 0;", "let total = 0; // running sum"), "comments"), true],
  ["ts: logic change detected", sameCode("typescript", ts, ts.replace("items[items.length]", "items[items.length - 1]"), "comments"), false],
  ["ts: comment-looking text inside a string changed", sameCode("typescript", 'const s = "// a";', 'const s = "// b";', "comments"), false],
  ["ts: template literal content changed", sameCode("typescript", "const s = `x ${a}`;", "const s = `y ${a}`;", "comments"), false],
  ["py: docstrings + comment only", sameCode("python", py, pyCommented, "comments"), true],
  ["py: indentation change (moves return out of if) detected", sameCode("python", py, py.replace("            return False\n", "        return False\n"), "comments"), false],
  ["py: code change detected", sameCode("python", py, py.replace("self.allowance -= 1", "self.allowance -= 2"), "comments"), false],
  ["py: whitespace mode, re-indent 4 -> 2 spaces", sameCode("python", py, py.replace(/^((?:    )+)/gm, (m) => "  ".repeat(m.length / 4)), "whitespace"), true],
  ["py: whitespace mode, comment wording changed", sameCode("python", py, py.replace("# Sample for testing", "# Example for testing"), "whitespace"), false],
  ["ts: whitespace mode, reflow + semicolon added", sameCode("typescript", "function f(a,b){return a+b}", "function f(a, b) {\n  return a + b;\n}", "whitespace"), true],
  ["ts: whitespace mode, trailing comma + quote style", sameCode("typescript", "const o = {a: 'x', b: [1, 2]}", 'const o = {\n  a: "x",\n  b: [1, 2],\n};', "whitespace"), true],
  ["ts: whitespace mode, identifier renamed", sameCode("typescript", "const total = a + b", "const sum = a + b;", "whitespace"), false],
  ["ts: whitespace mode, string content changed", sameCode("typescript", "log('a  b')", 'log("a b");', "whitespace"), false],
  ["ts: whitespace mode, operator changed", sameCode("typescript", "x = a - b", "x = a + b;", "whitespace"), false],
  ["ts: comments mode, semicolon removed is a change", sameCode("typescript", "a();", "a() // call", "comments"), false],
  ["ts: whitespace mode, reflowed without semicolon", sameCode("typescript", "function f(a,b){return a+b}", "function f(a, b) {\n  return a + b\n}", "whitespace"), true],
  ["unsupported language -> undefined", sameCode("brainfuck", "a", "b", "comments"), undefined],
];

describe("safety check (codeCheck.sameCode)", () => {
  for (const [name, got, want] of cases) {
    it(name, () => assert.strictEqual(got, want));
  }
});
