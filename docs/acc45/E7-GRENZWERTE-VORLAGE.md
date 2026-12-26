# E-7 Kontowiederherstellung: Grenzwerte zur Entscheidung (I.12) und Sicherheitsprüfung

Stand 2026-12-03, Zweig `w6b/zweifaktor`, Basis acc45 `3d1d433b`. Grundlage ist die Betreiberentscheidung E-7 vom 2026-12-03: Nur echte
Grenzwert-Entscheidungen werden vorgelegt, jeweils mit Empfehlung. Der Schalter `CENTRIC_KONTOWIEDERHERSTELLUNG` bleibt aus. Er gilt nur bei genau `1`
(nach `trim`) und wird nur vom Betreiber gesetzt.

## 1. Vorlage: Grenzwerte, die eine Betreiberentscheidung brauchen

### G-1 Bremse des Eröffnens je Zugang (`GRENZEN.verlust`, Zähler `vl:`)

- **Jetzt:** 3 Eröffnungen je Stunde und Zugang. Danach greift eine Sperre von 1 h, die bei Wiederholung steigt, höchstens auf 24 h. Fail-closed: Fällt die
  Zählerablage aus, antwortet der Server mit 503.
- **Fundstellen:**
  - `server/lib/schutz.mjs:477`
  - `server/lib/kontowiederherstellung-zugang.mjs:207`
- **Zählweise:** Jede Eröffnung zählt, auch eine erfolgreiche. Das ist der offene Punkt „Eröffnungszähler `vl:` entlasten“ aus WR-3 (4).
- **Risiko bei zu eng:** Wer sein Gerät wirklich verloren hat, kommt nach drei gescheiterten oder abgelehnten Fällen bis zu 24 h nicht in den
  Verlustweg. Der Interimsweg bleibt offen: Die Leitung gibt einen neuen Zugangscode aus (I.10).
- **Risiko bei zu weit:** Für das Eröffnen genügt der Zugangscode allein. Wer einen fremden Code kennt, beendet bei jeder Eröffnung alle Sitzungen des
  Trägers und löst Mails oder Push-Nachrichten aus. Das ist eine Störung, kein Zugang.
- **Empfehlung: 3/h beibehalten und nach Erfolg nicht entlasten.**
  - Ein Fall dauert bis zu 24 h, deshalb braucht ein echter Träger kaum mehr als einen Fall am Tag.
  - Ein Entlasten nach Erfolg würde die Störung (Sitzungsende und Benachrichtigung) vervielfachen. Gerade sie soll die Bremse begrenzen.
  - Den offenen Punkt (4) aus WR-3 damit als „bewusst nicht entlasten“ schließen.

### G-2 Bremse je Herkunft (`vlh:`, `vfh:`, `veh:`): dieselben Zahlen wie je Zugang

- **Jetzt:** Die Werte aus G-1 gelten zusätzlich je Herkunft (Adresse aus `kennung`), also 3/h je Herkunft:
  - `vlh:`: Eröffnungen. Sie zählen immer.
  - `vfh:`: abgewiesene Freigaben und Ablehnungen. Ein Erfolg wird entlastet.
  - `veh:`: abgewiesene Einlösungen. Ein Erfolg wird entlastet.
- **Fundstellen:** `server/lib/kontowiederherstellung-zugang.mjs:207`, `:311`, `:357`.
- **Prüfung:** `e7-kontowiederherstellung-pruefung.test.js` „K4“ zeigt das: Drei Eröffnungen verschiedener Zugänge aus einer Herkunft sperren die vierte
  mit 429.
- **Risiko bei zu eng:** Hinter einer gemeinsamen Adresse sperren sich die Personen gegenseitig. Das betrifft einen Klinik- oder Heim-NAT oder ein
  gemeinsames WLAN. Gleichzeitige Verluste in einem Haus sind selten. Häufiger sind Fehleingaben in der Personalnummer bei Freigaben über `vfh:`.
- **Risiko bei zu weit:** Ein Angreifer mit mehreren erbeuteten Codes kann aus einer Herkunft viele Fälle eröffnen.
- **Empfehlung: unverändert lassen (3/h).**
  - Die Grenze je Zugang (G-1) begrenzt die Wirkung je Opfer ohnehin.
  - Für das seltene Sammelereignis gibt es den Interimsweg.
  - Nur wenn der Pilot zeigt, dass Freigaben in einem Haus an `vfh:` scheitern, die Herkunftsgrenze für `vfh:` auf 10/h heben. Das wäre eine
    eigene Art in `GRENZEN`, eine kleine Codeänderung.

### G-3 Freigabe ohne zugestellte Benachrichtigung des Trägers

Das ist kein Zahlenwert, aber eine Schwelle des Missbrauchsschutzes, die die I.12-Bremse unmittelbar ergänzt.

