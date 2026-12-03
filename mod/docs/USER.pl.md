# Mod LoadCraft

Plugin LoadCraft działa w pełni bez moda: pracę wykonują skille, serwer MCP i komendy
`/loadcraft:…`. Mod to opcjonalna warstwa, która działa wewnątrz Claude Code i dodaje to, czego sam
plugin nie narysuje ani nie zapyta. Jest częścią pluginu i jest domyślnie włączony.

English version: [USER.md](USER.md).

## Co daje mod

| Bez moda | Z modem |
| --- | --- |
| Plan ośmiu kroków model trzyma w rozmowie | Wiersz nad polem wpisywania: projekt, środowisko, osiem kroków (zrobione, bieżący, przed nami). W VS Code tego wiersza nie ma, krok trafia do linii statusu |
| Postęp testu jako tekst w wyniku | Linia statusu z czasem testu i liczbami na żywo (VS Code) oraz jeden wiersz postępu pod wierszem kroków: `test ██░░ 12% 0:35 · … żądań/s · p95≈ … · błędy …` dla testu, a bez testu najnowsza operacja w toku (`+N`, gdy biegnie więcej) |
| Czekanie na długą operację (analiza projektu, propozycje ścieżek, flowy, scenariusze, samosprawdzenie scenariuszy, konta, test) z samym tekstem do oglądania | Ten sam wiersz postępu: etap (`scenariusz 2/2 · …`), procent, gdy LoadCraft go podaje, albo powoli przesuwający się blok, gdy nie, czas od startu; gdy operacja się kończy, wiersz przez kilka sekund mówi *zakończono* i znika |
| Zgodę zbiera skill w rozmowie | Okno przed założeniem kont, przed logowaniem agenta przeglądarki i przed przerwaniem testu |
| Nic nie mówi, że test się skończył | Jedna linia w transkrypcie, gdy test się kończy (`LoadCraft · test e-… zakończony · SLA spełnione · p95 … · … błędów`), gdy operacja się nie uda i gdy samosprawdzenie przejdzie. Toast tylko w VS Code albo gdy wiersz nad polem wpisywania jest zwinięty |
| Wyniki jako zwykły tekst | Raport, diagnoza i konspekt flow rysowane w kolorze z tych samych danych, z których powstaje tekst narzędzia |
| Zatrzymanie testu prośbą do modelu | `/loadcraft-stop`: pyta „Zatrzymać test?” i po Twoim „tak” zatrzymuje test, który właśnie trwa |

Listy (przebiegi, flowy, scenariusze, środowiska, proponowane ścieżki) mod nie rysuje: model pokazuje je jako
ponumerowaną tabelę w rozmowie, a Ty odpowiadasz numerem albo słowami („porównaj 1 i 3”).

To, co czyta model, się nie zmienia: mod rysuje dla Ciebie i Ciebie pyta, nie przepisuje wyników
ani argumentów narzędzi.

## Wymagania

- Claude Code **2.1.287** lub nowszy w terminalu; aplikacja Desktop **2.1.286** lub nowsza;
  rozszerzenie VS Code **2.1.299** lub nowsze (**2.1.304** w sesji, która nie pobiera flag funkcji,
  np. na Amazon Bedrock). Wersję sprawdzisz poleceniem `claude --version` albo `/status` w Desktop.
  W starszej wersji mod się nie ładuje, a plugin działa jak bez niego.
- Skonfigurowany **token API** pluginu (`/plugin` → LoadCraft → konfiguracja). Bez niego Claude Code
  nie ładuje moda, a sprawdzenie przy starcie pluginu podpowiada `/loadcraft:doctor`.
- Niczego nie trzeba włączać: mody są domyślnie włączone. Dawną zmienną
  `CLAUDE_CODE_ENABLE_FUNCTION_HOOKS` te wersje pomijają; ustawienie jej na `0` nie wyłącza modów.

## Jak sprawdzić, że działa

