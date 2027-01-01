# Offene Betreiberangaben in den Rechtstexten

**Status: ENTWURF — wird in der Anwendung nicht angezeigt, liegt aber im öffentlichen Repository.** Revision R3.9, Stand 01.01.2027 (R3.6: 2026-12-30, R3.5: 2026-12-28, R3.4: 2026-12-22, R3.3: 2026-12-19, R3.2: 2026-12-11, R3: 2026-12-09, R2: 2026-11-07). KI-gestützt vorbereitet. Keine Rechtsberatung, kein Kanzleigutachten, keine anwaltliche Prüfung (interne Betreiberprüfung in eigener Verantwortung; dauerhaftes Budget für freiwillige externe Prüfungen: 0,00 €).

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
| O-10 | 99,5 % vertraglich je Betrieb im anteiligen Kalenderjahr, internes Ziel mindestens 99,9 %. Messnachweis ausstehend | AGB § 6 und Anlage S |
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
| O-06 | teilweise (OP-10 → OP-09 konsolidiert, 01.01.2027, 16:30 MEZ; übermittelter Prüfvermerk): IONOS-AVV V1.4 (Stand 10/2026) am 09.12.2026 geschlossen (keine erneute Vertragsannahme). Anhang 1 Abschnitt 2 (Mail Basic) & Abschnitt 7 (VPS Linux L+ Spanien + Cloud Backup `Starter 100`), Anhang 2 V4.6 (11/2026: Nr. 13 `1&1 Mail & Media GmbH`, Nr. 14 `Open-Xchange GmbH` Webmail-Nutzung am 01.01.2027 bestätigt → `Nr 49`/`Nr 61` erledigt, Nr. 24 `Arsys Internet S.L.U.`, Nr. 25 `Acronis Germany GmbH`; EU-gelistet ohne Ausschließlichkeitszusage). TOM v1.0 (`Last-Modified: 11.07.2022`, laut AVV-Ziff. 8.2 ausdrücklich nicht Vertragsbestandteil). AVV Ziff. 10.4 bestätigt 14 Tage Einspruchsfrist (Konflikt zu CENTRIC-28-Tage-Kundenzusage offen). `[OFFEN: IONOS-Antwort zu Q1–Q8 (versandt 29.12.2026 00:02 MEZ, keine Eingangsbestätigung/Ticket/Antwort)]`: Q1 Vertragskette & Ziff. 10.4, Q2 übrige Länder, Q3 Drittland-/Supportzugriffe, Q4 geografische Acronis-Standorte inkl. Replikate, Q5 maximale Löschdauer inkl. Replikate (Ziff. 5.7/Governance), Q6 Ziff. 12.6, Q7 Auswirkungen Supportzugriffseinschränkung, Q8 Art. 9 DSGVO. |
| O-07 | teilweise: Mailweg SMTP/IONOS, Resend nicht eingesetzt, Push-Schlüssel gesetzt (Betriebsunterlagen 03./04.12.); `[OFFEN: aktueller Schalterstand und Caddy-Live-Logfeld-Inventar/Rotation (BE-04/BE-13 Nr. 12)]` |
| O-09 | teilweise (OP-10 → OP-09 konsolidiert, 01.01.2027): restic täglich mit monatlicher Probe; IONOS/Acronis (`Starter 100`, Region Europa, inkrementell, AES-256, 14 Versionen & separat 14 Tage Governance-Modus, automatischer Lauf 29.12.2026 dokumentiert; übermittelter Prüfvermerk). `[OFFEN: verbindliche geografische Acronis-Standorte inkl. Replikate (Q4), maximale Löschdauer (Q5), Auswirkungen Supportzugriffseinschränkung (Q7), Schlüsselverfügbarkeit/Zusatzpfade/externe Wiederherstellungsprobe (OP-02/OP-03)]` |
| O-12 | Bezahlte Gemini Developer API mit Einbeziehung der Auftragsverarbeitungsbedingungen. [OFFEN: Tatsächliche Empfänger, Speicher- und Zugriffsländer, Löschgrenzen und Benachrichtigungskanal je Dienst nachweisen.] Für Push den jeweiligen Browseranbieter gesondert bewerten. |
| O-16 | Externe Steuerberatung und Buchhaltungssoftware vorgesehen. Nur erforderliche Abrechnungsdaten. Anbieter und konkrete Beauftragung offen. |
| neu | Echte Beschäftigtendaten: keine, nur synthetische Daten. Entwicklungswerkzeuge **Claude Code (Anthropic)** und **Google Antigravity (Google)** strikt getrennt von produktiver KI-Verarbeitung (Google Gemini Developer API Paid Services) und von produktiven Auftragsverarbeitern; lesende Entwicklungszugriffe auf die Produktion vor Echtdaten regeln (T-24) |
| Prüfvermerk 2026-12-22 | **Kunden-2FA-Abgleich (`K-07`):** `datenschutz.md`, `auftragsverarbeitung.md` (Anlage 1 Nr. 2) und `tom-register.md` (`T-05`) beschreiben jetzt einheitlich das im Quelltext vorhandene optionale TOTP für `leitung`, `planer`, `subplaner` und Altrolle `kunde` (`server/lib/zweifaktor.mjs`, `server/lib/betreiber-zweifaktor.mjs`; Pflichtschalter `CENTRIC_ROLLEN_ZWEIFAKTOR_PFLICHT=1` aus). Für Beschäftigten- und Betriebsratszugänge gibt es keinen zweiten Faktor. `pruefungen/rechtstexte.test.js` ist entsprechend aktualisiert. |
| Betreiberentscheidung 2026-12-31 (10:16 CET) | **B-04 Umsatzsteuer & Marktstart:** Regelbesteuerung ab steuerlichem Unternehmensbeginn, keine Kleinunternehmerregelung nach § 19 UStG, alle B2B-Preise netto zzgl. gesetzlicher USt (19 % für deutsche SaaS-Abonnements), Vorsteuerabzug soweit zulässig; `[OFFEN: USt-IdNr. nach amtlicher Zuteilung eintragen]`. **Kommerzieller Marktstart:** neuer Zieltermin **`01.02.2027`** (statt `31.01.2027`), vorbehaltlich erforderlicher Genehmigungen; kostenloser Pilotbetrieb bleibt vorgesehen (vorbehaltlich dienstrechtlicher Voraussetzungen). **Technische Einsatzfähigkeit:** unverändert **`31.12.2026, 23:59 CET`** (`160/160` + Track B + `W-KIM`). |

