# Contributing

Thanks for helping out. Keep changes small, keep safety locks conservative, and test in Docker when you touch package managers.

## Setup

```bash
git clone https://github.com/Zouziszzm/brewman.git
cd brewman
npm install
npm run build
npm link
brewman --help
```

Node.js 18+ required.

## Branch workflow

1. Fork the repo
2. Create a branch: `git checkout -b feat/short-name`
3. Make changes
4. Run checks (below)
5. Open a PR against `main`

Commit messages: short imperative subject is enough (`Add pacman size parsing`).

## What to test on your machine

Safe on the host:

```bash
brewman scan
brewman node -p "$(pwd)" --depth 3
npm run build
```

Do **not** uninstall real system packages on your daily driver while developing.

## Docker (preferred for package-manager work)

Use containers so APT/pacman/apk experiments cannot break your host.

### Build helper images

```bash
docker build -f docker/Dockerfile.debian -t brewman-debian .
docker build -f docker/Dockerfile.alpine -t brewman-alpine .
```

### Run scan inside the container

```bash
docker run --rm -it brewman-debian brewman scan
docker run --rm -it brewman-alpine brewman scan
```

Interactive TUI needs a TTY:

```bash
docker run --rm -it brewman-debian brewman
```

### Guidelines for Docker tests

- Prefer `brewman scan` and UI navigation over real uninstalls
- If you must test removal, install a disposable package first (e.g. `cowsay`), then remove only that package through brewman
- Never mount your host root filesystem into the container for uninstall tests
- Document the distro image you used in the PR

## Pull request checklist

- [ ] `npm run build` passes
- [ ] Touched managers tested in Docker (or explained why not)
- [ ] New protected packages added when introducing risky uninstall paths
- [ ] README / help text updated if CLI behavior changed
- [ ] No secrets or local paths committed

## Safety policy for PRs

If unsure whether a package should be removable, **lock it**.

Opening up a previously protected package needs a clear reason in the PR description.

## Issues

Bug reports: OS, package manager, command run, and expected vs actual result.

Feature requests: the problem first, then the proposed UX.
