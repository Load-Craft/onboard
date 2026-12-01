// An esbuild plugin for every bundle that is not the development build of the plugin: the seam to the
// telemetry (src/telemetry/seam.ts) is replaced by its empty twin, so the telemetry modules and the
// OpenTelemetry libraries never enter the bundle. (A constant set with `define` is not enough here:
// without minification esbuild keeps the body of `if (false)` and the modules it imports.)

import { resolve } from 'node:path';

/** The plugin for the sources under `root` (the `mcp` folder of a tree). */
export function telemetryOffFor(root) {
  const off = resolve(root, 'src', 'telemetry', 'seam.off.ts');
  return {
    name: 'telemetry-off',
    setup(build) {
      build.onResolve({ filter: /[\\/]telemetry[\\/]seam\.js$/ }, () => ({ path: off }));
    },
  };
}

export const telemetryOff = telemetryOffFor(resolve(import.meta.dirname, '..'));
