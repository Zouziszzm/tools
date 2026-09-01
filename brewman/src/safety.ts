import type {
  CategoryMeta,
  NodeCategory,
  NodeModuleEntry,
  PkgCategory,
  SystemPackage,
} from "./types.js";
export const PROTECTED_HOMEBREW = new Set([
  "ca-certificates",
  "openssl",
  "openssl@1.1",
  "openssl@3",
  "curl",
  "git",
  "gettext",
  "glib",
  "icu4c",
  "libunistring",
  "ncurses",
  "pcre2",
  "readline",
  "sqlite",
  "xz",
  "zlib",
  "zstd",
  "libssh2",
  "libnghttp2",
  "libidn2",
  "mpdecimal",
  "expat",
  "krb5",
  "libffi",
  "pkgconf",
  "pkg-config",
  "m4",
  "autoconf",
  "automake",
  "libtool",
  "gmp",
  "ruby",
]);

export const PROTECTED_APT = new Set([
  "apt",
  "apt-utils",
  "base-files",
  "base-passwd",
  "bash",
  "bsdutils",
  "coreutils",
  "dash",
  "debianutils",
  "dpkg",
  "findutils",
  "grep",
  "gzip",
  "hostname",
  "init",
  "libc-bin",
  "libc6",
  "libgcc-s1",
  "login",
  "mount",
  "ncurses-base",
  "ncurses-bin",
  "perl-base",
  "sed",
  "systemd",
  "systemd-sysv",
  "sysvinit-utils",
  "tar",
  "util-linux",
  "sudo",
  "ubuntu-minimal",
  "ubuntu-standard",
  "linux-image-generic",
  "linux-firmware",
  "grub-efi-amd64",
  "grub2-common",
  "network-manager",
  "openssh-client",
  "ca-certificates",
  "openssl",
]);

export const PROTECTED_PACMAN = new Set([
  "base",
  "base-devel",
  "linux",
  "linux-lts",
  "linux-firmware",
  "glibc",
  "gcc-libs",
  "bash",
  "coreutils",
  "systemd",
  "pacman",
  "archlinux-keyring",
  "sudo",
  "filesystem",
  "util-linux",
  "openssl",
  "ca-certificates",
  "networkmanager",
  "grub",
]);

export const PROTECTED_RPM = new Set([
  "bash",
  "coreutils",
  "glibc",
  "systemd",
  "dnf",
  "yum",
  "rpm",
  "sudo",
  "filesystem",
  "setup",
  "openssl",
  "ca-certificates",
  "kernel",
  "kernel-core",
  "grub2",
  "NetworkManager",
]);

export const PROTECTED_APK = new Set([
  "alpine-base",
  "alpine-baselayout",
  "apk-tools",
  "busybox",
  "musl",
  "musl-utils",
  "openrc",
  "busybox-openrc",
  "ca-certificates",
  "ssl_client",
  "libcrypto3",
  "libssl3",
]);

export const PROTECTED_WINGET = new Set([
  "Microsoft.WindowsTerminal",
  "Microsoft.DesktopAppInstaller",
  "Microsoft.VCRedist.2015+.x64",
  "Microsoft.VCRedist.2015+.x86",
  "Microsoft.Edge",
  "Microsoft.EdgeWebView2Runtime",
  "Microsoft.UI.Xaml.2.8",
  "Microsoft.WindowsAppRuntime.1.5",
  "Microsoft.WindowsSDK",
]);

export const PROTECTED_SCOOP = new Set(["scoop"]);

const PROJECT_MARKERS = [
  "/Documents/Projects/",
  "/Documents/work/",
  "/Projects/",
  "/Developer/",
  "/dev/",
  "/code/",
  "/src/",
  "/repos/",
  "/workspace/",
  "/work/",
  "\\Documents\\Projects\\",
  "\\Documents\\work\\",
  "\\Projects\\",
  "\\Developer\\",
  "\\dev\\",
  "\\code\\",
  "\\repos\\",
  "\\workspace\\",
  "\\work\\",
];

const TOOLING_MARKERS = [
  "/.cursor/",
  "/.vscode/",
  "/.vscode-server/",
  "/.npm/",
  "/.pnpm-store/",
  "/.yarn/",
  "/.cache/",
  "/Library/Caches/",
  "/.local/share/",
  "\\.cursor\\",
  "\\.vscode\\",
  "\\.npm\\",
  "\\AppData\\Local\\npm-cache\\",
  "\\AppData\\Roaming\\npm\\",
];

function protectedSetFor(pkg: SystemPackage): Set<string> {
  switch (pkg.manager) {
    case "homebrew":
      return PROTECTED_HOMEBREW;
    case "apt":
      return PROTECTED_APT;
    case "pacman":
      return PROTECTED_PACMAN;
    case "dnf":
      return PROTECTED_RPM;
    case "apk":
      return PROTECTED_APK;
    case "winget":
      return PROTECTED_WINGET;
    case "scoop":
      return PROTECTED_SCOOP;
    default:
      return PROTECTED_HOMEBREW;
  }
}

export function isProtectedPackage(pkg: SystemPackage): boolean {
  if (pkg.essential) return true;
  const set = protectedSetFor(pkg);
  if (set.has(pkg.name)) return true;
  const base = String(pkg.name).split("@")[0];
  if (pkg.manager === "homebrew" && ["openssl", "icu4c", "curl", "ruby"].includes(base)) {
    return true;
  }
  if (/^linux-image|^linux-headers|^kernel-|^linux\d/.test(pkg.name)) return true;
  return false;
}

