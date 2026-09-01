import { run } from "../utils.js";
import type { RemoveResult, SystemPackage } from "../types.js";

export async function scan(): Promise<SystemPackage[]> {
  let manual = new Set<string>();
  try {
    const { stdout } = await run("apt-mark", ["showmanual"]);
    manual = new Set(stdout.split("\n").map((l) => l.trim()).filter(Boolean));
  } catch {
  }

  let essential = new Set<string>();
  try {
    const { stdout } = await run("dpkg-query", [
      "-W",
      "-f=${Package}\t${Essential}\n",
    ]);
    for (const line of stdout.split("\n")) {
      const [name, ess] = line.split("\t");
      if (name && ess === "yes") essential.add(name);
    }
  } catch {
  }

  const { stdout } = await run("dpkg-query", [
    "-W",
    "-f=${Package}\t${Version}\t${Installed-Size}\t${Status}\n",
  ]);

  const results: SystemPackage[] = [];
  for (const line of stdout.split("\n")) {
    if (!line.trim()) continue;
    const [name, version, sizeKb, status] = line.split("\t");
    if (!name || !status?.includes("installed")) continue;
    const size = (Number.parseInt(sizeKb, 10) || 0) * 1024;
    const isManual = manual.has(name);
    const isEssential = essential.has(name);
    results.push({
      name,
      type: "deb",
      path: `/var/lib/dpkg/info/${name}.list`,
      size,
      version,
      leaf: isManual && !isEssential,
      dependents: [],
      essential: isEssential,
      auto: !isManual,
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
    if (pkg.locked || pkg.essential) {
      blocked.push(pkg.name);
      continue;
    }
    try {
      await run("sudo", ["apt-get", "remove", "-y", pkg.name]);
      removed += 1;
      freed += pkg.size;
    } catch {
      failed.push(pkg.name);
    }
  }
  return { removed, freed, failed, blocked };
}
