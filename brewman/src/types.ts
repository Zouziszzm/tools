export type PackageManagerId =
  | "homebrew"
  | "apt"
  | "pacman"
  | "dnf"
  | "apk"
  | "winget"
  | "scoop";

export type PkgCategory = "safe" | "dependency" | "protected";
export type NodeCategory = "projects" | "tooling" | "system" | "other";

export interface SystemPackage {
  name: string;
  displayName?: string;
  type: string;
  path: string;
  size: number;
  version?: string | null;
  manager?: PackageManagerId | string;
  managerLabel?: string;
  leaf?: boolean;
  dependents?: string[];
  essential?: boolean;
  auto?: boolean;
  explicit?: boolean;
  category?: PkgCategory;
  locked?: boolean;
  lockReason?: string | null;
}

export interface NodeModuleEntry {
  path: string;
  size: number;
  category?: NodeCategory;
  locked?: boolean;
  lockReason?: string | null;
  label?: string;
  scope?: string;
}

export interface RemoveResult {
  removed: number;
  freed: number;
  failed: string[];
  blocked: string[];
}

export interface PackageManager {
  id: PackageManagerId;
  label: string;
  platforms: NodeJS.Platform[];
  detect: () => Promise<boolean> | boolean;
  scan: () => Promise<SystemPackage[]>;
  remove: (packages: SystemPackage[]) => Promise<RemoveResult>;
}

export interface PlatformInfo {
  os: NodeJS.Platform;
  isMac: boolean;
  isLinux: boolean;
  isWindows: boolean;
  home: string;
  pathSep: string;
}

export interface LinuxDistro {
  id: string;
  like: string;
  name: string;
}

export interface CategoryMeta {
  id: string;
  title: string;
  hint: string;
}
