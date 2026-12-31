# Datenschutz-Folgenabschätzung (DSFA) gem. Art. 35 DSGVO — Lokale Altplan-Dokumentenverarbeitung (`WP:E-26`, IDs `55-F7B` / `58`)

> **STATUS: ENTWURF / ARBEITSVORLAGE ZUR RECHTLICHEN PRÜFUNG UND FREIGABE — NOCH NICHT VOM BETREIBER ODER VERANTWORTLICHEN UNTERZEICHNET (`NICHT FREIGEGEBEN`).**
>
> **Wichtiger Hinweis zur Einordnung:**
> Dieses Dokument ist eine technisch gegen den Quelltext abgeglichene DSFA-Arbeitsvorlage gem. Art. 35 Abs. 7 DSGVO für den **ausschließlich lokalen 0-€-Verarbeitungsweg** des Altplan-Dokumentenimports (`55-F7B` / Funktion `58`). Es stellt **keine Rechtsberatung** und **kein abgeschlossenes Gutachten** einer Kanzlei oder einer/eines Datenschutzbeauftragten dar. Es täuscht keine erteilte Freigabe vor:
> - Empfohlener Freigabeumfang (Betreiberabschluss `E-26`): *„Lokale Vorschau und geprüfte Übernahme. Keine externe Übermittlung der Quelldokumente. Unterlagen mit Gesundheits- oder anderen ausgeschlossenen Angaben sind nicht zugelassen.“*
> - Bis zum Abschluss von `O-1` bis `O-6` und der persönlichen Unterzeichnung gilt **manuelle Erfassung**. Lokale OCR (`55-F7B` / `58`) und Google Gemini (`E-25`) haben **streng getrennte Freigaben** (`0` Übermittlung hochgeladener Originaldokumente an Google oder andere externe Dienste).
> - Im Produktivcode ([`../../server/funktionen/altplan-upload.mjs`](../../server/funktionen/altplan-upload.mjs)) bleiben `ALTPLAN_UPLOAD_AN = false`, `CENTRIC_ALTPLAN_UPLOAD_LOKAL` ungesetzt/geschlossen und `CENTRIC_DOK_DSFA_FREIGABE = false` (`klasse: "freigabepflichtig"`, Gate `G3`) **hart geschlossen**.
> - Im Kundenbetrieb ist der jeweilige Kunde (Arbeitgeber) Verantwortlicher gem. Art. 4 Nr. 7 DSGVO und für die Durchführung sowie Freigabe der DSFA für seinen konkreten Betriebseinsatz zuständig (vgl. [`../../rechtliches/dsfa-screening.md`](../../rechtliches/dsfa-screening.md) und [`../acc45/extern/DSFA-GLIEDERUNG.md`](../acc45/extern/DSFA-GLIEDERUNG.md)); der Betreiber von CENTRIC unterstützt als Auftragsverarbeiter gem. Art. 28 Abs. 3 lit. f DSGVO.

| Dokumentmetadaten | Wert |
|---|---|
| Arbeitspaket / Funktions-IDs | `WP:E-26` · `55-F7B` / Funktion `58` (Lokaler Altplan-Dokumentenimport mit Quarantäne-, Malware- und OCR-Sidecars) |
| Konsolidierter E-26-Entwurfsvermerk (31.12.2026) | „Lokale Vorschau und geprüfte Übernahme. Keine externe Übermittlung der Quelldokumente. Unterlagen mit Gesundheits- oder anderen ausgeschlossenen Angaben sind nicht zugelassen.“ Freigabe für echte Dokumente erst nach den Auflagen O-1 bis O-6 (Kundenweisung, Host-Speicherschutz, geprüfte und aktuelle Signaturquelle, Kunden-AVV/Erforderlichkeit/Mitbestimmung/DSFA je Einsatz, G3-Freigabe und Betriebsnachweis der Löschung); bis dahin manuelle Erfassung. **Lokale OCR und Gemini haben getrennte Freigaben.** |
| Dokumentstatus | **ENTWURF — NICHT FREIGEGEBEN** (Freigabezeile in Abschnitt 7 unausgefüllt) |
| Technischer Referenzstand | Branch `wave22/e5-o5-altplan-upload` (Basis `1afa1ffd4`, inkl. `PROD-37` / Wave 27–30, PR `#1038` / `8780b9a88`, `b5737805b`, PR `#1087` / `d3f1e0e24`, PR `#1106` / `c86ab4d76` und `O-5 Option B` `CENTRIC_DOK_DSFA_FREIGABE`; `ALTPLAN_UPLOAD_AN = false` unveränderlich; Code-Defaults `CENTRIC_DOK_FAIL_CLOSED_SCANNER = false`, `CENTRIC_DOK_ERZWINGE_DSFA = false` und `CENTRIC_DOK_DSFA_FREIGABE = false`, in der gehärteten Live-`.env` auf `CENTRIC_DOK_FAIL_CLOSED_SCANNER=true` und `CENTRIC_DOK_ERZWINGE_DSFA=true` gesetzt; `CENTRIC_ALTPLAN_UPLOAD_LOKAL` ungesetzt/geschlossen) |
| Externe KI- / Cloud-Anbieter (`E-25`) | **Vollständig ausgeschlossen** (`0` Transfer hochgeladener Quelldokumente an Google/Externe, `keineExterneUebertragung: true`, `monatsbudget: 0 €`, `dok-isoliert` mit `internal: true`; getrennte Freigabe von Gemini `E-25`) |
| Verwandte Unterlagen | [`../acc45/extern/DSFA-GLIEDERUNG.md`](../acc45/extern/DSFA-GLIEDERUNG.md), [`../../rechtliches/dsfa-screening.md`](../../rechtliches/dsfa-screening.md), [`../../rechtliches/loeschkonzept.md`](../../rechtliches/loeschkonzept.md), [`../legal/DATENFLUSSBERICHT.md`](../legal/DATENFLUSSBERICHT.md), [`../../deploy/dok-lokal/README.md`](../../deploy/dok-lokal/README.md) |

