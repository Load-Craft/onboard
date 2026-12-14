// Texts of the consent card of module tools (`tools/kit/consent.ts`, docs/consent-card.md): the
// lines the block adds to the card of every tool, the question the agent asks the user, and the
// result of a call that ends with that question (`consent/ask.ts`).
// Spread into both dictionaries under the same keys. The title, the lines, the cost and the undo
// of one tool are its own texts, of its module dictionary (`<tool_name>.card.*`).

export const consentEn = {
  'consent.card.header': 'Consent needed (level {level}) · {title}',
  'consent.card.cost': 'Cost: {cost}',
  'consent.card.undo.yes': 'Can be undone: {how}',
  'consent.card.undo.no': 'Cannot be undone: {how}',
  'consent.card.undo.nothing': 'Nothing to undo: {how}',
  'consent.card.why.delete': 'Asked on its own: it deletes for good.',
  'consent.card.why.traffic':
    'Asked on its own: this sends real load to the target. It is asked every time.',
  'consent.card.why.secret':
    'Asked on its own: this issues a secret. It is written to one local file and shown nowhere else.',
  'consent.card.why.secret_ref':
    'Asked on its own: the call names a file that may hold secrets. LoadCraft reads it; its values are never shown.',
  'consent.card.why.protected_env': 'Asked on its own: the environment is protected.',
  'consent.card.why.schedule': 'Asked on its own: it changes a schedule.',
  'consent.card.why.external': 'Asked on its own: it sends data to a service outside LoadCraft.',
  'consent.card.why.scheduled_run':
    'Asked on its own: the saved run has a schedule, so its next start uses this change without another question.',
  'consent.card.renewed.expired': 'The earlier card expired: this is a new one.',
  'consent.card.renewed.changed':
    'The arguments or the facts differ from the earlier card: this is a new one.',
  'consent.card.next':
    'Nothing was done yet. Tell the user what this card says. To go on, call {tool} again with the same arguments: that call returns the question to ask the user, and only their yes runs it. The card is valid for {minutes} min.',
  'consent.question.tick': 'Answer yes to confirm. Anything else changes nothing.',
  'consent.confirm.head':
    "Nothing was done yet: this needs the user's yes. Ask the user this question with your question tool (options yes / no), word for word:",
  'consent.confirm.next':
    'Only on an explicit yes from the user call {tool} again with the same arguments and confirm: "{token}". On a no call it with confirm: "{no}" or not at all. Never answer for the user. The token confirms only this exact call and is valid for {minutes} min.',
  'error.confirmation_invalid.message':
    'Nothing was done: the confirmation does not confirm this call (it was used already, expired, or was given for other arguments).',
  'error.confirmation_invalid.hint':
    'Call again without confirm to get the question for these arguments, and ask the user again; never reuse a token.',
} as const;

export const consentPl = {
  'consent.card.header': 'Potrzebna zgoda (poziom {level}) · {title}',
  'consent.card.cost': 'Koszt: {cost}',
  'consent.card.undo.yes': 'Da się cofnąć: {how}',
  'consent.card.undo.no': 'Nie da się cofnąć: {how}',
  'consent.card.undo.nothing': 'Nie ma czego cofać: {how}',
  'consent.card.why.delete': 'Pytane osobno: usuwa na stałe.',
  'consent.card.why.traffic':
    'Pytane osobno: to wysyła prawdziwe obciążenie na cel. Pytamy za każdym razem.',
  'consent.card.why.secret':
    'Pytane osobno: wydaje sekret. Trafia do jednego pliku lokalnego i nigdzie indziej nie jest pokazywany.',
  'consent.card.why.secret_ref':
    'Pytane osobno: wywołanie wskazuje plik, który może zawierać sekrety. Czyta go LoadCraft; jego wartości nie są nigdzie pokazywane.',
  'consent.card.why.protected_env': 'Pytane osobno: środowisko jest chronione.',
  'consent.card.why.schedule': 'Pytane osobno: zmienia harmonogram.',
  'consent.card.why.external': 'Pytane osobno: wysyła dane do usługi poza LoadCraft.',
  'consent.card.why.scheduled_run':
    'Pytane osobno: zapisany przebieg ma harmonogram, więc następny start użyje tej zmiany bez kolejnego pytania.',
  'consent.card.renewed.expired': 'Poprzednia karta wygasła: to jest nowa.',
  'consent.card.renewed.changed':
    'Argumenty albo fakty różnią się od poprzedniej karty: to jest nowa.',
  'consent.card.next':
    'Nic jeszcze nie zrobiono. Powiedz użytkownikowi, co jest na tej karcie. Żeby iść dalej, wywołaj {tool} jeszcze raz z tymi samymi argumentami: to wywołanie zwróci pytanie do użytkownika i dopiero jego „tak” je uruchomi. Karta jest ważna {minutes} min.',
  'consent.question.tick':
    'Odpowiedz „tak”, żeby potwierdzić. Każda inna odpowiedź niczego nie zmienia.',
  'consent.confirm.head':
    'Nic jeszcze nie zrobiono: potrzebne jest „tak” użytkownika. Zadaj mu to pytanie swoim narzędziem do pytań (opcje tak / nie), dosłownie:',
  'consent.confirm.next':
    'Dopiero po wyraźnym „tak” użytkownika wywołaj {tool} jeszcze raz z tymi samymi argumentami i confirm: "{token}". Przy „nie” wywołaj z confirm: "{no}" albo wcale. Nigdy nie odpowiadaj za użytkownika. Token potwierdza tylko to jedno wywołanie i jest ważny {minutes} min.',
  'error.confirmation_invalid.message':
    'Nic nie zrobiono: potwierdzenie nie dotyczy tego wywołania (zostało już użyte, wygasło albo było dla innych argumentów).',
  'error.confirmation_invalid.hint':
    'Wywołaj jeszcze raz bez confirm, żeby dostać pytanie dla tych argumentów, i zapytaj użytkownika ponownie; nigdy nie używaj tokenu drugi raz.',
} as const;
