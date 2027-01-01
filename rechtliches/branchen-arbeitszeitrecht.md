# Arbeitszeit- und Branchenrechtsmatrix

**Status: ENTWURF — nicht veröffentlichen.** Revision R3.9, Stand 2027-01-01 (R3.8: 2026-12-31, R2: 2026-11-07). Keine Rechtsberatung, kein Kanzleigutachten (interne Betreiberprüfung in eigener Verantwortung; dauerhaftes Budget für freiwillige externe Prüfungen: 0,00 €). Die Matrix ist **keine Liste pauschal anwendbarer Regeln**: Branchenrecht gilt nur bei tatsächlichem Einrichtungstyp, Bundesland, gegebenenfalls Tarifbindung und erforderlicher Vereinbarung oder Bewilligung. Normzahlen, die in diesem Lauf nicht über amtliche Seiten gegengeprüft wurden, sind als „aus Dossier“ gekennzeichnet und vor Einsatz als Regel im Produkt zu prüfen. Das Regelregister des Produkts (`docs/REGELWERK-REGISTRY.md`, `src/regelregister.js`) bleibt die einzige Regelmaschine; Regeln ohne geprüfte Quelle dürfen nur als Hinweis, nie als zwingende Sperre erscheinen.

## 0. Vorgesehener Paketumfang (D-20) & Betreiberentscheidung 01.01.2027

- **Freigegebene Branchenpakete (8/8 Pakete auf Zustand 5 gemäß `server/lib/paketstand.mjs` / `server/lib/paketstand-basis.mjs`):** `industrie`, `pflege`, `sicherheit`, `klinik` *(seit 2026-12-19)* sowie `ambulante_pflege`, `logistik`, `werk_objektschutz`, `komplexe_wechselschicht` *(seit 2026-12-24, NEU-3A & § 6; historische Matrix `2026-12-24` führte diese 4 Pakete noch auf `g9_zustand_ist: 1` — siehe `docs/acc45/FACHNACHWEISE-ABGLEICH-2027-01-01.md`)*.
- **Zurückgestellte Pakete (13 Pakete):** ausdrücklich vom aktuellen Umfang ausgenommen. **Freizeit/Sport** liegt ausdrücklich **außerhalb des aktuellen Umfangs**.
- **Betreiberentscheidung 01.01.2027 (Selbstverwaltung & 6-Zustands-Parameter-Modell):**
  - **Klare Zuständigkeitstrennung:** Zentrale Grundstruktur und verifizierte öffentliche Vorlagen liegen beim Betreiber; betriebs-, landes-, tarif- und vertragsbezogene Einzelwerte liegen in **kundenseitiger Selbstverwaltung** (**keine persönliche Betreiberfreigabe je Kunde**).
  - **6-Zustands-Parameter-Modell:** Parameter und Regeln werden unterschieden nach `zentral_geprueft`, `betrieblich_bestaetigt`, `nicht_anwendbar`, `noch_ungeklaert`, `abgelaufen` und `bewusst_nicht_vereinbart`.
  - **Keine unnötigen globalen Aktivierungssperren:** Teilfreigaben je Regelgruppe sind zulässig; offene oder nicht öffentliche Einzelwerte verbleiben im Hinweisbetrieb (`sperrt: false`) und sperren weder die Nutzung des übrigen Pakets noch die Selbstverwaltung des Kunden. Dauerhaftes Externbudget: **`0,00 €`**.
