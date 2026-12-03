# Durchsatz, Restmenge, Prognose (W8, 2026-12-03, für den 10:17-Bericht)

Zeitfenster: 06:00–09:45 MEZ (05:00–08:45 UTC), also 3,75 h. Alle Zeiten unten in UTC.

Quellen:
- `git log --all --no-merges --since=2026-12-03T05:00:00Z`: 119 Commits.
- `docs/kennzahlen/funktionen.json` (Stand 0ed91cc) und `docs/kennzahlen/design.json`.
- `docs/acc45/ENTSCHEIDUNGEN-OFFEN.md` und `docs/acc45/LIVEPRUEFLISTE.md`.

Regel: Nur gezählte Werte stehen hier. Wo es keinen Beleg gibt, steht „nicht belegt“ und keine Zahl.

## 1. Durchsatz je Worker

**Wie die Commits zugeordnet sind.** In dieser Reihenfolge:
1. Kennung im Betreff, zum Beispiel „(W8)“ oder „(W7-4)“. W6d bis W6g zählen als W6b.
2. Sonst der Quellzweig des Merges in `acc45/steuerung-archiv`.
3. Sonst gilt ein direkter Commit auf dem Integrationszweig als Koordinator.

Commits, die unter zwei Hashes vorliegen (übertragen), zählen einmal. 5 Commits bleiben ohne Zuordnung. Unter „Koordinator“
stehen auch Worker-Commits ohne Kennung, die direkt auf dem Integrationszweig liegen. Das sind zum Beispiel die Tokens-Commits
a5169111 und 4e2600e3 sowie der Rahmen 79c30358. Die Spalte Koordinator ist darum eine Obergrenze.

| Worker | Commits | erster–letzter | Commits/h (3,75 h) | Referenzansichten im Betreff | Ansichten/h (3,75 h) |
|---|---|---|---|---|---|
| W1 | 6 | 05:00–06:55 | 1,6 | – | – |
| W2 | 11 | 04:57–07:24 | 2,9 | – | – |
| W3 | 12 | 05:11–08:40 | 3,2 | 5 (00, 08, 34, 37, 43) | 1,3 |
| W4 | 10 | 05:01–08:18 | 2,7 | 13 (15, 16, 18–22, 25–28, 32, 34) | 3,5 |
| W5 | 8 | 05:12–07:42 | 2,1 | – | – |
| W6 | 3 | 05:02–06:44 | 0,8 | – | – |
| W6b | 11 | 05:14–07:36 | 2,9 | – | – |
| W7 | 10 | 07:38–08:42 | 2,7 | – (Module, W7-1 bis W7-9) | – |
| W8 | 8 | 07:21–08:45 | 2,1 | 17 (01–04, 06, 07, 10–12, 14, 29, 30, 39–41, 44, 46) | 4,5 |
| Koordinator (Obergrenze) | 33 | 05:02–08:44 | 8,8 | – | – |
| ohne Zuordnung | 5 | 08:02–08:17 | – | – | – |

**Ansichten gesamt (design.json).**
- 07:21 (0681df9c, erste Inventur): 13 von 47 umgesetzt.
- Jetzt (0ed91cc): 47 von 47.
- Das sind 34 Ansichten in 83 Minuten, also etwa 25 Ansichten/h über alle Worker.
- Die Betreffs belegen 34 verschiedene Nummern: W3 5, W4 13, W8 17, wobei 34 doppelt vorkommt (W4 und W3).
- Die übrigen 13 wurden ohne Nummer im Betreff gebaut, zum Beispiel „Seitenkopf nach Referenz 15–36“ in c40284f6 und den Rahmen-Commits.

**Funktionen pro Stunde.** Je Worker ist das nicht belegt. Statuswechsel in funktionen.json trägt die Inventur ein (W8 und
Koordinator), nicht der bauende Worker. Belegt ist der Gesamtwert seit der Inventur (07:21–08:45, 1,4 h):

| Commit | Zeit | Wechsel |
|---|---|---|
| 2b877b98 | 08:14 | Z11 entwickelt nein→teilweise |
| ba6d508f | 08:17 | Live-Suite gegen 7fdcb2d. 10 Wechsel: Z6, T10 geprüft→ja; P1, P3, P15, T1, S8, S10, B3 geprüft→teilweise; Z11 zurück auf nein |
| 35f776b9 | 08:36 | Z11 wieder teilweise (Entscheidung E-8) |
| 99e96c79 | 08:45 | D5 live→ja, geprüft→teilweise (Mailweg) |
| dieser Commit | – | D14 entwickelt und live→ja (37 Betrieb, 1e7c6381, im Image 0ed91cc) |

