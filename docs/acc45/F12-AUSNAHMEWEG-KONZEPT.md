# F12: Kontrollierter Ausnahmeweg zur 30-Tage-Regel (Konzept, W90)

Stand 04.12.2026. Dies ist nur ein Konzept, gebaut ist nichts. Grundlage ist
[ENTSCHEIDUNG-BETREIBER-2026-12-04-1900.md](ENTSCHEIDUNG-BETREIBER-2026-12-04-1900.md) F12. Die 30-Tage-Regel bleibt. Gesucht
ist ein Weg, auf dem der Betreiber nicht mehr dauerhaft die Korrekturen neuer Betriebe genehmigt. Bis zur Entscheidung bleibt es
beim Klärungsfall.

## 1. Ist-Stand

- **Regel.** Über die Zeit von Leitung und Planung entscheidet nur, wer zwei Bedingungen erfüllt:
  - Die Person besteht seit mindestens 30 Tagen (`angelegtAm`).
  - Ein persönlicher Zugang mit zweitem Faktor besteht ebenso lange.

  Fundstellen: `server/funktionen/daten.mjs:282–318` (`entscheidetAlt`, `sitzungEntscheidetAlt`, `ENTSCHEIDENDE_NEU`) mit
  `MINDESTALTER_TAGE = 30` (`server/lib/lohnfreigabe-person.mjs:43`) und `personHatAltenZugang`/`zugangAltGenug`
  (`server/lib/lohnfreigabe-zugang.mjs:95–123`). Platzhaltercodes und Zweitidentitäten (Personalnummer,
  `lohnfreigabe-vergabe.mjs:20–40`) zählen nie. Ändert sich die Personalnummer, beginnen die 30 Tage neu.
- **Klärung.** Beim Stellen des Antrags prüft `klaerungNoetig` (`daten.mjs:297`, Aufruf `:3209`), ob jemand entscheiden kann.
  Gibt es keine andere entscheidende Person, wird der Antrag `selbstKlaerung: true` (`korrekturworkflow.mjs:122`). Es gilt dann
  die bisherige Ist-Zeit. Im Monatsabschluss ist das ein Prüffall mit Hinweis (`monatsabschluss.mjs:397–422, 520`).
- **Betreiberfreigabe heute** läuft über `POST /api/korrektur-betreiberfreigabe` (`daten.mjs:4042–4116`):
  - Es braucht einen frischen Code, einen Grund mit 20–300 Zeichen (`korrekturworkflow.mjs:47`) und gilt einmalig **je Antrag**.
  - Sie ist nur möglich, solange `klaerungNoetig` weiter gilt (`:4083`).
- **Was der Betreiber dabei sieht.** Die Kennungen (Betrieb, Person, Tag, Antrag) muss er vom Kunden erfahren, denn es gibt
  keine Liste. Die Antwort enthält Antrag und Korrekturereignis, also die **Arbeitszeiten dieser Person an diesem Tag**
  (`:4100`, `:4114`). Bei jedem neuen Betrieb wiederholt sich das je Antrag, rund 30 Tage lang. Genau diesen Dauerprozess
  schließt F12 aus.
- **Vorbild Lohnfreigabe-Einzelrecht (W59/W62/W65).** Dort gibt der Betreiber **einmal je Person** frei, nicht je Vorgang:
  - Die Listen `lohnfreigabe-wartend` (`daten.mjs:3954`) und `lohnfreigabe-freigabeansicht` (`:3989`) zeigen nur Name und
    Eigenkontakte (`:4030–4032`), keine Arbeitszeiten.
  - Für die Freigabe (`lohnfreigabe-betreiberfreigabe`, `:4125`; `betreiberFreigabeRumpf`/`betreiberFreigabeEntscheiden`,
    `lohnfreigabe-vergabe.mjs:125–202`) sind zwei Nachweise Pflicht: Rückfrage über die Kontoadresse **und** ein Ausweisnachweis,
    beide ohne Nummer.
  - Unabhängigkeit: Ein Kontakt mit Adresse oder Domain einer Leitung oder der Vertragsadresse ist gesperrt (`kontaktSperre`,
    `lohnfreigabe-eigenkontakt.mjs:80`).
  - Bindung: Das Recht hängt an einem Prüfwert und am Widerrufbuch (`rechtPruefwert`, `lohnfreigabe-person.mjs:69`; `imBuch`,
    `:94`). Ein Rollenwechsel lässt es entfallen (`:103–117`).
  - **Achtung:** Der Eigenkontakt muss selbst 30 Tage alt sein (Sperre `jung`, `KONTAKT_MINDESTALTER_TAGE`,
    `lohnfreigabe-eigenkontakt.mjs:43`). In einem neuen Betrieb fiele er also ebenfalls unter die Frist.

