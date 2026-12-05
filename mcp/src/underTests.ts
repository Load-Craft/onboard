// Whether the server runs under the tests: a few checks of the plugin's own consistency (a missing
// text key, a log entry whose values disagree with the data of the call) fail loudly there and only
// degrade in production. Only the test runner's own marker counts: `NODE_ENV=test` is set by other
// tools in a user's shell and must not turn these checks into thrown errors.

export function runsUnderTests(): boolean {
  return process.env['VITEST'] !== undefined;
}
