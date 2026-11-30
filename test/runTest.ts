import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import { runTests } from "@vscode/test-electron";

async function main() {
  const root = path.resolve(__dirname, "../..");
  // Work on copies of fixed fixtures, independent of the samples/ files you experiment with.
  const workspace = fs.mkdtempSync(path.join(os.tmpdir(), "ai-code-helper-test-"));
  fs.cpSync(path.join(root, "test", "fixtures"), workspace, { recursive: true });
  fs.writeFileSync(path.join(workspace, "messy.json"), '{"a":1,   "b":[1,2,\n3]}');
  fs.writeFileSync(path.join(workspace, "sneaky.py"), "def sneaky():\n    return 1\n");

  await runTests({
    extensionDevelopmentPath: root,
    extensionTestsPath: path.join(__dirname, "suite", "index"),
    launchArgs: [workspace, "--disable-extensions", "--skip-welcome", "--skip-release-notes"],
  });
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
