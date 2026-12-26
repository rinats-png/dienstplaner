# Wiederherstellung — welcher Weg wann

Stand 2026-11-03 (WP-41), ergänzt 2026-12-10 (AO-6, Abschnitt 3a; Übung: [acc45/hostverlust-trockenuebung.md](acc45/hostverlust-trockenuebung.md)). Entscheidungshilfe; die Schritte selbst stehen in
[BETRIEB-SICHERUNG.md](BETRIEB-SICHERUNG.md) §4 (Ernstfall) und §4a (unlesbare Datei) sowie
[BEREITSTELLUNG.md](../BEREITSTELLUNG.md) 5.4 (Werkzeug `ablage-sicherung`).

## 1. Die vier Wege

| Weg | Umfang | Wer | Wann |
|---|---|---|---|
| **A. Wiederherstellen eines Betriebs (In-App-Sicherung)** | ein Betrieb, aus seinen Sicherungen in der Ablage (`sicherung:<raum>:…`) | Leitung. Anlegen, Auflisten und Zurückspielen gehen in der Oberfläche (Einstellungen → „Sicherung anlegen“, „Sicherungen“ → „Zurückspielen“; WP-25); darunter liegen `GET /api/sicherungen` und `POST /api/wiederherstellen`. Zurückgespielt wird nur der eigene Betrieb. **Bleibt** (aus dem jetzigen Stand): alle Stempel mit ihren Korrekturen und alle Ist-Zeiten (Erfassung samt Selbstauskünften und Entscheidungen, W94 F13; ein Stempel nur in der Sicherung kommt samt seiner Ist-Zeit aus der Sicherung zurück, W96) — **versehentlich gelöschte Ist-Zeiten lassen sich nur über die Datenrettung zurückholen** (Verwalterfreigabe mit zweitem Faktor; sie setzt alle Ist-Zeiten des Betriebs auf den Stand der Sicherung, [BETRIEBSHANDBUCH.md](BETRIEBSHANDBUCH.md) „Ist-Zeiten bei der Wiederherstellung“), das Protokoll, die Planänderungen, Vertrags- und Rechnungsangaben, Zustellwege, Bank-/Steuer-/Lohnangaben, anonymisierte Personen, andere Betriebe des Raums. **Geht auf den Stand der Sicherung zurück**: Plan und Freigaben, Personen (wer erst nach der Sicherung angelegt wurde, fehlt danach), Einstellungen, Dienstarten, Abwesenheiten, Anträge und alles, was seitdem eingetragen wurde. Der jetzige Stand wird vorher automatisch gesichert. Aufbewahrungsfristen gelten auch für Zurückgespieltes: Bei `CENTRIC_DATENSCHUTZLAUF=an` wird Fälliges entfernt, sonst nur gemeldet. Bei „nicht vollständig lesbar“ (503) ist Zurückspielen gesperrt — §4a in [BETRIEB-SICHERUNG.md](BETRIEB-SICHERUNG.md) | fachlicher Fehler in einem Betrieb (versehentlich gelöscht, falscher Plan), Ablage lesbar |
| **B. `ablage-pruefen`** | eine unlesbare Datei eines Raums | Betreiber auf dem VPS, Werkzeug im Bild | ein Raum antwortet mit 503 `BESTAND_UNLESBAR`, alle anderen arbeiten |
| **C. Vollständige Wiederherstellung** | die ganze Ablage aus einer lokalen Sicherung | Betreiber, R0 vorher | Ablage großflächig beschädigt, Sicherung lokal vorhanden (`deploy-sicherungen/`, `~/sicherung/lokal`) |
| **D. restic außer Haus** | die ganze Ablage aus dem Speicherziel | Betreiber, R0 vorher | VPS verloren, lokale Sicherungen unbrauchbar oder zu alt |

Wiederherstellung nach Hostverlust setzt aktuelle Kopien der Sicherungssätze und aller Zustandsbücher außerhalb des Hosts voraus, dazu den
Pfeffer aus getrennter Verwahrung. Die Reihenfolge der Schritte auf einem neuen Host steht in Abschnitt 3a.