- **Fachnachweise `FN-01` bis `FN-34` und `BP-PB35-REST-01..05`:** Vollständiger Einzelabgleich in [`docs/acc45/FACHNACHWEISE-ABGLEICH-2027-01-01.md`](../docs/acc45/FACHNACHWEISE-ABGLEICH-2027-01-01.md) (14 ausdrücklich genannte Kernpunkte: `1/14` abgeschlossen/entschieden [`FN-12`, 16 LRV weiter `wert: null`], `8/14` Hinweisbetrieb, `5/14` offen [`FN-01`, `FN-02`, `FN-16`, `FN-29`, `FN-32`]; `G4/FN-34` offen). `[OFFEN: einsatzbezogene Betreiberabnahme verbleibender offener Fachnachweise FN-01, FN-02, FN-16, FN-29, FN-32 sowie Verfahrensrichtlinie G4/FN-34]`. Kurzstand der Restpakete: `BP-PB35-REST-01` (ambulante Tourenplanung ohne Patienten-Klardaten harmonisiert), `BP-PB35-REST-02` (Logistik ohne automatische Tachografen-/> 2,5 t-Auswertung abgegrenzt), `BP-PB35-REST-03` (nicht öffentliche Tarifvolltexte ohne globale Blockade; keine passwortgeschützten PDFs im Repo), `BP-PB35-REST-04` (Konsolidierung der Restpunkte; offene Abzeichnungen bleiben ehrlich offen), `BP-PB35-REST-05` (`E7.2` JArbSchG § 13 entschieden und hart umgesetzt am `2026-12-31`; ArbZG-Wochenarbeitszeit-Monitoring als laufende Pflege). Die rechtliche und organisatorische **Einsatzverantwortung bleibt beim Kunden**.

## 1. Gemeinsame Kernregeln

| ID | Norm | Ausgangspunkt | Vorsicht bei Automatisierung | Prüfstatus |
|---|---|---|---|---|
| AZ-01 | § 3 ArbZG | 8 Stunden werktäglich; bis 10 Stunden bei Ausgleich auf durchschnittlich 8 Stunden in 6 Kalendermonaten oder 24 Wochen | Ausgleich tatsächlich rechnen; Beschäftigtengruppe | aus Dossier |
| AZ-02 | § 4 ArbZG | mehr als 6 bis 9 Stunden mindestens 30 Minuten, mehr als 9 Stunden 45 Minuten Pause; Abschnitte mindestens 15 Minuten | gewährte, nicht nur geplante Pausen | aus Dossier |
| AZ-03 | § 5 ArbZG | im Regelfall 11 Stunden Ruhezeit | Ausnahmen nur mit Tatbestand und Ausgleich | aus Dossier |
| AZ-04 | § 6 ArbZG | Nachtarbeitnehmer: eigener Ausgleichszeitraum, besondere Rechte | Definition Nachtarbeitnehmer, Kompensation | aus Dossier |
| AZ-05 | §§ 9 bis 11 ArbZG | Sonn- und Feiertagsruhe, Ausnahmen, Ersatzruhetag | Branche und Landesfeiertage; Mindestzahl freier Sonntage | aus Dossier |
| AZ-06 | § 7 ArbZG | Abweichungen durch Tarifvertrag oder Vereinbarung | kein pauschales „12 Stunden erlaubt“, kein Opt-out ohne Nachweis | aus Dossier |
| AZ-07 | § 16 Abs. 2 ArbZG | Aufzeichnung der über die werktägliche Arbeitszeit des § 3 Satz 1 hinausgehenden Arbeitszeit, Verzeichnis nach § 7 Abs. 7, Aufbewahrung mindestens zwei Jahre | nicht mit der allgemeinen Erfassungspflicht gleichsetzen | **geprüft 2026-11-07** |
| AZ-08 | § 3 Abs. 2 Nr. 1 ArbSchG; BAG, 13.09.2022, 1 ABR 22/21 | Arbeitgeber hat für eine geeignete Organisation zu sorgen und die Mittel bereitzustellen; nach dem BAG Pflicht zur Erfassung von Beginn und Ende der täglichen Arbeitszeit; Papier kann je nach Betrieb genügen | geplante und tatsächliche Zeit trennen | **geprüft 2026-11-07** |
| AZ-09 | § 87 Abs. 1 Nr. 2, 3, 6 BetrVG | Mitbestimmung bei Arbeitszeit und technischer Überwachung | Aktivierung nur nach Klärung; keine Einwilligungsfiktion | aus Dossier |

## 2. Sicherheitsdienst

Rechtsquellen: § 34a GewO, BewachV, ArbZG, Landes- und Auftraggeberanforderungen, einschlägige Tarifverträge nur in ihrem Geltungsbereich.

