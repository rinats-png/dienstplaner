# Vorlagen zu den offenen Betreiberthemen (W10, 03.12.2026)

Diese Vorlagen gehören zu `ENTSCHEIDUNG-BETREIBER-2026-12-03.md`, Abschnitt „Weiterhin offen“. Zu jedem Thema stehen hier:
- der belegte Ausgangsstand,
- die Fragen, die zu entscheiden sind,
- die Optionen mit Kosten und Risiken,
- eine begründete Empfehlung.

Was die Vorlagen nicht sind:
- **Keine Rechtsberatung.** Wo eine Rechtsfrage berührt ist, steht „rechtlich zu prüfen“. Diese Vorlagen nehmen das Ergebnis nicht vorweg.
- **Keine erfundenen Beträge.** Kosten stehen nur, wenn sie im Repository belegt sind; sonst heißt es „Angebot einholen“.
- **Keine Anbieterzusagen.** Anbieterangaben (Region, Datenaufbewahrung, Vertrag) sind schriftlich zu belegen, bevor sie gelten.

Stand der Quellen: `origin/acc45/steuerung-archiv` (fe671365).

Die Kontowiederherstellung (Grenzwerte I.12) fehlt hier mit Absicht: Ihre Vorlage kommt von W6b (E-7).

---

## 0. Kurzübersicht der Empfehlungen

| Nr. | Thema | Empfehlung in einem Satz | Blockiert |
|---|---|---|---|
| V-KI | KI-Anbieter, Modell, AVV, Kosten | Intelligence bleibt vorerst bei der Attrappe. Für den späteren Pilot wird ein Anbieterweg mit EU-Verarbeitung gewählt und schriftlich belegt. Vorher läuft die Kanzleiprüfung (E-27, E-28). | Intelligence-Produktivbetrieb, Hilfe-Assistent „an“ |
| V-P18 | Rechtliche Voraussetzungen der P18-Aktivierung | Kanzlei Paket 3 Thema D jetzt beauftragen. Je Betrieb erst nach bestätigter Mitbestimmung einschalten. 8a nur ausgeben, wenn CENTRIC tatsächlich mitgewirkt hat. I-11 und I-12 wie unten. | `ENTWURFSMODELL_AN` (H-33) |
| V-LOHN | Fachfragen Lohnexport | Paket 1 und 2 an das Lohnbüro und die Steuerberatung eines Pilotkunden schicken. Zuschlagsgrundlage und Lohnart 1200 als Betriebseinstellung mit Pflichtangabe der Grundlage. Bis dahin bleibt „vorläufig“. | Lohnexport als endgültig, Korrekturrevision (E-29) |
| V-BR | Betriebsratsrechte und Mitbestimmung | Der Betriebsrat bleibt bei Lesen und Zählwerten (k = 5). Weitere Sichten nur nach Kanzlei Thema B. Kein Schreibrecht „KI pausieren“; das regelt die Betriebsvereinbarung über die Leitung. | R10, R15, BR-Auswertungen |
| V-RT | Rechtstexte-Freigabe (Ablauf) | Gestuft freigeben: zuerst die Texte für den Pilot, dann die AGB vor der ersten bezahlten Buchung. Der Ablauf hat acht Schritte und für jede Freigabe eine Nachweiszeile. | echte Nutzer (E-18), Website-Auslieferung (P2-44) |
| V-ALARM | Externer Alarmierungsdienst | Ein externer Uptime-Check außerhalb des VPS mit EU-Sitz und kostenlosem oder kleinem Tarif. Als Ausweichweg ein selbst betriebener Check bei einem zweiten Anbieter. Nur `CENTRIC_ALARM_WEBHOOK` setzen. | Betriebsabnahme 3.5 (H-21) |
| V-PREIS | Preisvorlage E-6 (nur Aktualitätsprüfung) | Die Zahlen sind in App und Website gleich. Die Empfehlung der Vorlage ist durch E-6 überholt. Vier kleine Abweichungen sind nachzuziehen (Abschnitt 7). | — |
| V-FRIST | Aufbewahrungsfrist des Modulprotokolls (FN-32) | 24 Monate für Einträge mit Personenbezug, Vermerke ohne Personenbezug für die Dauer der Modulnutzung. Jede Fristlöschung hinterlässt einen Fristvermerk ohne Personenbezug. Bestätigung über die Kanzlei, bis dahin wird nichts gelöscht. Kandidat dazu: Klarnamen in Mitteilungstexten nach Anonymisierung (Review W10, Info 2 zu E-13; Abschnitt 8). | Löschlauf im Modulprotokoll (Status „geprueft“) |
| V-SICH | Sicherungen enthalten Klarkennungen | Erst die Zusagen an die Wirklichkeit anpassen (bis 12 Monate offenlegen, Löschungen nach jeder Wiederherstellung nachziehen). Dann mit kleinem Bau den Datenschutzlauf-Modus „an“ vorbereiten und die Raumkennung im Dateinamen entschärfen. Kein Umschreiben alter Sicherungen. | T-15, T-16, Löschkonzept `[ZU_KLAEREN]` |

---

## 1. V-KI · KI-Anbieter, Modell, AVV, Kosten (R16, R17; E-25 bis E-28; H-23)

### Ausgangsstand (belegt)

- **Gateway:** Der Gateway ist anbieterneutral gebaut. `server/lib/intelligence/gateway/anbieter-live.mjs` enthält keinen Netzcode und keine Anbieteradresse. Der Transport wird von außen übergeben, kein Server verdrahtet ihn.
- **Freigabe-Gate:** Der Live-Weg öffnet sich erst, wenn fünf Bedingungen zusammen erfüllt sind:
  1. `freigabe` ist gesetzt.
  2. Ein Monatsbudget größer als 0 ist eingetragen.
  3. Die AVV ist bestätigt, mit einem Datum, das nicht in der Zukunft liegt.
  4. Der Schalter `CENTRIC_KI_ANBIETER_LIVE` und ein Schlüssel sind gesetzt.
  5. Ein Transport ist übergeben.
- **Modelle:** Die Registry kennt drei Stufen: Haiku-, Sonnet- und Opus-Klasse (`registry.mjs`). Als Modellort sind `extern` und `lokal` vorgesehen. Die Opus-Stufe lässt sich einzeln abschalten.
- **Kosten (Schätzung):** `docs/intelligence/CENTRIC-INTELLIGENCE.md` 7.8 rechnet mit Preisen „Anthropic direkt“, 1 $ = 0,92 € und 25 % Puffer. Je Betrieb und Monat ergeben sich:

  | Tarif | Erwartung | vorsichtig |
  |---|---|---|
  | Basis | 0,93 € | 1,95 € |
  | Business | 3,49 € | 7,30 € |
  | Enterprise | 12,09 € | 25,28 € |

  Denk-Token sind nicht enthalten (Faustwert Faktor 1,5 bis 2). **Die Preise sind vor der Entscheidung gegen die aktuelle Preisliste des gewählten Anbieters neu zu rechnen.** Bei Bedrock oder Vertex gelten Partnerpreise.
- **Plattformdeckel:** Die Pilot-Startformel steht in 7.5: Sockel 15 € plus 3 € je aktivem Betrieb und Tag. Der Monatsdeckel liegt bei 250 € plus 25 € je aktivem Betrieb. Der Deckel beim Anbieter muss mindestens das 1,5-Fache des Plattformdeckels betragen.
- **Voraussetzungen für den Produktivbetrieb** (8.2 und `EXTERNE-ABNAHMEN-UEBERGABE.md` E-25 bis E-28):
  - AVV mit Unterauftragsverarbeitern in Anlage 2, alle drei Modelle benannt
  - Datenaufbewahrung (Zero Data Retention) je Modell schriftlich zugesagt
  - Zusage „kein Training“
  - DSFA vor F7B
  - externe Einordnung nach KI-VO und Art. 22 DSGVO
  - geprüfte Muster-Betriebsvereinbarung