## 2. Entscheidungsbaum

    Ist die Ablage lesbar und nur EIN Betrieb fachlich betroffen?
    ├─ ja → Weg A (Leitung). Geheimnisse und Vertrag kommen aus dem heutigen Stand;
    │       was die Leitung nicht sieht (z. B. Bank- und Lohnangaben), bleibt unverändert.
    └─ nein
       Antwortet genau ein Raum mit 503 „nicht vollständig lesbar“?
       ├─ ja → Weg B: BETRIEB-SICHERUNG §4a (ablage-pruefen im Bild, nie als root).
       │       Solange eine Datei unlesbar ist, antwortet auch „Wiederherstellen“ in der App
       │       mit 503 — Weg A geht erst, wenn der Raum wieder lesbar ist.
       │       Welche Datei? (steht im Serverprotokoll)
       │       ├─ Scherbe (ein Monat), in keiner Sicherung → beiseitelegen
       │       │  (--beiseitelegen; fehlende nur mit --fehlende-hinnehmen <raum>:<monat>).
       │       │  Der Monat gilt dann als leer, der Raum ist wieder lesbar → danach ist
       │       │  Weg A möglich, um den Monat aus einer In-App-Sicherung zurückzuholen.
       │       └─ Kern → aus einer Sicherung (--aus-sicherung … --kern-zurueck);
       │          liegt er in keiner brauchbaren Sicherung → Weg C/D, nicht Weg A.
       └─ nein (mehrere Räume, ganze Ablage, Platte, VPS)
          R0 (./abschalten.sh). Liegt eine geprüfte lokale Sicherung vor, die neu genug ist?
          ├─ ja → Weg C: BEREITSTELLUNG 5.4, Weg 1 (wiederherstellen mit Pfeffer-Datei).
          └─ nein → Weg D: BETRIEB-SICHERUNG §4 (Snapshot wählen → erst proben → holen → wiederherstellen).

Immer gilt: **erst proben, dann zurückspielen** (`wiederherstellung-probe.sh --snapshot <ID>` bzw.
`ablage-sicherung.mjs pruefen`), altes `data/` nur beiseitelegen, nie löschen, bis die Kontrolle bestanden ist.

## 3. Was nach C oder D anders ist

- Alle müssen sich neu anmelden (Sitzungen sind flüchtig und werden nicht gesichert).
- Was seit der Sicherung geschah, ist zurückgenommen — auch Zugangsentzüge, Passwortänderungen, Sperren. Diese
  Liste (aus Protokollen) nach dem Start **erneut ausführen**.
- **Austritte nach dem Sicherungsstand:** Wer im bisherigen Stand ausgeschieden war und in der Sicherung wieder gilt,
  dessen Zugänge beendet `ablage-sicherung wiederherstellen` vor dem Tausch (braucht `--zustand`; die Meldung nennt die
  Zahl). Ohne bisherigen Stand (neuer Host, beiseitegelegter Raum, `ablage-pruefen --kern-zurueck`) ist das **nicht**
  erkennbar: Austritte vor dem Start des Servers mit den Betrieben abgleichen und betroffene Zugänge sperren. Hat ein
  solcher Raum noch offene Zugänge, bricht das Werkzeug ab; weiter nur mit `--austritte-ungeprueft` und derselben Prüfung
  vor dem Start. Einen zu Unrecht beendeten Leitungs- oder Konto-Zugang erteilt das Betreiberwerkzeug neu
  (BETRIEBSHANDBUCH 5.1a).
- **Sperren nach dem Sicherungsstand:** Wer im bisherigen Stand deaktiviert ist oder dessen Zugang ruht, ruht auch nach
  dem Zurückspielen (Aufheben: BETRIEBSHANDBUCH 5.1a). Ohne bisherigen Stand ist das wie beim Austritt nicht erkennbar:
  betroffene Personen vor dem Start mit den Betrieben abgleichen.
- **Löschbuch (`CENTRIC_LOESCHBUCH=true`):** Die Ablage nur bei **gestopptem** Dienst zurückspielen und den Dienst danach **neu
  starten**. Der Start wendet das Löschbuch an, bevor ein Raum ausgeliefert wird (Startprotokoll „Löschbuch: N Räume
  geprüft …“; steht dort „Raum/Räume nicht freigegeben“, den Raum nicht öffnen, BETRIEBSHANDBUCH `CENTRIC_LOESCHBUCH`).
  Ein Austausch bei laufendem Dienst ist nicht vorgesehen: Das Löschbuch greift dann je Raum erst bei dessen nächster
  Freigabe (Aufruf in der App, Kalender, Zustellung, Einladung). **Löschungen von Konten** (Eintragsart `konto`) wendet nur
  der Start an: Kein Weg über HTTP ruft die Freigabe für Konten auf. Auch deshalb gilt: nach jedem Zurückspielen neu starten.
