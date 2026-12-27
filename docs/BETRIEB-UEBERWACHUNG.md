# Betrieb: Überwachung und Alarme (WP-05)

Stand 2026-11-03 · D-14-Nachtrag 2026-12-23. Code und Doku. **Die externe Überwachung ist noch nicht eingerichtet:**
kein externer Uptime-Dienst, kein Alarm-Webhook, kein Healthchecks-Konto. Strategisch entschieden ist das **`0 €`-Konzept (`D-14`)**
auf der bestehenden IONOS-Infrastruktur mit **`0` Kundendaten / `0` Beschäftigtendaten**; offene Einrichtungshandlungen stehen in Abschnitt 5.

## 1. /gesund

Anmeldefrei. Nach außen nur die Stufe — keine Pfade, Raumnamen, Versionen,
Zahlen oder Fehlertexte:

| Antwort | HTTP | Bedeutung | Container |
|---|---|---|---|
| `{"status":"ok"}` | 200 | alles in Ordnung | healthy |
| `{"status":"warnung"}` | 200 | Aufmerksamkeit nötig, der Dienst arbeitet | healthy |
| `{"status":"kritisch"}` | 503 | Sperre, Ablage oder Zustandsverzeichnis kritisch: arbeitet nicht verlässlich | unhealthy |

Nur eine **kritische Sperre, Ablage oder ein unbrauchbares Zustandsverzeichnis** macht /gesund 503 und den Container
unhealthy (Healthcheck im Dockerfile und in `deploy/compose.yml`: `r.ok`).
**Kritisch wenig Platz** löst die Alarmstufe „kritisch“ aus (Alarm, Detail),
nach außen steht aber `{"status":"warnung"}` mit 200: Ein Neustart schafft
keinen Platz, eine Neustart-Schleife oder ein R0 im Deploy machte es
schlimmer (Review-Entscheidung N1). Stattdessen wechselt `deploy.sh` bei
kritisch wenig Platz nach der Sicherung gar nicht erst (docs/DEPLOY-AUTOMATISIERUNG.md).
Alte Sicherung oder gehäufte Fehler sind Warnungen.
`deploy-smoke.mjs` (WP-31) verlangt 200 und bleibt damit bei „warnung“ grün.

### Prüfungen

