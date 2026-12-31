# Verzeichnis von Verarbeitungstätigkeiten

**Status: ENTWURF — interner Entwurf, derzeit nicht in der Anwendung angezeigt (`src/rechtstexte-anzeige.js`), keine abschließende Fassung.** Funktion: internes Verzeichnis nach Art. 30 DSGVO; keine Datenschutzinformation nach Art. 13 und kein Vertragsbestandteil. Revision R3.8, Stand 2026-12-31 (R3.6: 2026-12-30, R3.5: 2026-12-28, R3.4: 2026-12-22, R3.3: 2026-12-19, R3.2: 2026-12-11, R3.1: 2026-12-10, R3: 2026-12-09, R2: 2026-11-07). KI-gestützt vorbereiteter Arbeitsentwurf: keine Rechtsberatung, kein Kanzleigutachten, keine anwaltliche Prüfung, keine Rechtsfreigabe (interne Betreiberprüfung in eigener Verantwortung; dauerhaftes Budget für freiwillige externe Prüfungen 0,00 €). Teil A ist das eigene Verzeichnis des Anbieters (Art. 30 Abs. 1), vervollständigt nach den Betreiberangaben vom 09.12.2026. Das Verzeichnis nach Art. 30 DSGVO ist ein internes Dokument des Anbieters und wird nicht in der Anwendung angezeigt. Eine eckig geklammerte Marke „ZU_KLAEREN“ kennzeichnet nur noch Angaben, die der Betreiber liefern oder entscheiden muss; zusätzliche offene Steuer-, Personal- und Anbieterangaben sind als `[OFFEN: …]` markiert; solange solche Marken stehen, ist der Text nicht veröffentlichungsreif. Offene Rechtsfragen für die persönliche Betreiber-Abschlussprüfung stehen gesammelt in `docs/legal/RECHTSTEXTE-PRUEFPUNKTE.md`.

Der Anbieter tritt in zwei Rollen auf:

- **Teil A** — eigene Verantwortung (Art. 30 Abs. 1): Website, Anfragen, Testzugänge, Vertrag, Abrechnung, eigene Sicherheit.
- **Teil B** — Verarbeitung im Auftrag von Kunden (Art. 30 Abs. 2).

Kunden führen für ihre Verarbeitung ein eigenes Verzeichnis. Ein Ausgangspunkt steht am Ende; er ist kein fertiger Eintrag.

## Verantwortlicher und Auftragsverarbeiter

    CENTRIC Dienstplanung — Rinat Schmidt (Einzelunternehmen)
    Berliner Straße 49, 64839 Münster, Deutschland
    E-Mail: info@centric-dienstplanung.de
    Datenschutzbeauftragte Person: nicht bestellt; Ansprechpartner ist der Verantwortliche (Betreiberangabe 11.12.2026; DSB-Pflichtprüfung für den tatsächlich betriebenen Umfang einschließlich § 38 BDSG bei DSFA-pflichtiger eigener Verarbeitung offen, P-08 `[OFFEN: abschließende DSB-Pflichtprüfung]`)
    Verantwortlich bzw. Auftragsverarbeiter ist Rinat Schmidt als Einzelunternehmer (natürliche Person), handelnd im eigenen Namen unter der Geschäftsbezeichnung „CENTRIC Dienstplanung“ (`impressum.md`).

**Derzeitiger Stand (Betreiberangabe 09.12.2026):** keine echten Beschäftigtendaten (Angaben aus Testzugängen und Eingaben im öffentlichen Demozugang können von Interessenten stammen, siehe A4); kein Kundenvertrag nach Art. 28 DSGVO; keine Reichweitenmessung, kein Zahlungsdienst, keine Kundenverwaltungssoftware (CRM), kein Newsletterdienst. Mit IONOS besteht nach Betreiberangabe seit dem 09.12.2026 ein Vertrag zur Auftragsverarbeitung (Version 1.4, Stand 10/2026; Unterauftragnehmer siehe AVV Anlage 2). [ZU_KLAEREN: B-12 Abgleich mit den IONOS-Vertragsunterlagen; 8 Rückfragen am 29.12.2026 00:02 CET an IONOS versandt, bislang keine Eingangsbestätigung, kein Ticket und keine Antwort.]

