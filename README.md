![](https://github.com/deepnight/ldtk/blob/master/app/assets/appIcon.png)

**Level Designer Toolkit** (*LDtk*) is a **modern**, **efficient** and **open-source** 2D level editor with a strong focus on user-friendliness.

Links: [Official website](https://ldtk.io/) | [Haxe API (on GitHub)](https://github.com/deepnight/ldtk-haxe-api)

# LDtk Fork

On a configured Linux machine, open **LDtk Fork** from the applications menu. A local service tests and packages changes in the installed checkout. When a build is ready, click **Update and restart**. If the current project needs saving, confirm the save or cancel to keep working. The new editor reopens the project.

In **Application settings**, you can find a manual update check and a **Local update notifications** toggle. Closing the banner dismisses that build for this session. Updates come from this computer. The editor never downloads upstream releases.

## Set up a Linux machine

Use a trusted checkout of `master` with Haxe 4.3.7, Haxelib, Node.js 22 or later, npm, Git, zip, flock, systemd user services and AppImage support. From the repository root, run these commands once.

```sh
haxe setup.hxml
npm --prefix app ci
npm --prefix app run install:local
```

The installer adds a per-user desktop entry and enables `ldtk-fork-build.timer`. It copies any existing LDtk preferences into a separate LDtk Fork profile only when no fork preferences exist. Run the installer again if you move the checkout.

- Every 30 seconds while logged in, the service checks the local `master` working tree, including new and uncommitted source files. It does no Git synchronization. Changes in other branches or worktrees need to reach this checkout first.
- After at least 30 seconds without another change, the service tests and compiles a snapshot in a temporary directory. It discards superseded builds. Failed builds leave the launcher untouched and retry after ten minutes or sooner when the source changes.
- After ten quiet minutes it also builds portable packages for other machines locally. The first build for each target downloads its Electron runtime. Find the latest packages for Linux x64 and ARM64, Windows x64, and Intel and Apple silicon Macs in `app/redist/packages/`. The Windows and Mac archives are unsigned. The Mac archives are also unnotarized.
- Each package has a content ID. The LDtk version still identifies the project format. New commits with identical build inputs, generated files and unrelated documentation edits do not trigger packaging.

The launcher lives at `~/.local/share/ldtk-fork/LDtk-Fork.AppImage` by default. The first install selects the initial build. Later switches happen only on request, after a checksum check. For recovery, launch `LDtk-Fork-previous.AppImage` from that same directory. The builder retains the active, previous and pending builds.

| Task | Command from the repository root |
| --- | --- |
| Prepare a Linux update immediately | `npm --prefix app run build:local` |
| Prepare all platforms immediately | `npm --prefix app run build:all` |
| Read build logs | `journalctl --user -u ldtk-fork-build.service -n 80` |
| Stop automatic builds | `systemctl --user disable --now ldtk-fork-build.timer` |
| Resume automatic builds | `systemctl --user enable --now ldtk-fork-build.timer` |

## Optional GitHub build

If local packaging is unavailable and you have Actions minutes, open [Build LDtk Fork on demand](https://github.com/kiberptah/ldtk/actions/workflows/build.yml), choose **Run workflow**, select a branch and one target, and download the artifact from the completed run. Linux downloads may need their executable permission restored. This workflow runs only on manual dispatch, has a 20-minute timeout and keeps the artifact for seven days. It never publishes a release. No automated fallback spends Actions minutes.

# Fork compatibility

This fork reads OS restrictions from older projects and preserves command order. It saves unrestricted commands in the standard `customCommands` array. It saves OS-specific commands in an optional root array named `osRestrictedCommands`, with each command's original zero-based index, trigger, command text and OS.

Upstream LDtk ignores that array and may discard it on save. Use this fork to edit projects that need OS-specific commands.

# Building from source

## Requirements

 - **[Haxe compiler](https://haxe.org)**: you need an up-to-date and working Haxe install  to build LDtk.
 - **[NPM](https://nodejs.org/en/download/)**: this package manager is used for various install and packaging scripts. It is packaged with NodeJS.

## Installing required stuff

 - Open a command line **in the `ldtk` root dir**,
 - Install required Haxe libs:
 ```
 haxe setup.hxml
 ```
 - Install Electron locally and other dependencies through NPM (**IMPORTANT**: you need to be in the `app` dir):
 ```
 cd app
 npm ci
 ```

## Compiling *master* branch

First, from the root of the repo, build the electron **Main**:

```
haxe main.debug.hxml
```

This should create a `app/assets/main.js` file.

Then, build the electron **Renderer**:

```
haxe renderer.debug.hxml
```

This should create `app/assets/js/renderer.js`.

## Testing this fork

Run `npm --prefix app test` from the repository root to check the local updater and the editor without opening Electron.

## Compiling another branch

If you want to try a future version of LDtk, you can checkout branches named `dev-x.y.z` where x.y.z is version number.

**IMPORTANT**:
 - these *dev* branches might be unstables, or even broken. Therefore, it's not recommended to use, unless you plan to add or fix something on LDtk.
 - because *dev* branches might change quickly, you will need to update haxelibs often.
 - you will need to switch the *LDtk haxe API* to the **same** branch as LDtk repo. (adapt the branch name below accordingly):

```
haxelib git ldtk-haxe-api https://github.com/deepnight/ldtk-haxe-api.git dev-0.6.0
```

## Running

From a command line in the `app` folder, run:

```
npm run start
```

# Contributing

You can read the general Pull Request guidelines here:
https://github.com/deepnight/ldtk/wiki#pull-request-guidelines

# Related tools & licences

 - Tileset images: see [README](app/extraFiles/samples/README.md) in samples
 - Haxe: https://haxe.org/
 - Heaps.io: https://heaps.io/
 - Electron: https://www.electronjs.org/
 - JQuery: https://jquery.com
 - MarkedJS: https://github.com/markedjs/marked
 - SVG icons from https://material.io
 - Default palette: "*Endesga32*" by Endesga (https://lospec.com/palette-list/endesga-32)
 - Default color blind palette: "*Colorblind 16*" by FilipWorks (https://github.com/filipworksdev/colorblind-palette-16)
