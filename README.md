# tools

Dev tools monorepo.

## Packages

| Path | Description |
|------|-------------|
| [`brewman/`](./brewman) | System packages + `node_modules` cleaner (TUI) |

## Install brewman

Homebrew:

```bash
brew tap zouziszzm/tools https://github.com/Zouziszzm/tools
brew trust zouziszzm/tools
brew install brewman
```

Scoop:

```powershell
scoop bucket add zouziszzm https://github.com/Zouziszzm/tools
scoop install brewman
```

Packaging sources: [`packagers/`](./packagers).
