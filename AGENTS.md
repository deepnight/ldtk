# Working on LDtk Fork

- A Linux user timer packages the working tree of the installed `master` checkout, including uncommitted edits. Leave generated bundles, AppImages and ZIPs out of Git. Other worktrees or branches only supply updates after changes reach that checkout.
- Run `npm --prefix app test` for the headless checks. After changing editor features in the installed checkout, use `npm --prefix app run build:local` to prepare the update immediately. The builder coalesces identical inputs and shares a lock with the timer. Leave installation and restart to the user.
- Keep build inputs in `scripts/build.cjs` current when adding new source directories or compile-time assets. If dependencies change, update the lockfile or Haxe pins and install the matching versions locally.
- Keep GitHub Actions manual. Routine feature changes should use the local builder. Never bump the LDtk project format version just to identify a build.