- W sesji w terminalu wpisz `/plugin`. Przygaszona linia pod zakładkami wymienia mody załadowane w
  sesji, np. `1 mod active · loadcraft` (liczba obejmuje też Twoje inne mody).
- Po pierwszym wywołaniu narzędzia LoadCraft wiersz nad polem wpisywania pokazuje projekt i krok.
- `/loadcraft-stop` bez trwającego testu odpowiada toastem, że żadnego nie ma.
- Jeśli nic się nie pojawia: uruchom `claude --debug` i poszukaj w logu `hooks module loadcraft@… loaded`
  albo `not loaded:` z powodem. `claude plugin test` uruchomione w katalogu bez moda mówi, czy Twoje
  ustawienia w ogóle pozwalają ładować mody (`no hooks module to load` znaczy, że tak).

## Co mod robi, a czego nie

Mod to kod, który działa z Twoimi uprawnieniami wewnątrz Claude Code; nie ma piaskownicy. Ten mod
trzyma się poniższych zasad, a jego testy sprawdzają każdą z nich na zbudowanym pliku:

- **Nie** otwiera sieci, nie czyta ani nie zapisuje plików, nie uruchamia programów, nie czyta
  zmiennych środowiska ani ustawień, nie woła modelu, nie zatwierdza wywołań narzędzi, nie przepisuje
  promptu, wywołania narzędzia ani wyniku. Nie wkłada do rozmowy żadnego tekstu: to, co mówi, idzie do
  toastu i jednej linii transkryptu, której model nie czyta.
- Z opcji pluginu czyta tylko język; tokenu API mod nie czyta i nigdy nie zapisuje go w stanie sesji.
- Do serwera MCP tego pluginu woła zamkniętą listę narzędzi:
  - `process_get_status`, tylko do odczytu, z `format: "data"`: fakty dla wiersza kroków, linii statusu,
    wiersza postępu, rysunków wyników i okna zgody; z `progress: true` czyta paski z własnego pliku stanu pluginu i niczego
    nie pyta LoadCraft;
  - `process_cancel`, wyłącznie po Twojej odpowiedzi „tak” na pytanie „Zatrzymać test?” (z `/loadcraft-stop`).

  Nigdy nie woła `run_start` ani żadnego narzędzia, które coś zmienia.
- W stanie sesji trzyma cztery wartości (`session`, `progress`, `bars`, `consent`): nazwy projektu
  i środowiska, krok, operację w toku, ostatni odczyt testu, Twoje zgody z ostatnich dziesięciu
  minut i paski widoczne na ekranie. Blok paska bez procentu przesuwa się o jedną komórkę na
  sekundę i nigdy nie mruga; ta wersja Claude Code nie daje modowi sygnału „ogranicz ruch”, a zegar
  za nim chodzi tylko, gdy jakiś pasek jest na ekranie. W magazynie pluginu nie trzyma niczego.
  Żadnego tokenu, hasła ani adresu Twojego systemu.

## Okno zgody

Przed wywołaniem ze skutkiem poza edytorem mod czyta fakty z serwera i pyta:

- `data_create_accounts`, które **zakłada konta** w testowanym systemie: ile, dla którego slotu, na
  którym środowisku. Claude Code przed każdym jego wywołaniem pokazuje też własne okno zgody.
- `flows_describe_journeys`, gdy agent przeglądarki **loguje się** kontem z pliku.
- `process_cancel` operacji, która jeszcze trwa: której i jak daleko doszła.

Tylko pierwsza opcja oznacza „tak”. „Nie”, zamknięcie okna albo własny tekst odrzucają wywołanie:
narzędzie nie rusza, a model czyta, że odmówiłeś, i dostaje polecenie, żeby nie ponawiać. „Tak”
przepuszcza wywołanie bez zmian. Na chronionym środowisku serwer pyta Cię potem sam, we własnym oknie,
zanim założy jakiekolwiek konto; gdy wywołanie wróci z Twoją odpowiedzią, mod nie pyta drugi raz: jedno
„tak” obejmuje jedno powtórzenie z tymi samymi liczbami, przez dziesięć minut.