| Prüfung | warnung | kritisch |
|---|---|---|
| `sperre` — Raumsperre, Schreibstopp (raumsperre.mjs) | — | hängende Schreibarbeit oder Schreibstopp |
| `ablage` — Probe schreiben, synchronisieren, zurücklesen, löschen in `<Daten>/.gesund/` mit eigenem Dateinamen je Lauf (keine Kundendaten, keine Raumsperre, kein Store — daher kein Konflikt mit WP-02 und keiner mit älteren Fassungen von `ablage-sicherung`, die Punkt-Ordner überspringen); vor „kritisch“ einmal wiederholt | — | Probe scheitert zweimal |
| `zustand` — Zustandsverzeichnis `CENTRIC_ZUSTAND` (Schlüsselepoche, Widerrufbücher) lesbar und schreibbar; fehlt es, muss der Elternordner schreibbar sein; nie in der Ablage. Ohne es gilt kein Zugangscode, kein Konto-Zugang und kein Bestätigungslink (fail-closed) — Befund 2026-12-03: Probecontainer ohne `/zustand`-Mount meldete vorher 200 und verschickte unbrauchbare Registrierungslinks | — | nicht schreibbar, fehlt und nicht anlegbar, liegt in der Ablage |
| `platz` — freier Platz unter `CENTRIC_DATEN` | < `CENTRIC_GESUND_PLATZ_WARNUNG_PROZENT` (15) | < `CENTRIC_GESUND_PLATZ_KRITISCH_PROZENT` (3) oder < `CENTRIC_GESUND_PLATZ_KRITISCH_MB` (200) — nur Alarmstufe, nach außen „warnung“ |
| `sicherung` — Alter der letzten erfolgreichen Sicherung außer Haus (WP-04) | älter als `CENTRIC_GESUND_SICHERUNG_WARNUNG_STUNDEN` (26) oder Statusdatei unlesbar | — |
| `zustellung` — Mail und Push (WP-30), gleitend über 60 min: je Kanal zugestellt / zurückgestellt / endgültig fehlgeschlagen / Konfiguration abgelehnt; dazu `konfiguriert` ja/nein je Kanal (nie ein Wert, nie ein Empfänger, nie ein Text) | ein Kanal mit ≥ `CENTRIC_GESUND_ZUSTELLUNG_WARNUNG` (3) endgültigen Fehlschlägen **und** mehr Fehlschlägen als Zustellungen, oder eine Ablehnung von Schlüssel/Absender (401/403) | — |
| `widerrufbuchsicherung` — Sicherung der Widerrufbücher (BE-3) und Rücksprung des Zustands (W13) | Lauf gescheitert/veraltet, Rücksprung erkannt (Schalter aus) | mit `CENTRIC_ABLOESEBUCH=true`: Variable `CENTRIC_WIDERRUFBUCH_SICHERUNG_STATUS` fehlt, Kopie der letzten Buchsicherung fehlt oder nicht prüfbar — Ablösebuch und K-Buch antworten 503; nur Alarmstufe, nach außen „warnung“ (200). Der interne Alarm (§3) greift auf diese Stufe, der externe Check nur über das Schlüsselwort (§4) |
| `loeschlauf` — letzter Lauf des Löschlaufs (`aufraeumen:letzter`) | älter als `CENTRIC_GESUND_LOESCHLAUF_WARNUNG_STUNDEN` (26) oder mit Fehlern | — |
| `kapazitaet` — Bestandsgröße, Heap, Containerspeicher (lib/kapazitaet.mjs) | ≥ 16 MB Bestand, Heap oder Containerspeicher ≥ 80 % | ≥ 40 MB Bestand |
| `fehler` — gleitend über 15 min: 5xx-Antworten, unlesbare Räume, Journal-Wiederanläufe, Bremse fail-closed, `429-last` (Lastgrenze lehnte ehrliche Anfragen ab) | 5xx ≥ `CENTRIC_GESUND_5XX_WARNUNG` (10) oder `429-last` ≥ `CENTRIC_GESUND_429_WARNUNG` (20) oder eines der anderen ≥ 1 | — |
| `anmeldebremse` — nur mit `CENTRIC_ALARM_ANMELDEBREMSE=true` (`ABN-S2 S2-d`), gleitend über 15 min: Abweisung an der Gesamtgrenze bei Anmeldung mit Zugangscode oder Einlösung | Abweisungen ≥ 1 (nur Name `anmeldebremse`, ändert keine Bremsgrenze) | — |

`sicherung` braucht die atomare, geheimnisfreie Projektion der Statusdatei
(`werkzeug/sicherung-status-projektion.mjs`, geschrieben vom Host-Job mit
`CENTRIC_ZUSTAND_PFAD` nach `/zustand/sicherung-status/letzte-erfolgreiche.json`,
kein dritter Bind-Mount). In `deploy/compose.yml` bleibt die Zeile
`CENTRIC_SICHERUNG_STATUS` auskommentiert, bis die Projektion erstmals erzeugt
wurde. Ohne die Variable meldet die Prüfung „nicht eingerichtet“ und bleibt ok;
ist sie gesetzt und die Datei fehlt noch, antwortet `/gesund` mit HTTP 200
(`{"status":"warnung"}`, Container bleibt healthy).

Ergebnisse werden 10 s zwischengespeichert (`CENTRIC_GESUND_CACHE_MS`), und
gleichzeitige Aufrufe teilen sich eine laufende Prüfung (single-flight) — ein
Ansturm auf den anmeldefreien Endpunkt schreibt nicht je Anfrage eine Probe
und kann die Probe nicht gegen sich selbst laufen lassen (Review H1).
`<Daten>/.gesund/` wird nicht gesichert (Punkt-Ordner). Proben, die ein
abgebrochener Lauf liegen ließ, werden nach einer Stunde entfernt.

**Zeitgrenze (WP-05b R2):** Eine Prüfung, die länger als
`CENTRIC_GESUND_ZEITGRENZE_MS` (15000) braucht — etwa bei hängendem
Dateisystem —, ergibt „Ablage kritisch: Zeitgrenze“ (503, Alarm). Der Alarmtakt
hängt so nicht mit; solange die hängende Prüfung läuft, wird keine zweite
gestartet.

### Einzelheiten: nur von der eigenen Maschine

`GET /gesund?detail=1` liefert alle Prüfungen mit Werten (freier Platz,
Alter, Zählerstände) — aber nur, wenn die Gegenstelle `127.0.0.1`/`::1` ist
und kein `X-Forwarded-For`/`Forwarded` mitkommt. Sonst dieselbe Antwort wie
ohne `detail`. Im Betrieb heißt das: **nur per `docker exec` im Container**
(der Container veröffentlicht keinen Port; Caddy kommt über das Netz `proxy`).

    docker exec centric-dp-web node -e "fetch('http://127.0.0.1:3000/gesund?detail=1').then(r=>r.text()).then(console.log)"

