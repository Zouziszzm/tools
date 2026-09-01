#!/usr/bin/env node

import { program } from "commander";
import chalk from "chalk";
import * as p from "@clack/prompts";
import { scanSystemPackages } from "../src/packages.js";
import { scanNodeModules } from "../src/node-modules.js";
import { runTui } from "../src/tui.js";
import { platformInfo } from "../src/platform.js";
import {
  formatBytes,
  printTable,
  sortBySize,
} from "../src/utils.js";
import { PKG_CATEGORY_META, NODE_CATEGORY_META } from "../src/safety.js";
import type { NodeCategory, PkgCategory } from "../src/types.js";

const { home } = platformInfo();

program
  .name("brewman")
  .description(
    "Cross-platform nvim-style cleaner for system packages + node_modules"
  )
  .version("1.2.0");

interface LoadOpts {
  path?: string;
  depth?: string | number;
  minSize?: string | number;
}

async function loadAll(opts: LoadOpts = {}) {
  const { packages, managers, platform, distro } = await scanSystemPackages();
  const nodeModules = await scanNodeModules({
    root: opts.path || home,
    depth: Number(opts.depth ?? 6),
    minSizeMb: Number(opts.minSize ?? 0),
  });
  return { packages, nodeModules, managers, platform, distro };
}

program
  .command("ui", { isDefault: true })
  .description("Interactive nvim-style UI (default)")
  .option("-p, --path <dir>", "Root for node_modules search", home)
  .option("-d, --depth <n>", "Max search depth for node_modules", "6")
  .option("--min-size <mb>", "Hide node_modules smaller than N MB", "0")
  .action(async (opts: LoadOpts) => {
    p.intro(chalk.cyan("brewman"));
    const spinner = p.spinner();
    spinner.start("Scanning system packages + node_modules…");
    try {
      const data = await loadAll(opts);
      const pkgTotal = data.packages.reduce((s, x) => s + x.size, 0);
      const nodeTotal = data.nodeModules.reduce((s, x) => s + x.size, 0);
      const mgr = data.managers.length ? data.managers.join(", ") : "none detected";
      spinner.stop(
        `Ready — ${mgr} ${formatBytes(pkgTotal)} · node_modules ${formatBytes(nodeTotal)}`
      );
      await runTui(data);
    } catch (err: unknown) {
      spinner.stop("Scan failed");
      const message = err instanceof Error ? err.message : String(err);
      console.error(chalk.red(message || err));
      process.exit(1);
    }
  });

program
  .command("scan")
  .description("Print categorized inventory (non-interactive)")
  .option("-p, --path <dir>", "Root directory for node_modules search", home)
  .option("-d, --depth <n>", "Max search depth for node_modules", "6")
  .option("--min-size <mb>", "Only show node_modules larger than N MB", "0")
  .action(async (opts: LoadOpts) => {
    p.intro(chalk.cyan("brewman scan"));

    const pkgSpinner = p.spinner();
    pkgSpinner.start("Scanning system packages…");
    const { packages, managers, distro, platform } = await scanSystemPackages();
    const sortedPkgs = sortBySize(packages);
    pkgSpinner.stop(
      `Found ${sortedPkgs.length} packages` +
        (managers.length ? ` (${managers.join(", ")})` : "")
    );

    if (distro?.name) {
      console.log(chalk.dim(`  Distro: ${distro.name}`));
    } else {
      console.log(chalk.dim(`  OS: ${platform.os}`));
    }

    const nodeSpinner = p.spinner();
    nodeSpinner.start(`Scanning for node_modules under ${opts.path}…`);
    const modules = sortBySize(
      await scanNodeModules({
        root: opts.path,
        depth: Number(opts.depth),
        minSizeMb: Number(opts.minSize),
      })
    );
    nodeSpinner.stop(`Found ${modules.length} node_modules folders`);

    for (const cat of ["safe", "dependency", "protected"] as PkgCategory[]) {
      const items = sortedPkgs.filter((x) => x.category === cat);
      const meta = PKG_CATEGORY_META[cat];
      const total = items.reduce((s, x) => s + x.size, 0);
      console.log();
      console.log(
        chalk.bold(`${meta.title}`) + chalk.dim(` — ${meta.hint} (${formatBytes(total)})`)
      );
      if (!items.length) {
        console.log(chalk.dim("  (none)"));
        continue;
      }
      printTable(
        items.map((pkg) => ({
          name: pkg.name,
          manager: pkg.manager || "",
          size: formatBytes(pkg.size),
          note: pkg.locked ? pkg.lockReason || "locked" : "",
        })),
        ["name", "manager", "size", "note"]
      );
    }

    for (const cat of ["projects", "tooling", "other", "system"] as NodeCategory[]) {
      const items = modules.filter((x) => x.category === cat);
      if (!items.length) continue;
      const meta = NODE_CATEGORY_META[cat];
      const total = items.reduce((s, x) => s + x.size, 0);
      console.log();
      console.log(
        chalk.bold(`${meta.title}`) + chalk.dim(` — ${meta.hint} (${formatBytes(total)})`)
      );
      printTable(
        items.map((m) => ({
          size: formatBytes(m.size),
          path: m.label || m.path,
          note: m.locked ? m.lockReason || "locked" : m.scope || "",
        })),
        ["size", "path", "note"]
      );
    }

    const pkgTotal = sortedPkgs.reduce((s, x) => s + x.size, 0);
    const nodeTotal = modules.reduce((s, x) => s + x.size, 0);
    p.outro(chalk.green(`Combined footprint: ${formatBytes(pkgTotal + nodeTotal)}`));
  });

