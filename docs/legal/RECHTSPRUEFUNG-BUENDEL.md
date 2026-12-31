# Gebündelte Rechtsprüfung: Fragen und Unterlagen

**ENTWURF, interne Prüfunterlage. Keine Rechtsberatung, keine Rechtsfreigabe, keine Konformitätsaussage.**

- **Zweck:** Die gebündelten Prüffragen für die **interne Betreiber-Abschlussprüfung in eigener Verantwortung** (dauerhaftes Budget für freiwillige externe Prüfungen: **0,00 €**; keine Kanzlei- oder DSB-Beauftragung als Release-Blocker, gesetzliche Pflichten z. B. Art. 37 DSGVO / § 38 BDSG nur bei Erfüllung der gesetzlichen Schwellen) stehen hier an einer Stelle (frühere Kennung E-18). Die Grundlagen liegen in den verlinkten Dateien.
- **Aktualisierung 2026-12-31 (KI-Anbieter, `B-04`, Marktstart & Sperren):** Für CENTRIC Intelligence gilt der aktualisierte Stand in `rechtliches/ki-verordnung-intelligence.md`, `rechtliches/auftragsverarbeitung.md` (Anlage 2) und `docs/intelligence/GEMINI-DEVELOPER-API.md` (Google Cloud EMEA Limited [DE-Ländertabelle] / Google LLC, Gemini Developer API Paid Services, 55 Tage Missbrauchsüberwachung, optionales AI-Studio-Projektlogging AUS — bei Aktivierung 7, 14, 28 oder 55 Tage wählbar, kein ZDR, `CENTRIC_KI_AVV_DATUM` nicht befüllt, nicht live). **`B-04` (31.12.2026):** Regelbesteuerung ab steuerlichem Unternehmensbeginn, keine Kleinunternehmerregelung nach § 19 UStG (`19 %` USt DE SaaS, `[OFFEN: USt-IdNr. nach amtlicher Zuteilung eintragen]`). **Kommerzieller Marktstart:** `01.02.2027` (statt `31.01.2027`, vorbehaltlich erforderlicher Genehmigungen). Sperren bleiben geschlossen (`FREIGEGEBENER_STAND = null`, `REGELREGISTER_WIRKSAM = false`, `LOESCHWIRKUNG_FREIGEGEBEN = false`).
- **Anlass dieses Abschnitts:** Betreiberentscheidung S-9 (`docs/acc45/ENTSCHEIDUNG-SICHERUNG-2026-12-03.md`).
- **Stand und Bearbeiter:** Repository acc45 `c5803e6d`, Betriebswerte nach acc45 `48e94071` (`SICHERUNG-IST-2026-12-03.md`), W8, 03.12.2026.

**Regeln dieser Unterlage**
1. **Ist** und **Ziel** stehen immer getrennt.
   - **Ist (Repo):** am Quelltext belegt, mit Fundstelle.
   - **Ist (Betrieb):** Zustand auf dem Server. Er gilt nur als belegt, wenn ein Nachweis genannt ist; sonst steht „unbelegt“.
   - **Ziel:** Betreiberentscheidung, noch nicht umgesetzt oder nicht nachgewiesen.
2. **Keine Frist gilt als eingehalten, solange sie nicht technisch nachgewiesen ist.** Ein Wert im Quelltext ist eine Voreinstellung, kein Nachweis der Wirkung.
3. Abschnitt 8 listet Stellen in bestehenden Rechtstexten (`rechtliches/`, `website/build.py`), die eine Frist oder Löschung zusagen, ohne dass sie nachgewiesen ist. Diese Stellen sind dort **nicht** geändert, nur hier markiert.

Grundlagen: `docs/legal/BACKUP-AUFBEWAHRUNG-ENTSCHEIDUNG.md` (Vorlage vom 07.11.2026), `rechtliches/loeschkonzept.md`, `rechtliches/auftragsverarbeitung.md`, `rechtliches/tom-register.md`, `docs/BETRIEB-SICHERUNG.md`, `docs/RESTORE-ANLEITUNG.md`, `docs/acc45/ABSCHLUSS-ABGLEICH.md` (A-8).

---

## 1. Gesamtaufbewahrung der Sicherungen

**Ziel (S-1, S-2, S-3; vorläufig):**
- 60 Tage als technische Zielsetzung für Sicherungskopien, ausdrücklich keine gesetzliche Frist.
- Ein Gesamtkonzept über alle Sicherungsarten: restic außer Haus, In-App, Anbieter-Snapshots, lokale VPS-Kopien, Rückwegkopien vor Deployments, Sicherungen vor Datenschutzläufen, temporäre Wiederherstellungskopien, Protokolle.
- Verschachtelte Sicherungen dürfen die Gesamtdauer nicht verlängern.
- Sicherungen vor Datenschutzläufen höchstens 7 Tage.
- Kein produktives `forget`/`prune` vor der einmaligen Freigabe mit Löschvorschau.

**Ist (Repo):**