## 2. Varianten

**(a) Einmaliger Unabhängigkeitsnachweis je Person, danach keine Wartezeit.**
- **Ablauf:**
  1. Die Leitung meldet eine zweite Person der Leitung oder Planung als „entscheidende Person“.
  2. Der Betreiber prüft einmal: Ausweis, Rückfrage über den unabhängigen Eigenkontakt und die Sperren `leitung`/`vertrag`.
  3. Danach zählt die Person in `entscheidetAlt` und `sitzungEntscheidetAlt` wie eine 30 Tage alte.
- **Bedingungen bleiben:** Ein persönlicher Zugang mit Faktor ist Pflicht (nur das Alter entfällt). Es gibt keine
  Selbstgenehmigung, weil Antragsteller und Zweitidentität ausgeschlossen bleiben.
- **Neubeginn:** Der Prüfwert bindet an Kennung, Personalnummer und Rolle. Ändert sich eines davon, verfällt der Nachweis
  (Eintrag im Widerrufbuch).
- **Sicherheit:** gut gegen eine künstliche Zweitidentität, denn der Ausweis bindet an einen Menschen. Absprache mit einer echten
  zweiten Person bleibt als Restrisiko, wie bei der Lohnfreigabe.
- **Datenschutz:** Der Betreiber sieht Name, Betrieb und die Kontaktadresse für die Rückfrage, sonst nichts. Er sieht keine
  Arbeitszeiten und keine weiteren Personaldaten. Seine Mitwirkung ist **einmal je Person**, nicht je Antrag.
- **Aufwand:** mittel. Die Nachweisprüfung (`betreiberFreigabeRumpf`, `kontaktSperre`, `eigenkontakte`), das Muster aus Liste,
  Ansicht und Freigabe sowie das Widerrufbuch lassen sich wiederverwenden. Neu sind ein Feld an der Person und ein Schalter
  (Vorgabe aus).
- **Betroffene Dateien:** `daten.mjs` (`entscheidetAlt`, `sitzungEntscheidetAlt` und drei Endpunkte analog `:3954/:3989/:4125`),
  `lohnfreigabe-person.mjs` (Stand und Prüfwert), `lohnfreigabe-vergabe.mjs` (Rumpf/Entscheiden mit Zweck),
  `lohnfreigabe-eigenkontakt.mjs` (Sperre `jung`, siehe offene Frage 1), `RECHTEMATRIX.md` und `BETRIEBSHANDBUCH.md` §10.
- **Missbrauch:**
  - Eine Strohperson mit fremdem Ausweis lässt sich nur mit Mittäterschaft vorlegen. Gegenmittel: sichtbarer Vermerk am Stempel
    „entschieden durch verifizierte Person (seit …)“.
  - Der Kontakt einer Leitung ist durch die Sperre `leitung` ausgeschlossen.
  - Ein Rollenwechsel nach der Prüfung löst einen Neubeginn aus.

**(b) Wie (a), aber eine verkürzte Frist statt keiner Frist.**
- **Ablauf:** Nach der Betreiberfreigabe läuft eine Karenz. Vorbild ist `KARENZ_TAGE = 14` (`lohnfreigabe-person.mjs:42`). Die
  Karenz beginnt mit der Freigabe (`einzelrechtStand`, `:103–117`). Bis dahin bleibt der Klärungsfall.
