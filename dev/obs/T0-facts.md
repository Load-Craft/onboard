# T0 — fakty z żywego kontenera

Źródło: zapytania tylko do odczytu przez serwer proxy Grafany (`/api/datasources/proxy/uid/<uid>/…`), Claude Code
2.1.325, kontener `grafana/otel-lgtm:0.41.2` (Grafana 13.3.1). Ustawienia z `settings.json`. Nie ma tu wartości
atrybutów identyfikujących osobę, treści promptów ani tokenów; wymieniono tylko nazwy.

Stan danych przy poprawce (01.12): dwie sesje, ok. 560 wywołań narzędzi MCP LoadCraft w 22 minutach, w tym ok. 545 to
odczyty tła panelu moda. Pewność: P = potwierdzone w danych, D = z dokumentacji lub przez analogię, nie widziane w danych.

## 1. Prometheus

| Metryka (po konwersji przez Prometheus) | Typ     | Etykiety poza wspólnymi                                                                     | Pewność |
| --------------------------------------- | ------- | ------------------------------------------------------------------------------------------- | ------- |
| `claude_code_session_count_total`       | licznik | `start_type` (wartość `fresh`)                                                              | P       |
| `claude_code_active_time_seconds_total` | licznik | `type` (`user`, `cli`)                                                                      | P       |
| `claude_code_cost_usage_USD_total`      | licznik | `model`, `query_source` (`main`, `auxiliary`), `effort`                                     | P       |
| `claude_code_token_usage_tokens_total`  | licznik | `type` (`input`, `output`, `cacheRead`, `cacheCreation`), `model`, `query_source`, `effort` | P       |

Etykiety wspólne wszystkich czterech: `session_id`, `service_name`, `service_version`, `job`, `terminal_type`,
`deployment_environment`, `anthropic_plan`, `anthropic_provider`, `anthropic_custom_base_url`, oraz etykiety osoby i
organizacji (`user_email`, `user_id`, `user_account_id`, `user_account_uuid`, `organization_id`).

- Przy `cumulative` próbki docierają; z domyślną `delta` nie docierały (opis w README).
- Nie ma histogramów Claude Code ani metryk narzędzi: liczby wywołań, błędów i czasów narzędzi są **tylko** w zdarzeniach
  (Loki) i śladach.
- `traces_spanmetrics_*` (`calls_total`, `latency_*`, `size_total`) generuje sam kontener ze śladów; etykiety: `service`,
  `span_name`, `span_kind`, `status_code`. **Bez `session_id`.**
- Licznik skumulowany: pierwsza próbka nowej serii nie wchodzi do `increase()`. Do sum używaj `max_over_time` (sesja) albo
  zdarzeń `api_request` z Loki (dokładne).
- Zapytanie chwilowe po kilku minutach od końca sesji zwraca pusto (przestarzałe serie); zapytania zakresowe działają.

## 2. Loki

- Etykiety indeksowane: tylko `service_name` (wartość `claude-code`) i `deployment_environment`. Endpoint
  `/label/<nazwa>/values` dla innych pól zwraca pusto.
- **Wszystko inne to metadane strukturalne** (nie indeksowane): `event_name`, `session_id`, `tool_name`, `success`,
  `model` itd. Filtruje się je w potoku: `{service_name="claude-code"} | event_name="tool_result" | success="false"`.
  Dla metryk z logów pole liczbowe bierze `| unwrap duration_ms`. Wartości dla zmiennej Grafany z Loki nie da się
  pobrać — zmienna sesji idzie z Prometheusa (`label_values(claude_code_session_count_total, session_id)`).
- Nazwa pola zdarzenia: `event_name` (z podkreśleniem). Treść linii to `claude_code.<event_name>`.
- Wspólne atrybuty zdarzeń: `session_id`, `event_sequence`, `event_timestamp`, `prompt_id`, `trace_id`, `span_id` (na
  większości), `terminal_type`, `service_version`, `os_type`, `host_arch` i etykiety osoby i organizacji.

Zdarzenia i ich atrybuty (poza wspólnymi), wszystkie P:

| Zdarzenie                                                            | Atrybuty                                                                                                                                                                                                                                                                                                                     |
| -------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `tool_decision`                                                      | `tool_name`, `tool_source` (`builtin`), `decision` (`accept`), `source` (`config`), `classifier_verdict`, `permission_mode`, `tool_use_id`, `tool_parameters`, `request_id`                                                                                                                                                  |
| `tool_result`                                                        | `tool_name`, `success` (tekst `true`/`false`), `duration_ms`, `decision_type`, `decision_source`, `tool_use_id`, `tool_input`, `tool_parameters`, `tool_input_size_bytes`, `tool_result_size_bytes`, `request_id`                                                                                                            |
| `api_request`                                                        | `model`, `query_source` (`repl_main_thread`, `generate_session_title`), `cost_usd`, `cost_usd_micros`, `duration_ms`, `ttft_ms`, `input_tokens`, `output_tokens`, `cache_read_tokens`, `cache_creation_tokens`, `cache_creation_5m_tokens`, `cache_creation_1h_tokens`, `effort`, `speed`, `request_id`, `client_request_id` |
| `user_prompt`                                                        | `prompt_length`, `delivery_mode`, `message_uuid`; pola `prompt` i `prompt_text` zawierają `<REDACTED>` (potwierdzone)                                                                                                                                                                                                        |
| `assistant_response`                                                 | `model`, `response_length`, `message_uuid`; pole `response` zredagowane                                                                                                                                                                                                                                                      |
| `mcp_server_connection`                                              | `server_name`, `status` (`connected`, `failed`), `transport_type` (`stdio`, `http`, `claudeai-proxy`), `duration_ms`, `is_plugin`, `plugin_name`, `server_scope`, `error`, `error_code`                                                                                                                                      |
| `plugin_loaded`                                                      | `plugin_name`, `plugin_version`, `plugin_scope`, `marketplace_name`, `has_hooks`, `has_mcp`, `enabled_via`, `*_path_count`                                                                                                                                                                                                   |
| `hook_registered`, `hook_execution_start`, `hook_execution_complete` | `hook_event`, `hook_name`, `hook_source`, `hook_matcher`, `num_*`, `total_duration_ms`                                                                                                                                                                                                                                       |
| `managed_settings_resolved`                                          | `managed_settings_*`                                                                                                                                                                                                                                                                                                         |

`tool_parameters` i `tool_input` są tekstem JSON (przy `OTEL_LOG_TOOL_DETAILS=1`). Dla `Bash` mają klucze `bash_command`,
`description`, `full_command` (`tool_input`: `command`, `description`).

### Narzędzie MCP: `tool_name` jest zawsze `mcp_tool` (P)

Każde wywołanie narzędzia MCP ma `tool_name="mcp_tool"` (i `tool_source="mcp"` w `tool_decision`). Prawdziwy serwer i
narzędzie są **w tekście JSON atrybutu `tool_parameters`**: klucze `mcp_server_name` (dla LoadCraft
`plugin_loadcraft_lc`) i `mcp_tool_name` (np. `process_get_status`). Dla nazw `mcp__plugin_loadcraft_lc__*` w
`tool_name` nie ma żadnego wystąpienia. Dodatkowe atrybuty `tool_result` dla MCP: `mcp_server_scope` (`dynamic`),
`tool_input` (JSON argumentów, klucze: patrz niżej), `tool_input_size_bytes`, `tool_result_size_bytes`, `tool_use_id`.
**`tool_decision` dla MCP nie ma `tool_input`**, tylko `tool_parameters` (serwer i narzędzie), więc po decyzji nie da się
poznać, czy wywołanie było z panelu.

Zapytania dashboardów składają „serwer · narzędzie” tak (sprawdzone na danych; `| json` wywala się na ściętych
`tool_parameters`, `| regexp` nie):