- **Hilfe-Assistent:** `CENTRIC_HILFE_ASSISTENT` kennt nur `aus` und `suche`. Für `an` braucht er denselben Antwortdienst (R17).

### Zu entscheiden

1. Ob und wann Intelligence mit echten Modellen läuft.
2. Über welchen Anbieterweg.
3. Mit welchem Monatsbudget.
4. Wer die AVV und die Zusagen prüft.

### Optionen

| Option | Inhalt | Kosten | Risiken |
|---|---|---|---|
| **A** Vorerst aus | Attrappe und synthetische Daten wie heute. Hilfe-Assistent höchstens `suche`. | keine | Kein Lernen aus echten Pilotdaten. Die Kostenannahmen bleiben ungemessen. |
| **B** Modellanbieter direkt | Die Modelle der Registry (Haiku-, Sonnet- und Opus-Klasse) direkt beim Hersteller. Darauf beruht die Kostenschätzung 7.8. | Nutzung nach Preisliste. Pilotdeckel wie 7.5. | Verarbeitungsort und Drittlandgrundlage sind rechtlich zu prüfen. Die Datenaufbewahrung je Modell muss schriftlich vorliegen. Eine Kundenaussage „Daten bleiben in der EU“ ist nur mit Beleg zulässig. |
| **C** Dieselben Modelle über einen Cloud-Partner mit EU-Region (in 8.2 genannt: AWS Bedrock Frankfurt, Vertragspartner AWS EMEA SARL) | Gleiche Modellklassen, Vertragspartner und Verarbeitung laut Anbieterangabe in der EU. | Partnerpreise, Kosten 7.8 neu rechnen. Möglicherweise kein Batch-Rabatt und kein Zwischenspeicher (vorher prüfen). | Ob alle drei Stufen in der Region verfügbar sind, ist zu prüfen. Ein zusätzlicher Unterauftragsverarbeiter (Cloud und Modellhersteller) ist in der AVV abzubilden. Der Transport ist anbieterspezifisch zu bauen (I18). |
| **D** Lokales Modell (`modellOrt: "lokal"`) | Eigenes Modell auf eigener Hardware oder in einer EU-Cloud. | Hardware oder GPU-Miete. Angebot einholen, deutlich über B/C bei geringer Last. | Qualität für F3, F13 und F18 unbelegt. Die Stufenkette und die Testsätze (I21) müssen neu bewertet werden. Betrieb und Sicherheit liegen ganz bei CENTRIC. |

### Empfehlung

**A jetzt, C als Zielweg für den Pilot. B ist die Rückfallebene, falls C eine Stufe nicht anbietet.**

Begründung:
1. Der Produktivbetrieb hängt ohnehin an E-27 (KI-VO, Art. 22) und E-28 (Muster-BV). Beides ist nicht beauftragt. Ein früher Anbietervertrag würde nur Fixkosten und Vertragsbindung erzeugen.
2. Eine Verarbeitung in der EU mit einem Vertragspartner in der EU macht die Kundenaussage und die AVV-Kette einfacher. Das ist der größte Hebel für die Akzeptanz bei Betriebsräten (siehe V-BR).
3. Der Gateway ist anbieterneutral. Ein späterer Wechsel betrifft nur den Transport und die Registry. Laut 8.3 ist der Wechsel neu zu bewerten und im Verzeichnis der Modelle festzuhalten.

**Konkrete Werte für die spätere Freigabe:**
- Monatsbudget im Gate = Plattform-Monatsdeckel aus 7.5 (250 € + 25 € je aktivem Betrieb).
- Deckel beim Anbieter = 1,5-fach.
- Nach dem ersten Monat auf das Dreifache des 7-Tage-Mittels senken (7.5).

**Reihenfolge:**
1. Kanzlei Paket 3 Thema D um E-27 und E-28 erweitern (gemeinsam mit V-P18).
2. Angebote und schriftliche Auskünfte von C (und B) zu Region, Datenaufbewahrung je Modell, Training und Unterauftragsverarbeitern einholen (Prüfliste `extern/KI-VO-UND-ANBIETER-PRUEFLISTE.md`, Teil B).
3. AVV abschließen.
4. Erst dann legt der Betreiber den Schlüssel in der Server-Umgebung an. Danach folgt ein manueller Rauchtest (E-25 Schritt 4).

**Hinweis:** Die Kostenzahlen und Modellbezeichnungen stammen aus dem Repository. Vor der Entscheidung sind sie gegen die aktuellen Angaben des Anbieters zu prüfen.

---

## 2. V-P18 · Rechtliche Voraussetzungen der P18-Aktivierung (H-32, H-33, 8a, I-11, I-12)

### Ausgangsstand (belegt)

- **Abschaltung:** P18 (Entwurfsmodell, WP-23 Option C) ist dunkel gebaut. `ENTWURFSMODELL_AN = false` in `server/lib/entwurfsmodell.mjs`. Zusätzlich gilt je Betrieb die Marke `einstellungen.entwurfsmodell.aktiv`.
- **H-32** (`BETREIBERAUFGABEN.md` Z. 706): § 87 Abs. 1 Nr. 2 und Nr. 6 BetrVG für Veröffentlichung und Protokolle mit Benutzerkennung, dazu KI-VO und DSFA, wenn Intelligence mitwirkt. Status: nicht beauftragt. Die Fragen stehen versandfertig in Paket 3 Thema D (Fragen 17 bis 20).
- **H-33:** Die Produktionsfreigabe erfolgt je Funktion. Die Migration erfolgt je Betrieb mit Trockenlauf, Wiederherstellung und Rückweg. Rückweg: Schalter aus, der Lesepfad ignoriert dann die neuen Strukturen.
- **8a:** `HINWEIS_MITWIRKUNG` (`server/lib/plan-mitteilungen.mjs:26`) wird exportiert, aber nicht ausgegeben. Wortlaut: „Bei der Erstellung dieses Plans hat CENTRIC unterstützt; verantwortlich für die Veröffentlichung ist die veröffentlichende Person.“
- **I-11** (`P18-SCHNITT.md` Z. 140): Die erste Version vergleicht gegen Version 0. Wer im Monat nur unveränderte Dienste hat, steht nicht in der Differenz und bekommt keine Mitteilung. Die Migration (Version 1 `migration`) bleibt ohne Mitteilung.
- **I-12** (Z. 226): Die Hinweiszahlen rechnen über alle künftigen Entwurfszellen des Monats. Für eine Schichtverantwortung sind das auch fremde Einheiten (nur Zahlen).
- **Harte Einschaltbedingung des Koordinators:** Sofortweg, Korrekturen an vergangenen und heutigen Tagen, Tausch, Krankmeldung und Planer-Übernahme müssen geklärt sein. P18-8 und 9a sind in Arbeit; Reviews W10 L-4 bis L-7.

### Zu entscheiden und Optionen

**(a) H-32 Mitbestimmung und Datenschutz**

| Option | Inhalt | Kosten | Risiken |
|---|---|---|---|
| A1 | Kanzlei Paket 3 Thema D jetzt beauftragen, zusammen mit Thema B (Betriebsrat) und E-27/E-28 (KI) | Kanzleihonorar, Angebot einholen. Ein Auftrag für drei Themen. | Laufzeit Wochen. Das Ergebnis kann Mitteilungstexte und Aktivierungsbedingungen ändern. |
| A2 | Ohne Gutachten aktivieren und die Mitbestimmung allein dem Kunden überlassen | keine | Bei Mängeln entsteht das Risiko beim Kunden und als Reputationsschaden bei CENTRIC. Widerspricht der Grenze „rechtliche Freigaben“ im Betreiberauftrag. |
| A3 | Nicht aktivieren | keine | P18 bleibt ungenutzt, Beschäftigte sehen weiter Entwürfe (der Ausgangsbefund). |

**(b) Aktivierungsbedingung je Betrieb (H-33)**

