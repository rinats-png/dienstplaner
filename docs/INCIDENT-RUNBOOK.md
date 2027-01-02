# Incident-Runbook

Stand 2026-11-03 (WP-41) · Nachtrag 2026-12-23 (`D-14` / `D-23` / `D-24`). Je Symptom: **Erkennen → Sofortmaßnahme → Diagnose (zuerst nur lesend) → Behebung →
Nachbereitung**. Befehle gelten im Verzeichnis der Anwendung auf dem VPS als Benutzer `admin`, ohne sudo. Keine
Adressen, keine Zugangsdaten in diesem Dokument.

> **Stand-Nachtrag 2026-12-23 (`D-14` & Betriebs-Runbooks):** Für externe Überwachung und kostenfreie Alarmierung (`0 €`, `0` PII: IONOS-Server-Monitoring, UptimeRobot Free / HetrixTools Free, Healthchecks.io Free, `CENTRIC_ALARM_WEBHOOK`, IONOS-SMTP-Sicherungsalarm — Resend in Produktion nicht eingesetzt) siehe [BETRIEB-UEBERWACHUNG.md](BETRIEB-UEBERWACHUNG.md), [BETRIEB-ALARMIERUNG.md](BETRIEB-ALARMIERUNG.md) und [BETRIEB-SICHERUNGSALARM.md](BETRIEB-SICHERUNGSALARM.md). Die noch ausstehenden Host-Wartungsschritte (`BE-05` Option A, `BE-3`, Kombi-Probe `P27-E5`, `P0-E1`) und die gebündelte Betreibersitzung stehen in [D23-BE05-WARTUNGSPLAN-RUNBOOK.md](betrieb/D23-BE05-WARTUNGSPLAN-RUNBOOK.md) und [D24-BETREIBERSITZUNG-TESTPLAN.md](betrieb/D24-BETREIBERSITZUNG-TESTPLAN.md).

Grundregeln:

1. **Erst lesen, dann handeln.** Jede Diagnose beginnt mit Befehlen, die nichts verändern.
2. **R0 vor Experiment.** Ist unklar, ob Daten Schaden nehmen: `./abschalten.sh --trocken`, dann `./abschalten.sh`.
3. **Kein `sudo`, kein root-Container** auf `data/` — Dateien gehörten sonst root, der Dienst (uid 1000) könnte sie
   nicht lesen.
4. **Alles ins Protokoll:** Zeitpunkte, Beobachtungen, Befehle, Entscheidungen — die Grundlage für Nachbereitung und
   eine etwaige Meldung.

Lesende Grundbefehle (in allen Fällen zuerst):

    docker compose ps                                   # Zustand, healthy?
    docker compose logs --since 30m centric-dp-web      # Serverprotokoll (ohne Klartextadressen)
    docker exec centric-dp-web node -e "fetch('http://127.0.0.1:3000/gesund?detail=1').then(r=>r.text()).then(console.log)"
    df -h . && du -sh data                              # Platz
    tail -n 50 betrieb-protokoll.log                    # Auslieferungen, R0, Rücksprung
    cat ~/sicherung/status.json ~/sicherung/probe-status.json

Die Detailansicht von /gesund ist nur per `docker exec` erreichbar; nach außen steht nur die Stufe
([BETRIEB-UEBERWACHUNG.md](BETRIEB-UEBERWACHUNG.md) §1).

---

## 1. Ablage kritisch (`ablage`, /gesund 503, Alarm „kritisch“)

- **Erkennen:** Alarm mit `betroffen: ["ablage"]`, externer Check rot, Container unhealthy; Detail `ablage.text`
  („Probe gescheitert (EACCES/ENOSPC/EROFS …)“).
- **Sofort:** Schreibt der Dienst nicht verlässlich, keine weiteren Eingriffe in `data/`. Nutzer:innen ggf. kurz
  informieren. Bei Verdacht auf Datenträgerschaden: R0.
- **Diagnose (lesend):** `ls -ld data data/.gesund`, Eigentümer (uid 1000) und Modus; `df -h .`; Kernelmeldungen
  (Dateisystem schreibgeschützt?) — `dmesg` braucht meist root; ohne root `journalctl -k -n 50`, falls `admin` das
  Journal lesen darf, sonst die Konsole/Meldungen des Anbieters; `mount | grep " $(df --output=target . | tail -1) "`.
- **Behebung:** Ursache beheben (Rechte zurück auf uid 1000 — ohne root nur, wenn `admin` Eigentümer ist; Platz
  schaffen, siehe 2; Dateisystem prüfen lassen). Danach `docker compose restart` nur, wenn die Raumsperre hängt.
- **Nachbereitung:** Detailansicht wieder „ok“; Sicherung von Hand anstoßen; Ursache dokumentieren.

## 2. Platz knapp oder kritisch (`platz`)

- **Erkennen:** Alarm `platz`; nach außen `warnung` (auch bei „kritisch“ — ein Neustart hilft nicht).
- **Sofort:** Keine Auslieferung — `deploy.sh` wechselt bei kritischem Platz ohnehin nicht.
- **Diagnose:** `df -h .`, `du -sh data/* deploy-sicherungen/* ~/sicherung/* 2>/dev/null | sort -h | tail`,
  `docker system df`.
- **Behebung:** alte Sicherungen unter `deploy-sicherungen/` und `~/sicherung/lokal` prüfen. `deploy.sh` behält die
  jüngsten 5 vollständigen und — ab WP-31b — zusätzlich die Sicherung der letzten erfolgreichen Auslieferung (Name in
  `deploy-sicherungen/.letzte-erfolgreiche`); **diese nie von Hand löschen**, sie ist der Rückweg auf den Stand vor
  der letzten Auslieferung. Unvollständige (ohne `FERTIG`) sind Reste abgebrochener Läufe; ungenutzte Bilder entfernen — **nie** das laufende Bild, nie `vorherig`, und den Digest der
  Sicherung außer Haus (`CENTRIC_PROD_IMAGE`) nachziehen, wenn er sich ändert. Plattenvergrößerung beim Anbieter.