---

## 1. Schwellenwertanalyse & Rollenverteilung (Art. 35 Abs. 1, 3 DSGVO)

### 1.1 Warum eine DSFA für `55-F7B` / `58` durchgeführt wird

Obwohl der lokale Verarbeitungsweg keine Daten an externe KI-Anbieter übermittelt, sprechen mehrere Kriterien des Art. 35 Abs. 1, 3 DSGVO sowie der EDSA-Leitlinien (WP 248 Rev. 01) für die Durchführung einer vollständigen DSFA vor einer Freischaltung:

1. **Abhängigkeitsverhältnis im Beschäftigtenkontext:** Betroffene sind Beschäftigte (schutzwürdige Betroffenengruppe im Arbeitsverhältnis).
2. **Mögliche besondere Kategorien personenbezogener Daten (Art. 9 Abs. 1 DSGVO):** Historische Dienst- und Schichtpläne (PDF-Scans, Fotos, Tabellen aus Pflege, Klinik, Rettungsdienst oder Sicherheitsgewerbe) enthalten in der Praxis häufig unstrukturierte Zusatzvermerke wie Krankheits-/AU-Kennzeichnungen, Mutterschutz- oder Jugendarbeitsschutzhinweise, BEM-Vermerke oder Schwerbehinderten-Zusatzurlaub.
3. **Automatisierte optische Texterkennung (OCR) auf Dokumentuploads:** Die Konvertierung von Bild-/PDF-Dokumenten in strukturierte Schichtzuordnungen birgt bei Fehlklassifikation oder unzureichender Isolierung Risiken für Vertraulichkeit, Datenrichtigkeit und Zweckbindung.

### 1.2 Rollenverteilung (vom Betreiber / Kunden vor Freigabe auszufüllen)

| Rolle gem. DSGVO | Im SaaS-Kundenbetrieb | Im eigenen Test-/Pilotbetrieb des Betreibers (`E-31`) | Konkrete Benennung |
|---|---|---|---|
| Verantwortlicher (Art. 4 Nr. 7) | Jeweiliger Kunde (Arbeitgeber) | Betreiber von CENTRIC (nur synthetische Testdaten vor Freigabe) | `<Vom Verantwortlichen / Betreiber einzutragen>` |
| Auftragsverarbeiter (Art. 28) | Betreiber von CENTRIC (AVV erforderlich, `E-18`) | Hoster des Zielsystems (VPS-Infrastruktur, siehe [`../legal/DATENFLUSSBERICHT.md`](../legal/DATENFLUSSBERICHT.md)) | `<Vom Betreiber nach interner Prüfung E-18 (0,00 € Externbudget) einzutragen>` |
| Datenschutzbeauftragte(r) (Art. 37–39) | DSB des Kunden bzw. des Betreibers (Bestellpflicht prüfen, `E-30`) | DSB / externe Rechtsberatung des Betreibers | `<Name / Kontakt oder Ergebnis der Bestellpflichtprüfung einzutragen>` |

---

## 2. Systematische Beschreibung der Verarbeitungsvorgänge und Zwecke (Art. 35 Abs. 7 lit. a DSGVO)

### 2.1 Verarbeitungszweck und Funktionsgrenze

- **Zweck:** Unterstützung berechtigter Planungsverantwortlicher (`leitung`, `planer`) bei der Übernahme bestehender Alt-Dienstpläne in einen **rein vorläufigen Dienstplan-Entwurf** (`uebernahmeModus: "nur_vorschau"`, `ueberschreibtProduktivplan: false`).
- **Keine autonome Planwirkung:** Weder die OCR-Engine noch die Zuordnungsheuristik veröffentlicht oder überschreibt einen aktiven Dienstplan. Jede Übernahme erfordert eine explizite menschliche Prüfung und Bestätigung sowie die reguläre deterministische Arbeitszeit-/Schutzprüfung des Kernsystems.
- **Strikte Abgrenzung zu `E-25` (externe KI-Anbieter):** Diese DSFA deckt **ausschließlich** die lokale Verarbeitung innerhalb der isolierten Container `centric-dp-web`, `centric-dok-clamav` und `centric-dok-ocr-lokal` ab. Eine Anbindung externer LLM-/Vision-Dienste findet nicht statt (`monatsbudget: 0`).

### 2.2 Betroffene Personen und Datenkategorien

| Kategorie | Betroffene | Mögliche Einzelangaben im Upload-Dokument | Behandlung in der Pipeline |
|---|---|---|---|
| Planungs- und Stammdaten | Beschäftigte des Mandanten | Vor-/Nachname, Kurzzeichen, Schichtkürzel, Datum, Einsatzzeiten, Bereich/Qualifikation | Nur mandantenintern für Entwurfszuordnung gegen vorhandenen Personalstamm abgeglichen |
| Identifikations- und Kontaktdaten (unbeabsichtigt im Altplan) | Beschäftigte, ggf. Dritte (Randnotizen) | Personalnummer, Telefonnummer, E-Mail-Adresse, Geburtsdatum, IBAN, SVNR, Steuer-ID | Deterministische Textschwärzung über [`../../server/lib/intelligence/upload/schwaerzung.mjs`](../../server/lib/intelligence/upload/schwaerzung.mjs) (`[PERSON-n]`, `[IBAN_ENTFERNT]`, `[SVNR_ENTFERNT]`, `[STEUER_ID_ENTFERNT]`, `[GEBURTSDATUM_ENTFERNT]`, `[EMAIL_ENTFERNT]`, `[TELEFON_ENTFERNT]`, `[PERSONALNUMMER_ENTFERNT]`) |
| Besondere Kategorien (Art. 9 DSGVO, **ausgeschlossen**) | Einzelne Beschäftigte | Hinweise auf Krankheit/AU, Schwangerschaft/Mutterschutz, Schwerbehinderung in Freitextspalten | **Nicht zugelassen** (Kundenweisung `O-1`); werden **nicht** in Gesundheitsfelder übernommen; Zuordnungslogik wertet nur bekannte Dienst-/Schichtkürzel aus; Rohdokument wird nach Übernahme/Abbruch/Fristablauf sofort gelöscht |
| Dateimetadaten | Ersteller des Dokuments / Aufnahmegerät | Ursprünglicher Dateiname, EXIF-/GPS-/Kamera-/XMP-Metadaten in Fotos | Dateiname wird am Eingang verworfen (`ERLAUBTE_DATEI_FELDER = {"mime", "bytes"}`); Bildmetadaten werden durch `bildMetadatenBereinigen` (`metadaten.mjs`) entfernt |
| Betriebs- und Sicherheitsprotokoll (`Spur` / Audit `U8`) | Hochladende Rolle (pseudonymisiert auf Betriebsebene) | `art`, `rolle`, `betrieb` (12-Hex-Hash), `objekt`, `zustand`, `typ`, `groesse`, `anlass`, `code` | Strikte Positivliste in [`../../server/lib/intelligence/upload/dienst.mjs`](../../server/lib/intelligence/upload/dienst.mjs) — niemals Dateiname, Personenkennung oder Dokumentinhalt |