`run_start` nie ma na tej liście. Jego własna karta (cel, środowisko, obciążenie, które naprawdę
pójdzie, progi, sprawdzenie danych) pyta Cię w oknie Claude Code przy każdym wywołaniu, więc okno
jest jedno, a mod się nie wtrąca.

**Dlaczego Claude Code może zapytać jeszcze raz.** Mod niczego nie zatwierdza za Claude Code. Po
Twoim „tak” Claude Code robi własne sprawdzenie uprawnień: narzędzia pytają, jeśli nie masz dla
nich reguły zezwalającej.

**Kiedy mod się nie wtrąca.** Gdy nie ma kogo zapytać (`claude -p`, Agent SDK), gdy serwer nie poda
faktów (np. starszy serwer) albo gdy sam mod zawiedzie, zanim zapyta, wywołanie idzie dalej jak bez
moda i działają zabezpieczenia serwera: obciążenie jest przycinane do limitów środowiska, a chronione
środowisko wymaga jawnego potwierdzenia, o które pyta skill.

## Jak wyłączyć mod

| Co                             | Jak                                                   | Co jeszcze się zatrzymuje                                                                                                                                                                                 |
| ------------------------------ | ----------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Cały plugin                    | `/plugin` → **Installed** → LoadCraft → wyłącz        | Mod nie ma osobnego przełącznika: zatrzymują się też skille, serwer MCP i komendy                                                                                                                         |
| Wszystko, na jedną sesję       | Uruchom `claude --safe-mode`                          | Wszystkie zainstalowane pluginy (także LoadCraft ze skillami i serwerem), Twoje hooki, serwery MCP, `CLAUDE.md` i inne dostosowania. Służy do sprawdzenia, czy problem pochodzi z moda                    |
| Wszystkie mody, plugin zostaje | `"disableAllHooks": true` w `~/.claude/settings.json` | Wszystkie Twoje inne mody, hooki z ustawień, własna linia statusu i `/goal`; także sprawdzenie przy starcie pluginu (`/loadcraft:doctor` działa dalej). Skille, serwer MCP i `/loadcraft:status` działają |

Żeby włączyć ponownie, cofnij tę samą zmianę. W organizacji administrator może też odrzucać mody
użytkowników (niżej).

## Dla administratorów

**Przejrzyj, zanim dopuścisz.** Uruchom `claude plugin validate` na katalogu pluginu (Claude Code
2.1.323 lub nowszy wypisuje długie listy w całości). Dla tego moda zobaczysz:

```text
❯ ../mod/register.js hooks: session.start, tool.call{tool=…data_create_accounts|…flows_describe_journeys|…process_cancel}, command.run{command=loadcraft-stop}, tool.call{tool=…process_get_status}, tool.call{tool=/"^mcp__plugin_loadcraft_lc__"/}, ui.render{component=AbovePrompt} (default matcher key: plugin), ui.render{component=ToolUse}, ui.render{component=ToolResult}
❯ ../mod/register.js gating hook with .catch: tool.call{…}
❯ ../mod/register.js calls: $.clock.after, $.clock.every, $.clock.now, $.command.register, $.mcp.call, $.session.surfaces, $.state.get, $.state.set, $.ui.ask, $.ui.invalidate, $.ui.log (via tell), $.ui.notify, $.ui.resolve, $.ui.status, $.ui.toast
❯ ../mod/register.js state writes: loadcraft.bars, loadcraft.consent, loadcraft.progress, loadcraft.session
```

- `tool.call` oznacza, że mod widzi każde wywołanie narzędzia. Reaguje tylko na narzędzia tego
  pluginu (trzy filtry powyżej) i nigdy nie odpowiada zamiast narzędzia.