- **Nachbereitung:** Wachstum beobachten; Schwellen nur bewusst ändern.

## 3. Sicherung zu alt (`sicherung`) oder Alarm der Sicherung außer Haus

- **Erkennen:** Alarm `sicherung` (wenn eingerichtet; Mount `/sicherung-status:ro` in `deploy/compose.yml` bleibt wegen `deploy/haertung-soll.json` auskommentiert — Host-Prüfung über `alarm.sh`, `sicherung-alarm` und Healthchecks.io `ALARM_PING_URL`, sobald eingerichtet) oder Totmannschalter der Sicherung.
- **Sofort:** nichts löschen; keine Auslieferung, bis eine Sicherung steht.
- **Diagnose und Behebung:** [BETRIEB-SICHERUNG.md](BETRIEB-SICHERUNG.md) §3 — Feld `schritt` in `status.json` nennt die
  Stelle, die Tabelle dort die Abhilfe.
- **Nachbereitung:** Lauf von Hand, `status.json` „ok“, Alarm grün.

## 4. Löschlauf überfällig oder mit Fehlern (`loeschlauf`)

- **Erkennen:** Detail `loeschlauf.alterStunden` > 26 oder `fehler` > 0.
- **Diagnose:** `docker compose logs centric-dp-web | grep -i löschlauf`; Ist `CENTRIC_AUFRAEUMEN=aus` gesetzt?
- **Behebung:** Ein Raum, bei dem etwas liegen blieb, wird beim nächsten Lauf erneut versucht. Bleibt derselbe Fehler:
  Raum mit `ablage-pruefen` (siehe 8) prüfen. Nie von Hand Dateien eines Raums löschen.
- **Nachbereitung:** Vermerk prüfen (Detailansicht).

## 5. Fehlerhäufung (`fehler`: 5xx, unlesbar, Journal, Bremse)

- **Erkennen:** Detail `fehler` mit Zählern der letzten 15 min.
- **Diagnose:** `docker compose logs --since 30m centric-dp-web | grep -E "Interner Fehler|nicht lesbar|Journal|bremse-ausfall"`.
- **Behebung je Zähler:** `unlesbar` → 8; `bremse-ausfall` → 9; `429-last` → 12; `journal` (abgebrochene Schreibvorgänge zu Ende
  geschrieben) ist allein harmlos, gehäuft ein Hinweis auf Abbrüche (Platte, Speichergrenze 2048 MB?); `5xx` → Logzeilen
  lesen, ggf. jüngste Auslieferung im Verdacht → R0 oder Rücksprung.
- **Nachbereitung:** Zähler fallen nach 15 min von selbst.

## 6. Zeitgrenze der Prüfung („Ablage kritisch: Zeitgrenze“)

- **Erkennen:** Detail `ablage.text = "Zeitgrenze"` — die Prüfung brauchte länger als die Grenze, meist hängendes
  Dateisystem oder extrem langsame Platte. *(Die Zeitgrenze ist mit WP-05b eingeführt; ist sie im laufenden Stand
  noch nicht enthalten, zeigt sich dasselbe als hängende Detailansicht.)*
- **Sofort:** wie 1. Nicht wiederholt neu starten.
- **Diagnose:** Kernelmeldungen (`journalctl -k -n 50`, falls erlaubt; `dmesg` nur mit root; sonst Anbieter-Konsole),
  `iostat`/`vmstat 1 5` falls vorhanden, `docker stats --no-stream`.
- **Behebung:** Ursache am Datenträger/Anbieter; bei Hängern eines Netz-Dateisystems dieses zuerst.

## 7. Container unhealthy oder Dienst nicht erreichbar

- **Erkennen:** externer Check rot; `docker compose ps` zeigt `unhealthy` oder `exited`.
- **Diagnose:** Logs (Start verweigert wegen Prozesssperre? ungültige `CENTRIC_VERTRAUTE_PROXYS`? fehlender Pfeffer?),
  `docker inspect --format '{{json .State.Health}}' centric-dp-web`.
- **Behebung:** Konfiguration korrigieren; nach hartem Abbruch bis ~50 s warten (Prozesssperre). Kam es mit einer
  Auslieferung: R0 oder Rücksprung ([BETRIEBSHANDBUCH.md](BETRIEBSHANDBUCH.md) §4).
- **Nachbereitung:** Freigabeliste (ggf. `gesperrt` mit Grund).

## 8. Ein Raum antwortet mit 503 „nicht vollständig lesbar“ (`BESTAND_UNLESBAR`)

- **Erkennen:** Betroffene melden 503 beim Öffnen/Speichern; andere Räume arbeiten; Zähler `unlesbar`.
  Mit `CENTRIC_STEMPEL_SEGMENTWEISE` stempelt der Raum weiter. Erkennen über Zähler `unlesbar`, nicht über 503
  (auch das milde Lesen zählt eine übergangene Scherbe).
- **Dauerwarnung:** Eine beschädigte Scherbe hält `/gesund` auf `warnung` (`fehler`, Zähler `unlesbar`). Jedes Lesen
  des Raums zählt sie neu (`bestand.mjs`, mildes und strenges Lesen), das Fenster von 15 Minuten läuft also nie leer.
  Das endet erst, wenn die Scherbe mit `ablage-pruefen` beiseitegelegt ist. Neustarts oder Warten helfen nicht.
- **Alarmierung während der Dauerwarnung (seit W174, Betreiberentscheidung F24):** Der Alarm unterscheidet Warnungen
  nach Prüfung, Stufe und Ursache (`gesund.mjs`, `alarmGeber`; bei `fehler` die Liste `ursachen`, z. B. `unlesbar`,
  `5xx`). Die bekannte Scherbe verdeckt nichts mehr. Eine neue Warnung derselben oder einer schwereren Stufe löst
  sofort einen eigenen Alarm aus, ebenso eine neue Ursache in `fehler`. Beispiele: `sicherung` nach dem Lauf um 02:30 UTC,
  `5xx` neben `unlesbar`. Dieselbe Warnung wiederholt sich nicht, es bleibt bei der Erinnerung nach 6 h. Eine Ursache,
  die in derselben Störung schon gemeldet war, kurz verschwand und wiederkommt, gilt nicht als neu.
  **Handlung:** Jeden Alarm in der Liste `betroffen` und in `/gesund` (`pruefungen`, bei `fehler` die `ursachen`)
  ansehen. Die Scherbe trotzdem vorrangig beiseitelegen: Bis dahin bleibt die Störung offen, und eine Entwarnung
  kommt erst danach.