Zuständig für jeden Eintrag ist der Anbieter selbst (natürliche Person); dieser Text ist KI-gestützt erstellt und nicht geprüft; das Stand-Datum der Revision ist kein Prüfdatum; Hinweise zu den Rechtsgrundlagen stehen in `datenschutz.md`.

---

# Teil A — Eigene Verarbeitungen

## A1 Bereitstellung von Website und Anwendung

| | |
|---|---|
| **Zweck** | Auslieferung der Seiten und der Anwendung, Stabilität, Angriffsabwehr |
| **Betroffene** | Besucher, Nutzer |
| **Daten** | aufgerufene Adresse, Zeitpunkt, Statuscode, Datenmenge, Browserkennung, IP-Adresse |
| **Rechtsgrundlage** | Art. 6 Abs. 1 lit. f DSGVO (Interessenabwägung zu dokumentieren) |
| **Empfänger** | IONOS SE (Hosting, Produktionsserver in Spanien, EU laut Betreiberangabe); Unterauftragnehmer von IONOS nach AVV Anlage 2 (Arsys Internet S.L.U., Spanien; Acronis Germany GmbH, München, Anhang 2 Nr. 25, für Cloud Backup). Website ohne Reichweitenmessung und ohne eingebundene Drittdienste |
| **Drittland** | keines belegt [ZU_KLAEREN: B-12 Support- und Konzernzugriffe von IONOS; B-13 Speicherstandorte einschließlich Replikaten der Acronis-Sicherung nicht bestätigt] `[OFFEN: IONOS-Antwort zu den 8 Rückfragen (OP-10)]` |
| **Löschfrist** | je Protokollart: Anwendungsprotokoll (`centric-spur`, HMAC-Kürzel der Herkunft, keine Klartext-IP) 30 Tage als vorläufige Regel (`AUFB-SPUR-01`, `server/lib/loeschregeln.mjs`; auch im Löschmodus „an“ noch keine automatische Bereinigung); Container-Protokoll nach der Betriebsvorlage (`deploy/compose.yml`, `json-file`) größenbegrenzt auf drei Dateien zu je 10 MB, keine Zeitfrist; **Reverse-Proxy (Caddy, BE-04/BE-13 Nr. 12):** Die Repo-Vorlage sieht kein Zugriffsprotokoll vor, der laufende Reverse-Proxy schreibt jedoch JSON-`INFO`-Protokolle auf `stdout` — konkrete Einzelfelder (inkl. etwaiger Roh-IP und Filterung) sowie effektive Host-/Proxy-Aufbewahrungs- und Rotationsfristen sind noch nicht belegt `[OFFEN: Live-Logfeld-Inventar und Rotation des Reverse-Proxys nach BE-04/BE-13 Nr. 12]`; Proxy und Hoster [ZU_KLAEREN: B-13 Felder und Fristen] |
| **Maßnahmen** | `tom-register.md` |

## A2 Anmeldung, Sitzung, Missbrauchsabwehr

| | |
|---|---|
| **Zweck** | Prüfung der Berechtigung, Bremse gegen automatisierte Versuche |
| **Betroffene** | Nutzer der Anwendung |
| **Daten** | Code-HMAC oder Kontodaten (E-Mail, Passwort-Hash), Sitzungs-Hash, Zeit, Rolle, Betriebskennung, Hash der Herkunft |
| **Rechtsgrundlage** | Art. 6 Abs. 1 lit. b (Vertragspartner) oder lit. f (Sicherheit); Art. 32 ist Pflicht, keine Rechtsgrundlage |
| **Empfänger** | IONOS SE |
| **Löschfrist** | Sitzung 12 h/30 min Untätigkeit (Betreiber 2 h); Protokoll 30 Tage als vorläufige Regel (`AUFB-SPUR-01`; auch im Löschmodus „an“ noch keine automatische Bereinigung) |

## A3 Anfragen und Support

