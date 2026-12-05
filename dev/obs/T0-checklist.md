# T0 — próba na żywo: lista kroków

Cel: zobaczyć, jak sesja Claude Code z pluginem LoadCraft wygląda w stosie `dev/obs`, i zapisać fakty potrzebne do
dalszych kroków (nazwy metryk, zdarzeń i spanów, kształt odmowy, możliwość połączenia danych po identyfikatorze sesji).

## A. Kroki właściciela

1. Start stosu (pierwszy raz pobiera obraz):

   ```bash
   docker compose -f dev/obs/docker-compose.yaml up -d
   curl -s http://127.0.0.1:3002/api/health
   ```

   Oczekiwane: `"database": "ok"`.

2. Katalog testowy i sesja z obserwacją (z korzenia repozytorium pluginu; katalog testowy dowolny, pusty):

   ```bash
   mkdir -p ~/obs-trial && cd ~/obs-trial
   claude --settings <ścieżka-do-repo>/dev/obs/settings.json --plugin-dir <ścieżka-do-repo>
   ```

   Okno zaufania do katalogu potwierdzasz sam.

3. W sesji wywołaj 2–3 narzędzia pluginu i zanotuj godzinę każdego wywołania:
   1. jedno zwykłe odczytowe (np. lista projektów),
   2. jedno, które okno własne moda odrzuca (wywołanie z argumentem, którego mod nie przepuszcza),
   3. jedno z kartą zgody (narzędzie zapisujące; odpowiedz na kartę, a potem w drugim podejściu odmów).
4. Poczekaj kilkanaście sekund (interwały eksportu to 1–5 s), zakończ sesję (`/exit`).
5. Zostaw kontener włączony i poinformuj agenta, że można czytać dane. Po próbie: `stop` albo `down -v`.

## B. Zapytania agenta (tylko odczyt)

Wszystko przez Grafanę (`127.0.0.1:3002`, anonimowy Admin), serwer proxy źródeł danych. Dane uwierzytelniające nie są potrzebne.

```bash
G=http://127.0.0.1:3002/api/datasources/proxy/uid
```

1. Metryki. Nazwy, w jakiej postaci dotarły do Prometheusa:

   ```bash
   curl -s "$G/prometheus/api/v1/label/__name__/values" | grep -i -E 'claude|session|token|cost'
   curl -s "$G/prometheus/api/v1/series" --data-urlencode 'match[]={__name__=~"claude_code.*"}' -G | head -c 3000
   ```

   Zapisz: pełne nazwy (z sufiksami `_total`, jednostką), etykiety (`session_id`, `model`, `type`), czy próbki pojawiły się
   mimo `cumulative`.

2. Zdarzenia. Etykiety strumieni i nazwy zdarzeń:

   ```bash
   curl -s "$G/loki/loki/api/v1/labels"
   curl -s "$G/loki/loki/api/v1/label/service_name/values"
   curl -s -G "$G/loki/loki/api/v1/query_range" --data-urlencode 'query={service_name="claude-code"}' --data-urlencode 'limit=200' | head -c 6000
   ```

   Zapisz: nazwę pola zdarzenia (`event_name` albo `event.name`), listę zdarzeń z sesji, atrybuty `tool_result` i
   `tool_decision` dla narzędzi pluginu (`mcp_server_name`, `mcp_tool_name`, `success`, `duration_ms`, `decision`, `source`).

3. Ślady. Nazwy spanów i drzewo jednego wywołania:

   ```bash
   curl -s -G "$G/tempo/api/search" --data-urlencode 'q={ name =~ "claude_code.*" }' --data-urlencode 'limit=20'
   curl -s "$G/tempo/api/v2/search/tag/name/values"
   curl -s "$G/tempo/api/traces/<traceID>"
   ```

   Zapisz: nazwy spanów (`claude_code.interaction`, `claude_code.tool`, `claude_code.tool.execution`, `claude_code.tool.blocked_on_user`
   i inne), atrybuty spanu narzędzia pluginu.

4. Odmowa moda. W Loki dla wywołania z kroku A.3.2: zdarzenie `tool_result` z `success="false"` i polem błędu albo
   `tool_decision` ze źródłem `hook`. Zapisz, który z nich niesie kod odmowy i czy w ogóle go widać (treść wyniku narzędzia
   jest wyłączona).

5. Karta zgody. W Loki dla wywołania z A.3.3: kolejność zdarzeń (`tool_decision`, `tool_result`), czas oczekiwania na
   decyzję (span `claude_code.tool.blocked_on_user`, jeśli jest).

6. Połączenie z pluginem w przyszłości. Zapisz, jaki identyfikator sesji niosą wszystkie trzy sygnały (`session_id` w
   metrykach, `session.id` w zdarzeniach i spanach) i czy któryś atrybut wywołania MCP (identyfikator wywołania narzędzia
   `tool_use_id`) pozwoli później połączyć dane Claude Code z danymi pluginu.

7. Higiena: sprawdź, że w danych nie ma treści promptów ani odpowiedzi (`user_prompt` ma mieć `<REDACTED>`), oraz zanotuj,
   które atrybuty zawierają dane identyfikujące osobę (np. `user.email`).

Wynik: plik z tabelą faktów (nazwa, miejsce, przykład, pewność). Nie wpisuj do niego wartości tokenów ani zawartości środowiska.
