[English](INSTALL.md) | **Polski**

# Instalacja pluginu LoadCraft dla Claude Code

Plugin prowadzi Cię w Claude Code od repozytorium do gotowego testu obciążeniowego w LoadCrafcie: przygotowuje
opis API, zakłada projekt, buduje flowy, uruchamia test i tłumaczy wynik. Ta strona prowadzi od zera do pierwszego
sprawdzenia w kilka minut. Potem przeczytaj [USAGE.pl.md](USAGE.pl.md).

## Czego potrzebujesz

- **Claude Code w wersji 2.1.271 lub nowszej.** Sprawdź: `claude --version`, zaktualizuj: `claude update`.
- **Node w wersji 22.17 lub nowszej.** Serwer pluginu to program w Node. Sprawdź: `node --version`.
- **Konto w LoadCrafcie** na instancji, która obsługuje tokeny API, i prawo do wydania tam tokenu.
  Plugin sam to sprawdza przy łączeniu i mówi, gdy instancja jest za stara.
- Projekt (repozytorium git), który chcesz przetestować. Uruchom Claude Code w jego katalogu głównym.

## 1. Dodaj plugin

W Claude Code:

```text
/plugin marketplace add Load-Craft/onboard
/plugin install loadcraft@loadcraft
```

To samo z terminala, poza Claude Code:

```bash
claude plugin marketplace add Load-Craft/onboard
claude plugin install loadcraft@loadcraft
```

Uruchom Claude Code ponownie albo wpisz `/reload-plugins`, żeby plugin się załadował.

## 2. Wydaj token API

1. Otwórz aplikację LoadCraft i wejdź w **Konto → Tokeny API** (**Account → API tokens**).
2. Utwórz token. Nadaj mu nazwę, którą rozpoznasz (na przykład nazwę swojego laptopa).
   Możesz ograniczyć go do jednego projektu i ustawić datę wygaśnięcia. Warto zrobić jedno i drugie.
3. Skopiuj token od razu. LoadCraft pokazuje go tylko raz.

Token działa jako Ty, z Twoją rolą w projekcie. Traktuj go jak hasło: nie wklejaj go do rozmowy i nie
commituj do gita.

## 3. Skonfiguruj plugin

Claude Code pyta o opcje pluginu przy instalacji albo włączeniu. Zmienisz je w każdej chwili przez
`/plugin` (karta Installed, ustawienia loadcraft) albo w terminalu `claude plugin configure loadcraft`, który pokazuje też opcje
jeszcze nieustawione.