### 2.3 Technischer Datenfluss und Lebenszyklus (Code-Belege)

1. **Authentifizierung, Rollen- und Schalterprüfung** ([`../../server/funktionen/altplan-upload.mjs`](../../server/funktionen/altplan-upload.mjs)):
   - Produktivvorgabe `ALTPLAN_UPLOAD_AN = false` liefert `404 UPLOAD_AUS`; `CENTRIC_DOK_DSFA_FREIGABE` (Vorgabe `false`, `klasse: "freigabepflichtig"` in `RELEASE-SCHALTER.json`) schaltet `dsfaFreigabe` nur bei exakt `"true"` frei und lässt `ocrAdapter`/`lokalAdapter` fest auf `dsfaFreigabe: false` (`0` Google-/Extern-Freigabe).
   - Bei `CENTRIC_DOK_ERZWINGE_DSFA=true` und fehlender oder ungültiger `CENTRIC_DOK_DSFA_FREIGABE` antworten `POST /api/altplan-upload` (vor Rumpflesung und Quarantäne) sowie `POST /api/altplan-upload/:id/freigeben` fail-closed mit `503 UPLOAD_DSFA_AUSSTEHEND`; `DELETE /api/altplan-upload/:id` bleibt für kontrollierte Löschung offen.
   - Nur authentifizierte Arbeitssitzungen desselben Mandanten mit Rolle `leitung` oder `planer` (`org.edit` bzw. `plan.edit.all`), aktiver 2FA (sofern rollenpflichtig), gültigem `Origin`-Header und freier Rate-Limit-Bremse (`altplanupload`); Demo-, Betreiber-, Betriebsrat-, Support-, Platzhalter- und Sicherungssitzungen werden mit `403 UPLOAD_ROLLE` abgewiesen. Greift der KI-Notschalter (`kiNotschalterGreift`), antwortet der Endpunkt mit `404`.
2. **Vorab-Eingangsprüfung vor Quarantäne und vor jedem Sidecar-Kontakt** ([`../../server/lib/intelligence/upload/grenzen.mjs`](../../server/lib/intelligence/upload/grenzen.mjs), [`../../server/lib/intelligence/lokal-dokument/strukturpruefung.mjs`](../../server/lib/intelligence/lokal-dokument/strukturpruefung.mjs)):
   - Harte Größenobergrenze: `1 Byte` bis `10 MiB` (`UPLOAD_GRENZEN.bytesMax = 10_485_760`), Kontingente `offenJePerson = 5`, `dateienJeBetrieb = 20`, `bytesJeBetrieb = 50 MiB`.
   - Strikter Abgleich von `Content-Type` und Magic-Bytes (`%PDF-`, PNG-Signatur, JPEG-Signatur; im lokalen Tabellenmodus zusätzlich UTF-8-CSV ohne Binär-/Script-Anteil und begrenztes XLSX-ZIP ohne ZIP64/Verschlüsselung/Kompressionsbombe).
   - Abweisung aktiver PDF-Elemente (Parität aller **19 Schlüsselwörter** inkl. `/JavaScript`, `/JS`, `/OpenAction`, `/Launch`, `/EmbeddedFile`, `/EmbeddedFiles`, `/AA`, `/RichMedia`, `/XFA`, `/SubmitForm`, `/ImportData`, `/GoToR`, `/GoToE`, `/ResetForm`, `/Rendition`, `/Sound`, `/Movie`, `/Filespec`, `/GoTo3DView` samt `#xx`-Hex-Maskierung in `grenzen.mjs`, `strukturpruefung.mjs` und `ocr-lokal/server.mjs`), XLSX-Makros (`vbaProject.bin`, `activeX`, `oleObject`) und XXE-Konstrukten (`<!DOCTYPE`, `<!ENTITY`).
3. **Mandantenisolierte, persistierte Quarantäne** ([`../../server/funktionen/altplan-upload.mjs`](../../server/funktionen/altplan-upload.mjs), [`../../server/lib/intelligence/quarantaene/speicher.mjs`](../../server/lib/intelligence/quarantaene/speicher.mjs), [`../../server/lib/intelligence/upload/dienst.mjs`](../../server/lib/intelligence/upload/dienst.mjs)):
   - Produktiv im HTTP-Handler über `erzeugeAblageQuarantaeneSpeicher` auf [`../../server/lib/ablage.mjs`](../../server/lib/ablage.mjs) (`getStore({ name: "centric", consistency: "strong" })`, fail-closed ohne RAM-Rückfall) unter `f7b:<mandantHash24>:<objektId>` gespeichert (Dateibytes Base64-kodiert unter `__f7bBytes`; damit bis zur Löschung bzw. zum Fristablauf im `CENTRIC_DATEN`-Umfang und ggf. in Host-/Restic-Sicherungen enthalten). `quarantaene/speicher.mjs` liefert nur den Schlüsselpräfix und die In-Memory-Attrappe für Tests/Entwicklung.
   - Kryptografische Inhaltsbindung mittels SHA-256 (`U6`) und strenger Zustandsautomat `neu → geprueft → freigegeben → verworfen` (`U5`).
