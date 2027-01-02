# S-9 Erstfreigabe-Vorlage (§11) — Verbindlicher Betreiberbeschluss 01.01.2027

**Status:** VORLAGE (nur lesend, keine produktive Löschwirkung aktiviert) · **Stand:** 01.01.2027 · **Rechtscharakter:** Interne Betreiberdokumentation (keine Rechtsberatung, kein Kanzleigutachten; Budget für freiwillige externe Prüfungen dauerhaft 0,00 €).

> **Wichtige Sperre:** Diese Vorlage aktiviert weder `CENTRIC_DATENSCHUTZLAUF=an` noch `CENTRIC_LOESCHWIRKUNG_FREIGABE=true` noch `CENTRIC_REGELREGISTER_WIRKSAM=true` noch automatisches `restic forget --prune`. Solange die offenen Pflichtnachweise (insbesondere **Acronis/IONOS Q4 und Q5**, **OP-02** und **OP-03**) nicht schriftlich abgeschlossen sind, darf keine endgültige 14-/28-/60-Tage-Endlöschfrist für externe Sicherungen zugesagt werden.

## 0. Vorbereiteter gesperrter Vorschaulauf

- **Modus:** `vorschau` (`CENTRIC_DATENSCHUTZLAUF=vorschau`)
- **Löschwirkung:** `destruktivGesperrt: true` (`CENTRIC_LOESCHWIRKUNG_FREIGABE=false`)
- **Regelregister-Überlagerung:** `false` (`CENTRIC_REGELREGISTER_WIRKSAM=false`)
- **Automatisches `restic forget --prune`:** `false` (`RESTIC_AUFBEWAHRUNG=ist` bleibt Vorgabe bis zur S-2-Erstfreigabe)
- **Maschinelle Abrufroute (read-only, 0 PII, Betreiber + frische 2FA):** `GET /api/betreiber/s9-erstfreigabe-vorlage`
- **Lokale Zählvorschau auf einer Sicherungskopie:** `node werkzeug/datenschutzlauf-zaehlvorschau.mjs <Kopie> --stichtag <JJJJ-MM-TT>`

## 1. Betroffene Datenklassen (55 Klassen in 8 Gruppen)

Quelle: `server/lib/loeschregeln.mjs` (`LOESCHREGELN`, `datenklassenUebersicht()`).

| Gruppe | Anzahl | Status (`bestaetigt` / `vorlaeufig`) | Hinweis |
|---|---:|---|---|
| `kern` (Block 1) | 3 | 3 / 0 | `plandaten` (min. 24 M.), `stammdaten` (6 M. Anonymisierung), `gruende` (3 M.) |
| `protokolle` (Block 2) | 10 | 2 / 8 | `feeddaten`, `kalenderAltlinks` bestätigt; Spur, Fehler-/Zustellprotokoll, Änderungsübersicht, Rückgängig, Testanspruch, Herkunft, Vertragsalarm vorläufig |
| `kommunikation` (Block 3) | 10 | 0 / 10 | Kundenseitig einstellbar; `uebergaben` min. 24 M.; Gesundheitsfreitexte über `gruendeMonate` |
| `branchen_lohn` (Block 4, FN-32) | 10 | 0 / 10 | 6 getrennte `LOHN_AUFBEWAHRUNGSKLASSEN`; `wachbuch` & `objektberichte` unter § 21 BewachV fachlich offen; `korrekturabrechnungen` folgt Lohnklasse |
| `vertrag_vorfall` (Block 5) | 6 | 0 / 6 | Vertragskommunikation 6 J. ab 31.12.; Vorfall 3 J. + Erforderlichkeitsprüfung; Rechnungen strikt getrennt (§ 147 AO / § 257 HGB) |
| `demo_test_pilot` (§ 7 / § 9.2) | 4 | 1 / 3 | `AUFB-DEMO-INDIVIDUELL-01` (14 Tage) ausdrücklich `bestaetigt`; `demo-*` ausgenommen; regulärer Testbetrieb 30 + 90 T.; Pilot 60 T. (keine Löschfrist) |
| `sicherungen` (Block 6) | 8 | 1 / 7 | `vorlauf` (7 T., S-3) bestätigt; In-App, restic, Objektversionen, lokale Kopien, Rückwegkopien, Restore-Temp vorläufig (Variante 1 opt-in) |
| `sperrmerker` (Block 6 / E-26) | 4 | 0 / 4 | Sperrmerker (+30 T. Puffer), Vollzugsnachweise (3 J. + Prüfung), Upload-Originale E-26 (≤ 24 h), inhaltsfreie E-26-Nachweise (≤ 7 T.) |
| **Gesamt** | **55** | **7 / 48** | **52 fachlich bestätigt** (offen: `lohnunterlagen`, `wachbuch`, `objektberichte`); **22 kundenseitig einstellbar** (zzgl. `planhistorie` in 23 `FRIST_FELDER`) |