program
  .command("pkgs")
  .alias("brew")
  .description("List system packages only")
  .option("-i, --interactive", "Open the TUI")
  .action(async (opts: { interactive?: boolean }) => {
    const spinner = p.spinner();
    spinner.start("Scanning…");
    const { packages, managers } = await scanSystemPackages();
    spinner.stop(`Found ${packages.length}`);
    if (opts.interactive) {
      await runTui({ packages, nodeModules: [], managers });
      return;
    }
    for (const cat of ["safe", "dependency", "protected"] as PkgCategory[]) {
      const items = sortBySize(packages.filter((x) => x.category === cat));
      console.log();
      console.log(chalk.bold(PKG_CATEGORY_META[cat].title));
      printTable(
        items.map((pkg) => ({
          name: pkg.name,
          manager: pkg.manager || "",
          size: formatBytes(pkg.size),
          note: pkg.lockReason || "",
        })),
        ["name", "manager", "size", "note"]
      );
    }
  });

program
  .command("node")
  .description("Find node_modules folders with sizes")
  .option("-p, --path <dir>", "Root directory to search", home)
  .option("-d, --depth <n>", "Max search depth", "6")
  .option("--min-size <mb>", "Only show folders larger than N MB", "0")
  .option("-i, --interactive", "Open the TUI")
  .action(async (opts: LoadOpts & { interactive?: boolean }) => {
    const spinner = p.spinner();
    spinner.start(`Scanning under ${opts.path}…`);
    const nodeModules = sortBySize(
      await scanNodeModules({
        root: opts.path,
        depth: Number(opts.depth),
        minSizeMb: Number(opts.minSize),
      })
    );
    spinner.stop(`Found ${nodeModules.length}`);
    if (opts.interactive) {
      await runTui({ packages: [], nodeModules, managers: [] });
      return;
    }
    for (const cat of ["projects", "tooling", "other", "system"] as NodeCategory[]) {
      const items = nodeModules.filter((x) => x.category === cat);
      if (!items.length) continue;
      console.log();
      console.log(chalk.bold(NODE_CATEGORY_META[cat].title));
      printTable(
        items.map((m) => ({
          size: formatBytes(m.size),
          path: m.label || m.path,
          note: m.lockReason || m.scope || "",
        })),
        ["size", "path", "note"]
      );
    }
  });

program
  .command("clean")
  .description("Alias for interactive UI")
  .option("-p, --path <dir>", "Root for node_modules search", home)
  .option("-d, --depth <n>", "Max search depth", "6")
  .option("--min-size <mb>", "Min node_modules size MB", "0")
  .action(async (opts: LoadOpts) => {
    const spinner = p.spinner();
    spinner.start("Scanning…");
    const data = await loadAll(opts);
    spinner.stop("Ready");
    await runTui(data);
  });

program.parse();