- **Jetzt:**
  - Kann der Träger weder per Mail noch per Push erreicht werden, wird der Fall trotzdem eröffnet.
  - Die Freigebende sieht `traegerBenachrichtigt: false` und einen Hinweis auf einen Rückruf.
  - Jedes Verfahren (`persoenlich`, `rueckruf`, `schriftlich`) bleibt zulässig.
- **Fundstellen:**
  - `server/lib/kontowiederherstellung-zugang.mjs:345`
  - `server/lib/verlustbenachrichtigung.mjs`
  - WR-3-NACHWEIS §10
- **Risiko:** Gerade Zugangscodes ohne Konto, also der Regelfall, werden nie benachrichtigt. Der Schutz hängt dann allein an der Identitätsprüfung
  durch zwei Leitungen. Eine Freigabe mit `schriftlich` ist dabei am leichtesten zu täuschen.
- **Umgesetzt (Koordination 2026-12-03, vorbehaltlich Betreiberentscheidung):** `fallFreigeben` weist `schriftlich` ab, wenn der Träger nicht benachrichtigt wurde oder der Fall keinen Vermerk trägt (fail-closed), erst nach der Identitätsbindung; HTTP 403 `verlust: "verfahren"` mit klarem Text. Prüfung: `e7-kontowiederherstellung-pruefung.test.js` „G-3“.
- **Begriff (Review W14 I-1):** „Zugestellt“ heißt hier: Der Mail-Anbieter (SMTP) oder der Push-Dienst hat die Nachricht
  **angenommen** (Versand ohne Fehler, kein Trockenlauf; vermerkt in `benachrichtigung.zugestellt`). Es heißt **nicht**, dass sie im
  Postfach oder auf dem Gerät angekommen oder gelesen ist. Oberfläche und Serverantworten sagen deshalb „vom Anbieter angenommen“.
- **Altfälle (Review W14 I-2):** Fälle, die vor G-3 eröffnet wurden, tragen kein Feld `zugestellt`. Für sie ist `schriftlich` nicht mehr
  möglich; die Leitung bekommt in der Absage (403, `altfall: true`) und im Hinweis der Freigabe einen eigenen Satz dazu. Neue Fälle tragen
  `zugestellt: []` ab der Eröffnung. Prüfung: `e7-abschluss.test.js` „I-2“, `verlustweg-oberflaeche.test.js`.
- **Empfehlung:** Ohne zugestellte Benachrichtigung nur `persoenlich` oder `rueckruf` zulassen und `schriftlich` mit 403 abweisen. Das ist eine kleine
  Codeänderung am Ende von `freigeben` (vor `fallFreigeben`), mit Test. Die Alternative ist, es beim Hinweis zu belassen.

## 2. Geprüft, keine Entscheidung nötig

| Wert | Jetzt | Fundstelle | Warum keine Vorlage |
|---|---|---|---|
| Antragsfrist | 24 h | `kontowiederherstellung.mjs:70` | Entscheidungen 1–4 (2026-11-09) |
| Abschlusstoken | 15 min, 256 bit, einmal | `kontowiederherstellung.mjs:72` | Entscheidungen 1–4; Raten durch `ve:` gebremst |
| Freigaben nötig | 2 Leitungen, frischer TOTP | `kontowiederherstellung.mjs:81`, `:83` | Vier-Augen-Vorgabe (E-7) |
| Sperre nach Ablehnung | 2 Ablehnungen verschiedener Personen, 24 h | `kontowiederherstellung.mjs:75`, `:77` | Review M2: Eine einzelne Leitung kann nicht aussperren |
| Uhrtoleranz | 5 s | `kontowiederherstellung.mjs:79` | technisch, strenger gewählt |
| Code aus der App bei Freigabe | `GRENZEN.zweifaktor` 5/300 s, derselbe Zähler wie die Anmeldung | `schutz.mjs:470`, `kontowiederherstellung-zugang.mjs:294` | W6-S1: kein zweites Ratebudget |
| Rückzug | eigener Zähler `vz:`, nach Erfolg entlastet | `kontowiederherstellung-zugang.mjs:257` | Review M1: Der Träger kann immer zurückziehen |
| neue Einrichtung nach Einlösen | 15 min | `zweifaktor.mjs:403` | gemeinsame Einrichtungsfrist; danach ist ein neuer Fall möglich |

## 3. Sicherheitsprüfung E-7

### Geprüft

**Missbrauchsschutz**

- Wiederholung:
  - Token einmal gültig, Rennen ergeben genau ein Token.
  - Fristen 24 h und 15 min, die Uhr zurückzustellen hilft nicht.
- Sperren:
  - M2 (Sperre nach zwei Ablehnungen verschiedener Personen).
  - Bremsen fail-closed.