## 2. Vorgemerkte Löschzahlen (Live-Trockenlauf ausstehend)

> Keine Zahlen erfinden — ausschließlich aus dem dokumentierten Live-Trockenlauf auf einer Kopie ergänzen.

| Datenklasse / Regel-ID | Fällig | Würde löschen | Zurückgehalten | Durch Sperre gehemmt | Stand / Lauf-ID |
|---|---:|---:|---:|---:|---|
| `AUFB-PLAN-01` (`plandaten`) | `[aus Live-Trockenlauf]` | `[aus Live-Trockenlauf]` | `[aus Live-Trockenlauf]` | `[aus Live-Trockenlauf]` | `[Trockenlauf-Datum]` |
| `AUFB-GRUND-01` (`gruende`) | `[aus Live-Trockenlauf]` | `[aus Live-Trockenlauf]` | `[aus Live-Trockenlauf]` | `[aus Live-Trockenlauf]` | `[Trockenlauf-Datum]` |
| `AUFB-DEMO-INDIVIDUELL-01` (`individuelleDemo`) | `[aus Live-Trockenlauf]` | `0` (gesperrt) | `[aus Live-Trockenlauf]` | `[aus Live-Trockenlauf]` | `[Trockenlauf-Datum]` |
| `AUFB-VORLAUF-01` (`vorlauf`) | `[aus Live-Trockenlauf]` | `[aus Live-Trockenlauf]` | `[aus Live-Trockenlauf]` | `[aus Live-Trockenlauf]` | `[Trockenlauf-Datum]` |
| `AUFB-FEEDDATEN-01` (`feeddaten`) | `[aus Live-Trockenlauf]` | `[aus Live-Trockenlauf]` | `[aus Live-Trockenlauf]` | `[aus Live-Trockenlauf]` | `[Trockenlauf-Datum]` |
| `AUFB-KALENDER-ALTLINK-01` (`kalenderAltlinks`) | `[aus Live-Trockenlauf]` | `[aus Live-Trockenlauf]` | `[aus Live-Trockenlauf]` | `[aus Live-Trockenlauf]` | `[Trockenlauf-Datum]` |
| Alle 48 vorläufigen Regeln | `[aus Live-Trockenlauf]` | `0` (vorläufig) | `[aus Live-Trockenlauf]` | `[aus Live-Trockenlauf]` | `[Trockenlauf-Datum]` |

## 3. Vorgemerkte Anonymisierungszahlen (Live-Trockenlauf ausstehend)

| Klasse | Fällig zur Anonymisierung | Zurückgehalten | Offene Bereichsprotokolle | Stand / Lauf-ID |
|---|---:|---:|---:|---|
| `AUFB-STAMM-01` (`stammdaten`, ausgeschiedene Personen) | `[aus Live-Trockenlauf]` | `[aus Live-Trockenlauf]` | `[aus Live-Trockenlauf]` | `[Trockenlauf-Datum]` |

## 4. Sicherungsbestand und Altersverteilung

| Sicherungsart | Ziel (Variante 1, opt-in) | Anzahl gesamt | 0–7 T. | 8–14 T. | 15–30 T. | 31–90 T. | > 90 T. | Ohne Alter | Älteste (T.) |
|---|---|---:|---:|---:|---:|---:|---:|---:|---:|
| In-App-Sicherungen | max. 30 T. (20 neueste gedeckelt) | `[Trockenlauf]` | `[…]` | `[…]` | `[…]` | `[…]` | `[…]` | `[…]` | `[…]` |
| restic außer Haus | 14 T. täglich / 18 T. wöchentlich / 0 monatlich (S-2) | `[restic-loeschvorschau]` | `[…]` | `[…]` | `[…]` | `[…]` | `[…]` | `[…]` | `[…]` |
| Objektversionen Altbestand | max. 5 T. | `[Speicherkonto]` | `[…]` | `[…]` | `[…]` | `[…]` | `[…]` | `[…]` | `[…]` |
| Lokale Serverkopien | max. 7 T. | `[Host-Prüfung]` | `[…]` | `[…]` | `[…]` | `[…]` | `[…]` | `[…]` | `[…]` |
| Rückwegkopien | max. 14 T. | `[rueckweg-loeschvorschau]` | `[…]` | `[…]` | `[…]` | `[…]` | `[…]` | `[…]` | `[…]` |
| Acronis / IONOS (OP-10) | Region `Europa` (`BER1-ARP-01`, `FRA2`), 14 Versionen / 14 T. Governance; **Endlöschfrist unbelegt** | `[Portal]` | `[…]` | `[…]` | `[…]` | `[…]` | `[…]` | `[…]` | `[…]` |

