Nic jeszcze nie zrobiono: potrzebne jest „tak” użytkownika. Zadaj mu to pytanie swoim narzędziem do pytań (opcje tak / nie), dosłownie:

Założyć 2 000 kont testowych dla checkout na CHRONIONYM środowisku qa (https://api.qa.example.com)? Żądanie rejestracji pójdzie pod ten adres raz na każde konto, a konta zostaną w tym systemie.

Dopiero po wyraźnym „tak” użytkownika wywołaj data_create_accounts jeszcze raz z tymi samymi argumentami i confirm: "4f1c2a9b7d3e6f80a1b2c3d4". Przy „nie” wywołaj z confirm: "no" albo wcale. Nigdy nie odpowiadaj za użytkownika. Token potwierdza tylko to jedno wywołanie i jest ważny 15 min.