- Bindung:
  - Personalnummer (H1).
  - Faktoralter der Freigebenden (W6-H1).
  - Schlüsselepoche.

**Trennung Kunden/Betreiber**

- Betreibercodes:
  - Jede `verlust-*`-Aktion endet mit 403 `gesperrt`, auch bei eingeschaltetem Schalter.
  - Kein Fall entsteht, keine Mail geht hinaus.
- Freigebende:
  - Betreibereinträge zählen nie als Freigebende (`kontowiederherstellung-zugang.mjs:120`).
- Konten mit E-Mail und Passwort:
  - Sie haben keinen Verlustweg; `KONTO_FAKTOR_AKTIONEN` enthält kein `verlust-*`.
  - Der Betreiber-Faktor ist über diesen Weg nicht erreichbar. Sein Rückweg bleibt offline (`werkzeug/betreiber-2fa-zuruecksetzen.mjs`).

**SMTP**

- Mail nur an die bestätigte Adresse eines aktiven Kontos mit aktiver Mitgliedschaft derselben Person im selben Mandanten und Betrieb, nie an
  `person.email`.
- Ohne Link, Token oder Code.
- Fällt der Versand aus (Fehlermeldung oder Ausnahme), läuft der Fall unverändert weiter: Antwort 200, Rückzug möglich, Protokoll ohne Code und Adresse.

### Befunde

| Nr | Schwere | Befund | Stelle | Vorschlag |
|---|---|---|---|---|
| E7-1 | Mittel (bekannt, erkannt) | Spielt jemand die Ablage nach einem eingelösten Fall zurück, lebt der ersetzte Faktor eines Zugangscodes wieder auf. Erkannt wird das über das Verlustbuch außerhalb der Ablage (Betriebsauflage O1, `server/lib/verlustbuch.mjs`: Warnung beim Start, `werkzeug/verlustfaelle-pruefen.mjs`); zurückgesetzt wird nichts automatisch. | WR-3-NACHWEIS §9, RESTORE-ANLEITUNG §3 | Verfahren nach RESTORE-ANLEITUNG; als Restrisiko hingenommen (Koordination 2026-12-03) |
| E7-2 | Niedrig (Entwurf) | Wer nur den Zugangscode kennt, kann Fälle eröffnen. Das beendet Sitzungen und benachrichtigt den Träger, gebremst durch G-1. Die Anmeldung mit TOTP zieht den Fall zurück. | `kontowiederherstellung-zugang.mjs:206` | keiner; Code ersetzen (Interimsweg) |
| E7-3 | Niedrig | Ohne zustellbaren Kanal ist der Schutz allein organisatorisch. | `kontowiederherstellung-zugang.mjs:345` | G-3 |
| E7-4 | Hinweis (Verfahren) | Eine Person ohne Personalnummer im Bestand ist nie freigebbar (fail-closed). Dann bleibt nur der Interimsweg. | `kontowiederherstellung-zugang.mjs:152` | Verfahrensvorgabe ins Betriebshandbuch (WR-3 offene Punkte 1 und 2) |

Keinen Befund gab es zu: Mandantentrennung der Kanäle, Betreiberbypass, Orakel über Antworten (byte-gleiche Absagen), Geheimnissen im Protokoll.

### Negativfälle und Prüfungen

- **Neu:** `pruefungen/e7-kontowiederherstellung-pruefung.test.js`, 8 Tests:
  - **K1:** keine Mail an unbestätigte Adresse, eingeladene Mitgliedschaft, anderen Mandanten oder Betrieb, gesperrtes Konto.
  - **K2:** SMTP meldet Fehler oder wirft.
  - **K3:** Konto ohne Verlustweg; Betreibercode mit Schalter 403, keine Mail.
  - **K4:** Bremse je Herkunft.
  - **K5:** Schalterwerte.
- **Bestehend, grün** (65 Tests, 2026-12-03):
  - `kontowiederherstellung-kern`
  - `-http`: Ablauf, Fristen, Rennen, Mandant, Selbstfreigabe, Schalter aus, Betreibercode, Epoche, Bremse, M1, H1, M2, L1
  - `-angriffe`: S1, S2
  - `-benachrichtigung`: I.11, W6-H1
  - `mail-ablaeufe-smtp-w5`: „Verlust gemeldet“ und „Faktor ersetzt“ über SMTP

## 4. Vor dem Einschalten (`CENTRIC_KONTOWIEDERHERSTELLUNG=1`)

1. Entscheidungen G-1 bis G-3 treffen.
2. E7-1 annehmen oder beheben lassen.
3. Verfahrensvorgabe zur Personalnummer ins Betriebshandbuch: Die Leitung schlägt sie selbst nach und lässt sie sich nie nennen.
4. Den SMTP-Versand in der Produktion einmal mit einem synthetischen Fall prüfen: Eröffnen, Mail prüfen, Zurückziehen.