| Option | Inhalt | Risiken |
|---|---|---|
| B1 | Marke nur nach Bestätigung der Leitung „Mitbestimmung geklärt / kein Betriebsrat“, mit Zeitpunkt, Person und Grundlage. Das entspricht der Bestätigung bei den Branchenmodulen (Handbuch Betriebsrat) und Intelligence 8.2. | Kleiner Bau (Bestätigungsfeld an der Marke). |
| B2 | Marke ohne Bestätigung | Keine Spur, dass der Kunde seine Pflicht erfüllt hat. |

**(c) 8a Hinweis auf die Mitwirkung von CENTRIC**

| Option | Inhalt | Risiken |
|---|---|---|
| C1 | Hinweis immer ausgeben | Bei einem rein von Hand erstellten Plan sachlich falsch. |
| C2 | Nie ausgeben | Falls eine Transparenzpflicht besteht (rechtlich zu prüfen, Frage 20b), fehlt der Hinweis bei Planer- oder Intelligence-Beteiligung. |
| C3 | Nur ausgeben, wenn die Version Zellen aus einer Planer- oder Intelligence-Übernahme enthält | Braucht eine Herkunftsmarke an der Übernahme (WP-I7/WP-I9). |

**(d) I-11 Mitteilung zur ersten Version**

| Option | Inhalt | Risiken |
|---|---|---|
| D1 | Erste Veröffentlichung durch einen Menschen: `planFreigegeben` an alle Personen mit mindestens einem Dienst ab heute im Monat. Die Migration bleibt ohne Mitteilung. | Einmalig viele Mitteilungen je Betrieb und Monat. |
| D2 | Wie gebaut: nur Personen mit Differenz gegen Version 0 | Beschäftigte ohne Änderung erfahren nicht, dass ihr Plan jetzt verbindlich ist. |
| D3 | Keine Mitteilung zur ersten Version | Wie D2, nur stärker. |

**(e) I-12 Hinweiszahlen für Rollen mit Bereich**

| Option | Inhalt | Risiken |
|---|---|---|
| E1 | Hinweiszahlen nur aus dem Bereich der Rolle | Passt zu E-15 („keine betriebsweiten Werte als Bereichswerte“). Gehört zu P18-10. |
| E2 | Nur aus den Zellen der Anfrage | Am engsten, verliert aber den Monatsüberblick. |
| E3 | Wie gebaut | Eine Schichtverantwortung sieht Zahlen fremder Einheiten. Das sind keine Personendaten, aber eine Grenzverletzung im Sinne von E-15. |

### Empfehlung

- **A1 + B1:** Die Kanzlei jetzt beauftragen; das ist der kritische Pfad für H-33. Die Marke je Betrieb nur mit bestätigter Mitbestimmung setzen. B1 kostet wenig Bau und belegt, dass der Kunde seine Pflicht als Arbeitgeber erfüllt hat. CENTRIC liefert dazu die Muster-BV.
- **C3, bis dahin C2:** Ein Hinweis, der bei manuellen Plänen falsch ist (C1), ist schlechter als keiner. Ob und in welcher Form der Hinweis Pflicht ist, klärt Frage 20b.
- **D1:** Mit P18 wechselt der Plan von „sichtbar“ zu „verbindlich veröffentlicht“. Die erste Veröffentlichung ist das Ereignis, das alle Eingeplanten betrifft. Die Migration bleibt still, weil sie den sichtbaren Stand nicht ändert.
- **E1:** Der Bereich ist ohnehin der Maßstab aller anderen Sichten (`imBereich`, E-15). E1 wird mit P18-10 gebaut.
- **Reihenfolge für H-33:**
  1. Kanzleiergebnis
  2. Reviews W10/W6b ohne offenes Medium oder High
  3. Trockenlauf und Wiederherstellung auf einer Datenkopie
  4. ein synthetischer Prüfbetrieb
  5. ein Pilotbetrieb mit Bestätigung B1
  6. weitere Betriebe

---

## 3. V-LOHN · Fachfragen Lohnexport (S6, S7; LOHN-A-6, WP16C-Q10, E-29, H-27)

### Ausgangsstand (belegt)

- **Freigabe:** Der Lohnexport ist freigegeben: `LOHNEXPORT_AN = true` in `server/lib/monatsabschluss.mjs:86`, Betreiberanweisung vom 29.11.2026. Die Zuschlagsbasis ist als vorläufig gekennzeichnet.
- **Format:** Es gibt kein amtliches DATEV-Format. Die Lohnartennummern sind Startwerte, „keine Vorgabe von DATEV“ (`server/lib/lohnrechnung.mjs:84`).
- **Offene Fachfragen** (Pakete stehen versandfertig in `BETREIBERAUFGABEN.md`):
  - **Lohnbüro, Paket 1:**
    - Lohnart 1200: Stand oder Monatszuwachs (LOHN-A-6)
    - Korrekturdatei: Differenz oder Storno und Neubuchung
    - Hinweis auf nicht mehr aktuelle Folgemonate
    - Zuschlagsgrundlage je Zuschlagsart: Anwesenheit, Arbeitszeit nach Pause oder tariflich maßgebliche Größe (WP16C-Q10)
  - **Steuerberatung, Paket 2:**
    - Revisionssicherheit des Korrekturverfahrens
    - Ausnahme von der zweiten Freigabe
    - Erklärung des Betreibers bei anonymisierten Personen
    - Aufbewahrungsdauer der Lohnzeilen; die Voreinstellung von 24 Monaten ist keine Festlegung
- **Vorläufiger Stand (1b, entschieden):** Lohnart 1200 = Kontostand zum Monatsende. Die Zuschläge rechnen auf die Anwesenheitsdauer (P2-23).

### Zu entscheiden

1. Wem die Fragen gestellt werden.
2. Ob die Antworten als eine Produktfestlegung gelten oder je Betrieb einstellbar werden.
3. Was bis zur Antwort gilt.

### Optionen

| Option | Inhalt | Kosten | Risiken |
|---|---|---|---|
| **A** Eine Festlegung für alle | Antwort eines Lohnbüros als Produktstandard | Ein Auftrag. Bau je nach Antwort klein. | Andere Kunden (anderer Tarifvertrag, anderes Lohnprogramm) brauchen oft eine andere Antwort. Dann folgt eine weitere Runde. |
| **B** Je Betrieb einstellbar | Zuschlagsgrundlage je Zuschlagsart und Lohnart 1200 (Stand oder Zuwachs) als Betriebseinstellung mit Pflichtangabe der Grundlage (Tarifvertrag oder BV, Fundstelle, Gültigkeit), wie E-3 | Bau etwa wie E-3. Ein Schätzwert ist nicht belegt; W2 schätzen lassen. | Mehr Prüffälle. Die Voreinstellung muss sichtbar „vorläufig“ bleiben. |
| **C** Lohnexport bis zur Antwort abschalten | `LOHNEXPORT_AN = false` (Notschalter) | keine | Rückschritt gegenüber der Anweisung vom 29.11. Pilotkunden verlieren die Lohnausgabe. |
| **D** Format gegen echten Import prüfen | Mit einem Lohnbüro eine Probedatei in sein Programm importieren (synthetische Daten) | Zeit des Lohnbüros | Ohne D bleibt „DATEV“ eine Behauptung über die Kompatibilität. |

### Empfehlung

**B + D. Paket 1 und 2 sofort über einen Pilotkunden an dessen Lohnbüro und Steuerberatung geben. Bis zur Antwort bleibt der heutige Stand, sichtbar als „vorläufig“ (kein C).**

Begründung:
- Zuschlagsgrundlage und Lohnart 1200 hängen vom Tarifvertrag und vom Lohnprogramm des einzelnen Kunden ab. Eine einzige Produktfestlegung (A) wäre beim zweiten Kunden wieder offen.
- E-3 hat dasselbe Muster schon entschieden: einstellbar, mit Pflichtangabe der Grundlage, ohne Darstellung als gesetzlicher Wert.
- D ist die einzige Prüfung, die „passt in das Lohnprogramm“ belegt. Bis dahin heißt es in Website und App „CSV im DATEV-nahen Format (kein amtliches/herstellerzertifiziertes Importformat)“, nicht „DATEV-Format“ oder „DATEV-kompatible Importdatei“.