Warum nicht „nur für Betreiber“ über eine Sitzung: Das hieße, Zustandsdaten
über denselben Weg auszuliefern wie Kundendaten, mit Anmeldung, Bremse und
Sitzungsprüfung in einem Endpunkt, der gerade dann antworten soll, wenn die
Ablage klemmt. „Nur lokal“ braucht keine Ablage, keinen Zugang und verrät
über Caddy nichts: Caddy erreicht den Container über das Netz `proxy`, nie
über 127.0.0.1, und setzt `X-Forwarded-For`.

## 2. Fehlerzählung

`server/lib/gesund-zaehler.mjs`: nur Art und Zeit, keine Raumnamen,
Adressen oder Fehlertexte. Haken in `server.mjs` (jede Antwort ≥ 500),
`server/lib/bestand.mjs` (unlesbar, Journal-Wiederanlauf) und
`server/lib/schutz.mjs` (Bremse zählt wegen Ablagefehler nur im Speicher).
Fenster 15 min, gleitend.

## 3. Alarm

Im Serverprozess: alle `CENTRIC_GESUND_TAKT_S` (60) eine frische Prüfung.
Entprellung `CENTRIC_ALARM_ENTPRELLUNG_S` (120): „nicht ok“ muss so lange
anhalten, bevor alarmiert wird — entprellt wird ok gegen nicht ok, nicht die
genaue Stufe, sonst gäbe ein Pendeln warnung ↔ kritisch nie einen Alarm
(Review M1). Gemeldet wird die schlimmste Stufe der laufenden Störung; eine
Verschärfung alarmiert sofort erneut. Ebenso muss „ok“ so lange anhalten,
bevor entwarnt wird.

**Hysterese (WP-05b R1):** Eine Störung beginnt mit der ersten schlechten
Messung und endet erst nach Entprellzeit ununterbrochenem „ok“. Ein kurzes
„ok“ zwischendurch setzt die Entprellung nicht zurück — auch ein Pendeln
ok ↔ kritisch jede Minute alarmiert damit binnen 5 min. Ein einzelner
Ausreißer, auf den nur „ok“ folgt, alarmiert nicht. Der Webhook folgt keiner Umleitung (`redirect: "error"`). Bleibt es
schlecht: Erinnerung nach `CENTRIC_ALARM_WIEDERHOLUNG_S` (6 h).
**Spätestens nach Takt + Entprellung + Takt ≈ 4 min** liegt der Alarm beim
Kanal (Prüfung `≤ 5 min` in `pruefungen/gesund.test.js`).

**Kanal: Vorgabe AUS.** Ohne `CENTRIC_ALARM_WEBHOOK` wird nur ins Log
geschrieben („kein Alarmkanal eingerichtet“). Mit einer `https://`-URL geht ein
POST mit JSON hinaus:

    {"dienst":"CENTRIC","art":"alarm|erinnerung|entwarnung","stufe":"warnung|kritisch|ok",
     "betroffen":["platz"],"zeit":"2026-11-03T08:00:00.000Z"}

Nur Prüfungsnamen, keine personenbezogenen Daten. Mail: über einen Webhook,
der an Mail weiterleitet (die meisten Alarm- und Uptime-Dienste können das);
eine eigene Mailanbindung im Server gibt es bewusst nicht — sie hinge an
Resend und fiele aus, wenn der Dienst selbst gestört ist. (Die Zustellung der
Benachrichtigungen an Beschäftigte hat dagegen ihre eigene Prüfung `zustellung`, WP-30.)

Grenze: Der Alarm läuft **im** Dienst. Steht der Container, alarmiert er
nicht — dafür ist der externe Check da (4).

### Meldungen in der Konsole, Eskalation, weitere Kanäle

Der Takt führt eine Ereignisliste (`alarm:historie`, `server/lib/alarm-historie.mjs`), sichtbar unter „Meldungen“ in der
Betreiberkonsole: Wiederkehr binnen 24 h wird gebündelt, jede Meldung ist bestätigbar, unbestätigte kritische werden
erneut gesendet, ab 7 Uhr gibt es höchstens eine Tagesübersicht. Datenschutzvorfälle stehen getrennt (nur Zeitpunkt und
Stand, 72-h-Erinnerung). Kanäle: Webhook, eine in der Konsole hinterlegte Mailadresse (eingerichteter Mailweg), Push an in der Konsole angemeldete Geräte (braucht VAPID).
Alle laufen im Anwendungsprozess; bei Ausfall von Anwendung oder Server meldet nur die Überwachung von außen.