| Sicherungsart | Aufbewahrung laut Quelltext | Wirkung | Beleg |
|---|---|---|---|
| restic außer Haus (Ablage) | `forget --keep-daily 7 --keep-weekly 4 --keep-monthly 12 --prune` | bis rund 12 Monate, nicht 60 Tage | `deploy/sicherung/sicherung-ausser-haus.sh:171-172` |
| restic Widerrufbuch | 200 Stände bzw. 90 Tage | eigener Bestand (Zugangs-, Konto- und Faktorwiderrufe sowie das Löschbuch `loeschungen.json`) | `deploy/sicherung/README.md` (Zeile `widerrufbuch-sicherung.sh`) |
| IONOS Object Storage (Ziel der restic-Sicherung) | Versionierung mit Löschmarkern; alte Versionen entfernt nur eine Lifecycle-Regel des Betreibers (`<TAGE_NICHT_AKTUELL>` ist ein Platzhalter) | **zweite Ebene:** auch nach `forget`/`prune` können Objektversionen weiter bestehen | `deploy/sicherung/s3-lifecycle.json.beispiel`, `deploy/sicherung/README.md` |
| In-App-Sicherungen | 20 neueste je Kontingent immer, danach täglich bis 14 Tage, wöchentlich bis 90 Tage | Ausdünnen nach Alter nur im Modus `CENTRIC_DATENSCHUTZLAUF=an`, Vorgabe ist „vorschau“; die 20 neuesten bleiben auch über 90 Tage | `server/lib/datenschutzlauf.mjs:14-19`, `:160`, `:261-265`; `server/lib/aufbewahrung.mjs:193-199` |
| Sicherung vor Datenschutzlauf | in derselben In-App-Ablage, keine eigene Kategorie und keine 7-Tage-Grenze gefunden | folgt dem In-App-Plan | `server/lib/datenschutzlauf.mjs` (Modus „an“: Sicherung vor dem Schreiben, `rechtliches/loeschkonzept.md:11`) |
| Anbieter-Snapshots (IONOS/Acronis), lokale VPS-Kopien, Rückwegkopien vor Deployments, temporäre Wiederherstellungskopien | im Repository nicht beschrieben bzw. ohne automatische Löschung | unbekannt | `docs/legal/BACKUP-AUFBEWAHRUNG-ENTSCHEIDUNG.md` §1; `docs/RESTORE-ANLEITUNG.md` (Weg C) |
| Sicherungsprotokolle | 60 Tage (`sicherung-<UTC>.log`) | Personenbezug nicht geprüft | `docs/BETRIEB-SICHERUNG.md` (laut Vorlage §1) |

**Ist (Betrieb)** (Erhebung des Koordinators vom 03.12.2026, nur lesend (`docs/acc45/SICHERUNG-IST-2026-12-03.md`, acc45 @ `48e94071`)):

| Sicherungsart | Bestand am 03.12.2026 | Verschlüsselt | Rotation |
|---|---|---|---|
| restic außer Haus (Cron 02:30 UTC) | 8 Snapshots, ältester vom 22.11.2026 | ja (restic) | Regel 7/4/12 bei jedem Lauf; heute ist kein Snapshot älter als 60 Tage |
| restic Widerrufbuch | nicht erhoben | ja | `--keep-last 200 --keep-daily 90` |
| IONOS Object Storage: Lifecycle-Regel und Versionierung | **unbelegt** (Anfrage beim Betreiber) | – | – |
| Lokale Kopien des Sicherungslaufs (`~/sicherung/lokal/`) | 7 Kopien, alle vom 03.12. | **nein** (JSON im Klartext, Verzeichnis 0700) | nach Anzahl (7), kein Höchstalter |
| Altkopien `~/sicherungen-h8/` | 3 Kopien (02.11., 02.11., 22.11.) | **nein** | **keine** |
| Rückwegkopien vor Deployments (`*.vor-*`) | je 22 Sätze `data.vor-`/`zustand.vor-`, 28× `.env.vor-`, dazu `data.vor-rc-20261011…` mit Daten vom 14.09.2026 (rund 80 Tage) | **nein** (Dateirechte 0600/0700) | **keine** |
| In-App-Sicherungen | 23 Dateien, alle vom 03.12.; liegen in der Ablage und damit **verschachtelt** in restic | wie die Ablage | anwendungsseitig, nach Alter nur im Modus „an“ (live nicht „an“, Abschnitt 2) |
| Acronis (IONOS) | Agent aktiv (`aakore`, `acronis_mms`) | laut IONOS | **Plan und Aufbewahrung unbekannt** (nur im IONOS-Kundenbereich sichtbar) |
| Wiederherstellungsprobe | monatlich, zuletzt 03.12. 04:15 UTC; räumt selbst auf | – | – |

