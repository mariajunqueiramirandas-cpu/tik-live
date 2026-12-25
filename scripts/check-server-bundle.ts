import { isBuiltin } from "node:module";

// The app image ships one JS bundle, with no node_modules and no writable
// package cache. Catch external packages here, even on a developer machine
// where Bun could resolve them from the workspace.
const bundle = Bun.file(new URL("../apps/server/dist/index.js", import.meta.url));
const imports = new Bun.Transpiler({ loader: "js", target: "bun" }).scanImports(await bundle.text());
const missing = new Set(imports.map(({ path }) => path).filter((name) => !isBuiltin(name)));
if (missing.size) {
  throw new Error(`Server bundle requires modules missing from the runtime image: ${[...missing].join(", ")}`);
}
