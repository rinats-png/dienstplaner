# E-16 Zweifaktorpflicht: Lücken, Wege je Rolle, Bereitschaftsnachweis

Stand 2026-12-03, Zweig `w6b/zweifaktor`, Basis acc45 `3d1d433b`. Grundlage ist die Betreiberentscheidung E-16 vom 2026-12-03:
2FA ist Pflicht für Betreiber, Verwalter, Leitung und Planung; für alle anderen ist sie freiwillig.

`CENTRIC_ROLLEN_ZWEIFAKTOR_PFLICHT` setzt nur der Betreiber in der Produktion. In diesem Zweig ist nichts eingeschaltet.

## 1. Was der Schalter wirklich bedeutet

- **Wert:**
  - Nur der Wert `1` schaltet ein, Leerzeichen davor und danach werden entfernt (`betreiber-zweifaktor.mjs:100`).
  - `true`, `ja` oder `01` lassen die Pflicht **aus**. `/api/einrichten/umgebung` warnt dann (`rollenPflichtUnerwartet`).
  - Das ist eine Ausnahme von der sonst geltenden Regel „Schalter nur bei genau `true`“.
- **Betroffene Rollen:** Die Pflicht gilt für die Rollen `leitung`, `planer`, `subplaner` und `kunde` (`ZWEIFAKTOR_ROLLEN`). Geprüft wird die
  **wirksame** Rolle, also die Rolle der Person in der Personalliste, nicht nur die Rolle des Zugangs.
- **Ausnahmen:** Betreiber, Sicherungssitzungen und Demo sind ausgenommen.
- **Betreiber und Verwalter:** Für sie gilt in der Produktion ohnehin immer eine eigene Pflicht (WP-32d). Der Schalter ändert daran nichts, und diese
  Änderung schwächt die Betreiber-2FA nicht. Kein Betreiberpfad wurde angefasst.
- **Wirkung des Schalters:**
  - Eine Sitzung ohne bestandenen Faktor bekommt keine Rechte der genannten Rollen. Bei Zugangscodes antwortet der Server mit 403
    `zweifaktor: "einrichten"`.
  - Die Betriebsauswahl eines Kontos antwortet mit 403 `zweifaktor-pflicht`.
  - Eine hochgestufte Sitzung endet mit 401.
- **Pflicht je Konto (OPT-4):** Unabhängig vom Schalter gilt die Pflicht für jedes Konto mit `faktorPflicht`. Dieses Merkmal setzt jeder
  Ersteinrichtungscode.

## 2. Geschlossene Lücken (test-first, `pruefungen/e16-zweifaktor-pflicht.test.js`)

Auf der Basis sind 12 Prüfungen rot und 2 übersprungen, weil das Modul fehlt. Mit der Änderung sind alle 14 grün.

| Nr | Lücke (Basis `3d1d433b`) | Behebung |
|---|---|---|
| G1 | Für ein Planungs- oder Unterplanungskonto gab es keinen Weg zum Faktor. Ersteinrichtungscodes gab es nur für die Leitung. Unter Pflicht war das Konto deshalb **dauerhaft ausgesperrt**. | Der kontogebundene Ersteinrichtungscode gilt jetzt für alle Pflichtrollen (`ERSTEINRICHTUNG_ROLLEN`). Für andere Rollen als die Leitung entsteht er nur mit Kontobindung. Neuer Weg `POST /api/einladung/faktorcode`: Die Leitung stellt den Code für ein Konto ihres Betriebs aus (Bedingungen unten). |
| G1b | Eine Leitung, die sich über ein Konto anmeldet, konnte unter Pflicht nie frisch bestätigen, weil `rollenFaktorFrisch` nur Zugangscodes kannte. Sie konnte also weder einladen noch einen Code ausstellen. Ohne Pflicht genügte bei einem Konto mit Faktor das Passwort. | `frischeBestaetigung` prüft für Kontositzungen den Faktor des Kontos. Dafür zählt nur der Code aus der App (TOTP), kein Wiederherstellungscode, gebremst wie die Anmeldung. Ein Konto mit Faktor bestätigt nie mit dem Passwort allein. |
| G4 | Am Konto gab es keinen Gerätewechsel. | Zwei neue Aktionen, `wechsel-beginnen` und `wechsel-bestaetigen` (Ablauf unten). |
| G5 | Die Absage der Betriebsauswahl nannte keinen Aussteller des Codes und hatte kein maschinenlesbares Feld. | Der Hinweis nennt jetzt Organisationsleitung oder Betreiber. Neues Feld `zweifaktor: "einrichten"`. Der Hinweis zum Ersteinrichtungscode nennt Aussteller und Frist. |
| D | Es gab keinen Nachweis, wer beim Einschalten ausgesperrt würde. | `server/lib/zweifaktor-bereitschaft.mjs` und das Werkzeug `werkzeug/zweifaktor-bereitschaft.mjs`. Beide lesen nur und arbeiten ohne Pfeffer (Abschnitt 4). |

