# Offene Betreiberangaben in den Rechtstexten

**Status: ENTWURF — wird in der Anwendung nicht angezeigt, liegt aber im öffentlichen Repository.** Revision R3.8, Stand 2026-12-31 (R3.6: 2026-12-30, R3.5: 2026-12-28, R3.4: 2026-12-22, R3.3: 2026-12-19, R3.2: 2026-12-11, R3: 2026-12-09, R2: 2026-11-07). KI-gestützt vorbereitet. Keine Rechtsberatung, kein Kanzleigutachten, keine anwaltliche Prüfung (interne Betreiberprüfung in eigener Verantwortung; dauerhaftes Budget für freiwillige externe Prüfungen: 0,00 €).

Alle Dateien in diesem Ordner sind Arbeitsentwürfe. Seit Revision R2 gilt: Offene Punkte stehen als `[ZU_KLAEREN: …]` (früher `[BEISPIEL-…]`). Ein Platzhalter heißt: Die Tatsache ist nicht belegt; sie wird nicht erfunden und nicht aus dem Quelltext geraten. Suchen mit:

    grep -rn "ZU_KLAEREN" rechtliches/

Bloßes Ersetzen der Platzhalter genügt nicht: Der Text muss danach gegen den tatsächlichen Produktivstand geprüft werden (die Texte beschreiben den Zustand, nicht das Vorhaben).

## Betreiberangaben, ohne die die Texte nicht fertig werden

| Nr. | Angabe | Betrifft |
|---|---|---|
| O-01 | Anbieter: Inhaber oder Firma, Rechtsform, Vertretung | Impressum, AGB, AVV, Datenschutz |
| O-02 | ladungsfähige Anschrift, gelesene E-Mail, zweiter Kommunikationsweg | Impressum |
| O-03 | Registergericht und Nummer, USt-ID oder W-ID, Steuerstatus | Impressum, AGB |
| O-04 | Datenschutzbeauftragte Person (falls Pflicht), zuständige Aufsichtsbehörde | Datenschutz, VVT |
| O-05 | Produktivstand: Image-Digest, 2FA-Stand, Domains, Rollenmigration | Datenschutz, AVV, TOM |
| O-06 | IONOS-Konto: Rechenzentrumsregion, aktueller AV-Vertrag, Unterauftragnehmer, Sicherheitsnachweise | AVV Anlage 2, Datenschutz |
| O-07 | Schalterstand der Umgebung (nur ja/nein, keine Werte): Resend-Schlüssel, Push (VAPID), KI, Löschlauf-Modus, Selbststart, Registrierung, Demo, Überwachung | Datenschutz, AVV, VVT |
| O-08 | Marketingwebsite: Cookies, Analyse, Einbettungen, Formulare | Datenschutz |
| O-09 | Sicherung außer Haus: Ziel, Region, Aufbewahrung, Wiederherstellungsprobe | AVV, TOM |
| O-10 | Verfügbarkeitszusage (ja/nein, Messung, Wartung, Rechtsfolgen) | AGB § 6 |
| O-11 | Preise, Tarife, Zahlungsziel, Kündigung (keine automatische Hochstufung, Tarifwechsel nur mit Zustimmung) | AGB |
| O-12 | Verträge und Regionen für Mail-, Push- und KI-Dienstleister (Google Gemini Developer API Paid Tier 1: `CENTRIC_KI_AVV_DATUM` nicht befüllt, TIA + dienstspezifische DPA-§-11.2-Liste offen; optionales AI-Studio-Projektlogging am `30.12.2026` als AUS bestätigt) | AVV Anlage 2 |
| O-13 | Branchen- und Tarifverträge, Bundesländer, Betriebsvereinbarungen der Pilotkunden | `branchen-arbeitszeitrecht.md` |
| O-14 | gewünschte Nutzung von Gesundheitsfeldern und Standortprüfung | `dsfa-screening.md` |
| O-15 | Export- und Wechselprozess, technische Grenzen | `data-act-wechsel-export.md` |
| O-16 | Dienstleister: Steuerberatung, Support, Monitoring, Alarm | VVT |
| O-17 | Gerichtsstand, Haftungsmodell | AGB |
| O-18 | Löschfristen je Datenart, Wachbuch-Fristtyp, Protokollfristen | `loeschkonzept.md` |

