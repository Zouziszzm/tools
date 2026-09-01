# packagers

Install definitions for tools in this monorepo.

| Path | Channel |
|------|---------|
| [`homebrew/`](./homebrew) | Homebrew tap formulae |
| [`scoop/`](./scoop) | Scoop manifests |
| [`aur/`](./aur) | Arch PKGBUILD templates |

These are third-party definitions, not official Homebrew or Scoop packages. Users must tap/add this repo first.

Root copies required by those tools:

- `Formula/` — so `brew tap zouziszzm/tools https://github.com/Zouziszzm/tools` works
- `brewman.json` — so `scoop bucket add zouziszzm https://github.com/Zouziszzm/tools` works

Keep `packagers/` and the root copies in sync when bumping versions.