O-05, O-08, O-13, O-14, O-17 und O-18 benötigen weitere Nachweise oder Abschlussprüfungen. O-10, O-11 und O-15 sind inhaltlich konkretisiert. Die technische Umsetzung ist je Weg zu belegen.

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
| `einzelvertrag.md` | Vertrag und Anlage S mit Verfügbarkeit und Wartung |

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

## Betreiberangaben und zugehörige Nachweise am 01.01.2027

Die Marken in den fünf angezeigten Texten tragen eine Kennung. Sie bezeichnen nur noch Angaben, die der Betreiber liefern oder entscheiden muss (Wissen, Vertragsparameter, Beleg beim Betreiber). Die Antworten werden lokal und vertraulich erfasst, nicht im Repository.

| Kennung | Angabe | Betrifft |
|---|---|---|
| B-02 | Telefon-Erreichbarkeitstest (E-Mail-Empfang am 29.12.2026 real bestätigt) `[OFFEN: Testanruf]` | Impressum |
| B-03 | Wirtschafts-Identifikationsnummer `[OFFEN: nach Zuteilung/ELSTER]` | Impressum |
| B-04 | **ENTSCHIEDEN (31.12.2026, 10:16 CET):** Einzelunternehmen mit Regelbesteuerung ab steuerlichem Unternehmensbeginn, keine Kleinunternehmerregelung nach § 19 UStG, alle B2B-Preise netto zzgl. gesetzlicher USt (19 % DE SaaS), Vorsteuerabzug soweit zulässig; USt-IdNr. beantragen (`[OFFEN: USt-IdNr. nach amtlicher Zuteilung eintragen]`) | AGB § 4, Einzelvertrag, Impressum, Löschkonzept, VVT |
| B-05 | Externe Steuerberatung und Software vorgesehen. [OFFEN: konkrete Anbieter und Rollen vor Übermittlung dokumentieren.] | Datenschutz § 7, VVT A6 |
| B-06 | Datenschutzbeauftragte Person | Datenschutz § 1, VVT |
| B-07 | Bestätigung der Niederlassung (zuständige Aufsichtsbehörde) | Datenschutz § 1 |
| B-08 | Individuelle Demodaten 14 Tage ab Erstellung mit Zuordnung und Freigabe. Test und Pilot getrennt. | Datenschutz § 6, VVT A4 |
| B-09 | Nur Betreiber per E-Mail und Android-Push, akut sofort, sonst nach 30 Minuten | TOM T-17 |
| B-10 | Administrativer Kundendatenzugriff ausschließlich durch den Inhaber | AVV § 4, TOM T-24 |
| B-11 | info@centric-dienstplanung.de für Sicherheitsvorfälle. Datenschutzverletzungen unverzüglich, internes Ziel 24 Stunden | AVV § 9 |
| B-12 | IONOS-Vertragsunterlagen: AVV V1.4 (09.12.2026), Anhänge 1/2 V4.6, VPS Linux L+ Spanien, Mail Basic & Webmail (01.01.2027 bestätigt) dokumentiert; offen: TOM/ISO-27001, Drittlandzugriffe (Q3), Vertragskette (Q1), Ziff. 10.4/12.6/Art. 9 (Q6/Q8) | Datenschutz § 10, AVV, VVT, TOM T-23 |
| B-13 | Acronis-Sicherung (`Starter 100`, AES-256, 14 Vers. / 14d Governance-Modus dokumentiert); offen: geografische Standorte/Replikate (Q4), maximale Löschdauer (Q5), Supportzugriffseinschränkung (Q7), Schlüssel/Wiederherstellungsprobe (OP-02/OP-03); Roh-IP-Protokolle von Caddy und Hoster | Datenschutz § 3, § 10, AVV, VVT, Löschkonzept, Einzelvertrag |
| B-14 | Betriebsmodus des Datenschutzlaufs in der Produktion | Löschkonzept |
| B-15 bis B-22 | Preisstand 24.12.2026 (BE-02, `2026-12-24`); Bestandsschutz für `2026-12-21`, `2026-12-19` und `2026-12-11`. Zahlungsziel und Kulanz je 14 Kalendertage. Kein Nachteil durch Schweigen. Haftungsprüfung und Gerichtsstand vorbehalten. Export- und Verfügbarkeitsregeln im Vertragsentwurf. | AGB und Anlage S |
| B-23 | Ankündigung von Unterauftragnehmern 28 Tage, Erinnerung 14 und 3 Tage. Regelprüfung 28 Tage, Anlassprüfung kurzfristig | AVV § 6 und § 10 |
| B-24 | Freiwillige, anonymisierte und widerrufliche Vergleiche | AVV § 1 |
| B-25 | Elektronische Annahme durch Berechtigte mit Fassungs- und Preisnachweis | Einzelvertrag |

Felder des Kunden stehen als `[vom Kunden auszufüllen: …]` und sind keine offenen Betreiberangaben.