4. **Malware-Prüfung im isolierten Sidecar `clamav-lokal`** ([`../../deploy/compose.dok-lokal.yml`](../../deploy/compose.dok-lokal.yml), [`../../deploy/dok-lokal/clamav-lokal/Dockerfile`](../../deploy/dok-lokal/clamav-lokal/Dockerfile), [`../../server/lib/intelligence/lokal-dokument/sidecar.mjs`](../../server/lib/intelligence/lokal-dokument/sidecar.mjs)):
   - Übertragung der Dateibytes ausschließlich über das interne Docker-Netz `dok-isoliert` (`internal: true`) per TCP `zINSTREAM` an `clamav:3310` (strikte Host-Allowlist, harte Wanduhr-Frist).
   - Container läuft als Non-Root `100:101`, `read_only: true`, `cap_drop: [ALL]`, `no-new-privileges:true`, `pids_limit: 64`, `mem_limit: 1536m`, `memswap_limit: 1536m`, `cpus: "1.0"`, `CLAMAV_NO_FRESHCLAM=true` (ohne `freshclam`-Binary, Signaturen nur `:ro`).
   - Bei Befall (`FOUND`) oder manipuliertem Hash werden die Dateibytes sofort genullt (`bytes: null`, `zustand: "verworfen"`, `grund: "scan_befall"`), ohne Signaturnamen nach außen offenzulegen. Auch nach sauberem ClamAV-Befund läuft zusätzlich die lokale Struktur-/Aktivinhaltsprüfung (Tiefenverteidigung).
5. **Optische Texterkennung im isolierten Sidecar `ocr-lokal`** ([`../../deploy/dok-lokal/ocr-lokal/Dockerfile`](../../deploy/dok-lokal/ocr-lokal/Dockerfile), [`../../deploy/dok-lokal/ocr-lokal/server.mjs`](../../deploy/dok-lokal/ocr-lokal/server.mjs)):
   - Interner HTTP-Aufruf `POST http://ocr-lokal:8080/ocr` mit `redirect: "error"` über `dok-isoliert`.
   - Container läuft als Non-Root `1000:1000`, `read_only: true`, `cap_drop: [ALL]`, `no-new-privileges:true`, `pids_limit: 64`, `mem_limit: 768m`, `memswap_limit: 768m`, `OMP_THREAD_LIMIT=1`.
   - Temporäre Dateien entstehen ausschließlich in einem anfragebezogenen `0700`-Verzeichnis auf dem RAM-`tmpfs` `/tmp` (`size=128m,noexec,nosuid,nodev`, `OCR_MAX_GLEICHZEITIG=1`), werden ausschließlich per `execFile` (`shell: false`, Array-Argumente) an `pdfinfo`, `pdftoppm` (`PDF_SEITEN_MAX = 20`) und `tesseract` (`-l deu --psm 6 tsv`, `OCR_TIMEOUT_MS = 30000`) übergeben und im `finally`-Block sofort rekursiv gelöscht.
   - `ocr-lokal` protokolliert keinerlei Dokumentinhalte, Dateipfade oder Werkzeug-Ausgaben. *Transparenzhinweis EXIF:* `extrahiereDokument` ([`../../server/lib/intelligence/lokal-dokument/sidecar.mjs`](../../server/lib/intelligence/lokal-dokument/sidecar.mjs)) bereinigt PNG-/JPEG-Bytes vor dem internen Transfer über `dok-isoliert` fail-closed mittels `bildMetadatenBereinigen`; schlägt die Bereinigung fehl (`ok: false`), wird mit `UPLOAD_METADATEN` abgebrochen, sodass keine unbereinigten Bildbytes an `ocr-lokal` gesendet werden.
6. **Deterministische PII-/Klarnamen-Schwärzung & Löschung** ([`../../server/lib/intelligence/upload/schwaerzung.mjs`](../../server/lib/intelligence/upload/schwaerzung.mjs), [`../../server/lib/intelligence/upload/dienst.mjs`](../../server/lib/intelligence/upload/dienst.mjs)):
   - Extrahierter Text durchläuft die lineare, backtracking-freie Schwärzung für Klarnamen und sensible Kennungen; für Bilddateien steht zusätzlich die geometrische Box-Schwärzung + Metadatenentfernung bereit.
   - **Speicherbegrenzung (`U7`, `E-16`):** Sofortige Löschung (`bytes = null`) bei bestätigter Übernahme (`uebernommen`), Nutzerabbruch (`DELETE`), Malware-/Aktivbefund (`scan_befall`), wiederholtem Scannerausfall (`scan_unmoeglich` nach `scanVersucheMax = 3`) sowie automatisch nach Ablauf der Quarantänefrist (Vorgabe `24 Stunden`, unüberschreitbare Handobergrenze `7 Tage` = `UPLOAD_GRENZEN.fristMaxMs`). Der inhaltsleere Verwerfungsnachweis wird nach spätestens `7 Tagen` vollständig entfernt.

---

## 3. Bewertung der Notwendigkeit und Verhältnismäßigkeit (Art. 35 Abs. 7 lit. b DSGVO)

### 3.1 Geeignetheit, Erforderlichkeit und mildere Mittel