**Bedingungen für `POST /api/einladung/faktorcode`:**

- **Wer ausstellt:** eine Leitung mit Rollenvergabe und frischer Bestätigung. Unter Pflicht ist das ein Code aus der eigenen App.
- **Nie für sich selbst** (Review W10 M-7): Ohne Pflicht genügte das Passwort einer Kontositzung, und ein Passwortdieb
  hätte sein eigenes Gerät an das Konto gebunden. Den Code der Leitung stellt der Betreiber aus
  (`werkzeug/ersteinrichtungscode-neu.mjs`).
- **Benachrichtigung** (M-7): bei Codeausstellung, Faktoreinrichtung und Gerätewechsel eine Mail an die bestätigte
  Kontoadresse, ohne Code, Geheimnis und Link (`server/lib/kontofaktor-benachrichtigung.mjs`).
- **Ein Code je Konto** (L-14): Prüfen, Widerrufen und Ausstellen laufen je Konto nacheinander. Die Reihe liegt im Speicher des
  Prozesses und gilt nur, solange genau ein Serverprozess läuft (heute so: Prozesssperre in `server.mjs`). Mit mehreren
  Prozessen bräuchte es eine Sperre in der Ablage (Hinweis W10, Re-Review fd80d6ca).
- **Für wen:**
  - Für eine aktive Person des eigenen Betriebs, und nur für Rollen unterhalb der eigenen.
  - Gebunden an genau das Konto mit aktiver Mitgliedschaft dieser Person in dieser Rolle.
- **Absagen:**
  - 404, wenn es kein Konto gibt oder die Person fremd oder unbekannt ist.
  - 409 bei einer Rolle ohne Pflicht, bei mehreren Konten, bei abweichender Mitgliedschaftsrolle und wenn der Faktor schon aktiv ist.
- **Wirkung:**
  - Ältere offene Codes desselben Kontos werden widerrufen (`ersetzt`).
  - Der Klartext steht nur in der Antwort (`no-store`), nie im Protokoll.
  - Bremsen und Rechteprüfung sind dieselben wie bei `POST /api/einladung`.

**Ablauf des Gerätewechsels (G4):**

1. `wechsel-beginnen` braucht Adresse, Passwort und einen frischen Code aus der bisherigen App. Ein Wiederherstellungscode genügt nicht (Entscheidungen
   8 und 9). Danach wird das neue Geheimnis neben dem aktiven Faktor vorgemerkt.
2. Der alte Faktor gilt unverändert weiter, bis der Wechsel bestätigt ist. Ein abgebrochener Wechsel sperrt also niemanden aus.
3. `wechsel-bestaetigen` braucht den ersten Code aus der neuen App, höchstens 15 Minuten nach dem Beginn. Offener Wechsel
   und Code werden zuerst unter der Sperre vorgeprüft; erst dann enden Sitzungen (Review W10 L-13: sonst meldete das
   Passwort allein den Inhaber überall ab). Scheitern Epoche oder Abmelden danach, sagt die Antwort: Das neue Gerät gilt,
   die Wiederherstellungscodes bitte über WR-2 neu erzeugen.
4. Die Bestätigung ersetzt Geheimnis, Generation und Wiederherstellungscodes in einem Schreibvorgang. Sie beendet alle Sitzungen und erhöht die Epoche.
5. Danach gilt das alte Gerät nicht mehr, und keiner der alten Wiederherstellungscodes gilt mehr.

Der Code allein ergibt nie eine Sitzung oder einen Faktor. Eingerichtet wird nur mit Adresse, Passwort und Code. Es gibt keinen E-Mail-Weg; OPT-1-F
Option A bleibt bindend.

## 3. Wege je Rolle (geprüft, auch negativ)

