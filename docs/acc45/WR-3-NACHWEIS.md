# WR-3 – Kontowiederherstellung, Verlust-Schnittstelle: Nachweis

Stand 2026-11-10 · Branch `sicherheit/wr-3` · Basis `origin/integration/release-v4` @ `c8c643fd`.
Vorgaben: `work-packages.json` (WR-3; Entscheidungen 1 bis 4 vom 2026-11-09), `ENTSCHEIDUNGSREGISTER.md` B-03/B-04,
`KONTO-WIEDERHERSTELLUNG.md` Abschnitte D, E, J (liegt auf `acc45/konto/entscheidung`, nicht in der Basis).
Bindend (Betreiber): OPT-1-F Option A bleibt; kein E-Mail-Weg; keine Betreiber-Freischaltung als Anmeldeweg; ein
Code oder Token allein ergibt nie eine Sitzung.

## 1. Umfang

| Datei | Inhalt |
|---|---|
| `server/lib/kontowiederherstellung.mjs` (neu) | Freigabemechanik ohne HTTP: Fall, Zustände, Fristen, Regeln an Freigebende, Token, Sperre je Träger, Schlüsselepoche. Für OPT-2 und das Offline-Werkzeug (WR-4) wiederverwendbar. |
| `server/lib/kontowiederherstellung-zugang.mjs` (neu) | Zugangscode-Weg: `zweifaktorAktion` `verlust-melden`, `verlust-zurueckziehen`, `verlust-freigeben`, `verlust-ablehnen`, `verlust-einloesen` auf `/api/anmelden`; Bremsen, Antworten ohne Auskunft, Protokoll. Schalter `CENTRIC_KONTOWIEDERHERSTELLUNG=1`. |
| `server/lib/zweifaktor.mjs` | `faktorEpoche` (gemeinsame Epochenquelle), `zweifaktorStand` + `ausVerlust`/`faktorKennung`, `zweifaktorNachVerlustNeu` (Faktor in einem Schreibvorgang durch eine ausstehende Einrichtung ersetzen), `zweifaktorBeginnen` überschreibt eine Einrichtung aus einem Verlustfall nie. |
| `server/lib/betreiber-zweifaktor.mjs` | Verteilung der Aktionen; laufender Fall sperrt Abschalten und Neugenerierung, Wiederherstellungscode wird abgewiesen (nicht verbraucht), Anmeldung mit TOTP zieht den Fall zurück; Einrichtung aus einem Verlustfall steht unter Pflicht. |
| `server/funktionen/daten.mjs` | übergibt Raum, Mandant, Person, wirksame Rolle, Bestand an den Weg (aus der Ablage, nie aus der Anfrage). |
| `server/lib/schutz.mjs` | `GRENZEN.verlust` (3/h, Sperre steigend bis 24 h, fail-closed). |
| `server/lib/rechte.mjs` | `einheitAm` exportiert (unverändert). |

Kein neuer Endpunkt, keine neue Route, keine neue Rolle, kein neues Zugriffsrecht außer der Freigabe durch Leitung.

## 2. Ablauf

1. Träger (Zugangscode Leitung/Planung/Kunde mit aktivem Faktor und Personenbezug): `verlust-melden` → Fall `F-…`
   (80 bit), alle Sitzungen des Zugangs enden; Antrag 24 h.