## 5. Verbleibende Wiederherstellungspunkte

- **Mindestgarantie:** Mindestens **1 nachweislich brauchbarer Wiederherstellungspunkt** bleibt erhalten (`letzteBrauchbareSicherungSchuetzen: true`, Ausnahme nur mit kritischem Alarm).
- **Verbleibende Punkte In-App (nach Lauf):** `[aus Live-Trockenlauf eintragen]`
- **Verbleibende Snapshots restic (nach S-2-Vorschau):** `[aus restic-loeschvorschau.sh eintragen]`
- **Letzte bestandene Wiederherstellungsprobe (`probe-status.json`):** `[Datum und Snapshot-Kurzkennung eintragen]`

## 6. Geschützte / gesperrte Daten und Gründe

- **Explizite Löschsperren (`loeschsperren.mjs`):** `[Anzahl aktiv / fällige Wiedervorlagen aus Live-Trockenlauf]` (mandantengebunden, ohne blinde Endlossperren; Wiedervorlage Pflicht ohne `gueltigBis`).
- **Regelstatus vorläufig:** 48 von 55 Klassen löschen nichts, bis §11-/Regelregister-Freigabe erfolgt.
- **Fachlich/gesetzlich geschützt:** gültige Qualifikationen, aktive Beauftragungen, offene Notrufe/Anträge, Wachbuch & Objektberichte (§ 21 BewachV), unklare oder offene Lohnklassen (`LOHN_AUFBEWAHRUNGSKLASSEN`), Rechnungen/Buchhaltungsbelege (§ 147 AO / § 257 HGB, `buchhaltung_getrennt`), Tarif-/Branchenwechsel.
- **Raumschutz:** geteilte `demo-*`-Räume dauerhaft ausgenommen; Räume mit Vertrag (`vertrag:<raum>:*`) und OP-09-Nebenablagen (`RESTORE_NEBENABLAGEN`: `sla:vertrag:*`, `preiswiedervorlage:*`, `vertragsbenachr:*`, `s9:*`, `s9kontakt:*`, `vorfallinformation:*`, `vertragsalarm:*`, `ki:pilot:*`) geschützt.
- **Nicht-Löschgründe (`NICHT_LOESCHGRUENDE`):** `zahlungsverzug`, `tarifueberschreitung`, `mitarbeiterueberschreitung`, `vertragskuendigung`, `vertragsende`, `paketwechsel`, `nichtnutzung`.

## 7. Rechtsgrundlagen

- DSGVO: Art. 5 Abs. 1 lit. c, e, Abs. 2 (Datenminimierung, Speicherbegrenzung, Rechenschaftspflicht), Art. 6 Abs. 1 lit. a, b, c, f, Art. 9 Abs. 2 lit. b, Art. 17, Art. 32 Abs. 1 lit. b–d, Art. 33 Abs. 5, Art. 34.
- Arbeits-, Gewerbe- und Steuerrecht: § 16 Abs. 2 ArbZG (2 Jahre Mehrarbeitsnachweise), § 17 Abs. 1 MiLoG i. V. m. § 2a SchwarzArbG (2 Jahre), § 21 BewachV (Sonderregeln, Fristtyp offen), § 257 HGB / § 147 AO (getrennt: 10 J. Handelsbücher, 8 J. Buchungsbelege / Altjahre prüfen, 6 J. Handelsbriefe), § 28f/28p SGB IV.
- Anbieterwechsel: Kapitel VI der Verordnung (EU) 2023/2854 (Data Act; 30 Tage Exportabruf, Wechselentgelt ab 12.01.2027: 0,00 €).
- Detailzuordnung je Datenklasse: `server/lib/loeschregeln.mjs` (`rechtsgrundlage`, `gesetzlich`, `fristBeginn`, `speicherorte`).

## 8. Wiederherstellbarkeit

