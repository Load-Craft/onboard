// Runs the commands given as arguments side by side and exits with 1 when any of them fails.
// A command may be written `label::command`; the label names it in the output (default: the command).
//
// Default mode: the output of each command is printed whole when all have finished, in the order the
// arguments were given, so a failure of one is not interleaved with the others (`lint`, `typecheck`).
// `--stream` mode: every output line is printed as it arrives, prefixed with `[label] `, and a summary
// with the exit code and duration of each command closes the run (`ci`, where one branch is long).

import { spawn } from 'node:child_process';

const args = process.argv.slice(2);
const stream = args[0] === '--stream';
const commands = (stream ? args.slice(1) : args).map((arg) => {
  const at = arg.indexOf('::');
  return at === -1
    ? { label: arg, command: arg }
    : { label: arg.slice(0, at), command: arg.slice(at + 2) };
});

function lineWriter(label) {
  let pending = '';
  const prefix = `[${label}] `;
  return {
    write(chunk) {
      pending += chunk;
      const lines = pending.split('\n');
      pending = lines.pop() ?? '';
      for (const line of lines) process.stdout.write(`${prefix}${line}\n`);
    },
    end() {
      if (pending !== '') process.stdout.write(`${prefix}${pending}\n`);
      pending = '';
    },
  };
}

function run({ label, command }) {
  return new Promise((done) => {
    const started = Date.now();
    const finish = (code, output) => done({ label, code, output, ms: Date.now() - started });
    const child = spawn(command, { shell: true, stdio: ['ignore', 'pipe', 'pipe'] });
    const lines = stream ? lineWriter(label) : null;
    let output = '';
    const take = (chunk) => {
      if (lines === null) output += chunk;
      else lines.write(String(chunk));
    };
    child.stdout.on('data', take);
    child.stderr.on('data', take);
    child.once('error', (error) => {
      lines?.end();
      finish(1, String(error));
    });
    child.once('close', (code) => {
      lines?.end();
      finish(code ?? 1, output);
    });
  });
}

const results = await Promise.all(commands.map(run));
if (stream) {
  for (const { label, code, ms } of results) {
    const status = code === 0 ? 'ok' : `FAILED (${String(code)})`;
    process.stdout.write(`[${label}] ${status} in ${(ms / 1000).toFixed(1)} s\n`);
  }
} else {
  for (const { label, code, output } of results) {
    if (code !== 0) process.stderr.write(`FAILED (${String(code)}): ${label}\n`);
    if (output !== '') process.stderr.write(output.endsWith('\n') ? output : `${output}\n`);
  }
}
process.exitCode = results.some((result) => result.code !== 0) ? 1 : 0;
