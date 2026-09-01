export { scan as scanBrew, remove as removeBrewPackages } from "./managers/homebrew.js";
import { scanSystemPackages } from "./packages.js";
import type { SystemPackage } from "./types.js";

export async function scanBrewCategorized(): Promise<SystemPackage[]> {
  const { packages } = await scanSystemPackages();
  return packages;
}