- **10-Kategorien-Prüfliste (`restoreSchutzCheckliste`, `server/lib/sicherungen.mjs`):** `loeschungen`, `anonymisierungen`, `geloeschteKonten`, `widerrufeneMitgliedschaften`, `gesperrteZugangscodes`, `widerrufeneZweifaktoren`, `entzogeneBerechtigungen`, `sperrenVertragsstaende`, `aufbewahrungsregeln`, `op09Nebenablagen`.
- **Getrennter Zustand (`CENTRIC_ZUSTAND`):** Löschbuch (`loeschungen.json`), Widerrufbuch und Schlüsselepoche überleben ein Zurückspielen der Ablage; `zustand/` wird nie zurückgespielt.
- **In-App-Rückspielung:** `betriebWiederherstellen` wendet heutige bestätigte Regeln und Sperren erneut an (bei `CENTRIC_DATENSCHUTZLAUF=an`).
- **Sperrmerker-Puffer (`sperrmerkerMindestTage`):** Belegte maximale Auslaufzeit **+ 30 Tage Sicherheitspuffer**; bei unbelegter externer Auslaufzeit fail-closed blockiert.

## 9. Rückwege (Rollback)

1. **Vorlauf-Sicherung:** Betriebsbezogene Sicherung vor dem Datenschutzlauf (`AUFB-VORLAUF-01`, bis 7 Tage, S-3).
2. **Schalter zurücksetzen:** `CENTRIC_DATENSCHUTZLAUF` auf `vorschau` oder `aus`; Not-Aus über `CENTRIC_BETREIBER_FREIGABEN_NOTAUS=true`.
3. **In-App-Wiederherstellung:** Über `betriebWiederherstellen` mit erneuter Anwendung von Löschregeln und Sperren.
4. **Externe Sicherung (`restic` / Acronis):** Nur nach manueller Prüfung und ohne automatisches `restic forget --prune`.

## 10. Offene Pflichtnachweise vor Freigabe

- [ ] **ACRONIS-Q4:** Schriftliche IONOS-/Acronis-Bestätigung zu den geografischen Standorten von Primärspeicher und sämtlichen Replikaten (bisher nur Region `Europa`, Kennungen `BER1-ARP-01`, `FRA2` ohne unbelegte Stadtzuordnung).
- [ ] **ACRONIS-Q5:** Schriftliche Bestätigung zur maximalen Dauer bis zur endgültigen Löschung einschließlich unveränderlicher Kopien, Governance-Sperren und Replikaten (aktuell `maxEndloeschungBelegt: false`, keine 14-/28-/60-Tage-Zusage zulässig).
- [ ] **OP-02 / OP-03:** Offene Betreiber-Pflichtnachweise dokumentiert und abgeschlossen.
- [ ] **S-2 / S-5 / S-6 / S-8 Einzelfreigaben:** `restic-loeschvorschau.sh` + `restic prune --dry-run` (S-2), Löschbuch-/Restore-Abnahme (S-5), verschlüsselte Kopien/Schlüsselablage (S-6), Zählvorschau auf Kopie (S-8).
- [ ] **E-26 (`O-6`):** Live-Löschprobe für lokale Upload-Originale (≤ 24 h) und inhaltsfreie Nachweise (≤ 7 T.).
- [ ] **Rechtsprüfung Sonderklassen:** `lohnunterlagen` (HGB/AO/SGB IV) sowie `wachbuch` / `objektberichte` (§ 21 BewachV).
- [ ] **Schalter:** `GATE-LOESCHWIRKUNG` (`CENTRIC_LOESCHWIRKUNG_FREIGABE`) und `GATE-REGELREGISTER` (`CENTRIC_REGELREGISTER_WIRKSAM`) bleiben `false`, bis alle oben genannten Prüfpunkte geschlossen sind.

---

### Einmalige §11-Erstfreigabe (vom Betreiber auszufüllen)

- **Entscheidung:** `[ ] freigegeben   [ ] zurückgestellt   [ ] abgelehnt`
- **Umfang (getrennt ankreuzen):** `[ ] S-8 Datenschutzlauf (an)   [ ] S-2 restic Variante 1   [ ] S-5 Löschbuch   [ ] S-6 Kopienbereinigung   [ ] AUFB-DEMO-INDIVIDUELL-01 (14 T.)`
- **Trockenlauf-Referenz / Hash:** `[eintragen]`
- **Datum / Rolle / Nachweis:** `[eintragen — ohne Geheimnisse oder Klartext-E-Mails]`
