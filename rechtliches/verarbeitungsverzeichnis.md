# Verzeichnis von Verarbeitungstätigkeiten

**Status: ENTWURF — interner Entwurf, derzeit nicht in der Anwendung angezeigt (`src/rechtstexte-anzeige.js`), keine abschließende Fassung.** Funktion: internes Verzeichnis nach Art. 30 DSGVO; keine Datenschutzinformation nach Art. 13 und kein Vertragsbestandteil. Revision R3.9, Stand 01.01.2027 (R3.6: 2026-12-30, R3.5: 2026-12-28, R3.4: 2026-12-22, R3.3: 2026-12-19, R3.2: 2026-12-11, R3.1: 2026-12-10, R3: 2026-12-09, R2: 2026-11-07). KI-gestützt vorbereiteter Arbeitsentwurf: keine Rechtsberatung, kein Kanzleigutachten, keine anwaltliche Prüfung, keine Rechtsfreigabe (interne Betreiberprüfung in eigener Verantwortung; dauerhaftes Budget für freiwillige externe Prüfungen 0,00 €). Teil A ist das eigene Verzeichnis des Anbieters (Art. 30 Abs. 1), vervollständigt nach den Betreiberangaben vom 09.12.2026. Das Verzeichnis nach Art. 30 DSGVO ist ein internes Dokument des Anbieters und wird nicht in der Anwendung angezeigt. Eine eckig geklammerte Marke „ZU_KLAEREN“ kennzeichnet nur noch Angaben, die der Betreiber liefern oder entscheiden muss; zusätzliche offene Steuer-, Personal- und Anbieterangaben sind als `[OFFEN: …]` markiert; solange solche Marken stehen, ist der Text nicht veröffentlichungsreif. Offene Rechtsfragen für die persönliche Betreiber-Abschlussprüfung stehen gesammelt in `docs/legal/RECHTSTEXTE-PRUEFPUNKTE.md`.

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

Für jeden Auftrag sind Umfang und Weisung festzuhalten. Die IONOS-Vereinbarung vom 09.12.2026 (Version 1.4) belegt den Vertragsrahmen. Die Dienstzuordnung und offenen Ortsnachweise enthält die AVV-Anlage 2.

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
| **Empfänger** | IONOS SE (Hosting `VPS Linux L+`, Produktionsserver in Spanien, EU laut übermitteltem Prüfvermerk); Unterauftragnehmer von IONOS nach AVV V1.4 / Anhang 2 V4.6 (Nr. 24 Arsys Internet S.L.U., Spanien; Nr. 25 Acronis Germany GmbH, München, für Cloud Backup `Starter 100`, AES-256, 14 Versionen / 14 Tage Governance-Modus). Website ohne Reichweitenmessung und ohne eingebundene Drittdienste |
| **Drittland** | Der Standort des VPS in Spanien und die EU-Listung in Anhang 2 V4.6 belegen keine ausschließliche EWR-Verarbeitung. IONOS AVV Ziff. 10.4 sieht 14 Tage Einspruchsfrist vor (Konflikt mit 28-Tage-Kundenzusage dokumentiert). [OFFEN: IONOS-Antwort zu Q1–Q8 (versandt 29.12.2026, 00:02 MEZ): Q1 Vertragskette & Ziff. 10.4, Q2 übrige Länder, Q3 Drittland-/Supportzugriffe, Q4 geografische Acronis-Standorte inkl. Replikate, Q5 maximale Löschdauer inkl. Replikate, Q6 Ziff. 12.6, Q7 Auswirkungen Supportzugriffseinschränkung, Q8 Art. 9 DSGVO.] |
| **Löschfrist** | Für die Anwendungsspur mit pseudonymisierter Herkunft sind 30 Tage als vorläufige Regel vorgesehen. Die regelmäßige Löschung ist nicht nachgewiesen. [OFFEN: Für Caddy, Container und Hoster Feldliste einschließlich Roh-IP, Rotation und tatsächliche Vorhaltezeit dokumentieren.] |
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
| **Empfänger** | IONOS SE, Mail Basic (Anhang 1 Abschnitt 2) über SMTP mit `1&1 Mail & Media GmbH` (Anhang 2 Nr. 13, V4.6). Keine Weiterleitung an andere Anbieter. `Open-Xchange GmbH` (Anhang 2 Nr. 14, V4.6) als aktiver Unterauftragnehmer für Webmail (Zugriff am 01.01.2027 bestätigt; übermittelter Prüfvermerk). |
| **Löschfrist** | nach Abschluss der Bearbeitung der Anfrage, soweit keine Aufbewahrungspflicht entgegensteht (der Altbestand nannte 24 Monate ohne Begründung; nicht übernommen) |