- **Sicherheit:** etwas höher als (a). Die Karenz lässt Zeit für einen Widerruf, wenn die Leitung oder ein Beschäftigter die
  Vergabe bemerkt (`rechtMeldungen`, `lohnfreigabe-zugang.mjs:183`).
- **Datenschutz:** wie (a).
- **Aufwand:** wie (a), dazu eine Zeile Stand-Logik.
- **Nachteil:** Ein neuer Betrieb wartet 14 statt 30 Tage. In dieser Zeit bleibt der Klärungsfall bestehen; die
  Betreiberfreigabe je Antrag gibt es weiter nur als Notweg.
- **Missbrauch:** wie (a), mit einem Zeitfenster für die Entdeckung.

**(c) Vier-Augen-Partner außerhalb des Betriebs** (vom Kunden benannt, etwa ein Steuerberater oder Lohnbüro mit eigenem Konto
und Faktor).
- **Sicherheit:** Die Unabhängigkeit ist plausibel, aber nicht belegt: Der Kunde könnte einen Bekannten benennen. Belastbar
  wird es erst mit demselben Nachweis wie in (a).
- **Datenschutz:** schlechter. Ein Dritter sieht Arbeitszeiten von Leitung und Planung. Der Kunde bräuchte einen
  Auftragsverarbeitungs- bzw. Mandatsnachweis, und das Lohnbüro wäre eine weitere Stelle mit Zugriff.
- **Aufwand:** hoch. Es gibt keine passende Rolle (`KUNDENROLLEN`, `rechte.mjs:176`). Nötig wären eine neue Rolle bzw. ein
  neuer Kontotyp mit eigener Sicht nur auf Anträge, also eine **neue Komponente**. Dazu kämen Rechtematrix,
  Mandantentrennung und Einladungsweg.
- **Missbrauch:** Die Strohperson ist schwerer zu erkennen als in (a), weil sie außerhalb des Betriebs steht. Der Partner kann
  für mehrere Betriebe tätig sein, die Trennung wird komplexer.

## 3. Empfehlung

**(b) mit einer kurzen Karenz, gebaut auf den Bausteinen der Lohnfreigabe.**
- Der Betreiber wirkt einmal je Person mit und sieht keine Arbeitszeitdaten.
- Identitätsprüfung und Unabhängigkeit sind die bewährten aus W62/W65, ohne neue Komponente.
- Die Karenz übernimmt die Logik `KARENZ_TAGE` und lässt Zeit für einen Widerruf.
- Wird keine Karenz gewünscht, ist (a) derselbe Bau mit Karenz 0.
- (c) wird nicht empfohlen: neue Komponente, mehr Datenfluss an Dritte, und die Unabhängigkeit bliebe ohne den Nachweis aus (a)
  unbelegt.
- Bis zum Bau bleibt der Klärungsfall. Die Betreiberfreigabe je Antrag bleibt als Notweg, wird aber nicht zum Regelweg.

**Offene Fragen an den Betreiber:**
1. Sperre `jung`: Soll für diesen Zweck das 30-Tage-Alter des Eigenkontakts entfallen? Ersatz wäre ein bestandener
   Ausweisnachweis plus Rückfrage. Ohne diese Lockerung bringt (a) bzw. (b) einem neuen Betrieb nichts.
2. Karenz: 14 Tage wie bei der Lohnfreigabe, kürzer oder 0, also (a)?
3. Wer darf so geprüft werden: nur Leitung und Planung mit `staff.edit` (wie `entscheidetKorrekturen`, `daten.mjs:271`), oder
   auch Sub-Planung?
4. Soll ein bestehendes, betreiberfreigegebenes Lohnfreigabe-Einzelrecht (nur Rolle Planung) automatisch als Nachweis zählen?
   Das spart eine zweite Prüfung, koppelt aber zwei Rechte.
5. Gültigkeit: unbefristet bis zum Neubeginn bei Identitäts- oder Rollenänderung, oder jährliche Erneuerung?
6. Wie heißt der Schalter, und soll er je Betrieb oder global gelten (Vorgabe aus)?
