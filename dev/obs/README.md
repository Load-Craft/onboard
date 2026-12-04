# dev/obs — lokalny stos obserwowalności (tylko deweloperski)

Przegląd wszystkich narzędzi deweloperskich i skrót uruchomienia deweloperskiej wersji pluginu: [dev/README.md](../README.md).

Jeden kontener `grafana/otel-lgtm` (Grafana, Prometheus, Loki, Tempo i kolektor OpenTelemetry) oraz plik
ustawień dla Claude Code. Służy do oglądania, co robi sesja Claude Code z pluginem. To narzędzie
deweloperskie: nie wchodzi do paczki pluginu, nie jest nigdzie wskazywane przez produkt, a zwykłe
`claude` nie wysyła niczego.

## Start, stop, czyszczenie

```bash
docker compose -f dev/obs/docker-compose.yaml up -d      # start (pierwszy raz pobiera obraz)
docker compose -f dev/obs/docker-compose.yaml stop       # stop, dane zostają w wolumenie
docker compose -f dev/obs/docker-compose.yaml down -v    # usuń kontener i wolumen z danymi
```

Obraz jest przypięty do wersji `0.41.2` i do jej skrótu (digest). Zmiana wersji to zmiana pliku
`docker-compose.yaml` i ponowne sprawdzenie [wydań](https://github.com/grafana/docker-otel-lgtm/releases).

## Porty (tylko 127.0.0.1)

| Usługa          | Adres                   |
| --------------- | ----------------------- |
| Grafana         | `http://127.0.0.1:3002` |
| OTLP przez gRPC | `127.0.0.1:4319`        |
| OTLP przez HTTP | `127.0.0.1:4320`        |

Grafana ma włączony dostęp anonimowy z rolą Admin. To jest dopuszczalne wyłącznie dlatego, że port jest
opublikowany na `127.0.0.1`; nie zmieniaj adresu na `0.0.0.0` ani nie wystawiaj portu w sieci.

## Sesja z obserwacją

```bash
claude --settings dev/obs/settings.json
```

Plik `settings.json` zawiera wyłącznie blok `env`: włącza telemetrię Claude Code (metryki, logi, ślady w wersji
beta), kieruje ją na kontener, ustawia temporalność `cumulative` (z domyślną `delta` metryki nie docierają do
Prometheusa), krótkie interwały eksportu i atrybut `deployment.environment=dev`.

Co jest wysyłane:

- liczniki i histogramy sesji (koszt, tokeny, czas aktywny), zdarzenia (`tool_decision`, `tool_result`, `api_request`,
  `mcp_server_connection` i inne) oraz ślady (`claude_code.interaction`, `claude_code.tool` i dalej);
- szczegóły narzędzi (`OTEL_LOG_TOOL_DETAILS=1`): nazwy narzędzi MCP i skilli, argumenty, polecenia Bash i ścieżki
  plików **wszystkich** narzędzi, nie tylko pluginu. Dane zostają w lokalnym wolumenie.

Czego nie ma: treści promptów, odpowiedzi modelu, treści wyników narzędzi i surowych ciał żądań API
(`OTEL_LOG_USER_PROMPTS`, `OTEL_LOG_ASSISTANT_RESPONSES`, `OTEL_LOG_TOOL_CONTENT` i `OTEL_LOG_RAW_API_BODIES`
nie są ustawione). Test architektury pilnuje, żeby nie trafiły do pliku.

Zwykłe `claude` bez flagi `--settings` nie ma tych zmiennych i nic nie wysyła. Samego pluginu ta sesja nie widzi od
środka: jego własne ślady daje tylko zbudowany osobno plugin deweloperski (następna sekcja).

## Sesja z obserwowanym pluginem (własne ślady serwera MCP)

Serwer MCP pluginu ma w buildzie deweloperskim emiter śladów OpenTelemetry (`mcp/src/telemetry`). Zwykły build
(`mcp/dist/server.mjs`, to, co jedzie do użytkowników) nie zawiera ani telemetrii, ani bibliotek OpenTelemetry: test
`mcp/test/telemetry.build.test.ts` sprawdza to na pliku. Zakres: tylko deweloperski, tylko pętla zwrotna (`127.0.0.1`).

```bash
# 1. kontener (raz): docker compose -f dev/obs/docker-compose.yaml up -d
# 2. build pluginu z telemetrią do dev/plugin/ (katalog generowany, poza gitem)
cd mcp && npm run build:dev && cd ..
# 3. sesja w osobnym profilu (opis: dev/README.md), ścieżki bezwzględne, katalog inny niż repozytorium pluginu
CLAUDE_CONFIG_DIR=~/.claude-loadcraft-dev claude --settings <repo>/dev/obs/settings.json --plugin-dir <repo>/dev/plugin
```

Co jest w `dev/plugin/`: manifest (kopia produkcyjnego, opcje pluginu pytają o wartości jak zwykle, żadna wartość nie
trafia do plików), `mcp/servers.json` z serwerem `lc` wskazującym na `mcp/dist/server.mjs` z tego katalogu, `hooks/`, produkcyjny
mod (`mod/register.js`, `mod/types`), `skills/` oraz `mcp/dist/demo-backend.mjs` (tryb demonstracyjny). Nazwa pluginu i
serwera zostają `loadcraft` i `lc`, więc dashboardy (`plugin_loadcraft_lc`) działają bez zmian. Profil deweloperski nie ma
zainstalowanej wersji produkcyjnej, więc dwie kopie nie działają naraz.

Przełącznik serwera to dwie zmienne w bloku `env` pliku `dev/plugin/mcp/servers.json`: `LOADCRAFT_OTEL=1` i
`LOADCRAFT_OTEL_ENDPOINT=http://127.0.0.1:4320`. Claude Code nie przekazuje serwerom MCP zmiennych `OTEL_*`, a blok `env`
w konfiguracji serwerów MCP jest udokumentowanym sposobem na zmienne serwera, dlatego przełącznik jest tam, a nie w `settings.json`.
Standardowe `OTEL_*` niczego w serwerze nie włączają. Endpoint spoza pętli zwrotnej serwer odrzuca (log na stderr:
`telemetry stays off`) i działa bez telemetrii.

Co wysyłają spany (nazwa usługi `loadcraft-plugin`, `deployment.environment=dev`):

| Span         | Atrybuty                                                                                                                                                                                                       |
| ------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `lc.tool`    | nazwa narzędzia, moduł i poziom zgody z katalogu, efekt, wynik (`done`, `running`, `asked`, `error`…), kod błędu, karta zgody, `lc.from_panel`, `lc.demo`, argumenty w postaci z dziennika wywołań (maskowane) |
| `lc.http`    | metoda, **szablon trasy** (`/api/v1/projects/{project_id}`), kod odpowiedzi, rozmiar odpowiedzi; dziecko `lc.tool`                                                                                             |
| `lc.consent` | odpowiedź osoby na pytanie serwera (`asked`, `accepted`, `declined`); dziecko `lc.tool`                                                                                                                        |
| `lc.poll`    | rodzaj operacji, czas oczekiwania, czy operacja się skończyła, czy skończył się limit czasu                                                                                                                    |

Czego nie ma: nagłówków, zapytań, ciał, adresów i hostów, wartości parametrów ścieżki, treści błędów backendu, wyników
narzędzi, surowych argumentów. Lista atrybutów jest zamknięta (`TELEMETRY_ATTRIBUTES` w `mcp/src/telemetry/allowList.ts`,
przypięta testem); atrybut spoza listy albo wartość złego rodzaju jest odrzucana, każdy tekst przechodzi tę samą maskę co
dziennik wywołań, a span, w którym zostałby sekret (token), nie jest wysyłany. Błąd wysyłki nigdy nie psuje wywołania
narzędzia. Spany nie niosą jeszcze `traceparent` do backendu ani połączenia z rozpiętościami Claude Code.

Jak sprawdzić, że spany dochodzą: Grafana (`http://127.0.0.1:3002`), **Explore**, źródło **Tempo**, zapytanie TraceQL:

```text
{ resource.service.name = "loadcraft-plugin" }
{ resource.service.name = "loadcraft-plugin" && name = "lc.http" && span.http.response.status_code >= 400 }
```

Po kilku wywołaniach narzędzi w sesji powinny być widoczne ślady `lc.tool` z dziećmi `lc.http`. Spany są wysyłane co ok.
1 s i przy zamknięciu serwera.

## Dashboardy

Trzy dashboardy w folderze `General` ładują się z plików `dev/obs/dashboards/*.json` (zamontowane tylko do odczytu).
Grafana sprawdza pliki co 30 s, więc po zmianie pliku dashboard odświeża się sam, bez restartu kontenera. Kontener trzeba
utworzyć na nowo (`docker compose -f dev/obs/docker-compose.yaml up -d`) tylko po zmianie montowań w `docker-compose.yaml`.

Stałe kolory we wszystkich: zielony to powodzenie, czerwony błąd, bursztynowy odmowa albo zgoda poza konfiguracją, niebieski model
(zapytania do API, koszt), fioletowy LoadCraft. Narzędzia MCP są pokazane jako „serwer · narzędzie”.

Wszystkie panele pokazują **wywołania modelu**. Odczyty w tle, które wykonuje panel moda przez `$.mcp.call`
(`tool_input` z `from_panel=true`, ok. 98% wywołań MCP przy otwartym panelu), są w zwiniętym wierszu na dole każdego
dashboardu.

- **Claude Code — przegląd**: kafelki (sesje, koszt, wywołania LoadCraft, błędy; ostatnie 24 h i 24 h wcześniej), koszt na
  godzinę według modelu, tokeny z udziałem pamięci podręcznej, trzy paski (najczęstsze, najwolniejsze P95, najczęściej
  zawodzące), mapa cieplna czasów LoadCraft, tabela sesji (kliknięcie sesji otwiera dashboard sesji);
- **Claude Code — sesja**: czas, wywołania, błędy %, odmowy, koszt, tokeny; oś czasu sesji (pasy: model, LoadCraft, inne
  narzędzia, zgody, odmowy); ślad Tempo wybranej interakcji; tabela wywołań po kolei (wynik ✓/✗, czas jako pasek, decyzja,
  link do śladu); paski czasu według narzędzia i kosztu według zapytania; tabela odmów i błędów.

- **LoadCraft — narzędzia** (`loadcraft-tools`): własne ślady pluginu (wymaga sesji z `dev/plugin`, patrz wyżej). Kafelki
  (wywołania modelu, błędy %, zgody, żądania do backendu, P95), tabela narzędzi (wywołania, błędy, P95 czasu, link do
  wyszukiwania TraceQL w Explore), kody błędów, backend (trasy, P95 według trasy, kody odpowiedzi w czasie, błędy według
  trasy), zgody (w czasie i według narzędzia), oczekiwanie na operacje, lista śladów wywołań modelu z wodospadem pod spodem,
  zwinięty wiersz z odczytami panelu moda. Dane przez TraceQL metrics w Tempo (`count_over_time`, `quantile_over_time`,
  `by(...)`, zapytania strukturalne `>>`); metryki ze spanów (`traces_spanmetrics_*`) mają tylko wymiary `span_name`
  i `status_code`, więc służą jedynie do kafli w wierszu odczytów panelu. Percentyle Tempo są przybliżone (przedziały potęgi
  dwójki). Czasu decyzji o zgodzie jeszcze nie ma: span zgody trwa ułamek milisekundy, a pytanie i odpowiedź to dwa osobne
  wywołania.

Fakty o nazwach metryk, zdarzeń i śladów oraz o polach `tool_input`: `T0-facts.md`.

## Gdzie patrzeć

Grafana, **Explore**, źródło danych:

- **Prometheus** — metryki Claude Code,
- **Loki** — zdarzenia (logi),
- **Tempo** — ślady.

Gotowe zapytania (nazwy są oczekiwane według dokumentacji Claude Code; potwierdza je `T0-checklist.md`):

```text
# Prometheus: koszt sesji według modelu
sum by (model) (claude_code_cost_usage_USD_total)

# Prometheus: tokeny według typu
sum by (type, model) (claude_code_token_usage_tokens_total)

# Loki: wyniki narzędzi pluginu (wymaga OTEL_LOG_TOOL_DETAILS=1)
{service_name="claude-code"} | event_name="tool_result" | tool_parameters=~".*plugin_loadcraft_lc.*"

# Loki: decyzje o uprawnieniach (w tym odmowy)
{service_name="claude-code"} | event_name="tool_decision" | decision="reject"

# Tempo (TraceQL): czas wywołań narzędzi
{ name = "claude_code.tool" }
```

## Dane i sprzątanie

Dane leżą w wolumenie `loadcraft-dev-obs_lgtm-data`. `down -v` usuwa je bezpowrotnie. Obraz jest przeznaczony do
pracy deweloperskiej; nie ma tu retencji ani kopii zapasowych.