- **Nach dem Sicherungsstand entfernte Betriebe** stehen nach dem Zurückspielen wieder in den Daten, ihre bisherigen
  Zugänge bleiben beendet (die Meldung nennt die Zahl). Fehlt ein Betrieb der Sicherung im bisherigen Stand ohne
  Vermerk einer Entfernung, oder ist ein Raum nicht vergleichbar, bricht das Werkzeug ab (`--austritte-ungeprueft` nur
  beim ersten Fall, mit derselben Prüfung vor dem Start).
- Derselbe `CENTRIC_PFEFFER` ist Pflicht; ohne ihn ist keine Sicherung gegenprüfbar.
- **Lohn-Standard und Einzelrecht „Lohnfreigabe“ (S7, W52):** Die Einführung des Standards steht je Betrieb in den
  Raumdaten (`einstellungen.lohnFreigabeStandard`) und kommt mit ihnen zurück; im Zustand ist nichts nachzuschreiben.
  `CENTRIC_LOHN_FREIGABE_STANDARD_AB` muss wieder in der `.env` stehen (sonst wirkt keine Einführung). Einführungen und
  Einzelrechte **nach** dem Sicherungsstand fehlen: aus `betrieb-protokoll.log` erneut ausführen — eine Einführung nur mit
  mindestens einem Monat Vorankündigung, nie rückwirkend (Betriebshandbuch §4 (i)).
  W52-Review: Eine nach dem Sicherungsstand eingeführte Einführung stellt der Betreiber mit ihrer **Quittung** und dem
  ursprünglichen Wirkungsmonat wieder her (`POST /api/lohnfreigabe-standard { mandantId, wiederherstellen }`,
  BETRIEBSHANDBUCH Abschnitt 4 (i)). Entzogene Einzelrechte und zurückgenommene Einführungen stehen im Widerrufbuch
  `zustand/lohnfreigabe-widerruf.json` und leben nach dem Zurückspielen nicht wieder auf — den Zustand nie zurückspielen.
- **Hostverlust (Einzelrecht „Lohnfreigabe“, W52 Nacharbeit 2):** Ist `zustand/` verloren (neuer Host), legt der Server
  beim ersten Zugriff ein neues `lohnfreigabe-widerruf.json` mit **neuer Generation** an. Folge: **kein** gespeichertes
  Einzelrecht wirkt mehr (fail-closed), auch wenn es in den zurückgespielten Raumdaten steht. Schritte:
  1. Die Datei `zustand/lohnfreigabe-widerruf.json` entsteht beim ersten Zugriff auf die Lohnfreigabe, nicht beim Start; nach diesem
     Zugriff prüfen, dass sie angelegt ist (Rechte 600).
  2. Die Leitungen betroffener Betriebe informieren: Einzelrechte neu vergeben (`POST /api/lohnfreigabe-recht`; neue
     Karenz von 14 Tagen, die Zugangsprüfung gilt wie immer).
  3. Einführungen des Standards bleiben wirksam. Fehlt eine (nach dem Sicherungsstand eingeführt), zuerst in
     `betrieb-protokoll.log` prüfen, dass sie danach **nicht** zurückgenommen wurde; erst dann mit Quittung und
     `bestaetigt: true` wiederherstellen (`POST /api/lohnfreigabe-standard { mandantId, wiederherstellen, bestaetigt: true }`;
     ohne Bestätigung 409 `STANDARD_BUCH_NEU`).