| | |
|---|---|
| **Zweck** | Beantwortung von Anfragen |
| **Betroffene** | Anfragende |
| **Daten** | Name, E-Mail, Inhalt |
| **Rechtsgrundlage** | Art. 6 Abs. 1 lit. b (vorvertraglich/Vertrag) oder lit. f |
| **Empfänger** | IONOS SE als E-Mail-Anbieter (Kontaktpostfach nur bei IONOS, keine Weiterleitung; Unterauftragnehmer laut Anhang 2: 1&1 Mail & Media GmbH, Montabaur, Nr. 13; Open-Xchange GmbH, Olpe, Nr. 14, nur soweit genutzt [ZU_KLAEREN: B-12 Wird Webmail genutzt?]); kein Supportdienstleister |
| **Löschfrist** | nach Abschluss der Bearbeitung der Anfrage, soweit keine Aufbewahrungspflicht entgegensteht (der Altbestand nannte 24 Monate ohne Begründung; nicht übernommen) |

## A4 Testzugang, Selbststart, Demo, Registrierung

| | |
|---|---|
| **Zweck** | befristeter Testbetrieb, Zustellung von Zugangsdaten |
| **Betroffene** | Ansprechpersonen interessierter Unternehmen |
| **Daten** | Betriebsname, Branche, Bundesland, optional E-Mail, Zeitpunkte, Status; Eingaben von Besuchern im gemeinsamen Demobetrieb |
| **Rechtsgrundlage** | Art. 6 Abs. 1 lit. b bei natürlichen Personen, sonst lit. f |
| **Empfänger** | IONOS SE (Hosting; Versand der Mails über das IONOS-Postfach per SMTP, Stand Betriebsunterlagen 03./04.12.2026); Resend nicht eingesetzt |
| **Löschfrist** | Quelltext: reguläre Testbetriebe 30 Tage Test (nur Grundtarif kostenlos) plus 90 Tage, danach Löschung; Zweck der 90 Tage: Übernahme in einen Vertrag (AGB § 3 Abs. 4). Ausgewählte Pilotbetriebe: 60 Tage kostenlose Pilotphase (Grundtarif, ausgewählte Pakete und Intelligence; AVV vor Echtdaten). Missbrauchsschutz-Vermerke (`testanspruch:` 12 Monate, Nachfasslisten-Kürzel 30 Tage) sind vorläufig. Selbststart, Registrierung und Demo sind im Quelltext standardmäßig aus; Schalterstand der Produktion am 24.12.2026 (`BE-09`, geprüft): `CENTRIC_DEMO=true`, `CENTRIC_PUBLIC_REGISTRATION=true`, `CENTRIC_DEMO_REGISTRIERUNG=true` (vorläufiger Demotext `DEMO-2-3ee5b2d3`), `CENTRIC_SELBSTSTART=false`; Testbetriebe aus früherem Selbststart noch gespeichert [ZU_KLAEREN: B-08 Speicherdauer der Eingaben im Demobetrieb] |

## A5 Vertrags- und Kundenverwaltung

| | |
|---|---|
| **Zweck** | Vertragsverwaltung, Großkundenangebote, individuelle Rabatte/Aktionen/KI-Guthaben, Wiedervorlagen, Kundenkommunikation |
| **Betroffene** | Ansprechpersonen der Kunden und Interessenten |
| **Daten** | Firma, Anschrift, Ansprechpersonen, Tarif, Preisversion (`2026-12-11`, `2026-12-19`, `2026-12-21` oder aktuell `2026-12-24`), Standorte, Vertragsstatus; in internen Betreibermodulen zusätzlich Großkundenstatus/-notizen (ab 501 aktiven Mitarbeitenden im Tarif Individual; unter Altversion `2026-12-19` auch > 4 Standorte), Angebots- und Preislistenversionen, Wiedervorlagen, Sonderkonditionen (Prozentnachlass, Freimonate, Aktionspaket, KI-Guthaben, Erweiterung), interne Ablaufhinweise (14/7/1/0 Tage, kein externer E-Mail-Versand) und Audit-Protokoll |
| **Rechtsgrundlage** | Art. 6 Abs. 1 lit. b oder lit. f |
| **Empfänger** | keine externe Kundenverwaltungssoftware (Betreiberangabe 09.12.2026; interne Verwaltung ausschließlich in der Anwendung für den Betreiber); [ZU_KLAEREN: B-05 Steuerberatung] (B-04 entschieden 31.12.2026: Regelbesteuerung 19 %, keine Kleinunternehmerregelung nach § 19 UStG, Vorsteuerabzug soweit zulässig) `[OFFEN: USt-IdNr. nach amtlicher Zuteilung eintragen; Steuernummer/W-IdNr. und Steuerberatung nach ELSTER]` |
| **Löschfrist** | Vertragsende plus gesetzliche Fristen; siehe A6 |

