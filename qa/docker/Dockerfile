# The image of a QA tester: Claude Code and Node, nothing of the plugin. The plugin (the onboard
# repository) is mounted read-only at /plugin on every run, so each round loads the plugin as it is
# on disk right then, with no reload. See qa/docker/README.md.
FROM node:22-bookworm-slim

RUN apt-get update \
  && apt-get install -y --no-install-recommends git ca-certificates curl jq \
  && rm -rf /var/lib/apt/lists/*

ARG CLAUDE_CODE_VERSION=latest
RUN npm install -g "@anthropic-ai/claude-code@${CLAUDE_CODE_VERSION}" && npm cache clean --force

COPY entrypoint.sh /usr/local/bin/qa-entrypoint
RUN chmod 0755 /usr/local/bin/qa-entrypoint

# The sessions folder is mounted at ~/.claude/projects; make ~/.claude the node user's first, or
# Docker creates it as root and the settings cannot be written.
RUN mkdir -p /home/node/.claude/projects && chown -R node:node /home/node/.claude

# Claude Code refuses to skip permission prompts as root.
USER node
WORKDIR /work
ENTRYPOINT ["/usr/local/bin/qa-entrypoint"]
