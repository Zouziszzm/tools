import { commandExists, linuxDistro, platformInfo } from "./platform.js";
import * as homebrew from "./managers/homebrew.js";
import * as apt from "./managers/apt.js";
import * as pacman from "./managers/pacman.js";
import * as dnf from "./managers/dnf.js";
import * as apk from "./managers/apk.js";
import * as winget from "./managers/winget.js";
import * as scoop from "./managers/scoop.js";
import { categorizePackages } from "./safety.js";
import type {
  LinuxDistro,
  PackageManager,
  PlatformInfo,
  RemoveResult,
  SystemPackage,
} from "./types.js";

const MANAGERS: PackageManager[] = [
  {
    id: "homebrew",
    label: "Homebrew",
    platforms: ["darwin", "linux"],
    detect: () => commandExists("brew"),
    scan: homebrew.scan,
    remove: homebrew.remove,
  },
  {
    id: "apt",
    label: "APT / dpkg",
    platforms: ["linux"],
    detect: async () =>
      (await commandExists("dpkg-query")) && (await commandExists("apt-get")),
    scan: apt.scan,
    remove: apt.remove,
  },
  {
    id: "pacman",
    label: "pacman",
    platforms: ["linux"],
    detect: () => commandExists("pacman"),
    scan: pacman.scan,
    remove: pacman.remove,
  },
  {
    id: "dnf",
    label: "DNF / RPM",
    platforms: ["linux"],
    detect: async () =>
      (await commandExists("rpm")) &&
      ((await commandExists("dnf")) || (await commandExists("yum"))),
    scan: dnf.scan,
    remove: dnf.remove,
  },
  {
    id: "apk",
    label: "apk (Alpine)",
    platforms: ["linux"],
    detect: () => commandExists("apk"),
    scan: apk.scan,
    remove: apk.remove,
  },
  {
    id: "winget",
    label: "winget",
    platforms: ["win32"],
    detect: () => commandExists("winget"),
    scan: winget.scan,
    remove: winget.remove,
  },
  {
    id: "scoop",
    label: "Scoop",
    platforms: ["win32"],
    detect: () => commandExists("scoop"),
    scan: scoop.scan,
    remove: scoop.remove,
  },
];

export async function detectActiveManagers(): Promise<PackageManager[]> {
  const { os } = platformInfo();
  const active: PackageManager[] = [];
  for (const m of MANAGERS) {
    if (!m.platforms.includes(os)) continue;
    try {
      if (await m.detect()) active.push(m);
    } catch {
    }
  }
  return active;
}

export async function scanSystemPackages(): Promise<{
  packages: SystemPackage[];
  managers: string[];
  platform: PlatformInfo;
  distro: LinuxDistro | null;
}> {
  const managers = await detectActiveManagers();
  const all: SystemPackage[] = [];
  const used: string[] = [];

  for (const m of managers) {
    try {
      const pkgs = await m.scan();
      for (const pkg of pkgs) {
        all.push({
          ...pkg,
          manager: m.id,
          managerLabel: m.label,
        });
      }
      used.push(m.label);
    } catch {
    }
  }

  const categorized = categorizePackages(all);
  return {
    packages: categorized,
    managers: used,
    platform: platformInfo(),
    distro: platformInfo().isLinux ? await linuxDistro() : null,
  };
}

export async function removePackages(packages: SystemPackage[]): Promise<RemoveResult> {
  let removed = 0;
  let freed = 0;
  const failed: string[] = [];
  const blocked: string[] = [];

  const byManager = new Map<string, SystemPackage[]>();
  for (const pkg of packages) {
    if (pkg.locked) {
      blocked.push(pkg.name);
      continue;
    }
    const list = byManager.get(pkg.manager as string) || [];
    list.push(pkg);
    byManager.set(pkg.manager as string, list);
  }

  for (const [managerId, list] of byManager) {
    const m = MANAGERS.find((x) => x.id === managerId);
    if (!m) {
      for (const pkg of list) failed.push(pkg.name);
      continue;
    }
    try {
      const result = await m.remove(list);
      removed += result.removed;
      freed += result.freed;
      failed.push(...(result.failed || []));
      blocked.push(...(result.blocked || []));
    } catch {
      for (const pkg of list) failed.push(pkg.name);
    }
  }

  return { removed, freed, failed, blocked };
}

export async function scanBrew(): Promise<SystemPackage[]> {
  const { packages } = await scanSystemPackages();
  return packages.filter((p) => p.manager === "homebrew" || !p.manager);
}