- **Sofort:** Nichts im Raum erzwingen. Das 503 ist Absicht (ein Bestand mit Lücke würde beim Speichern Daten löschen).
- **Diagnose und Behebung:** [BETRIEB-SICHERUNG.md](BETRIEB-SICHERUNG.md) §4a — `ablage-pruefen.mjs` im Bild des
  Dienstes, nie als root; Entscheidung nach [RESTORE-ANLEITUNG.md](RESTORE-ANLEITUNG.md).
- **Nachbereitung:** Ursache (Abbruch, Platte) klären; Sicherung prüfen.

## 9. Bremse arbeitet fail-closed (`bremse-ausfall`)

- **Erkennen:** Log „bremse-ausfall (art): … zähle im Prozessspeicher weiter“; Zähler `bremse-ausfall`.
- **Bedeutung:** Die Zählerablage (`centric-takt`) war nicht lesbar/schreibbar; die Bremse zählt im Prozess weiter und
  lässt nicht durch. Anmeldungen können strenger gebremst werden.
- **Diagnose:** Rechte und Platz (`ls -ld data/centric-takt`, 1 und 2).
- **Behebung:** Ursache beheben; ein Neustart leert die prozesslokalen Zähler.

## 10. Verdacht auf Datenabfluss oder kompromittierten Zugang

Beispiele: unbekannte Anmeldungen, ein Code taucht außerhalb auf, ein Verwalterschlüssel ist abhandengekommen,
ungewöhnliche Lesezugriffe, fremde Änderungen an Rollen.

- **Sofort (in dieser Reihenfolge):**
  1. Betroffene Zugänge sperren: Zugangscode zurückziehen (Leitung bzw. Betreiberkonsole; laufende Sitzungen enden
     mit), Verwalterschlüssel sperren, Konto deaktivieren. Zwei-Faktor-Geheimnis bei Verdacht neu einrichten.
  2. Bei Verdacht auf Server- oder Repositorykompromittierung: R0, Zugänge zum VPS und zu GitHub prüfen und rotieren.
  3. **Beweise sichern, bevor etwas gelöscht wird:** Logs (`docker compose logs > …`), `betrieb-protokoll.log`,
     Betriebs- und Betreiberprotokoll in der Anwendung, Zeitpunkte.
- **Diagnose (lesend):** Betreiberprotokoll und Protokoll der Anmeldungen (Spur ohne Klartextadressen), Verwalterliste
  (`GET /einrichten/verwalter`), Zugangsübersicht der Konsole.
- **Behebung:** Ursache schließen, neue Codes ausgeben, Betroffene informieren.
- **Meldepflicht (Hinweis, keine Rechtsberatung):** Bei einer Verletzung des Schutzes personenbezogener Daten sieht
  Art. 33 DSGVO eine Meldung an die zuständige Aufsichtsbehörde **unverzüglich und möglichst binnen 72 Stunden,
  nachdem die Verletzung bekannt wurde**, vor — **es sei denn, die Verletzung führt voraussichtlich nicht zu einem
  Risiko für die Rechte und Freiheiten natürlicher Personen**; eine spätere Meldung ist zu begründen; Art. 34 regelt die Benachrichtigung Betroffener bei hohem Risiko. CENTRIC verarbeitet
  Personaldaten im Auftrag der Betriebe — die Betriebe sind Verantwortliche und unverzüglich zu informieren
  (Auftragsverarbeitung, Art. 33 Abs. 2). Die Bewertung trifft der Verantwortliche, ggf. mit Datenschutzbeauftragten
  und rechtlicher Beratung. Ein Zeitprotokoll ab dem ersten Hinweis erleichtert die Frist.
- **Nachbereitung:** Bericht (was, wann, wer betroffen, Maßnahmen), Restrisiken in [SICHERHEIT.md](../SICHERHEIT.md)
  aktualisieren.

## 11. Fehlgeschlagene Auslieferung

- `deploy.sh` meldet und führt R0 bzw. Rücksprung selbst aus; Exit 8 heißt: R0 nicht sicher erreicht — **sofort** von
  Hand nachsehen (`docker compose ps`, `./abschalten.sh`).
- Danach: [DEPLOY-AUTOMATISIERUNG.md](DEPLOY-AUTOMATISIERUNG.md) §1, Freigabeliste nachziehen.
- **Kein Abbild-Rückweg auf ein Abbild ohne Rücksprungschutz nach dem ersten relevanten Schreibvorgang (Regel 15.12.2026):** Ein
  Abbild vor dem Rücksprungschutz kennt weder die Sperre noch den Höchststand noch die Ruhe von Zugängen; Zugänge, die der neuere Stand
  nur per Sperre geschlossen hielt (u. a. die Leitungen), würden dort nicht mehr als geschlossen behandelt. `deploy.sh` und
  `ruecksprung.sh` prüfen das selbst vor jeder Handlung (Exit 3, auch von Hand und im Trockenlauf, ohne Notausstieg): Ein Abbild
  ohne Rücksprungschutz wird nur bei sauberem, eindeutig lesbarem Zustand gestartet, und die fest eingebaute Sperre gilt zusätzlich
  (BETRIEBSHANDBUCH.md §4). Die Freigabeliste `FREIGEGEBENE-IMAGES.md` führt solche Abbilder auf `gesperrt` (Sperrliste, zusätzliche
  Betriebsregel). Wege ohne diese Skripte (Handweg, `.env` mit `docker compose up`, Rückwegsätze, eigene Auslieferungsskripte) starten ein
  Abbild erst, wenn `./ruecksprung.sh --pruefen=ausliefern sha256:<Digest>` mit Exit 0 endet. Im Ernstfall: **Datenrückweg auf dem neueren
  Stand** (`wiederherstellen … --widerrufstand <Marke>`, danach `widerrufstand-freigeben`, RESTORE-ANLEITUNG.md §3b), bei nicht
  behebbarem Defekt **R0** (`./abschalten.sh`, Dienst aus). Die Notfallregel „Zugänge im alten Abbild sperren“ ist ausgeschlossen
  (irreversible Massenwiderrufung). `zustand/` nie zurücktauschen.