- **Eingelöste Verlustfälle (Betriebsauflage O1, Kontowiederherstellung WR-3):** Wurde nach dem Sicherungsstand ein
  Verlustfall eingelöst, steht in der zurückgespielten Ablage wieder der **alte** zweite Faktor dieses Zugangscodes —
  das Geheimnis des verlorenen Geräts gilt wieder. Das Einlösen vermerkt jeden Fall außerhalb der Ablage
  (`<CENTRIC_ZUSTAND>/verlust-eingeloest.jsonl`, nur Fall, Faktorkennung und Prüfwert, kein Geheimnis;
  `server/lib/verlustbuch.mjs`). Das Zustandsverzeichnis nie zurückspielen, nie löschen.
  - **Erkennen:** Der Server prüft beim Start und schreibt je Befund
    `WARNUNG Verlustbuch: Verlustfall F-… (eingelöst …) fehlt nach einer Wiederherstellung …` ins Protokoll
    (`docker compose logs centric-dp-web | grep Verlustbuch`). Ohne Befund: `Verlustbuch: N eingelöste Fälle geprüft,
    kein Befund` (nur wenn es Einträge gibt). Auf dem Host, nur lesend und auch bei laufendem Server:
    `CENTRIC_DATEN=… CENTRIC_ZUSTAND=… node werkzeug/verlustfaelle-pruefen.mjs` (Ausgang 0 kein Befund, 2 Befund,
    1 nicht prüfbar; Quellstand in der Fassung des laufenden Bildes — das Werkzeug liegt nicht im Bild).
  - **Nichts wird automatisch zurückgesetzt.** Je Befund entscheidet die Leitung des Betriebs (Fall-ID aus der
    Meldung, Träger aus dem Protokoll des Verlustfalls): neuer Zugangscode für die Person (der alte wird gesperrt,
    der zweite Faktor wird neu eingerichtet) — oder ein neuer Verlustfall mit Vier-Augen-Freigabe. Bis dahin den
    Zugang als gefährdet behandeln. Danach den Befund vermerken:
    `node werkzeug/verlustfaelle-pruefen.mjs --erledigt F-…` (schreibt nur ins Verlustbuch, nie in die Ablage). Richtet
    derselbe Zugangscode einen neuen Faktor ein, endet der Befund ohnehin.
  - Ist das Verlustbuch nicht schreibbar, wird kein Verlustfall eingelöst (503, fail-closed).
- **Gerätewechsel und neue Wiederherstellungscodes (E-16, WR-2; Restrisiko, Entscheidung 2026-12-03):** Was seit dem
  Sicherungsstand am zweiten Faktor geändert wurde, ist zurückgenommen — ein **Gerätewechsel am Konto**
  (`wechsel-bestaetigen`) ebenso wie eine **Neuerzeugung der Wiederherstellungscodes** (`wiederherstellung-neu`, Konto
  und Zugangscode). Danach gilt wieder das **alte** Gerät, und die **alten**, damals unverbrauchten
  Wiederherstellungscodes gelten wieder (verbrauchte bleiben für Konten über das Konto-Widerrufbuch verbraucht, BE-2 A1);
  das neue Gerät und die neuen Codes gelten nicht. Die Pflicht selbst bleibt (Konto-Widerrufbuch). Kein Verlustbuch
  deckt das ab — bewusst hingenommen wie E7-1.
  - **Erkennen:** im Protokoll seit dem Sicherungszeitpunkt die Zeilen `Konto-Faktor · Gerät gewechselt` und
    `Konto-Faktor · Wiederherstellungscodes neu erzeugt` (Kategorie `anmelden-konto`) bzw. `Wiederherstellungscodes neu`
    beim Zugangscode (`zweifaktor`) suchen. Die Zeilen enthalten keine Person; die Zuordnung kommt über Zeit und Herkunft
    aus den Rückmeldungen der Betriebe.
  - **Handeln:** die betroffenen Betriebe informieren (Leitung), die Personen bitten, den Wechsel bzw. die Neuerzeugung
    zu **wiederholen** — der Wechsel braucht dafür das alte Gerät; wer es nicht mehr hat, geht den Verlustweg (Zugangscode)
    bzw. das Offline-Zurücksetzen des Kontofaktors durch den Betreiber. Gilt ein altes Gerät als verloren oder fremd,
    den Zugang bis dahin als gefährdet behandeln.

## 3a. Neuer Host mit leerem `zustand/`: Reihenfolge (Übung 2026-12-10)

Lokal und synthetisch geübt ([acc45/hostverlust-trockenuebung.md](acc45/hostverlust-trockenuebung.md)). Docker, Caddy, DNS und der Abruf
der Kopie außerhalb des Hosts sind dort nicht Teil.