## A6 Rechnungsstellung und Buchführung

| | |
|---|---|
| **Zweck** | Rechnungen, Zahlungsstatus, Rücklastschrift-Erfassung (Entwurf), Buchführung, steuerliche Pflichten |
| **Betroffene** | Ansprechpersonen und Vertragspartner |
| **Daten** | Rechnungsdaten, Zahlungsvorgänge; im internen Modul `server/funktionen/zahlungsstatus.mjs` zusätzlich Zahlungsstatus (`entwurf`, `offen`, `bezahlt`, `ueberfaellig`, `ruecklastschrift`, `storniert`), SEPA-Rücklastschrift-Grundcode (`AC01`/`AC04`/`AM04`/`MD01`/`sonstige`), Datum, Hinweis, Mahnstatus-Entwurf und Testrechnungs-Vorschau (`TESTRECHNUNG`, keine verbindliche Rechnung) |
| **Rechtsgrundlage** | Art. 6 Abs. 1 lit. c i. V. m. Aufbewahrungsvorschriften der AO und des HGB; daneben lit. b oder f |
| **Empfänger** | kein externer Zahlungsdienst (Betreiberangabe 09.12.2026); [ZU_KLAEREN: B-05 Steuerberatung]. Derzeit keine entgeltlichen Verträge belegt (B-04 entschieden 31.12.2026: Regelbesteuerung 19 %, keine Kleinunternehmerregelung nach § 19 UStG, Vorsteuerabzug soweit zulässig) `[OFFEN: USt-IdNr. nach amtlicher Zuteilung eintragen; Bank-/SEPA-Anbindung (OP-16) und Steuerberatung]` |
| **Löschfrist** | nach § 147 Abs. 3 AO: Bücher, Aufzeichnungen und Jahresabschlüsse 10 Jahre, Buchungsbelege (Rechnungen) 8 Jahre, sonstige Unterlagen (Geschäftsbriefe) 6 Jahre; Beginn mit dem Schluss des Kalenderjahres (§ 147 Abs. 4 AO; § 257 HGB entsprechend, soweit Kaufmann); Fundstellen am 2026-12-11 abgerufen (`rechtsquellen.md`) |

## A7 Betrieb, Überwachung, Sicherheitsvorfälle

| | |
|---|---|
| **Zweck** | Betriebsüberwachung, Alarme, Störungs- und Vorfallbearbeitung |
| **Betroffene** | Nutzer (mittelbar), Administratoren |
| **Daten** | Zähler, Statuscodes, Betreiberprotokoll (laut Betriebsdokumentation ohne Adressen und Texte), Verwalter- und Betreiberhandlungen mit Namen |
| **Rechtsgrundlage** | Art. 6 Abs. 1 lit. f; Art. 32 als Pflicht |
| **Empfänger** | IONOS SE (Hosting, Sicherung; belegter **IONOS-SMTP-Sicherungsalarm** `sicherung-alarm.mjs`, `*/15`-Lauf und ergänzender Abrufweg, seit 30.12.2026 über IONOS-SMTP an interne Betreiberpostfächer live, 4/4 Testmails bestätigt; Resend-Hostprüfer aus, kein externer Alarm-Drittdienst; **keine pauschale SLA- oder 24-Stunden-Zusage**); [ZU_KLAEREN: B-09 weitergehende allgemeine Störungsalarmierung] |
| **Löschfrist** | Aufbewahrung nicht festgelegt (`[OFFEN: Log-Aufbewahrung und Rotation inkl. cron.log nach OP-14 sowie Caddy-JSON-Protokolle siehe A1 / BE-04/BE-13 Nr. 12]`) |