## 12. Lastgrenze lehnt ehrliche Anfragen ab (`429-last`)

- **Erkennen:** Detail `fehler.429-last` ≥ Schwelle; Nutzende melden „Gerade stempeln sehr viele gleichzeitig“ oder
  „Bitte in … erneut versuchen“ beim Anmelden. Das Betriebsprotokoll (Konsole) zeigt `gebremst` mit `stempeln (Person)`,
  `stempeln (Raum)` oder `Lastgrenze gelungener Anmeldungen`.
- **Bedeutung:** Eine Spitze (Schichtwechsel, Anmeldewelle) liegt über einer der Lastgrenzen. Es wurde **nichts
  gestempelt und keine Sitzung angelegt**; die App wiederholt bis zu zweimal selbst (Retry-After, höchstens 15 s) und
  sagt dann „noch NICHT erfasst — bitte erneut tippen“. Grenzen: Stempeln je Person 10/min; je Raum nach Größe
  (900/min bis 1000 Personen, 240/min bis 2000, 200/min darüber); gelungene Anmeldungen je Betrieb 1000 je 5 min.
  Fehlversuche beim Anmelden zählen nicht hier, sondern bleiben streng (8 je 5 min und Herkunft).
- **Diagnose:** Betrieb und Uhrzeit im Protokoll; Stempelt eine einzelne Person ständig (Gerät in der Schleife)? Dann
  nur deren Gerät. Viele Personen? Dann Spitze: Betriebsgröße und Zeit festhalten.
- **Behebung:** Einzelnes Gerät: App schließen/neu laden. Wiederkehrende Spitze: Werte und Ablauf der Grenzen in
  `server/lib/schutz.mjs` (`GRENZEN`, `stempelDeckel`) mit dem Nachweis `docs/acc45/wp28-nachweis.md` prüfen — nicht
  vor Ort ändern; die Grenzen schützen die Rechenleistung des einen Prozesses.
- **Nachbereitung:** Zähler fällt nach 15 min.

## 13. Konto ohne zweiten Faktor ausgesperrt (Gerät und Codes verloren, „ruecksprung“)

- **Erkennen:** Eine Person meldet, dass sie sich mit Passwort nicht mehr anmelden kann, weil Gerät und
  Wiederherstellungscodes fehlen; oder die Anmeldung antwortet `zweifaktor: "ruecksprung"` (nach einer
  Wiederherstellung). Kein Systemalarm — die Meldung kommt von der Person oder ihrer Leitung.
- **Sofortmaßnahme:** Nichts in der Anwendung ändern. **Identität prüfen**, bevor irgendetwas geschieht: persönlich mit
  Lichtbildausweis oder Rückruf über die beim Betrieb hinterlegte Nummer, nie allein per Mail; bei einer Leitung
  zusätzlich eine zweite Leitung oder den Vertragspartner. Anfragen unter Zeitdruck oder über ungewohnte Wege sind ein
  Warnzeichen (Social Engineering) — dann §10 prüfen.
- **Diagnose (lesend):** Gibt es ein Konto zu der Adresse, ist es aktiv? War der Faktor eingerichtet? (Sonst gilt der
  Ersteinrichtungscode, nicht dieser Weg.) Gab es kürzlich eine Wiederherstellung ([RESTORE-ANLEITUNG.md](RESTORE-ANLEITUNG.md) §3)?
- **Behebung:** Ablauf [BETRIEBSHANDBUCH.md](BETRIEBSHANDBUCH.md) §5.1 — Server stoppen,
  `werkzeug/kontofaktor-uebergeben.mjs --email … --ja`, Server starten, Geheimnis **persönlich** übergeben; die Person
  muss bei der ersten Anmeldung sofort das Gerät wechseln (vorher keine Sitzung).
- **Nachbereitung:** Vorgang festhalten (Datum, Prüfweg, Prüfender, Protokollzeile `Konto-Faktor · offline übergeben`),
  keine Codes oder Geheimnisse notieren. Abschluss des Gerätewechsels bestätigen lassen (Protokollzeile `Konto-Faktor ·
  Gerät gewechselt`).

## 14. Rücksprung des Zustands (`widerrufbuchsicherung`: „Rücksprung des Zustands“, Start: `FEHLER Rücksprung des Zustands`)

- **Bedeutung:** Im Zustandsverzeichnis fehlen Einträge, die die letzte Sicherung der Bücher kennt — meist wurde
  `zustand/` aus einer Handkopie oder einem älteren Abbild zurückgelegt. Ablösebuch und Löschbuch antworten 503
  (fail-closed), wenn ihre Schalter an sind.
- **Abhilfe:** Server stoppen, letzte Kopie aus der Sicherung der Bücher holen, `node werkzeug/ablage-sicherung.mjs
  widerrufbuch-vereinen --zustand <Ordner> --kopie <Kopie>` (BEREITSTELLUNG.md §5.4), starten, `/gesund` prüfen.
- **Pflicht:** `zustand/` nie aus einer Handkopie zurückspielen; nach jeder Arbeit daran `widerrufbuch-vereinen`
  (BETRIEBSHANDBUCH.md §5.2).