Netto seit 07:21:
- entwickelt: +1 ja (D14).
- live: +2 ja (D5, D14).
- geprüft: +2 ja, +8 teilweise.

**Auslieferungstakt.** Es gab 16 Produktionsstände mit dem Eintrag „Arbeitsstand: App … live“. Der erste war 05:08 (a860947), der letzte 08:44 (0ed91cc).
Das sind etwa 4,4 Auslieferungen pro Stunde. Gebauter Code ist also nach Minuten live. Der Engpass ist die Liveprüfung, nicht die Auslieferung.

## 2. Offene Restmenge (127 Funktionen, Stand 0ed91cc)

| Spalte | ja | teilweise | nein |
|---|---|---|---|
| entwickelt | 104 | 23 | 0 |
| live | 92 | 25 | 10 |
| geprüft | 9 | 15 | 103 |

Davon sind 120 nicht ja/ja/ja. 66 Funktionen haben einen Blocker. Die Klassen sind von Hand aus dem Blockertext zugeordnet.

> Nachtrag 03.12.2026 (nach den Betreiberentscheidungen): Die Art des Blockers steht jetzt im Feld `blockerArt` in
> `funktionen.json`. Das Kennzahlenwerkzeug zählt danach getrennt:
> - extern bzw. Betreiber offen: 17;
> - entschieden, in Umsetzung: 30 (genau die Blocker, die mit „entschieden E-n“ beginnen; das Werkzeug prüft diese Regel);
> - interne Arbeit oder Prüfung offen: 19.
>
> Der Fortschritt bleibt davon unberührt. Die Tabelle unten ist der Stand von 10:17.
>
> Nachtrag für den Bericht 14:17 (acc45 296da32a, Preisentscheidung P-1 bis P-7): Die Zählung ist jetzt
> 16 extern · 31 in Umsetzung · 19 intern, zusammen weiter 66.
> - W2 (Preise) ist entschieden (P-1 bis P-7) und wechselt von extern zu „in Umsetzung“. Die Regel lautet jetzt
>   „entschieden E-n“ oder „entschieden P-n“.
> - Z17 und K1 bis K4: Der Teil „Preise weiter offen“ entfällt (P-4); die Art bleibt.
> - E-14, E-15 Schritt 4–5, M-8, E-2 (vorbereitet, dunkel) und W9-B7 sind integriert, aber nicht live. Keiner dieser Stände
>   war ein Blocker in `funktionen.json`, keine Zählung ändert sich. Mit der nächsten Auslieferung ändern sie Belege,
>   nicht Blocker. P18 (WP-23) bleibt in Arbeit.
>
> Nachtrag nach der Abschlussentscheidung (A-1 bis A-9, acc45 c5803e6d): 12 extern · 35 in Umsetzung · 19 intern, zusammen 66.
> - Z10 (A-1), R15 (A-6), S6 und S7 (A-5) wechseln von extern zu „in Umsetzung“. Die Regel lautet jetzt
>   „entschieden E-n/P-n/A-n“.
> - B1 bleibt extern (Löschen erst nach fachlicher und rechtlicher Bestätigung, A-8). P6 bekommt den Verweis auf A-3.
> - Die Lückenliste steht in `docs/acc45/ABSCHLUSS-ABGLEICH.md`.

| Klasse | Anzahl | Nr |
|---|---|---|
| Entscheidung (Betreiber, Fach, Paket/Preis, Schalter bewusst aus) | 40 | W2 W3 Z3 Z4 Z10 Z11 Z14 Z17 Z20 Z21 Z22 P6 T11 M1–M12 K1–K4 R7 R10 R14 R16 R17 S6 D3 D14 D15 B1 B8 |
| extern (Rechtsfreigabe/-prüfung, Geräte, Betreiberhandlung an Konfiguration oder Faktor) | 10 | W4 Z8 Z9 Z19 R6 R15 S7 D11 D12 D13 |
| Bau/Review (offenes Arbeitspaket, Review oder Messung) | 15 | Z7 P18 P20 R1 R8 R9 R12 R13 S1 S2 S4 S5 B2 B5 B6 |
| nur Liveprüfung offen | 1 | P15 (Mailbenachrichtigung seit 0ed91cc prüfbar) |

Hinweise zu den Klassen:
- M1–M12 und D3 hängen am Paketbetrieb. Z3, Z20 und Z21 hängen an der Registrierung. T11 hängt an P6.
- Darum stehen sie unter Entscheidung (E-6, Z4 „bleibt aus“, E-9), auch wenn der Blocker als Schalter formuliert ist.

