// A timer checks the working tree. Only a stable, tested snapshot can become an update.
const fs = require("node:fs");
const path = require("node:path");
const { createHash } = require("node:crypto");
const { execFileSync } = require("node:child_process");
const { home, launcher, previous, imageName, checksum, readReady, activate } = require("../app/assets/fork-updates.cjs");

const root = path.resolve(__dirname, "..");
const output = path.join(root, "app/redist");
const native = "linux-" + process.arch;
const targets = ["linux-x64", "linux-arm64", "win-x64", "mac-arm64", "mac-x64"];
const inputs = [
	"src", "res", "main.hxml", "renderer.hxml", "setup.hxml", "app/assets", "app/buildAssets",
	"app/extraFiles", "app/package.json", "app/package-lock.json", "app/electron-builder.json",
	"docs/CHANGELOG.md", "docs/JSON_DOC.md", "docs/quicktype/LdtkJson.js",
	"tests/ForkTests.hx", "tests/run-fork-tests.cjs", "tests/local-build.test.cjs", "scripts/build.cjs",
];

function git(cwd, ...args) {
	return execFileSync("git", args, { cwd, encoding: "utf8" });
}

function snapshot(cwd, stage, cache) {
	const files = git(cwd, "ls-files", "-z", "--cached", "--others", "--exclude-standard", "--", ...inputs);
	const names = [];
	const metadata = createHash("sha256");
	for (const name of files.split("\0").filter(Boolean).sort()) {
		const stat = fs.lstatSync(path.join(cwd, name), { throwIfNoEntry: false });
		if (!stat) continue; // Unstaged deletion.
		if (!stat.isFile()) throw Error("Expected a regular file: " + name);
		names.push(name);
		metadata.update(JSON.stringify([name, stat.ino, stat.ctimeMs, stat.size]));
	}

	// Idle timer ticks only stat the files. Staging and final verification always read the bytes.
	const key = metadata.digest("hex");
	if (cache && fs.existsSync(cache)) {
		const last = JSON.parse(fs.readFileSync(cache));
		if (last.key === key) return last.id;
	}
	const hash = createHash("sha256");
	for (const name of names) {
		const data = fs.readFileSync(path.join(cwd, name));
		hash.update(name + "\0" + data.length + "\0").update(data);
		if (stage) {
			const dest = path.join(stage, name);
			fs.mkdirSync(path.dirname(dest), { recursive: true });
			fs.writeFileSync(dest, data);
		}
	}
	const id = hash.digest("hex").slice(0, 16);
	if (cache) writeJson(cache, { key, id });
	return id;
}

function writeJson(file, value) {
	fs.writeFileSync(file + ".tmp", JSON.stringify(value) + "\n");
	fs.renameSync(file + ".tmp", file);
}

function run(cwd, cmd, args) {
	execFileSync(cmd, args, { cwd, stdio: "inherit", env: { ...process.env, CSC_IDENTITY_AUTO_DISCOVERY: "false" } });
}

function compile(stage, id) {
	const app = path.join(stage, "app");
	const pkg = path.join(app, "package.json");
	writeJson(pkg, { ...JSON.parse(fs.readFileSync(pkg)), forkBuild: id });
	fs.symlinkSync(path.join(root, "app/node_modules"), path.join(app, "node_modules"), "dir");
	run(stage, process.execPath, ["--test", "tests/local-build.test.cjs"]);
	run(stage, process.execPath, ["tests/run-fork-tests.cjs"]);
	run(stage, "haxe", ["main.hxml"]);
	run(stage, "haxe", ["renderer.hxml"]);
}

function pack(stage, target, id) {
	const [platform, arch] = target.split("-");
	const app = path.join(stage, "app");
	const out = path.join(app, "redist");
	const ext = platform === "linux" ? "AppImage" : "zip";
	const file = path.join(out, `LDtk-Fork-${id}-${target}.${ext}`);
	const args = ["node_modules/electron-builder/cli.js", "build", "--" + platform,
		platform === "mac" ? "dir" : ext, "--" + arch, "--publish", "never",
		"-c.artifactName=" + path.basename(file)];
	if (platform === "win") args.push("-c.win.signAndEditExecutable=false");
	run(app, process.execPath, args);
	if (platform === "mac") {
		// Preserve the framework symlinks in the unsigned app bundle.
		const dir = path.join(out, arch === "x64" ? "mac" : "mac-arm64");
		run(dir, "zip", ["-qry", file, "LDtk Fork.app"]);
	}
	if (fs.statSync(file).size < 1024 * 1024) throw Error("Incomplete package: " + file);
	return file;
}