- **Server startet gesperrt (`ALARM Widerrufstand`), obwohl nichts zurückgelegt wurde:** Nach einer Wiederherstellung „keine alten
  Zugänge“ auf einem Host, auf dem der Server schon lief, oder bei der Wiederholung einer abgebrochenen Wiederherstellung (Quelle
  `hoechststand-fehlt`). Nichts ist widerrufen worden. Ausweg: Server stoppen, mit der jüngsten Kopie `widerrufstand-freigeben`
  (BETRIEBSHANDBUCH.md §5.2a, „Sperre ohne echten Rücksprung“); ohne Kopie nur der dort genannte Weg mit `--ohne-widerrufstand`.
- **Weitere Befunde mit `CENTRIC_ABLOESEBUCH=true` (Review W13 B1/B2):** `CENTRIC_WIDERRUFBUCH_SICHERUNG_STATUS fehlt`,
  `keine Kopie der letzten Buchsicherung` oder `Kopie … nicht prüfbar` führen ebenfalls zu 503 des Ablösebuchs und
  einem Fehler in `/gesund`; ebenso `Beglaubigung der Kopien …` und `Statusdatei nicht beglaubigt` (Siegel fehlt, verändert oder
  anderer Pfeffer). Abhilfe: Variable auf `/zustand/sicherung-status/widerrufbuch-status.json` setzen (kein Mount nötig, BEREITSTELLUNG.md
  „Statusbereitstellung“), den Job `widerrufbuch-sicherung.sh` einmal laufen lassen (er veröffentlicht die Projektion neu), neu erzeugen. Ein Rücksprung NUR des Zustands wird zusätzlich über
  den Höchststand in der Ablage (`widerrufbuch:hoechststand`) erkannt.
- **Platte voll (A1):** Scheitert beim Anmelden, Faktor- oder Passwortwechsel das Schreiben der Ablage, wird die
  Vormerkung im Buch verworfen. Ist auch das Buch nicht schreibbar, hält der Server den Verwurf im Speicher und als
  Nachtrag (`kontowiderrufbuch:verwurf`) und trägt ihn nach, sobald wieder Platz ist — niemand wird ausgesperrt.
  Platz schaffen, dann NICHT neu starten, bevor `/gesund` keinen Nachtrag mehr meldet (ein Neustart verliert nur den
  Speicher, der Nachtrag in der Ablage bleibt, sofern er geschrieben werden konnte).
  **Restfall Platte voll + Neustart:** Konnte weder das Buch noch der Nachtrag geschrieben werden und startet der
  Server neu, ist der Verwurf verloren; die Vormerkung gilt nach 10 Minuten als Ablösung. Folge: Das Konto, dessen
  Faktor- oder Passwortwechsel scheiterte, kann sich mit dem ALTEN Faktor bzw. Passwort nicht mehr anmelden (der neue
  wurde nie gespeichert). Abhilfe: Passwort über „Passwort vergessen“ neu setzen bzw. den zweiten Faktor über den
  Wiederherstellungscode oder den Verlustweg neu einrichten. Kein Sicherheitsverlust (fail-closed), nur Aufwand.
- **Alarm (W13):** Die Überwachung muss auf die Stufe `widerrufbuchsicherung: kritisch` greifen, nicht nur auf den
  HTTP-Status — `/gesund` bleibt dabei 200 (Neustart/R0 hilft nicht). Der interne Alarm (BETRIEB-UEBERWACHUNG.md §3)
  meldet die Stufe „kritisch“ mit dem Namen der Prüfung; der externe Check braucht dafür das Schlüsselwort
  `"status":"ok"` (§4). Ein einzelner kurzer Befund während des stündlichen Jobs ist ausgeschlossen: Der Job ersetzt
  die Kopie je Datei atomar, und der Server liest eine fehlende Kopie nach 1 s erneut, ohne den Fehlbefund
  zwischenzuspeichern (L-1).

## 15. Betreiberzugang: zweiter Faktor verloren (Authenticator und Wiederherstellungscodes)

Betreiberentscheidung E-8 (03.12.2026): ein personengebundener Betreiberzugang, Wiederherstellung nur servernah. Es gibt
keinen Weg über das Netz, keinen zweiten Betreiberzugang „für den Notfall“ und keine feste Vorgabe.

- **Erkennen:** Die Betreiberkonsole verlangt den zweiten Faktor, der Betreiber hat weder Authenticator noch
  Wiederherstellungscode. Kein Systemalarm — die Meldung kommt vom Betreiber selbst.
- **Sofortmaßnahme:** Erst einen der `10` einmaligen Wiederherstellungscodes (`WIEDERHERSTELLUNG_ANZAHL=10`)
  versuchen (das Erneuerungsskript nimmt ihn statt des 6-stelligen Codes an) und danach über `WR-2` mit frischem
  TOTP erneuern. Ist der Verlust nicht erklärbar (Gerät gestohlen, Code weitergegeben), zuerst §10 prüfen. Wer
  den Faktor zurücksetzt, braucht beides: Bedienung des Servers **und** den Betreibercode.
- **Diagnose (lesend):** Wie viele Betreibercodes sind aktiv? Prüfung mit `deploy/betreiber/zugaenge-kontrolle.mjs`
  (Aufruf in [BETREIBER-ZUGAENGE-ERNEUERN.md](BETREIBER-ZUGAENGE-ERNEUERN.md) bzw. `docs/acc45/E8-ZUGANGSERNEUERUNG-ABLAUF.md`
  Abschnitt D). Erwartet: `Betreibercodes aktiv 1`. Zeigt die Kontrolle mehr als einen aktiven Betreibercode (größer als 1),
  nicht weitermachen: erst klären, woher der zusätzliche Code stammt (Raum, Kennung, Anlagezeit).
