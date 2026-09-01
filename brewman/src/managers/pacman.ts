import { run } from "../utils.js";
import type { RemoveResult, SystemPackage } from "../types.js";

export async function scan(): Promise<SystemPackage[]> {
  let explicit = new Set<string>();
  try {
    const { stdout } = await run("pacman", ["-Qqe"]);
    explicit = new Set(stdout.split("\n").map((l) => l.trim()).filter(Boolean));
  } catch {
  }

  const { stdout } = await run("pacman", ["-Qi"]);
  const blocks = stdout.split("\n\n");
  const results: SystemPackage[] = [];

  for (const block of blocks) {
    if (!block.trim()) continue;
    const get = (key: string): string => {
      const m = block.match(new RegExp(`^${key}\\s*:\\s*(.+)$`, "m"));
      return m ? m[1].trim() : "";
    };
    const name = get("Name");
    if (!name) continue;
    const version = get("Version");
    const sizeStr = get("Installed Size");
    const size = parsePacmanSize(sizeStr);
    const requiredBy = get("Required By");
    const dependents =
      !requiredBy || requiredBy === "None"
        ? []
        : requiredBy.split(/\s+/).filter(Boolean);

    results.push({
      name,
      type: "pacman",
      path: `/usr`,
      size,
      version,
      leaf: explicit.has(name) && dependents.length === 0,
      dependents,
      explicit: explicit.has(name),
    });
  }
  return results;
}

function parsePacmanSize(str: string): number {
  if (!str) return 0;
  const m = str.match(/([\d.]+)\s*(B|KiB|MiB|GiB|TiB)/i);
  if (!m) return 0;
  const n = Number.parseFloat(m[1]);
  const unit = m[2].toLowerCase();
  const mult =
    unit === "b" ? 1 :
    unit === "kib" ? 1024 :
    unit === "mib" ? 1024 ** 2 :
    unit === "gib" ? 1024 ** 3 :
    unit === "tib" ? 1024 ** 4 : 1;
  return Math.round(n * mult);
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
      await run("sudo", ["pacman", "-Rs", "--noconfirm", pkg.name]);
      removed += 1;
      freed += pkg.size;
    } catch {
      failed.push(pkg.name);
    }
  }
  return { removed, freed, failed, blocked };
}
