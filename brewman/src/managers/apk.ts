import { run } from "../utils.js";
import type { RemoveResult, SystemPackage } from "../types.js";

export async function scan(): Promise<SystemPackage[]> {
  const { stdout } = await run("apk", ["info", "-v"]);
  const results: SystemPackage[] = [];

  for (const line of stdout.split("\n")) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    const m = trimmed.match(/^(.+)-(\d.*)$/);
    const name = m ? m[1] : trimmed;
    const version = m ? m[2] : "";
    let size = 0;
    try {
      const { stdout: info } = await run("apk", ["info", "-s", name]);
      const sm = info.match(/([\d.]+)\s*(KiB|MiB|GiB|B)/i);
      if (sm) {
        const n = Number.parseFloat(sm[1]);
        const unit = sm[2].toLowerCase();
        size = Math.round(
          n *
            (unit === "b" ? 1 : unit === "kib" ? 1024 : unit === "mib" ? 1024 ** 2 : 1024 ** 3)
        );
      }
    } catch {
    }
    results.push({
      name,
      type: "apk",
      path: "",
      size,
      version,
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
      await run("sudo", ["apk", "del", pkg.name]);
      removed += 1;
      freed += pkg.size;
    } catch {
      failed.push(pkg.name);
    }
  }
  return { removed, freed, failed, blocked };
}