**Folge:**
- Die Gesamtaufbewahrung ist heute **nicht** auf 60 Tage begrenzt und **nicht bestimmbar**.
- Schon heute über dem Ziel: `data.vor-rc` (Daten vom 14.09.2026).
- Ohne Rotation und deshalb bald über dem Ziel: `~/sicherungen-h8/` (ab 02.11.) und die Rückwegkopien.
- Nach oben offen sind:
  - die restic-Regel (bis rund 12 Monate);
  - die Verschachtelung der In-App-Sicherungen in restic: Gesamthöchstalter = In-App + restic;
  - die Objektversionen im Object Storage (unbelegt);
  - Acronis (unbekannt).
- Eine Regel „täglich 14 Tage, wöchentlich bis 60 Tage“ würde heute **0** restic-Snapshots entfernen (Löschvorschau, nichts ausgeführt).

**Fragen an die Rechtsprüfung:**
- Q1.1 Genügt eine **vorläufige technische Zielsetzung** von 60 Tagen für Sicherungen, wenn sie im Vertrag als Ziel, nicht als Zusage, steht? Wie ist das zu formulieren, solange der Ist-Zustand länger ist?
- Q1.2 Ist die Aufbewahrung über **alle Ebenen zusammen** zu bemessen, also auch über Objektversionen, Snapshots beim Anbieter und lokale Kopien? Welche Ebene zählt für die Löschfrist gegenüber dem Kunden?
- Q1.3 Wie ist mit einem Sicherungsbestand umzugehen, der älter ist als das Ziel und vor der Freigabe des ersten `forget` entstand (S-2, S-10)?

## 2. Wiederanwendung von Löschungen nach einem Restore

**Ziel (S-4, S-5):**
- Gültige Löschungen und Anonymisierungen werden vor der erneuten Freigabe automatisch angewendet, auf Konten, Mitgliedschaften, Personen, Zugänge und widerrufene Faktoren.
- Fehlt der Löschzustand oder ist seine Integrität nicht nachweisbar, wird nichts unbereinigt freigegeben.
- Die Bestätigung durch die Leitung allein genügt nicht.
- Nachweis durch eine isolierte Prüfung in 9 Schritten, für In-App- und Server-Restore.

**Ist (Repo):**
- **In-App-Wiederherstellung:** Danach wird mit den heutigen Fristen geräumt, aber **nur im Modus „an“**. In der Vorgabe „vorschau“ kommen fristabgelaufene Daten zurück und werden nur gemeldet (`server/lib/sicherungen.mjs:387-402`; `rechtliches/loeschkonzept.md:14`).
- **Anonymisierte Personen** bleiben anonymisiert. Geheimnisse kommen nicht aus der Sicherung zurück (`server/lib/sicherungen.mjs:203-235`).
- **Widerrufe von Zugängen und Faktoren** liegen in einem Widerrufbuch außerhalb der Ablage, mit HMAC-Siegel (`server/lib/widerrufbuch.mjs:1-35`, `server/lib/kontowiderrufbuch.mjs:1-30`). Ein Restore der Ablage setzt sie nicht zurück (E7-1).
- **Löschvermerke für Moduldaten** (gehasht, nur vom Server geschrieben) sind vorhanden (`server/lib/branchenmodule.mjs:721-726`, `moduldatenLoeschvermerke`). Sie liegen aber in den Einstellungen des Betriebs, also in der Ablage, und werden bei einem Restore mit zurückgesetzt (Folge aus der Bauweise, nicht geprüft).
- **Kompletter restic-Restore:** Es fehlt ein Löschverzeichnis für Raumlöschungen und Art.-17-Löschungen. Die Restore-Anleitung verlangt, Zugangsentzüge aus Protokollen zu wiederholen; für Löschungen personenbezogener Daten fehlt diese Anweisung (`docs/legal/BACKUP-AUFBEWAHRUNG-ENTSCHEIDUNG.md` §2).
- Der 9-Schritte-Nachweis (S-5) ist nicht erbracht; er ist bei W11 beauftragt.

**Ist (Betrieb)** (Erhebung des Koordinators vom 03.12.2026, nur lesend (`docs/acc45/SICHERUNG-IST-2026-12-03.md`, acc45 @ `48e94071`)):
- `CENTRIC_DATENSCHUTZLAUF` steht live **nicht** auf „an“.
- Folge: Eine In-App-Wiederherstellung wendet heute keine Fristen an; fristabgelaufene Daten kämen zurück und würden nur gemeldet.
- Für den restic-Restore gibt es ohnehin keinen Weg (siehe Ist (Repo)).
- Die Wiederanwendung von Löschungen nach einem Restore ist damit im Betrieb **auf keinem Weg** gewährleistet.

**Fragen an die Rechtsprüfung:**
- Q2.1 Genügt die **Wiederanwendung beim Restore** (gelöschte Daten liegen weiter in Sicherungen, werden aber nie wieder wirksam) für Art. 17 DSGVO, solange die Sicherung nicht vorzeitig gelöscht wird?
- Q2.2 Welche Daten dürfen nach einem Restore **vorübergehend** sichtbar sein, bis die Wiederanwendung läuft? Das Ziel ist: keine.
- Q2.3 Wie sind **versehentlicher Verlust** und **rechtmäßige Löschung** im Restore zu unterscheiden, und wer entscheidet im Zweifel? Das Ziel nach S-4: nicht die Leitung allein.

