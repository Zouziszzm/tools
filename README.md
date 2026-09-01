# tools

Dev tools monorepo.

## Packages

| Path | Description |
|------|-------------|
| [`brewman/`](./brewman) | System packages + `node_modules` cleaner (TUI) |

## Install brewman

Not in official Homebrew (`homebrew/core`) or official Scoop buckets. `brew install brewman` / `scoop install brewman` alone will fail until you add this repo.

### Homebrew (macOS / Linux)

The GitHub URL is required. Without it, Homebrew looks for `zouziszzm/homebrew-tools`, which does not exist. `brew trust` is required on current Homebrew for third-party taps.

```bash
brew tap zouziszzm/tools https://github.com/Zouziszzm/tools
brew trust zouziszzm/tools
brew install brewman
```

### Scoop (Windows)

This repo is the Scoop bucket (`brewman.json` at the repo root). Add it first, then install.

```powershell
scoop bucket add zouziszzm https://github.com/Zouziszzm/tools
scoop install brewman
```

Packaging sources: [`packagers/`](./packagers).