Prüfung `kapazitaet` (`server/lib/kapazitaet.mjs`): größter Bestand ab 16 MB Warnung, ab 40 MB kritisch; Heap und
Containerspeicher ab 80 % Warnung. Herkunft der Werte: Kommentar im Modul. Keine zugesicherte Kapazität.

## 4. Externer Check & `D-14`-Zielarchitektur (`0 €`, `0` PII)

Nach Betreiberbeschluss **`D-14`** (`11.12.2026` / `22.12.2026` § 3, Doku-Stand `23.12.2026`) bleibt die bestehende **IONOS-Infrastruktur** erhalten; die Überwachung erfolgt durch eine **kostenfreie kombinierte 4-Ebenen-Lösung (`0 €` laufende Zusatzkosten, keine kostenpflichtigen Zusatzserver, `0` Kundendaten / `0` Beschäftigtendaten)**:

1. **Ebene 1 — IONOS-Server-Monitoring (`0 €` inklusive):** Host-Erreichbarkeit, CPU, Storage-I/O und Netzwerk auf Virtualisierungsebene beim Hoster.
2. **Ebene 2 — Anwendung & Host (`0 €`):** `/gesund` (`60 s` Takt, `120 s` Hysterese, `CENTRIC_ALARM_WEBHOOK`) sowie Host-Skript `deploy/alarm/alarm.sh` (`5-min`-Cron, `docs/BETRIEB-ALARMIERUNG.md`) und Sicherungsalarm (`docs/BETRIEB-SICHERUNGSALARM.md` über IONOS-SMTP).
3. **Ebene 3 — Kostenloser externer Uptime- & Keyword-Monitor (`0 €`):**
   - **UptimeRobot Free** (`0 €`, bis zu `50` Monitore, `5-Minuten-Takt`, HTTP(S) + Keyword; kommerzielle Nutzung laut Preisseite zulässig) **oder ergänzend HetrixTools Free** (`0 €`, `15` Monitore, `1-Minuten-Takt`, HTTP(S) + Keyword + integrierte SSL-/TLS-Ablaufprüfung; Hinweis: Login mindestens alle `90 Tage` erforderlich, sonst Pause). *Nicht empfohlen:* Better Stack Free („Free for personal use“).
   - **Überwachte Endpunkte (`0` PII):**
     - `https://centric-dienstplanung.de/` (HTTP `200`)
     - `https://app.centric-dienstplanung.de/` (HTTP `200`)
     - `https://app.centric-dienstplanung.de/gesund` (HTTP `200` **und** Keyword `"status":"ok"` — deckt `503 kritisch` und `200 {"status":"warnung"}` ab; Bestätigung nach `2` Fehlschlägen).
4. **Ebene 4 — Kostenloser Totmannschalter / Dead-Man-Switch (`0 €`):** **Healthchecks.io Free** (`0 €`, bis zu `20` Checks, nur anonyme UUID-Pings):
   - `ALARM_LEBENSZEICHEN_URL` (`alarm.sh`, Takt `5 min`, Karenz `15 min` — meldet Ausfall von Host-Monitor, Cron, Netz oder Server)
   - `ALARM_PING_URL` (`sicherung-ausser-haus.sh`, Takt `1 Tag`, Karenz `3 h`)
   - `PROBE_PING_URL` (`wiederherstellung-probe.sh`, monatlich am `3.`, Karenz `24 h`)
   - `widerrufbuch-sicherung.sh` (stündlich `:17`, Karenz `2 h`, sobald `BE-3` aktiv).

**Abdeckung der 12 Überwachungspunkte (`D-14` § 3):** Website (1), Anwendung (2), API `/gesund` mit Keyword (3), Server-Erreichbarkeit über IONOS + extern + `alarm.sh` (4), TLS-Ablaufprüfung `14–21 Tage` vorab (5), Speicherplatz über `/gesund` `platz` + `alarm.sh` `df` + IONOS (6), Backup über `/gesund` + `alarm.sh` + Healthchecks.io (7), Fehlereskalation/Hysterese (8), Betreiber-Benachrichtigung — **wichtige Betriebsregel:** Notfall-Zieladresse beim externen Monitor/Healthchecks.io **nicht ausschließlich** auf derselben IONOS-Domain, damit ein IONOS-Mail-Ausfall nicht die eigene Alarmierung blockiert (9), Wiederanlaufmeldungen (10), Protokollierung in `alarm:historie`, `~/centric-alarm/`, `~/sicherung/log/` und externem Incident-Verlauf (11) sowie Ausfall-Alarmierung der Überwachung selbst über `ALARM_LEBENSZEICHEN_URL` (12).

