import { run } from "../utils.js";
import { commandExists } from "../platform.js";
import type { RemoveResult, SystemPackage } from "../types.js";

export async function scan(): Promise<SystemPackage[]> {
  const { stdout } = await run("rpm", [
    "-qa",
    "--queryformat",
    "%{NAME}\t%{VERSION}-%{RELEASE}\t%{SIZE}\n",
  ]);

  let userInstalled = new Set<string>();
  if (await commandExists("dnf")) {
    try {
      const { stdout: u } = await run("dnf", [
        "repoquery",
        "--userinstalled",
        "--qf",
        "%{name}",
      ]);
      userInstalled = new Set(u.split("\n").map((l) => l.trim()).filter(Boolean));
    } catch {
    }
  }

  const results: SystemPackage[] = [];
  for (const line of stdout.split("\n")) {
    if (!line.trim()) continue;
    const [name, version, sizeStr] = line.split("\t");
    if (!name) continue;
    const size = Number.parseInt(sizeStr, 10) || 0;
    const leaf = userInstalled.size ? userInstalled.has(name) : true;
    results.push({
      name,
      type: "rpm",
      path: "",
      size,
      version,
      leaf,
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
  const bin = (await commandExists("dnf")) ? "dnf" : "yum";

  for (const pkg of packages) {
    if (pkg.locked) {
      blocked.push(pkg.name);
      continue;
    }
    try {
      await run("sudo", [bin, "remove", "-y", pkg.name]);
      removed += 1;
      freed += pkg.size;
    } catch {
      failed.push(pkg.name);
    }
  }
  return { removed, freed, failed, blocked };
}