## A4 Testzugang, Selbststart, Demo, Registrierung

| | |
|---|---|
| **Zweck** | befristeter Testbetrieb, Zustellung von Zugangsdaten |
| **Betroffene** | Ansprechpersonen interessierter Unternehmen |
| **Daten** | Betriebsname, Branche, Bundesland, optional E-Mail, Zeitpunkte, Status; Eingaben von Besuchern im gemeinsamen Demobetrieb |
| **Rechtsgrundlage** | Art. 6 Abs. 1 lit. b bei natürlichen Personen, sonst lit. f |
| **Empfänger** | IONOS SE (Hosting; Versand der Mails über das IONOS-Postfach per SMTP, Stand Betriebsunterlagen 03./04.12.2026); Resend nicht eingesetzt |
| **Löschfrist** | Für individuelle Demodaten gilt eine Frist von 14 Tagen ab Erstellung. Vor dem Löschen müssen die Daten eindeutig dem Demovorgang zugeordnet und zur Löschung freigegeben sein. Die Umsetzung ist je Vorgang nachzuweisen. Die Frist gilt weder für gemeinsam genutzte Beispiele noch für Test-, Pilot- oder Vertragsbestände. Für reguläre Tests sind 30 Tage Nutzung plus 90 Tage Aufbewahrung vorgesehen. Erforderlichkeit und tatsächlichen Vollzug dokumentieren. Piloten erhalten 60 Tage nach gesonderter Vereinbarung ohne automatische kostenpflichtige Fortsetzung. |

## A5 Vertrags- und Kundenverwaltung

| | |
|---|---|
| **Zweck** | Vertragsverwaltung, Zahl aktiver Beschäftigter für die Begrenzung nach Tarif, Angebote und Preisänderungen. Bei ungeklärtem Preiswechsel persönliche Wiedervorlage 14 und 7 Tage vorher per E-Mail, Android-Push und Betreiberansicht. Kontaktversuch, Gespräch und individuelle Entscheidung dokumentieren. Doppelte Wiedervorlagen unterdrücken und nach Abschluss stoppen. Kundenerinnerungen 60, 30 und 7 Tage vorher getrennt führen. Schweigen begründet weder Zustimmung noch Nachteile. |
| **Betroffene** | Ansprechpersonen der Kunden und Interessenten |
| **Daten** | Firma, Anschrift, Ansprechpersonen, Tarif, Preisversion (`2026-12-11`, `2026-12-19`, `2026-12-21` oder aktuell `2026-12-24`), Standorte, Vertragsstatus; in internen Betreibermodulen zusätzlich Großkundenstatus/-notizen (ab 501 aktiven Mitarbeitenden im Tarif Individual; unter Altversion `2026-12-19` auch > 4 Standorte), Angebots- und Preislistenversionen, Wiedervorlagen, Sonderkonditionen (Prozentnachlass, Freimonate, Aktionspaket, KI-Guthaben, Erweiterung), interne Ablaufhinweise (14/7/1/0 Tage, kein externer E-Mail-Versand) und Audit-Protokoll |
| **Rechtsgrundlage** | Art. 6 Abs. 1 lit. b oder lit. f |
| **Empfänger** | Vertragsverwaltung durch den Betreiber. Nur für die erforderlichen Abrechnungsdaten gelten die Empfängerkategorien aus A6. |
| **Löschfrist** | Vertragsende plus gesetzliche Fristen; siehe A6 |

## A6 Rechnungsstellung und Buchführung