**Risiko Aufbewahrung:** Die Lohnzeilen werden heute mit den Plandaten nach 24 Monaten gelöscht. Paket 2 Frage 4 ist vor dem ersten echten Abschluss zu beantworten. Liegt die Mindestfrist darüber, braucht es eine eigene Frist für die Lohnzeilen (Bau klein, `loeschkonzept.md` O-18).

---

## 4. V-BR · Betriebsratsrechte und Mitbestimmung (R10, R15; Kanzlei Paket 3 Thema B; E-28; H-28, H-31)

### Ausgangsstand (belegt)

- **Rolle `betriebsrat`:** Die Rolle liest nur Pläne aller Einheiten, die Personalliste und Kompetenznachweise.
  - Das Bestätigungsprotokoll sieht sie nur als Zählwerte.
  - Das Modulprotokoll der Branchenmodule sieht sie nur lesend.
  - Sie sieht keine Ist-Zeiten anderer, keine Anträge, keine Nachrichten (`docs/handbuch/betriebsrat.md`; `RECHTEMATRIX.md` Spalte BR, Fn. 14).
  - „Protokoll einsehen“ und „Daten exportieren“ stehen in der Rechtetabelle, wirken aber nicht (Abweichung WP-27).
- **Mindestgruppe:** zentral `KLEINGRUPPE_K = 5` (`server/lib/kleingruppe.mjs:15`), je Betrieb nur erhöhbar. Sie gilt in `sicht.mjs` und `br-auswertung.mjs`. **Das Handbuch nennt noch „unter 3 nur ‚<3‘“. Das ist veraltet.**
- **Vorgaben (WP-I4):** Die Lesesicht für den Betriebsrat ist gebaut, aber aus (`VORGABEN_BETRIEBSRAT_LESEN = false`). Die Frage dazu ist offen.
- **`CENTRIC_KI_BR_PAUSE`:** Schreibrecht des Betriebsrats, Intelligence im eigenen Betrieb zu pausieren. Klasse „schalter-aus“, rechtlich nicht freigegeben (R15).
- **Kanzlei Paket 3 Thema B** (versandfertig):
  - Verteilungsanzeige mit Namen
  - § 87 Abs. 1 Nr. 6 BetrVG für die Auswertungen
  - Frist des Abfrageprotokolls
  - Mindestgröße 5
- **Öffentlicher Dienst und kirchliche Träger:** Dort gelten andere Regelwerke (BPersVG/LPersVG, MAVO, MVG). Rechtlich zu prüfen.

### Zu entscheiden

1. Wie weit die Sicht des Betriebsrats in CENTRIC reicht.
2. Ob der Betriebsrat schreiben darf.
3. Wie CENTRIC die Mitbestimmung des Kunden abbildet.

### Optionen

| Option | Inhalt | Kosten | Risiken |
|---|---|---|---|
| **A** Lesen und Zählwerte (heute) | Wie gebaut. Weitere Sichten bleiben aus. | keine | Der Betriebsrat bekommt Auswertungen außerhalb von CENTRIC (Export durch die Leitung). Das ist schwerer nachvollziehbar. |
| **B** Gestuft erweitern | Einzeln nach Kanzlei Thema B einschalten:<br>• aggregierte Arbeitszeitauswertung (k ≥ 5, Wartefrist)<br>• Vorgabensicht ohne Personen<br>• Abfrageprotokoll mit Frist | Bau ist weitgehend erledigt (hinter Schaltern), Kanzlei wie A1 oben. | Jede Sicht ist eine eigene Verarbeitung (Datenschutzerklärung, VVT). |
| **C** Schreibrecht „KI pausieren“ (`CENTRIC_KI_BR_PAUSE`) | Der Betriebsrat pausiert Intelligence selbst. | Schalter | Rechtlich nicht freigegeben (R15). Ein Recht des Betriebsrats, ins System des Arbeitgebers einzugreifen, gehört in die Betriebsvereinbarung, nicht in eine Voreinstellung. |
| **D** Volle Sicht wie Leitung | — | — | Unvereinbar mit Datenminimierung und den Fußnoten der RECHTEMATRIX. Nicht empfohlen. |

### Empfehlung

**A jetzt, B Punkt für Punkt nach dem Kanzleiergebnis, C bleibt aus.**

Die Pause wird stattdessen in der Muster-BV geregelt: Die Leitung pausiert auf Verlangen des Betriebsrats binnen einer Frist; den Notschalter dafür gibt es schon (Intelligence 8.2 Punkt 4).

**Mitbestimmung im Produkt** einheitlich nach einem Muster: Vor dem Einschalten bestätigt die Leitung „Betriebsrat, Personalrat oder MAV vorhanden: ja/nein; bei ja Vereinbarung liegt vor“, mit Zeitpunkt, Person und Grundlage. Dieses Muster gilt für:
- Branchenmodule (gebaut)
- Intelligence (8.2, geplant)
- Entwurfsmodell (V-P18 B1)

Begründung: CENTRIC ist das Werkzeug, die Mitbestimmungspflicht liegt beim Kunden als Arbeitgeber. Das Produkt soll sie sichtbar machen und belegen, aber nicht ersetzen.

**Kleinkorrektur:** `docs/handbuch/betriebsrat.md` auf k = 5 nachziehen. Das ist nur Text, zuständig ist der Doku-Pfleger.

---

## 5. V-RT · Rechtstexte-Freigabe, Ablauf (H-24, E-18; WP-36; P2-42, P2-45)

### Ausgangsstand (belegt)

- **Ordner `rechtliches/`:** Alle Texte sind Entwurf R2 (Stand 07.11.2026, „nicht veröffentlichen“). Die offenen Angaben stehen als `[ZU_KLAEREN: …]`:

  | Datei | offene Angaben |
  |---|---|
  | AVV | 37 |
  | AGB | 22 |
  | Datenschutz | 22 |
  | VVT | 18 |
  | Impressum | 16 |
  | Löschkonzept | 16 |
  | weitere | wenige |

  Die Betreiberangaben O-01 bis O-18 stehen in `rechtliches/PLATZHALTER.md`.
- **Anwendung:** Fünf Texte werden zur Bauzeit eingebunden (`src/rechtstexte.jsx`). Der Warnhinweis erkennt `[ZU_KLAEREN`, `[BEISPIEL-` und „Status: ENTWURF“ (`hatPlatzhalter`, Z. 47). Der früher in PLATZHALTER.md genannte Mangel ist damit behoben.
- **Website:** Die Website hat eigene Rechtsseiten und einen eigenen Zyklus (P2-42, P2-44). Offen ist auch die private Mobilnummer im Impressum (P2-45).

### Zu entscheiden

1. Welcher Prüfumfang.
2. In welcher Reihenfolge.
3. Wer gibt frei.
4. Wie spätere Änderungen laufen.

### Optionen

| Option | Inhalt | Kosten | Risiken |
|---|---|---|---|
| **A** Volle Prüfung auf einmal | Kanzlei prüft alle Texte (App und Website) in einem Auftrag. | höchstes Honorar auf einmal, Angebot einholen | Laufzeit. Blockiert den Pilot bis zum Ende. |
| **B** Gestuft | Stufe 1 für den Pilot: Impressum, Datenschutz (App und Website), AVV mit Anlagen, Pilotvertrag. Stufe 2 vor der ersten bezahlten Buchung: AGB (Haftung § 8, Änderungsklausel § 10, Hochstufung § 4 Abs. 3, Paketpreise § 4 Abs. 4), Barrierefreiheitserklärung. | auf zwei Aufträge verteilt | Zwei Freigaberunden. Die AGB-Fassung muss zum Preisstand passen (V-PREIS). |
| **C** Nur Datenschutzbeauftragte(r) | Datenschutz, AVV, VVT, TOM. Die AGB aus einem Muster. | geringer | AGB-Klauseln (Hochstufung, Haftung) bleiben ungeprüft. Nicht für den Verkauf geeignet. |

