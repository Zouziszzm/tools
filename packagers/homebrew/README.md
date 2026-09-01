# Homebrew

Canonical formula: [`Formula/brewman.rb`](./Formula/brewman.rb)

Also mirrored at repo root `Formula/brewman.rb` for tapping this monorepo.

## Install

```bash
brew tap zouziszzm/tools https://github.com/Zouziszzm/tools
brew trust zouziszzm/tools
brew install brewman
```

Or without tapping:

```bash
brew install --formula https://raw.githubusercontent.com/Zouziszzm/tools/main/Formula/brewman.rb
```

## Bump a version

1. Tag `brewman-vX.Y.Z` on this repo
2. Update `url` / `sha256` in `Formula/brewman.rb` and root `Formula/brewman.rb`
3. Commit and push