| | |
|---|---|
| **Zweck** | Rechnungen, Zahlungsstatus, Rücklastschrift-Erfassung (Entwurf), Buchführung, steuerliche Pflichten |
| **Betroffene** | Ansprechpersonen und Vertragspartner |
| **Daten** | Rechnungsdaten, Zahlungsvorgänge; im internen Modul `server/funktionen/zahlungsstatus.mjs` zusätzlich Zahlungsstatus (`entwurf`, `offen`, `bezahlt`, `ueberfaellig`, `ruecklastschrift`, `storniert`), SEPA-Rücklastschrift-Grundcode (`AC01`/`AC04`/`AM04`/`MD01`/`sonstige`), Datum, Hinweis, Mahnstatus-Entwurf und Testrechnungs-Vorschau (`TESTRECHNUNG`, keine verbindliche Rechnung) |
| **Rechtsgrundlage** | Art. 6 Abs. 1 lit. c i. V. m. Aufbewahrungsvorschriften der AO und des HGB; daneben lit. b oder f |
| **Empfänger** | Externe Steuerberatung und Buchhaltungssoftware sind vorgesehen. Die Anbieter stehen noch nicht fest. Sie erhalten nach Auswahl und Klärung ihrer datenschutzrechtlichen Rolle nur die für Abrechnung und Buchhaltung erforderlichen Angaben. Dienstpläne, Beschäftigten- und Gesundheitsdaten sind ausgeschlossen. [OFFEN: Vor erster Übermittlung beauftragte Stellen, Verträge und tatsächliche Zahlungswege je Dienst ergänzen.] |
| **Löschfrist** | § 147 Abs. 3 und 4 AO nach Belegtyp und jeweiligem Fristbeginn. Bücher und Jahresabschlüsse grundsätzlich zehn Jahre, Buchungsbelege acht Jahre, Geschäftsbriefe sechs Jahre. Sonderregeln, laufende Verfahren und gegebenenfalls § 257 HGB gesondert beachten. |

## A7 Betrieb, Überwachung, Sicherheitsvorfälle

| | |
|---|---|
| **Zweck** | Betriebsüberwachung, Alarme, Störungs- und Vorfallbearbeitung |
| **Betroffene** | Nutzer (mittelbar), Administratoren |
| **Daten** | Zähler, Statuscodes, Betreiberprotokoll (laut Betriebsdokumentation ohne Adressen und Texte), Verwalter- und Betreiberhandlungen mit Namen |
| **SLA und Wartung** | Für die Verfügbarkeitsmessung je Kundenbetrieb Beginn, Ende, betroffene Kernfunktionen und dokumentierte Ursache erfassen. Historie nur für zuständige Betriebsleitung und Betreiber. Wartungsankündigung an Hauptkontakt und Vertretung, Banner ohne interne Angaben für Betroffene. [OFFEN: Speicherdauer je Nachweiszweck festlegen.] |
| **Rechtsgrundlage** | Art. 6 Abs. 1 lit. f; Art. 32 als Pflicht |
| **Empfänger** | Interne Warnungen erhält ausschließlich der Betreiber per E-Mail und Android-Push, bei akuter Lage sofort, sonst nach 30 Minuten. Bei erheblichen Störungen informiert CENTRIC Hauptkontakt und Vertretung zugleich sowie bei wesentlichen Änderungen und nach bestätigter Behebung. Für Datenschutzverletzungen gilt ein eigener unverzüglicher Meldeweg. Belegt ist der SMTP-Sicherungsalarm über IONOS. Weitere Zustellwege erst nach durchgängiger Dokumentation als wirksam führen. |
| **Löschfrist** | Aufbewahrung nicht festgelegt (`[OFFEN: Log-Aufbewahrung und Rotation inkl. cron.log nach OP-14 sowie Caddy-JSON-Protokolle siehe A1 / BE-04/BE-13 Nr. 12]`) |

## A8 Softwareentwicklung (Hinweis, keine Verarbeitung von Kundendaten)

| | |
|---|---|
| **Zweck** | Entwicklung, Prüfung und Wartung der Software |
| **Daten** | Quelltext, Dokumentation, synthetische Test- und Demodaten; im öffentlichen Repository nur die bereits veröffentlichten Anbieterangaben |
| **Werkzeug** | Claude Code (Anthropic) und Google Antigravity (Google) ausschließlich als Entwicklungswerkzeuge; strikt getrennt von der produktiven KI-Verarbeitung (Google Gemini Developer API Paid Services) und keine produktiven Auftragsverarbeiter der Anwendung |
| **Abgrenzung** | Den administrativen Zugriff auf Kundendaten hat bei CENTRIC ausschließlich der Inhaber persönlich, soweit der jeweilige Auftrag und die Berechtigung dies erlauben. Weitere interne Administratoren, externe Entwickler und Vertrauenspersonen erhalten keinen solchen Zugriff. Der Vertretungszugang WR-4 bleibt ausgeschaltet. Technische Dienstleister sind für ihre jeweilige Aufgabe gesondert zu beurteilen. Entwicklung ausschließlich mit synthetischen Beispielen. |

---