> **Ergänzung 2026-12-23 (`D-23` / `BE-05`):** Die vollständige isolierte `data/` + `zustand/`-Wiederherstellungsprobe (`P27-E5`) und die 7-Schritte-Kurzreihenfolge bei Hostverlust stehen konsolidiert in [D23-BE05-WARTUNGSPLAN-RUNBOOK.md](betrieb/D23-BE05-WARTUNGSPLAN-RUNBOOK.md) (Abschnitte 4 und 5).

1. Neuer Host, Bild, `.env` mit **demselben** `CENTRIC_PFEFFER` aus der getrennten Verwahrung, leere Verzeichnisse `data/` und `zustand/`.
   Den Satz aus der Kopie außerhalb holen und mit `ablage-sicherung.mjs pruefen` prüfen.
2. **Mit Kopie der Widerrufbücher** (Widerrufbuch-Sicherung, BETRIEB-SICHERUNG §7): ein Schritt mit
   `wiederherstellen --sicherung … --ziel /data --zustand /zustand --widerrufbuch-kopie <Kopie> --widerrufstand <Marke>`
   (die Marke steht bei der Kopie, BETRIEBSHANDBUCH.md §5.2a). Die Marke belegt nur Gleichheit, nicht Aktualität: Der
   Server startet danach **gesperrt** (nur Betreiberzugang). Bei gestopptem Dienst mit der jüngsten Kopie außer Haus
   `widerrufstand-freigeben --zustand /zustand --daten /data --aktenzeichen <AZ> --kopie <Kopie>` (fehlt der Höchststand in
   Ablage **und** Zustand, etwa weil die Sicherung noch keinen trug, endet die Freigabe mit Exit 2; dann zusätzlich
   `--ohne-hoechststand`, eine bewusste Entscheidung); weist sie aus anderem Grund ab, erst `widerrufbuch-vereinen` mit dieser Kopie.
   Den Server auf dem neuen Host **vor** diesem Schritt nicht starten: Ein vorher gestarteter Server (oder eine abgebrochene
   Wiederherstellung) macht das Zustandsverzeichnis „benutzt“ und führt zu einer Sperre ohne echten Rücksprung; der Ausweg steht in
   BETRIEBSHANDBUCH.md §5.2a („Sperre ohne echten Rücksprung“).
3. **Ohne verlässliche Kopie der Widerrufbücher:**
   `wiederherstellen --sicherung … --ziel /data --zustand /zustand --ohne-widerrufstand <Aktenzeichen>`, erst dann den
   Server starten. Kein alter Zugang gilt; Freigabe je Person (BETRIEBSHANDBUCH.md §5.2a).
   Das Löschbuch (`zustand/loeschungen.json`, S-4) kommt nur aus der Kopie der Widerrufbuch-Sicherung (BETRIEB-SICHERUNG §7); es gibt dafür
   kein `*-neu`. Liegt keine Kopie vor, gilt der vorgesehene Ausnahmeweg (`werkzeug/loeschbuch-ausnahme.mjs`) bzw. die Entscheidung des Betreibers.
4. Danach die Nachführliste aus Abschnitt 3 abarbeiten, bevor der Host über Adresse und Proxy erreichbar wird.
5. Anmeldeprobe mit einem bekannten synthetischen Zugang, `/gesund`, Stichproben je Betrieb.

## 3b. Kein Abbild-Rückweg auf ein Abbild ohne Rücksprungschutz: Datenrückweg auf dem neueren Stand

Wer nur das Image auf einen Stand vor dem Rücksprungschutz zurückstellt, stellt keine Daten wieder her, hebt aber den Schutz des
Widerrufstands auf: Ein solches Abbild kennt weder Sperre noch Höchststand noch die Ruhe von Zugängen. Zugänge, die der neuere Stand nur
per Sperre geschlossen hielt (u. a. die Leitungen), würden dort nicht mehr als geschlossen behandelt. **Regel (15.12.2026): Nach dem
ersten relevanten Schreibvorgang des neueren Stands gibt es keinen Abbild-Rückweg auf ein Abbild ohne Rücksprungschutz.** `deploy/deploy.sh`
und `deploy/ruecksprung.sh` prüfen das selbst vor jeder Handlung (Exit 3, auch von Hand und im Trockenlauf; Einzelheiten und Liste der
Spuren: BETRIEBSHANDBUCH.md §4); dazu kommt eine fest eingebaute Sperre für Abbilder vor dem Rücksprungschutz. Ein Abbild mit
Rücksprungschutz, also jede reguläre Wiederherstellung auf einem neuen Host mit dem Kandidaten oder einem Nachfolger, wird nie
aufgehalten.
Die Meldung lautet sinngemäß: kein Abbild-Rückweg; Datenrückweg auf dem Kandidaten nach Anleitung, bei nicht behebbarem Defekt Dienst
aus (R0).