- **Behebung:** Offline-Rücksetzung mit `werkzeug/betreiber-2fa-zuruecksetzen.mjs`, Ablauf
  [BETREIBER-ZUGAENGE-ERNEUERN.md](BETREIBER-ZUGAENGE-ERNEUERN.md) „Notfall: Authenticator verloren“ (nur bei
  späterer ausdrücklicher Aktivierung von `WR-4`): Server stoppen, Betreibercode verdeckt eingeben (`read -rs C`,
  Zeile 1) sowie WR-4-Einmal-Token verdeckt eingeben (`read -rs T`, Zeile 2) und beides per Pipe an das Werkzeug mit
  `--ja --fall W-…` und `CENTRIC_BETREIBER_WR4_FREIGABE=1` übergeben (nie als Argument), Server starten, das neue
  Geheimnis in der App eintragen und mit dem ersten Code bestätigen.
  **Fail-Closed-Regel & Doppelverlust-Grenze (`WR-4`, `OP-04` vom `2026-12-30 11:49 CET`):** Im Einzelunternehmen
  besteht keine verpflichtende Ehepartner- oder Vertrauensperson (die frühere Pflichtbenennung, vormals `BE-06`,
  entfällt). `WR-4` ist absichtlich inaktiv (`CENTRIC_BETREIBER_WR4_FREIGABE=AUS`, `0` Vertrauenspersonen, `0` Fälle).
  `werkzeug/betreiber-2fa-zuruecksetzen.mjs` bleibt auf `WR-4` fail-closed: Ohne aktivierten Schalter und vorab
  hinterlegte, aktive Vertrauensperson bricht das Werkzeug ab — es gibt keinen Solo-Offline-Reset, keinen Mastercode,
  keinen E-Mail-only-Reset und keinen Ein-Personen-Rückweg. Bei einem künftig freigegebenen Reset enden alle
  Sitzungen des Codes; neue Wiederherstellungscodes erscheinen bei der Bestätigung, und die Anwendung ist während
  der Rücksetzung kurz nicht erreichbar.
  Fehlt auch der Betreibercode selbst, gilt der Ablauf der Zugangserneuerung (E-8), nicht dieser Weg.
- **Nachbereitung:** Kontrolle erneut ausführen (`Betreibercodes aktiv 1`, mit Faktor 1), `/gesund` ohne „kritisch“.
  Vorgang festhalten (Datum, Anlass, wer den Server bedient hat); keine Codes, Geheimnisse oder Wiederherstellungscodes
  ins Protokoll, in Tickets oder Chats. Neue Wiederherstellungscodes offline verwahren.

---

## 16. Auskunft, Vollausgabe und manuelle Sicherung antworten 503, Einsatznachweise nicht lesbar

- **Erkennen:** Für genau einen Betrieb antworten Auskunft (`/api/auskunft`), Vollausgabe (`/api/vollausgabe`, Sitzung und
  Sicherungsschlüssel) und die manuelle Sicherung (`/api/sicherung`: `SICHERUNG_FEHLGESCHLAGEN`) mit 503, die
  Vollausgabe/Auskunft mit `BESTAND_UNLESBAR`; der Serverprotokoll-Eintrag nennt „Einsatznachweise: Ablage unlesbar“. Andere
  Betriebe und alle übrigen Wege arbeiten. Absicht: Eine Datei ohne die Nachweise wäre unvollständig, ohne dass es auffiele.
  Die Raumlöschung (Kündigung) bleibt möglich; sie löscht die Ablage unabhängig von ihrer Form.
- **Sofort:** Nichts löschen, nichts von Hand ändern. Die Ablage nicht durch erneutes Erfassen von Nachweisen überschreiben
  lassen (der Erfassungsweg ersetzt eine unlesbare Ablage still durch eine leere Liste, wenn der Schalter
  `CENTRIC_EINSATZ_AUSWERTUNG` an ist).
- **Diagnose (nur lesend):** Die Datei liegt in `data/centric/` und heißt `einsatznachweis%3A<raum>%3A<64 Hexzeichen>.json`
  (Schlüssel `einsatznachweis:<raum>:<Hash der Betriebskennung>`; Zeichen außer Buchstaben, Ziffern, `_` und `-` sind
  `%XX`-kodiert). Erwartet wird ein Umschlag der Ablage, dessen Inhalt ein Objekt `{ v, mandantId, eintraege: [...] }`
  ist. Unlesbar heißt: der Inhalt ist kein Objekt mit einer Liste `eintraege`. Eine syntaktisch kaputte Datei meldet
  dagegen 500 (Ablage), nicht 503. Datei nur ansehen (`less`), nicht öffnen zum Speichern.
- **Behebung:** Die Datei in einem Wartungsfenster als Ganzes beiseitelegen (nicht bearbeiten, nicht löschen), Name mit
  Datum und Anlass versehen, z. B. `mv data/centric/<Datei> data/centric/<Datei>.beiseite-<JJJJMMTT>`, dazu eine Kopie
  der Datei und der letzten Sicherung. Danach liefern die drei Wege wieder, ohne Nachweise; die beiseitegelegte Datei
  ist der Beleg, was fehlt. Die Nachweise lassen sich nur aus einer Betriebssicherung ergänzen, die sie trägt
  (`nachweiseWiederherstellen` ergänzt, überschreibt nicht, was schon steht). Dem Betrieb mitteilen, dass die Auskunft
  oder Vollausgabe in der Zwischenzeit keine Einsatznachweise enthält, falls eine Frist läuft.
  **Betreiberfrage (nicht umgesetzt, vorgemerkt):** Soll bei einer laufenden Frist (Art. 15, ein Monat) eine Auskunft mit
  dem Vermerk „Nachweise nicht lesbar“ erlaubt sein? Bis zur Entscheidung gilt: nicht ausgeben, Ablage wie oben beiseitelegen.
  `werkzeug/ablage-pruefen.mjs` kennt dieses Präfix noch nicht.
- **Nachbereitung:** Ursache klären (Abbruch, Platte, von Hand geänderte Datei); Vorgang mit Datum und Dateiname festhalten.

## 17. Ein Raum antwortet mit 503 „Der Betrieb ist vorübergehend nicht verfügbar“ (Code `LOESCHBUCH`)

Gilt nur mit `CENTRIC_LOESCHBUCH=true` (Vorgabe aus; dann gibt es diese Antwort nie). Betriebsregeln zum Löschbuch: BETRIEBSHANDBUCH §5.4.

