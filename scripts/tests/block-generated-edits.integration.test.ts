import { expect, test } from "bun:test";
import { join, resolve } from "node:path";

const root = resolve(import.meta.dir, "../..");
const hook = join(root, "scripts/agent-hooks/block-generated-edits.ts");
const gen = "frontend/src-tauri/gen/android/app/src/main";

const exitCode = (path: string) =>
	Bun.spawnSync([process.execPath, hook], {
		stderr: "ignore",
		stdin: Buffer.from(JSON.stringify({ tool_input: { file_path: resolve(root, gen, path) } })),
	}).exitCode;

test("the generated-edit hook allows only the hand-maintained Android resources under src-tauri/gen", () => {
	expect(exitCode("res/values-night/themes.xml")).toBe(0);
	expect(exitCode("res/drawable/splash.xml")).toBe(0);
	expect(exitCode("res/mipmap-hdpi/ic_launcher.png")).toBe(2);
	expect(exitCode("java/generated/Rust.kt")).toBe(2);
});