Bisherige Einzelplatzhalter (`[BEISPIEL-FIRMA]`, `-STRASSE`, `-PLZ-ORT`, `-VERTRETER`, `-REGISTERGERICHT`, `-HRB`, `-USTID`, `-TELEFON`, `-EMAIL`, `-DSB`, `-AUFSICHT`, `-STAND`, `-ZAHLUNGSZIEL`, `-GERICHTSSTAND`, `-KUNDE-FIRMA`, `-KUNDE-ANSCHRIFT`, `-STEUERBERATUNG`, `-KUNDENLISTE`, `-AVV-IONOS`, `-AVV-RESEND`) sind in den Dateien als `[ZU_KLAEREN: …]` aufgegangen. Verträge und Kundenlisten gehören nicht in das öffentliche Repository.

## Stand nach den Betreiberangaben vom 09.12.2026 (Revision R3)

| Nr. | Stand |
|---|---|
| O-01 | erledigt (Betreiberentscheidung 30.12.2026, OP-08/D-13): **Einzelunternehmen** unter der Geschäftsbezeichnung **CENTRIC Dienstplanung** (Inhaber: Rinat Schmidt, handelnd im eigenen Namen) — **KEINE UG** (weder gegründet noch in Vorbereitung) |
| O-02 | erledigt im Entwurf: Anschrift, E-Mail, Telefon wie Website-Impressum; Postfach nur bei IONOS ohne Weiterleitung; E-Mail-Empfang am 29.12.2026 real bestätigt; Telefon-Test offen (B-02) |
| O-03 | teilweise (B-04 entschieden 31.12.2026, 10:16 CET): Einzelunternehmen mit Regelbesteuerung ab steuerlichem Unternehmensbeginn, keine Kleinunternehmerregelung nach § 19 UStG, sämtliche B2B-Preise netto zzgl. gesetzlicher USt (19 % DE SaaS), Vorsteuerabzug soweit zulässig; keine Handelsregistereintragung (Stand 09.12.2026); `[OFFEN: USt-IdNr. nach amtlicher Zuteilung eintragen; aktueller Stand HR, W-IdNr. (B-03) und Aufsicht/Berufsrecht nach ELSTER]` |
| O-04 | in der Datenschutzerklärung erledigt (Betreiberangabe 11.12.2026): keine Datenschutzbeauftragte Person bestellt, Ansprechpartner der Verantwortliche (B-06); Geschäftssitz Münster (Hessen), Aufsicht Hessischer Beauftragter für Datenschutz und Informationsfreiheit (B-07); `[OFFEN: DSB-Pflichtprüfung einschl. § 38 BDSG bei DSFA-pflichtiger eigener Verarbeitung (P-08)]` |
| O-06 | teilweise: IONOS-Vertrag zur Auftragsverarbeitung V1.4 (10/2026) nach Betreiberangabe am 09.12.2026 geschlossen; öffentlicher Abruf 28.12.2026 bestätigte AVV V1.4, Anhang 1 (§ 2 Mail Basic/Business, § 7 Server/Cloud Backup), Anhang 2 V4.6 (11/2026: 1&1 Mail & Media/Montabaur, Open-Xchange/Olpe, Arsys/Logroño, Acronis Germany/München) und TOM v1.0 (`Last-Modified: 11.07.2022`, laut AVV-Ziff. 8.2 ausdrücklich nicht Vertragsbestandteil). Produktionsserver Spanien (Betreiberangabe). `[OFFEN: IONOS-Antwort zu 8 Rückfragen (OP-10, versandt 29.12.2026 00:02 CET, noch keine Eingangsbestätigung/Ticket/Antwort)]`: Rollenkette, Mail-/Backup-/Log-/Replikatländer, Supportzugriffe, endgültige Löschung (inkl. unveränderlicher Sperren), AVV-Ziff. 12.6, besondere Datenkategorien, TOM/ISO-27001, AVV-Ziff. 10.4 |
| O-07 | teilweise: Mailweg SMTP/IONOS, Resend nicht eingesetzt, Push-Schlüssel gesetzt (Betriebsunterlagen 03./04.12.); `[OFFEN: aktueller Schalterstand und Caddy-Live-Logfeld-Inventar/Rotation (BE-04/BE-13 Nr. 12)]` |
| O-09 | teilweise: restic täglich mit monatlicher Probe; IONOS/Acronis-Sicherung regelmäßig erfolgreich; `[OFFEN: Backup-Speicherregion (nicht bestätigt), Zusatzpfade/Wiederherstellungsprobe (OP-02/OP-03)]` |
| O-12 | erledigt für Mail (kein Drittanbieter, Resend nicht eingesetzt); Push-Drittlandbewertung offen; **KI (Google Gemini Developer API Paid Tier 1 / Paid Services, nicht live):** automatische DPA-Einbeziehung belegt (Processor DPA v10 `07.05.2026`), 55 Tage Missbrauchsüberwachung (kein belegtes ZDR, kein nachgewiesener EWR-only-Modus, optionales AI-Studio-Projektlogging am `30.12.2026` separat/AUS — bei Aktivierung 7/14/28/55 Tage wählbar, kein Modelltraining; K03: keine 7-Tage-Löschzusage für Klarnamen oder Google-Prompts/-Antworten); W-KI-01A (`store: false` in `http-transport.mjs` entfernt) und BE-10A (F9 KI in `positivliste.mjs` auf `leitung`/`planer` beschränkt) im Code umgesetzt; `[OFFEN: projektspezifisches CENTRIC_KI_AVV_DATUM (niemals erfinden!), Beschäftigtendaten-/Art.-9-Zulässigkeit, TIA-Abzeichnung, DPA-§-11.2-Unterauftragnehmerliste]` |
| O-16 | teilweise: keine Analyse-, Zahlungs-, CRM- oder Newsletterdienste; Steuerberatung und Alarmdienst offen |
| neu | Echte Beschäftigtendaten: keine, nur synthetische Daten. Entwicklungswerkzeuge **Claude Code (Anthropic)** und **Google Antigravity (Google)** strikt getrennt von produktiver KI-Verarbeitung (Google Gemini Developer API Paid Services) und von produktiven Auftragsverarbeitern; lesende Entwicklungszugriffe auf die Produktion vor Echtdaten regeln (T-24) |
| Prüfvermerk 2026-12-22 | **Kunden-2FA-Abgleich (`K-07`):** `datenschutz.md`, `auftragsverarbeitung.md` (Anlage 1 Nr. 2) und `tom-register.md` (`T-05`) beschreiben jetzt einheitlich das im Quelltext vorhandene optionale TOTP für `leitung`, `planer`, `subplaner` und Altrolle `kunde` (`server/lib/zweifaktor.mjs`, `server/lib/betreiber-zweifaktor.mjs`; Pflichtschalter `CENTRIC_ROLLEN_ZWEIFAKTOR_PFLICHT=1` aus). Für Beschäftigten- und Betriebsratszugänge gibt es keinen zweiten Faktor. `pruefungen/rechtstexte.test.js` ist entsprechend aktualisiert. |
| Betreiberentscheidung 2026-12-31 (10:16 CET) | **B-04 Umsatzsteuer & Marktstart:** Regelbesteuerung ab steuerlichem Unternehmensbeginn, keine Kleinunternehmerregelung nach § 19 UStG, alle B2B-Preise netto zzgl. gesetzlicher USt (19 % für deutsche SaaS-Abonnements), Vorsteuerabzug soweit zulässig; `[OFFEN: USt-IdNr. nach amtlicher Zuteilung eintragen]`. **Kommerzieller Marktstart:** neuer Zieltermin **`01.02.2027`** (statt `31.01.2027`), vorbehaltlich erforderlicher Genehmigungen; kostenloser Pilotbetrieb bleibt vorgesehen (vorbehaltlich dienstrechtlicher Voraussetzungen). **Technische Einsatzfähigkeit:** unverändert **`31.12.2026, 23:59 CET`** (`160/160` + Track B + `W-KIM`). |