| Geprüfte Alternative | Datenschutzrechtliche Bewertung | Umsetzung in CENTRIC |
|---|---|---|
| **1. Strukturierter Dateiimport (CSV/XLSX) ohne Scan/OCR** | **Mildestes Mittel**, sofern das Vorsystem strukturierte Tabellen exportieren kann (keine Bild-/Freitext-Artefakte). | Bereits deterministisch vorhanden; Kunden sind organisatorisch anzuweisen, strukturierte Exporte gegenüber PDF-/Foto-Scans vorzuziehen. |
| **2. Manuelle Planeingabe ohne Dokumentenupload** | Kein Dokumentenupload erforderlich, aber hoher manueller Übertragungsaufwand und Tippfehlerrisiko bei Bestandsübernahme. | Jederzeit uneingeschränkt nutzbar; `55-F7B` ist rein optional. |
| **3. Lokale, netzwerkisolierte 0-€-Sidecars (`clamav-lokal` + `ocr-lokal`)** | **Gewähltes milderes Mittel für PDF-/Bild-Altpläne:** Vermeidet jede Übermittlung an externe Cloud-/KI-Anbieter (`E-25`), Drittlandtransfers und externes Modelltraining. | Gegenstand dieser DSFA; OCR-Zwischendateien ausschließlich im RAM-`tmpfs`; Quarantäneobjekte im HTTP-Handler persistiert über `ablage.mjs` bis zur sofortigen Löschung/Verwerfung bzw. zum Fristablauf. |
| **4. Externe Cloud-Vision-/LLM-API (`E-25`)** | Höhere Eingriffstiefe (externer Auftragsverarbeiter, ggf. Drittlandbezug, AVV/ZDR-Nachweispflicht). | Im Produktivcode gesperrt und **nicht** Teil dieser Freigabevorlage. |

### 3.2 Rechtsgrundlagen (rechtlich zu prüfen)

> **Interner Prüfauftrag / Betreiberprüfung (`0,00 €` Externbudget; gesetzliche Pflichten z. B. Art. 37 DSGVO / § 38 BDSG oder DSB des Kunden bleiben unberührt; `E-18`, `E-26`, `E-30`):** Die nachfolgenden Rechtsgrundlagen sind vor Produktivfreigabe durch den jeweiligen Verantwortlichen rechtlich zu bestätigen:

- **Beschäftigtendaten zur Durchführung des Beschäftigungsverhältnisses (Schichtplanung):** Art. 6 Abs. 1 lit. b DSGVO i. V. m. § 26 Abs. 1 Satz 1 BDSG (bzw. einschlägiges Landes-/Kirchenarbeitsdatenschutzrecht des Kunden).
- **Unbeabsichtigt auf Altplänen enthaltene Angaben nach Art. 9 Abs. 1 DSGVO:** Grundsätzlich **Verbot der Erhebung nicht erforderlicher Gesundheits-/Diagnosedaten** (organisatorische Pflicht zur Vorab-Abdeckung bzw. Nutzung neutraler Planansichten ohne Krankheitsgründe); soweit arbeitsrechtliche Schutzmerkmale (z. B. Mutterschutz-/Jugendarbeitsschutz-Einsatzgrenzen) betroffen sind, Prüfung nach Art. 9 Abs. 2 lit. b DSGVO i. V. m. § 26 Abs. 3 BDSG durch den Kunden.
- **Kollektivrechtliche Mitbestimmung:** Beim Kunden vor Aktivierung zu klären (insb. § 87 Abs. 1 Nr. 6 BetrVG bzw. Personalvertretungsrecht / MAVO; Muster-Unterlage unter [`../intelligence/MUSTER-BETRIEBSVEREINBARUNG.md`](../intelligence/MUSTER-BETRIEBSVEREINBARUNG.md), `E-28`).

### 3.3 Betroffenenrechte und Ausschluss automatisierter Einzelentscheidungen (Art. 12–22 DSGVO)

- **Transparenz (Art. 13/14 DSGVO):** Vor Aktivierung in den Datenschutzhinweisen des Kunden / der Anwendung zu ergänzen (Zweck: einmalige Altplan-Entwurfsübernahme, lokale Verarbeitung ohne Drittanbieter, maximale Quarantänedauer 24 h / max. 7 Tage).
- **Auskunft, Berichtigung, Löschung (Art. 15–17 DSGVO):** Quarantäneobjekte sind über `DELETE /api/altplan-upload/:id` sofort löschbar und werden spätestens nach Fristablauf automatisch geleert bzw. entfernt (Auswirkungen auf Backups/Restic siehe `R-05` / `O-2`); übernommene Plandaten unterliegen den regulären Auskunfts-, Berichtigungs- und Löschfunktionen (`auskunft.mjs`, `datenschutzlauf.mjs`).
- **Art. 22 DSGVO:** Keine automatisierte Entscheidung mit Rechtswirkung oder erheblicher Beeinträchtigung — das Ergebnis ist ausschließlich ein unverbindlicher Entwurfsvorschlag für `leitung`/`planer`.

---

## 4. Risikobewertung für Rechte und Freiheiten der Betroffenen (Art. 35 Abs. 7 lit. c DSGVO)

Skala für Eintrittswahrscheinlichkeit (**EW**) und Schadensschwere (**SW**): *gering* · *mittel* · *hoch*.

