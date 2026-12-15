// Texts of the tools of module traffic, Polish. The annotation makes a missing or an extra key a
// compile error.

import type { Entry } from './core.js';
import type { trafficEn } from './traffic.en.js';

export const trafficPl: { readonly [K in keyof typeof trafficEn]: Entry } = {
  'traffic_get_push_setup.header': 'Konfiguracja wysyłania ruchu produkcyjnego',
  'traffic_get_push_setup.warning': 'uwaga: {text}',
  'traffic_get_push_setup.no_address':
    'Adres serwera LoadCraft nie jest ustawiony, więc nadawcy nie mogą jeszcze wysyłać: ustaw LOADCRAFT_PUBLIC_BASE_URL (http(s)://host[:port]) w pliku .env serwera LoadCraft (nie aplikacji, którą testujesz) i uruchom serwer ponownie. Do tego czasu skrypty poniżej mają https://YOUR-LOADCRAFT-ADDRESS: zastąp go tym adresem.',
  'traffic_get_push_setup.address': 'adres: {url}',
  'traffic_get_push_setup.command': 'polecenie: {command}',
  'traffic_get_push_setup.scripts': 'skrypty ({count}):',
  'traffic_get_push_setup.script_run': 'Uruchom: {command}',
  'traffic_get_push_setup.count': '{count}',
  'traffic_get_push_setup.count_first': '{count}, pierwsze {shown}',
  'traffic_get_push_setup.windows': 'wykluczone okna przebiegów ({counted}): {windows}',
  'traffic_get_push_setup.runs': 'przebiegi bez okna ({counted}): {runs}',
  'traffic_get_push_setup.run': '{run} od {at}',
  'traffic_get_push_setup.run_on': '{run} od {at} na {target}',
  'traffic_get_push_setup.tokens': 'tokeny wysyłania ({count}, aktywne {active}):',
  'traffic_get_push_setup.tokens_none':
    'tokeny wysyłania: brak (token tworzy się w aplikacji LoadCraft, nie w tej wtyczce)',
  'traffic_get_push_setup.tokens_unavailable': 'tokeny wysyłania: niedostępne',
  'traffic_get_push_setup.tokens_more': '(+{count} więcej)',
  'traffic_get_push_setup.token': '{label} ({prefix}…)',
  'traffic_get_push_setup.token_created': 'utworzony {day}',
  'traffic_get_push_setup.token_revoked': 'unieważniony {day}',
  'traffic_get_push_setup.token_used': 'ostatnio użyty {at}',
  'traffic_get_push_setup.token_unused': 'nieużywany',
  'traffic_get_push_setup.limits':
    'limity: {packets} paczek na token na godzinę, okno do {days} dni, do {rows} wierszy i {routes} tras, paczka do {mb} MB',
  'traffic_list_snapshots.header': 'Migawki ruchu ({count}, od najnowszej):',
  'traffic_list_snapshots.file': 'wgrana z pliku',
  'traffic_list_snapshots.pushed': 'wysłana',
  'traffic_list_snapshots.pushed_by': 'wysłana przez {label}',
  'traffic_list_snapshots.pulled': 'pobrana przez połączenie z monitoringiem',
  'traffic_list_snapshots.counts':
    '{unit} co {bucket}, tras {routes}, wierszy {rows}, łącznie {total}',
  'traffic_list_snapshots.unit.requests': 'żądania',
  'traffic_list_snapshots.unit.sessions': 'sesje',
  'traffic_list_snapshots.id_quality': 'id {id}; jakość: {quality}',
  'traffic_list_snapshots.buckets': {
    one: 'kubełków {count}',
    few: 'kubełków {count}',
    many: 'kubełków {count}',
    other: 'kubełków {count}',
  },
  'traffic_list_snapshots.gaps': {
    one: 'luk {count}',
    few: 'luk {count}',
    many: 'luk {count}',
    other: 'luk {count}',
  },
  'traffic_list_snapshots.partials': 'częściowych {count}',
  'traffic_list_snapshots.resets': 'resetów {count}',
  'traffic_list_snapshots.unusable': 'nieużytecznych {count}',
  'traffic_list_snapshots.session_profile': 'z profilem sesji',
  'traffic_list_snapshots.more': 'pokazano pierwsze {shown} z {total}',
  'traffic_list_snapshots.limits': 'limity: do {kept} migawek na nadawcę, okno do {days} dni',
  'traffic_list_snapshots.empty':
    'Nie ma jeszcze migawek ruchu; traffic_get_push_setup pokazuje, jak nadawca ją wysyła.',
  'traffic_list_snapshots.format': 'format paczki:',
  'traffic_list_snapshots.format_named': 'format paczki ({title}):',
  'traffic_list_snapshots.fields': 'pola: {fields}',
  'traffic_list_snapshots.csv': 'kolumny CSV: {columns}',
  'traffic_list_snapshots.format_unavailable': 'format paczki: niedostępny',
  'traffic_get_snapshot.header': 'Migawka {window}, {arrival}',
  'traffic_get_snapshot.id': 'id {id}',
  'traffic_get_snapshot.counts':
    'liczy {unit} co {bucket} ({timezone}): tras {routes}, wierszy {rows}, łącznie {total}{entry}',
  'traffic_get_snapshot.entry': '; trasa wejścia {route}',
  'traffic_get_snapshot.source': 'źródło: {kind}',
  'traffic_get_snapshot.source_query': 'źródło: {kind} — {query}',
  'traffic_get_snapshot.quality': 'jakość: {quality}',
  'traffic_get_snapshot.count': '{count}',
  'traffic_get_snapshot.count_first': '{count}, pierwsze {shown}',
  'traffic_get_snapshot.gaps': 'luki ({counted}):',
  'traffic_get_snapshot.unusable': 'nieużyteczne ({counted}):',
  'traffic_get_snapshot.excluded': 'okna wykluczone przez nadawcę ({counted}):',
  'traffic_get_snapshot.session_profile':
    'profil sesji: sygnał nawigacji {signal}, kluczy tras {keys}, przejść {transitions}, następnych {next} (pominiętych poniżej progu: {cut_transitions} i {cut_next})',
  'traffic_get_snapshot.routes': 'trasy ({count}, według sumy):',
  'traffic_get_snapshot.routes_first': 'trasy ({count}, według sumy, pierwsze {shown}):',
  'traffic_get_snapshot.route': '{points}{gaps}, min {min}, maks {max}, suma {sum}',
  'traffic_get_snapshot.points': {
    one: 'punktów {count}',
    few: 'punktów {count}',
    many: 'punktów {count}',
    other: 'punktów {count}',
  },
  'traffic_get_snapshot.gap_points': {
    one: '(luk {count})',
    few: '(luk {count})',
    many: '(luk {count})',
    other: '(luk {count})',
  },
  'traffic_get_snapshot.values_more': '(+{count} więcej)',
  'traffic_get_snapshot.no_route': '(bez trasy)',
  // traffic_delete
  'traffic_delete.card.title.snapshot': 'Usunięcie zrzutu ruchu {name}',
  'traffic_delete.card.title.token': 'Unieważnienie tokenu wysyłki „{name}”',
  'traffic_delete.card.item.snapshot': 'zrzut ruchu {id} razem z seriami',
  'traffic_delete.card.item.token': 'token wysyłki {id}, który przestaje być przyjmowany',
  'traffic_delete.card.snapshot_holds': 'okno {window}, wierszy: {rows}, tras: {routes}',
  'traffic_delete.card.snapshot_sender': 'wysłany tokenem „{sender}”',
  'traffic_delete.card.snapshot_chosen':
    'to zrzut wybrany do przebiegów tego katalogu: wybór zostanie zdjęty',
  'traffic_delete.card.token_used': 'utworzony {created}, ostatnio użyty {used}',
  'traffic_delete.card.token_never_used': 'utworzony {created}, nigdy nieużyty',
  'traffic_delete.card.stays.snapshot':
    'zostają: tokeny wysyłki oraz przebiegi, których użycie zrzutu nie jest sprawdzane, i ich wyniki',
  'traffic_delete.card.stays.token': 'zostają: zrzuty, które wysłał, i pozostałe tokeny',
  'traffic_delete.card.undo.snapshot': 'znika na stałe; paczkę trzeba wysłać od nowa',
  'traffic_delete.card.undo.token':
    'unieważniony token jest martwy na stałe; dla nadawcy trzeba zrobić nowy',
  'traffic_delete.done.snapshot': 'Zrzut ruchu {name} usunięty ({count}).',
  'traffic_delete.done.token': 'Token wysyłki „{name}” unieważniony ({count}).',
  'traffic_delete.stays.snapshot': 'Tokeny i przebiegi zostają. Tego nie da się cofnąć.',
  'traffic_delete.stays.token': 'Zrzuty, które wysłał, zostają. Tego nie da się cofnąć.',
  'traffic_delete.already': 'Token wysyłki „{name}” jest już unieważniony: nic do zrobienia.',
  // traffic_import_snapshot
  'traffic_import_snapshot.card.title': 'Import zrzutu ruchu z {file}',
  'traffic_import_snapshot.card.file': 'Plik: {file} ({format}, {size} B)',
  'traffic_import_snapshot.card.save': 'Zapis: tak (jako zrzut ruchu projektu)',
  'traffic_import_snapshot.card.content': 'Zawartość pliku: {size} B, sha256 {sha}…',
  'traffic_import_snapshot.card.packet': 'Pakiet: {packet}',
  'traffic_import_snapshot.card.settings': 'Ustawienia: {settings}',
  'traffic_import_snapshot.card.cost': 'wysyła plik',
  'traffic_import_snapshot.card.undo': 'traffic_delete z kind=snapshot usuwa zrzut',
  'traffic_import_snapshot.detail':
    '{start} → {end}, kubełki po {bucket} s, {unit}, tras: {routes}.',
  'traffic_import_snapshot.quality': 'Jakość: kubełków {buckets}, luk {gaps}, resetów {resets}.',
  'traffic_import_snapshot.preview': 'Plik ruchu {file} jest poprawny (nic nie zapisano): {detail}',
  'traffic_import_snapshot.saved': 'Zapisano jako zrzut {id}.',
  'traffic_import_snapshot.already':
    'Już zapisany jako zrzut {id} (ta sama zawartość), nic nowego.',
  'traffic_import_snapshot.undo': 'Cofnięcie: traffic_delete z kind=snapshot i tym zrzutem.',
  'traffic_import_snapshot.questions':
    'LoadCraft czyta {file} jako {read_as} i najpierw potrzebuje odpowiedzi (nic nie zapisano):',
  'traffic_import_snapshot.question.options': ' Do wyboru: {options}.',
  'traffic_import_snapshot.question.proposed': ' Propozycja: {proposed}.',
  'traffic_import_snapshot.answer':
    'Zapytaj użytkownika, potem wywołaj ponownie z mapping: {"<pole>": odpowiedź} dla każdego pytania (missing: gap albo zero; timezone: strefa IANA, np. Europe/Warsaw; start: chwila ISO; bucket_seconds: pełne sekundy; time_key: jedna z opcji).',
  'traffic_import_snapshot.gaps_problem':
    'Zrzut ruchu ma luk: {gaps}. Przebieg, który go odtwarza, będzie w tych miejscach dziurawy.',
  'traffic_import_snapshot.where.near': 'parser zatrzymał się w okolicy bajtu {offset}',
  'traffic_import_snapshot.where.syntax': 'tekst nie jest poprawnym JSON-em',
  'traffic_import_snapshot.where.shape': 'na najwyższym poziomie nie ma obiektu',
  'error.traffic_invalid_file.message': 'Plik {file} nie jest poprawnym pakietem ruchu: {where}.',
  'error.traffic_invalid_file.hint':
    'Nic nie wysłano. Popraw plik: obiekt JSON w formacie pakietu (traffic_list_snapshots z include format_sample go pokazuje).',
  // traffic_create_token
  'traffic_create_token.card.title': 'Utworzenie tokenu do wysyłania ruchu',
  'traffic_create_token.card.name': 'Nazwa: {name}',
  'traffic_create_token.card.file':
    'Sekret trafi do: loadcraft/secrets/traffic-push-<id>.env (tryb 0600, ignorowany przez git)',
  'traffic_create_token.card.active': 'Aktywne tokeny teraz: {count}',
  'traffic_create_token.card.undo': 'traffic_delete z kind "token" go unieważnia',
  'traffic_create_token.done':
    'Token „{name}” utworzony. Jego sekret jest w {path}: przekaż ten plik systemowi, który wysyła ruch; nigdzie indziej go nie ma.',
  'traffic_create_token.revoke': 'Unieważnienie: traffic_delete z kind "token" i item_id {id}.',
  'traffic_create_token.revoked': 'Token, który właśnie wydano, został unieważniony.',
  'traffic_create_token.not_revoked':
    'Tokenu, który właśnie wydano, nie udało się unieważnić: unieważnij go przez traffic_delete (kind "token", item_id {id}).',
  'error.traffic_token_name_taken.message': 'Aktywny token o nazwie „{name}” już istnieje.',
  'error.traffic_token_name_taken.hint':
    'Nic nie utworzono. Wybierz inną nazwę albo najpierw unieważnij stary token (traffic_delete, kind "token").',
  'error.traffic_token_file_failed.message':
    'Token wydano, ale jego sekretu nie udało się zapisać do pliku tutaj ({reason}). {state}',
  'error.traffic_token_file_failed.hint':
    'Sekretu nigdzie indziej nie ma, więc unieważnienie niczego nie zabiera. Napraw folder loadcraft/secrets (ma być folderem w projekcie, nie dowiązaniem) i poproś o nowy token nową kartą.',
  'error.traffic_token_no_secret.message': 'LoadCraft wydał token bez sekretu. {state}',
  'error.traffic_token_no_secret.hint':
    'Nic nie zapisano. Spróbuj ponownie; jeśli się powtórzy, powiedz użytkownikowi.',
  'error.traffic_token_changed.message':
    'Tokeny zmieniły się po pokazaniu karty, więc nie utworzono tokenu „{name}”.',
  'error.traffic_token_changed.hint':
    'Nic nie utworzono. Wywołaj ponownie, żeby dostać kartę aktualnego stanu.',
};
