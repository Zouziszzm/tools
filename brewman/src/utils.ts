import { execFile } from "node:child_process";
import type { ExecFileOptions } from "node:child_process";
import { promisify } from "node:util";
import fs from "node:fs/promises";
import path from "node:path";
import * as p from "@clack/prompts";

const execFileAsync = promisify(execFile);

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return "0 B";
  const units = ["B", "KB", "MB", "GB", "TB"];
  const i = Math.min(
    Math.floor(Math.log(bytes) / Math.log(1024)),
    units.length - 1
  );
  const value = bytes / 1024 ** i;
  return `${value.toFixed(value >= 10 || i === 0 ? 0 : 1)} ${units[i]}`;
}

export function sortBySize<T extends { size: number }>(items: T[]): T[] {
  return [...items].sort((a, b) => b.size - a.size);
}

export function printTable(
  rows: Record<string, string | number | undefined | null>[],
  columns: string[]
): void {
  if (rows.length === 0) {
    console.log("  (empty)");
    return;
  }

  const widths = Object.fromEntries(
    columns.map((col) => [
      col,
      Math.max(col.length, ...rows.map((r) => String(r[col] ?? "").length)),
    ])
  );

  const header = columns.map((col) => col.toUpperCase().padEnd(widths[col])).join("  ");
  console.log(`  ${header}`);
  console.log(`  ${columns.map((col) => "-".repeat(widths[col])).join("  ")}`);

  for (const row of rows) {
    const line = columns
      .map((col) => String(row[col] ?? "").padEnd(widths[col]))
      .join("  ");
    console.log(`  ${line}`);
  }
}

export async function dirSize(dir: string): Promise<number> {
  try {
    const { stdout } = await execFileAsync("du", ["-sk", dir], {
      maxBuffer: 10 * 1024 * 1024,
    });
    const kb = Number.parseInt(stdout.trim().split(/\s+/)[0], 10);
    if (Number.isFinite(kb)) return kb * 1024;
  } catch {
  }

  return await walkSize(dir);
}

async function walkSize(dir: string): Promise<number> {
  let total = 0;
  let entries;
  try {
    entries = await fs.readdir(dir, { withFileTypes: true });
  } catch {
    return 0;
  }
  for (const ent of entries) {
    const full = path.join(dir, ent.name);
    try {
      if (ent.isDirectory()) total += await walkSize(full);
      else if (ent.isFile()) {
        const st = await fs.stat(full);
        total += st.size;
      }
    } catch {
    }
  }
  return total;
}

export async function pathExists(target: string): Promise<boolean> {
  try {
    await fs.access(target);
    return true;
  } catch {
    return false;
  }
}

export async function confirmRemove(label: string): Promise<boolean> {
  const ok = await p.confirm({
    message: `Permanently remove ${label}?`,
    initialValue: false,
  });
  if (p.isCancel(ok)) return false;
  return Boolean(ok);
}

export function expandHome(input?: string | null): string {
  const home = process.env.HOME || process.env.USERPROFILE || "";
  if (!input) return home;
  if (input === "~") return home;
  if (input.startsWith("~/") || input.startsWith("~\\")) {
    return path.join(home, input.slice(2));
  }
  return input;
}

export async function run(
  cmd: string,
  args: string[],
  options: ExecFileOptions = {}
): Promise<{ stdout: string; stderr: string }> {
  const { stdout, stderr } = await execFileAsync(cmd, args, {
    maxBuffer: 20 * 1024 * 1024,
    windowsHide: true,
    shell: process.platform === "win32",
    ...options,
  });
  return { stdout: stdout?.toString() ?? "", stderr: stderr?.toString() ?? "" };
}