| ID | Risikoszenario & Betroffenengruppe | EW / SW (ohne TOM) | Implementierte technische & organisatorische Maßnahmen (Code-Beleg) | Rest-EW / Rest-SW (mit TOM) |
|---|---|---|---|---|
| **R-01** | **Mandantenbruch oder unbefugter Rollenzugriff** auf hochgeladene Altpläne anderer Betriebe oder durch nicht berechtigte Rollen | mittel / hoch | Serverseitige Sitzungs- und Rollenprüfung (`leitung`, `planer`), 2FA-Pflichtprüfung, Mandanten-Präfix `f7b:<mandantHash24>:<id>` im Quarantänespeicher (`U3`), identische `404`-Antwort bei fremden IDs, keine Herausgabe von Rohbytes über HTTP-Statusrouten (`altplan-upload.mjs`, `dienst.mjs`). | gering / mittel |
| **R-02** | **Offenlegung von Art.-9-Angaben oder sensiblen Kennungen (IBAN, SVNR, Geburtsdatum)** in Vorschauen, Anwendungslogs oder Fehlermeldungen | hoch / hoch | Deterministische Schwärzung (`schwaerzung.mjs`), geometrische Box-Schwärzung + EXIF-Bereinigung (`metadaten.mjs`), 0 Inhalts-/PII-Logging in `ocr-lokal/server.mjs` und Weißlisten-Audit `U8` (`dienst.mjs`), generische Fehlercodes ohne Rohausgaben; ergänzend zwingende Kundenweisung gegen das Hochladen von Kranken-/Diagnoselisten. | gering / mittel *(siehe Restrisiko O-1)* |
| **R-03** | **Schadsoftware, Parser-Exploits (Poppler/Tesseract/ClamAV) oder Command-Injection** über präparierte Dokumente mit Kompromittierung des Sidecars | mittel / hoch | Mehrstufige Vorabprüfung (Magic-Bytes, Aktiv-PDF-Sperre inkl. `#xx`, XLSX-Makro-/XXE-Sperre), Prozessisolation in separaten Containern (`100:101` bzw. `1000:1000`), `read_only: true`, `cap_drop: [ALL]`, `no-new-privileges:true`, enge RAM-/CPU-/PID-Limits, `noexec`-`tmpfs`, ausschließlich `execFile` mit `shell: false` und festen internen Dateipfaden (`eingabe.pdf`). | gering / mittel |
| **R-04** | **Unbeabsichtigter Datenabfluss nach außen (Egress / SSRF / Redirect / Signatur-Download)** aus den Sidecars | mittel / hoch | Docker-Netz `dok-isoliert` mit `internal: true` (0 Internetzugang), 0 veröffentlichte Host-Ports, `CLAMAV_NO_FRESHCLAM=true` + entferntes `freshclam`-Binary, kein HTTP-Client in `ocr-lokal/server.mjs`, strikte Host-/Pfad-Allowlist und `redirect: "error"` in `sidecar.mjs`, CI-Wächter `dok-sidecar-pruefung.mjs`. | sehr gering / hoch |
| **R-05** | **Persistente Datenreste von Originaldokumenten** in Container-Layern, `/tmp`, `CENTRIC_DATEN`-Ablage/Backups oder nach Übernahme/Abbruch | mittel / mittel | Quarantäne im HTTP-Handler persistiert über `ablage.mjs` (`CENTRIC_DATEN`, `f7b:<mandantHash24>:<objektId>`, **bis zur Löschung im möglichen Backup-/Restic-Umfang**), OCR-Arbeitsdateien nur auf RAM-`tmpfs` `/tmp` mit erzwungener `finally`-Löschung, sofortiges Nullen (`bytes = null`) bei `uebernommen`/`abbruch`/`scan_befall`/Fristablauf (24 h, max. 7 Tage), `memswap_limit = mem_limit`. | gering / mittel *(siehe Restrisiko O-2; `f7b:*` bei Backup-Ausschluss-/Aufbewahrungsprüfung berücksichtigen)* |
| **R-06** | **Fehlerhafte OCR-Texterkennung** führt zu falschen Schichtzuordnungen oder Benachteiligung einzelner Beschäftigter | mittel / mittel | Keine automatische Planveröffentlichung (`nur_vorschau`, `ueberschreibtProduktivplan: false`), Konfidenz- und Plausibilitätsauswertung (`erkenneTabellenStruktur`, `pruefeAltplanPlausibilitaet`), zwingende manuelle Freigabe durch Planungsverantwortliche sowie nachgelagerte Arbeitszeit-/Schutzregelprüfung. | gering / gering |
| **R-07** | **Fehlende kollektivrechtliche Beteiligung oder Zweckentfremdung** zur Leistungs-/Verhaltenskontrolle beim Kunden | mittel / mittel | Keine Verhaltens- oder Leistungsauswertung in der Pipeline; Bereitstellung von [`../intelligence/MUSTER-BETRIEBSVEREINBARUNG.md`](../intelligence/MUSTER-BETRIEBSVEREINBARUNG.md) und Betriebsrat-Sichtbarkeit/Notschalter im System; organisatorische Pflicht des Kunden vor Freischaltung. | gering / mittel *(siehe Restrisiko O-4)* |
| **R-08** | **Ausfall oder Veraltung des Malware-Scanners** (Risiko ungeprüfter Freigabe oder stiller Unsicherheit) | mittel / mittel | Strenger Fail-Closed-Adapter (`erzeugeFailClosedSidecarScannerAdapter`): kein Übergang nach `geprueft` ohne positives Prüfurteil; im Vorschaumodus transparente Kennzeichnung `pruefart: "lokal_struktur"` mit `clamavAktiv: false` (keine Vortäuschung eines aktiven Virenscans); Startabbruch von `clamav-lokal`, falls `/var/lib/clamav` keine Signaturdateien enthält. | gering / gering *(siehe Restrisiko O-3)* |

---

## 5. Zusammenfassung der Abhilfemaßnahmen und offene Restrisiken (Art. 35 Abs. 7 lit. d DSGVO)

### 5.1 Verifizierte technische Abhilfemaßnahmen im Repository