## A8 Softwareentwicklung (Hinweis, keine Verarbeitung von Kundendaten)

| | |
|---|---|
| **Zweck** | Entwicklung, Prüfung und Wartung der Software |
| **Daten** | Quelltext, Dokumentation, synthetische Test- und Demodaten; im öffentlichen Repository nur die bereits veröffentlichten Anbieterangaben |
| **Werkzeug** | Claude Code (Anthropic) und Google Antigravity (Google) ausschließlich als Entwicklungswerkzeuge; strikt getrennt von der produktiven KI-Verarbeitung (Google Gemini Developer API Paid Services) und keine produktiven Auftragsverarbeiter der Anwendung |
| **Abgrenzung** | Nach Betreiberangabe werden nur synthetische Daten bearbeitet; Entwicklungswerkzeuge sind ohne Zugriff auf Kunden-Echtdaten zu halten bzw. ein tatsächlicher Einsatz mit Zugriff wäre vertraglich abzudecken. [ZU_KLAEREN: B-10 Wer hat Zugriff auf den Produktionsserver? Wartungs- und Entwicklungszugriffe werden vor der Verarbeitung echter Beschäftigtendaten geregelt; der Drittlandbezug des Entwicklungswerkzeugs ist nicht bewertet (siehe `tom-register.md` T-24)] |

---

# Teil B — Verarbeitung im Auftrag (Art. 30 Abs. 2)

Verantwortliche: die jeweiligen Kunden. Derzeit gibt es keine Kunden (kein Kundenvertrag, Betreiberangabe 09.12.2026); eine künftige Kundenliste wird getrennt geführt und nicht im öffentlichen Repository abgelegt.

## B1 Dienstplanung und Personaldaten

| | |
|---|---|
| **Kategorien der Verarbeitung** | Speichern, Auslesen, Verändern, Auswerten, Exportieren, Löschen; optional kundengenehmigter Einrichtungszugriff (`server/funktionen/einrichtungszugriff.mjs`: Entwurfs-Upload CSV/JSON max. 2 MB / 5.000 Zeilen, Rollenentwurf, Konflikt-/Dublettenprüfung, max. 4 Stunden ab Genehmigung, atomares Ende bei Übergabe oder Widerruf, unveränderliches Audit-Protokoll); zeitlich begrenzter Support-Lesezugriff (`server/funktionen/supportzugriff.mjs`, `server/lib/supportzugriff.mjs`, im Quellstand umgesetzt und geroutet, fail-closed max. 24 h mit Kundenfreigabe und HMAC-verkettetem Audit-Protokoll ohne automatischen Löschlauf); Mitbestimmungs-Workflow (`server/funktionen/mitbestimmung.mjs`, `server/lib/mitbestimmung-weg.mjs`, `server/lib/mitbestimmung-workflow.mjs`) als `GET`/`POST /api/mitbestimmung` geroutet (Schalter `CENTRIC_MITBESTIMMUNG_WORKFLOW`, Vorgabe `AUS` → `404`, `planer` nur lesend, Demo-Zugänge gesperrt (`403`), hash-verketteter Verlauf mit Akteur-ID, `fristBis` und Snapshot); Änderungsübersicht (`server/lib/aenderungsstand.mjs`, 60 Tage) |
| **Datenkategorien** | Stamm-, Vertrags-, Planungs-, Qualifikations- und Schutzdaten laut AVV § 2 |
| **Besondere Kategorien** | möglich (Abwesenheitsgründe, Schutzangaben), je Kunde zu klären |
| **Unterauftrag, Drittland** | IONOS SE und Arsys Internet S.L.U. laut Anlage 2 des AVV; Drittland keines belegt (Support- und Konzernzugriffe von IONOS: siehe A1) |
| **Maßnahmen** | Anlage 1 des AVV, `tom-register.md` |

## B2 Zeit- und Abwesenheitserfassung

| | |
|---|---|
| **Kategorien der Verarbeitung** | Aufzeichnen von Stempelereignissen, Selbstauskünften und Korrekturen, Monatsabschluss, Lohnausgabe |
| **Besonderheit** | Standortprüfung nur bei Aktivierung im Betrieb; Ergebnis statt Rohkoordinate laut Quelltext |
| **Unterauftrag, Drittland** | wie B1 |

