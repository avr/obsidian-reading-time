import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import esbuild from "esbuild";

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "obsidian-reading-time-tests-"));

try {
	const testFiles = fs
		.readdirSync("tests")
		.filter((file) => file.endsWith(".test.ts"))
		.map((file) => path.join("tests", file));

	await esbuild.build({
		entryPoints: testFiles,
		bundle: true,
		platform: "node",
		format: "esm",
		sourcemap: "inline",
		outdir: tmpDir,
		outExtension: { ".js": ".mjs" },
	});

	const builtFiles = fs
		.readdirSync(tmpDir)
		.filter((file) => file.endsWith(".mjs"))
		.map((file) => path.join(tmpDir, file));

	const result = spawnSync(
		process.execPath,
		["--enable-source-maps", "--test", ...builtFiles],
		{ stdio: "inherit" }
	);

	process.exit(result.status ?? 1);
} finally {
	fs.rmSync(tmpDir, { recursive: true, force: true });
}
