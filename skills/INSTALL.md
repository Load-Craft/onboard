**English** | [Polski](INSTALL.pl.md)

# Installation — one-time setup

Do this once, before first use. Pick your tool below and run the commands in
**your project's root directory**. The commands install all four preparation skills; each
skill folder stays complete (`SKILL.md` + `references/` + `scripts/`), which
is required for it to work. (Prefer ZIPs? Ready ones are in
[`dist/`](../dist/) — unzip them into the same target folder.)

## Claude Code

**Recommended: install the plugin.** It contains the four preparation skills and, on top of them, the guiding
skill `loadcraft-test`, the commands `/loadcraft:status` and `/loadcraft:doctor` and the server that talks to
LoadCraft. Follow the [plugin installation guide](../docs/plugin/INSTALL.md); it takes a few minutes and needs a
LoadCraft API token.

**Only the preparation skills, without the plugin:** copy the folders as below. The guiding skill
`loadcraft-test` is not among them: it needs the plugin's MCP server and does not work when copied.

```bash
rm -rf /tmp/onboard
git clone --depth 1 https://github.com/Load-Craft/onboard /tmp/onboard
mkdir -p .claude/skills
cp -r /tmp/onboard/skills/loadcraft-openapi /tmp/onboard/skills/loadcraft-journeys /tmp/onboard/skills/loadcraft-asyncapi /tmp/onboard/skills/loadcraft-overview .claude/skills/
```

To make the skills available in **all** your projects instead of one, copy
them to your home directory instead:

```bash
mkdir -p ~/.claude/skills
cp -r /tmp/onboard/skills/loadcraft-openapi /tmp/onboard/skills/loadcraft-journeys /tmp/onboard/skills/loadcraft-asyncapi /tmp/onboard/skills/loadcraft-overview ~/.claude/skills/
```

Claude Code detects the skills automatically — after installing, just ask
*"prepare this API for LoadCraft"*.

## Cursor

```bash
rm -rf /tmp/onboard
git clone --depth 1 https://github.com/Load-Craft/onboard /tmp/onboard
mkdir -p skills
cp -r /tmp/onboard/skills/loadcraft-openapi /tmp/onboard/skills/loadcraft-journeys /tmp/onboard/skills/loadcraft-asyncapi /tmp/onboard/skills/loadcraft-overview skills/
```

Then write in the chat:

```
@skills/loadcraft-openapi/SKILL.md
Read this instruction and execute the described workflow for this project.
```

## Codex (OpenAI)

This repository is also a Codex plugin (`.codex-plugin/`). It brings every skill of `skills/`: the four preparation
skills work right away; the guiding skill `loadcraft-test` also needs the LoadCraft MCP server, which you add to
Codex yourself ([Codex section of the plugin guide](../docs/plugin/INSTALL.md#codex)); the commands `status` and
`doctor` are written for Claude Code (they check its plugin settings and name its tools), so leave them aside in
Codex. A Codex manifest names one skills folder, so it cannot leave them out without a second copy of the skills.

Only the preparation skills, without the server: copy them, as below.

```bash
rm -rf /tmp/onboard
git clone --depth 1 https://github.com/Load-Craft/onboard /tmp/onboard
mkdir -p skills
cp -r /tmp/onboard/skills/loadcraft-openapi /tmp/onboard/skills/loadcraft-journeys /tmp/onboard/skills/loadcraft-asyncapi /tmp/onboard/skills/loadcraft-overview skills/
cat >> AGENTS.md <<'EOF'
When preparing OpenAPI for LoadCraft, execute the workflow
from skills/loadcraft-openapi/SKILL.md.
When describing user journeys — skills/loadcraft-journeys/SKILL.md.
When preparing an asynchronous/messaging API — skills/loadcraft-asyncapi/SKILL.md.
When writing the project description for LoadCraft — skills/loadcraft-overview/SKILL.md.
EOF
```

Then ask Codex e.g. *"prepare this API for LoadCraft"*.

## GitHub Copilot (VS Code / JetBrains)

```bash
rm -rf /tmp/onboard
git clone --depth 1 https://github.com/Load-Craft/onboard /tmp/onboard
mkdir -p skills .github
cp -r /tmp/onboard/skills/loadcraft-openapi /tmp/onboard/skills/loadcraft-journeys /tmp/onboard/skills/loadcraft-asyncapi /tmp/onboard/skills/loadcraft-overview skills/
cat >> .github/copilot-instructions.md <<'EOF'
When preparing LoadCraft artifacts, follow skills/loadcraft-openapi/SKILL.md,
skills/loadcraft-journeys/SKILL.md, skills/loadcraft-asyncapi/SKILL.md
and skills/loadcraft-overview/SKILL.md.
EOF
```

Then, in the Copilot chat window, add `skills/loadcraft-openapi/SKILL.md` as
context (**Add Context → Files** or `#file`) and ask for the workflow to be
executed.

## Any other AI (ChatGPT, Gemini, etc.)

Paste or attach the contents of `SKILL.md` and the files from `references/`
and write: *"This is a working instruction. Apply it to my project, phase by
phase."* Run the validator from `scripts/` manually on the result.

---

Installed? Continue with the [user guide](README.md).
