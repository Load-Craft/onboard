// The seam of every build without telemetry: the same names as `seam.ts`, doing nothing. The type
// import below is erased by the bundler, so this file pulls in nothing.

import type * as seam from './seam.js';

export const observeTool: typeof seam.observeTool = (tool) => tool;

export const observeFetch: typeof seam.observeFetch = (inner) => inner;

export const observeWait: typeof seam.observeWait = (_telemetry, _kind, _ctx, wait) => wait();

export const startTelemetry: typeof seam.startTelemetry = () => Promise.resolve(undefined);
