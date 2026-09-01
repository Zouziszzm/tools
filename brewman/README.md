# brewman

Terminal UI to list system packages and `node_modules`, show disk usage, and remove them safely.

Supports macOS (Homebrew), Linux (APT, pacman, DNF/YUM, apk), and Windows (winget, Scoop).

Part of [Zouziszzm/tools](https://github.com/Zouziszzm/tools).

## Install

Not in official Homebrew or official Scoop. A plain `brew install brewman` or `scoop install brewman` will not work until you add this repo as a tap/bucket.

### Homebrew (macOS / Linux)

Pass the repo URL. Without it, Homebrew looks for `zouziszzm/homebrew-tools`, which does not exist. `brew trust` is required for this third-party tap.

```bash
brew tap zouziszzm/tools https://github.com/Zouziszzm/tools
brew trust zouziszzm/tools
brew install brewman
```

### Scoop (Windows)

Not in Scoop Main/Extras. This repo is the bucket.

```powershell
scoop bucket add zouziszzm https://github.com/Zouziszzm/tools
scoop install brewman
```

### From source

```bash
git clone https://github.com/Zouziszzm/tools.git
cd tools/brewman
npm install
npm run build
npm link
```

Requires Node.js 18+.

## Usage

```bash
brewman                 # interactive UI
brewman scan            # text inventory
brewman pkgs            # system packages only
brewman node            # node_modules only
brewman node -p ~/code --min-size 50
```

### Keys

| Key | Action |
|-----|--------|
| `j` / `k` | Move |
| `space` | Toggle select |
| `a` / `A` | Select all / clear tab |
| `enter` | Remove (`y` / `n`) |
| `h` / `l` | Switch tabs |
| `1`–`9` | Jump to tab |
| `q` / `Esc` | Quit |

`[#]` rows are locked (dependencies or OS-critical). They cannot be selected.

### Categories

- **Safe** — leaf / user-installed packages
- **Dependencies** — required by something else (locked)
- **Protected** — OS / toolchain essentials (locked)
- **Project / Tooling / Other node_modules** — scoped by path; global runtimes are locked

## Safety

- Protected denylists per package manager
- Dependency / auto-installed packages are locked
- Confirmation before delete
- Only deletes folders named `node_modules`
- Linux uninstalls go through the native manager (`sudo` when required)

Still: removing a “safe” leaf you still use can break apps. Prefer project `node_modules` first.

## Development

```bash
npm install
npm run build
npm run dev
```

See [CONTRIBUTING.md](./CONTRIBUTING.md). Use Docker for package-manager experiments so you do not touch your host.

## License

MIT

Creator: [Zouziszzm](https://github.com/Zouziszzm)
