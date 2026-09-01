# tools

Dev tools monorepo.

## Packages

| Path | Description |
|------|-------------|
| [`brewman/`](./brewman) | System packages + `node_modules` cleaner (TUI) |

## Install brewman

### Homebrew (macOS / Linux)

```bash
brew tap zouziszzm/tools https://github.com/Zouziszzm/tools
brew trust zouziszzm/tools
brew install brewman
```

### Scoop (Windows)

```powershell
scoop bucket add zouziszzm https://github.com/Zouziszzm/tools
scoop install brewman
```

Packaging sources: [`packagers/`](./packagers).