### Empfohlener Ablauf (zu Option B)

1. **Betreiberangaben liefern** (O-01 bis O-18, außerhalb des Repositorys gesammelt). Was öffentlich ins Impressum gehört, kommt in den Text. Verträge und Kundenlisten nicht. Zu P2-45 entscheidet der Betreiber, ob eine Funktionsnummer statt der privaten Mobilnummer genannt wird.
2. **Mit dem Produktivstand abgleichen:** Schalterstand (O-07, nur ja/nein), Dienstleister (H-23), Löschfristen (O-18). Die Texte beschreiben den Ist-Zustand, nicht das Vorhaben.
3. **Prüfauftrag:** Stufe 1 an Kanzlei oder DSB, mit dem Abgleich aus Schritt 2 als Anlage.
4. **Einarbeiten** in einem eigenen Zweig mit PR. Das Prüfskript muss 0 Platzhalter zeigen. Die Pins (`pruefungen/`) werden nachgezogen.
5. **Freigabe** durch den Betreiber, schriftlich. Nachweiszeile mit Datum, Prüfstelle, Textversion (Commit) und Umfang. Das Dokument liegt beim Betreiber, nicht im Repository.
6. **„Status: ENTWURF“ entfernen.** Erst dann verschwindet der Warnhinweis in der App.
7. **Ausliefern:** App-Bild und Website im selben Freigabeschritt (P2-44), damit beide denselben Stand nennen.
8. **Änderungsweg danach:**
   - Jede neue Datenverarbeitung löst eine Textprüfung vor dem Einschalten aus. Beispiele: neuer Schalter, neuer Dienstleister, Intelligence, Kontaktformular E-10.
   - Stand und Version stehen im Kopf jedes Textes.
   - AGB-Änderungen gehen nach der geprüften Änderungsklausel an die Kunden.

### Empfehlung

**B mit dem Ablauf oben.**

Begründung: Der Pilot braucht Impressum, Datenschutz und AVV, aber noch keine Verkaufs-AGB. Die AGB hängen am Preis- und Buchungsstand, der selbst noch offen ist (V-PREIS). Würden sie jetzt geprüft, müssten sie danach noch einmal geprüft werden.

Den Prüfauftrag für Stufe 1 mit Kanzlei Paket 3 (V-P18, V-BR) und E-27/E-28 (V-KI) bündeln: ein Auftraggeber und eine gemeinsame Datenflussbeschreibung.

---

## 6. V-ALARM · Externer Alarmierungsdienst (B8; H-21, E-8)

### Ausgangsstand (belegt)

- **Interner Alarm:** Der Alarm im Dienst ist gebaut (`server/lib/gesund.mjs`, `docs/BETRIEB-UEBERWACHUNG.md`).
  - Entprellung 120 s, Erinnerung nach 6 h.
  - Der Kanal ist per Vorgabe aus. Erst `CENTRIC_ALARM_WEBHOOK` mit `https://` schaltet ihn ein.
  - Der Webhook folgt keiner Umleitung.
  - Die Nutzlast enthält nur Prüfungsnamen, keine Personendaten.
- **Lücke:** Steht der Container oder der VPS, alarmiert der interne Weg nicht. Dafür ist der externe Check vorgesehen:
  - Ziel: `https://app.centric-dienstplanung.de/gesund`, höchstens im Minutentakt.
  - Alarm bei Status ungleich 200 oder ohne Antwort in 10 s.
  - Bestätigung erst nach 2 Fehlschlägen.
  - Alarm spätestens 5 min nach gestopptem Container.
- **Stand:** Nichts ist extern eingerichtet. Der Dienst braucht einen Vertrag oder eine AVV-Prüfung (H-23) und gehört in das VVT (O-16).

### Zu entscheiden

1. Welcher externe Dienst den Check fährt.
2. Wohin er alarmiert (Mail, Push aufs Telefon).
3. Wer reagiert.

### Optionen

| Option | Inhalt | Kosten | Risiken |
|---|---|---|---|
| **A** Kein externer Dienst | Nur der interne Alarm, Prüfung von Hand | keine | Ein Ausfall von VPS oder Container bleibt bis zur nächsten Nutzermeldung unbemerkt. Die Betriebsabnahme 3.5 ist nicht erfüllbar. |
| **B** Uptime-Dienst eines Anbieters mit EU-Sitz | Externer HTTP-Check und Weiterleitung an Mail oder Push. Der Webhook dient auch als Ziel für den internen Alarm. | Viele Anbieter haben einen kostenlosen oder kleinen Tarif für einzelne Checks. Angebot und Tarif prüfen; E-10 schließt neue kostenpflichtige Dienste nur für das Kontaktformular aus. | Datenfluss nur Erreichbarkeit und Prüfungsnamen. Trotzdem AVV oder Bedingungen prüfen (H-23). Der Anbieter ist ein Unterauftragsverarbeiter im VVT. |
| **C** Selbst betrieben bei einem zweiten Anbieter | Ein quelloffener Uptime-Monitor (z. B. Uptime Kuma) auf einem kleinen Server bei einem anderen Anbieter oder in einem anderen Rechenzentrum. Benachrichtigung über einen selbst betriebenen Push-Dienst oder Mail. | Kleiner Server, Angebot einholen. Dazu Pflegeaufwand. | Ein zweites System muss gepflegt, gesichert und aktualisiert werden. Fällt es aus, fällt auch die Überwachung still aus; deshalb selbst mit einem Herzschlag überwachen. |
| **D** Überwachung des Hosters | Monitoring-Funktion des VPS-Anbieters, falls im Vertrag enthalten | ggf. enthalten | Gleicher Anbieter, gleiche Infrastruktur: Ein Ausfall auf Anbieterseite kann Dienst und Überwachung zugleich treffen. |

### Empfehlung

**B, mit C als Ausweichweg, wenn kein geeigneter Anbieter mit EU-Sitz und passendem Tarif gefunden wird.**

Begründung:
- B braucht keine eigene Pflege und liegt sicher außerhalb des VPS.
- Der Datenfluss ist minimal: keine Personendaten, laut Abnahmekriterium.
- Für den Livegang mit echten Nutzern gibt es keine Alternative zu einem externen Check (A).
- D erfüllt den Zweck „außerhalb der Infrastruktur“ nicht.

**Konkret:**
1. Dienst wählen und Bedingungen prüfen (H-23).
2. Den Check mit den Werten oben anlegen.
3. Die Webhook-Adresse nur in der Produktions-`.env` setzen (`CENTRIC_ALARM_WEBHOOK`), danach den Container neu erzeugen.
4. Probealarm und Test „Container gestoppt“; die Zeit bis zum Alarm messen (Soll ≤ 5 min).
5. Eine reagierende Person benennen und das Incident-Runbook mit ihr durchgehen.
6. Den Dienst in VVT und Datenschutzerklärung aufnehmen (O-16).

---

## 7. V-PREIS · Aktualitätsprüfung der Preisvorlage E-6

Geprüft wurden:
- die Vorlage E-6 in `ENTSCHEIDUNGEN-OFFEN.md`
- die Zahlen in `src/stufen.js`, `server/lib/paketliste.mjs`, `website/build.py`, `server/lib/paketstand.mjs`
- `rechtliches/agb.md`
- `docs/intelligence/CENTRIC-INTELLIGENCE.md` Abschnitt 10

**Zahlen in App und Website: übereinstimmend.**

