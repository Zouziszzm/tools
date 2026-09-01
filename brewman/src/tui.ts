import chalk from "chalk";
import { formatBytes, sortBySize } from "./utils.js";
import { removePackages } from "./packages.js";
import { removeNodeModules } from "./node-modules.js";
import { PKG_CATEGORY_META, NODE_CATEGORY_META } from "./safety.js";
import type { NodeModuleEntry, PkgCategory, NodeCategory, SystemPackage } from "./types.js";

const ESC = "\x1b";
const HIDE_CURSOR = `${ESC}[?25l`;
const SHOW_CURSOR = `${ESC}[?25h`;
const CLEAR = `${ESC}[2J${ESC}[H`;

interface TuiItem {
  kind: "pkg" | "node";
  id: string;
  name: string;
  detail: string;
  note: string;
  size: number;
  locked: boolean;
  lockReason?: string | null;
  raw: SystemPackage | NodeModuleEntry;
}

interface TuiTab {
  id: string;
  title: string;
  hint: string;
  items: TuiItem[];
  total: number;
}

interface ConfirmState {
  items: TuiItem[];
  total: number;
}

interface TuiState {
  tabIndex: number;
  cursor: number;
  scroll: number;
  selected: Set<string>;
  status: string;
  busy: boolean;
  confirm: ConfirmState | null;
}