## 3. Notwendige Aufbewahrung des getrennten Löschzustands

**Ziel (S-4):**
- Ein eigener Lösch- und Anonymisierungszustand unter `zustand/`, nach der Architektur des Widerrufbuchs.
- Inhalt: datensparsame, kryptografisch geschützte Kennungen, keine Originalinhalte.
- Mandantengetrennt und nachvollziehbar.
- Eigene Sicherung, keine Rücksetzung durch einen gewöhnlichen Restore.

**Ist (Repo):**
- Für Widerrufe gibt es einen getrennten Zustand: `zustand/`, eigene stündliche Sicherung, 200 Stände bzw. 90 Tage (`deploy/sicherung/README.md`).
- **Für Löschungen und Anonymisierungen gibt es keinen getrennten Zustand.** Das Protokoll des Löschlaufs liegt in der Ablage und wird beim Restore mit zurückgesetzt (`docs/legal/BACKUP-AUFBEWAHRUNG-ENTSCHEIDUNG.md` §2, letzter Punkt).

**Ist (Betrieb):** Ein Löschzustand ist nicht anwendbar, weil er nicht gebaut ist.

Nach der Erhebung des Koordinators vom 03.12.2026, nur lesend (`docs/acc45/SICHERUNG-IST-2026-12-03.md`, acc45 @ `48e94071`) gilt außerdem:
- Unter `zustand/` liegen heute nur Widerrufbuch und Schlüsselepoche.
- Davon gibt es 22 unverschlüsselte Rückwegkopien `zustand.vor-*`, ohne Rotation.

**Fragen an die Rechtsprüfung:**
- Q3.1 Ist die Aufbewahrung gepfefferter Kennungen gelöschter Personen bzw. Konten **erforderlich und zulässig**? Grundlage wäre Art. 17 Abs. 3 bzw. Art. 6 Abs. 1 lit. c/f DSGVO, um die Löschung nach einem Restore durchzusetzen.
- Q3.2 **Wie lange** darf der Löschzustand bestehen? Vorschlag zur Prüfung: so lange, wie die älteste Sicherung den gelöschten Datensatz enthalten kann, plus Sicherheitsabstand. Danach entfällt der Zweck.
- Q3.3 Ist der Löschzustand selbst Gegenstand der **Auskunft** (Art. 15) und eines erneuten Löschbegehrens?

## 4. Verschlüsselung und Zugriffsbegrenzung

**Ziel (S-6):**
- Lokale Sicherungskopien werden verschlüsselt, mit einem Schlüssel, der vom Inhalt getrennt liegt.
- Dateirechte, temporäre Dateien und Rückwegkopien werden geprüft.
- Unverschlüsselte Altkopien werden erst nach geprüftem Ersatz entfernt; die erste Entfernung ist Teil der Löschfreigabe.

**Ist (Repo):**
- **restic** verschlüsselt sein Repository (Funktionsweise von restic). Passwort und Verwahrung beschreibt `docs/BETRIEB-SICHERUNG.md`.
- **Object Storage:** je Bucket ein eigener Nutzer. Versionen und Schutz lassen sich nicht ändern (`deploy/sicherung/s3-policy-*.json.beispiel`).
- **Anwendung und Ablage:** Die Anwendung verschlüsselt ihren Dateibestand nicht. Betreiber-2FA-Geheimnisse sind AES-256-GCM-verschlüsselt (`rechtliches/tom-register.md` T-02, Status OFFEN).
- **In-App-Sicherungen** liegen unverschlüsselt in derselben Ablage wie die Daten.
- **Lokale Kopien auf dem VPS** (Rückweg, `deploy-sicherungen/`): keine Verschlüsselung dokumentiert.
- **Container:** läuft nicht privilegiert, Dateisystem schreibgeschützt (`deploy/compose.yml`).

**Ist (Betrieb)** (Erhebung des Koordinators vom 03.12.2026, nur lesend (`docs/acc45/SICHERUNG-IST-2026-12-03.md`, acc45 @ `48e94071`)):
- **Verschlüsselt** ist nur restic (außer Haus und Widerrufbuch).
- **Unverschlüsselt** sind:
  - die 7 lokalen Kopien in `~/sicherung/lokal/` (JSON im Klartext, Verzeichnis 0700);
  - die 3 Kopien in `~/sicherungen-h8/`;
  - alle Rückwegkopien (`data.vor-*`, `zustand.vor-*`, `.env.vor-*`, `compose*.vor-*`), Dateirechte 0600/0700.
- `.env.vor-*` enthalten Geheimnisse, `zustand.vor-*` die Schlüsselepoche.
- Die Zugriffsbegrenzung beruht heute allein auf den Dateirechten.
- Acronis: laut IONOS verschlüsselt, **unbelegt**.
- Datenträgerverschlüsselung beim Anbieter: **unbelegt**.

