# dev/ — deweloperskie wersje pluginu LoadCraft

Ten katalog zawiera narzędzia dla osób, które rozwijają plugin. Nic z niego nie trafia do użytkowników:
produkt (`.claude-plugin/`, `mcp/dist/server.mjs`, `mod/register.js`) nie odwołuje się do `dev/`, paczka pluginu
go pomija, a pilnują tego testy architektury (`mcp/test/architecture.stories.test.ts`,
`mcp/test/architecture.devObs*.test.ts`, `mcp/test/telemetry.build.test.ts`).

| Narzędzie        | Co daje                                                                                         | Szczegóły                                        |
| ---------------- | ----------------------------------------------------------------------------------------------- | ------------------------------------------------ |
| `dev/ui-stories` | galeria elementów interfejsu na danych przykładowych (`/loadcraft-stories`)                     | [dev/ui-stories/README.md](ui-stories/README.md) |
| `dev/obs`        | lokalny stos obserwowalności i **deweloperska wersja pluginu** z własnymi śladami OpenTelemetry | [dev/obs/README.md](obs/README.md)               |

## Deweloperska wersja pluginu w skrócie

To ten sam plugin co produkcyjny (te same narzędzia, skille, mod, nazwa `loadcraft` i serwer `lc`), zbudowany
z jedną różnicą: serwer MCP ma włączony emiter śladów OpenTelemetry. W zwykłym buildzie ten kod i biblioteki
OpenTelemetry są wycinane w całości (wtyczka esbuild podmienia moduł telemetrii na pusty); biblioteki są tylko
w `devDependencies`.

|              | Plugin produkcyjny                   | Plugin deweloperski                                              |
| ------------ | ------------------------------------ | ---------------------------------------------------------------- |
| Skąd         | instalacja z marketplace             | `npm run build:obs` → `dev/obs/plugin/` (generowany, poza gitem) |
| Serwer MCP   | `mcp/dist/server.mjs` bez telemetrii | ten sam kod + emiter śladów                                      |
| Wysyła dane  | nic poza żądaniami do LoadCraft      | dodatkowo ślady na `127.0.0.1:4320` (tylko pętla zwrotna)        |
| Uruchomienie | zwykłe `claude`                      | `claude --plugin-dir dev/obs/plugin`                             |

## Jak uruchomić (od zera)

```bash
# 0. po pobraniu zmian: zależności (także deweloperskie, m.in. OpenTelemetry)
cd mcp && npm ci && cd ..

# 1. stos obserwowalności (raz; Grafana na http://127.0.0.1:3002)
docker compose -f dev/obs/docker-compose.yaml up -d

# 2. build deweloperskiej wersji pluginu
cd mcp && npm run build:obs && cd ..

# 3. w Claude Code: /plugin → wyłącz zainstalowany plugin loadcraft (dwie kopie tego samego
#    serwera nie powinny działać naraz)

# 4. sesja z obserwacją, w katalogu projektu przypiętego do LoadCraft
claude --settings <repo>/dev/obs/settings.json --plugin-dir <repo>/dev/obs/plugin

# 5. po pracy: /exit, potem /plugin → włącz z powrotem zainstalowany plugin
```

Przy pierwszym starcie Claude Code może zapytać o opcje pluginu (adres LoadCraft, adres API, token API),
bo traktuje kopię z `--plugin-dir` jak osobny plugin. Wpisz je tak jak przy instalacji; żadna wartość nie
trafia do plików w repozytorium.

`--settings dev/obs/settings.json` włącza telemetrię samego Claude Code (zdarzenia, metryki, ślady). Bez tej
flagi Claude Code nie wysyła nic, a bez `--plugin-dir dev/obs/plugin` plugin nie wysyła śladów. Obie rzeczy
działają niezależnie.

## Typowe problemy

| Objaw                                                         | Przyczyna                                                                    | Co zrobić                                                          |
| ------------------------------------------------------------- | ---------------------------------------------------------------------------- | ------------------------------------------------------------------ |
| `npm run build:obs`: `Could not resolve "@opentelemetry/api"` | po pobraniu zmian nie doinstalowano zależności deweloperskich                | `cd mcp && npm ci`                                                 |
| w Tempo brak `loadcraft-plugin`                               | sesja uruchomiona bez `--plugin-dir dev/obs/plugin` albo kontener nie działa | sprawdź `curl -s http://127.0.0.1:3002/api/health` i komendę sesji |
| w Grafanie tylko `claude-code`, nic z pluginu                 | działa zainstalowany plugin zamiast deweloperskiego                          | `/plugin` → wyłącz zainstalowany                                   |
| dashboard bez zmian po edycji pliku                           | Grafana czyta pliki co 30 s                                                  | odczekaj; restart kontenera tylko po zmianie montowań              |

## Bezpieczeństwo

- Wszystko działa lokalnie: porty kontenera są związane z `127.0.0.1`, a serwer odrzuca endpoint telemetrii spoza
  pętli zwrotnej.
- Ślady pluginu mają zamkniętą listę atrybutów (`mcp/src/telemetry/allowList.ts`): bez nagłówków, ciał, adresów,
  wartości parametrów ścieżki i surowych argumentów; trasy jako szablony. Test z kanarkami sekretów sprawdza cały
  wysyłany ładunek.
- Telemetria Claude Code nie zawiera treści promptów ani odpowiedzi; zawiera nazwy i argumenty narzędzi oraz
  polecenia Bash (dane zostają w lokalnym wolumenie, `docker compose -f dev/obs/docker-compose.yaml down -v` je usuwa).