- WB-1: Aufbewahrung getrennt behandeln für Wachbuchereignisse, Personendaten der Wachpersonen, Verträge, Dienstanweisungen, Versicherungs- und Waffenunterlagen. § 21 BewachV spricht von „Aufzeichnungen“ und knüpft Fristen an Entstehung, Vertragsende oder Ende des Beschäftigungsverhältnisses (**geprüft**, Einzelheiten `loeschkonzept.md`). Ob ein Wachbuchereignis eine solche Aufzeichnung ist, entscheidet die Rechtsnatur je Eintrag. [ZU_KLAEREN]
- WB-2: Der Auftraggeber ist keine Rolle der Anwendung (extern, ohne Zugang). Weitergabe von Wachbuch- und Objektberichtsinhalten nur nach Zweck-, Vertrags- und Datenschutzprüfung.
- WB-3: Berichtigung und Anonymisierung ohne Vernichtung relevanter Belege und ohne Identifizierbarkeit über Kennungen oder Verlauf.
- WB-4: Bereitschaftsdienst und Rufbereitschaft trennen; Bereitschaftsdienst gilt grundsätzlich als Arbeitszeit, bei Rufbereitschaft Inanspruchnahmen und Ruhezeit gesondert rechnen. [aus Dossier]
- WB-5: Keine Tarifwerte (z. B. Verbandstarife) als bundesweit gesetzlich behaupten. Öffentliche Tarifquellen ohne bestätigte betriebsspezifische Werte (z. B. BDSW Sicherheitsdienst in `server/lib/tarifdaten/bdsw-quellen-2026-2027.mjs` und `TARIFVORLAGEN_GERUESTE`, T1–T10-Einordnung in `server/lib/tarifdaten/quellen-klassifikation-2027.mjs`) werden als **`wert: null`-Grundgerüste** im Status `vorlaeufig` geführt, bis Kunde bzw. Rechtsprüfung die konkreten Werte befüllt.

## 3. Pflege, Klinik, Rettung

Rechtsquellen: § 113c SGB XI (vollstationäre Pflege), Landesrecht, gegebenenfalls Pflegepersonaluntergrenzen-Verordnung und PPP-RL, § 7 Abs. 2 ArbZG, Tarif- und AVR-Werke.

- § 113c SGB XI (**geprüft**): regelt die Personalbemessung in vollstationären Pflegeeinrichtungen für Pflegesatzvereinbarungen mit Anhaltswerten in Vollzeitäquivalenten je Pflegebedürftigen des Pflegegrads 1 bis 5, getrennt nach Hilfskräften, Hilfskräften mit einjähriger Ausbildung und Fachkräften. Daraus ist **keine einheitliche Schichtmindestbesetzung** ableitbar; Einrichtungstyp, Pflegesatzvereinbarung und Landesrahmen sind maßgeblich. Vorlagen ohne bestätigte Werte (z. B. nicht öffentliche AVR-Diakonie-Werte und §-113c-PeBeM-Anhaltswerte in `server/lib/tarifdaten/avr-diakonie-quellen-2026-2027.mjs`, `pflege-pebem-quellen-2026-2027.mjs` und `TARIFVORLAGEN_GERUESTE`, klassifiziert in `quellen-klassifikation-2027.mjs`) sind ausschließlich als **`wert: null` / `anhaltswerte: null`-Grundgerüste** im Status `vorlaeufig` zu kennzeichnen, bis Kunde bzw. Rechtsprüfung die konkreten Werte befüllt.
- Pflegeassistenz und Fachkraft sind nicht synonym; landesrechtliche Qualifikation festhalten.
- Bereitschaft, Inanspruchnahme während Rufbereitschaft und Ruhezeitausgleich nach § 7 ArbZG nur mit echter Tarif- oder Rechtsgrundlage rechnen.
- Gesundheits- und Schutzdaten rollenrestriktiv und datensparsam.
- PpUGV und PPP-RL: Geltung je Einrichtung, nicht gegengeprüft (`rechtsquellen.md`: `7. PpUGVÄndV` in Kraft `10.11.2026`, G-BA PPP-RL Beschluss `17.12.2026`, BMG nicht beanstandet `22.12.2026`, **BAnz-Veröffentlichung offen**). [ZU_KLAEREN]