0. **Auf einem neuen Host (Wiederherstellung):** Das Abbild muss `server/lib/widerrufstand.mjs` und `server/lib/widerrufstand-tor.mjs` tragen
   (Kandidat oder Nachfolger). Die Freigabeliste `FREIGEGEBENE-IMAGES.md` kommt mit den Sperren auf den Host, bevor das erste Abbild
   gestartet wird (Zelle Status `gesperrt`, Zelle Grund gefüllt; Format: BETRIEBSHANDBUCH.md §4). Eine `.env` aus der Verwahrung kann ein
   früheres `IMAGE_DIGEST` tragen: vor dem Start prüfen, und `./ruecksprung.sh --pruefen=ausliefern sha256:<Digest>` muss mit Exit 0 enden.
   Ein Abbild ohne Rücksprungschutz wird dort nur bei sauberem, eindeutig lesbarem Zustand gestartet; mit wiederhergestelltem `data/`
   (Höchststand, Sperrvermerk) ist das nicht der Fall.
1. **Datenrückweg auf dem neueren Stand:** Das Abbild bleibt. Daten wie in Abschnitt 3a dieser Anleitung, Schritt 2 oder 3, wiederherstellen
   (`wiederherstellen … --widerrufstand <Marke>`, mit Kopie der Widerrufbücher außer Haus); der Server startet **gesperrt**, danach bei
   gestopptem Dienst `widerrufstand-freigeben` (BETRIEBSHANDBUCH.md §5.2a). `zustand/` nie zurückspielen oder zurücktauschen: sonst sind
   alle Widerrufe aufgehoben.
2. **Nicht behebbarer Defekt des neueren Stands (er startet nicht und ist nicht rasch zu reparieren): R0**, `deploy/abschalten.sh`. Der
   Dienst bleibt aus, bis ein geprüfter Stand mit Schutz läuft. Ein Abbild ohne Rücksprungschutz wird nicht „vorübergehend“ gestartet.
3. **Ausgeschlossen:** die Notfallregel „Zugänge im alten Abbild sperren“. Sie schriebe dauerhafte Widerrufe in die Bücher
   (irreversible Massenwiderrufung) und ersetzt keine vorübergehende Sperre. Einen Notausstieg aus der technischen Sperre gibt es nicht.
4. Nach dem Datenrückweg die Stichprobe eines Widerrufenen (muss geschlossen sein) und die Nachführung von Kalender-Feeds und
   Einladungen, die nur in `data/` stehen (BETRIEBSHANDBUCH.md §4).

Zulässig bleibt der Rücksprung, solange der neuere Stand nichts hinterlassen hat (er ist nie gesund geworden) und der Zustand
eindeutig lesbar ist, sowie ein Rücksprung auf ein Abbild, das den P0-Schutz selbst trägt. Beides gilt nur für ein Ziel, das nicht
gesperrt ist (Freigabeliste, eingebaute Sperre); ein gesperrtes Abbild ist nie ein Ziel.

## 4. Probe-Restore-Routine

| Wann | Was | Ergebnis |
|---|---|---|
| monatlich, automatisch (3., 04:15) | `wiederherstellung-probe.sh`: jüngsten Snapshot holen, prüfen, abgleichen, Pfeffer prüfen, Probecontainer ohne Netz mit eigenem, leerem Zustandsverzeichnis | `~/sicherung/probe-status.json`, Ping |
| monatlich, von Hand (5 min) | `probe-status.json` lesen: `ergebnis`, `abweichend`/`fehlend` = 0, `healthy` | im Betriebsprotokoll vermerken |
| vierteljährlich | Probe mit einem **älteren** Snapshot (`--snapshot <ID>`) | Aufbewahrung wirkt wie geplant |
| nach jeder Änderung an Sicherung, Bild-Digest oder Pfeffer-Verwahrung | Probe von Hand | vor dem nächsten Ernstfall wissen, dass es geht |