## B3 Branchenmodule

| | |
|---|---|
| **Kategorien der Verarbeitung** | Wachbuch und Objektberichte, Pflege-, Bereitschafts- und Fachmodule, nur wenn aktiviert |
| **Besonderheit** | Aufbewahrung der Wachbuchdaten nicht festgelegt; Drittpersonen möglich; Auftraggeber ist extern |
| **Unterauftrag, Drittland** | wie B1 |

## B4 Mitteilungen per E-Mail und Push

| | |
|---|---|
| **Kategorien der Verarbeitung** | Zustellung von Hinweisen mit Link; Zustellprotokoll (30 Tage, Löschung nur im Löschmodus „an“, `server.mjs`); Wünsche, Anträge, Mitteilungen, Notrufe und Aushänge haben keine automatische Frist (`server/lib/aufbewahrung.mjs`) |
| **Unterauftrag, Drittland** | E-Mail über IONOS (SMTP, laut Betriebsunterlagen eingerichtet); Resend, Inc. (USA) nicht eingesetzt; Browser-Push-Dienste bei Aktivierung durch die Person (Push-Schlüssel laut Betriebsunterlagen gesetzt); Transfergrundlage je Push-Dienst nicht bewertet |

## B5 KI-gestützte Funktionen (Google Gemini Developer API Paid Services — vorbereitet, nicht live)

**Status: nicht live** (`CENTRIC_KI_ANBIETER_LIVE=aus`, `CENTRIC_KI_AVV_DATUM` **nicht befüllt**; frühere Option Anthropic/Claude abgelöst; BE-02 `2026-12-24`: interne Kalkulation `apiBudget: 8 / 20 / 35 €` sowie `+4 €` Zusatzpaket, Altversion `2026-12-21`: `apiBudget: null`). **Empfänger & Geschäftseinrichtung (bestätigt `30.12.2026`):** Gemini Developer API (`gemini_generate`, **Paid Tier 1**, geschäftliches Google-Cloud-Rechnungskonto / dediziertes CENTRIC-Projekt (Kennungen in internen Betreiberunterlagen), Auto-Aufladung aus, Projektdeckel `70,00 €`); Ländertabelle für deutsche Rechnungsadressen: **Google Cloud EMEA Limited** (sofern keine abweichende Vereinbarung gilt; ältere Entwurfsverweise nennen auch Google Ireland Limited / Google LLC); Modelle `gemini-3.5-flash-lite`, `gemini-4-neon`, `gemini-4-carbon`; Standardalternative `gemini-4-hydrogen`; `55-F7B` und `58` bleiben strikt lokal ohne externe KI. **Zweck & Kategorien:** 19 BE-02-Assistenzfunktionen (Erklärungen, Vorschläge, Gutachten, maskierte Altplan-Erkennung `55-F7A`; **keine** autonome Entscheidung, BE-10B Variante A); ausschließlich pseudonymisierte Plan-/Regelfakten (HMAC-Aliase, 0 Klarnamen im Standardmodus `global_pseudonymisiert`), **keine Gesundheits-, Diagnose-, Patienten-, Art.-9- oder Bankdaten**. **Drittland & Aufbewahrung (Stand `30.12.2026`):** **Global (DPA § 10 erlaubt weltweite Verarbeitung inkl. USA; keine EU-Datenresidenz-Garantie / kein nachgewiesener EWR-only-Modus)**; **kein ZDR**; im Regelfall **55 Tage Missbrauchsüberwachung** (mögliche menschliche Prüfung / gesetzliche Offenlegung; **keine 7-Tage-Löschzusage für Klarnamen**); **optionales Projektlogging in AI Studio AUS** (am `30.12.2026` bestätigt; bei Aktivierung 7, 14, 28 oder 55 Tage wählbar; Datasets separat und aus); **kein Modelltraining auf Paid Services** (Nutzungs-/Abrechnungsmetadaten gesondert geregelt); eigene F7B-Frist bleibt max. 7 Tage. **Einsatzgrenze K03:** Produktiver Google-Transfer identifizierbarer Beschäftigtendaten ist mit diesem Nachweisstand nicht freigabefähig. Empfohlener Freigabetext für den beschränkten Umfang: „An Gemini werden ausschließlich synthetische oder wirksam anonymisierte Inhalte übermittelt. Beschäftigtenkennungen, Rückschlüsse auf Gesundheitsdaten und personenbezogene Freitexte sind vom Transfer ausgeschlossen. Planungsvorschläge sind durch berechtigte Personen zu prüfen.“ **Vertrags-/Transfergrundlage:** Gemini-Zusatzbedingungen (`23.03.2026`), **Processor DPA v10 (`07.05.2026`)**, **Diensteliste (`27.04.2026`, nennt Gemini API Paid Services ausdrücklich)**, Anlage 3A § 7 (**DPF** für zertifizierte US-Empfänger / **SCCs** für einschlägige Fälle). **Code-Stand:** W-KI-01A (`store: false` in `http-transport.mjs` entfernt) und BE-10A (F9 KI in `positivliste.mjs` auf `leitung`/`planer` beschränkt) sind umgesetzt. **Offene Lücken vor Produktivnutzung mit Kundendaten:** Rechnungsbeleg und ursprüngliches Annahmedatum wurden **nicht** eingesehen (`CENTRIC_KI_AVV_DATUM` nicht erfinden! `[OFFEN: Einbeziehungsbeleg und Annahmedatum]`); **DPA-§-11-Unterauftragnehmerlücke** (Liste vom `12.12.2025`, `https://business.safety.google/subprocessors/`, nennt nur Workspace/Voice und RCS — **keine** dienstspezifische Zuordnung für Gemini Developer API; Vertex-/Cloud-Liste nicht übertragbar; `[OFFEN: konkrete Empfänger, Länder, Fernzugriffe und EWR-only-Frage]`); Transferbelegung/TIA für konkrete Empfängerpfade und Vorab-Kundeninformation (`ki-verordnung-intelligence.md`).