**Fragen an die Rechtsprüfung:**
- Q4.1 Genügt für Art. 32 DSGVO eine Verschlüsselung **nur der Sicherungen** (restic, künftig lokale Kopien), wenn die laufende Ablage auf einem Anbieter-Datenträger ohne belegte Verschlüsselung liegt?
- Q4.2 Wie ist die **Schlüsselverwahrung** (Trennung von Inhalt und Schlüssel, Zugriff des Betreibers) in TOM und AVV zu beschreiben?

## 5. Gesetzliche Aufbewahrungspflichten

**Ziel (S-4, S-8, A-5, A-8):**
- Gesetzliche Pflichten bleiben bei Löschung und Wiederanwendung berücksichtigt.
- Lohnunterlagen werden getrennt aufbewahrt.
- Vorläufige Fristen löschen nichts.

**Ist (Repo):**
- **Untergrenze 24 Monate** für Plan-, Zeit- und Stempeldaten (ArbZG/MiLoG, Voreinstellung; `server/lib/aufbewahrung.mjs:84`, `:231`).
- **Stammdaten und Gründe** lassen sich bis auf 1 Monat senken (`aufbewahrung.mjs:146`).
- **Lohnunterlagen** (eingefrorene Monate, exportierte Revisionen) laufen mit der Plandatenfrist ab. Eine eigene Regel fehlt (`aufbewahrung.mjs:117`, `:310-322`). Laut Kommentar betrifft § 147 AO nur Rechnungen (`aufbewahrung.mjs:42-43`).
- **BewachV** (Wachbuch, Objektbericht): Diese Daten werden nicht automatisch gelöscht (`server/lib/branchenmodule.mjs:646`; `rechtliches/branchen-arbeitszeitrecht.md` WB-1, FACH-06).

**Fragen an die Rechtsprüfung:**
- Q5.1 Welche Aufbewahrungspflichten gelten für die **Lohnvorbereitung** in CENTRIC (§ 41 EStG, § 147 AO, § 257 HGB, § 28f SGB IV)? Liegen sie beim Kunden als Arbeitgeber oder auch bei CENTRIC als Auftragsverarbeiter?
- Q5.2 Dürfen Daten mit gesetzlicher Aufbewahrungspflicht in **Sicherungen** länger liegen als im Produktivbestand, oder umgekehrt nur dort?
- Q5.3 Ist die Untergrenze von 24 Monaten für Plan- und Zeitdaten richtig hergeleitet? Ist sie zugleich eine Höchstgrenze?
- Q5.4 **Anonymisierung gegen unveränderte Lohnunterlagen** (Nachtrag W9, I-2). Wer hat Vorrang?
  - **Ist (Repo):** Beim Anonymisieren nach der Stammdatenfrist schreibt der Löschlauf `nm` (Personalnummer, Name) auch im eingefrorenen Ist bereits lohnexportierter Monate um (`server/lib/aufbewahrung.mjs:570-580`).
  - **Folge:**
    - Die heute erzeugten Lohnzeilen weichen von der bestätigten Ausgabe ab.
    - Eine Korrektur dieses Monats ist gesperrt: 409 `KORREKTUR_BASIS_ABWEICHEND` (`server/lib/monatsabschluss.mjs:738-745`).
  - **Ist (Betrieb):** Der Löschlauf steht live nicht auf „an“ (Abschnitt 2). Der Fall tritt deshalb heute noch nicht ein; er tritt ein, sobald der Lauf eingeschaltet ist (S-8).
  - **Frage:** Müssen diese Angaben als Lohnunterlagen bis zum Ablauf ihrer noch offenen Frist unverändert bleiben? Oder hat die Anonymisierung nach Art. 17 DSGVO Vorrang?
    - Bei Vorrang der Aufbewahrung: Ist die Anonymisierung für diese Monate bis zum Fristende zurückzustellen?
    - Bei Vorrang der Anonymisierung: Genügt es, dass eine Korrektur nach der Anonymisierung ausgeschlossen ist?

## 5a. Kontaktformular: Pflicht-Häkchen oder Hinweistext (Nachtrag W4)

**Ist (Repo):**
- Beide Formulare der Website verlangen ein Pflicht-Häkchen „Ich habe die Datenschutzerklärung gelesen“: `website/build.py:1573-1574` (mailto-Formular) und `:3304-3306` (Serverformular, `name="einwilligung"`).
- Das Serverformular lehnt eine Anfrage ohne `einwilligung: true` ab (`server/lib/kontakt.mjs:104`).
- Die Rechtsgrundlage im Text ist Art. 6 Abs. 1 lit. b bzw. f DSGVO (`website/build.py:3332-3334`), nicht eine Einwilligung. Das Feld heißt trotzdem `einwilligung`.

**Ist (Betrieb):**
- Das Serverformular ist dunkel (E-10).
- Ausgeliefert wird die mailto-Vorgabe, ebenfalls mit Pflicht-Häkchen.

