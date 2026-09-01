import { access } from "node:fs/promises";
import { constants } from "node:fs";
import path from "node:path";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import type { LinuxDistro, PlatformInfo } from "./types.js";

const execFileAsync = promisify(execFile);

export function platformInfo(): PlatformInfo {
  const os = process.platform as NodeJS.Platform;
  return {
    os,
    isMac: os === "darwin",
    isLinux: os === "linux",
    isWindows: os === "win32",
    home: process.env.HOME || process.env.USERPROFILE || "",
    pathSep: path.sep,
  };
}

export async function commandExists(cmd: string): Promise<boolean> {
  try {
    if (process.platform === "win32") {
      await execFileAsync("where", [cmd], { windowsHide: true });
      return true;
    }
    await execFileAsync("which", [cmd]);
    return true;
  } catch {
    return false;
  }
}

export async function fileExists(filePath: string): Promise<boolean> {
  try {
    await access(filePath, constants.F_OK);
    return true;
  } catch {
    return false;
  }
}

export async function linuxDistro(): Promise<LinuxDistro> {
  try {
    const { readFile } = await import("node:fs/promises");
    const text = await readFile("/etc/os-release", "utf8");
    const data: Record<string, string> = {};
    for (const line of text.split("\n")) {
      const m = line.match(/^([A-Z_]+)=(.*)$/);
      if (!m) continue;
      data[m[1]] = m[2].replace(/^"|"$/g, "");
    }
    return {
      id: (data.ID || "").toLowerCase(),
      like: (data.ID_LIKE || "").toLowerCase(),
      name: data.PRETTY_NAME || data.NAME || "Linux",
    };
  } catch {
    return { id: "", like: "", name: "Linux" };
  }
}