function publish(file, id, dir) {
	const image = path.join(dir, imageName(id));
	const temp = image + ".tmp";
	fs.copyFileSync(file, temp);
	fs.chmodSync(temp, 0o755);
	const sha256 = checksum(temp);
	fs.renameSync(temp, image);
	writeJson(path.join(dir, "ready.json"), { id, arch: process.arch, sha256 });
	if (!fs.existsSync(path.join(dir, launcher))) activate(dir, id);

	// Keep the active build, its predecessor, and the latest uninstalled build.
	const keep = new Set([path.basename(image)]);
	for (const link of [launcher, previous]) {
		if (fs.existsSync(path.join(dir, link))) keep.add(fs.readlinkSync(path.join(dir, link)));
	}
	for (const name of fs.readdirSync(dir)) {
		if (/^LDtk-Fork-[0-9a-f]{16}-linux-(x64|arm64)\.AppImage$/.test(name) && !keep.has(name))
			fs.unlinkSync(path.join(dir, name));
	}
}

function exportPackage(file, target) {
	const packages = path.join(output, "packages");
	fs.mkdirSync(packages, { recursive: true });
	const dest = path.join(packages, path.basename(file));
	fs.renameSync(file, dest);
	for (const name of fs.readdirSync(packages)) {
		if (/^LDtk-Fork-[0-9a-f]{16}-/.test(name) && name.endsWith("-" + target + path.extname(file)) && name !== path.basename(file))
			fs.unlinkSync(path.join(packages, name));
	}
	console.log("Portable package:", dest);
}

function shouldBuild(state, id, now) {
	if (state.id !== id) return "waiting";
	if (state.phase === "failed" && now - state.time < 10 * 60_000) return "backoff";
	return now - state.time >= 30_000 ? "build" : "waiting";
}

function main(mode, target) {
	const auto = mode === "--auto";
	const local = mode !== "--package";
	if (local && (process.platform !== "linux" || !targets.includes(native)))
		throw Error("Local updates require Linux x64 or ARM64");
	if (mode && !["--all", "--auto", "--package"].includes(mode) || !local && !targets.includes(target))
		throw Error("Use --all, --auto or --package <" + targets.join("|") + ">");

	const onMaster = () => git(root, "branch", "--show-current").trim() === "master";
	if (auto && !onMaster()) return;
	fs.mkdirSync(output, { recursive: true });
	const stateFile = path.join(home, "status.json");
	const state = local && fs.existsSync(stateFile) ? JSON.parse(fs.readFileSync(stateFile)) : {};
	const id = snapshot(root, null, auto && path.join(output, ".inputs.json"));
	const status = phase => writeJson(stateFile, { id, phase, time: Date.now() });
	if (local) fs.mkdirSync(home, { recursive: true, mode: 0o700 });
	let current;
	if (local) {
		try {
			const ready = readReady(home);
			if (ready && (auto || checksum(path.join(home, imageName(ready.id))) === ready.sha256))
				current = ready;
		} catch { /* Rebuild a missing or invalid package. */ }
	}
	const update = local && (current?.id !== id || !fs.existsSync(path.join(home, launcher)));
	if (auto && update) {
		if (state.id !== id) return status("waiting");
		if (shouldBuild(state, id, Date.now()) !== "build") return;
	}
	if (local && !update && (state.id !== id || state.phase !== "ready")) status("ready");

	// Cross-builds run at most once per quiet period, and never hold up a native update.
	let extras = [];
	if (!local) extras = [target];
	else if (mode === "--all" || auto && !update && state.id === id && state.phase === "ready" && Date.now() - state.time >= 600_000) {
		extras = targets.filter(t => t !== native && !fs.existsSync(path.join(output, "packages",
			`LDtk-Fork-${id}-${t}.${t.startsWith("linux") ? "AppImage" : "zip"}`)));
	}
	if (!update && !extras.length) return;
	console.log("LDtk Fork build", id, update ? native : "", ...extras);
	const stage = fs.mkdtempSync(path.join(output, ".stage-"));
	process.env.TMPDIR = stage;
	let buildingNative = update;
	try {
		if (update) status("building");
		if (snapshot(root, stage) !== id) return;
		compile(stage, id);
		const changed = () => auto && !onMaster() || snapshot(root) !== id;
		if (update) {
			const file = pack(stage, native, id);
			if (changed()) return;
			publish(file, id, home);
			status("ready");
			buildingNative = false;
			console.log("Ready to install:", id);
			exportPackage(file, native);
		}
		for (const t of extras) {
			if (changed()) break;
			try {
				const file = pack(stage, t, id);
				if (!changed()) exportPackage(file, t);
			} catch (error) {
				console.error("Packaging failed for", t, error.message);
				process.exitCode = 1;
			}
		}
		if (auto && extras.length && process.exitCode) status("ready"); // Retry after another quiet period.
	} catch (error) {
		if (buildingNative) status("failed");
		else if (auto) status("ready");
		throw error;
	} finally {
		fs.rmSync(stage, { recursive: true, force: true });
	}
}

if (require.main === module) main(...process.argv.slice(2));
module.exports = { snapshot, shouldBuild, publish };