**Fragen an die Rechtsprüfung:**
- Q5a.1 Ist ein Pflicht-Häkchen „Datenschutzhinweise gelesen“ nötig, oder genügt ein Hinweistext mit Link (Art. 13 DSGVO)?
- Q5a.2 Erweckt ein Pflicht-Häkchen den Eindruck einer Einwilligung (Art. 7 DSGVO), obwohl die Verarbeitung auf lit. b/f gestützt ist? Wäre das irreführend?

## 6. Vertragliche Löschzusagen

**Ziel (S-1, S-9):**
- Den Vertragstext zu Sicherungen bestimmt die Rechtsprüfung.
- Keine Zusage einer Frist, die nicht nachgewiesen ist.

**Ist (Repo):**
- **Altbestand (AVV, AGB § 11):** Herausgabe in 30 Tagen, danach Löschung einschließlich Sicherungskopien binnen 60 Tagen.
- **Entwürfe in `rechtliches/`:** Diese Zusage wird nicht gegeben, die Stellen sind `[ZU_KLAEREN]` (`rechtliches/agb.md:125`, `rechtliches/auftragsverarbeitung.md:117-119`).
- **Website:** Sie enthält weiterhin Löschaussagen (Abschnitt 8).

**Fragen an die Rechtsprüfung:**
- Q6.1 Welche Formulierung trägt bei 60 Tagen als **Ziel** und rund 12 Monaten im **Ist**, ohne eine nicht nachgewiesene Frist zuzusagen?
- Q6.2 Muss der Vertrag die Sicherungsebenen einzeln nennen (restic, Objektversionen, In-App)?
- Q6.3 Wie ist die **Bestätigung der Löschung** nach Vertragsende zu fassen, wenn Sicherungen danach weiter bestehen (Website, AGB § 9: „bestätigen die Löschung“)?

## 7. Verhältnis von Produktivlöschung, Rotation und Vertragsende

**Ziel:**
- Die Produktivlöschung läuft nach Fristen. Mit `CENTRIC_DATENSCHUTZLAUF=an` nach der ersten Löschvorschau dann regelmäßig ohne Einzelfreigabe (S-8).
- Sicherungen rotieren nach Höchstalter (S-2).
- Nach Vertragsende werden die Daten exportiert und gelöscht (A-8).
- Ein Restore setzt keine Löschung außer Kraft (S-4).

**Ist (Repo):**
- **Produktivlöschung:** Der Löschlauf ist gebaut (`server/lib/datenschutzlauf.mjs`). Vorgabe ist „vorschau“, es wird nichts gelöscht. Die Modulregeln stehen auf „vorlaeufig“, freigeben lassen sie sich nur per Codeänderung (`docs/acc45/ABSCHLUSS-ABGLEICH.md`, A-8).
- **Rotation:** restic nach Anzahl (7/4/12), nicht nach Höchstalter. In-App nach Alter nur im Modus „an“.
- **Vertragsende:**
  - Es gibt keinen Status „Vertragsende“, keine Frist und keine geplante Löschung. Gebaut sind der Export (`server/lib/sicherungen.mjs:410-440`) und die manuelle Raumlöschung durch den Betreiber (`server/funktionen/daten.mjs:545-571`, `server/lib/raumloeschung.mjs:53`).
  - Automatisch gelöscht werden nur selbst angelegte Testräume, nach 30 + 90 Tagen (`server/lib/aufraeumen.mjs:76-77`).
- **Zusammenspiel:** Ein gelöschter Raum liegt weiter in allen Sicherungen, bis diese rotieren. Ein restic-Komplett-Restore brächte ihn zurück, weil kein Löschverzeichnis für Raumlöschungen existiert (Abschnitt 2).

**Ist (Betrieb)** (Erhebung des Koordinators vom 03.12.2026, nur lesend (`docs/acc45/SICHERUNG-IST-2026-12-03.md`, acc45 @ `48e94071`)):
- **Produktivlöschung:** Der Datenschutzlauf ist live nicht „an“; nach Fristen wird nichts gelöscht.
- **Rotation:** restic rotiert (7/4/12). Die lokalen Kopien rotieren nur nach Anzahl. Altkopien H8 und Rückwegkopien rotieren **nicht**. Acronis ist unbekannt.
- **Folge:** Ein gelöschter Raum bliebe heute zeitlich unbegrenzt in den Rückwegkopien und den H8-Kopien, bis diese von Hand entfernt werden. Diese Entfernung gehört nach S-6 in die Löschfreigabe.

**Fragen an die Rechtsprüfung:**
- Q7.1 Ab wann läuft die Frist für **Sicherungskopien** nach Vertragsende: ab Löschung im Produktivbestand oder ab Vertragsende?
- Q7.2 Ist eine Löschbestätigung zulässig, die ausdrücklich nur den Produktivbestand umfasst und für Sicherungen auf die Rotation verweist?
- Q7.3 Wie verhalten sich die Datenmitnahme nach Data Act (falls anwendbar, `rechtliches/data-act-wechsel-export.md`) und die Löschung nach Vertragsende zueinander?