- **Erkennen:** Ein Betrieb (oder mehrere) bekommt auf Wegen mit Anmeldung 503 mit `code: "LOESCHBUCH"` und dem Text „Nach einer
  Wiederherstellung ließ sich nicht nachweisen, dass alle Löschungen angewandt sind.“ Header `retry-after`: 300 Sekunden, direkt nach dem
  Anwenden von Löschungen 2 Sekunden (dann genügt ein zweiter Versuch). Der Dienst läuft, `/gesund` bleibt 200 (nicht kritisch), meldet aber die Prüfung `loeschbuch` als `warnung` (Alarm; mit `?detail=1` im Container: Zahl der Räume und Gründe), andere Betriebe
  arbeiten, sofern ihre Räume freigegeben sind. Im Serverprotokoll steht beim Weg `/api/daten` „Raum nicht freigegeben (<Grund>)“, beim
  Start „FEHLER Löschbuch: N Raum/Räume nicht freigegeben“. Die übrigen Wege nennen den Grund nicht; er ergibt sich aus der Diagnose.
- **Sofort:** Nichts löschen, nichts von Hand ändern, den Raum nicht „durchwinken“. Die Sperre ist gewollt (fail-closed): Lieber ein
  Betrieb ohne Zugriff als eine Auslieferung gelöschter Personendaten. Keine Ausnahme setzen, bevor der Grund klar ist. Den Betrieb kurz
  informieren (Störung, keine Datenverluste).
- **Browser:** Bei Wartezeit 2 Sekunden (eben angewandte Löschungen) wiederholt der Browser das Lesen selbst (höchstens zweimal); bei 300 Sekunden nicht, die Person sieht den Satz des Servers. Die Marken der Ablage prüft lesend `werkzeug/loeschbuch-marken.mjs --pruefen` (BETRIEBSHANDBUCH §5.4 Regel 6); es nennt auffällige Marken und sagt die Zahl gesperrter Räume voraus.
- **Diagnose (nur lesend):**
  1. Neustartprotokoll und aktuelle Protokollzeilen ansehen: `docker compose logs --since 2h centric-dp-web | grep -i "Löschbuch"`.
  2. Liegt die Datei? `ls -l zustand/loeschungen.json` (auf dem Host das Verzeichnis `zustand/` der Anwendung). Fehlt sie oder ist sie 0 Byte groß: Grund „Buch“.
  3. Wurde der Zustand zurückgelegt oder die Ablage ersetzt (Wiederherstellung, Rückweg, Kopie)? `tail -n 50 betrieb-protokoll.log`. Hinweise
     auf „Rücksprung des Zustands“: Abschnitt 14.
  4. Die Datei nur ansehen (`less`), nie speichern. Das Buch wird nur angehängt; eine Kürzung (älterer Stand) oder ein fremdes Buch erkennt der
     Dienst und sperrt.
- **Behebung nach Grund:**
  - *Buch fehlt, beschädigt oder Widerrufbücher nicht prüfbar* (Grund „buch“): Dienst stoppen, die letzte Kopie der Widerrufbücher
    zurückführen (`widerrufbuch-vereinen`, BEREITSTELLUNG.md §5.4; Sicherung der Bücher: BETRIEB-SICHERUNG §7), Dienst starten, Startprotokoll
    „Löschbuch: N Räume geprüft …“ lesen. Vor jedem Ersetzen die vorhandene Datei **neben** die alte legen (z. B. `cp -p zustand/loeschungen.json
    zustand/loeschungen.json.vor-<JJJJMMTT>`), nie darüber.
  - *Buch gekürzt oder fremd* (Grund „buch-kuerzer“, „buch-fremd“): Ein älteres oder anderes Buch liegt im Zustand. Nicht freigeben. Das aktuelle
    Buch aus der letzten Kopie der Widerrufbücher holen (wie oben); gibt es keine, entscheidet der Betreiber (Ausnahme unten, nur nach Klärung).
  - *Raum gelöscht* (Grund „raum-geloescht“): Der Raum wurde (Kündigung, Löschlauf) gelöscht, danach liegt ein älteres Bild in der Ablage. Das
    Bild darf nicht ausgeliefert werden. Nichts zurückspielen. War die Löschung ein Irrtum, entscheidet allein der Betreiber über die Ausnahme (unten).
  - *Anwenden gescheitert* (Grund „anwenden“): Platte voll oder Bestand nicht schreibbar. Ursache beheben (Abschnitt 1 und 2), danach genügt ein
    erneuter Aufruf in der App; hilft das nicht, den Dienst einmal neu starten (der Start wendet an).
- **Ausnahme (letzter Weg, nur Betreiber):** `werkzeug/loeschbuch-ausnahme.mjs` (Aufruf im Kopf der Datei: Dienst stoppen, Betreibercode über die
  Standardeingabe, frischer Code der App, Begründung, höchstens 24 Stunden, mit `--ja`). Es wird dabei **nichts angewandt**; der Raum wird nur
  befristet ausgeliefert. Rückweg: Die Ausnahme endet von selbst; vorher das Buch zurückführen (oben) und den Dienst neu starten. Die Ausnahme steht
  gesiegelt im Zustand und im Protokoll; Grund und Aktenzeichen festhalten.
- **Nach dem Zurückspielen einer Ablage immer neu starten.** Löschungen von Konten wendet nur der Start an. Mit der zentralen Prüfung der
  zwölf weiteren Wege (BE-E7b, siehe BETRIEBSHANDBUCH §5.4) gilt die Freigabe zusätzlich bei jedem Aufruf; die Neustartpflicht bleibt.
- **Rückweg bei Fehleinschätzung:** Wurde ein Raum fälschlich gesperrt, heben nur die Rückführung des Buchs oder die Ausnahme die Sperre auf. Wurde ein
  Raum fälschlich freigegeben (Ausnahme zu früh), Ausnahme nicht verlängern, Dienst stoppen, Buch zurückführen, Dienst starten (der Start wendet
  die Löschungen an), Vorgang festhalten und prüfen, ob in der Zwischenzeit Daten gelöscht gedachter Personen gelesen wurden (Meldepflichten, Abschnitt 10).
