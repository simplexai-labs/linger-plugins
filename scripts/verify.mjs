// Exercise Desktop's own extraction and validation without installing npm
// dependencies, enabling plugins or touching the user's Computer profile.
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { LocalPluginImporter } from "../.cache/local-plugins.js";

const pluginsDir = await mkdtemp(join(tmpdir(), "market-check-"));
try {
  const importer = new LocalPluginImporter({
    pluginsDir,
    daemonExecutable: () => resolve(".cache/computer"),
    pickZipFile: async () => resolve(process.argv[2]),
  });
  const result = await importer.importZip();
  if (!result.ok || result.pluginId !== process.argv[3]) {
    throw new Error(result.message ?? "Imported ID does not match the catalog");
  }
  const installed = JSON.parse(
    await readFile(join(pluginsDir, result.pluginId, "manifest.json"), "utf8"),
  );
  if (installed.plugin_version !== process.argv[4]) {
    throw new Error("Installed version does not match the catalog");
  }
} catch (error) {
  process.stderr.write(error.message + "\n");
  process.exitCode = 1;
} finally {
  await rm(pluginsDir, { recursive: true, force: true });
}
