// Lets lib/*.test.ts load app modules under node: "@/" resolves to apps/snack-n-sweat as Metro
// does, and a test can put a fake in place of a native module before it requires the module
// under test. `npm test` runs ts-node transpile-only; `tsc --noEmit` checks these files' types.
import Module from "node:module";
import { join } from "node:path";

const ROOT = join(__dirname, "..");

type Loader = {
  _resolveFilename: (request: string, ...rest: unknown[]) => string;
  _cache: Record<string, unknown>;
};
const loader = Module as unknown as Loader;
const resolve = loader._resolveFilename;
const fakes = new Map<string, unknown>();

loader._resolveFilename = function (this: unknown, request: string, ...rest: unknown[]) {
  if (fakes.has(request)) {
    const id = `fake:${request}`;
    loader._cache[id] = { id, filename: id, loaded: true, exports: fakes.get(request), children: [], paths: [] };
    return id;
  }
  return resolve.call(this, request.startsWith("@/") ? join(ROOT, request.slice(2)) : request, ...rest);
};

/** What `require(specifier)` returns from now on. Call before requiring the module under test. */
export const fake = (specifier: string, exports: object): void => {
  fakes.set(specifier, exports);
  delete loader._cache[`fake:${specifier}`];
};

/** Drops app modules from the require cache, so the next require starts them fresh. */
export const relaunch = (): void => {
  for (const id of Object.keys(loader._cache)) {
    if (id.startsWith(ROOT) && !id.includes("node_modules") && !id.startsWith(join(ROOT, "test"))) delete loader._cache[id];
  }
};

export const ROOT_DIR = ROOT;