| Opcja | Co wpisać |
|---|---|
| `loadcraft_url` („LoadCraft web app (browser address)”) | Opcjonalne; tylko dla lokalnego lub własnego LoadCrafta. Adres, który otwierasz w przeglądarce, żeby używać LoadCrafta; linki w wynikach narzędzi prowadzą tutaj. To nie jest adres API backendu. Domyślnie `https://app.loadcraft.io`. Zmiana adresu sprawia, że podłączone już repozytorium wygląda na podłączone do innej instancji: powtórz raz zakładanie projektu z tą samą nazwą. |
| `api_token` | Token z kroku 2. Claude Code trzyma go w systemowym magazynie poświadczeń (opcja jest oznaczona jako wrażliwa), nie w pliku ustawień. |
| `locale` | Język komunikatów pluginu: `en` albo `pl`. Claude i tak odpowiada w języku, w którym piszesz. |
| `demo` | Domyślnie wyłączona. Włącz, żeby wypróbować plugin na przykładowych danych bez konta w LoadCrafcie (zobacz [Wypróbuj bez konta](#wypróbuj-bez-konta)). |
| `unattended` („Unattended mode (local LoadCraft only)”) | Domyślnie wyłączona; zostaw ją tak. Tylko do automatycznych przebiegów bez człowieka przy klawiaturze, np. w kontenerze testowym: narzędzia przestają pytać Claude Code o pozwolenie, zanim sięgną do aplikacji, coś usuną albo naliczą koszt, a każde nadal kończy się własnym pytaniem o potwierdzenie. Działa tylko wtedy, gdy adres aplikacji webowej i API jest na tym komputerze albo w sieci prywatnej; inaczej jest ignorowana (zobacz [SECURITY.pl.md](SECURITY.pl.md)). |
| `api_url` („Backend API address (leave empty if same as web app)”) | Zostaw puste. Potrzebne tylko, gdy backend stoi pod innym adresem niż aplikacja, na przykład lokalnie na osobnych portach. Wpisz pełny adres razem z `/api/v1`, np. `http://localhost:8000/api/v1`; jest używany tak, jak go wpiszesz. Puste oznacza adres aplikacji z dopiskiem `/api/v1`. |

## 4. Sprawdź instalację

Uruchom:

```text
/loadcraft:doctor
```

Komenda sprawdza po kolei wersję Node, czy serwer jest połączony, czy token jest przyjęty, czy backend jest
zgodny i czy repozytorium jest już przypisane do projektu. Przy każdej usterce mówi, jak ją naprawić. Gdy
wszystko gra, spróbuj:

```text
/loadcraft:status
```

Pokaże, do kogo należy token, z jakim projektem jest związane to repozytorium (przy pierwszym uruchomieniu z
żadnym) i jaki jest następny krok. Gdy plugin nie może działać (brak tokenu, za stary Node), Claude Code na
początku sesji wypisze też jednozdaniową wskazówkę z odesłaniem do `/loadcraft:doctor`.

## 5. Reguły uprawnień (opcjonalnie)

Domyślnie Claude Code pyta przed każdym wywołaniem narzędzia LoadCrafta. Nieszkodliwe możesz raz zezwolić w
`~/.claude/settings.json` (dla wszystkich projektów) albo w `.claude/settings.json` projektu (dla tego projektu).
Plugin nie może dostarczyć tych reguł za Ciebie.

Uruchomienie testu nigdy nie jest objęte regułami: `run_start` prosi o Twoją zgodę za każdym razem, niezależnie
od reguł. To samo dotyczy zakładania kont w Twoim systemie (`data_create_accounts`). W sesji nieinteraktywnej
(`claude -p`) te wywołania są odrzucane, bo nie ma kto odpowiedzieć. Testy uruchamiaj w zwykłej sesji.

### Wariant A: same odczyty

Pozwala asystentowi czytać stan pracy i wyniki, i nic więcej:

<!-- allow:reads begin: npm run update:shared writes this block from the catalog; do not edit -->
```json
{
  "permissions": {
    "allow": [
      "mcp__plugin_loadcraft_lc__data_check_readiness",
      "mcp__plugin_loadcraft_lc__data_get_copilot_history",
      "mcp__plugin_loadcraft_lc__data_get_generators",
      "mcp__plugin_loadcraft_lc__data_get_slots",
      "mcp__plugin_loadcraft_lc__flows_get",
      "mcp__plugin_loadcraft_lc__flows_get_copilot_history",
      "mcp__plugin_loadcraft_lc__flows_get_versions",
      "mcp__plugin_loadcraft_lc__flows_get_walks",
      "mcp__plugin_loadcraft_lc__flows_list",
      "mcp__plugin_loadcraft_lc__functional_compare_runs",
      "mcp__plugin_loadcraft_lc__functional_get_analytics",
      "mcp__plugin_loadcraft_lc__functional_get_catalog",
      "mcp__plugin_loadcraft_lc__functional_get_flows",
      "mcp__plugin_loadcraft_lc__functional_get_runs",
      "mcp__plugin_loadcraft_lc__functional_get_templates",
      "mcp__plugin_loadcraft_lc__functional_get_test_types",
      "mcp__plugin_loadcraft_lc__functional_get_validators",
      "mcp__plugin_loadcraft_lc__github_get_status",
      "mcp__plugin_loadcraft_lc__github_plan_push",
      "mcp__plugin_loadcraft_lc__process_get_status",
      "mcp__plugin_loadcraft_lc__process_wait",
      "mcp__plugin_loadcraft_lc__project_get",
      "mcp__plugin_loadcraft_lc__project_get_activity",
      "mcp__plugin_loadcraft_lc__project_get_apimap",
      "mcp__plugin_loadcraft_lc__project_get_docs",
      "mcp__plugin_loadcraft_lc__project_get_endpoints",
      "mcp__plugin_loadcraft_lc__project_list",
      "mcp__plugin_loadcraft_lc__project_list_notes",
      "mcp__plugin_loadcraft_lc__project_list_team",
      "mcp__plugin_loadcraft_lc__results_check_production",
      "mcp__plugin_loadcraft_lc__results_compare_runs",
      "mcp__plugin_loadcraft_lc__results_get_errors",
      "mcp__plugin_loadcraft_lc__results_get_report",
      "mcp__plugin_loadcraft_lc__results_get_request",
      "mcp__plugin_loadcraft_lc__run_get",
      "mcp__plugin_loadcraft_lc__run_get_profiles",
      "mcp__plugin_loadcraft_lc__run_get_saved",
      "mcp__plugin_loadcraft_lc__run_get_usage",
      "mcp__plugin_loadcraft_lc__run_list",
      "mcp__plugin_loadcraft_lc__run_plan",
      "mcp__plugin_loadcraft_lc__scenario_check_composition",
      "mcp__plugin_loadcraft_lc__scenario_get_copilot_history",
      "mcp__plugin_loadcraft_lc__scenario_get_templates",
      "mcp__plugin_loadcraft_lc__scenario_list",
      "mcp__plugin_loadcraft_lc__scenario_list_compositions",
      "mcp__plugin_loadcraft_lc__traffic_get_push_setup",
      "mcp__plugin_loadcraft_lc__traffic_get_snapshot",
      "mcp__plugin_loadcraft_lc__traffic_list_snapshots"
    ]
  }
}
```
<!-- allow:reads end -->

`results_get_traces` pokazuje żądania wysłane przez test i to, co wróciło, dlatego nie ma go w żadnym wariancie:
wartości nagłówków nigdy nie są pokazywane, rozpoznane sekrety w ciałach i adresach są maskowane, a ciało
w formacie, którego narzędzie nie umie odczytać, jest ukryte w całości.

### Wariant B: wszystko, co zostaje wewnątrz LoadCrafta

Dodaje kilka narzędzi, które nie tylko czytają, ale katalog dopuszcza je z góry (eksporty i zmiany
połączonego repozytorium). Narzędzi, które tworzą albo zmieniają rzeczy w LoadCrafcie, tu nie ma: każde pyta o
zgodę (karta zgody) albo katalog nie dopuszcza go przy instalacji, więc Claude Code pyta za każdym razem; ich
lista jest pod blokiem:

<!-- allow:inside begin: npm run update:shared writes this block from the catalog; do not edit -->
```json
{
  "permissions": {
    "allow": [
      "mcp__plugin_loadcraft_lc__data_check_readiness",
      "mcp__plugin_loadcraft_lc__data_get_copilot_history",
      "mcp__plugin_loadcraft_lc__data_get_generators",
      "mcp__plugin_loadcraft_lc__data_get_slots",
      "mcp__plugin_loadcraft_lc__flows_export_walk_image",
      "mcp__plugin_loadcraft_lc__flows_get",
      "mcp__plugin_loadcraft_lc__flows_get_copilot_history",
      "mcp__plugin_loadcraft_lc__flows_get_versions",
      "mcp__plugin_loadcraft_lc__flows_get_walks",
      "mcp__plugin_loadcraft_lc__flows_list",
      "mcp__plugin_loadcraft_lc__functional_compare_runs",
      "mcp__plugin_loadcraft_lc__functional_get_analytics",
      "mcp__plugin_loadcraft_lc__functional_get_catalog",
      "mcp__plugin_loadcraft_lc__functional_get_flows",
      "mcp__plugin_loadcraft_lc__functional_get_runs",
      "mcp__plugin_loadcraft_lc__functional_get_templates",
      "mcp__plugin_loadcraft_lc__functional_get_test_types",
      "mcp__plugin_loadcraft_lc__functional_get_validators",
      "mcp__plugin_loadcraft_lc__github_get_changes",
      "mcp__plugin_loadcraft_lc__github_get_status",
      "mcp__plugin_loadcraft_lc__github_plan_push",
      "mcp__plugin_loadcraft_lc__process_get_status",
      "mcp__plugin_loadcraft_lc__process_wait",
      "mcp__plugin_loadcraft_lc__project_get",
      "mcp__plugin_loadcraft_lc__project_get_activity",
      "mcp__plugin_loadcraft_lc__project_get_apimap",
      "mcp__plugin_loadcraft_lc__project_get_docs",
      "mcp__plugin_loadcraft_lc__project_get_endpoints",
      "mcp__plugin_loadcraft_lc__project_list",
      "mcp__plugin_loadcraft_lc__project_list_notes",
      "mcp__plugin_loadcraft_lc__project_list_team",
      "mcp__plugin_loadcraft_lc__results_check_production",
      "mcp__plugin_loadcraft_lc__results_compare_runs",
      "mcp__plugin_loadcraft_lc__results_export_report",
      "mcp__plugin_loadcraft_lc__results_get_errors",
      "mcp__plugin_loadcraft_lc__results_get_report",
      "mcp__plugin_loadcraft_lc__results_get_request",
      "mcp__plugin_loadcraft_lc__run_get",
      "mcp__plugin_loadcraft_lc__run_get_profiles",
      "mcp__plugin_loadcraft_lc__run_get_saved",
      "mcp__plugin_loadcraft_lc__run_get_usage",
      "mcp__plugin_loadcraft_lc__run_list",
      "mcp__plugin_loadcraft_lc__run_plan",
      "mcp__plugin_loadcraft_lc__scenario_check_composition",
      "mcp__plugin_loadcraft_lc__scenario_export",
      "mcp__plugin_loadcraft_lc__scenario_get_copilot_history",
      "mcp__plugin_loadcraft_lc__scenario_get_templates",
      "mcp__plugin_loadcraft_lc__scenario_list",
      "mcp__plugin_loadcraft_lc__scenario_list_compositions",
      "mcp__plugin_loadcraft_lc__traffic_get_push_setup",
      "mcp__plugin_loadcraft_lc__traffic_get_snapshot",
      "mcp__plugin_loadcraft_lc__traffic_list_snapshots"
    ]
  }
}
```
<!-- allow:inside end -->
<!-- left-out begin: npm run update:shared -->Pominięte są też, bo za każdym razem pytają o zgodę (karta zgody) albo katalog nie dopuszcza ich przy instalacji: `data_ask_copilot`, `data_check_dataset`, `data_create_dataset`, `data_delete`, `data_generate_dataset`, `data_get_dataset`, `data_list_datasets`, `data_regenerate_column`, `data_regenerate_dataset`, `data_restore_dataset`, `data_set_slot_label`, `data_suggest_actions`, `data_update_dataset`, `flows_apply_copilot_changes`, `flows_ask_copilot`, `flows_delete`, `flows_describe_journeys`, `flows_duplicate`, `flows_generate_from_endpoints`, `flows_generate_from_har`, `flows_generate_from_suggestions`, `flows_import_har`, `flows_merge`, `flows_migrate_docs`, `flows_record_journeys`, `flows_regenerate`, `flows_restore_version`, `flows_retry_walk`, `flows_save`, `flows_save_walk_note`, `flows_set_poll_terminals`, `flows_suggest_journeys`, `functional_delete`, `functional_generate_payloads`, `functional_generate_test_types`, `functional_get_results`, `functional_restore_flow`, `functional_save_catalog`, `functional_save_flow`, `functional_save_template`, `functional_save_test_types`, `functional_save_validators`, `functional_start_run`, `functional_suggest_test_types`, `functional_suggest_validators`, `github_connect`, `github_disconnect`, `github_push`, `process_cancel`, `process_set_choices`, `process_watch`, `project_analyze_setup`, `project_apply_setup`, `project_check_env`, `project_connect_telemetry`, `project_create`, `project_delete`, `project_disconnect_telemetry`, `project_get_envs`, `project_get_http_settings`, `project_import_docs`, `project_save_env`, `project_save_member`, `project_set_active_docs`, `project_set_apimap`, `project_set_http_settings`, `project_set_profile`, `project_update`, `project_update_note`, `results_analyze_run`, `results_get_logs`, `results_get_traces`, `results_set_baseline`, `run_delete`, `run_save`, `run_save_profile`, `run_set_schedule`, `run_start`, `run_start_saved`, `scenario_ask_copilot`, `scenario_check_drift`, `scenario_check_self`, `scenario_compile_composition`, `scenario_delete`, `scenario_generate`, `scenario_get`, `scenario_get_composition`, `scenario_get_composition_code`, `scenario_get_versions`, `scenario_regenerate`, `scenario_restore_version`, `scenario_save`, `scenario_save_composition`, `scenario_set_composition_type`, `scenario_suggest_split`, `scenario_update_pins`, `traffic_create_token`, `traffic_delete`, `traffic_import_snapshot`.<!-- left-out end -->

Celowo pominięte, żeby Claude Code dalej pytał: `run_start` i `data_create_accounts` (dotykają Twojego systemu;
Claude Code i tak pyta o nie za każdym razem), `data_create_dataset` (może wysłać do LoadCrafta plik z kontami),
`data_suggest_actions` (pokazuje kartę zgody i pyta model huba danych LoadCrafta; dopóki serwer sam nie pyta o zgodę, pytanie Claude Code jest jedynym), `data_set_bindings` (zmienia, które zbiory danych czyta test),
`scenario_check_self` i `scenario_generate` (przepuszczają jednego użytkownika testowego przez Twoją aplikację; generowanie scenariusza kończy się tym sprawdzeniem), `flows_describe_journeys` i `flows_record_journeys` (przeglądarka
przechodzi przez Twoją aplikację i może się logować), `results_get_traces` (pokazuje żądania wysłane przez test i odpowiedzi Twojej aplikacji), `flows_import_har` i `flows_generate_from_har` (wysyłają nagranie, które zawiera
prawdziwą sesję), `process_cancel` (zatrzymuje test) oraz `project_delete` i `flows_delete` (usuwają na stałe). Niezależnie od
tej listy Claude Code pyta Cię przed każdym wywołaniem obu usunięć (także w trybie bypass i auto), a samo usunięcie
kończy się pytaniem, które zadaje Ci asystent, i usuwa tylko Twoje „tak”; gdzie nikt nie odpowie
(`claude -p`), nic nie jest usuwane, a usuwasz w aplikacji.
`project_check_env`, `project_apply_setup` i `project_import_docs` mogą wysłać kilka żądań kontrolnych na
środowisko, które nie jest chronione; jeśli tego nie chcesz, pomiń je także. Dozwolone czy nie, `project_set_profile` i `flows_migrate_docs` najpierw pokazują zmianę
i zapisują ją dopiero po Twoim „tak”.

Projekt usuwa się tylko w aplikacji LoadCraft, przez jego właściciela po zalogowaniu: żaden token API tego nie zrobi,
więc `project_delete` niczego nie wysyła i podaje link do ustawień projektu (Danger Zone). Usunięcie flowów (`flows_delete`), jak każde inne wywołanie, które wymaga Twojej zgody, następuje
dopiero po Twoim „tak” na pytanie, którym kończy się wywołanie: asystent zadaje je dosłownie i dopiero po Twoim
wyraźnym „tak” wywołuje narzędzie jeszcze raz z jednorazowym tokenem, związanym dokładnie z tym wywołaniem
(wygasa po 15 minutach, a zmieniony argument wymaga nowego pytania). To „tak” przechodzi przez asystenta: plugin
nie odróżni Twojej odpowiedzi od zmyślonej przez asystenta, więc gwarancja opiera się na tym, że asystent trzyma
się instrukcji. Odpowiadaj na te pytania sam, a w trybie `bypassPermissions`, w którym asystent zmienia też
ustawienia bez pytania, do usuwania wybierz tryb, który pyta.

## Aktualizacja

```bash
claude plugin marketplace update loadcraft
claude plugin update loadcraft@loadcraft
```

Potem uruchom Claude Code ponownie: nowa wersja zaczyna działać po restarcie.

## Odinstalowanie

```text
/plugin uninstall loadcraft@loadcraft
```

Odinstalowanie niczego nie usuwa w LoadCrafcie ani w Twoim repozytorium. Folder `loadcraft/` w projekcie zostaje
(trzyma opis API i powiązanie z projektem). Żeby mieć pewność, że token nie zadziała, odwołaj go w LoadCrafcie w
**Konto → Tokeny API**.

## Opcjonalnie: mod

Plugin ma w zestawie mod: wiersz stanu nad promptem z jednym wierszem postępu, gdy coś trwa, okno przed założeniem
kont i przed zatrzymaniem testu, jedną linię w transkrypcie (w VS Code także toast), gdy test się kończy, oraz
`/loadcraft-stop`. Własny panel jest planowany. Jest domyślnie włączony, a plugin działa tak samo bez niego. Jak to sprawdzić, co robi i jak go
wyłączyć: [mod/docs/USER.pl.md](../../mod/docs/USER.pl.md). Uwaga: `claude --safe-mode` i wyłączenie pluginu w
`/plugin` wyłączają cały plugin, nie tylko mod.

## Wypróbuj bez konta

Tryb demonstracyjny uruchamia plugin na małym przykładowym backendzie, który startuje na Twoim komputerze, na
przykładzie aplikacji `shop`. Nie potrzebuje konta w LoadCrafcie, tokenu ani sieci. Każdy wynik kończy się linią
„tryb demonstracyjny — dane przykładowe”, a do Twojego repozytorium nic nie trafia (powiązanie z przykładowym
projektem leży w katalogu tymczasowym).

Z pluginu: włącz opcję `demo` (ustawienia loadcraft w `/plugin`) i uruchom Claude Code ponownie. Plugin nadal prosi o
`api_token`, bo to opcja wymagana; wpisz dowolny tekst, tryb demonstracyjny nigdzie go nie wysyła. `loadcraft_url`
i `api_url` zostaw bez zmian (adres domyślny liczy się jako nieustawiony). Tryb odmawia startu, gdy ustawisz inny
adres, żeby przykładowe dane nigdy nie pomieszały się z prawdziwym LoadCraftem. Wyłącz `demo`, żeby wrócić do swojego konta.

Ręcznie, bez pluginu (na przykład do nagrania sesji), z kopii tego repozytorium i Node 22 lub nowszego:

```bash
LOADCRAFT_DEMO=1 node mcp/dist/server.mjs
```

Zegar przykładowego backendu chodzi 30 razy szybciej niż rzeczywisty, więc dziesięciominutowy test trwa około
dwudziestu sekund; współczynnik zmienia `LOADCRAFT_DEMO_SPEED`. Tryb potrzebuje pliku `mcp/dist/demo-backend.mjs`
obok `server.mjs`. Dane przykładowe w repozytorium `evals/fixtures/shop` (opis API i pliki kont) pasują do przykładu
aplikacji `shop`; uruchom Claude Code w tym folderze, żeby przejść całą sesję.

## Inne narzędzia

Cursor, GitHub Copilot i inni asystenci nie mogą używać pluginu. Nadal mogą korzystać z czterech skilli
przygotowania (opis API, journeys, API zdarzeń, opis projektu); zobacz [instalację skilli](../../skills/INSTALL.pl.md).
Codex: zobacz [sekcję Codex](#codex) (skille plus ręcznie skonfigurowany serwer MCP).

## Codex

Plugin Codexa dostarcza wszystkie skille z `skills/`: cztery skille przygotowania, skill prowadzący `loadcraft-test`
oraz polecenia `status` i `doctor`. Oba polecenia są napisane dla Claude Code (sprawdzają jego ustawienia pluginu i
nazywają jego narzędzia); w Codeksie je pomiń. Manifest Codexa wskazuje jeden katalog skilli, więc nie da się ich
pominąć bez drugiej kopii skilli. Plugin nie uruchamia za Ciebie serwera MCP: dokumentacja pluginów Codexa nie opisuje
sposobu, w jaki plugin przekazałby sekret (token API) dołączonemu serwerowi stdio, więc manifest nie deklaruje
serwera i dodajesz serwer LoadCraft do Codexa samodzielnie. To ten sam `mcp/dist/server.mjs`, którego używa plugin
Claude Code.

1. Pobierz kopię tego repozytorium i zapisz bezwzględną ścieżkę do `mcp/dist/server.mjs` (wymagany Node 22 lub nowszy).
2. Wydaj token API w LoadCraft w **Konto → Tokeny API** i wyeksportuj go w powłoce, z której uruchamiasz Codexa:

   ```bash
   export LOADCRAFT_API_TOKEN="<twój token>"
   ```

3. Dodaj serwer do `~/.codex/config.toml` (albo do `.codex/config.toml` zaufanego projektu):

   ```toml
   [mcp_servers.loadcraft]
   command = "node"
   args = ["/path/to/onboard/mcp/dist/server.mjs"]
   env_vars = ["LOADCRAFT_API_TOKEN"]

   [mcp_servers.loadcraft.env]
   LOADCRAFT_URL = "https://app.loadcraft.io"
   LOADCRAFT_LOCALE = "pl"
   ```

   `env_vars` przekazuje zmienną po nazwie z Twojego środowiska, więc token nie trafia do pliku. Nie wpisuj tokenu
   w `[mcp_servers.loadcraft.env]`: ta tabela przechowuje wartości jawnym tekstem. To przekazywanie zmiennych
   środowiska przez Codexa, nie magazyn poświadczeń. Opcjonalnie: `LOADCRAFT_API_URL` zmienia adres API (na
   przykład `http://localhost:8000`), a `LOADCRAFT_WORKSPACE` ustawia folder projektu (domyślnie folder, w którym
   Codex uruchamia serwer).

4. Uruchom Codexa ponownie i sprawdź, czy serwer `loadcraft` jest na liście (`/mcp` w interfejsie terminala).

Skill prowadzący nazywa narzędzia krótkimi nazwami; Codex pokazuje je pod nazwą serwera, dla serwera powyżej jako
`mcp__loadcraft__<narzędzie>` (na przykład `mcp__loadcraft__run_start`). Jego pierwszy krok, wczytanie narzędzi jednym
wyszukiwaniem, dotyczy Claude Code i w Codeksie jest pomijany, bo tam narzędzia są dostępne od początku. Pytania zadaje
przez `AskUserQuestion`, gdy to narzędzie istnieje, a w przeciwnym razie zwykłym tekstem z ponumerowanymi opcjami.
Polecenia `status` i `doctor` są napisane dla Claude Code.