| Größe | App | Website |
|---|---|---|
| Basis / Business / Enterprise | 89 / 159 / 279 € (`src/stufen.js` Z. 73–81) | gleich (`build.py` Z. 130–139) |
| Zusätzlicher Planer | 25 € (`stufen.js` Z. 96) | 25 € (`build.py` Z. 160) |
| Paket Sicherheit / Pflege / Klinik / Industrie | 79 / 89 / 129 / 59 € (`paketliste.mjs` Z. 30–39) | gleich als `zielpreis`, gedruckt erst ab Zustand 5 |
| Paketstand | `PAKET_FREIGABEN` leer (`paketstand.mjs:131`) | `PAKET_ZUSTAND` überall 3 |

**Nicht mehr aktuell oder nachzuziehen:**

1. **Die Empfehlung in der Vorlage E-6 ist überholt.** Sie lautete „zuerst ein Paket (Sicherheit) im Pilot, die übrigen nach dem Pilot“. Der Betreiber hat am 03.12. entschieden: alle vier Pakete technisch vollständig, für Testbetriebe freischaltbar, Freischaltung getrennt von der Buchung. Offen bleiben nur Preise und Buchungsbedingungen. Die Vorlage sollte auf diese Restfrage verkürzt werden:
   - Zielpreise bestätigen (oder ändern)
   - Zustand 5 je Paket freigeben
   - Buchungsbedingungen festlegen (Laufzeit, Kündigung, Zahlungsziel; AGB O-11)
2. **Die Paketnamen weichen ab.** App: „Pflege und Rettungsdienst“ und „Industrie, Technik und Anlagen“. Website: „Pflege“ und „Industrie und Anlagen“. Das betrifft E-6 („sachliche Paketbeschreibungen für Website und App“); W12 sollte die Namen angleichen.
3. **Preis je Modul oder je Paket.** WEBSITE-W7 spricht von „EUR je Modul“. Preise gibt es nur je Paket. Zu entscheiden ist, ob es dabei bleibt; empfohlen ist je Paket, weil die Module eines Pakets fachlich zusammengehören. Danach WEBSITE-W7 umformulieren.
4. **AGB passend zum Preisstand machen:**
   - § 4 Abs. 4 hat noch `[ZU_KLAEREN: Preise der Pakete]`.
   - § 4 Abs. 3 regelt eine automatische Hochstufung des Tarifs. Sie ist „AGB-rechtlich zu prüfen“ und muss gegen das tatsächliche Verhalten der Software und gegen E-6 („keine automatische Buchung“, dort für Pakete) abgeglichen werden. Das gehört zu V-RT Stufe 2.

**Zur Kenntnis:** Die Intelligence-Spezifikation nennt als Hypothese 99/199/399 € und Zukaufpakete. Laut Intelligence 10 (E-5) gelten die Code-Preise, und Intelligence wird vorerst nicht gesondert bepreist. Das ist kein Widerspruch, aber vor der Preisfreigabe als „verworfen“ oder „nach Pilot neu rechnen“ zu vermerken.

---

## 8. V-FRIST · Aufbewahrungsfrist des Modulprotokolls (FN-32, AUFB-MODULPROTOKOLL-01)

### Ausgangsstand (belegt)

- **Regel:** `MODULPROTOKOLL_FRIST` (`server/lib/branchenmodule.mjs:623`) setzt 24 Monate mit dem Status `vorlaeufig`.
  - Als Quelle nennt sie Art. 5 Abs. 1 lit. e und Abs. 2 DSGVO sowie § 87 Abs. 1 Nr. 6 BetrVG.
  - Als Fundstelle steht dort „Frist fachlich offen (FN-32)“.
  - Die Schwesterregel für die Personenfelder der Module, `AUFB-MODULDATEN-01`, ist ebenfalls 24 Monate und vorläufig. Sie lehnt sich an § 16 Abs. 2 ArbZG und § 17 Abs. 1 MiLoG an.
- **Wirkung heute:** Solange der Status vorläufig ist, löscht der Löschlauf im Modulprotokoll nichts. Fällige Einträge werden zurückgehalten und gemeldet (`modulprotokollFaellig` mit `zweck: "loeschlauf"`, nur bei Status „geprueft“; WP19-MODULPLAN P9).
- **Nie fristfällig** sind Archiv- und Lückenvermerke (A4).
- **Inhalt:** Die Einträge enthalten Personendaten (Kennung, Tag, Bereich). Sie begründen keinen Zustand, sind also nur Nachweis.
- **Grenzen:**
  - gemeinsam 2000 Einträge (`MODULPROTOKOLL_GRENZE`);
  - eigene Grenzen für das Bereichsprotokoll;
  - Archivvermerke höchstens 500.
  - Ist das Bereichsprotokoll voll, kann die Schichtverantwortung keine Bereiche mehr zuordnen (E7). Verdrängung ist keine gesetzliche Löschung.
- **Art. 17:** Die Pseudonymisierung der Protokollzeilen bei Löschung und Anonymisierung ist gebaut (W5, 2d38d079), aber noch nicht integriert. Laut Review W10 (H-1) muss vorher abgesichert werden, dass nur tatsächlich Anonymisierte betroffen sind.
- **Bekannte Lücke (Review W10, Info zu E-2):** Löscht der Lauf künftig Einträge, bleibt im Modulprotokoll selbst keine Spur davon. Die Zahl steht nur im Löschbericht.

### Zu entscheiden

1. Gilt die Frist von 24 Monaten? Gilt sie für alle Einträge des Modulprotokolls gleich oder je Eintragsart?
2. Ab wann läuft sie: ab dem Eintrag, ab dem Abschalten des Moduls oder ab dem Ende der Beschäftigung?
3. Wer bestätigt die Frist (Kanzlei, Betreiber), und wann wird der Status auf „geprueft“ gesetzt?
4. Bleibt nach einer Fristlöschung ein Vermerk ohne Personenbezug?

### Optionen

| Option | Inhalt | Kosten | Risiken |
|---|---|---|---|
| **A** 24 Monate bestätigen, einheitlich | Status auf „geprueft“ setzen. Der Löschlauf entfernt Einträge älter als 24 Monate ab Eintrag. | Kleiner Bau (Statuswechsel und Test). Die Bestätigung durch die Kanzlei ist Teil des gemeinsamen Auftrags (Abschnitt 9). | Einträge ohne Personenbezug (Einschalten, Mitbestimmungsbestätigung) gehen nach 24 Monaten verloren, obwohl sie als Nachweis für die Dauer der Modulnutzung gebraucht werden könnten (rechtlich zu prüfen). |
| **B** Je Eintragsart | Einträge mit Personenbezug (Zuordnungen, Bereichsprotokoll): 24 Monate ab Eintrag. Vermerke ohne Personenbezug (Einschalten, Abschalten, Mitbestimmung, Archiv, Lücke): solange das Modul genutzt wird, danach 24 Monate. | Etwas größerer Bau: Frist je Art in `modulprotokollFaellig`, dazu Tests. | Mehr Regeln, die zu pflegen sind. Die Zuordnung der Arten muss vollständig sein; eine unbekannte Art muss als „nie fällig“ fail-closed gelten. |
| **C** Kürzer, mit vorgezogener Pseudonymisierung | Zeilen nach z. B. 6 oder 12 Monaten pseudonymisieren, nach 24 Monaten löschen. | Bau auf Basis von W5 2d38d079, Zeitpunkt je Zeile. | Ob ein pseudonymisierter Nachweis für Rechenschaft und Mitbestimmung genügt, ist rechtlich zu prüfen. Die Prüfsumme eines Exports ändert sich nach der Pseudonymisierung (der Export ist dann neu zu ziehen). |
| **D** Vorläufig lassen (heute) | Nichts wird gelöscht, nur gemeldet. | keine | Personendaten werden ohne bestätigte Frist gehalten (Speicherbegrenzung, Art. 5 Abs. 1 lit. e DSGVO, rechtlich zu prüfen). Das Protokoll wächst gegen die Grenzen; die Schichtverantwortung wird dann gesperrt (E7). Der Löschbericht meldet jeden Lauf „zurückgehalten“. |