O-05, O-08, O-10, O-11, O-13 bis O-15, O-17, O-18 unverändert offen.

## Was in welcher Datei steht

| Datei | Inhalt |
|---|---|
| `README.md` | Index, Status, Revisionsnummer |
| `impressum.md` | Anbieterkennzeichnung nach § 5 DDG |
| `datenschutz.md` | Information nach Art. 13 und 14 DSGVO |
| `agb.md` | Vertragsbedingungen für Unternehmerkunden |
| `auftragsverarbeitung.md` | Vertrag nach Art. 28 DSGVO mit Anlagen (TOM, Unterauftragsverarbeiter, Module) |
| `verarbeitungsverzeichnis.md` | Verzeichnis nach Art. 30 DSGVO (Teil A, Teil B, Kundenmuster) |
| `tom-register.md` | Maßnahmen nach Art. 32 mit Ist, Soll, Nachweis |
| `loeschkonzept.md` | Löschmatrix als Vorschlag, Löschlauf, Sicherungen |
| `dsfa-screening.md` | Schwellenprüfung nach Art. 35 |
| `ki-verordnung-intelligence.md` | Einordnung der KI-Funktionen nach der KI-Verordnung |
| `branchen-arbeitszeitrecht.md` | Arbeitszeit- und Branchenmatrix, Fachtests |
| `data-act-wechsel-export.md` | Export, Anbieterwechsel, Lücken |
| `rechtsquellen.md` | Normen, Fundstellen, Prüfstatus |
| `einzelvertrag.md` | Bestellformular (Einzelvertrag) und Anlage S Service- und Supportbeschreibung ohne Verfügbarkeitszusage |

