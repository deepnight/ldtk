// Run from the repository root with node tests/run-fork-tests.cjs.
const fs = require("node:fs");
const path = require("node:path");
const { execFileSync } = require("node:child_process");
const { compileFunction } = require("node:vm");

const dir = fs.mkdtempSync(path.join(require("node:os").tmpdir(), "ldtk-tests-"));
try {
	// Reuse the renderer's class paths, libraries and defines without booting Electron.
	const config = fs.readFileSync("renderer.hxml", "utf8").split("-main Boot")[0];
	const build = path.join(dir, "tests.hxml");
	const script = path.join(dir, "tests.js");
	fs.writeFileSync(build, config + "-cp tests\n-main ForkTests\n-dce full\n--macro Assets.enableXmlFonts()\n-js " + script);
	execFileSync("haxe", [build], { stdio: "inherit" });

	const uiModules = ["electron", "codemirror", "simple-color-picker", "sortablejs"];
	const load = name => uiModules.includes(name) ? {} : require(name.startsWith("./") ? path.resolve(name) : name);
	const canvas = () => ({ offset: () => ({ left: 0, top: 0 }) });
	const run = compileFunction(fs.readFileSync(script, "utf8"), ["require", "window", "document", "$"], { filename: script });
	run(load, globalThis, {}, canvas);
} finally {
	fs.rmSync(dir, { recursive: true, force: true });
}
// Heaps installs timers even without a running editor.
process.exit(0);