Bei A, B und C gehört ein **Fristvermerk** dazu. Löscht der Lauf, hängt er einen Vermerk an:
- Art z. B. `modulprotokoll-frist`, nie selbst fristfällig, wie A4;
- Zahl der entfernten Einträge, Stichtag und Regel-ID;
- ohne Personenbezug.

So bleibt im Protokoll belegt, dass und bis wann gelöscht wurde. Der Bau ist klein. Der Vermerk braucht eine eigene Grenze, wie die Archivvermerke.

### Empfehlung

**Option B mit Fristvermerk.** Die Frist von 24 Monaten für Einträge mit Personenbezug passt zur Plandatenfrist (§ 16 Abs. 2 ArbZG) und zur Schwesterregel AUFB-MODULDATEN-01. Vermerke ohne Personenbezug bleiben, solange sie als Nachweis der Einführung (§ 87 BetrVG) gebraucht werden. Ob das trägt, ist rechtlich zu prüfen.

Reihenfolge:
1. Die Frist als Teil des gemeinsamen Kanzleiauftrags bestätigen lassen (Abschnitt 9, Teil 5).
2. H-1 an W5 2d38d079 beheben und die Pseudonymisierung integrieren. Sie wirkt unabhängig von der Frist (Art. 17).
3. Fristvermerk und Frist je Art bauen; der Status bleibt dabei „vorlaeufig“.
4. Nach der Bestätigung den Status auf „geprueft“ setzen. Vorher den ersten Löschlauf als Vorschau auf einer Datenkopie mit Zählung je Art fahren, nur lesend.

Bis dahin gilt D: Es wird nichts gelöscht. In der Betriebsübersicht sollte sichtbar sein, wie voll das Bereichsprotokoll ist, damit E7 nicht überraschend greift.

Option C nur, wenn die Kanzlei eine kürzere Frist für Personenbezug verlangt.

### Kandidat für die Löschlauf-Nacharbeit: Klarnamen in Mitteilungstexten (Review W10, Info 2 zu E-13, 03.12.2026)

**Status:** Kandidat. Noch nicht entschieden, noch nicht gebaut.

**Befund:** Mitteilungen tragen Namen als freien Text in `titel` und `text`. Wird eine Person gelöscht oder anonymisiert, bleibt ihr Name in Mitteilungen an **andere** Personen stehen. Beispiele:
- Tausch: „Du übernimmst den Dienst von …“ (`src/app/assistenz.js`).
- Vergabe und Ausschreibung (`src/app/ausschreibung.js`).
- Bestätigungsaufgabe E-13: Der Aufgabentext lautet „Schichtverantwortung → Person: …“, dazu kommen `quelle.titel` und `quelle.text` (`server/lib/plan-vorlaeufig.mjs`).

**Was schon greift:**
- Die Bestätigungsaufgaben selbst fallen weg, sobald die betroffene Person (`quelle.personId`) nicht mehr im Betrieb ist (Art. 17, `vorlaeufigAufgaben`).
- Nicht erfasst sind die Namen in Mitteilungen an Dritte und der Name der Schichtverantwortung, die eine Änderung angelegt hat.

**Zu entscheiden (mit V-FRIST):**
1. Werden Namen in Mitteilungstexten bei Anonymisierung ersetzt? Etwa durch das Pseudonym aus der Pseudonymisierung (W5 2d38d079, nach H-1) oder durch „ehemalige beschäftigte Person“.
2. Oder werden Mitteilungen mit Bezug auf die Person entfernt? Gelesene sofort, ungelesene nach einer Frist.
3. Oder gilt für Mitteilungen eine kurze eigene Aufbewahrungsfrist, z. B. 3 bis 6 Monate nach dem Lesen? Damit erledigt sich der Rest über den Löschlauf.

**Bauhinweis:** Freitext lässt sich nur sicher bereinigen, wenn die Erzeuger den Namen nicht mehr als Text einsetzen, sondern als Bezug (`personId`) mitgeben und die Oberfläche ihn beim Anzeigen auflöst. Ein Ersetzen im fertigen Text erfasst Schreibvarianten nicht sicher. Der Aufwand ist klein bis mittel: drei Erzeuger, Anzeige im Postfach, Migration bestehender Texte im Löschlauf. Das ist Teil der Kanzleifrage zu V-FRIST (Abschnitt 9, Teil 5).

---

## 8a. V-SICH · Sicherungen enthalten Klarkennungen (W5, 2026-12-03; zu T-15, T-16, `docs/legal/BACKUP-AUFBEWAHRUNG-ENTSCHEIDUNG.md`)

> **Entschieden (03.12.2026):** Die Betreiberentscheidung `docs/acc45/ENTSCHEIDUNG-SICHERUNG-2026-12-03.md` (S-1 bis
> S-10) ersetzt die Optionen unten. Ist, Ziel, 60-Tage-Rechnung und die korrigierten Befunde dieses Abschnitts (W13)
> stehen in `docs/BETRIEB-SICHERUNG-KONZEPT.md`. Der Text unten bleibt als Stand der Vorlage stehen.

Nur Analyse und Optionen. Kein Code geändert, keine Produktion angesehen; die Belege stammen aus dem Repository.

### Ausgangsstand (belegt)

**Drei Arten von Sicherungen, keine wird nach einer Anonymisierung oder einem Löschlauf bereinigt.**

| Art | Was an Klarkennungen | Aufbewahrung | Wirkung von Anonymisieren und Löschlauf |
|---|---|---|---|
| **In-App-Sicherung** (`sicherung:<raum>:<marke>`, `server/lib/sicherungen.mjs:84`) | Inhalt: der ganze Betrieb mit `personen` (Name, Kontaktdaten, Personalnummer), nur `session` entfernt (`sicherungen.mjs:97-105`); Metadaten `durch` mit dem Namen der Leitung (`server/funktionen/daten.mjs` beim Anlegen). „Vor Verlust“ und „vor dem Datenschutzlauf“: der ganze Raum (`server/lib/datenschutzlauf.mjs:218-220`). Dateiname: Raumkennung `t-<Betriebsname als Slug>-<5 Zeichen>` (`server/lib/provisionierung.mjs:111-118`), in der Ablage nicht gehasht (`server/lib/ablage.mjs`). | Beim Anlegen die 20 neuesten je Kontingent plus der neueste je älterem Tag, **ohne Höchstalter** (`sicherungen.mjs:126-153`). Höchstens 90 Tage erst im Datenschutzlauf, und **nur im Modus „an“** (`datenschutzlauf.mjs:72,97-136`; Vorgabe „vorschau“). | Bestehende Sicherungen bleiben unverändert. Der Löschlauf legt **vorher** eine vollständige Kopie des nicht anonymisierten Raums an (`datenschutzlauf.mjs:218`). Schutz nur beim Zurückspielen: heute Anonymisierte bleiben anonymisiert (`sicherungen.mjs:230`); erneutes Räumen nur im Modus „an“ (`sicherungen.mjs:390-399`). |
| **restic außer Haus** (`deploy/sicherung/sicherung-ausser-haus.sh`, `werkzeug/ablage-sicherung.mjs:31-44`) | Die ganze Ablage byte-gleich, also auch die In-App-Sicherungen. Pfade tragen Raumkennung (mit Betriebsname) und Kontokennung (`a_<zufall>`); Kontoschlüssel sind gehasht, die E-Mail steht im Datensatz im Klartext (`server/lib/accounts.mjs`). | `--keep-daily 7 --keep-weekly 4 --keep-monthly 12`, also bis etwa 12 Monate (`docs/BETRIEB-SICHERUNG.md:25`). Verschlüsselt (restic); die **letzten 2 lokalen Kopien unverschlüsselt** auf dem VPS (`BETRIEB-SICHERUNG.md:387`). | Keine. Ein Vollabbild lässt sich nicht je Person bereinigen. Nach einem Voll-Restore sind alle Löschungen seit der Sicherung zurückgenommen, und ein Löschprotokoll, das den Restore überlebt, gibt es nicht (`docs/legal/BACKUP-AUFBEWAHRUNG-ENTSCHEIDUNG.md:19-25`). |
| **Widerrufbuch** (`deploy/sicherung/widerrufbuch-sicherung.sh`) | Weitgehend HMAC-Werte (`server/lib/kontowiderrufbuch.mjs`, `server/lib/widerrufbuch.mjs:318-322`). Ausnahme: `betriebe[].person` (Kennung der ersten Leitung) im Klartext (`widerrufbuch.mjs:351-362`). Personenkennungen sind zufällig (`p_<hex>`). | `--keep-last 200 --keep-daily 90`. | Keine. Es bleibt nur die zufällige Personenkennung. |