- **Schalter- & Freigabetor:** `ALTPLAN_UPLOAD_AN === false` in [`../../server/funktionen/altplan-upload.mjs`](../../server/funktionen/altplan-upload.mjs); automatische Sperre gegen versehentliche Aktivierung in [`../../werkzeug/dok-sidecar-pruefung.mjs`](../../werkzeug/dok-sidecar-pruefung.mjs) (`ALTPLAN_UPLOAD_AKTIVIERT`) und `release-pruefung.mjs` (Gate G3).
- **Container- & Netzwerkisolation:** [`../../deploy/compose.dok-lokal.yml`](../../deploy/compose.dok-lokal.yml), [`../../deploy/dok-lokal/clamav-lokal/Dockerfile`](../../deploy/dok-lokal/clamav-lokal/Dockerfile), [`../../deploy/dok-lokal/ocr-lokal/Dockerfile`](../../deploy/dok-lokal/ocr-lokal/Dockerfile) (`dok-isoliert` `internal: true`, Digest-Pinning, `pull_policy: never`, Non-Root `100:101` / `1000:1000`, `read_only: true`, `cap_drop: [ALL]`, `no-new-privileges:true`, `tmpfs` mit `noexec,nosuid,nodev`).
- **Prozess- & Speicherhygiene:** [`../../deploy/dok-lokal/ocr-lokal/server.mjs`](../../deploy/dok-lokal/ocr-lokal/server.mjs) (`execFile` mit `shell: false`, `PDF_SEITEN_MAX`, `OCR_TIMEOUT_MS`, `OCR_MAX_BYTES`, `OCR_MAX_ANTWORT_BYTES`, `finally`-Bereinigung, 0 PII-Logs).
- **Automatisierte Vertragsprüfungen:** `pruefungen/surge-w03-altplan-sidecar.test.js`, `pruefungen/p38-w03-sidecar-und-klinik-e2e.test.js`, `pruefungen/surge-w39-dok-sidecar-docker.test.js`, `pruefungen/prod37-dok-lokal-p1.test.js`, `pruefungen/wave30-dok-ocr.test.js`.

### 5.2 Offene Restrisiken und zwingende Betreiber-/Kundenauflagen vor Freischaltung (`O-1` bis `O-6`)

Die folgenden Punkte lassen sich durch Anwendungscode allein nicht abschließend erledigen und müssen **vor** einer Produktivfreigabe mit echten Dokumenten organisatorisch, betrieblich bzw. rechtlich geschlossen werden (bis dahin gilt **manuelle Erfassung**; lokale OCR und Gemini `E-25` haben getrennte Freigaben):

1. **O-1 (Kundenweisung & Ausschluss von Gesundheits-/Art.-9-Daten):** Unterlagen mit Gesundheits- oder anderen ausgeschlossenen Angaben sind **nicht zugelassen**. Musterbasierte Textschwärzung (`schwaerzung.mjs`) erkennt strukturierte Kennungen und bekannte Klarnamen zuverlässig, kann aber beliebige freie Krankheits- oder Schwangerschaftsnotizen auf historischen Papierplänen nicht semantisch vollständig ausschließen. *Auflage:* Verbindliche Kundenweisung sowie UI- und Vertragshinweis, keine Dokumente mit Gesundheits-/Diagnoseangaben oder anderen ausgeschlossenen Inhalten hochzuladen bzw. solche Spalten vorab physisch oder über geometrische Schwärzungsboxen abzudecken.
2. **O-2 (Host-Speicherschutz auf dem bestehenden IONOS VPS):** `memswap_limit` entspricht `mem_limit` in Compose, verhindert jedoch auf einem Linux-Host mit aktivem unverschlüsseltem Swap kein Auslagern durch den Kernel. *Auflage:* Auf dem Produktivhost unverschlüsselten Swap abschalten (`swapoff`) oder kryptografisch verschlüsseln (`WP-48.9`-Ausschlussregel wegen RAM-Budget beachten!) sowie Core-Dumps für Host und Container persistent sperren (`fs.suid_dumpable = 0`, `kernel.core_pattern = |/bin/false`, `ulimit -c 0`, Docker `default-ulimits.core=0` / `LimitCORE=0`) und den Backup-/Restic-Umgang mit kurzlebigen `f7b:*`-Quarantäne-Objekten und 7-Tage-Tombstones festlegen; vollständige Checkliste in [`../../deploy/dok-lokal/README.md`](../../deploy/dok-lokal/README.md) § 5.
3. **O-3 (Geprüfte und aktuelle Offline-Signaturquelle):** Da `freshclam` im Sidecar bewusst deaktiviert und entfernt ist, veralten Signaturen unter `deploy/clamav-db`, sofern kein regelmäßiger externer Signatur-Update-Job eingerichtet ist. *Auflage:* Host-`sigtool` (ohne `clamav-freshclam`-/`clamav-daemon`-Dienst) nachrüsten und offiziellen CVD-Spiegel-/Versorgungsplan (`cvdupdate` / `freshclam`-Staging auf separatem Update-Host mit `PrivateMirror` + `DNSDatabaseInfo no`, `sigtool --info`-`Build time`-Prüfung mit Warnung `> 4 d` und Fail `> 7 d`, atomare Rotation + `docker restart`) gemäß [`../../deploy/dok-lokal/README.md`](../../deploy/dok-lokal/README.md) § 3.1 vor Produktivbetrieb einrichten.
4. **O-4 (Rechts- und Mitbestimmungsprüfung — intern, 0,00 € Externbudget):** Interne Betreiberprüfung in eigener Verantwortung (`0,00 €` Externbudget; keine Kanzleipflicht als Release-Blocker) sowie Kunden-AVV-Ergänzung, Kundenhinweise (`E-18`, `E-26`, `E-30`), Prüfung der Erforderlichkeit, beim jeweiligen Kunden Klärung der Mitbestimmung (`§ 87 Abs. 1 Nr. 6 BetrVG` / PersVG / MAVO) und der einsatzbezogenen DSFA; persönliche Unterzeichnung der Freigabezeile (Abschnitt 7) vor jeglicher Produktivaktivierung.
5. **O-5 (`G3`-Freigabeschalter — Option B technisch umgesetzt, Freigabe geschlossen):** Historisch öffnete `CENTRIC_ALTPLAN_UPLOAD_LOKAL=true` den lokalen 0-€-Vorschaupfad, obwohl `dsfaFreigabe` mangels eigenem Laufzeitschalter fest `false` war. In `PROD-37` kamen `CENTRIC_DOK_FAIL_CLOSED_SCANNER` und `CENTRIC_DOK_ERZWINGE_DSFA` (Standard je `false`, in der gehärteten Live-`.env` beide `true`) sowie `CENTRIC_DOK_SCANNER_TIMEOUT_MS` / `CENTRIC_DOK_OCR_TIMEOUT_MS` hinzu. Mit **Option B** ist `CENTRIC_DOK_DSFA_FREIGABE` (`klasse: "freigabepflichtig"` in [`../acc45/RELEASE-SCHALTER.json`](../acc45/RELEASE-SCHALTER.json), geprüft durch Gate `G3` in `werkzeug/release-pruefung.mjs`, Vorgabe `false`, nur exakt `"true"`) fail-closed verdrahtet: Bei `CENTRIC_DOK_ERZWINGE_DSFA=true` ohne gültige `CENTRIC_DOK_DSFA_FREIGABE` verweigern `POST /api/altplan-upload` und `POST /api/altplan-upload/:id/freigeben` mit `503 UPLOAD_DSFA_AUSSTEHEND` (`DELETE` bleibt für kontrollierte Löschung offen); `ALTPLAN_UPLOAD_AN` bleibt fest `false`, und `ocrAdapter`/`lokalAdapter` bleiben fest `dsfaFreigabe: false` (`0` Google-/Extern-Freigabe). *Auflage:* `CENTRIC_DOK_DSFA_FREIGABE=true` und `CENTRIC_ALTPLAN_UPLOAD_LOKAL=true` dürfen erst nach unterzeichneter Freigabezeile (Abschnitt 7), dokumentiertem `freigegebeneSchalter`-Eintrag samt `grund` in Gate `G3` und Abschluss von `O-1` bis `O-6` gesetzt werden.
6. **O-6 (Live-Nachweis nach `#1038`-Rebuild & Betriebsnachweis der Löschung):** Die Sidecar-Abbilder wurden statisch und per Vertragstest geprüft; ältere Digests vor `#1038` sind verworfen. Ein frischer Rebuild (`clamav-lokal`, `ocr-lokal` ab aktuellem Stand inkl. `#1038`, `MaxScanTime 25000`, `OCR_MAX_*`) sowie die Live-Smokes (`WP-48.9`-Ausschluss-Log, `haertung-pruefen.py`, Egress-Negativtest, RSS-Check, EICAR `422`, aktives PDF `422`, sauberes PDF `201 → DELETE`, TrueType-Scan-PDF `/ocr`, `s.support` → `403`, Nicht-Demo-2FA-Sitzung) samt **Betriebsnachweis der kontrollierten Löschung** (`bytes: null` und automatische Bereinigung) sind erst nach Ausführung auf dem Zielhost belegt (bis dahin `NOT_RUN`). *Auflage:* Smoke-Ergebnis, Löschungsnachweis, `CLAMAV_DIGEST` und `OCR_LOKAL_DIGEST` in der Freigabezeile (Abschnitt 7) eintragen.