## 3. Prognose, getrennt nach Art

### 3a. Bau-Rest

**Was fertig ist.** Design: 0 offen (47/47).

**Was noch nicht entwickelt ist: 23 Funktionen.** Davon:
- 16 warten auf eine Entscheidung und 5 auf etwas Externes. Sie sind bis dahin keine Bauarbeit.
- Nur 2 sind reine Bauarbeit oder Review:
  - **P18**: WP-23 Option C, Schätzung 21–36 PT (aus WP-23, in ENTSCHEIDUNGEN-OFFEN.md §1). Das ist der einzige belegte große Block.
  - **R13**: Review #621 ohne Freigabe. Ein Aufwand ist nicht belegt.

**Bau/Review bei Funktionen, die schon live sind: 15**, darunter Reviews, Messungen WP-48.9 und Altfeeds WP-24b. Je Paket ist
kein Aufwand in funktionen.json belegt. Darum gibt es hier keine Zahl.

**Neu aus E-11:** etwa 0,5 PT (kein „Rückgängig“ beim Abschluss) und etwa 1 PT (Server lässt nur Anhängen zu). Beides ist eine
Schätzung von W8, kein Messwert.

**Spannweite Bau-Rest.** Ohne Entscheidungen: P18 mit 21–36 PT, plus 0,5–1,5 PT aus E-11. Für die übrigen 14 Bau/Review-Pakete gibt es keine belegte Zahl.

### 3b. Liveprüf-Rest

**83 Funktionen** sind live = ja und geprüft ≠ ja. 15 davon sind schon teilweise geprüft. Sie teilen sich so auf:
- **9** dürfen nicht live geprüft werden: Z18, S3, B4, B6, Z16, W3, Z7, S7, R13 (LIVEPRUEFLISTE). Für sie gilt eine lokale Prüfung oder eine Betreiberhandlung.
- **15** deckt W1 schon in `e2e/live/funktionen.live.mjs` ab: P1, P3, P12–P16, P18, D1, D2, R1, S8, S10, T1, B3. Es fehlt ein Lauf mit Ergebnis.
- **59** stehen in der LIVEPRUEFLISTE mit Prüfschritt, aber noch nicht in der Suite.

**Beleg für den Durchsatz.** Bisher gibt es genau einen Suite-Lauf mit eingetragenem Ergebnis: ba6d508f.
- Dieser Lauf brachte 10 Statuswechsel.
- Von der Auslieferung 7fdcb2d (08:06) bis zum Eintrag (08:17) vergingen 11 Minuten.

**Spannweite** für 74 prüfbare Funktionen (83 − 9):
- Bei 10 bis 15 Funktionen je Lauf sind das 5 bis 8 Läufe.
- Läuft jeder Lauf wie der eine belegte (etwa 11 Minuten bis zum Eintrag), ergeben sich 1–1,5 h reine Laufzeit.
- Dazu kommt, die 59 Prüfschritte in die Suite zu schreiben. Dafür ist kein Durchsatz belegt.
- Der Wert stützt sich auf einen einzigen Lauf und ist darum unsicher.
- Nicht enthalten sind Funktionen, die erst nach einer Entscheidung live gehen. Das sind die 35 mit live ≠ ja, siehe 3c.

### 3c. Externe Wartezeit

- 35 Funktionen sind live ≠ ja. Bei 32 davon ist der Blocker eine Entscheidung, bei 3 etwas Externes (Z8, Z9, Z19).
- Mit Blocker insgesamt: 40 Entscheidung und 10 extern.
- Die Dauer hängt am Betreiber oder an Dritten (Rechtsprüfung, Geräte, Anbieter). Aus git lässt sie sich nicht vorhersagen.
- Ein belegter Vergleichswert: Der Mailweg war von „SMTP 535“ (c246a695, 06:04) bis „SMTP live geprüft“ (a10bdb9f, 08:44) blockiert. Das sind 2 h 40 min für einen externen Blocker.
- Die Entscheidungen sind in ENTSCHEIDUNGEN-OFFEN.md E-1 bis E-11 gebündelt, jeweils mit Empfehlung. Mit einer Antwort werden diese Funktionen frei:

| Entscheidung | Funktionen |
|---|---|
| E-6 | K1–K4, M1–M12, D3, Z17, W2 |
| E-9 | P6, T11 |
| E-7 | Z10 |
| E-8 | Z11, B8 |
| E-10 | W3 |

E-6 allein betrifft 19 Funktionen.