**Lücken:**
1. Die Kopie „vor dem Datenschutzlauf“ hält genau die Daten, die der Lauf entfernt, bis zu 90 Tage. Als eine der 20 neuesten automatischen Sicherungen auch länger.
2. Im Modus „vorschau“ oder „aus“ (Vorgabe) altern In-App-Sicherungen nie aus. Ein Zurückspielen bringt Gelöschtes zurück (T-15).
3. Eine Person, die heute nicht mehr im Betrieb steht, kommt beim Zurückspielen vollständig zurück (`sicherungen.mjs:185-187`). Das gilt auch für fristgelöschte Personen, wenn der Modus nicht „an“ ist.
4. Der Betriebsname steckt in der Raumkennung. Er erscheint deshalb in Dateinamen der Ablage, in restic-Pfaden und in den unverschlüsselten lokalen Kopien. Bei Einzelunternehmen ist das ein Personenbezug.
5. restic hält Namen, E-Mails und Kontokennungen bis 12 Monate. Die Zusage „Sicherungskopien binnen 60 Tagen“ passt nicht dazu (T-16, P0).
6. Nach einem Voll-Restore gibt es kein Verfahren, Löschungen nachzuziehen.
7. Nicht geprüft: ob `centric-spur` (Protokoll, mitgesichert) Personendaten trägt.

### Zu entscheiden

1. Welche Frist gilt für Sicherungen, und was wird zugesagt? Steht im Löschkonzept 60 Tage oder bis 12 Monate (Art. 17 Abs. 1 und Art. 5 Abs. 1 lit. e; rechtlich zu prüfen)?
2. Wird `CENTRIC_DATENSCHUTZLAUF=an` in Produktion eingeschaltet? Erst damit gelten die Höchstalter der In-App-Sicherungen und das Räumen beim Zurückspielen.
3. Sollen Klarkennungen in Dateinamen verschwinden (Raumkennung) oder nur offengelegt werden?
4. Braucht es ein Löschprotokoll außerhalb der Ablage, das einen Restore überlebt?

### Optionen

| Option | Inhalt | Kosten | Risiken |
|---|---|---|---|
| **A** Offenlegen und Verfahren | Löschkonzept und Datenschutzhinweise: Sicherungen bis 12 Monate, verschlüsselt, Zugriff nur Betreiber; Löschungen werden nach jeder Wiederherstellung nachgezogen (Anleitung in `docs/RESTORE-ANLEITUNG.md`). Keine Codeänderung. | Text und eine Anleitung. Rechtsprüfung im gemeinsamen Auftrag (Abschnitt 9). | Bleibt ehrlich, aber die Daten liegen weiter bis 12 Monate. Das Nachziehen nach einem Restore ist Handarbeit und braucht eine Liste, die es heute nicht gibt (Lücke 6). |
| **B** A plus kleine Bauten | (1) Datenschutzlauf-Modus „an“ in Produktion, damit die 90-Tage-Grenze und das Räumen beim Zurückspielen greifen (T-15). (2) Die Kopie „vor dem Datenschutzlauf“ mit kurzer eigener Frist (z. B. 7 Tage) und nicht unter den 20 neuesten. (3) Beim Zurückspielen kommen Personen, die heute fehlen, nicht zurück, außer die Leitung bestätigt es ausdrücklich. (4) Die unverschlüsselten lokalen Kopien verschlüsseln oder auf eine kürzen. | Je Punkt klein bis mittel, jeweils test-first; Modus „an“ ist eine Betriebsentscheidung mit Sicherung und Rückweg. | Modus „an“ löscht tatsächlich. Vorher den Lauf als Vorschau auf einer Datenkopie zählen (wie V-FRIST Schritt 4). |
| **C** B plus Löschliste außerhalb der Ablage | Ein Verzeichnis gelöschter oder anonymisierter Personen nur aus HMAC-Werten (wie das Widerrufbuch, unter `zustand/`, eigene Sicherung). Nach einem Voll-Restore wird es automatisch angewandt. | Mittlerer Bau mit Restore-Probe. | Neue Datei, die nie aus der Sicherung zurückgespielt werden darf (wie `zustand/`). Fehler hier würden Löschungen still verfehlen; braucht eine eigene Probe. |
| **D** Raumkennung ohne Betriebsname | Neue Räume bekommen eine rein zufällige Kennung. Bestehende Räume behalten ihre (Umbenennen berührt Konten, Mitgliedschaften, Codes und Feeds). | Klein für neue Räume. Eine Migration bestehender Räume wäre groß und riskant. | Kennungen sind für den Betrieb weniger lesbar (Support). Wirkt auf alte Sicherungen erst nach Ablauf ihrer Frist. |
| **E** Nichts ändern (heute) | — | keine | Zusage und Wirklichkeit widersprechen sich (T-16, P0). Löschungen sind über Sicherungen umkehrbar. |

Alte Sicherungen umzuschreiben (Anonymisierung nachträglich in jede Sicherung tragen) ist **keine** empfohlene Option. Bei restic ist es technisch nicht möglich. Bei den In-App-Sicherungen würde es ihren Zweck als unverfälschten Rücksprungpunkt aufheben, und ein Fehler darin träfe alle Rücksprungpunkte zugleich.

### Empfehlung

**A sofort, B schrittweise, D für neue Räume. C nach der Rechtsprüfung, falls die Kanzlei ein überlebendes Löschprotokoll verlangt.**

Reihenfolge:
1. Löschkonzept und Hinweise auf „bis 12 Monate“ ändern und die Restore-Anleitung um das Nachziehen ergänzen (schließt T-16 als Zusage). Der Text gehört in den gemeinsamen Kanzleiauftrag (Abschnitt 9).
2. B(2), B(3) und B(4) bauen, je test-first und dunkel, wo es Verhalten ändert.
3. Modus „an“ erst nach einer Zähl-Vorschau auf einer Datenkopie und mit Sicherung und Rückweg (B(1), schließt T-15).
4. D für neu angelegte Räume. Für bestehende Räume keine Migration.

---

## 9. Gemeinsame Beauftragung (Empfehlung)

Vier der sieben Themen brauchen dieselbe externe Stelle:
- V-P18 (Thema D)
- V-BR (Thema B)
- V-KI (E-27, E-28)
- V-FRIST (FN-32)

Dazu kommt V-RT Stufe 1, die dieselbe Datenflussbeschreibung braucht.

Empfohlen ist **ein** Auftrag mit vier Teilen:
1. Paket 3 Themen B und D
2. E-27 und E-28
3. Rechtstexte Stufe 1
4. optional Thema C (Ruhezeit-Ausnahmen, H-30)
5. FN-32: Frist des Modulprotokolls je Eintragsart, Fristvermerk, Pseudonymisierung als Alternative (V-FRIST)
6. Sicherungen: Frist und Zusage (bis 12 Monate), Nachziehen nach einem Restore, ob ein überlebendes Löschprotokoll nötig ist (V-SICH)

Für jeden Teil ist die voraussichtliche Bearbeitungszeit zu nennen. Die Pakete 1 und 2 (V-LOHN) gehen getrennt an das Lohnbüro und die Steuerberatung eines Pilotkunden.

Kosten: Angebot einholen. Nach den Grenzen des Betreiberauftrags (zusätzliche Kosten, rechtliche Freigaben) braucht jede Beauftragung die ausdrückliche Zustimmung des Betreibers.