2. Zwei Leitungen desselben Raums, Mandanten und Betriebs: `verlust-freigeben` mit eigenem Zugangscode, frischem TOTP
   (nur sechs Ziffern; Schritt wird verbraucht), Verfahren der Identitätsprüfung (`persoenlich`, `rueckruf`,
   `schriftlich`; optional Aktenzeichen) und der **Personalnummer der geprüften Person** (H1, Review #191). Sie wird
   unter der Sperre gegen die Person des Falls im gespeicherten Bestand geprüft (zeitkonstant); passt sie nicht oder
   fehlt im Bestand eine Personalnummer: dasselbe „nein" wie bei einem unbekannten Fall. Erst nach Erfolg nennt die
   Antwort, wessen Fall es ist (Vor-/Nachname, Einheit). Die zweite Freigabe liefert das Abschlusstoken genau einmal (256 bit, nur
   SHA-256 gespeichert, gebunden an Fall, Träger, Faktorzustand), 15 min, nie über die 24 h hinaus.
3. Träger: `verlust-einloesen` → Fall unter der Sperre „eingeloest" geschrieben, dann Sitzungen beendet und der Faktor
   in einem Schreibvorgang durch eine neue **ausstehende** Einrichtung ersetzt (Geheimnis einmal). Keine Sitzung.
4. `bestaetigen` mit dem ersten Code → neue Wiederherstellungscodes; danach die gewöhnliche Anmeldung.

## 3. Akzeptanz und Prüfungen (rot vor grün)

Rot auf der Basis: `server/` ohne die Änderungen (git stash), beide Dateien ausgeführt — Kern-Datei lädt nicht
(Modul fehlt, 25 Tests), HTTP-Datei 12 von 12 rot (jede Verlust-Aktion 400 „Unbekannte Aktion").

| Akzeptanz | Prüfung |
|---|---|
| Antrag höchstens 24 h | Kern „Antrag: knapp vor 24 h …", „Token endet spätestens mit dem Antrag"; HTTP „Antrag nach 24 h abgelaufen …" |
| Token 15 min | Kern „Token: knapp vor 15 min einlösbar, ab 15 min nicht"; HTTP dito (knapp davor 200, ab Frist 401) |
| frischer TOTP je Freigabe | HTTP „wiederholter Code, veralteter Code und Wiederherstellungscode werden abgewiesen" |
| nur Leitung im selben Mandanten | Kern „nur Leitung im selben Raum, Mandanten und Betrieb"; HTTP „nur Leitung desselben Mandanten …" (X1 anderer Mandant, Y1 anderer Raum, Planung, Mitarbeiter, Leitung ohne Person, Code Leitung/Person Mitarbeiter) |
| keine Selbstfreigabe | Kern „keine Selbstfreigabe …"; HTTP T4 selbst, „zweites Konto derselben Person (T1/TB)" |
| Einheitszugehörigkeit | Kern „zweite Freigabe: … nicht dieselbe Einheit" (betriebsweit zählt nicht); HTTP L3 (e1 wie L1) |
| Mandantentrennung / keine Auskunft | Kern „Fremder Mandant: dieselbe Auskunft wie unbekannt"; HTTP Antworten byte-gleich (unbekannt, fremd, unzulässig; Token abgelaufen/kein Fall/falsch) |
| Gleichzeitigkeit | Kern „rennende Freigaben", „doppeltes Einlösen", „gleichzeitiges Eröffnen"; HTTP „zwei rennende zweite Freigaben …" |
| Fehler fail-closed | Kern „Schreibfehler bei der zweiten Freigabe", „Schreibfehler beim Einlösen", „scheitert die Wirkung …", „anderer Faktorzustand oder Schreibfehler: der aktive Faktor bleibt" |
| Sicherungsstände | Kern „zurückgespielte Ablage belebt weder …", „abgelaufen bleibt abgelaufen", „Epoche nicht feststellbar"; HTTP „Token aus einer anderen Epoche …" |
| Token/Code allein keine Sitzung | HTTP Ablauf: nach Einlösen Anmeldung ohne Code 403, `beginnen` 409, alter TOTP keine Sitzung |
| Bremse | HTTP „Bremse je Zugang (GRENZEN.verlust)" |
| gesperrt ausgeliefert | HTTP „ohne Schalter … jede Verlust-Aktion 403" |
| Protokoll ohne Geheimnisse | HTTP „Protokoll ohne Token, Geheimnis oder Codes" |
| H1 Bindung an die Träger-Identität | Kern „H1: ohne passende Träger-Identität …"; HTTP „H1: Wer den Zugangscode des Opfers kennt …" |
| M1 getrennte Zähler, Sitzungen erst nach Eröffnung | HTTP „M1: Eröffnen und Rückzug haben getrennte Zähler"; „verlust-ablehnen …" (gesperrter Aufruf beendet keine Sitzung) |
| M2 Sperre erst nach zwei Personen | Kern „Ablehnung beendet den Fall; Sperre erst nach zwei …"; HTTP „verlust-ablehnen …" |
| L1 jetzige Einheiten, Betriebsdatum | Kern „L1: … JETZIGEN Einheiten"; HTTP „L1: Einheit am Betriebsdatum (Europe/Berlin)" |
| L2 ungewisse Wirkung | Kern „L2: wirft die Wirkung …" |
| Abschalten gesperrt, Wiederherstellungscode nicht verbraucht | HTTP Ablauf (Abschalten 409) und „frischer TOTP …" (Code danach noch gültig) |

Nachtrag Review #191: Rot auf 0e8b26de (`server/` des Vorstands, neue Prüfungen): siehe Abschnitt 7.

## 4. Entscheidungen, wo die Vorgaben schweigen (jeweils die strengere Wahl)

1. **Gesperrt ausgeliefert** (`CENTRIC_KONTOWIEDERHERSTELLUNG=1`, Vorgabe aus): J sagt „produktive Aktivierung bleibt
   eine eigene Freigabe". Die Benachrichtigung (I.11) ist seit W6c gebaut (Abschnitt 10); der Schalter bleibt aus.
2. **Träger braucht Personenbezug**: ohne Person ist „keine Selbstfreigabe über ein zweites Konto" nicht prüfbar.
3. **Antragsteller = Träger**; ein stellvertretender Antrag (I.2) ist nicht gebaut.
4. **Verfahren der Identitätsprüfung bei jeder Freigabe Pflicht** (nicht nur bei der zweiten); kein Freitext,
   Aktenzeichen nur `[A-Za-z0-9._/-]{1,40}`.
5. **Einheitsregel** zwischen den beiden Freigebenden, über Code-Einheit und Einheit der Person am Betriebsdatum
   (Europe/Berlin, `heuteBerlin`); bei der zweiten Freigabe mit den JETZIGEN Einheiten beider (L1). „ALLE"/leer zählt
   nicht. Keine Regel zwischen Freigebenden und Träger (nicht vorgegeben).
6. **Sperre nach Ablehnung** (M2): Jede Ablehnung beendet ihren Fall (J.3) und wird protokolliert (Fall, pseudonyme
   Kennung, Grund). Einen neuen Fall sperrt erst die zweite Ablehnung durch eine **andere Person** innerhalb von 24 h
   (Sperre bis 24 h nach der älteren); eine einzelne Leitung kann den Träger so nicht wiederholt aussperren, zwei
   unabhängige Leitungen schon. Daneben bleibt die Bremse `GRENZEN.verlust` auf dem Eröffnen.
6a. **Zähler** (M1): Eröffnen (`vl:`) und Rückzug (`vz:`) zählen getrennt; der Rückzug wird nach Erfolg entlastet.
   Sitzungen enden erst, wenn der Fall wirklich eröffnet ist; gelingt das Beenden nicht vollständig, wird der Fall
   zurückgezogen (503).
6b. **Bindung an die Person** (H1): Personalnummer des Trägers als Pflichtangabe jeder Freigabe und Ablehnung; ohne
   Personalnummer im Bestand ist der Fall nicht freigebbar (fail-closed).
7. **Bei laufendem Fall** wird ein Wiederherstellungscode beim Anmelden abgewiesen, nicht verbraucht; nur TOTP zieht
   den Fall zurück (E nennt nur TOTP).
8. **Uhr zurückgestellt** um mehr als 5 s hinter einen gespeicherten Beginn: Fall/Token gilt als abgelaufen.
9. **Freigebende**: nur Zugangscodes mit aktivem Faktor; Konten (E-Mail/Passwort, auch mit Kontofaktor aus OPT-1-F)
   sind in WR-3 nicht freigabeberechtigt (J.2e: bis WR-9). Für OPT-2 ist dafür ein zweiter Aufrufer der Bibliothek nötig.
10. **Wirkung gescheitert** nach dem Verbrauch des Tokens: Token bleibt verbraucht, neuer Fall nötig. Meldet die Wirkung
    selbst ein Nein, ist der Faktor unverändert; wirft sie (Schreibfehler), ist ungewiss, ob die neue Einrichtung schon
    steht (Fall `wirkung: "ungewiss"`, Antwort `verlust: "ungewiss"`, L2). Ihr Geheimnis wurde dann nie ausgegeben; sie
    läuft nach 15 min ab, danach ist ein neuer Fall möglich.
11. **Kein Betreiberprozess** (J.5/D8): Betreibercodes 403; das Kennzeichen „betreiberprozess" (Zählen geeigneter
    Leitungen) ist nicht gebaut — es öffnete ohnehin keinen Weg.

## 5. Offene Betreiberentscheidungen

- Freischaltung `CENTRIC_KONTOWIEDERHERSTELLUNG=1` (nach WR-5/WR-7; technische Voraussetzungen I.11 und W6-H1 seit W6c
  gebaut, Abschnitt 10).
- I.2 stellvertretender Antrag; I.3 Inhalt der Revision (Aktenzeichen Pflicht?); I.10 Interimsweg „neuer
  Zugangscode" umgeht Vier-Augen weiterhin; J.5 Betreiberprozess.
- Grenzwerte `GRENZEN.verlust` (I.12) bestätigen.

Nachtrag 12.12.2026 (I.10): Die neue Einladung nach einem früheren Zugang mit zweitem Faktor braucht jetzt die
Zustimmung einer weiteren Leitung, sofern es eine gibt (BETRIEBSHANDBUCH, `CENTRIC_ZUGANG_ZWEITE_LEITUNG`).

## 6. Restrisiken

- **Gestohlener Zugangscode + Token ergibt einen neuen Faktor.** Das Einlösen verlangt nur den ersten Faktor und das
  Token; wer beides hat, richtet sein Gerät ein. Was die Bindung (H1) davon abfängt: Ein Angreifer, der nur den
  Zugangscode des Opfers kennt, einen Fall eröffnet und sich selbst bei zwei Leitungen ausweist, bekommt kein Token —
  die Leitungen geben die Personalnummer der GEPRÜFTEN Person ein (aus ihren eigenen Unterlagen), und die passt nicht
  zur Person des Falls. Nicht abgefangen: Die Leitungen übernehmen die Personalnummer ungeprüft vom Anwesenden, oder
  der Angreifer täuscht die Identitätsprüfung selbst (Ausweis, Rückruf); oder das Token wird nach der Ausgabe an den
  echten Träger abgefangen. Gegenmittel organisatorisch: Personalnummer aus der Personalakte, Übergabe nur persönlich
  oder per Rückruf an die hinterlegte Nummer (J.4), Benachrichtigung des Trägers (I.11, seit W6c; Abschnitt 10).
- Sperren wirken im Prozess (Grenze H1 wie `zweifaktor.mjs`): genau ein Prozess je Ablage vorausgesetzt.
- Wer den Zugangscode des Trägers kennt, kann einen Fall eröffnen (Sitzungen enden) oder zurückziehen — Störung, kein
  Zugang; die Anmeldung mit TOTP zieht einen fremd eröffneten Fall zurück.
- Ohne Epochenbindung (`NODE_ENV=development/test`) schützt nur die absolute Frist vor zurückgespielten Ständen.
- Wer Serverzugang mit Pfeffer hat, ist nicht Gegenstand (WR-4).

## 7. Schalter wieder ausschalten (L4)

Wird `CENTRIC_KONTOWIEDERHERSTELLUNG` bei laufenden Fällen ausgeschaltet, antworten alle `verlust-*`-Aktionen 403.
Laufende Fälle bleiben bestehen und laufen nach 24 h ab; bis dahin gelten für den Zugang weiter: kein Abschalten,
keine Neugenerierung, Wiederherstellungscode abgewiesen; die Anmeldung mit Code aus der App zieht den Fall zurück.
Eine schon eingelöste, ausstehende Einrichtung lässt sich weiter mit `bestaetigen` abschließen; läuft sie ab, gibt
es mit ausgeschaltetem Schalter keinen Netzweg mehr (`beginnen` bleibt verweigert). Rückweg dann: neuer Zugangscode
durch Leitung oder Betreiber (Interimsweg, I.10; der alte wird gesperrt). Ein Offline-Werkzeug für Rollencodes gibt
es nicht (`werkzeug/betreiber-2fa-zuruecksetzen.mjs` gilt nur für Betreibercodes; Erweiterung ist WR-4).

## 8. Rot vor grün, Nachtrag Review #191

Neue und geänderte Prüfungen gegen `server/` auf 0e8b26de (git stash): 11 rot, 34 grün — Kern: H1, M2, L1, L2;
HTTP: Ablauf (Anzeige des Trägers), Protokoll, TB-Selbstfreigabe (Grund), M1, H1, Ablehnen/M2, L1. Mit den
Änderungen: Kern 28/28, HTTP 17/17.

## 9. Unabhängige Sicherheitsprüfung W6 (2026-12-03)

Angriffsprüfungen: `pruefungen/kontowiederherstellung-angriffe.test.js` (rot vor der Reparatur 3/3, danach grün).

- **S1 (Mittel, behoben):** `verlust-freigeben` zählte Fehlversuche mit dem Code aus der App an einem eigenen Zähler je
  Code (`vf:`), getrennt von der Anmeldung (`r:`) — doppeltes Ratebudget je Faktor, und die Freigabe ist ein Orakel
  (falsch 401, richtig 403). Jetzt derselbe Zähler je Faktor und Herkunft wie bei der Anmeldung (`zfKennungen`).
- **S2 (Niedrig, behoben):** Anmeldung mit dem alten Code aus der App rennt gegen `verlust-einloesen`: Fand der Rückzug
  keinen laufenden Fall mehr (eben eingelöst), entstand trotzdem eine Sitzung mit dem ersetzten Faktor. Jetzt nur mit
  unverändertem, aktivem Faktor (`faktorKennung`), sonst 401.
- **Offen (Mittel, nicht behoben, Entwurfsfrage):** Ein Rücksprung der Ablage nach einem eingelösten Fall belebt den
  ersetzten Faktor (Geheimnis des verlorenen Geräts) wieder — TOTP hängt nicht an der Schlüsselepoche, und das
  Konto-Widerrufbuch (BE-2) deckt nur Konto-Faktoren, keine Faktoren von Zugangscodes. Gegenmittel braucht einen
  Eintrag außerhalb der Ablage (WR-4/BE-2-Erweiterung).
  *Nachtrag W18 (2026-12-03): seit E7-1 (Ablösebuch, W11/W13/W14) behoben; siehe Abschnitt 11.*

## 10. Freigabevoraussetzungen W6c (2026-12-03): I.11 Benachrichtigung, W6-H1 Faktoralter

Prüfungen: `pruefungen/kontowiederherstellung-benachrichtigung.test.js` (HTTP, rot vor der Änderung 6/6), Kern
„W6-H1 …" in `kontowiederherstellung-kern.test.js`, Wächter in `mailbestaetigung.test.js`, Anzeige in
`verlustweg-oberflaeche.test.js`. Der Schalter bleibt aus.

**W6-H1 (behoben): nur Faktoren, die vor der Eröffnung aktiviert wurden.** Wer den Zugangscode einer Leitung kennt
(nicht ihr Gerät) und diese noch keinen Faktor hat, richtete bisher „ihren" Faktor selbst ein und gab frei. Jetzt:
`zweifaktorStand().aktiviertMs`; eine Freigabe zählt nur, wenn der Faktor der Freigebenden STRENG vor `eroeffnetMs`
aktiviert wurde (sonst `faktor-nach-eroeffnung`, nach außen das gewöhnliche 403 „nein", im Protokoll mit Grund). Die
Zeit steht in der Freigabe; bei der zweiten Freigabe wird die erste erneut geprüft — meldet die Prüfung einen danach
neu eingerichteten Faktor, verfällt sie (kein Token). Unbekannte Zeit (Faktor ohne `aktiviert`, gespeicherte Freigabe
von vor W6c) zählt nicht (fail-closed). Ablehnen bleibt ohne diese Regel: Eine Ablehnung beendet nur den Fall
(Sperre erst nach zwei Ablehnungen verschiedener Personen, M2) und öffnet keinen Zugang.

**I.11 (gebaut): Benachrichtigung des Trägers bei Eröffnung und Einlösung** (`server/lib/verlustbenachrichtigung.mjs`).
Kanäle: Mail an die bestätigte Adresse jedes aktiven Kontos mit aktiver Mitgliedschaft für dieselbe Person im selben
Raum/Mandanten/Betrieb (nicht im Konto-Widerrufbuch; nicht prüfbar = kein Kanal) und Push an die Anmeldung der Person
(Dringlichkeit hoch). Nie `person.email` aus dem Bestand (Wächter). Inhalt: was geschah, Fallnummer, Handlungsanweisung
(„warst du es nicht: mit Code aus der App anmelden — das zieht den Fall zurück — und die Organisationsleitung
informieren, damit sie ablehnt und den Zugangscode ersetzt"); kein Link, kein Token, kein Code, kein Geheimnis. Versand
nach der Antwort (`imHintergrund`, Herunterfahren wartet). Die Kanäle stehen im Fall (`benachrichtigung.eroeffnet`).

**Fail-closed-Entscheidung: Eröffnung auch ohne zustellbare Benachrichtigung.** Begründung: (1) Zugangscodes haben
meist weder Konto noch Push — eine Pflicht sperrte den Verlustweg für die Mehrheit und ließe nur den Interimsweg
(I.10, ohne Vier-Augen) übrig, also den schwächeren Weg. (2) Die Eröffnung selbst gewährt nichts: Sie beendet
Sitzungen (Störung, das bestand schon vorher), Zugang entsteht erst nach zwei unabhängigen Freigaben mit Personalnummer
(H1 Review #191) und frischem Code. (3) Der Ausgleich liegt dort, wo der Schaden verhindert werden kann: Jede Freigabe
meldet `traegerBenachrichtigt: false`, die Oberfläche zeigt der Leitung einen Hinweis (Rückruf an die hinterlegte
Nummer), das Protokoll vermerkt „ohne Benachrichtigung (kein Kanal)". Nicht lesbare Push-Anmeldung: 503, kein Fall.
Wer es strenger will, kann die Freigabe ohne Benachrichtigung zusätzlich an `verfahren: "rueckruf"` binden — das ist
eine Betreiberentscheidung, hier nicht getroffen.

Restrisiken: Ein Angreifer mit Zugang zur Kontoadresse des Trägers sieht die Fallnummer (wirkungslos ohne Zugangscode
einer Leitung, frischen Code und Personalnummer). Mail/Push sind best effort (`sendeMail` wirft nie; ein Ausfall des
Anbieters fällt nicht auf den Fall zurück). Die Mitgliedschaftsliste liest `accounts.mjs` nachsichtig — ein Lesefehler
ergibt „kein Kanal", den die Freigebenden dann sehen.

**Offene Grenzwerte, hier ausdrücklich nicht entschieden:** I.12 (`GRENZEN.verlust`, Bremse des Eröffnens — bestimmt
auch, wie oft ein Fremder Benachrichtigungen auslösen kann), I.2 (stellvertretender Antrag; heute nur der Träger
selbst), I.3 (Inhalt der Revision, z. B. Aktenzeichen als Pflicht).

## 11. Stand der Sperrgründe Z10 (W18, 2026-12-03)

Geprüft gegen `origin/acc45/steuerung-archiv` (2475ab55). Die in `CENTRIC-STAND.md` Zeile 20 genannten Gründe:

| Punkt | Stand | Beleg |
|---|---|---|
| I.11 Trägerbenachrichtigung | gebaut | 375101db (Abschnitt 10), `kontowiederherstellung-benachrichtigung.test.js`; G-3 (schriftlich ohne zugestellte Benachrichtigung 403) 592259c3/68789023, `e7-abschluss.test.js` |
| H1 Bindung an die Person (Review #191) | gebaut | 8a825974; W6-H1 (nur Faktoren vor der Eröffnung) 375101db |
| O1 Rücksprung belebt ersetzten Faktor | gebaut (E7-1) | Ablösebuch unter `CENTRIC_ZUSTAND`: 68789023, fe3b71d5, 28f2ef38, 88ed89b0, ef972fc5. Neu (W18): `e7-abschluss.test.js` „O1: sichern → Verlustfall einlösen → …“ — Sicherung vor dem Fall, Rücksprung nach dem Einlösen; ohne den Eintrag beim Einlösen fällt nur diese Prüfung |
| WR-4 Zweitfreigabe für `werkzeug/betreiber-2fa-zuruecksetzen.mjs` | entschieden (03.12. abends): kein Blocker für Z10 | Abschnitt 12 |

Hinweis zur Freischaltung: Das Ablösebuch wird immer beschrieben, **geprüft** aber nur mit `CENTRIC_ABLOESEBUCH=true`
(dunkel ausgeliefert). Ohne diesen Schalter ist O1 nur erkannt (Verlustbuch, Warnung beim Start), nicht verhindert;
E7-1 (Restrisiko nicht akzeptiert) verlangt daher `CENTRIC_ABLOESEBUCH=true` zusammen mit `CENTRIC_KONTOWIEDERHERSTELLUNG=1`.
WR-4 betrifft nur Betreibercodes; der Verlustweg schließt Betreibercodes aus (K3, E7-W „Kunden- und Betreiberzugänge
getrennt“). Ob WR-4 für Z10 Voraussetzung bleibt, ist ebenfalls zu entscheiden.

## 12. Z10-Nachweis nach Betreiberentscheidung WR-4/E-8 (W27, 2026-12-03)

Entscheidung (ENTSCHEIDUNG-BETREIBER-2026-12-03.md, Nachtrag abends): WR-4 blockiert Z10 nicht, wenn Betreiberzugänge
nachweislich ausgeschlossen sind und alle übrigen Sicherheitsbedingungen einschließlich des wirksamen Ablösebuchs gelten.
Z10 ist der Verlustweg für Zugangscodes (Leitung, Planung, Kunde) über `/api/anmelden`, Schalter
`CENTRIC_KONTOWIEDERHERSTELLUNG=1`. Geprüft gegen den echten Handler, Ablösebuch wie im Betrieb wirksam
(`pruefungen/hilfen/abloesebuch-wirksam.mjs`). Test: `pruefungen/z10-nachweis.test.js`
(in `pruefung:kontowiederherstellung-verlust`).

| Bedingung | Test (z10-nachweis) | Ergebnis |
|---|---|---|
| (a) Betreibercode: alle fünf Verlust-Aktionen gesperrt, auch mit gültigem Token eines Leitungsfalls und für ein Betreiberkonto mit Mandantenbezug | „jede Verlust-Aktion mit Betreibercode …“, „Betreiber kann einen Fall weder freigeben noch …“ | grün: 403 `gesperrt`, Antwort mit und ohne Z10 byte-gleich, kein Fall, Betreiberfaktor unverändert, Token bleibt beim Träger |
| (a) Z10 öffnet keinen weiteren Betreiberweg (Einrichten, Stand, neue Codes; Offline-Rücksetzen unberührt) | „Z10 ändert die übrigen Betreiberwege nicht“, „Quelltext: nur der Verlustweg liest den Z10-Schalter“ | grün: Antworten mit und ohne Z10 gleich; Schalter nur in `kontowiederherstellung-zugang.mjs` (und Standanzeige `/einrichten`), erreichbar nur aus der Rollen-Anmeldung; Betreiberprüfung vor dem Schalter |
| (b) Z10 an, `CENTRIC_ABLOESEBUCH` fehlt oder nicht genau `true` | „CENTRIC_ABLOESEBUCH fehlt …“, „Schalterlogik“ | **war rot (Fall eröffnet, Sitzungen beendet)**, nach Fix grün: 403 `gesperrt`, kein Fall |
| (b) Z10 an, Ablösebuch nicht gebunden (z. B. `NODE_ENV=development`) | „… das Buch ist nicht gebunden“ | **war rot**, nach Fix grün: 403 |
| (b) Z10 an, Ablösebuch nicht prüfbar (Sicherungsstatus fehlt, Siegel gebrochen) | „Buch nicht prüfbar …“, „Unveränderlich …“ | **war rot (Fall eröffnet trotz 503 bei der Anmeldung)**, nach Fix grün: 503, kein Fall, keine Sitzung beendet |
| (c) Eintrag beim Einlösen, HMAC-Kennungen, Siegel; Rücksprung der Ablage belebt den ersetzten Faktor nicht | „Einlösen trägt den ersetzten Faktor ein …“ | grün |
| (c) Keine Geheimnisse im Buch (Geheimnisse alt/neu, Token, Wiederherstellungscodes, Zugangscodes, Pfeffer, Personalnummer, Name, Fallkennung) | ebenda | grün |
| (c) Unveränderlich: entfernter Eintrag ohne neues Siegel | „Unveränderlich …“ | grün: Anmeldung und Verlustweg 503 (fail-closed), nach Wiederherstellen des Buchs wieder 200 |
| Low-1 (Opus-Review): `/einrichten` meldet Z10 nur bereit, wenn der Weg offen ist | „Low-1 …: /einrichten zeigt Z10 nur als bereit …“ | **war rot (bereit trotz ungebundenem Buch)**, nach Fix grün: dieselbe Prüfung `abloesebuchWirksam`, Warnung „nicht gebunden“ bzw. „nicht prüfbar“ |
| (d) Leitungen anderer Mandanten (selber Raum) und anderer Räume: Freigabe, Ablehnung, Einlösen | „Leitungen anderer Mandanten und Räume …“ | grün: dieselbe Absage wie ein unbekannter Fall (byte-gleich), keine Trägerdaten, Token nur für den Träger |

**Fix (nur fail-closed):** `verlustwegAn` verlangt zusätzlich `CENTRIC_ABLOESEBUCH=true`; `verlustAktion` prüft vor jeder
Wirkung `abloesebuchWirksam` (zweifaktor.mjs): nicht gebunden → 403, nicht prüfbar → 503. `/einrichten` meldet
Z10 nur mit wirksamem Ablösebuch (dieselbe Prüfung) als betriebsbereit und warnt sonst. Bestehende Z10-Prüfungen stellen das Ablösebuch jetzt wie im
Betrieb her (Vorbedingung, keine Assertion gelockert); K5 prüft zusätzlich „ohne Ablösebuch: aus“.

**Einschaltbereit nach Code und Tests: ja**, mit diesem Stand (nicht mit älteren Bildern) und den Betriebsschritten unten.
Offen und unabhängig davon: E7-W (Einzelleitungsverfahren, verifizierter Rückruf) ist nicht Teil von Z10.

Betriebsschritte für den Koordinator (nur Liste; Schalter nicht umgestellt):
- Volllauf; Stand mit diesem Fix ausliefern, bevor ein Schalter gesetzt wird.
- Sicherung vor der Umstellung; Rückweg: `CENTRIC_KONTOWIEDERHERSTELLUNG` entfernen und Container neu erzeugen.
- `CENTRIC_WIDERRUFBUCH_SICHERUNG_STATUS` setzen; der Sicherungsjob muss einmal gelaufen sein und `widerrufbuch-letzte/` abgelegt haben.
- `CENTRIC_ABLOESEBUCH=true` setzen, Container neu erzeugen; `/gesund` ohne „kritisch“ beim Widerrufbuch; Betreiber-Anmeldung mit zweitem Faktor prüfen.
- `NODE_ENV=production` im Container bestätigen (sonst ist das Buch nicht gebunden und Z10 bleibt zu).
- Mailweg betriebsbereit (`/einrichten`: `betriebsbereit.mailweg`).
- Danach `CENTRIC_KONTOWIEDERHERSTELLUNG=1`, Container neu erzeugen; `/einrichten`: `betriebsbereit.kontowiederherstellung: true`, keine Z10-Warnung.
- Live-Probe mit synthetischem Prüfbetrieb: Verlust melden und zurückziehen; Betreibercode `verlust-melden` → 403.

## 13. E7-W nach Betreiberentscheidung 04.12.2026 Nr. 1 (W46, 2026-12-04)

Branch `w46/e7w-rueckruf` (Basis `origin/acc45/steuerung-archiv`, `w20/e7w-rueckruf` zusammengeführt). Dunkel:
`CENTRIC_KONTOWIEDERHERSTELLUNG_VERTRETUNG` und `CENTRIC_KONTOWIEDERHERSTELLUNG` bleiben aus. Einzelheiten, Abgleich und
Begründung der Karenz: `E7-W-EINE-LEITUNG-ENTWURF.md`, Abschnitt „Ausrichtung auf … Nr. 1“.

- Den verifizierten Rückruf vermerkt nur der einzige Betreiberzugang mit frischem Code aus der App; eine andere Leitung
  desselben Betriebs zeichnet gegen. Ohne beides zählt keine Vertretung, also bleibt der Fall gesperrt.
- Rückrufwege: Betreiber hinterlegt, Leitung bestätigt, geeignet erst 7 Tage danach (Karenz).
- Kein zweiter Betreiberzugang: Bei mehr als einem nutzbaren Betreibercode vermerkt niemand (409); Vermerke mit zwei
  Betreiber-Kennungen oder ohne Betreiber wirken nie.
- Z10 bleibt maßgeblich: ohne wirksames Ablösebuch sind auch die Vertretungswege zu (404, nicht prüfbar 503).
- Tests: `pruefungen/e7w-nr1-rueckruf.test.js` (rot vor grün 12/12), Ergänzungen in `e7w-vertretung-benennung.test.js`.
  Die w20-Prüfungen laufen unverändert in ihren Assertions; ihre Attrappen folgen Nr. 1 (Betreiber + Leitung statt zweier
  Betreiber, Wege außerhalb der Karenz), und die HTTP-Prüfungen stellen das Ablösebuch wie im Betrieb her.