| Rolle | Anmeldung unter Pflicht | Einrichtung | Wiederherstellungscodes | Gerätewechsel | Totalverlust (Gerät und Codes) |
|---|---|---|---|---|---|
| Betreiber | Code und TOTP, immer Pflicht | Code allein, unter Pflicht nur offline | einmal, neu nur mit TOTP | offline (`betreiber-2fa-zuruecksetzen.mjs`) | offline, mit Serverzugang und Pfeffer |
| Verwalter (`/einrichten`) | Schlüssel und TOTP, Pflicht in der Produktion | beim Anlegen | wie Betreiber | Schlüssel erneuern | Betreiber |
| Leitung, Planung, Unterplanung, Kunde mit **Zugangscode** | Code und TOTP; ohne Faktor 403 `einrichten` | mit dem Code allein (`beginnen`/`bestaetigen`); eine laufende Einrichtung lässt sich nicht überschreiben | einmal, neu nur mit TOTP | neuer Zugangscode durch Leitung oder Betreiber | WR-3 (Schalter `CENTRIC_KONTOWIEDERHERSTELLUNG`, siehe E-7) oder neuer Code |
| Leitung mit **Konto** | Passwort und TOTP; ohne Faktor 403 `zweifaktor-pflicht` mit `einrichten` | Adresse, Passwort und Ersteinrichtungscode (Testbetrieb, Betreiber offline) | einmal, neu nur mit TOTP | **neu:** `wechsel-*` | **kein Weg** (siehe 5.2) |
| Planung, Unterplanung mit **Konto** | wie Leitung | **neu:** Code von der Leitung (`/api/einladung/faktorcode`, nie für sich selbst) | wie Leitung | **neu:** `wechsel-*` | **kein Weg** (siehe 5.2) |
| Mitarbeiter, Schichtverantwortung, Betriebsrat | ohne Pflicht | Zugangscode: freiwillig mit dem Code; Konto: kein Weg zum freiwilligen Faktor (`faktorcode` antwortet 409, E-16 verlangt ihn nicht) | wie oben | wie oben | wie oben |

**Negativfälle in der neuen Prüfung:**

- ohne frische Bestätigung,
- falscher TOTP,
- Wiederherstellungscode statt Code aus der App,
- Passwort statt TOTP bei einem Konto mit Faktor,
- fremder Betrieb,
- Person ohne Konto,
- Rolle ohne Pflicht,
- Faktor schon aktiv,
- Leitung für eine zweite Leitung,
- Planung für die Leitung,
- alter Code nach einer Neuausstellung,
- fremdes Konto,
- entzogene Mitgliedschaft,
- ungebundener Code,
- Ersteinrichtungscode am Zugangscode-Weg (401),
- beim Gerätewechsel: ohne Code, mit Wiederherstellungscode, falsches Passwort, ohne begonnenen Wechsel, falscher Code des neuen Geräts, Frist
  abgelaufen, Konto ohne Faktor.

**Bestehende Prüfungen, grün:** `konto-faktor-pflicht`, `konto-anmeldeweg`, `zugangscode-ersteinrichtung`, `konto-testbetrieb-faktor`,
`konto-faktor-selbstbedienung`, `betreiber-zweifaktor`, `rollen-zweifaktor*`, `zweifaktor`, `wiederherstellung-neu`, `be2-a1-zweiter-faktor`,
`einladungen`, `routen-inventar`, `rechtematrix-zeilen`.

## 4. Bereitschaftsnachweis

```
node werkzeug/zweifaktor-bereitschaft.mjs --sicherung <Ordner>        # oder: --daten <Kopie> --kopie [--json]
```

- **Was es liest:** nur eine Sicherung oder eine Kopie, nie die laufende Ablage. Eingabeschutz und Abdruck sind dieselben wie bei der Erkennung
  gestrandeter Betriebe.
- **Was es ausgibt:** nur Zahlen je Rolle, keine Namen, Adressen, Codes oder Kennungen.
- **Ausgang:**
  - `0`: einschaltbar, kein Konto ohne Einrichtungsweg.
  - `2`: nicht einschaltbar.
  - `1`: Lesefehler.
- **Was „ohne Weg“ zählt:**
  - Leitungskonten ohne Faktor und ohne offenen Code. Abhilfe: Der Betreiber stellt mit `werkzeug/ersteinrichtungscode-neu.mjs` einen Code aus, mit
    Serverstopp.
  - Konten in Betrieben ohne Leitung mit Faktor. Abhilfe: Zuerst die Leitung einrichten lassen.
  - Mitgliedschaften, deren Rolle von der Personalrolle abweicht. Abhilfe: die Mitgliedschaft neu aussprechen.