## Wo die Texte in der Anwendung erscheinen

Fünf Dateien werden zur Bauzeit in das Bündel eingebunden (`src/rechtstexte.jsx`, Import mit `?raw`): `impressum.md`, `datenschutz.md`, `agb.md`, `auftragsverarbeitung.md`, `verarbeitungsverzeichnis.md`; angezeigt werden auf der Seite „Rechtliches“ jedoch nur die in `src/rechtstexte-anzeige.js` freigegebenen Texte (derzeit `impressum.md` und `datenschutz.md`, die übrigen drei werden dort als zurückgehalten ausgewiesen). Folgen für Autoren: Die Darstellung kennt nur Überschriften, Absätze, Listen, Tabellen, Trennlinien, Fett, Kursiv und Code; Zitate, verschachtelte Listen und Verweise werden nicht als solche dargestellt. Die Warnung in der Anwendung (`hatPlatzhalter` in `src/rechtstexte.jsx`) erkennt `[BEISPIEL-`, `[ZU_KLAEREN`, `[OFFEN:` und den Entwurfsstatus; Entwürfe erscheinen deshalb mit Warnhinweis (gepinnt in `pruefungen/rechtstexte-entwurf.test.js`). Die übrigen Dateien dieses Ordners werden nicht ausgespielt.

## Prüfpunkte der persönlichen Betreiber-Abschlussprüfung (ohne externe Beauftragung)

- **AGB gesamt**, besonders Haftung (§ 8), Änderungsklausel und Zustimmungsfiktion (§ 10), Tarifwechsel und Zustimmung (§ 4 Abs. 3), Nachlässe (§ 4 Abs. 5), Freistellung (§ 7 Abs. 7).
- **Rolle des Anbieters** je Datenfluss (Verantwortlicher oder Auftragsverarbeiter) und Rechtsgrundlagen je Prozess.
- **AVV** mit Anlagen, Drittlandbewertung, Auditrecht, Meldefrist.
- **Arbeitnehmerdatenschutz** (Standortprüfung, Gesundheitsdaten, Betriebsvereinbarung) und **KI-Verordnung**.
- **Steuerstatus** (B-04 entschieden 31.12.2026: Regelbesteuerung 19 % USt DE SaaS, keine Kleinunternehmerregelung nach § 19 UStG, Vorsteuerabzug soweit zulässig; `[OFFEN: USt-IdNr. nach amtlicher Zuteilung eintragen]`) und Rechnungsangaben.

## Umgebungsvariablen

Kontaktangaben gehören nicht in den Quelltext. Sie werden beim Bauen des Container-Bilds gesetzt (Repository-Variablen in GitHub Actions, `VITE_…`, siehe `BEREITSTELLUNG.md`):

| Variable | Wirkung |
|---|---|
| `VITE_KONTAKT_MAIL` | Adresse im Hilfebereich, im Hinweis zum Testablauf und in Fehlermeldungen. Ohne sie zeigt die Anwendung `kontakt@example.org`. |
| `VITE_KONTAKT_TELEFON` | Optional. Ohne Wert erscheint keine Telefonzeile. |
| `VITE_KONTAKT_ZEITEN` | Optional. Erreichbarkeit als Klartext. |