function stripAnsi(str: string): string {
  return str.replace(/\x1b\[[0-9;]*m/g, "");
}

function pad(str: string, width: number): string {
  const visible = stripAnsi(str).length;
  if (visible >= width) {
    const plain = stripAnsi(str);
    return plain.slice(0, Math.max(0, width - 1)) + "…";
  }
  return str + " ".repeat(width - visible);
}

function write(str: string): void {
  process.stdout.write(str);
}

export async function runTui({
  packages,
  brewPackages,
  nodeModules,
  managers,
}: {
  packages?: SystemPackage[];
  brewPackages?: SystemPackage[];
  nodeModules?: NodeModuleEntry[];
  managers?: string[];
}): Promise<void> {
  const pkgList = packages || brewPackages || [];
  const tabs = buildTabs(pkgList, nodeModules || [], managers);
  if (tabs.length === 0) {
    console.log(chalk.yellow("Nothing found to manage."));
    return;
  }

  const state: TuiState = {
    tabIndex: 0,
    cursor: 0,
    scroll: 0,
    selected: new Set(),
    status: "j/k move · space select · a all · A none · enter remove · q quit",
    busy: false,
    confirm: null,
  };

  const cleanup = () => {
    if (process.stdin.isTTY) process.stdin.setRawMode(false);
    write(SHOW_CURSOR + CLEAR);
  };

  const render = () => draw(state, tabs);

  return new Promise((resolve) => {
    if (!process.stdin.isTTY) {
      console.error("Interactive UI needs a TTY. Use brewman scan instead.");
      resolve();
      return;
    }

    write(HIDE_CURSOR);
    process.stdin.setRawMode(true);
    process.stdin.resume();
    process.stdin.setEncoding("utf8");

    const onResize = () => render();
    process.stdout.on("resize", onResize);
    render();

    const onData = async (key: string) => {
      if (state.busy) return;

      if (key === "\u0003") {
        cleanup();
        process.stdout.off("resize", onResize);
        process.stdin.off("data", onData);
        resolve();
        process.exit(0);
      }

      if (state.confirm) {
        await handleConfirm(key, state, tabs, cleanup, onResize, onData, resolve, render);
        return;
      }

      const tab = tabs[state.tabIndex];
      const items = tab.items;

      if (key === "q" || key === "Q" || key === "\u001b") {
        cleanup();
        process.stdout.off("resize", onResize);
        process.stdin.off("data", onData);
        resolve();
        return;
      }

      if (key === "\t" || key === "l" || key === "L") {
        state.tabIndex = (state.tabIndex + 1) % tabs.length;
        state.cursor = 0;
        state.scroll = 0;
        render();
        return;
      }

      if (key === "h" || key === "H") {
        state.tabIndex = (state.tabIndex - 1 + tabs.length) % tabs.length;
        state.cursor = 0;
        state.scroll = 0;
        render();
        return;
      }

      if (/^[1-9]$/.test(key)) {
        const idx = Number(key) - 1;
        if (idx < tabs.length) {
          state.tabIndex = idx;
          state.cursor = 0;
          state.scroll = 0;
          render();
        }
        return;
      }

      if (key === "j" || key === "\u001b[B") {
        if (!items.length) return;
        state.cursor = Math.min(items.length - 1, state.cursor + 1);
        ensureVisible(state, items.length);
        render();
        return;
      }

      if (key === "k" || key === "\u001b[A") {
        if (!items.length) return;
        state.cursor = Math.max(0, state.cursor - 1);
        ensureVisible(state, items.length);
        render();
        return;
      }

      if (key === "g") {
        state.cursor = 0;
        state.scroll = 0;
        render();
        return;
      }

      if (key === "G") {
        state.cursor = Math.max(0, items.length - 1);
        ensureVisible(state, items.length);
        render();
        return;
      }

      if (key === " ") {
        const item = items[state.cursor];
        if (!item) return;
        if (item.locked) {
          state.status = chalk.red(`Locked: ${item.lockReason || "cannot remove"}`);
          render();
          return;
        }
        const keyId = itemKey(item);
        if (state.selected.has(keyId)) state.selected.delete(keyId);
        else state.selected.add(keyId);
        state.status = `${state.selected.size} selected · enter · a=all · A=none · q=quit`;
        render();
        return;
      }

      if (key === "a") {
        const unlocked = items.filter((i) => !i.locked);
        if (!unlocked.length) {
          state.status = chalk.yellow("Nothing selectable in this tab (all locked)");
          render();
          return;
        }
        for (const item of unlocked) state.selected.add(itemKey(item));
        state.status = chalk.green(
          `Selected all ${unlocked.length} unlocked · enter to remove · A to clear`
        );
        render();
        return;
      }

      if (key === "A") {
        for (const item of items) state.selected.delete(itemKey(item));
        state.status = "Cleared selection in this tab";
        render();
        return;
      }

      if (key === "\u0015") {
        state.selected.clear();
        state.status = "Cleared all selections";
        render();
        return;
      }

      if (key === "?") {
        state.status =
          "j/k move · space · a all · A clear · Ctrl-U clear-all · enter remove · h/l tabs · q/Esc quit";
        render();
        return;
      }

      if (key === "\r" || key === "\n") {
        const removable = [...state.selected]
          .map((k) => findByKey(tabs, k))
          .filter((i): i is TuiItem => Boolean(i))
          .filter((i) => !i.locked);

        if (!removable.length) {
          state.status = chalk.yellow("Nothing selected (or selection is locked)");
          render();
          return;
        }

        state.confirm = {
          items: removable,
          total: removable.reduce((s, i) => s + i.size, 0),
        };
        state.status = "";
        render();
      }
    };

    process.stdin.on("data", onData);
  });
}

async function handleConfirm(
  key: string,
  state: TuiState,
  tabs: TuiTab[],
  cleanup: () => void,
  onResize: () => void,
  onData: (key: string) => Promise<void>,
  resolve: () => void,
  render: () => void
): Promise<void> {
  if (key === "y" || key === "Y") {
    const items = state.confirm!.items;
    state.confirm = null;
    state.busy = true;
    state.status = chalk.cyan(`Removing ${items.length} item(s)…`);
    render();

    const pkgItems = items.filter((i) => i.kind === "pkg");
    const nodeItems = items.filter((i) => i.kind === "node");

    let freed = 0;
    let removed = 0;
    const failed: string[] = [];
    const blocked: string[] = [];

    if (pkgItems.length) {
      const r = await removePackages(pkgItems.map((i) => i.raw as SystemPackage));
      removed += r.removed;
      freed += r.freed;
      failed.push(...r.failed);
      blocked.push(...(r.blocked || []));
    }
    if (nodeItems.length) {
      const r = await removeNodeModules(nodeItems.map((i) => i.raw as NodeModuleEntry));
      removed += r.removed;
      freed += r.freed;
      failed.push(...r.failed);
      blocked.push(...(r.blocked || []));
    }

    const removedKeys = new Set(items.map(itemKey));
    for (const tab of tabs) {
      tab.items = tab.items.filter((i) => !removedKeys.has(itemKey(i)));
      tab.total = tab.items.reduce((s, i) => s + i.size, 0);
    }
    for (const k of removedKeys) state.selected.delete(k);
    state.cursor = 0;
    state.scroll = 0;
    state.busy = false;

    let msg = chalk.green(`Removed ${removed} · freed ~${formatBytes(freed)}`);
    if (blocked.length) msg += chalk.red(` · blocked ${blocked.length}`);
    if (failed.length) msg += chalk.red(` · failed ${failed.length}`);
    state.status = msg;
    render();
    return;
  }

  if (key === "n" || key === "N" || key === "\u001b" || key === "q") {
    state.confirm = null;
    state.status = "Cancelled";
    render();
  }
}

function itemKey(item: TuiItem): string {
  return `${item.kind}:${item.id}`;
}

function findByKey(tabs: TuiTab[], key: string): TuiItem | null {
  for (const tab of tabs) {
    for (const item of tab.items) {
      if (itemKey(item) === key) return item;
    }
  }
  return null;
}

function ensureVisible(state: TuiState, count: number): void {
  const rows = Math.max(5, (process.stdout.rows || 24) - 8);
  if (state.cursor < state.scroll) state.scroll = state.cursor;
  if (state.cursor >= state.scroll + rows) state.scroll = state.cursor - rows + 1;
}

function buildTabs(
  packages: SystemPackage[],
  nodeModules: NodeModuleEntry[],
  managers?: string[]
): TuiTab[] {
  const pkgs = sortBySize(packages || []);
  const nodes = sortBySize(nodeModules || []);
  const tabs: TuiTab[] = [];
  const mgrNote = managers?.length ? `via ${managers.join(", ")}` : "";

  for (const cat of ["safe", "dependency", "protected"] as PkgCategory[]) {
    const meta = PKG_CATEGORY_META[cat];
    const items: TuiItem[] = pkgs
      .filter((p) => p.category === cat)
      .map((p) => ({
        kind: "pkg" as const,
        id: `pkg:${p.manager || "sys"}:${p.type}:${p.name}`,
        name: p.displayName ? `${p.displayName} (${p.name})` : p.name,
        detail: p.managerLabel || p.manager || p.type,
        note:
          p.lockReason ||
          (p.managerLabel ? p.managerLabel : "") ||
          (p.dependents?.length ? `← ${p.dependents.length} deps` : ""),
        size: p.size,
        locked: Boolean(p.locked),
        lockReason: p.lockReason,
        raw: p,
      }));
    tabs.push({
      id: `pkg-${cat}`,
      title: meta.title,
      hint: `${meta.hint}${mgrNote ? ` · ${mgrNote}` : ""}`,
      items,
      total: items.reduce((s, i) => s + i.size, 0),
    });
  }

  for (const cat of ["projects", "tooling", "other", "system"] as NodeCategory[]) {
    const meta = NODE_CATEGORY_META[cat];
    const items: TuiItem[] = nodes
      .filter((m) => m.category === cat)
      .map((m) => ({
        kind: "node" as const,
        id: `node:${m.path}`,
        name: m.label || m.path,
        detail: m.scope || cat,
        note: m.lockReason || "",
        size: m.size,
        locked: Boolean(m.locked),
        lockReason: m.lockReason,
        raw: m,
      }));
    if (items.length === 0 && (cat === "system" || cat === "other")) continue;
    tabs.push({
      id: `node-${cat}`,
      title: meta.title,
      hint: meta.hint,
      items,
      total: items.reduce((s, i) => s + i.size, 0),
    });
  }

  return tabs;
}

function draw(state: TuiState, tabs: TuiTab[]): void {
  const cols = process.stdout.columns || 80;
  const rows = process.stdout.rows || 24;
  const tab = tabs[state.tabIndex];
  const listRows = Math.max(5, rows - 8);
  const lines: string[] = [];

  lines.push(chalk.bgHex("#1a1a1a").hex("#e8e8e8").bold(pad(" brewman ", cols)));

  const tabParts = tabs.map((t, i) => {
    const label = `${i + 1}:${t.title}`;
    if (i === state.tabIndex) return chalk.bgHex("#c45c26").hex("#fff").bold(` ${label} `);
    return chalk.dim(` ${label} `);
  });
  lines.push(tabParts.join(""));
  lines.push(
    chalk.dim(` ${tab.hint}  ·  ${tab.items.length} items  ·  ${formatBytes(tab.total)}`)
  );
  lines.push(chalk.dim("─".repeat(Math.max(10, cols - 1))));

  if (state.confirm) {
    lines.push("");
    lines.push(
      chalk.yellow.bold(
        `  Remove ${state.confirm.items.length} item(s) (~${formatBytes(state.confirm.total)})?`
      )
    );
    lines.push(chalk.dim("  Press y to confirm · n to cancel"));
    lines.push("");
    for (const item of state.confirm.items.slice(0, Math.min(8, listRows - 4))) {
      lines.push(`    ${chalk.red("✗")} ${item.name}  ${chalk.dim(formatBytes(item.size))}`);
    }
    if (state.confirm.items.length > 8) {
      lines.push(chalk.dim(`    …and ${state.confirm.items.length - 8} more`));
    }
  } else if (tab.items.length === 0) {
    lines.push(chalk.dim("  (empty in this category)"));
  } else {
    const nameWidth = Math.min(36, Math.floor(cols * 0.35));
    lines.push(
      "  " +
        pad("", 3) +
        pad(chalk.dim("SEL"), 4) +
        pad(chalk.dim("NAME"), nameWidth) +
        pad(chalk.dim("SIZE"), 10) +
        chalk.dim("NOTE")
    );

    const visible = tab.items.slice(state.scroll, state.scroll + listRows);
    visible.forEach((item, i) => {
      const idx = state.scroll + i;
      const active = idx === state.cursor;
      const key = itemKey(item);
      const isSel = state.selected.has(key);
      const cursor = active ? chalk.hex("#c45c26")("▌") : " ";
      const mark = item.locked
        ? chalk.red("[#]")
        : isSel
          ? chalk.green("[x]")
          : chalk.dim("[ ]");
      const name = item.locked
        ? chalk.dim(item.name)
        : active
          ? chalk.bold(item.name)
          : item.name;
      const size = formatBytes(item.size);
      const note = item.locked
        ? chalk.red(truncate(item.note || item.lockReason || "locked", cols - nameWidth - 28))
        : chalk.dim(truncate(item.note || item.detail || "", cols - nameWidth - 28));

      let row =
        ` ${cursor}${mark} ` +
        pad(name, nameWidth) +
        "  " +
        pad(item.locked ? chalk.dim(size) : chalk.cyan(size), 10) +
        "  " +
        note;
      if (active) row = chalk.bgHex("#2a211c")(pad(row, cols));
      lines.push(row);
    });

    if (state.scroll > 0 || state.scroll + listRows < tab.items.length) {
      lines.push(
        chalk.dim(
          `  … ${state.cursor + 1}/${tab.items.length}`
        )
      );
    }
  }

  while (lines.length < rows - 2) lines.push("");
  const selSize = [...state.selected]
    .map((k) => findByKey(tabs, k))
    .filter((i): i is TuiItem => Boolean(i))
    .reduce((s, i) => s + i.size, 0);
  lines.push(chalk.dim("─".repeat(Math.max(10, cols - 1))));
  lines.push(
    pad(
      ` ${state.status}` +
        (state.selected.size
          ? chalk.green(`  │  ${state.selected.size} sel (~${formatBytes(selSize)})`)
          : "") +
        chalk.dim("  │  a all  A none  ? help  q quit"),
      cols
    )
  );

  write(CLEAR + lines.slice(0, rows).join("\n"));
}

function truncate(str: string | null | undefined, width: number): string {
  if (!str) return "";
  const plain = stripAnsi(String(str));
  if (plain.length <= width) return str;
  return plain.slice(0, Math.max(0, width - 1)) + "…";
}