Die Probe liest und schreibt das echte `zustand/` nie. Ihr Container bekommt ein leeres Zustandsverzeichnis im
Probe-Temp-Ordner (`/zustand`, `CENTRIC_ZUSTAND=/zustand`), das mit dem Temp-Ordner verschwindet. Dass der Server darin
keine Schlüsselepoche und keine Widerrufbücher findet (Warnungen im Log, kein Zugang), ist gewollt; healthy wird er
trotzdem. Fehlt diese Einbindung, scheitert die Probe in `probe-container` (`KRITISCH Zustandsverzeichnis`, `/gesund` 503).

Schlägt eine Probe fehl: [BETRIEB-SICHERUNG.md](BETRIEB-SICHERUNG.md) §3 (Tabelle nach `schritt`). Hinweis zu `B-13` / `BE-05`: Für die externe Host-Sicherung (`IONOS Cloud Backup` / Acronis) bleibt zusätzlich die erste dokumentierte Wiederherstellungsprobe in der Provider-Konsole offen ([D23-BE05-WARTUNGSPLAN-RUNBOOK.md](betrieb/D23-BE05-WARTUNGSPLAN-RUNBOOK.md) Abschnitt 2).

## 5. Lokale Wiederherstellungsprobe der Widerrufbuch-Kette (Entwicklung, synthetisch)

Neben der Probe-Restore-Routine auf dem Server (§4) gibt es eine lokale Probe, die den Notfall „neuer Host aus der Sicherung“ mit
den echten Betriebsskripten (`deploy/sicherung/*.sh`), einem echten restic und synthetischen Daten nachspielt. Sie rührt weder
Server noch Produktion noch `~/.config/centric-sicherung` an; der Server läuft nur innerhalb von `werkzeug/isoliert.sh`
(Loopback, kein externes Netz). Dateien, Aufruf und Ergebnisformat: `werkzeug/wiederherstellungsprobe/`.

**Was sie prüft** (Stand 0 = vor allen Widerrufen, danach sechs Widerrufe in drei Stufen, Bücher-Kopien B1 bis B3):
Sicherung und Rückholung der Ablage und der Widerrufbücher einschließlich Siegel und Prüfsummen; die Wiederherstellung mit Marke
(`--widerrufstand`) und ohne (`--ohne-widerrufstand`); Gegenproben mit älteren Büchern (müssen abgelehnt werden oder gesperrt
bleiben); den Betreiberschritt `widerrufstand-freigeben`; den Rückweg (`schluessel-erneuern`, `data/` byteweise wie vorher);
nach jedem Schritt je Zugangsart, ob widerrufene Zugänge „zu“ und nie widerrufene Leitungen „offen“ sind; und dass kein Geheimnis in
Logs und Statusdateien steht.

**Welche Probe maßgeblich ist** (Betreiberentscheidung vom 15.12.2026, Entscheidung 5 Option B):

| Probe | Datei | Rolle | Soll |
|---|---|---|---|
| p0r-Variante | `werkzeug/wiederherstellungsprobe/wh-lauf-p0r.mjs` | **maßgeblich**, bildet den Freigabeschritt mit ab | 55 von 55 Prüfungen, 0 Abweichungen |
| Originalprobe | `werkzeug/wiederherstellungsprobe/wh-lauf.mjs` | **Vergleichslauf**, geschrieben vor der Rücksprung-Sperre, unverändert bis auf Parametrisierung der Pfade | 52 Prüfungen, genau die acht Abweichungen unten |

Aufruf (rein lokal, rund zwei Minuten je Lauf, empfohlen unter Node 22; die Programmdatei von restic muss vorliegen, es wird nur sie
kopiert, nie ein Repository):

    WH_RESTIC=<restic-Programmdatei> [WH_ARBEIT=<Arbeitsordner>] werkzeug/wiederherstellungsprobe/starten.sh beide

`werkzeug/wiederherstellungsprobe/starten.sh` wertet jedes Ergebnis automatisch mit `werkzeug/wiederherstellungsprobe/abgrenzung.mjs` aus: Die p0r-Probe muss ohne jede Abweichung enden („55/55“),
die Originalprobe muss **genau** die acht dokumentierten Abweichungen mit dem dokumentierten Befund zeigen („wie dokumentiert“).
Jede zusätzliche, fehlende oder veränderte Abweichung, jede fehlende oder neue Prüfung und jedes in sich widersprüchliche Ergebnis
ist rot (Meldung „erneut untersuchen“). Die Liste mit Begründung je Punkt ist `erwartete-abweichungen.json`; die Auswertung ist
ohne restic in `npm run pruefung:wiederherstellungsprobe-abgrenzung` getestet.

