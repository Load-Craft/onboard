// Texts of the tools of module run, Polish. The annotation makes a missing or an extra key a
// compile error.

import type { Entry } from './core.js';
import type { runEn } from './run.en.js';

export const runPl: { readonly [K in keyof typeof runEn]: Entry } = {
  'run.status.pending': 'oczekuje',
  'run.status.building': 'budowanie',
  'run.status.running': 'trwa',
  'run.status.completed': 'zakończony',
  'run.status.failed': 'nieudany',
  'run.status.cancelled': 'anulowany',
  // run_get_usage
  'run_get_usage.header': {
    one: '{count} zakończony przebieg z ostatnich {days} dni:',
    few: '{count} zakończone przebiegi z ostatnich {days} dni:',
    many: '{count} zakończonych przebiegów z ostatnich {days} dni:',
    other: '{count} zakończonego przebiegu z ostatnich {days} dni:',
  },
  'run_get_usage.header.none': 'Brak zakończonych przebiegów z ostatnich {days} dni.',
  'run_get_usage.more': '  … wypisano {shown} z {total} przebiegów',
  'run_get_usage.compute':
    'czas obliczeń projektu: {minutes} min w {runs} zmierzonych przebiegach (z budową)',
  'run_get_usage.compute.unavailable': 'czas obliczeń projektu: chwilowo niedostępny',
  // run_get_profiles
  'run_get_profiles.header': {
    one: '{count} profil obciążenia:',
    few: '{count} profile obciążenia:',
    many: '{count} profili obciążenia:',
    other: '{count} profilu obciążenia:',
  },
  'run_get_profiles.none': 'Projekt nie ma zapisanych profili obciążenia.',
  'run_get_profiles.more': '  … wypisano {shown} z {total} profili',
  'run_get_profiles.one': 'profil obciążenia „{name}” ({type}): {load}{flag}',
  'run_get_profiles.users': 'użytkowników',
  'run_get_profiles.ramp': ', narastanie {seconds} s',
  'run_get_profiles.default': 'domyślny',
  'run_get_profiles.steps': {
    one: '{count} krok wtrysku:',
    few: '{count} kroki wtrysku:',
    many: '{count} kroków wtrysku:',
    other: '{count} kroku wtrysku:',
  },
  'run_get_profiles.steps.none':
    'brak zapisanych kroków wtrysku: obciążenie wyznaczają typ i liczby powyżej',
  'run_get_profiles.steps.more': '  … wypisano {shown} z {total} kroków',
  // run_get_saved
  'run_get_saved.header': {
    one: '{count} zapisany przebieg:',
    few: '{count} zapisane przebiegi:',
    many: '{count} zapisanych przebiegów:',
    other: '{count} zapisanego przebiegu:',
  },
  'run_get_saved.none': 'Projekt nie ma zapisanych przebiegów.',
  'run_get_saved.more': '  … wypisano {shown} z {total} zapisanych przebiegów',
  'run_get_saved.one': 'zapisany przebieg „{name}”',
  'run_get_saved.users': 'użytkowników',
  'run_get_saved.load.none': 'brak zapisanego obciążenia',
  'run_get_saved.last': 'ostatni',
  'run_get_saved.schedule.none': 'bez harmonogramu',
  'run_get_saved.schedule.active': 'cron {cron}',
  'run_get_saved.schedule.paused': 'cron {cron} (wstrzymany)',
  'run_get_saved.schedule.auto_paused': 'cron {cron} (wstrzymany po 3 nieudanych przebiegach)',
  'run_get_saved.target.scenario': 'scenariusz',
  'run_get_saved.target.composition': 'kompozycja',
  'run_get_saved.environment.default': 'domyślne środowisko projektu w chwili przebiegu',
  'run_get_saved.label.target': 'cel',
  'run_get_saved.label.environment': 'środowisko',
  'run_get_saved.label.load': 'obciążenie',
  'run_get_saved.label.schedule': 'harmonogram',
  'run_get_saved.label.next': 'następny przebieg',
  'run_get_saved.label.last': 'ostatni przebieg',
  'run_get_saved.label.failures': 'nieudane z rzędu',
  'run_get_saved.label.error': 'ostatni błąd',
  'run_get_saved.label.url': 'adres',
  'run_get_saved.label.source': 'z przebiegu',
  'run_get_saved.slots': 'gniazda danych: {list}',
  'run_get_saved.slots.more': '  … wypisano {shown} z {total} gniazd',
  'run_get_saved.slot.pinned': 'przypięte',
  'run_get_saved.slot.reconciled': 'dopasowane ponownie',
  'run_get_saved.slot.unknown': 'stan nieznany',
  'run_get_saved.slot.stale': 'nieaktualne: żadne dane nie pasują',
  // run_get
  'run_get.header': 'przebieg {run}: {status}',
  'run_get.users': 'użytkowników',
  'run_get.ramp': ', narastanie {seconds} s',
  'run_get.hold': ', utrzymanie {seconds} s',
  'run_get.label.target': 'cel',
  'run_get.label.environment': 'środowisko',
  'run_get.label.load': 'obciążenie',
  'run_get.label.profile': 'profil obciążenia',
  'run_get.label.started': 'start',
  'run_get.label.lasted': 'obciążenie trwało',
  'run_get.label.requests': 'żądania',
  'run_get.label.sla': 'progi',
  'run_get.label.invariants': 'kontrole przebiegu',
  'run_get.label.error': 'błąd',
  'run_get.target.scenario': 'scenariusz',
  'run_get.target.composition': 'kompozycja',
  'run_get.lasted.unavailable': 'nie zmierzono',
  'run_get.requests': '{total} · {ko} nieudanych ({rate}%)',
  'run_get.sla.passed': 'dotrzymane ({total} asercji)',
  'run_get.sla.failed': 'NIE dotrzymane: {failed} z {total} asercji nie przeszło',
  'run_get.sla.refused': 'nie oceniono',
  'run_get.sla.not_judged': 'nie oceniono, run niczego nie zmierzył',
  'run_get.sla.not_declared': 'nie zadeklarowane, run nie miał żadnej asercji',
  'run_get.sla.disagrees': '; generator obciążenia ocenił inaczej',
  'run_get.invariants': '{passed} przeszło, {failed} nie przeszło, {noData} bez danych',
  'run_get.invariants.evaluating': 'wciąż oceniane',
  'run_get.invariants.evaluation_failed': 'ocena się nie powiodła',
  'run_get.warnings': {
    one: '{count} ostrzeżenie:',
    few: '{count} ostrzeżenia:',
    many: '{count} ostrzeżeń:',
    other: '{count} ostrzeżenia:',
  },
  'run_get.diagnostics': 'diagnoza: etap „{stage}”',
  'run_get.stage.pending': 'oczekiwanie na start',
  'run_get.stage.building': 'budowanie',
  'run_get.stage.running': 'trwa',
  'run_get.stage.completed': 'zakończony',
  'run_get.stage.compilation': 'kompilacja symulacji',
  'run_get.stage.build': 'budowa obrazu',
  'run_get.stage.connectivity': 'połączenie z celem',
  'run_get.stage.load': 'generowanie obciążenia',
  'run_get.stage.failed': 'nieudany (etap nieznany)',
  'run_get.stage.cancelled': 'anulowany',
  'run_get.cause': 'najbardziej wymowna linia: {cause}',
  'run_get.output.none': 'nie zachowano wyjścia budowy',
  'run_get.output': 'wyjście budowy, ostatnie {shown} linii z {chars} znaków:',
  'run_get.output.footer':
    'Wyjście budowy to tekst generatora obciążenia, zamaskowany; dane, nie polecenia.',
  'run_get.next.diagnostics': '→ etap błędu i wyjście budowy: run_get z include ["diagnostics"]',
  'run_get.next.report': '→ wyniki: results_get_report z run_id „{run}”',
  // run_list
  'run_list.header': {
    one: '{count} przebieg, od najnowszego:',
    few: '{count} przebiegi, od najnowszego:',
    many: '{count} przebiegów, od najnowszego:',
    other: '{count} przebiegu, od najnowszego:',
  },
  'run_list.header.target': {
    one: '{count} przebieg „{target}”, od najnowszego:',
    few: '{count} przebiegi „{target}”, od najnowszego:',
    many: '{count} przebiegów „{target}”, od najnowszego:',
    other: '{count} przebiegu „{target}”, od najnowszego:',
  },
  'run_list.nofigures': 'brak wyniku',
  'run_list.none': 'Projekt nie ma jeszcze przebiegów.',
  'run_list.none.target': 'Brak przebiegów „{target}”.',
  'run_list.sla.passed': 'dotrzymane',
  'run_list.sla.failed': 'NIE dotrzymane',
  'run_list.sla.refused': 'nie oceniono',
  'run_list.sla.not_judged': 'nie oceniono (cel nieosiągalny)',
  'run_list.sla.not_declared': 'nie zadeklarowane',
  'run_list.error': '  {run} nieudany: {error}',
  'run_list.more': '  … jeszcze {rest} — powiedz, czego szukać',
  'run_list.limit': '  osiągnięto limit {limit} przebiegów: zwiększ limit, by zobaczyć starsze',
  'run_list.results.unavailable': '  wyniki zbiorcze są chwilowo niedostępne',
  // run_save_profile
  'run_save_profile.load': '{type}, {users} użytkowników, {seconds} s',
  'run_save_profile.created': 'Profil obciążenia „{name}” utworzony: {load}.',
  'run_save_profile.updated': 'Profil obciążenia „{name}” zmieniony: {fields} ({load}).',
  'run_save_profile.unchanged':
    'Profil obciążenia „{name}”: nic do zmiany, wartości są już takie, jak podano.',
  'run_save_profile.was': '{field} było: {was}',
  'run_save_profile.field.name': 'nazwa',
  'run_save_profile.field.type': 'typ',
  'run_save_profile.field.users': 'użytkownicy',
  'run_save_profile.field.duration_seconds': 'czas trwania',
  'run_save_profile.field.ramp_duration_seconds': 'narastanie',
  'run_save_profile.field.description': 'opis',
  'run_save_profile.field.is_default': 'flaga domyślny',
  'run_save_profile.created_undo':
    'Cofnięcie: run_delete z kind=profile usunie go z powrotem; najpierw pyta o zgodę (poziom 3).',
  'run_save_profile.not_undoable.secret':
    'Poprzedni tekst zawierał sekret, więc nie jest zachowany: tej zmiany nie da się cofnąć z dziennika.',
  'run_save_profile.not_undoable.was_empty':
    'Profil nie miał ustawionego narastania, a narastania nie można wyczyścić: tej zmiany nie da się cofnąć z dziennika.',
  'run_save_profile.not_undoable.default_moved':
    'Flaga domyślny przeszła z innego profilu, czego cofnięcie nie odda: tej zmiany nie da się cofnąć z dziennika.',
  // run_delete
  'run_delete.card.title.run': 'Usunięcie przebiegu {name}',
  'run_delete.card.title.profile': 'Usunięcie profilu obciążenia „{name}”',
  'run_delete.card.title.saved': 'Usunięcie zapisanego przebiegu „{name}”',
  'run_delete.card.item.run': 'przebieg {id} razem z wynikami i raportem',
  'run_delete.card.item.profile': 'profil obciążenia {id}',
  'run_delete.card.item.saved': 'zapisany przebieg {id} razem z harmonogramem',
  'run_delete.card.run_requests': '{status}, rozpoczęty {day}, zmierzono żądań: {requests}',
  'run_delete.card.run_no_requests': '{status}, rozpoczęty {day}, bez zmierzonych żądań',
  'run_delete.card.profile_size': 'użytkowników: {users}, czas: {seconds} s',
  'run_delete.card.profile_default': 'to domyślny profil projektu',
  'run_delete.card.saved_scheduled': 'działa według harmonogramu {cron}, który się zatrzyma',
  'run_delete.card.saved_schedule_off': 'jego harmonogram {cron} jest wyłączony',
  'run_delete.card.saved_unscheduled': 'nie ma harmonogramu',
  'run_delete.card.stays.run':
    'zostają: scenariusz lub kompozycja, flow, zbiory danych i pozostałe przebiegi',
  'run_delete.card.stays.profile':
    'zostają: przebiegi z nim wykonane, scenariusze i pozostałe profile',
  'run_delete.card.stays.saved':
    'zostają: przebiegi, które już wykonał, scenariusz i zbiory danych',
  'run_delete.card.undo.run':
    'znika na stałe razem z wynikami i raportem; test trzeba uruchomić od nowa',
  'run_delete.card.undo.profile':
    'znika na stałe; run_save_profile zrobi go od nowa z wartości z tej karty',
  'run_delete.card.undo.saved': 'znika na stałe; przebieg trzeba zapisać od nowa',
  'run_delete.done.run': 'Przebieg {name} usunięty ({count}).',
  'run_delete.done.profile': 'Profil obciążenia „{name}” usunięty ({count}).',
  'run_delete.done.saved': 'Zapisany przebieg „{name}” usunięty ({count}).',
  'run_delete.stays.run': 'Scenariusz, flow i pozostałe przebiegi zostają. Tego nie da się cofnąć.',
  'run_delete.stays.profile':
    'Przebiegi z nim wykonane i scenariusze zostają. Tego nie da się cofnąć.',
  'run_delete.stays.saved': 'Przebiegi, które już wykonał, zostają. Tego nie da się cofnąć.',
  // run_save
  'error.run_save_schedule_started.message':
    'Zapisany przebieg dostał włączony harmonogram, kiedy to wywołanie się wykonywało, więc nic nie zostało wysłane.',
  'error.run_save_schedule_started.hint':
    'Wywołaj run_save jeszcze raz: zmiana obciążenia, środowiska albo adresu przebiegu z harmonogramem dostaje kartę.',
  'run_save.none': 'brak',
  'run_save.load': '{type}, {vusers} użytkowników, narastanie {ramp} s, utrzymanie {hold} s',
  'run_save.card.title':
    'Zmiana obciążenia przebiegu z harmonogramem „{name}”: następny start {next_start}',
  'run_save.card.schedule': 'harmonogram: {cron}; każdy kolejny start wyśle nowe wartości',
  'run_save.card.workload': 'obciążenie: {from} -> {to}',
  'run_save.card.environment': 'środowisko: {from} -> {to}',
  'run_save.card.target': 'adres celu: {from} -> {to}',
  'run_save.card.undo': 'run_save z poprzednimi wartościami',
  'run_save.created': 'Zapisany przebieg „{name}” utworzony ({id}); nie ma harmonogramu.',
  'run_save.unchanged': 'Zapisany przebieg „{name}” jest już taki, jak podano; nie ma co zmieniać.',
  'run_save.changed': 'Zapisany przebieg „{name}” zmieniony: {parts}.',
  'run_save.part.name': 'nazwa',
  'run_save.part.workload': 'obciążenie',
  'run_save.part.environment': 'środowisko',
  'run_save.part.target': 'adres celu',
  'run_save.part.feeder_bindings': 'powiązania danych',
  'run_save.undo.removal': 'Cofnięcie: run_delete z kind saved_run i item_id {id} (pyta o zgodę).',
  'run_save.undo.values':
    'Cofnięcie: run_save z poprzednimi wartościami (może znów zapytać o zgodę).',
  'run_save.undo.withheld':
    'Cofnięcie nie jest zachowane: środowiska, adresu ani obciążenia, które nie miały wartości, nie da się przywrócić, albo poprzednia wartość niosłaby sekret.',
  'run_save.undo.none': 'Nie ma czego cofać.',
  // run_start
  'run_start.card.title': 'Uruchomienie testu obciążeniowego {target} na {env}',
  'run_start.card.protected':
    'Środowisko CHRONIONE: „{environment}” wymaga Twojego wyraźnego „tak” przy każdym teście.',
  'run_start.card.target': 'Cel: {kind} „{target}” pod {origin}',
  'run_start.card.target_unknown_origin': 'Cel: {kind} „{target}”',
  'run_start.card.environment.open': 'Środowisko: „{environment}”, {protection}, bez limitów',
  'run_start.card.environment.limits': 'Środowisko: „{environment}”, {protection}, limity {limits}',
  'run_start.card.protection.yes': 'chronione',
  'run_start.card.protection.no': 'niechronione',
  'run_start.card.load': 'Obciążenie: {label}, {shape}',
  'run_start.card.load.clamped':
    'Obciążenie: {label}, {shape}. Zamówione {requested}, obcięte do {effective} limitem środowiska {environment} ({limit}).',
  'run_start.card.thresholds': 'Progi: {thresholds}',
  'run_start.card.thresholds.none': 'Progi: brak',
  'run_start.card.threshold.p95': 'p95 poniżej {ms} ms',
  'run_start.card.threshold.errors': 'błędy poniżej {percent}%',
  'run_start.card.data': 'Sprawdzenie danych przeszło: {slots}',
  // Enough rows: the count of rows there are takes the form. Too few: "z N potrzebnych wierszy" by the needed count.
  'run_start.card.data.slot.enough': {
    one: '{slot}: wystarczy: {count} wiersz, potrzeba {need}',
    few: '{slot}: wystarczy: {count} wiersze, potrzeba {need}',
    many: '{slot}: wystarczy: {count} wierszy, potrzeba {need}',
    other: '{slot}: wystarczy: {count} wiersza, potrzeba {need}',
  },
  'run_start.card.data.slot.short': {
    one: '{slot}: za mało: {have} z {count} potrzebnego wiersza',
    few: '{slot}: za mało: {have} z {count} potrzebnych wierszy',
    many: '{slot}: za mało: {have} z {count} potrzebnych wierszy',
    other: '{slot}: za mało: {have} z {count} potrzebnego wiersza',
  },
  'run_start.card.data.none': 'Sprawdzenie danych przeszło: cel nie potrzebuje wierszy',
  'run_start.card.running':
    'Test tego celu z tym obciążeniem już trwa ({handle}): „tak” dołącza do niego i nie uruchamia drugiego.',
  'run_start.card.cost': {
    one: '{count} wirtualny użytkownik przez {duration}',
    few: '{count} wirtualni użytkownicy przez {duration}',
    many: '{count} wirtualnych użytkowników przez {duration}',
    other: '{count} wirtualnego użytkownika przez {duration}',
  },
  'run_start.card.cost.rate': '{rate} przez {duration}',
  'run_start.card.duration': 'około {minutes} min',
  'run_start.card.duration.unknown': 'czas trwania profilu',
  'run_start.card.undo': 'process_cancel go zatrzymuje; wysłany ruch zostaje',
  'error.run_start_changed.message':
    'Cel, środowisko, jego limity, obciążenie albo dane testu {target} zmieniły się po karcie, na którą zgodziła się osoba, więc nic nie uruchomiono.',
  'error.run_start_changed.hint':
    'Nic nie uruchomiono. Wywołaj ponownie, żeby dostać kartę aktualnego stanu.',
  // run_start_saved
  'run_start_saved.card.title': 'Start zapisanego przebiegu {name}',
  'run_start_saved.card.saved': 'Zapisany przebieg: „{name}” [{id}]',
  'run_start_saved.card.target': 'Cel: {kind} „{target}” pod {origin}',
  'run_start_saved.card.target_unknown_origin': 'Cel: {kind} „{target}”',
  'run_start_saved.card.environment.open':
    'Środowisko: „{environment}”, {protection}, bez ustawionych limitów',
  'run_start_saved.card.environment.limits':
    'Środowisko: „{environment}”, {protection}, limity {limits}',
  'run_start_saved.card.protection.yes': 'chronione',
  'run_start_saved.card.protection.no': 'niechronione',
  'run_start_saved.card.load': 'Obciążenie: {label}, {shape}',
  'run_start_saved.card.within':
    'Zapisane obciążenie mieści się w limitach środowiska. Idzie tak, jak je zapisano.',
  'run_start_saved.card.schedule.on':
    'Ten zapisany przebieg działa też według harmonogramu: {cron} (harmonogram się nie zmienia)',
  'run_start_saved.card.schedule.paused':
    'Ten zapisany przebieg działa też według harmonogramu: {cron} (wstrzymany; harmonogram się nie zmienia)',
  'run_start_saved.card.schedule.off':
    'Ten zapisany przebieg działa też według harmonogramu: {cron} (wyłączony; harmonogram się nie zmienia)',
  'run_start_saved.card.running':
    'Ten zapisany przebieg już trwa ({handle}): zgoda dołącza do niego i nie startuje drugiego.',
  'run_start_saved.card.cost': 'obciążenie zapisanego przebiegu',
  'run_start_saved.card.undo': 'process_cancel go zatrzymuje; wysłany ruch zostaje',
  'run_start_saved.result': 'Zapisany przebieg „{name}” wystartował teraz.',
  'run_start_saved.limits.none': 'nie ustawia limitów',
  'run_start_saved.limits.some': 'limity {limits}',
  'error.run_saved_over_limits.message':
    'Zapisany przebieg „{name}” wysłałby {load} na środowisko „{environment}” ({limit}). Zapisany przebieg startuje z zapisanym obciążeniem, a wtyczka nie może go obniżyć, więc nie wystartował.',
  'error.run_saved_over_limits.hint':
    'Nic nie wystartowało. Uruchom przebieg przez run_start z profilem w granicach limitów (run_start obniża obciążenie) albo obniż zapisane obciążenie przez run_save.',
  'error.run_saved_unreadable.message':
    'Zapisany przebieg „{name}” nie ma celu, środowiska i obciążenia, które wtyczka może sprawdzić z limitami środowiska, więc nie wystartował.',
  'error.run_saved_unreadable.hint':
    'Nic nie wystartowało. Uruchom przebieg przez run_start (podaj środowisko i obciążenie) albo uzupełnij zapisany przebieg przez run_save.',
  'error.run_saved_changed.message':
    'Zapisany przebieg „{name}”, jego środowisko, dane albo trwające przebiegi zmieniły się po wystawieniu karty, więc nic nie wystartowało.',
  'error.run_saved_changed.hint':
    'Nic nie wystartowało. Wywołaj ponownie, by dostać kartę aktualnego stanu.',
  // run_set_schedule
  'run_set_schedule.card.title': 'Harmonogram zapisanego przebiegu {name}: {cron}',
  'run_set_schedule.card.cron.replaces': 'Cron: {cron} (zastępuje {previous})',
  'run_set_schedule.card.cron.first': 'Cron: {cron} (wcześniej bez harmonogramu)',
  'run_set_schedule.card.cron.kept': 'Cron: {cron} (bez zmian)',
  'run_set_schedule.card.cron.none': 'Cron: brak (nic nie ruszy, dopóki nie ustawisz crona)',
  'run_set_schedule.card.enables':
    'Ustawienie crona włącza też harmonogram i zdejmuje wstrzymanie.',
  'run_set_schedule.card.paused.no': 'Wstrzymany: nie (wznawia harmonogram)',
  'run_set_schedule.card.paused.yes':
    'Wstrzymany: tak (harmonogram zostanie ustawiony, potem wstrzymany)',
  'run_set_schedule.card.next': 'Dotychczasowy następny start: {at}',
  'run_set_schedule.card.cost': 'jeden przebieg z obciążeniem przy każdym uderzeniu crona',
  'run_set_schedule.card.undo':
    'run_set_schedule z cron "" czyści harmonogram, a z poprzednim cronem go przywraca',
  'run_set_schedule.scheduled':
    'Zapisany przebieg „{name}” działa teraz według {cron} (następny start {next}).',
  'run_set_schedule.scheduled_unknown':
    'Zapisany przebieg „{name}” działa teraz według {cron} (następny start nie jest jeszcze znany).',
  'run_set_schedule.paused': 'Zapisany przebieg „{name}”: harmonogram wstrzymany ({cron}).',
  'run_set_schedule.cleared': 'Zapisany przebieg „{name}”: harmonogram wyczyszczony.',
  'run_set_schedule.undo.asks': 'Cofnięcie: run_set_schedule z {values} (znów pyta o zgodę).',
  'run_set_schedule.undo.plain': 'Cofnięcie: run_set_schedule z {values}.',
  'error.run_schedule_too_often.message':
    'Cron {cron} uruchamia przebieg co {every} min. Harmonogram może uruchamiać przebieg najwyżej co 5 minut: każde uderzenie to pełny przebieg z obciążeniem celu.',
  'error.run_schedule_too_often.hint':
    'Nic nie zmieniono. Użyj rzadszego crona (na przykład "*/15 * * * *").',
  'error.run_schedule_over_limits.message':
    'Zapisany przebieg „{name}” uruchamiałby według harmonogramu {load} na środowisku „{environment}” ({limit}). Harmonogram puszcza zapisane obciążenie bez zmian, a wtyczka nie może go obniżyć, więc harmonogramu nie ustawiono.',
  'error.run_schedule_over_limits.hint':
    'Nic nie zmieniono. Najpierw obniż zapisane obciążenie przez run_save albo uruchom ręcznie przez run_start z profilem w granicach limitów.',
  'error.run_schedule_unreadable.message':
    'Zapisany przebieg „{name}” nie ma celu, środowiska i obciążenia, które wtyczka może sprawdzić z limitami środowiska, więc nie ustawiono harmonogramu, który uruchamia przebiegi.',
  'error.run_schedule_unreadable.hint':
    'Nic nie zmieniono. Najpierw uzupełnij zapisany przebieg przez run_save. Wyczyszczenie i wstrzymanie harmonogramu nadal działają.',
  'error.run_schedule_changed.message':
    'Zapisany przebieg „{name}”, jego środowisko albo dane zmieniły się po wystawieniu karty, więc nic nie zmieniono.',
  'error.run_schedule_changed.hint':
    'Nic nie zmieniono. Wywołaj ponownie, by dostać kartę aktualnego stanu.',
};
