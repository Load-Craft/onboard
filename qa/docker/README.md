# QA rounds in Docker

A tester round runs in a fresh container, so it needs no `/reload-plugins` and no person. The coordinator session starts it with `qa/docker/run-round.sh` and reads the report afterwards.

What the container gets:

- **Plugin:** the onboard repository, read-only, at `/plugin`. The LoadCraft plugin and `qa/` are loaded from it as they are on disk at that moment.
- **Target:** a clone of the target repository in `qa/work/<stamp>/repo`, with tracked files only. The real repository is never written.
- **Report:** written to `qa/reports/<stamp>-session.md`. The full transcript goes to `qa/work/<stamp>/transcript.jsonl`.
- **Sessions:** the Claude Code session files of every round are kept in `qa/work/claude-home/projects/`. In claude-devtools choose `qa/work/claude-home` (Select folder, the folder that holds `projects`) to browse a round as a session.
- **Network:** `host.docker.internal` reaches this machine (the local LoadCraft and the target). The LoadCraft environment still stores `localhost:<port>`, because the backend reaches the target, not the tester.

## One-time setup (the person, never through a chat)

Create `~/.config/loadcraft-qa/env`, outside any repository, with mode 600:

```
CLAUDE_CODE_OAUTH_TOKEN=<output of `claude setup-token`>
LOADCRAFT_API_TOKEN=<a LoadCraft API token with Read, Run and Write>
```

Optional entries:

- `QA_LOADCRAFT_URL`: default `http://localhost:5173`. Used only for links.
- `QA_LOADCRAFT_API_URL`: default `http://host.docker.internal:8001/api/v1`.
- `QA_LOCALE`: default `pl`.
- `QA_TARGET_ENV_<NAME>`: a value the target needs, for example its API key. Each one is written to the clone's `loadcraft/.env` as `<NAME>=<value>` and never printed.
- `qa/work/target-notes.md` (git-ignored, not in the env file): what only this target needs, such as its key header and which env variable holds it. It is appended to the tester's request.

## Run a round

```bash
qa/docker/run-round.sh --target-repo /path/to/shop
```

Options:

- `--scenarios "a b"`: the scenarios to run. Default: round 1 in order, without `har-import`.
- `--api`, `--frontend`: the target's addresses as LoadCraft sees them.
- `--max-turns N`: cap the length of the round.
- `--build`: rebuild the image.

The container runs Claude Code with `--permission-mode bypassPermissions`. It is isolated: it sees only the three mounts and the network. Every round uses the person's Claude usage.
