// Texts of the project profile: `project_get`, the card and the result of `project_set_profile`,
// and the fields the analysis was unsure of (in the result of `project_analyze_setup` and in the
// status). Spread into both dictionaries under the same keys.

export const profileEn = {
  'projectProfile.header': 'profile of project "{name}":',
  'projectProfile.on': 'on: {fields}',
  'projectProfile.off': 'off: {fields}',
  'projectProfile.none': '—',
  'projectProfile.unsureMark': '(unsure)',
  'projectProfile.uncertain':
    'the analysis was unsure of: {fields} → ask the user; correct a field with project_set_profile',
  'projectProfile.stats': 'flows {flows} · runs {runs} · passed {passRate}% · last run {lastRun}',
  'projectProfile.setup.complete': 'setup complete',
  'projectProfile.telemetry.on': 'log server: {label}',
  'projectProfile.telemetry.off': 'log server: none',
  'projectProfile.change': '{field}: {current} → {value}',
  'projectProfile.unchanged': 'already set: {fields}',
  'projectProfile.set.title': {
    one: '{count} profile field set in project "{name}":',
    other: '{count} profile fields set in project "{name}":',
  },
  'projectProfile.set.nothing': 'nothing to change in project "{name}": every value is already set',
  'projectProfile.set.reset':
    'flows built from now on use this profile; the self-check, the compiled scenario, the planned run and the HAR analysis are to be checked again',
  'projectProfile.stillUncertain':
    'still unsure after the analysis: {fields} → ask the user about them',
  'projectProfile.analysis.uncertain': {
    one: '{count} field unsure (low confidence or sources disagree), ask the user before applying:',
    other:
      '{count} fields unsure (low confidence or sources disagree), ask the user before applying:',
  },
  'projectProfile.analysis.confidence': 'confidence {pct}%',
  'projectProfile.analysis.conflicted': 'sources disagree',
  'projectProfile.analysis.fix': 'a correction after applying: project_set_profile',
  'projectProfile.analysis.needsConfirmation': "needs the user's confirmation, {confidence}",
  'projectProfile.analysis.confirm':
    'a field that needs a confirmation is not applied: ask the user, then set it with project_set_profile, whose card the user agrees to',
  'projectProfile.architecture.unknown': 'not determined: ask the user how the client is built',
  'projectProfile.provenance.heading': 'where the applied values came from:',
  'project_set_profile.card.title': {
    one: 'Set {count} profile field of project "{name}"',
    other: 'Set {count} profile fields of project "{name}"',
  },
  'project_set_profile.card.undo':
    'project_set_profile with the previous values (kept in the log entry)',
};

export const profilePl = {
  'projectProfile.header': 'profil projektu „{name}”:',
  'projectProfile.on': 'włączone: {fields}',
  'projectProfile.off': 'wyłączone: {fields}',
  'projectProfile.none': '—',
  'projectProfile.unsureMark': '(niepewne)',
  'projectProfile.uncertain':
    'analiza nie była pewna: {fields} → zapytaj użytkownika; pole poprawia project_set_profile',
  'projectProfile.stats':
    'flowy {flows} · przebiegi {runs} · zaliczone {passRate}% · ostatni przebieg {lastRun}',
  'projectProfile.setup.complete': 'ustawienia kompletne',
  'projectProfile.telemetry.on': 'serwer logów: {label}',
  'projectProfile.telemetry.off': 'serwer logów: brak',
  'projectProfile.change': '{field}: {current} → {value}',
  'projectProfile.unchanged': 'już ustawione: {fields}',
  'projectProfile.set.title': {
    one: 'ustawiono {count} pole profilu projektu „{name}”:',
    few: 'ustawiono {count} pola profilu projektu „{name}”:',
    many: 'ustawiono {count} pól profilu projektu „{name}”:',
    other: 'ustawiono {count} pola profilu projektu „{name}”:',
  },
  'projectProfile.set.nothing':
    'nic do zmiany w projekcie „{name}”: każda wartość jest już ustawiona',
  'projectProfile.set.reset':
    'flowy budowane od teraz używają tego profilu; self-check, skompilowany scenariusz, plan przebiegu i analizę HAR trzeba sprawdzić ponownie',
  'projectProfile.stillUncertain':
    'nadal niepewne po analizie: {fields} → zapytaj o nie użytkownika',
  'projectProfile.analysis.uncertain': {
    one: '{count} pole niepewne (niska pewność albo sprzeczne źródła), zapytaj użytkownika przed zastosowaniem:',
    few: '{count} pola niepewne (niska pewność albo sprzeczne źródła), zapytaj użytkownika przed zastosowaniem:',
    many: '{count} pól niepewnych (niska pewność albo sprzeczne źródła), zapytaj użytkownika przed zastosowaniem:',
    other:
      '{count} pola niepewne (niska pewność albo sprzeczne źródła), zapytaj użytkownika przed zastosowaniem:',
  },
  'projectProfile.analysis.confidence': 'pewność {pct}%',
  'projectProfile.analysis.conflicted': 'sprzeczne źródła',
  'projectProfile.analysis.fix': 'poprawka po zastosowaniu: project_set_profile',
  'projectProfile.analysis.needsConfirmation': 'wymaga potwierdzenia użytkownika, {confidence}',
  'projectProfile.analysis.confirm':
    'pole wymagające potwierdzenia nie zostanie zastosowane: zapytaj użytkownika, potem ustaw je przez project_set_profile, na którego kartę użytkownik się zgadza',
  'projectProfile.architecture.unknown':
    'nieustalona: zapytaj użytkownika, jak zbudowany jest klient',
  'projectProfile.provenance.heading': 'skąd pochodzą zastosowane wartości:',
  'project_set_profile.card.title': {
    one: 'Ustawienie {count} pola profilu projektu „{name}”',
    few: 'Ustawienie {count} pól profilu projektu „{name}”',
    many: 'Ustawienie {count} pól profilu projektu „{name}”',
    other: 'Ustawienie {count} pola profilu projektu „{name}”',
  },
  'project_set_profile.card.undo':
    'project_set_profile z poprzednimi wartościami (są w wpisie dziennika)',
};
