import { run } from "../utils.js";
import type { RemoveResult, SystemPackage } from "../types.js";

export async function scan(): Promise<SystemPackage[]> {
  const { stdout } = await run("winget", [
    "list",
    "--accept-source-agreements",
    "--disable-interactivity",
  ]);

  const lines = stdout.split("\n");
  let start = 0;
  for (let i = 0; i < lines.length; i++) {
    if (/^-{3,}/.test(lines[i].trim()) || lines[i].includes("---")) {
      start = i + 1;
      break;
    }
  }

  const results: SystemPackage[] = [];
  for (const line of lines.slice(start)) {
    if (!line.trim()) continue;
    const parts = line.trim().split(/\s{2,}/);
    if (parts.length < 2) continue;
    const name = parts[0];
    const id = parts[1];
    const version = parts[2] || "";
    if (!id || id === "Id") continue;
    results.push({
      name: id,
      displayName: name,
      type: "winget",
      path: "",
      size: 0,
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
      await run("winget", [
        "uninstall",
        "--id",
        pkg.name,
        "--silent",
        "--accept-source-agreements",
        "--disable-interactivity",
      ]);
      removed += 1;
      freed += pkg.size;
    } catch {
      failed.push(pkg.name);
    }
  }
  return { removed, freed, failed, blocked };
}