## 8. Markierte Zusagen in bestehenden Rechtstexten

Die Stellen sind nicht geändert; Änderungen an `rechtliches/` und an der Website gehören in den jeweiligen Textstrang. **Markierung:**
- **[NICHT NACHGEWIESEN]:** Frist oder Löschung wird zugesagt oder als wirksam dargestellt, ohne technischen Nachweis.
- **[WIDERSPRICHT IST]:** Die Aussage passt nicht zum belegten Repository-Stand.
- **[ORGANISATORISCH]:** Die Zusage ist eine Arbeitsanweisung, technisch nicht erzwungen.

### Website (`website/build.py`, öffentlich)

| Fundstelle | Aussage (gekürzt) | Markierung | Begründung |
|---|---|---|---|
| `website/build.py:1154-1155` | „Sicherungen liegen auf demselben Server.“ | [WIDERSPRICHT IST] | Belegt am 03.12.: Es gibt eine Sicherung außer Haus (restic, 8 Snapshots) und einen aktiven Acronis-Agenten. Die Aussage beschreibt nur die In-App- und die lokalen Kopien. |
| `website/build.py:1169-1171` | „Löschfristen automatisch … voreingestellt sind 24 Monate. Nach Ablauf werden alte Daten anonymisiert.“ | [NICHT NACHGEWIESEN] [WIDERSPRICHT IST] | Der automatische Lauf löscht nur im Modus „an“ (Vorgabe „vorschau“). Nach Austritt sind 6 Monate für Stammdaten voreingestellt, 24 Monate gelten für Plan- und Zeitdaten. |
| `website/build.py:1186` | AV-Unterlagen: „Löschkonzept und Nachweis der Löschung“ | [NICHT NACHGEWIESEN] | Ein Löschnachweis mit Regel, Anzahl, Ergebnis und Fehler ist nur teilweise gebaut (A-8, 8.5). Einen Nachweis über Sicherungen gibt es nicht. |
| `website/build.py:1209-1211` | „Sicherungen entstehen automatisch … lassen sich aus der Anwendung wiederherstellen.“ | – (keine Frist) | Hinweis: Dass ein Restore gelöschte Daten zurückbringen kann, solange der Lauf nicht „an“ steht, wird nicht erwähnt. |
| `website/build.py:1651` | Serverprotokolle „werden nach kurzer Frist gelöscht“ | [NICHT NACHGEWIESEN] | Die Frist der Webserver-Protokolle (Caddy) ist im Repository nicht belegt. |
| `website/build.py:1671-1674` | Testbetrieb: nach 30 + 90 Tagen „im täglichen Bereinigungslauf vollständig gelöscht“ | [NICHT NACHGEWIESEN] | Der Lauf ist gebaut (`aufraeumen.mjs:76-77`, Vorgabe an); der Betriebszustand ist nicht belegt. „Vollständig“ gilt nicht für Sicherungen (bis rund 12 Monate). |
| `website/build.py:1682-1684` | Gekürzte IP-Prüfsumme wird „nach dreißig Tagen gelöscht“ | [NICHT NACHGEWIESEN] | Die Spur räumt der Datenschutzlauf nur im Modus „an“ (`server/lib/datenschutzlauf.mjs:284`). Sonst geschieht es nur zufällig, wenn die Betreiber-Lage abgerufen wird (`server/funktionen/lage.mjs:28`, Wahrscheinlichkeit 10 %). Eine Frist von 30 Tagen ist damit nicht gesichert. |
| `website/build.py:1693-1696` | „Aufbewahrung und Löschung“: Fristen voreingestellt | [NICHT NACHGEWIESEN] | Es sind Voreinstellungen; eine Löschung erfolgt erst im Modus „an“. Sicherungen werden nicht erwähnt. |
| `website/build.py:1772-1774` | AGB § 9: „Nach Vertragsende löschen wir die Daten nach Ablauf einer vereinbarten Frist und bestätigen die Löschung.“ | [NICHT NACHGEWIESEN] | Es gibt keinen Vertragsende-Vorgang (A-8, 8.13). Sicherungen bestehen über die Löschung hinaus (Abschnitt 7). |
| `website/build.py:3328-3336` | Kontaktformular: Protokoll 30 Tage; Anfrage-E-Mail „spätestens nach sechs Monaten“ gelöscht | [ORGANISATORISCH] | Das Formular ist dunkel (E-10). Die Löschung des Postfachs ist eine Arbeitsanweisung, die Löschung des 30-Tage-Protokolls technisch nicht nachgewiesen. |

### Rechtstexte (`rechtliches/`, Entwürfe; Zeilenverweise unten historischer Stand 03.12.2026, Abgleich R3.8 vom 31.12.2026)

