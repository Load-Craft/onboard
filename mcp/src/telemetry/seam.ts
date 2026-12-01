// The one door the server code uses to reach the telemetry of the development build. The bundle of
// the shipped plugin and every other build replace this module with `seam.off.ts` (scripts/telemetry-off.mjs),
// so no OpenTelemetry module and none of `observe.ts` or `start.ts` is in them. The development build
// (`npm run build:obs`) and the tests use this one.

export { observeFetch, observeTool, observeWait } from './observe.js';
export { startTelemetry } from './start.js';
