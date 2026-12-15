// Texts of the tools of module project, Polish. The annotation makes a missing or an extra key a
// compile error.

import type { Entry } from './core.js';
import type { projectEn } from './project.en.js';

export const projectPl: { readonly [K in keyof typeof projectEn]: Entry } = {
  'project_update_note.header': 'Notatka {id} zmieniona: {fields}.',
  'project_update_note.unchanged': 'Notatka {id}: nic do zmiany, jest już taka, jak podano.',
  'project_update_note.field.text': 'tekst',
  'project_update_note.field.scope': 'zakres',
  'project_update_note.text': 'tekst: "{text}"',
  'project_update_note.scope': 'dotyczy: {scope}',
  'project_update_note.undo.text_only':
    'Cofnięcie przywraca sam tekst: notatka nie wraca ze strony do kroku.',
  'project_update_note.undo.scope':
    'Tej zmiany nie da się cofnąć z dziennika: notatka nie wraca ze strony do kroku.',
  'project_update_note.undo.withheld':
    'Poprzedni tekst zawierał sekret i nie jest zapamiętany, więc tej zmiany nie da się cofnąć z dziennika.',
  'project_set_apimap.manual': 'Obszary API ustawione ręcznie: {prefixes}.',
  'project_set_apimap.counts': 'Prefiksy: {count}, obszary w mapie: {areas}.',
  'project_set_apimap.detected':
    'Obszary API są znowu tymi, które wykrywa LoadCraft; obszary w mapie: {areas}.',
  'project_set_apimap.empty': 'Prefiksy bez żadnej operacji: {prefixes}',
  'project_set_apimap.unchanged': 'Obszary API to już te prefiksy; nic nie zmieniono.',
  'project_set_apimap.unchanged_detected': 'Obszary API są już wykrytymi; nic nie zmieniono.',
  'project_set_apimap.not_undoable':
    'Poprzednie prefiksy nie są zapamiętane (któryś ma przecinek albo zawiera sekret), więc tej zmiany nie da się cofnąć z dziennika.',
  'project_set_active_docs.kind.openapi': 'OpenAPI',
  'project_set_active_docs.kind.asyncapi': 'AsyncAPI',
  'project_set_active_docs.done': 'Aktywna dokumentacja {kind}: v{version} "{title}".',
  'project_set_active_docs.done.name_less': 'Aktywna dokumentacja {kind}: v{version}.',
  'project_set_active_docs.already':
    'Dokumentacja {kind} v{version} "{title}" jest już aktywna; nic nie zmieniono.',
  'project_set_active_docs.already.name_less':
    'Dokumentacja {kind} v{version} jest już aktywna; nic nie zmieniono.',
  'project_set_active_docs.not_undoable':
    'Wcześniej nic nie było aktywne, więc tej zmiany nie da się cofnąć z dziennika.',
  'project_update.not_undoable':
    'Poprzednia wartość zawierała sekret i nie jest zapamiętana, więc tej zmiany nie da się cofnąć z dziennika.',
  'project_update.header': 'Projekt "{name}" zmieniony: {fields}.',
  'project_update.unchanged':
    'Projekt "{name}": nic do zmiany, nazwa i opis są już takie, jak podano.',
  'project_update.field.name': 'nazwa',
  'project_update.field.description': 'opis',
  'project_update.name': 'nazwa: "{was}" -> "{now}"',
  'project_update.description': 'opis: "{now}"',
  'project_list_team.header': {
    one: '{count} członek:',
    few: '{count} członków:',
    many: '{count} członków:',
    other: '{count} członka:',
  },
  'project_list_team.empty': 'Ten projekt nie ma członków.',
  'project_list_team.since': 'od {day}',
  'project_list_team.added_by': 'dodany przez {id}',
  'project_list_team.more': 'pokazano pierwszych {shown} z {total} członków',
  'project_list_team.me': 'Twoja rola w projekcie: {role} ({id}); możesz: {can}.',
  'project_list_team.can_admin': 'administrować',
  'project_list_team.can_edit': 'edytować',
  'project_list_team.can_execute': 'uruchamiać testy',
  'project_list_team.can_read': 'tylko czytać',
  'project_get_http_settings.header': 'Ustawienia HTTP projektu',
  'project_get_http_settings.base_url': 'adres bazowy: {url}',
  'project_get_http_settings.no_base_url': 'adres bazowy: nieustawiony',
  'project_get_http_settings.headers':
    'domyślne nagłówki ({count}): {names} (wartości nigdy nie są pokazywane)',
  'project_get_http_settings.no_headers':
    'nagłówki domyślne projektu: brak (nagłówki środowisk: project_get_envs)',
  'project_get_http_settings.protocol': 'protokół: {parts}',
  'project_get_http_settings.request_timeout': 'limit czasu żądania {ms} ms',
  'project_get_http_settings.connection_timeout': 'limit czasu połączenia {ms} ms',
  'project_get_http_settings.max_connections': 'maks. połączeń na host {count}',
  'project_get_http_settings.user_agent': 'user agent "{value}"',
  'project_get_http_settings.warm_up': 'rozgrzewka {url}',
  'project_get_http_settings.proxy': 'proxy {type}:{port}',
  'project_get_http_settings.options_on': 'włączone opcje: {names}',
  'project_get_http_settings.pauses':
    'pauzy: {distribution}, czas namysłu {think} ms, odchylenie {deviation}%; odpytywanie do {polls} razy',
  'project_get_http_settings.capture':
    'sondy: {probes}; zapis treści żądań: {bodies} (próbka {sample}%)',
  'project_get_http_settings.limits':
    'kroki dławienia: {throttle}, asercje globalne: {assertions}, poziom SLO: {tier}',
  'project_get_http_settings.counts':
    'scenariusze: {scenarios}, konfiguracje: {configurations}, zbiory danych: {feeders}',
  'project_get_http_settings.on': 'włączone',
  'project_get_http_settings.off': 'wyłączone',
  'project_get_apimap.header': {
    one: 'Mapa API "{title}" ({rule}): {count} obszar, operacji: {operations}',
    few: 'Mapa API "{title}" ({rule}): {count} obszary, operacji: {operations}',
    many: 'Mapa API "{title}" ({rule}): {count} obszarów, operacji: {operations}',
    other: 'Mapa API "{title}" ({rule}): {count} obszaru, operacji: {operations}',
  },
  'project_get_apimap.rule.detected': 'obszary wykryte',
  'project_get_apimap.rule.manual': 'obszary ustawione ręcznie',
  'project_get_apimap.operations': {
    one: '{count} operacja',
    few: '{count} operacje',
    many: '{count} operacji',
    other: '{count} operacji',
  },
  'project_get_apimap.more_operations': '(+{count} więcej)',
  'project_get_apimap.no_prefix': '(bez prefiksu)',
  'project_get_apimap.sign_in': '(logowanie)',
  'project_get_apimap.more': 'pokazano pierwsze {shown} z {total} obszarów',
  'project_get_apimap.outside': {
    one: '{count} operacja jest poza każdym obszarem.',
    few: '{count} operacje są poza każdym obszarem.',
    many: '{count} operacji jest poza każdym obszarem.',
    other: '{count} operacji jest poza każdym obszarem.',
  },
  'project_get_apimap.empty_prefixes': 'Zapisane prefiksy bez operacji: {prefixes}',
  'project_get_endpoints.header': {
    one: '{count} endpoint:',
    few: '{count} endpointy:',
    many: '{count} endpointów:',
    other: '{count} endpointu:',
  },
  'project_get_endpoints.header_filtered': 'pasuje {count} z {total} endpointów:',
  'project_get_endpoints.none': 'Ta dokumentacja nie ma endpointów.',
  'project_get_endpoints.no_match': 'Żaden endpoint nie pasuje; dokumentacja ma ich {total}.',
  'project_get_endpoints.more': 'pokazano pierwsze {shown} z {count} endpointów',
  'project_get_endpoints.kind': 'endpoint',
  'project_get_endpoints.operation_id': 'operationId: {value}',
  'project_get_endpoints.tags': 'tagi: {names}',
  'project_get_endpoints.deprecated': 'przestarzały',
  'project_get_endpoints.parameters': 'parametry ({count}):',
  'project_get_endpoints.required': 'wymagany',
  'project_get_endpoints.body': 'treść:',
  'project_get_endpoints.responses': 'odpowiedzi:',
  'project_get_endpoints.security': 'zabezpieczenia: {names}',
  'project_get_endpoints.array_of': 'tablica {type}',
  'project_get_endpoints.bindings': 'powiązania walidatorów:',
  'project_get_endpoints.bindings_unavailable': 'powiązania walidatorów: niedostępne',
  'project_get_endpoints.success_statuses': 'statusy sukcesu: {statuses}',
  'project_get_endpoints.error_statuses': 'zadeklarowane statusy błędów: {statuses}',
  'project_get_endpoints.response_schemas': 'schematy odpowiedzi: {shapes}',
  'project_get_endpoints.assertions': 'asercje:',
  'project_get_docs.header': 'Dokumentacja {kind} "{title}" v{version}{flags}',
  'project_get_docs.none': 'Ten projekt nie ma dokumentacji {kind}.',
  'project_get_docs.versions': {
    one: '{count} wersja {kind}:',
    few: '{count} wersje {kind}:',
    many: '{count} wersji {kind}:',
    other: '{count} wersji {kind}:',
  },
  'project_get_docs.endpoints': {
    one: '{count} endpoint',
    few: '{count} endpointy',
    many: '{count} endpointów',
    other: '{count} endpointu',
  },
  'project_get_docs.channels': {
    one: '{count} kanał',
    few: '{count} kanały',
    many: '{count} kanałów',
    other: '{count} kanału',
  },
  'project_get_docs.operations': {
    one: '{count} operacja',
    few: '{count} operacje',
    many: '{count} operacji',
    other: '{count} operacji',
  },
  'project_get_docs.uploaded': 'wgrana {day}',
  'project_get_docs.protocols': 'protokoły: {names}',
  'project_get_docs.source': 'źródło: {url}',
  'project_get_docs.flag.active': 'aktywna',
  'project_get_docs.flag.current': 'bieżąca',
  'project_get_docs.flag.selected': 'wybrana',
  'project_get_docs.more': 'pokazano pierwsze {shown} z {total} wersji',
  'project_get_envs.header': {
    one: '{count} środowisko:',
    few: '{count} środowiska:',
    many: '{count} środowisk:',
    other: '{count} środowiska:',
  },
  'project_get_envs.empty': 'Ten projekt nie ma jeszcze środowisk.',
  'project_get_envs.one': 'Środowisko {name}:',
  'project_get_envs.one_effective': 'Środowisko {name}, wartości odziedziczone rozwiązane:',
  'project_get_envs.flag.default': 'domyślne',
  'project_get_envs.flag.current': 'bieżące',
  'project_get_envs.flag.inactive': 'nieaktywne',
  'project_get_envs.flag.protected': 'chronione',
  'project_get_envs.flag.protected_caps': 'chronione: {vu} użytkowników, {rps} żąd./s',
  'project_get_envs.frontend': 'frontend: {url}',
  'project_get_envs.headers': 'nagłówki: {names}',
  'project_get_envs.variables': 'zmienne: {names}',
  'project_get_envs.auth': 'uwierzytelnianie: {type}',
  'project_get_envs.auth_none': 'uwierzytelnianie: brak',
  'project_get_envs.auth_set': 'skonfigurowane',
  'project_get_envs.auth_keys': 'uwierzytelnianie: {type} ({keys})',
  'project_get_envs.inherited': 'odziedziczone: {fields}',
  'project_get_envs.inherited_mark': '(odziedziczone)',
  'project_get_envs.names_more': '(+{count} więcej)',
  'project_get_envs.parent': 'dziedziczy po {id}',
  'project_get_envs.more': '… jeszcze {rest} — powiedz, czego szukać',
  'project_get_envs.footer':
    'Wartości nagłówków, zmiennych i uwierzytelniania nie są pokazywane, tylko ich nazwy.',
  'project_list_notes.header': {
    one: '{count} notatka o projekcie:',
    few: '{count} notatki o projekcie:',
    many: '{count} notatek o projekcie:',
    other: '{count} notatki o projekcie:',
  },
  'project_list_notes.empty':
    'Brak notatek o tym projekcie: agent zapisuje je, gdy przechodzi przez aplikację.',
  'project_list_notes.scope.url_path': 'strona {at}',
  'project_list_notes.scope.plan_step': 'krok „{at}”',
  'project_list_notes.scope.project': 'projekt',
  'project_list_notes.more': 'pokazano pierwsze {shown} z {total} notatek',
  // project_get_activity
  'project_get_activity.running': {
    one: '{count} przebieg w toku:',
    few: '{count} przebiegi w toku:',
    many: '{count} przebiegów w toku:',
    other: '{count} przebiegu w toku:',
  },
  'project_get_activity.running.none': 'Żaden przebieg nie trwa.',
  'project_get_activity.abandoned': '  {run} nie jest już prowadzony przez serwer (porzucony).',
  'project_get_activity.events': {
    one: '{count} ostatnie zdarzenie:',
    few: '{count} ostatnie zdarzenia:',
    many: '{count} ostatnich zdarzeń:',
    other: '{count} ostatniego zdarzenia:',
  },
  'project_get_activity.events.none': 'Brak ostatniej aktywności.',
  'project_get_activity.type.project_created': 'projekt utworzony',
  'project_get_activity.type.scenario_created': 'flow utworzony',
  'project_get_activity.type.execution_started': 'przebieg rozpoczęty',
  'project_get_activity.type.execution_completed': 'przebieg zakończony',
  'project_get_activity.type.execution_failed': 'przebieg nieudany',
  'project_get_activity.type.other': 'zdarzenie',
  'project_get_activity.sla.passed': 'dotrzymane',
  'project_get_activity.sla.failed': 'NIE dotrzymane',
  'project_get_activity.sla.refused': 'nie oceniono',
  'project_get_activity.sla.not_judged': 'nie oceniono (cel nieosiągalny)',
  'project_get_activity.sla.not_declared': 'nie zadeklarowane',
  // project_list
  'project_list.header': {
    one: '{count} projekt:',
    few: '{count} projekty:',
    many: '{count} projektów:',
    other: '{count} projektu:',
  },
  'project_list.none': 'Żaden projekt nie pasuje.',
  'project_list.more':
    '  … wypisano {shown} z {total} projektów; zwiększ limit, by zobaczyć więcej',
  'project_list.current': '* projekt, z którym jest związana ta przestrzeń',
  'project_list.counts': '{flows} flowów, {types} typów testów, {validators} walidatorów',
  'project_list.active': 'aktywny',
  'project_list.inactive': 'nieaktywny',
  'project_list.type.api': 'API',
  'project_list.type.frontend': 'frontend',
  'project_list.type.both': 'API i frontend',
  'project_list.search': {
    one: '{count} trafienie dla „{query}”:',
    few: '{count} trafienia dla „{query}”:',
    many: '{count} trafień dla „{query}”:',
    other: '{count} trafienia dla „{query}”:',
  },
  'project_list.search.none': 'Nic nie znaleziono dla „{query}”.',
  'project_list.search.limit':
    '  osiągnięto limit {limit} trafień: może być więcej, zwiększ limit albo zawęź tekst',
  'project_list.search.max':
    '  wyszukiwanie zwraca najwyżej {limit} trafień: może być więcej, zawęź tekst',
  'project_list.hit.page': 'strona',
  'project_list.hit.project': 'projekt',
  'project_list.hit.scenario': 'flow lub scenariusz',
  'project_list.hit.execution': 'przebieg',
  'project_list.hit.other': 'inne',
  // project_save_member
  'project_save_member.card.title': 'Rola {role} dla {user_id}',
  'project_save_member.card.add': 'dodaje osobę {user_id} do tego projektu jako {role}',
  'project_save_member.card.change': 'zmienia rolę {user_id} z {from} na {role}',
  'project_save_member.card.role.owner': 'owner: pełna kontrola nad projektem, także nad zespołem',
  'project_save_member.card.role.editor':
    'editor: zmienia projekt i uruchamia testy; bez kontroli nad zespołem',
  'project_save_member.card.role.viewer': 'viewer: tylko odczyt',
  'project_save_member.card.undo.added': 'project_delete z kind member usuwa tę osobę z powrotem',
  'project_save_member.card.undo.changed': 'project_save_member z poprzednią rolą {previous}',
  'project_save_member.unchanged': '{user_id} ma już rolę {role}; nie ma co zmieniać.',
  'project_save_member.added': 'Dodano {user_id} do projektu jako {role}.',
  'project_save_member.changed': 'Rola {user_id} to teraz {role} (była {previous}).',
  'project_save_member.undo.removal':
    'Cofnięcie: project_delete z kind member usuwa tę osobę (pyta o zgodę).',
  'project_save_member.undo.role':
    'Cofnięcie: project_save_member z rolą {previous} (znów pyta o zgodę).',
  'project_save_member.undo.withheld':
    'Cofnięcie nie jest zachowane: poprzednia rola nie jest żadną z trzech.',
  'project_save_member.undo.none': 'Nie ma czego cofać.',
  // project_set_http_settings
  'error.project_file_changed.message':
    'Plik {file} zmienił się po wystawieniu karty, więc nic nie zostało wysłane.',
  'error.project_file_changed.hint':
    'Wywołaj narzędzie jeszcze raz, żeby dostać kartę dla pliku w obecnym stanie.',
  'project_set_http_settings.none': 'brak',
  'project_set_http_settings.card.title': 'Ustawienia HTTP generowanych testów',
  'project_set_http_settings.card.created':
    'projekt nie ma jeszcze ustawień HTTP: powstaną z domyślnymi wartościami LoadCraft i wartościami poniżej',
  'project_set_http_settings.card.base_url': 'adres bazowy: {from} -> {to}',
  'project_set_http_settings.card.protocol': '{key}: {from} -> {to}',
  'project_set_http_settings.card.headers':
    'domyślne nagłówki: {count} z {file} ({size} bajtów, sha256 {sha}): {names}; wartości nigdy nie są pokazywane',
  'project_set_http_settings.card.headers_replace': 'zastąpią obecne domyślne nagłówki ({current})',
  'project_set_http_settings.card.headers_replace_unknown': 'zastąpią obecne domyślne nagłówki',
  'project_set_http_settings.card.stays': 'reszta ustawień zostaje bez zmian',
  'project_set_http_settings.card.undo.values':
    'project_set_http_settings z poprzednim adresem bazowym i opcjami (wartości nagłówków nie są zachowane: trzeba je znów wpisać do pliku env)',
  'project_set_http_settings.card.undo.created':
    'ustawienia zostają po utworzeniu; zmienisz je project_set_http_settings',
  'project_set_http_settings.unchanged':
    'Ustawienia HTTP są już takie, jak podano; nie ma co zmieniać.',
  'project_set_http_settings.done': 'Ustawienia HTTP zapisane: {parts}.',
  'project_set_http_settings.part.base_url': 'adres bazowy',
  'project_set_http_settings.part.protocol': 'opcje protokołu',
  'project_set_http_settings.part.headers': 'domyślne nagłówki',
  'project_set_http_settings.base_url_now': 'adres bazowy teraz: {url}',
  'project_set_http_settings.protocol_now': 'opcje teraz: {options}',
  'project_set_http_settings.headers_now': 'ustawione domyślne nagłówki: {count} ({names})',
  'project_set_http_settings.undo.values':
    'Cofnięcie: project_set_http_settings z poprzednimi wartościami (znów pyta o zgodę).',
  'project_set_http_settings.undo.withheld':
    'Cofnięcie nie jest zachowane: poprzednia wartość niosłaby sekret.',
  'project_set_http_settings.undo.none': 'Dla tej zmiany nie ma zachowanego cofnięcia.',
  // project_disconnect_telemetry
  'project_disconnect_telemetry.no_host': 'brak adresu',
  'project_disconnect_telemetry.card.title': 'Rozłączenie serwera logów',
  'project_disconnect_telemetry.card.server':
    'usuwa połączenie projektu z serwerem logów „{label}” ({host})',
  'project_disconnect_telemetry.card.tools': {
    one: '{count} narzędzie serwera jest włączone dla projektu; przestaje być dostępne',
    few: '{count} narzędzia serwera są włączone dla projektu; przestają być dostępne',
    many: '{count} narzędzi serwera jest włączonych dla projektu; przestają być dostępne',
    other: '{count} narzędzia serwera jest włączone dla projektu; przestaje być dostępne',
  },
  'project_disconnect_telemetry.card.stays': 'sam serwer i dane na nim nie są ruszane',
  'project_disconnect_telemetry.card.undo':
    'project_connect_telemetry podłącza go z powrotem; potrzebne są jego poświadczenia, żadne nie są zachowane',
  'project_disconnect_telemetry.none':
    'Do projektu nie jest podłączony żaden serwer logów; nie ma czego rozłączać.',
  'project_disconnect_telemetry.done': 'Rozłączono serwer logów „{label}” ({host}).',
  'project_disconnect_telemetry.again':
    'Żeby podłączyć go znów: project_connect_telemetry (potrzebne są jego poświadczenia; żadne nie są zachowane).',
  'error.project_profile_changed.message':
    'Profil projektu „{name}” albo pola różnią się od karty, na którą zgodziła się osoba, więc nic nie zapisano.',
  'error.project_profile_changed.hint':
    'Nic nie zapisano. Wywołaj ponownie, żeby dostać kartę aktualnego stanu.',
  'project_delete.card.title': {
    one: 'Usunięcie projektu: {names}',
    few: 'Usunięcie projektów: {names}',
    many: 'Usunięcie projektów: {names}',
    other: 'Usunięcie projektu: {names}',
  },
  'project_delete.card.undo':
    'każdy projekt znika na stałe razem z flowami, scenariuszami, kompozycjami, dokumentacją, środowiskami, zbiorami danych i przebiegami',
};