- **Was nicht sperrt:** Zugangscodes ohne Faktor. Ihre Inhaber richten den Faktor beim nächsten Anmelden mit dem Code allein ein.

## 5. Ergebnis: Pflicht einschaltbar?

**Serverseitig ja. Für die Produktion heute: nein.** Das Einschalten setzt drei Dinge voraus:

1. **Oberfläche:**
   - Es fehlen der Knopf „Code für den zweiten Faktor ausstellen“ in der Einladungsverwaltung der Leitung und die Maske für den Gerätewechsel am Konto.
   - Server und API stehen. Die Oberfläche ist in diesem Zweig bewusst nicht angefasst, wegen der Hash-Pins in `v4-3b-*`. Das ist ein eigener
     Auftrag.
   - Ohne die Oberfläche kann eine Leitung ihrem Team keinen Code geben. Planungskonten wären dann faktisch ausgesperrt.
2. **Bereitschaftslauf auf einer frischen Sicherung der Produktion mit Ausgang 0.**
   - Sonst stellt der Betreiber vorher die fehlenden Leitungscodes aus.
   - Bei Ausgang 2 nicht einschalten.
3. **Bekannt und vom Schalter unabhängig (Betreiberentscheidung):**
   - Ein Konto, das Gerät **und** alle Wiederherstellungscodes verliert, hat heute keinen Weg zurück. Es gibt weder einen Online- noch einen
     Offline-Rückweg für Kontofaktoren; der Verlustweg WR-3 gilt nur für Zugangscodes.
   - Das gilt schon heute für jedes Konto mit Faktor; der Schalter vergrößert nur die Zahl der betroffenen Konten.
   - **Empfehlung:** ein Offline-Werkzeug analog `betreiber-2fa-zuruecksetzen.mjs` für Kontofaktoren. Es braucht Serverzugang, Identitätsprüfung
     außerhalb der Anwendung, das Konto-Widerrufbuch (BE-2 A1) und die neue Einrichtung mit einem Ersteinrichtungscode. Online gibt es nichts, wegen
     der Entscheidungen 8 und 9 und OPT-1-F.

**Weitere Grenzen:**

- **Pflicht ist kontoweit (OPT-4):** Jeder Ersteinrichtungscode setzt `faktorPflicht` am Konto, und ein einmal
  aktivierter Faktor bleibt Pflicht (Konto-Widerrufbuch, BE-2 A1). Ein Code aus Betrieb A macht den Faktor damit für
  dasselbe Konto auch in Betrieb B zur Pflicht (dort für Leitungs-, Planungs- und Kundenrollen; die Anmeldung verlangt
  ihn dann ohnehin bei jedem Login). Gewollt: ein Faktor je Person, nicht je Betrieb. Hinweis für die Leitung von B:
  Ein Mitglied, das in A einen Faktor eingerichtet hat, meldet sich auch in B nur mit dem Code aus der App an.

- `kunde` ist keine Mitgliedschaftsrolle. Kunden kommen nur über Zugangscodes und sind dort abgedeckt.
- Bei einem Rücksprung der Ablage lebt nach einem Gerätewechsel das alte Gerät wieder auf. Das gilt genauso für `wiederherstellung-neu`. Die Pflicht
  selbst bleibt bestehen (BE-2 A1, Konto-Widerrufbuch). Ein Restrisiko wie E7-1.

## Verlust von Gerät und Codes am Konto (Entscheidung 4, Option A, 2026-12-03)

`werkzeug/kontofaktor-uebergeben.mjs` (Server gestoppt, `--ja`): schreibt einen neuen **aktiven** Faktor mit neuer
Generation und neuen Wiederherstellungscodes, markiert `uebergeben`; alle Sitzungen enden, die Epoche steigt. Das
Konto-Widerrufbuch bleibt unberührt (BE-2 A1). Solange `uebergeben`: Anmeldung 403 `zweifaktor: "wechseln"` ohne
Sitzung, keine anderen Faktor-Aktionen außer `wechsel-beginnen`/`wechsel-bestaetigen`; der Wechsel entfernt die
Markierung. Ablauf mit Identitätsprüfung und persönlicher Übergabe: BETRIEBSHANDBUCH §5.1, INCIDENT-RUNBOOK §13.
Prüfung: `e16-zweifaktor-pflicht.test.js` „Offline-Übergabe“.