---

# Ausgangspunkt für Kunden (kein fertiger Eintrag)

## Dienstplanung und Arbeitszeiterfassung

| | |
|---|---|
| **Verantwortlicher** | Arbeitgeber, Anschrift und Datenschutzkontakt |
| **Zweck** | Planung und Dokumentation von Schichten, Arbeitszeiterfassung, Abwesenheiten, Qualifikationen, Einhaltung arbeitszeitrechtlicher Grenzen |
| **Betroffene** | Beschäftigte einschließlich Auszubildender und Aushilfen, Leitungspersonen |
| **Datenkategorien** | je tatsächlich aktivem Modul auszufüllen |
| **Rechtsgrundlagen** | je Verarbeitung zu bestimmen und zu belegen, z. B. Beschäftigungsverhältnis (§ 26 BDSG, Art. 88 DSGVO, soweit anwendbar), rechtliche Verpflichtungen (Art. 6 Abs. 1 lit. c), Betriebs- oder Dienstvereinbarung; für Gesundheitsdaten Art. 9 Abs. 2 mit tragfähiger Grundlage. Keine pauschale Nennung einer einzigen Norm. |
| **Empfänger** | Anbieter als Auftragsverarbeiter; Lohnbüro und Arbeitnehmervertretung im Rahmen ihrer Befugnisse |
| **Drittland** | eigene Empfänger des Kunden ergänzen |
| **Fristen** | betriebsindividuell; Orientierung `loeschkonzept.md` |
| **Maßnahmen** | Anlage 1 des AVV und eigene Maßnahmen des Kunden |

Zu klären, bevor echte Daten eingegeben werden:

1. Vereinbarung nach Art. 28 DSGVO geschlossen.
2. Betriebs- oder Personalrat beteiligt (§ 87 Abs. 1 Nr. 2, 3, 6 BetrVG), besonders bei Zeiterfassung und Standortprüfung.
3. Beschäftigte nach Art. 13 DSGVO informiert.
4. Datenschutz-Folgenabschätzung geprüft (`dsfa-screening.md`).
5. Festgelegt, wer Abwesenheitsgründe und Schutzangaben sehen darf.
