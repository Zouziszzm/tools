import fs from "node:fs/promises";
import path from "node:path";
import { dirSize, pathExists, run } from "../utils.js";
import { platformInfo } from "../platform.js";
import type { RemoveResult, SystemPackage } from "../types.js";

export async function scan(): Promise<SystemPackage[]> {
  const home = platformInfo().home;
  const appsRoot = path.join(home, "scoop", "apps");
  if (!(await pathExists(appsRoot))) return [];

  const entries = await fs.readdir(appsRoot, { withFileTypes: true });
  const results: SystemPackage[] = [];

  for (const ent of entries) {
    if (!ent.isDirectory()) continue;
    if (ent.name === "scoop") continue;
    const appPath = path.join(appsRoot, ent.name);
    const size = await dirSize(appPath);
    results.push({
      name: ent.name,
      type: "scoop",
      path: appPath,
      size,
      version: null,
      leaf: true,
      dependents: [],
    });
  }
  return results;
}

export async function remove(packages: SystemPackage[]): Promise<RemoveResult> {
  let removed = 0;
  let freed = 0;
  const failed: string[] = [];
  const blocked: string[] = [];

  for (const pkg of packages) {
    if (pkg.locked) {
      blocked.push(pkg.name);
      continue;
    }
    try {
      await run("scoop", ["uninstall", pkg.name]);
      removed += 1;
      freed += pkg.size;
    } catch {
      failed.push(pkg.name);
    }
  }
  return { removed, freed, failed, blocked };
}