**Die acht Abweichungen der Originalprobe.** Alle haben dieselbe Ursache und dieselbe Richtung: Seit der Rücksprung-Sperre (siehe
Abschnitt 3a dieser Anleitung, Nr. 2) startet der Server nach `wiederherstellen … --widerrufstand <Marke>` **gesperrt**, bis der Betreiber den Schritt
`widerrufstand-freigeben` ausgeführt hat. Die Marke belegt nur, dass die Bücher dieselben sind wie notiert, nicht dass sie die
jüngsten sind; der Server sperrt deshalb zuerst. Die Originalprobe kennt diesen Schritt nicht und erwartete mehr Offenheit. In keinem
der acht Fälle blieb ein Zugang fälschlich offen; kein Fehlverhalten des Produkts.

| Kennung | Was die alte Probe erwartete | Was geschieht | Warum |
|---|---|---|---|
| N1 | Idealfall (neuer Host, jüngste Kopie, passende Marke): Widerrufenes zu, Leitung A und B offen | Widerrufenes zu, aber auch Leitung A und B antworten 503 bis zur Freigabe | Der Idealfall ist für den Server nicht von einer veralteten Kopie zu unterscheiden; er sperrt zuerst. In der p0r-Probe folgt die Freigabe, danach gilt die alte Erwartung unverändert |
| N1.feed | Kalender-Feed „offen“ (bekannte, dokumentierte Abweichung der Vergleichsprobe) | Feed 503 | Die Sperre gilt für alle Kundenzugänge, auch für den Feed; die p0r-Probe prüft den Feed nach der Freigabe |
| N1r | Zweiter Start desselben Hosts: unverändert wie N1 | Bleibt gesperrt | Ein Neustart hebt die Sperre bewusst nicht auf; sie gilt bis zur Freigabe |
| N1r.feed | Feed „offen“ | Feed 503 | wie N1.feed |
| N4 | Bedienfehler (ältere Bücher B2, zu alte Marke M1): bekannte, dokumentierte Abweichung der Vergleichsprobe, sonst wie N1 | Alles gesperrt, auch dieser Code; die Freigabe mit der jüngsten Kopie wird abgewiesen (Exit 2) | Die Sperre greift unabhängig davon, ob die Marke stimmt; der Bedienfehler fällt auf, statt still Zugänge zu öffnen |
| N4.feed | Feed „offen“ | Feed 503 | wie N1.feed |
| N4.l | Teilpunkt zu N4 (ein einzelner Code der Vergleichsprobe) | Code bleibt zu | wie N4 |
| N5 | Vollständig älterer Stand samt Marke: bekannte, dokumentierte Abweichung der Vergleichsprobe (Sitzung und Einladung gehören nicht zur Sicherung); zugleich Kontrolle, dass die Probe „offen“ erkennt | Alles gesperrt, nichts lebt auf; Freigabe mit der jüngsten Kopie wird abgewiesen | wie N4; die Kontrolle bleibt durch N8, N10 und die Feed-Prüfpunkte erhalten |

**Praktische Folge für den Ernstfall:** Nach einer Wiederherstellung mit Marke ist der Dienst für Kunden zu, bis der Betreiber die
Freigabe (Abschnitt 3a dieser Anleitung, Nr. 2) ausgeführt hat; die Freigabe gehört als feste Zeile in die Checkliste und in jede Übung.

**Grenzen der Probe:** Docker-Ersatz statt Container (Isolationsmerkmale des Containers werden nicht nachgebildet), Kleinstdaten
(rund 70 Dateien), lokale restic-Repositorys statt Speicherziel außer Haus; der Freigabeaufruf nutzt `--ohne-hoechststand`, weil die
synthetische Sicherung keinen Höchststand trägt (die Freigabe mit vorhandenem Höchststand ist durch Tests belegt, nicht in der
Probe); die Zeit des Betreibers für den Freigabeschritt ist nicht gemessen.
