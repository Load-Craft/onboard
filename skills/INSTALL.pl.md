[English](INSTALL.md) | **Polski**

# Instalacja — jednorazowa konfiguracja

Zrób to raz, przed pierwszym użyciem. Wybierz swoje narzędzie poniżej i
uruchom komendy w **katalogu głównym swojego projektu**. Komendy instalują
wszystkie cztery skille przygotowania; folder każdego skilla zostaje kompletny (`SKILL.md` +
`references/` + `scripts/`), co jest wymagane do działania. (Wolisz ZIP-y?
Gotowe są w [`dist/`](../dist/) — rozpakuj je do tego samego katalogu
docelowego.)

## Claude Code

**Zalecane: zainstaluj plugin.** Zawiera cztery skille przygotowania, a ponad nimi skill prowadzący
`loadcraft-test`, komendy `/loadcraft:status` i `/loadcraft:doctor` oraz serwer rozmawiający z LoadCraftem.
Postępuj według [instrukcji instalacji pluginu](../docs/plugin/INSTALL.pl.md); zajmuje kilka minut i wymaga tokenu
API LoadCrafta.

**Same skille przygotowania, bez pluginu:** skopiuj foldery jak niżej. Skilla prowadzącego `loadcraft-test` wśród
nich nie ma: potrzebuje serwera MCP z pluginu i skopiowany nie działa.

```bash
rm -rf /tmp/onboard
git clone --depth 1 https://github.com/Load-Craft/onboard /tmp/onboard
mkdir -p .claude/skills
cp -r /tmp/onboard/skills/loadcraft-openapi /tmp/onboard/skills/loadcraft-journeys /tmp/onboard/skills/loadcraft-asyncapi /tmp/onboard/skills/loadcraft-overview .claude/skills/
```

Żeby skille były dostępne we **wszystkich** Twoich projektach zamiast w
jednym, skopiuj je zamiast tego do katalogu domowego:

```bash
mkdir -p ~/.claude/skills
cp -r /tmp/onboard/skills/loadcraft-openapi /tmp/onboard/skills/loadcraft-journeys /tmp/onboard/skills/loadcraft-asyncapi /tmp/onboard/skills/loadcraft-overview ~/.claude/skills/
```

Claude Code wykrywa skille automatycznie — po instalacji po prostu poproś
*"przygotuj to API pod LoadCraft"*.

## Cursor

```bash
rm -rf /tmp/onboard
git clone --depth 1 https://github.com/Load-Craft/onboard /tmp/onboard
mkdir -p skills
cp -r /tmp/onboard/skills/loadcraft-openapi /tmp/onboard/skills/loadcraft-journeys /tmp/onboard/skills/loadcraft-asyncapi /tmp/onboard/skills/loadcraft-overview skills/
```

Potem napisz w czacie:

```
@skills/loadcraft-openapi/SKILL.md
Przeczytaj tę instrukcję i wykonaj opisany workflow dla tego projektu.
```

## Codex (OpenAI)

To repozytorium jest też pluginem Codexa (`.codex-plugin/`). Dostarcza wszystkie skille z `skills/`: cztery skille
przygotowania działają od razu; skill prowadzący `loadcraft-test` potrzebuje jeszcze serwera MCP LoadCrafta, który
dodajesz do Codexa samodzielnie ([sekcja Codex w instrukcji pluginu](../docs/plugin/INSTALL.pl.md#codex)); polecenia
`status` i `doctor` są napisane dla Claude Code (sprawdzają jego ustawienia pluginu i nazywają jego narzędzia), więc
w Codeksie je pomiń. Manifest Codexa wskazuje jeden katalog skilli, więc nie da się ich pominąć bez drugiej kopii skilli.

Tylko skille przygotowania, bez serwera: skopiuj je, jak niżej.

```bash
rm -rf /tmp/onboard
git clone --depth 1 https://github.com/Load-Craft/onboard /tmp/onboard
mkdir -p skills
cp -r /tmp/onboard/skills/loadcraft-openapi /tmp/onboard/skills/loadcraft-journeys /tmp/onboard/skills/loadcraft-asyncapi /tmp/onboard/skills/loadcraft-overview skills/
cat >> AGENTS.md <<'EOF'
Przy przygotowywaniu OpenAPI dla LoadCrafta wykonaj workflow
z skills/loadcraft-openapi/SKILL.md.
Przy opisywaniu ścieżek użytkownika — skills/loadcraft-journeys/SKILL.md.
Przy asynchronicznym API (wiadomości/zdarzenia) — skills/loadcraft-asyncapi/SKILL.md.
Przy pisaniu opisu projektu dla LoadCrafta — skills/loadcraft-overview/SKILL.md.
EOF
```

Potem poproś Codexa np. *"przygotuj to API pod LoadCraft"*.

## GitHub Copilot (VS Code / JetBrains)

```bash
rm -rf /tmp/onboard
git clone --depth 1 https://github.com/Load-Craft/onboard /tmp/onboard
mkdir -p skills .github
cp -r /tmp/onboard/skills/loadcraft-openapi /tmp/onboard/skills/loadcraft-journeys /tmp/onboard/skills/loadcraft-asyncapi /tmp/onboard/skills/loadcraft-overview skills/
cat >> .github/copilot-instructions.md <<'EOF'
Przy przygotowywaniu artefaktów LoadCrafta stosuj się do
skills/loadcraft-openapi/SKILL.md, skills/loadcraft-journeys/SKILL.md,
skills/loadcraft-asyncapi/SKILL.md i skills/loadcraft-overview/SKILL.md.
EOF
```

Potem w oknie czatu Copilota dodaj `skills/loadcraft-openapi/SKILL.md` jako
kontekst (**Add Context → Files** lub `#file`) i poproś o wykonanie workflow.

## Dowolne inne AI (ChatGPT, Gemini, itd.)

Wklej lub załącz zawartość `SKILL.md` oraz plików z `references/` i napisz:
*"To jest instrukcja robocza. Zastosuj ją do mojego projektu, faza po fazie."*
Walidator ze `scripts/` uruchom ręcznie na wyniku.

---

Zainstalowane? Przejdź do [przewodnika użytkownika](README.pl.md).