## 5. Entscheidungen und Einrichtung (Betreiber)

1. Alarmkanal wählen (`CENTRIC_ALARM_WEBHOOK=https://…` in `.env` — die URL ist ein Geheimnis, gehört nie ins Repository) und in `alarm.env` die kostenfreie Benachrichtigung/Totmann-URL ohne Resend (`docs/BETRIEB-ALARMIERUNG.md`) prüfen.
2. Externen Uptime-/Keyword-Monitor (UptimeRobot Free / HetrixTools Free inkl. TLS-Ablaufcheck), IONOS-Server-Benachrichtigungen und Healthchecks.io Free einrichten (Abschnitt 4; Notfall-Empfängeradresse getrennt von der IONOS-Domain; Einordnung als rein technische `0-PII`-Meldung in der Rechts-/DSE-Prüfung `BE-03`).
3. **Statusdatei der Sicherung in `deploy/compose.yml`:** Ein zusätzlicher Bind-Mount `/sicherung-status:ro` für `CENTRIC_SICHERUNG_STATUS` verstößt gegen `deploy/haertung-soll.json` (zulässig sind genau `data` und `zustand`). Statt eines dritten Mounts legt `sicherung-ausser-haus.sh` mit `CENTRIC_ZUSTAND_PFAD` eine atomare, geheimnisfreie Projektion unter `/zustand/sicherung-status/letzte-erfolgreiche.json` ab (`werkzeug/sicherung-status-projektion.mjs`); in `deploy/compose.yml` bleibt `CENTRIC_SICHERUNG_STATUS` auskommentiert, bis die Projektion erstmals geschrieben wurde (`docs/betrieb/D23-BE05-WARTUNGSPLAN-RUNBOOK.md` Abschnitt 2). Für die Widerrufbuch-Sicherung (`BE-3`) nutzt `CENTRIC_WIDERRUFBUCH_SICHERUNG_STATUS` entsprechend `/zustand/sicherung-status/widerrufbuch-status.json` ohne weiteren Mount.
4. Schwellen nur bei Bedarf ändern (Variablen oben, `.env.example`).
5. **Nach Gesellschaftsgründung (`D-13`):** Kontoinhaber-/Kontaktadresse der kostenfreien Monitoring- und Healthchecks-Konten gemeinsam mit dem IONOS-Vertrag/AVV auf die gegründete Gesellschaft (`UG`/`GmbH`) umschreiben.

Probe ohne echten Kanal: Detailansicht (1) im Container lesen; für einen
Probealarm `CENTRIC_GESUND_PLATZ_WARNUNG_PROZENT=101` setzen — nach rund drei
Minuten erscheint der Alarm im Log bzw. beim Kanal, danach den Wert wieder
entfernen.

**Probealarm ohne künstliche Störung (W74, B8):** `werkzeug/alarm-probe.mjs` liegt im Bild und liest
`CENTRIC_ALARM_WEBHOOK` aus der Umgebung des Dienstes.

    docker exec centric-dp-web node /app/werkzeug/alarm-probe.mjs            # Trockenlauf, sendet nichts
    docker exec centric-dp-web node /app/werkzeug/alarm-probe.mjs --senden   # genau eine Probenachricht

Vorgabe ist der Trockenlauf: Ausgabe nur Ziel-Host (ohne Pfad, Abfrage, Zugangsdaten) und Nutzlast. Gesendet wird nur mit
`--senden` und nur nach Absprache mit dem Betreiber; die Nachricht trägt `"art":"probe"`, `"stufe":"ok"`, keine betroffenen
Prüfungen und den Text „PROBEALARM – kein Störfall …“. URL, Pfad oder Token erscheinen in keiner Ausgabe (Fehler nur mit
Fehlernamen). Rückgabe 0 = Erfolg bzw. Trockenlauf, 1 = Kanal ohne Erfolg/nicht erreichbar, 2 = kein bzw. kein
https-Kanal oder falscher Aufruf. Prüfung: `pruefungen/w74-alarm-probe.test.js`.