- Nie ma `$.fs`, `$.process`, `$.http`, `$.env`, `$.settings`, `$.model`, `$.tool` ani
  `tool.check`. Mod nie używa `$.prompt`, `$.store` ani `$.ui.open`: nic nie wkłada do rozmowy i nie otwiera okien.
- `$.mcp.call` woła narzędzie podłączonego serwera MCP **bez okna uprawnień**. Linia nie wymienia
  narzędzi; w tym modzie to `process_get_status` (tylko odczyt) i `process_cancel` (tylko po „tak” użytkownika w oknie
  moda), oba na własnym serwerze pluginu `plugin:loadcraft:lc`.
- Hook z `.catch` przepuszcza wywołanie, gdy sam zawiedzie, więc awaria moda nigdy nie blokuje
  narzędzia; zabezpieczenia serwera zostają.

**Wbudowany strażnik.** Żaden hook moda nie jest na zdarzeniu, które wbudowany strażnik
(`cc-plugin-sec-default`) pomija, więc mod działa tak samo tam, gdzie strażnik się ładuje.

**Odrzucanie modów użytkowników.** Opcja strażnika `allowManagedModsOnly` w ustawieniach zarządzanych
(`pluginConfigs` → `cc-plugin-sec-default@builtin` → `options`) sprawia, że Claude Code odrzuca ten
mod, gdy użytkownik sam zainstalował plugin; reszta pluginu (skille, serwer MCP, komendy) ładuje się
dalej. W logu debugowania jest wtedy `refused by cc-plugin-sec-default: mods are limited to your
organization's by policy (allowManagedModsOnly)`. `disableAllHooks` w ustawieniach zarządzanych
zatrzymuje każdy mod i każdy hook, także organizacji.

**Mod jako własny mod organizacji.** Żeby mod działał tam, gdzie mody użytkowników są odrzucane,
zainstaluj plugin tak, żeby liczył się jako Wasz, w ustawieniach zarządzanych:

- `enabledPlugins`: plugin ustawiony na `true`;
- `extraKnownMarketplaces`: marketplace, który go wymienia (ze zdalnego marketplace’u wymaga to
  Claude Code 2.1.324 lub nowszego; przypnij marketplace, żeby kontrolować, kiedy zmienia się kod);
- `prependPlugins` albo `appendPlugins`: identyfikator pluginu. Przy `prependPlugins` wpisz też
  `sec-default@builtin`, inaczej wbudowany strażnik zostanie usunięty.

Sprawdź na maszynie testowej przez `claude --debug`: linia `hooks module loadcraft@<marketplace> loaded`
ma `tier prepend` (albo `append`). `tier user` znaczy, że plugin wciąż liczy się jako użytkownika;
linia `… is enabled by managed settings, but` mówi dlaczego. Szczegóły: strona Claude Code „Manage
mods for your organization”.

## Gdzie działa

| Gdzie                                                    | Mod                                                                                                                  |
| -------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------- |
| `claude` w terminalu (także terminal edytora, JetBrains) | Wszystko                                                                                                             |
| Aplikacja Desktop, zakładka Code                         | Wszystko                                                                                                             |
| Rozszerzenie VS Code                                     | Bez wiersza nad polem wpisywania (krok i test są w linii statusu); do każdej linii transkryptu dochodzi toast |
| `claude -p`, Agent SDK                                   | Hooki działają, nic nie jest rysowane; okno zgody nie ma kogo zapytać, więc wywołanie trafia do zabezpieczeń serwera |
| Desktop w sesji WSL                                      | Niedostępny: pluginy nie są dostępne w sesjach WSL                                                                   |
| Desktop w sesji SSH                                      | Niedostępny dla pluginu zainstalowanego tylko na Twoim komputerze: Desktop nie kopiuje jego hooków na zdalną maszynę |

Po `/clear`, `/resume` albo `/branch` wiersz nad polem wpisywania jest pusty do następnego wywołania
narzędzia LoadCraft, które go uzupełni.