# Teil B — Verarbeitung im Auftrag (Art. 30 Abs. 2)

Verantwortliche: die jeweiligen Kunden. Derzeit gibt es keine Kunden (kein Kundenvertrag, Betreiberangabe 09.12.2026); eine künftige Kundenliste wird getrennt geführt und nicht im öffentlichen Repository abgelegt.

## B1 Dienstplanung und Personaldaten

| | |
|---|---|
| **Kategorien der Verarbeitung** | Speichern, Auslesen, Verändern, Auswerten, Exportieren, Löschen; optional kundengenehmigter Einrichtungszugriff (`server/funktionen/einrichtungszugriff.mjs`: Entwurfs-Upload CSV/JSON max. 2 MB / 5.000 Zeilen, Rollenentwurf, Konflikt-/Dublettenprüfung, max. 4 Stunden ab Genehmigung, atomares Ende bei Übergabe oder Widerruf, unveränderliches Audit-Protokoll); zeitlich begrenzter Support-Lesezugriff (`server/funktionen/supportzugriff.mjs`, `server/lib/supportzugriff.mjs`, im Quellstand umgesetzt und geroutet, fail-closed max. 24 h mit Kundenfreigabe und HMAC-verkettetem Audit-Protokoll ohne automatischen Löschlauf); Mitbestimmungs-Workflow (`server/funktionen/mitbestimmung.mjs`, `server/lib/mitbestimmung-weg.mjs`, `server/lib/mitbestimmung-workflow.mjs`) als `GET`/`POST /api/mitbestimmung` geroutet (Schalter `CENTRIC_MITBESTIMMUNG_WORKFLOW`, Vorgabe `AUS` → `404`, `planer` nur lesend, Demo-Zugänge gesperrt (`403`), hash-verketteter Verlauf mit Akteur-ID, `fristBis` und Snapshot); Änderungsübersicht (`server/lib/aenderungsstand.mjs`, 60 Tage). Betriebliche Statistiken bleiben an die Weisung und die Rollen des jeweiligen Betriebs gebunden. Betriebsübergreifende Vergleiche setzen eine freiwillige, widerrufliche Teilnahme und wirksame Anonymisierung voraus. Ein Widerruf beendet die künftige Teilnahme. Aus den Ergebnissen darf kein Rückschluss auf Personen oder einzelne Betriebe möglich sein. |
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

## B5 KI-gestützte Funktionen im Kundenauftrag

Für freigegebene Assistenzaufgaben kann CENTRIC auf dokumentierte Weisung erforderliche Klarnamen an die bezahlte Gemini Developer API von Google übermitteln. Krankheits- und Gesundheitsdaten einschließlich entsprechender Rückschlüsse sind ausgeschlossen. Die zuständige Person prüft Vorschläge und entscheidet selbst. Eine autonome Personalentscheidung ist ausgeschlossen. Die Speicherung über die Interactions API bleibt aus. Zur Missbrauchskontrolle kann Google Eingaben und Antworten bis zu 55 Tage aufbewahren und durch Menschen prüfen lassen. Die bezahlten Inhalte werden nach den Dienstbedingungen nicht für allgemeines Modelltraining verwendet. Der Vertrag für den bezahlten Dienst bezieht den Google-Auftragsverarbeitungszusatz ein. Der belegte Beginn der Nutzung des bezahlten Google-Dienstes am 30.12.2026 ist kein gesondertes Annahmedatum. [OFFEN: Kontobezogene Vertragskontinuität nach dem Abrechnungswechsel, tatsächliche weitere Empfänger, Aufgaben, Speicher- und Zugriffsländer, Löschgrenzen und Benachrichtigungskanal je Dienst belegen.] Eine ausschließliche Verarbeitung im EWR ist nicht zugesichert. Vor einer Übermittlung sind Kundenautorisierung, Rechtsgrundlage, Schutzmaßnahmen und gegebenenfalls die Übermittlungsgrundlage für den konkreten Empfänger zu dokumentieren. Stammdaten des Dienstkontos, Abrechnung und Nutzungsmetadaten sind ihrem eigenen Zweck und der jeweiligen Rolle zuzuordnen. Optionale Protokollierung und Dateien gesondert prüfen. Hinweis zur internen Kostenkalkulation (BE-02 `2026-12-24`, nicht live): `apiBudget: 8 / 20 / 35 €` je Stufe sowie `+4 €` Zusatzpaket; historische Altversion `2026-12-21`: `apiBudget: null`.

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
