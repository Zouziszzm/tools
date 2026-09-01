# Scoop

Canonical manifest: [`brewman.json`](./brewman.json)

Also mirrored at repo root `brewman.json` for using this monorepo as a bucket.

## Install

Not in official Scoop (Main/Extras). `scoop install brewman` alone will not work until this repo is added as a bucket.

```powershell
scoop bucket add zouziszzm https://github.com/Zouziszzm/tools
scoop install brewman
```

Or without a bucket:

```powershell
scoop install https://raw.githubusercontent.com/Zouziszzm/tools/main/brewman.json
```

## Bump a version

1. Tag `brewman-vX.Y.Z` on this repo
2. Update `version` / `url` / `hash` / `extract_dir` here and in root `brewman.json`
3. Commit and push
