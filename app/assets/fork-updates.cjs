// Shared by the local builder and Electron's main process. Never execute a path from IPC or JSON.
const fs = require("node:fs");
const path = require("node:path");
const os = require("node:os");
const { createHash } = require("node:crypto");
const { spawn } = require("node:child_process");

const home = path.join(process.env.XDG_DATA_HOME || path.join(os.homedir(), ".local/share"), "ldtk-fork");
const launcher = "LDtk-Fork.AppImage";
const previous = "LDtk-Fork-previous.AppImage";

function imageName(id) {
	if (typeof id !== "string" || !/^[0-9a-f]{16}$/.test(id)) throw Error("Invalid build ID");
	return `LDtk-Fork-${id}-linux-${process.arch}.AppImage`;
}

function checksum(file) {
	const hash = createHash("sha256");
	const buf = Buffer.allocUnsafe(1024 * 1024);
	const fd = fs.openSync(file, "r");
	try {
		let n;
		while ((n = fs.readSync(fd, buf))) hash.update(buf.subarray(0, n));
		return hash.digest("hex");
	} finally {
		fs.closeSync(fd);
	}
}

function readReady(dir) {
	const file = path.join(dir, "ready.json");
	if (!fs.existsSync(file)) return null;
	const ready = JSON.parse(fs.readFileSync(file, "utf8"));
	const image = path.join(dir, imageName(ready.id));
	if (ready.arch !== process.arch || !fs.lstatSync(image).isFile()) throw Error("Invalid local build");
	fs.accessSync(image, fs.constants.X_OK);
	return ready;
}

function pointTo(dir, link, target) {
	const file = path.join(dir, link);
	const temp = file + "." + process.pid;
	fs.symlinkSync(target, temp);
	fs.renameSync(temp, file);
}

function activate(dir, id) {
	const ready = readReady(dir);
	const name = imageName(id);
	const image = path.join(dir, name);
	if (ready?.id !== id || checksum(image) !== ready.sha256) throw Error("Build changed or damaged");

	const current = path.join(dir, launcher);
	if (fs.existsSync(current)) {
		const old = fs.readlinkSync(current);
		if (old === name) return image;
		pointTo(dir, previous, old);
	}
	pointTo(dir, launcher, name);
	return image;
}

function available(dir) {
	const file = path.join(dir, "status.json");
	if (!fs.existsSync(file)) return { id: null, phase: "missing" };
	const { phase, id } = JSON.parse(fs.readFileSync(file));
	return { phase, id: phase === "ready" && readReady(dir)?.id === id ? id : null };
}

function register() {
	if (process.platform !== "linux") return;
	const { ipcMain, app } = require("electron");
	ipcMain.handle("checkLocalBuild", () => available(home));

	// Block input only during the final integrity check and handoff, after the editor has saved.
	ipcMain.on("applyLocalBuild", (event, id, project) => {
		try {
			const args = typeof project === "string" && path.isAbsolute(project) &&
				/\.(ldtk|json)$/i.test(project) && fs.existsSync(project) ? [project] : [];
			if (available(home).id !== id) throw Error("Build no longer ready");
			const execPath = activate(home, id);
			// AppImage is an external launcher. Electron's relaunch helper can exit
			// without starting it. Keep this editor open if spawning fails.
			const env = { ...process.env };
			for (const key of ["APPIMAGE", "APPDIR", "ARGV0", "OWD", "ELECTRON_RUN_AS_NODE"]) delete env[key];
			const child = spawn(execPath, args, { detached: true, stdio: "ignore", cwd: os.homedir(), env });
			child.once("error", () => { event.returnValue = false; });
			child.once("spawn", () => {
				child.unref();
				event.returnValue = true;
				app.exit(0);
			});
		} catch (error) {
			console.error("Failed to apply LDtk Fork build", error);
			event.returnValue = false;
		}
	});
}

module.exports = { home, launcher, previous, imageName, checksum, readReady, available, activate, register };