- **Nachbereitung:** Ursache (Ablage oder Zustand zurückgelegt? Kopie der Bücher zu alt?), Dauer der Sperre, Zahl der betroffenen Betriebe, Ausnahme
  (ja/nein, Aktenzeichen) festhalten.

## 18. Auskunft (Art. 15 DSGVO) unter Fristdruck, Einsatznachweise nicht lesbar

Ergänzt Abschnitt 16 um das Verfahren. Ist-Stand der Technik (durch `pruefungen/auskunft-nachweise-unlesbar-be-e8.test.js` festgehalten): Sind die
Einsatznachweise eines Betriebs nicht lesbar, antwortet die Auskunft mit 503 `BESTAND_UNLESBAR` (falsche Form) oder 500 „Serverfehler“ (Datei
syntaktisch zerstört). Es wird **nie eine Teilausgabe erzeugt**; ein „Vermerk Nachweise nicht lesbar“ gibt es nicht (Option C ist nur ein Entwurf, nicht
umgesetzt, rechtlich nicht freigegeben). Die rechtliche Bewertung einer Teilauskunft steht aus (Kanzleifragen im Bericht der Fachpunkte); die Schritte
unten treffen darüber keine Aussage.

- **Verantwortung:** Die Auskunft erteilt der Betrieb als Verantwortlicher; CENTRIC unterstützt technisch. Der Betreiber von CENTRIC entscheidet nicht
  über Inhalt und Frist der Auskunft, sondern stellt sicher, dass der Betrieb eine vollständige Auskunft erzeugen kann, und informiert ihn rechtzeitig.
- **Sofort (am Tag der Meldung):**
  1. Vom Betrieb den **Eingang des Auskunftsverlangens** (Datum) erfragen und die Frist notieren: ein Monat ab Eingang (Art. 12 Abs. 3 DSGVO).
     Aktenzeichen für den Vorgang anlegen (keine Namen der betroffenen Person im Aktenzeichen).
  2. Die Auskunft in der App einmal auslösen und den Status festhalten (200 / 503 / 500). Nicht mehrfach in Folge wiederholen (Bremse).
  3. Bei 503 `BESTAND_UNLESBAR` oder 500: Abschnitt 16 ab „Diagnose“. **Nichts löschen und nichts erneut erfassen.**
- **Entscheidung nach Diagnose (innerhalb eines Arbeitstags):**
  - *Datei lässt sich aus der Betriebssicherung ersetzen* (Sicherung trägt die Nachweise): Datei beiseitelegen (Abschnitt 16, „Behebung“), Nachweise aus der
    Betriebssicherung ergänzen, Auskunft **erneut** erzeugen. Erst diese vollständige Ausgabe geht an den Betrieb.
  - *Keine lesbare Sicherung*: Die Datei beiseitelegen ist der letzte Weg; die danach erzeugte Auskunft enthält **keine** Einsatznachweise und ist
    **unvollständig**. Sie darf nicht still weitergegeben werden: Der Betrieb muss ausdrücklich informiert sein, dass sie unvollständig ist, und selbst (mit
    Kanzlei) entscheiden, ob und wie er teilweise auskunftet oder die Frist verlängert (Art. 12 Abs. 3 Satz 2: bis zu zwei weitere Monate bei Komplexität,
    mit Mitteilung an die betroffene Person **innerhalb des ersten Monats** und unter Angabe der Gründe, Art. 12 Abs. 3 Satz 3). Diese Entscheidung ist rechtlich zu klären, nicht technisch.
- **Zeitplan bei knapper Frist:** Bleiben bis zum Fristende weniger als fünf Arbeitstage und ist die vollständige Auskunft noch nicht möglich, den Betrieb **am selben
  Tag schriftlich** informieren (Stand, Ursache in einem Satz, voraussichtliche Behebung), damit er eine Fristverlängerung rechtzeitig prüfen kann.
- **Rückweg:** Die beiseitegelegte Datei bleibt als Beleg (nicht löschen, Aufbewahrung wie Abschnitt 16). Wurde eine unvollständige Auskunft erzeugt, ist
  sie mit Datum zu kennzeichnen und von der später vollständigen zu trennen; die vollständige Auskunft wird nach der Behebung neu erzeugt.
- **Nachbereitung:** Vorgang mit Datum, Aktenzeichen, Ursache, Entscheidung des Betriebs und Zeitpunkt der vollständigen Auskunft festhalten.

## 19. Notweg: die einzige Leitung eines Betriebs ist ausgetreten

Entscheidung E10 (15. und 16.12.2026): Es gibt **keinen** freigegebenen Wiedereinstellungsbefehl (er wird nach dem Funktionsfreeze als eigene,
autorisierte und protokollierte Handlung entschieden); das Werkzeug aus BETRIEBSHANDBUCH §5.1a hebt einen Austritt nie auf. Dieser Abschnitt legt das Vorgehen
im Einzelfall fest: BETRIEBSHANDBUCH §5.1b. Hier nur die Kurzfassung für den Störungsfall.

- **Erkennen:** Ein Betrieb meldet, niemand komme mehr hinein; die Vorschau des Werkzeugs (§5.1a) nennt „eingetragener Austritt“ und es gibt keine weitere Leitung.
- **Sofort:** Nichts ändern. Insbesondere **nicht** den Austritt im Widerrufbuch, den Personenstatus oder Zugangsdateien von Hand bearbeiten und **nicht**
  `--sperre-uebergehen` oder andere Schalter einsetzen, um den Austritt zu umgehen.
- **Diagnose (nur lesend):** BETRIEBSHANDBUCH §5.1b, Schritt 1 (Lage prüfen, nur Vorschau).
- **Behebung:** Nur nach der Entscheidung des Betreibers im Einzelfall (§5.1b, Schritte 2 bis 4). Ohne diese Entscheidung bleibt der Betrieb ohne Zugang, die Daten
  bleiben unverändert und gesichert.
- **Nachbereitung:** Vorgang, Entscheidung und Nachweise unter einem Aktenzeichen festhalten (§5.1b, Schritt 5).
