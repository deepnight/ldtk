const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const os = require("node:os");
const { execFileSync } = require("node:child_process");
const { launcher, previous, imageName, readReady, available, activate } = require("../app/assets/fork-updates.cjs");
const { publish, snapshot, shouldBuild } = require("../scripts/build.cjs");

function temporary(t) {
	const dir = fs.mkdtempSync(path.join(os.tmpdir(), "ldtk-fork-"));
	t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
	return dir;
}

test("an update waits for activation, verifies the exact build and keeps a rollback", t => {
	const dir = temporary(t);
	const source = path.join(dir, "test-package");
	const [a, b, c] = ["a", "b", "c"].map(x => x.repeat(16));
	const active = path.join(dir, launcher);
	fs.writeFileSync(source, "first");
	publish(source, a, dir);
	assert.equal(fs.readFileSync(active, "utf8"), "first");
	fs.writeFileSync(source, "second");
	publish(source, b, dir);
	assert.equal(readReady(dir).id, b);
	const status = path.join(dir, "status.json");
	for (const phase of ["waiting", "building", "failed", "ready"]) {
		fs.writeFileSync(status, JSON.stringify({ phase, id: b }));
		assert.equal(available(dir).id, phase === "ready" ? b : null);
	}
	fs.writeFileSync(status, JSON.stringify({ phase: "ready", id: a }));
	assert.equal(available(dir).id, null);
	assert.equal(fs.readlinkSync(active), imageName(a));
	assert.throws(() => activate(dir, a));
	assert.throws(() => activate(dir, "../malicious"));
	fs.appendFileSync(path.join(dir, imageName(b)), "corrupt");
	assert.throws(() => activate(dir, b));
	assert.equal(fs.readlinkSync(active), imageName(a));
	publish(source, b, dir);
	activate(dir, b);
	publish(source, c, dir);
	assert.equal(fs.readlinkSync(active), imageName(b));
	assert.equal(fs.readlinkSync(path.join(dir, previous)), imageName(a));
	assert.equal(fs.readFileSync(active, "utf8"), "second");
	fs.unlinkSync(path.join(dir, imageName(c)));
	fs.symlinkSync(source, path.join(dir, imageName(c)));
	assert.throws(() => activate(dir, c));
});

test("new edits debounce, failures back off and a fix can build promptly", () => {
	const state = { id: "a", time: 0, phase: "waiting" };
	assert.equal(shouldBuild(state, "a", 29999), "waiting");
	assert.equal(shouldBuild(state, "a", 30000), "build");
	assert.equal(shouldBuild(state, "b", 50000), "waiting");
	state.phase = "failed";
	assert.equal(shouldBuild(state, "a", 50000), "backoff");
	assert.equal(shouldBuild(state, "b", 50000), "waiting");
	assert.equal(shouldBuild(state, "a", 600000), "build");
});

test("the snapshot tracks new files and unstaged edits but ignores outputs and commits", t => {
	const dir = temporary(t);
	const git = (...args) => execFileSync("git", args, { cwd: dir });
	git("init", "-q");
	fs.mkdirSync(path.join(dir, "src"));
	fs.mkdirSync(path.join(dir, "app/assets"), { recursive: true });
	fs.writeFileSync(path.join(dir, ".gitignore"), "app/assets/main.js\n");
	const file = path.join(dir, "src/new.hx");
	const initial = snapshot(dir);
	fs.writeFileSync(file, "first");
	const cache = path.join(dir, "cache.json");
	const first = snapshot(dir, null, cache);
	assert.equal(snapshot(dir, null, cache), first);
	assert.notEqual(first, initial);
	git("add", "src");
	fs.writeFileSync(path.join(dir, "app/assets/main.js"), "output");
	fs.writeFileSync(path.join(dir, "README.md"), "text");
	assert.equal(snapshot(dir), first);
	fs.writeFileSync(file, "second");
	const stage = temporary(t);
	assert.notEqual(snapshot(dir, null, cache), first);
	assert.notEqual(snapshot(dir, stage), first);
	assert.equal(fs.readFileSync(path.join(stage, "src/new.hx"), "utf8"), "second");
	fs.unlinkSync(file);
	assert.equal(snapshot(dir), initial);
});