---

## 6. Beteiligung Datenschutzbeauftragte(r), Betroffene / Betriebsrat & Art. 36 DSGVO

- **Stellungnahme der/des Datenschutzbeauftragten (Art. 35 Abs. 2 DSGVO):**
  `[OFFEN — Noch nicht eingeholt. Vor Produktivfreigabe schriftlich zu dokumentieren und außerhalb des öffentlichen Repositorys abzulegen.]`
- **Standpunkt der betroffenen Personen / Arbeitnehmervertretung (Art. 35 Abs. 9 DSGVO, BetrVG/PersVG/MAVO):**
  `[OFFEN — Durch den jeweiligen Kunden als Arbeitgeber vor Aktivierung im Betrieb durchzuführen.]`
- **Vorherige Konsultation der Aufsichtsbehörde (Art. 36 Abs. 1 DSGVO):**
  `[OFFEN — Nach juristischer Bewertung der Restrisiken O-1 bis O-6 zu entscheiden. Sofern alle technischen und organisatorischen Auflagen erfüllt sind und kein hohes, nicht eindämmbares Restrisiko verbleibt, ist zu dokumentieren, warum Art. 36 DSGVO nicht ausgelöst wird; andernfalls Konsultation vor Inbetriebnahme.]`
- **Überprüfungsrhythmus (Art. 35 Abs. 11 DSGVO):**
  Mindestens jährlich sowie zwingend **vor** jeder Änderung an `ALTPLAN_UPLOAD_AN`, an der Netzwerkisolation (`dok-isoliert`), an den Quarantäne-/Löschfristen oder vor jeder Anbindung eines externen KI-/OCR-Anbieters (`E-25`).

---

## 7. Prüf- und Freigabezeile für den Betreiber / Verantwortlichen

> **Aktueller Freigabestatus:** Dieses Dokument ist eine **unverbindliche Arbeitsvorlage**. Es wurde noch **keine** Freigabe erteilt.

- [x] **NICHT FREIGEGEBEN (Entwurf / Arbeitsvorlage — `ALTPLAN_UPLOAD_AN = false` bleibt geschlossen)**
- [ ] **FREIGEGEBEN UNTER AUFLAGEN** *(erst nach Abschluss von O-1 bis O-6 und Rechts-/DSB-Prüfung auszuwählen)*
- [ ] **ABGELEHNT**

| Freigabefeld | Eintrag (durch Betreiber / Verantwortlichen auszufüllen — nicht im öffentlichen Repo mit Klardaten Dritter befüllen) |
|---|---|
| Verantwortlicher / Betreiber (Name, Funktion) | `__________________________________________________` |
| Geprüfte Rechts-/DSB-Stellungnahme (Datum, Aktenzeichen, Ablageort) | `__________________________________________________` |
| Geprüfter Software-Stand (Git-Commit, `CLAMAV_DIGEST`, `OCR_LOKAL_DIGEST`) | `__________________________________________________` |
| Nachweis Host-Auflagen (Swap/Core-Dump O-2, Signatur-Job O-3) | `__________________________________________________` |
| Ort, Datum | `__________________________________________________` |
| Unterschrift / Freigabe des Betreibers bzw. Verantwortlichen | `__________________________________________________` |