> **Abgleichhinweis 2026-12-31 (`R3.8`):** In `rechtliches/datenschutz.md` (R3.8) haben sich Zeilennummern verschoben: Der Satz „Testbetrieb 30 + 90 Tage, soweit dieser eingeschaltet ist“ steht nun in **Zeile 66** (weiter bedingt formuliert), während **Zeile 62** den öffentlichen Demozugang (`DEMO-2-3ee5b2d3`) und die fail-closed 14-Tage-Vorschauprüfung bei `LOESCHWIRKUNG_FREIGEGEBEN === false` (keine automatische unwiderrufliche Löschung aktiv) beschreibt. Die Angabe zu den In-App-Sicherungen steht nun in **Zeile 106** und nennt ausdrücklich „die 20 neuesten bleiben länger; vorläufig, noch keine automatische Ausdünnung auch im Modus ‚an‘“.

| Fundstelle | Aussage (gekürzt) | Markierung | Begründung |
|---|---|---|---|
| `rechtliches/datenschutz.md:94` *(R3.8: `:106`)* | „In-App-Sicherungen höchstens 90 Tage“ | [WIDERSPRICHT IST] *(in R3.8 bereinigt)* | Historisch 03.12.: 20 neueste blieben länger, Ausdünnen nur im Modus „an“. In R3.8 (`:106`) ausdrücklich als vorläufig (keine automatische Ausdünnung auch im Modus „an“) gekennzeichnet. |
| `rechtliches/datenschutz.md:62` *(R3.8: `:66`)* | Testbetrieb 30 + 90 Tage, „soweit dieser eingeschaltet ist“ | – (schon `[ZU_KLAEREN]`) | Ist richtig bedingt formuliert; die Wirkung auf Sicherungen steht als offen da. Auf R3.8 `:62` steht nun korrekt der Demo-Status mit fail-closed 14-Tage-Vorschau (`LOESCHWIRKUNG_FREIGEGEBEN === false`). |
| `rechtliches/auftragsverarbeitung.md:119` | Der Auftragsverarbeiter „stellt bei eingeschaltetem Lauf die Löschung nach Wiederherstellung wieder her“ | [NICHT NACHGEWIESEN] | Gilt nur für die In-App-Wiederherstellung. Für den restic-Komplett-Restore gibt es keinen Weg (Abschnitt 2). |
| `rechtliches/auftragsverarbeitung.md:156` | In-App-Sicherungen „höchstens 90 Tage“, wirksam im Modus „an“ | – (bedingt) | Die Ausnahme „20 neueste“ ist genannt, die Bedingung auch. |
| `rechtliches/auftragsverarbeitung.md:158` | restic 7/4/12, „bis zu rund 12 Monate“ | – (beschreibt Ist) | Die Objektversionen im Object Storage als weitere Ebene fehlen (Abschnitt 1). |
| `rechtliches/loeschkonzept.md:60` | „Nach Wiederherstellung einer Sicherung Löschung erneut anwenden, bevor der Stand für Nutzer sichtbar wird.“ | [ORGANISATORISCH] [NICHT NACHGEWIESEN] | Technisch nur In-App und nur im Modus „an“. Der Nachweis nach S-5 steht aus. |
| `rechtliches/loeschkonzept.md:68`, `:72` | RET-003, RET-007: Gelöschtes erscheint nach Wiederherstellung nicht wieder | [NICHT NACHGEWIESEN] | Das sind Prüffälle, kein Ergebnis (S-5 offen). |
| `rechtliches/agb.md:37` | Testzugänge nach 90 Tagen gelöscht | – (schon `[ZU_KLAEREN]`) | Die Wirkung auf Sicherungskopien ist als offen benannt. |
| `rechtliches/agb.md:125` | Zusage „Sicherungskopien binnen 60 Tagen“ wird nicht gegeben | – (richtig) | Nach S-1 sind 60 Tage künftig **Ziel**; die Formulierung bleibt der Rechtsprüfung überlassen (Q6.1). |
| `rechtliches/data-act-wechsel-export.md:36` | „Löschung nach Export und Ablauf der vereinbarten Frist, einschließlich Sicherungen“ | [NICHT NACHGEWIESEN] | Die Löschung in Sicherungen folgt nur der Rotation. Ein gezieltes Löschen eines Betriebs aus restic-Ständen ist nicht vorgesehen. |
| `rechtliches/tom-register.md:15` (T-02) | Verschlüsselung ruhender Daten, Status OFFEN | – (richtig) | Verweis auf Abschnitt 4. |

## 9. Was diese Unterlage nicht tut

- Sie ändert keine Skripte, Werte, Schalter oder Rechtstexte.
- Sie löst kein `forget`, `prune` und keinen Löschlauf aus.
- Sie bewertet nicht, ob eine Frist rechtlich genügt; das ist Sache der Rechtsprüfung.
- Die Werte aus dem Betrieb stammen aus `docs/acc45/SICHERUNG-IST-2026-12-03.md` (03.12.2026). Noch **unbelegt** und beim Betreiber angefragt:
  - Lifecycle-Regel und Versionierung des Object Storage;
  - Plan und Aufbewahrung bei Acronis;
  - Verschlüsselung der Datenträger beim Anbieter.