```text
| line_format "{{.tool_parameters}}" | regexp `"mcp_server_name":"(?P<mcp_server>[^"]*)"`
| regexp `"mcp_tool_name":"(?P<mcp_tool>[^"]*)"`
| label_format tool=`{{ if .mcp_tool }}{{ .mcp_server }} · {{ .mcp_tool }}{{ else }}{{ .tool_name }}{{ end }}`
```

LoadCraft: `| tool_parameters=~".*\"mcp_server_name\":\"plugin_loadcraft_lc\".*"`.

### Odczyty tła panelu moda a wywołania modelu (P)

Panel moda czyta stan przez `$.mcp.call`; to wchodzi do tej samej telemetrii co wywołania modelu i było 545 z 554
wywołań MCP w 22 minutach (wszystkie `process_get_status`). Rozróżnienie: `tool_input` zawiera `"from_panel":true`
(542 wywołań) i **tylko** `tool_result` je ma. Wywołania modelu go nie mają (36 wywołań narzędzi, z czego 3 to
`process_get_status` wywołane przez model). Filtr „model”: `| tool_input!~".*\"from_panel\":true.*"`; filtr „panel”:
`| tool_input=~".*\"from_panel\":true.*"`. Dla `tool_decision` (bez `tool_input`) dashboardy pomijają decyzje MCP
przyjęte z konfiguracji (`source="config"`, `decision="accept"`): ich wynik jest w `tool_result`, a odmowy
(`decision="reject"`) i zgody spoza konfiguracji (np. `source="user_temporary"`) zostają. Alternatywy odrzucone: `decision_source`
i `decision_type` są takie same dla panelu i modelu; po `prompt_id` nie da się odróżnić, bo oba je mają.

### Pola `tool_input` narzędzi LoadCraft (tylko nazwy, P)

| Narzędzie               | Pola `tool_input`                                                   | Wygląda na sekret?                |
| ----------------------- | ------------------------------------------------------------------- | --------------------------------- |
| `process_get_status`    | `format`, `from_panel`, `progress`, `detail`                        | nie                               |
| `project_create`        | `name`, `overview`, `environment` (`name`, `api`, `frontend`)       | nie (adresy bez danych logowania) |
| `project_analyze_setup` | `overview`, `openapi`                                               | nie                               |
| `project_apply_setup`   | `analysis` (nieprzejrzysty identyfikator, bez spacji)               | nie                               |
| `project_save_env`      | `environments` (lista nazw), `env_file` (ścieżka pliku, bez treści) | nie (wartości idą plikiem)        |
| `project_get_envs`      | brak pól                                                            | nie                               |
| `project_check_env`     | brak pól                                                            | nie                               |
| `project_delete`        | `ids` (UUID)                                                        | nie                               |
| `results_get_report`    | `run_id`                                                            | nie                               |

Sprawdzone maszynowo na wszystkich 554 wywołaniach (wzorce: nazwy pól z `pass|secret|token|key|auth|header|cookie`, adres z
danymi logowania, `Bearer/Basic`, JWT, klucz prywatny, ciągi 32+ znaków): w żadnym polu nie ma sekretu; jedyne trafienia to
UUID w `ids` i identyfikator w `analysis`. Dane to próbka (jedno wywołanie większości narzędzi); narzędzia, które nie
wystąpiły w danych (m.in. ustawienia HTTP, GitHub, konta danych), według kodu przyjmują wartości sekretów **plikiem env i nazwą
klucza**, nie w argumentach, więc `tool_input` ich nie niesie. To D, do powtórzenia po pierwszych wywołaniach.

### Odmowa przez własne okno moda

**Nie zaobserwowano** (brak `decision="reject"` w danych). Zgoda udzielona przez użytkownika przy `project_delete` ma
`decision_source`/`source` równe `user_temporary` (P); dashboard „sesja” pokazuje ją jako zgodę spoza konfiguracji
(bursztyn), odmowę jako `decision="reject"` (czerwień).

## 3. Tempo

Ślady **docierają** (z `CLAUDE_CODE_ENHANCED_TELEMETRY_BETA=1`); pierwsza sesja miała ślad z 25 rozpiętościami.
Nazwy rozpiętości: `claude_code.interaction` (korzeń), `claude_code.llm_request`, `claude_code.tool`,
`claude_code.tool.blocked_on_user`, `claude_code.tool.execution`.

Atrybuty (nazwy; w TraceQL `span.<nazwa>`):

- wszystkie: `session.id`, `span.type`, `gen_ai.conversation.id`, `terminal.type`, etykiety osoby i organizacji;
- `claude_code.tool`: `tool_name`, `tool_name_safe`, `tool_use_id`, `gen_ai.tool.name`, `gen_ai.tool.call.id`,
  `duration_ms`, dla Bash `full_command`, `bash_argv0`, `bash_command_class`;
- `claude_code.tool.blocked_on_user`: `decision`, `source`, `duration_ms` (czas czekania na zgodę);
- `claude_code.tool.execution`: `success`, `tool_use_id`, `duration_ms`;
- `claude_code.llm_request`: `model`, `gen_ai.request.model`, `input_tokens`, `output_tokens`, `ttft_ms`, `stop_reason`.

Zdarzenia w Loki niosą `trace_id` i `span_id`, więc zdarzenie da się przejść do śladu (pole pochodne Loki → Tempo jest
w źródle danych).

## 4. Identyfikator sesji

- Metryki: etykieta `session_id`. Zdarzenia: metadana `session_id`. Ślady: atrybut `session.id` (a `gen_ai.conversation.id`
  jest atrybutem tego samego rodzaju). **Obecny we wszystkich trzech sygnałach (P).**
- Wartości w trzech sygnałach pasują do siebie; zapytanie `{ span.session.id = "…" }` w Tempo i `| session_id="…"` w Loki
  zwracają dane tej samej sesji.
- Wspólny klucz wywołania narzędzia: `tool_use_id` (zdarzenia `tool_decision` i `tool_result`, rozpiętości `tool` i
  `tool.execution`) oraz `gen_ai.tool.call.id` w rozpiętościach. Łączenie z danymi pluginu przez `tool_use_id` zależy od
  tego, czy serwer MCP go dostaje; nie sprawdzono (patrz „Nieznane”).

## 5. Dane identyfikujące osobę

Na metrykach, zdarzeniach i rozpiętościach są atrybuty `user_email` (`user.email`), `user_id`, `user_account_id`,
`user_account_uuid`, `organization_id`. Dashboardy ich nie czytają ani nie wyświetlają. Treści promptów i odpowiedzi są
zredagowane (`<REDACTED>`). `tool_parameters`, `tool_input` i `full_command` zawierają pełne polecenia i ścieżki
wszystkich narzędzi (decyzja D1).

## 6. Nieznane

1. Kształt odmowy przez okno moda i karty zgody (zdarzenia i rozpiętość `blocked_on_user` dla narzędzia MCP).
2. Czy `tool_use_id` jest widoczny dla serwera MCP (`_meta`), czyli czy da się łączyć z danymi pluginu (nie
   sprawdzono; jest w obu zdarzeniach i w rozpiętościach).
3. Wygląd paneli (zapytania sprawdzone przez API; rendering w przeglądarce, transformacje tabel i mapa cieplna nie).
