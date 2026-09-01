import fs from "node:fs/promises";
import path from "node:path";
import { dirSize, pathExists, run } from "../utils.js";
import type { RemoveResult, SystemPackage } from "../types.js";

interface BrewRuntimeDep {
  full_name?: string;
  name?: string;
}

interface BrewFormula {
  name: string;
  dependencies?: string[];
  recommended_dependencies?: string[];
  optional_dependencies?: string[];
  installed?: Array<{
    version?: string;
    runtime_dependencies?: Array<string | BrewRuntimeDep>;
  }>;
}

interface BrewCask {
  token?: string;
  full_token?: string;
  name?: string[];
  installed?: string[];
}

interface BrewInfo {
  formulae?: BrewFormula[];
  casks?: BrewCask[];
}

async function brewPrefix(): Promise<string> {
  try {
    const { stdout } = await run("brew", ["--prefix"]);
    return stdout.trim();
  } catch {
    return process.platform === "darwin" ? "/opt/homebrew" : "/home/linuxbrew/.linuxbrew";
  }
}

async function listInstalled(): Promise<BrewInfo> {
  try {
    const { stdout } = await run("brew", ["info", "--json=v2", "--installed"]);
    return JSON.parse(stdout) as BrewInfo;
  } catch {
    return { formulae: [], casks: [] };
  }
}

async function listLeaves(): Promise<string[]> {
  try {
    const { stdout } = await run("brew", ["leaves"]);
    return stdout.split("\n").map((l) => l.trim()).filter(Boolean);
  } catch {
    return [];
  }
}

function buildDependentsMap(formulae: BrewFormula[]): Record<string, string[]> {
  const dependents: Record<string, string[]> = Object.create(null);
  for (const formula of formulae) {
    const name = formula.name;
    const allDeps = new Set(
      [
        ...(formula.dependencies ?? []),
        ...(formula.recommended_dependencies ?? []),
        ...(formula.optional_dependencies ?? []),
      ].map(String)
    );
    for (const rd of formula.installed?.[0]?.runtime_dependencies ?? []) {
      const depName = typeof rd === "string" ? rd : rd.full_name || rd.name;
      if (depName) allDeps.add(String(depName).split("/").pop()!);
    }
    for (const dep of allDeps) {
      const depKey = String(dep).includes("/") ? String(dep).split("/").pop()! : String(dep);
      if (!dependents[depKey]) dependents[depKey] = [];
      if (!dependents[depKey].includes(name)) dependents[depKey].push(name);
    }
  }
  return dependents;
}

async function resolveExistingDir(candidate: string): Promise<string | null> {
  if (await pathExists(candidate)) {
    const stat = await fs.stat(candidate);
    if (stat.isDirectory()) return candidate;
  }
  const parent = path.dirname(candidate);
  if (await pathExists(parent)) {
    const stat = await fs.stat(parent);
    if (stat.isDirectory()) return parent;
  }
  return null;
}

export async function scan(): Promise<SystemPackage[]> {
  const prefix = await brewPrefix();
  const [info, leaves] = await Promise.all([listInstalled(), listLeaves()]);
  const dependentsMap = buildDependentsMap(info.formulae ?? []);
  const results: SystemPackage[] = [];

  for (const formula of info.formulae ?? []) {
    const name = formula.name;
    const version = formula.installed?.[0]?.version;
    const candidate = version
      ? path.join(prefix, "Cellar", name, String(version))
      : path.join(prefix, "Cellar", name);
    const pkgPath = await resolveExistingDir(candidate);
    const size = pkgPath ? await dirSize(pkgPath) : 0;
    results.push({
      name,
      type: "formula",
      path: pkgPath ?? candidate,
      size,
      version: version ?? null,
      leaf: leaves.includes(name),
      dependents: dependentsMap[name] ?? [],
    });
  }

  for (const cask of info.casks ?? []) {
    const name = cask.token || cask.full_token || cask.name?.[0];
    if (!name) continue;
    const candidate = path.join(prefix, "Caskroom", name);
    const pkgPath = await resolveExistingDir(candidate);
    const size = pkgPath ? await dirSize(pkgPath) : 0;
    results.push({
      name,
      type: "cask",
      path: pkgPath ?? candidate,
      size,
      version: cask.installed?.[0] ?? null,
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
      const args =
        pkg.type === "cask"
          ? ["uninstall", "--cask", pkg.name]
          : ["uninstall", "--formula", pkg.name];
      await run("brew", args);
      removed += 1;
      freed += pkg.size;
    } catch {
      failed.push(pkg.name);
    }
  }
  return { removed, freed, failed, blocked };
}
