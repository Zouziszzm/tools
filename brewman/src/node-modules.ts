import fs from "node:fs/promises";
import path from "node:path";
import { dirSize, expandHome } from "./utils.js";
import { categorizeNodeModules } from "./safety.js";
import { platformInfo } from "./platform.js";
import type { NodeModuleEntry, RemoveResult } from "./types.js";

const SKIP_DIR_NAMES = new Set([
  ".Trash",
  ".trash",
  ".cache",
  ".npm",
  ".pnpm-store",
  ".yarn",
  ".git",
  "Library",
  "Pictures",
  "Movies",
  "Music",
  "Applications",
  "AppData",
  "Windows",
  "System32",
  "$Recycle.Bin",
  "node_modules",
]);

async function walkFindNodeModules(root: string, maxDepth: number): Promise<string[]> {
  const found: string[] = [];

  async function walk(dir: string, depth: number): Promise<void> {
    if (depth > maxDepth) return;
    let entries;
    try {
      entries = await fs.readdir(dir, { withFileTypes: true });
    } catch {
      return;
    }

    for (const ent of entries) {
      if (!ent.isDirectory()) continue;
      const name = ent.name;
      if (name === "node_modules") {
        found.push(path.join(dir, name));
        continue;
      }
      if (SKIP_DIR_NAMES.has(name)) continue;
      if (name.startsWith(".") && name !== ".cursor" && name !== ".config") {
        continue;
      }
      await walk(path.join(dir, name), depth + 1);
    }
  }

  await walk(root, 0);
  return found;
}

function isNestedNodeModules(dirPath: string): boolean {
  const parts = dirPath.split(/[/\\]/);
  let count = 0;
  for (const part of parts) {
    if (part === "node_modules") count += 1;
    if (count > 1) return true;
  }
  return false;
}

export async function scanNodeModules({
  root,
  depth = 6,
  minSizeMb = 0,
}: {
  root?: string;
  depth?: number;
  minSizeMb?: number;
} = {}): Promise<NodeModuleEntry[]> {
  const { home } = platformInfo();
  const searchRoot = expandHome(root || home);
  const minBytes = Number(minSizeMb) * 1024 * 1024;

  let found: string[] = [];
  try {
    found = await walkFindNodeModules(searchRoot, depth);
  } catch {
    found = [];
  }

  found = found.filter((p) => !isNestedNodeModules(p));

  const results: { path: string; size: number }[] = [];
  const concurrency = 8;
  let index = 0;

  async function worker(): Promise<void> {
    while (index < found.length) {
      const current = found[index++];
      const size = await dirSize(current);
      if (size >= minBytes) {
        results.push({ path: current, size });
      }
    }
  }

  await Promise.all(
    Array.from({ length: Math.min(concurrency, found.length || 1) }, () => worker())
  );

  return categorizeNodeModules(results, home);
}

export async function removeNodeModules(folders: NodeModuleEntry[]): Promise<RemoveResult> {
  let removed = 0;
  let freed = 0;
  const failed: string[] = [];
  const blocked: string[] = [];

  for (const folder of folders) {
    if (folder.locked) {
      blocked.push(folder.path);
      continue;
    }
    try {
      if (path.basename(folder.path) !== "node_modules") {
        failed.push(folder.path);
        continue;
      }
      await fs.rm(folder.path, { recursive: true, force: true });
      removed += 1;
      freed += folder.size;
    } catch {
      failed.push(folder.path);
    }
  }

  return { removed, freed, failed, blocked };
}
