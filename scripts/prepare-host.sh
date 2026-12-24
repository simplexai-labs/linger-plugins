#!/usr/bin/env bash
# Use the public Desktop importer and Computer parser from the same revision.
set -euo pipefail
cd "$(dirname "$0")/.."
revision=ea9a5e8e3cccbb0ff6467567b50d38163574e436
src=.cache/linger
if [[ ! -e $src/.git ]]; then
  git init -q "$src"
  git -C "$src" remote add origin https://github.com/simplexai-labs/linger.git
  git -C "$src" sparse-checkout set apps/computer/local-daemon \
    contracts/generated/go/runnergateway apps/desktop/src/main
fi
if [[ $(git -C "$src" rev-parse --verify HEAD 2>/dev/null || true) != "$revision" ]]; then
  git -C "$src" fetch --depth=1 --filter=blob:none origin "$revision"
  git -C "$src" checkout -q --detach "$revision"
fi
(
  cd "$src/apps/computer/local-daemon"
  GOWORK=off go build -o "$OLDPWD/.cache/computer" ./cmd/linger-computer-daemon
)
# These three TypeScript modules have no third-party runtime dependencies.
node --input-type=module <<'JS'
import { stripTypeScriptTypes } from "node:module";
import { readFileSync, writeFileSync } from "node:fs";

for (const name of ["plugin-archive", "plugin-manifest", "local-plugins"]) {
  const src = readFileSync(`.cache/linger/apps/desktop/src/main/${name}.ts`, "utf8");
  writeFileSync(`.cache/${name}.js`, stripTypeScriptTypes(src));
}
writeFileSync(".cache/package.json", '{"type":"module"}');
JS