## 4. Produktion, Logistik, Handel, Gastronomie

- **Industrie `q2` / `STAPLER` (D-20, konsolidierter Entwurfswortlaut):** „Flurförderzeuge mit Fahrersitz oder Fahrerstand dürfen selbständig nur von geeigneten, ausgebildeten und nachweislich befähigten Personen ab 18 Jahren mit schriftlicher Beauftragung geführt werden. Die betriebs- und gerätebezogene Unterweisung erfolgt vor Einsatz und regelmäßig, mindestens jährlich.“
  - **Klare Trennung der drei Nachweisbestandteile** (nicht als einzelnes 12-Monats-Ablaufdatum vermischen):
    1. **Unbefristeter Ausbildungsnachweis:** Eignungs-/Befähigungsnachweis („Staplerschein“) läuft nicht automatisch nach 12 Monaten ab.
    2. **Schriftliche Beauftragung ab 18 Jahren:** betriebs- und gerätebezogene Beauftragung durch den Arbeitgeber.
    3. **Jährliche Unterweisung:** betriebs- und gerätebezogene Unterweisung vor Einsatz und regelmäßig, mindestens jährlich.
  - *Technischer Code-Abgleich von `STAPLER` in `server/lib/branchen.mjs` auf diese Dreiteilung (`gueltigMonate: null`, `ausbildungUnbefristet: true`, `beauftragungErforderlich: true`, `mindestalterJahre: 18`, `unterweisungIntervallMonate: 12`, `nachweisPflicht: true`) ist im Branchen-/Tarif-PR umgesetzt; [OFFEN: `FN-01` bis `FN-34` als Entwurfsgrundlage, Einsatzverantwortung beim Kunden.]*
- ArbZG-Grundregeln anwenden; Sonn- und Feiertagsausnahmen und behördliche Bewilligungen nicht aus der Branche ableiten.
- Betriebsvereinbarungen zu Schicht und Wochenende je Betrieb dokumentieren; Zuschläge sind keine gesetzlichen Mindestwerte.
- Lenk- und Ruhezeiten für Fahrpersonal nur für tatsächlich erfasste Fahrzeug- und Personengruppen aktivieren; eigene Nachweise und Importe.
- Schutzrecht (MuSchG, JArbSchG, SGB IX): fachliche Einschränkungen nur mit Mindestdatenerhebung; keine unzulässigen Angaben im Plan. [aus Dossier]

## 5. Fachliche Abnahmetests (unabhängig vom Code)

| ID | Eingabe | Erwartete Einordnung |
|---|---|---|
| FACH-01 | 10-Stunden-Schicht ohne dokumentierte Pause | nicht automatisch konform; § 3 und § 4 prüfen |
| FACH-02 | 10 Stunden, Ausgleich im Zeitraum über 8 Stunden | § 3-Befund, keine pauschale Freigabe |
| FACH-03 | 11 Stunden Ruhe nach Dienstende | Regelfall erfüllt, Gruppenregel ggf. weiter prüfen |
| FACH-04 | 9 Stunden Ruhe in der Pflege ohne Tarif- oder Ausgleichsnachweis | nicht aus Branche ableiten; Prüfbefund |
| FACH-05 | Rufbereitschaft mit Einsatz über Tageswechsel | Inanspruchnahme und neue Ruhezeit gesondert |
| FACH-06 | Wachbuch- oder BewachV-Beleg älter als 24 Monate | andere Aufbewahrungslogik; nicht automatisch löschen |
| FACH-07 | Pflegeassistenz als Fachkraft gemeldet | ohne Qualifikationsnachweis nicht gleichsetzen |
| FACH-08 | Planfreigabe mit unbestätigtem Tarifvertrag | Regel „vorläufig“, keine ungesicherte Verstoßbehauptung |
| FACH-09 | Schwangerschaftsbezogene Daten für beliebige Kollegen sichtbar | unzulässige Offenbarung; Fehlberechtigung |
| FACH-10 | Nachtarbeitsausgleich über Normalzeitraum statt § 6 | Sonderregel Nachtarbeitnehmer beachten |