Die Adresse sollte mit der E-Mail-Adresse im Impressum übereinstimmen.

## Kennungen B-nn der verbleibenden `[ZU_KLAEREN`-Marken (Revision R3.2, 11.12.2026)

Die Marken in den fünf angezeigten Texten tragen eine Kennung. Sie bezeichnen nur noch Angaben, die der Betreiber liefern oder entscheiden muss (Wissen, Vertragsparameter, Beleg beim Betreiber). Die Antworten werden lokal und vertraulich erfasst, nicht im Repository.

| Kennung | Angabe | Betrifft |
|---|---|---|
| B-02 | Telefon-Erreichbarkeitstest (E-Mail-Empfang am 29.12.2026 real bestätigt) `[OFFEN: Testanruf]` | Impressum |
| B-03 | Wirtschafts-Identifikationsnummer `[OFFEN: nach Zuteilung/ELSTER]` | Impressum |
| B-04 | **ENTSCHIEDEN (31.12.2026, 10:16 CET):** Einzelunternehmen mit Regelbesteuerung ab steuerlichem Unternehmensbeginn, keine Kleinunternehmerregelung nach § 19 UStG, alle B2B-Preise netto zzgl. gesetzlicher USt (19 % DE SaaS), Vorsteuerabzug soweit zulässig; USt-IdNr. beantragen (`[OFFEN: USt-IdNr. nach amtlicher Zuteilung eintragen]`) | AGB § 4, Einzelvertrag, Impressum, Löschkonzept, VVT |
| B-05 | Aktueller Stand Steuerberatung oder Rechnungsdienstleister `[OFFEN: Beauftragung/Entscheidung]` | Datenschutz § 7, § 10, VVT A5, A6 |
| B-06 | Datenschutzbeauftragte Person | Datenschutz § 1, VVT |
| B-07 | Bestätigung der Niederlassung (zuständige Aufsichtsbehörde) | Datenschutz § 1 |
| B-08 | Speicherdauer von Demo- und Testbetrieb-Eingaben | Datenschutz § 6, VVT A4, Löschkonzept |
| B-09 | Überwachungs- und Alarmdienst | Datenschutz § 10, AVV Anlage 2, VVT A7, Einzelvertrag Anlage S |
| B-10 | Zugriff auf den Produktionsserver (Wartung, Entwicklung) | Datenschutz § 10, AVV § 4, Anlage 2, VVT A8 |
| B-11 | Meldeweg bei Sicherheitsvorfällen, 24-Stunden-Ziel | AGB § 7, AVV § 9, Einzelvertrag |
| B-12 | IONOS-Vertragsunterlagen (Version, Datum, Anhänge, Unterauftragnehmer, E-Mail-Produkt, Webmail, TOM, Drittlandzugriffe) | Datenschutz § 10, AVV, VVT, TOM T-23 |
| B-13 | Acronis-Sicherung (Region, Plan, Aufbewahrung, Verschlüsselung, Wiederherstellungsprobe); Roh-IP-Protokolle von Caddy und Hoster | Datenschutz § 3, § 10, AVV, VVT, Löschkonzept, Einzelvertrag |
| B-14 | Betriebsmodus des Datenschutzlaufs in der Produktion | Löschkonzept |
| B-15 bis B-22 | Vertragsparameter: Preise (kommerzielle und rechtliche Freigabe der Preisversion `2026-12-24` / BE-02 auf Basis PREISARCHITEKTUR 2027; die Altversionen `2026-12-21`, `2026-12-19` und `2026-12-11` sind im Quelltext vollständig hinterlegt, Bestandsschutz), Zahlungsziel, Rücklastschrift-Behandlung und Sperrschwelle, Kündigung, Haftung, Preisänderung, Fristen nach Vertragsende, Gerichtsstand, Betriebszusagen | AGB, AVV § 11, Einzelvertrag |
| B-23 | Fristen im AVV (Ankündigung Unterauftragsverarbeiter, Prüfungen) | AVV § 6, § 10 |
| B-24 | Aggregierte Kennzahlen aus Kundendaten (findet nicht statt?) | AGB § 12, AVV § 1 |
| B-25 | Form des Vertragsschlusses | Einzelvertrag |

Felder des Kunden stehen als `[vom Kunden auszufüllen: …]` und sind keine offenen Betreiberangaben.
