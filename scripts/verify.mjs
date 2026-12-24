// Exercise Desktop's own extraction and validation without installing npm
// dependencies, enabling plugins or touching the user's Computer profile.
import { execFileSync } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { LocalPluginImporter } from "../.cache/local-plugins.js";

const computer = resolve(".cache/computer");
const pluginsDir = await mkdtemp(join(tmpdir(), "market-check-"));
try {
  const importer = new LocalPluginImporter({
    pluginsDir,
    catalogOnly: true,
    daemonExecutable: () => computer,
    pickZipFile: async () => resolve(process.argv[2]),
  });
  const result = await importer.importZip();
  if (!result.ok || result.pluginId !== process.argv[3]) {
    throw new Error(result.message ?? "Imported ID does not match the catalog");
  }
  const metadata = execFileSync(computer, ["plugin-metadata", pluginsDir], {
    encoding: "utf8",
    timeout: 10000,
  });
  const installed = JSON.parse(metadata);
  if (installed.id !== result.pluginId || installed.version !== process.argv[4]) {
    throw new Error("Installed ID or version does not match the catalog");
  }
  process.stdout.write(metadata);
} catch (error) {
  process.stderr.write(error.message + "\n");
  process.exitCode = 1;
} finally {
  await rm(pluginsDir, { recursive: true, force: true });
}