export function categorizePackages(packages: SystemPackage[]): SystemPackage[] {
  return packages.map((pkg) => {
    if (isProtectedPackage(pkg)) {
      return {
        ...pkg,
        category: "protected",
        locked: true,
        lockReason: "Critical system / OS package — blocked",
      };
    }

    const dependents = pkg.dependents ?? [];
    if (dependents.length > 0) {
      return {
        ...pkg,
        category: "dependency",
        locked: true,
        lockReason: `Required by: ${dependents.slice(0, 4).join(", ")}${
          dependents.length > 4 ? ` (+${dependents.length - 4})` : ""
        }`,
      };
    }

    if (pkg.auto) {
      return {
        ...pkg,
        category: "dependency",
        locked: true,
        lockReason: "Auto-installed dependency — remove parent package instead",
      };
    }

    if (pkg.manager === "pacman" && pkg.explicit === false) {
      return {
        ...pkg,
        category: "dependency",
        locked: true,
        lockReason: "Installed as a dependency (not explicit)",
      };
    }

    const isLeaf = pkg.leaf !== false;
    return {
      ...pkg,
      category: isLeaf ? "safe" : "dependency",
      locked: !isLeaf,
      lockReason: isLeaf ? null : "Used by other installed packages",
    };
  });
}

export function categorizeBrewPackages(
  packages: SystemPackage[],
  opts: { leaves?: string[]; dependentsMap?: Record<string, string[]> } = {}
): SystemPackage[] {
  const leaves = new Set(opts.leaves || []);
  const dependentsMap = opts.dependentsMap || {};
  return categorizePackages(
    packages.map((p) => ({
      ...p,
      manager: p.manager || "homebrew",
      leaf: leaves.has(p.name) || p.type === "cask",
      dependents: dependentsMap[p.name] ?? p.dependents ?? [],
    }))
  );
}

export function isProtectedBrew(pkg: SystemPackage): boolean {
  return isProtectedPackage({ ...pkg, manager: "homebrew" });
}

export function categorizeNodeModule(
  mod: Pick<NodeModuleEntry, "path" | "size"> & Partial<NodeModuleEntry>,
  home: string = process.env.HOME || process.env.USERPROFILE || ""
): NodeModuleEntry {
  const p = mod.path;
  const homeNorm = home || "";

  for (const marker of TOOLING_MARKERS) {
    if (p.includes(marker)) {
      return {
        ...mod,
        category: "tooling",
        locked: false,
        lockReason: null,
        label: shortenPath(p, homeNorm),
        scope: "Tooling / editor cache",
      };
    }
  }

  for (const marker of PROJECT_MARKERS) {
    if (p.includes(marker)) {
      return {
        ...mod,
        category: "projects",
        locked: false,
        lockReason: null,
        label: shortenPath(p, homeNorm),
        scope: "Project",
      };
    }
  }

  if (
    p.includes("/lib/node_modules") ||
    p.includes("\\lib\\node_modules") ||
    p.includes("/.nvm/") ||
    p.includes("/.fnm/") ||
    p.includes("/.volta/") ||
    p.includes("\\AppData\\Roaming\\npm\\node_modules")
  ) {
    return {
      ...mod,
      category: "system",
      locked: true,
      lockReason: "Global / runtime node_modules — remove via npm/nvm, not raw delete",
      label: shortenPath(p, homeNorm),
      scope: "System / global",
    };
  }

  return {
    ...mod,
    category: "other",
    locked: false,
    lockReason: null,
    label: shortenPath(p, homeNorm),
    scope: "Other",
  };
}

export function categorizeNodeModules(
  modules: Pick<NodeModuleEntry, "path" | "size">[],
  home?: string
): NodeModuleEntry[] {
  return modules.map((m) => categorizeNodeModule(m, home));
}

function shortenPath(p: string, home: string): string {
  if (home && p.startsWith(home)) return "~" + p.slice(home.length);
  return p;
}

export const PKG_CATEGORY_META: Record<PkgCategory, CategoryMeta> = {
  safe: {
    id: "safe",
    title: "Safe to remove",
    hint: "User-installed packages with no dependents",
  },
  dependency: {
    id: "dependency",
    title: "Dependencies (locked)",
    hint: "Needed by other packages — cannot remove here",
  },
  protected: {
    id: "protected",
    title: "Protected (locked)",
    hint: "OS / TLS / toolchain essentials — blocked",
  },
};

export const BREW_CATEGORY_META = PKG_CATEGORY_META;

export const NODE_CATEGORY_META: Record<NodeCategory, CategoryMeta> = {
  projects: {
    id: "projects",
    title: "Project node_modules",
    hint: "Under Projects / work / code — safe to delete & reinstall",
  },
  tooling: {
    id: "tooling",
    title: "Tooling / editor",
    hint: "Cursor, caches, npm stores — usually regenerable",
  },
  system: {
    id: "system",
    title: "System / global (locked)",
    hint: "Global runtime installs — blocked from raw delete",
  },
  other: {
    id: "other",
    title: "Other",
    hint: "Elsewhere on disk — review before deleting",
  },
};
