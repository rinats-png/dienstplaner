# Wiederherstellung — welcher Weg wann

Stand 2026-11-03 (WP-41), ergänzt 2026-12-10 (AO-6: Trockenübung Hostverlust, [acc45/hostverlust-trockenuebung.md](acc45/hostverlust-trockenuebung.md)). Entscheidungshilfe; die Schritte selbst stehen in
[BETRIEB-SICHERUNG.md](BETRIEB-SICHERUNG.md) §4 (Ernstfall) und §4a (unlesbare Datei) sowie
[BEREITSTELLUNG.md](../BEREITSTELLUNG.md) 5.4 (Werkzeug `ablage-sicherung`).

## 1. Die vier Wege

| Weg | Umfang | Wer | Wann |
|---|---|---|---|
| **A. Wiederherstellen eines Betriebs (In-App-Sicherung)** | ein Betrieb, aus seinen Sicherungen in der Ablage (`sicherung:<raum>:…`) | Leitung. Anlegen, Auflisten und Zurückspielen gehen in der Oberfläche (Einstellungen → „Sicherung anlegen“, „Sicherungen“ → „Zurückspielen“; WP-25); darunter liegen `GET /api/sicherungen` und `POST /api/wiederherstellen`. Zurückgespielt wird nur der eigene Betrieb. **Bleibt** (aus dem jetzigen Stand): alle Stempel mit ihren Korrekturen und alle Ist-Zeiten (Erfassung samt Selbstauskünften und Entscheidungen, W94 F13; ein Stempel nur in der Sicherung kommt samt seiner Ist-Zeit aus der Sicherung zurück, W96) — **versehentlich gelöschte Ist-Zeiten lassen sich nur über die Datenrettung zurückholen** (Verwalterfreigabe mit zweitem Faktor; sie setzt alle Ist-Zeiten des Betriebs auf den Stand der Sicherung, [BETRIEBSHANDBUCH.md](BETRIEBSHANDBUCH.md) „Ist-Zeiten bei der Wiederherstellung“), das Protokoll, die Planänderungen, Vertrags- und Rechnungsangaben, Zustellwege, Bank-/Steuer-/Lohnangaben, anonymisierte Personen, andere Betriebe des Raums. **Geht auf den Stand der Sicherung zurück**: Plan und Freigaben, Personen (wer erst nach der Sicherung angelegt wurde, fehlt danach), Einstellungen, Dienstarten, Abwesenheiten, Anträge und alles, was seitdem eingetragen wurde. Der jetzige Stand wird vorher automatisch gesichert. Aufbewahrungsfristen gelten auch für Zurückgespieltes: Bei `CENTRIC_DATENSCHUTZLAUF=an` wird Fälliges entfernt, sonst nur gemeldet. Bei „nicht vollständig lesbar“ (503) ist Zurückspielen gesperrt — §4a in [BETRIEB-SICHERUNG.md](BETRIEB-SICHERUNG.md) | fachlicher Fehler in einem Betrieb (versehentlich gelöscht, falscher Plan), Ablage lesbar |
| **B. `ablage-pruefen`** | eine unlesbare Datei eines Raums | Betreiber auf dem VPS, Werkzeug im Bild | ein Raum antwortet mit 503 `BESTAND_UNLESBAR`, alle anderen arbeiten |
| **C. Vollständige Wiederherstellung** | die ganze Ablage aus einer lokalen Sicherung | Betreiber, R0 vorher | Ablage großflächig beschädigt, Sicherung lokal vorhanden (`deploy-sicherungen/`, `~/sicherung/lokal`) |
| **D. restic außer Haus** | die ganze Ablage aus dem Speicherziel | Betreiber, R0 vorher | VPS verloren, lokale Sicherungen unbrauchbar oder zu alt |

**Voraussetzung jedes Weges nach Hostverlust (C und D):** Eine Kopie der Sicherung **außerhalb des Hosts** und der Pfeffer aus seiner
getrennten Verwahrung. Was nur auf dem Host liegt (Ablage, `zustand/`, lokale Sätze, ein dort liegendes Repository, `.env`), geht mit ihm
verloren; ohne Kopie außerhalb gibt es nichts wiederherzustellen. Die Schritte für einen neuen Host mit leerem `zustand/` stehen in Abschnitt 3a.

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
  Liste (aus Protokollen) nach dem Start **erneut ausführen**. Bei Hostverlust liegen auch die Protokolle des Hosts
  (`betrieb-protokoll.log`) und alles nach dem Sicherungsstand nicht mehr vor: Die Liste lässt sich dann nur aus Rückmeldungen
  der Betriebe und aus Belegen außerhalb des Hosts (z. B. Benachrichtigungen) rekonstruieren (Abschnitt 3a).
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
  1. Die Datei `zustand/lohnfreigabe-widerruf.json` entsteht erst beim **ersten Zugriff auf die Lohnfreigabe**, nicht beim Start
     (Trockenübung 2026-12-10: nach Start und Anmeldeprobe war sie nicht da, kein Befund). Nach dem ersten solchen Zugriff
     prüfen, dass sie entstanden ist (Rechte 600).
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
  - **Nach Hostverlust beweist „kein Befund“ nichts:** Das Verlustbuch liegt in `zustand/` und gehört zu keiner Sicherung der
    Ablage oder der Widerrufbücher; mit dem Host sind auch die eingelösten Fälle weg, der neue Host kennt keinen
    (Trockenübung: `verlustfaelle-pruefen` meldet auf dem neuen Host Ausgang 0, obwohl ein Fall eingelöst war; mit einer
    Kopie des Buchs im Zustand Ausgang 2). Verlustfälle seit dem Sicherungsstand daher aus den Rückmeldungen der Betriebe
    zusammentragen und deren Träger wie einen Befund behandeln (neuer Zugangscode bzw. neuer Verlustfall).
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

## 3a. Hostverlust: neuer Host, leeres `zustand/` (Trockenübung 2026-12-10)

Belegt lokal mit synthetischen Daten ([acc45/hostverlust-trockenuebung.md](acc45/hostverlust-trockenuebung.md)); Docker, Caddy, DNS und
die echte Kopie außerhalb des Hosts sind dort **nicht** geübt. Reihenfolge, die funktioniert:

1. Neuer Host, Bild, `.env` mit **demselben** `CENTRIC_PFEFFER` aus der getrennten Verwahrung, leere Verzeichnisse `data/` und `zustand/`.
   Den Satz aus der Kopie außerhalb holen und mit `ablage-sicherung.mjs pruefen` prüfen. `wiederherstellen` lehnt ab (Ausgang 1, Ziel
   bleibt leer) bei fehlendem oder anderem Pfeffer, bei einer veränderten Datei im Satz und bei fehlendem `FERTIG`.
2. **Liegt eine Kopie der Widerrufbücher außerhalb des Hosts** (Widerrufbuch-Sicherung, BETRIEB-SICHERUNG §7): ein Schritt mit
   `wiederherstellen --sicherung … --ziel /data --zustand /zustand --widerrufbuch-kopie <Kopie>`. Danach bleiben nach dem
   Sicherungsstand widerrufene Zugangscodes und gesperrte Konten gesperrt.
3. **Liegt keine Kopie vor:** `wiederherstellen … --zustand /zustand` bricht mit Ausgang 2 ab (Konto-Widerrufbuch fehlt, die Sicherung
   kennt eines; die Daten bleiben unangetastet, die Schlüsselepoche ist schon erneuert). Dann in dieser Reihenfolge:
   1. **ohne** Zustand zurückspielen: `wiederherstellen --sicherung … --ziel /data` — mit `CENTRIC_ZUSTAND` **nicht** in der
      Umgebung (das Werkzeug liest es sonst als Zustandsverzeichnis);
   2. `kontowiderrufbuch-neu` und `widerrufbuch-neu` (je `--zustand /zustand --daten /data`) und `schluessel-erneuern`;
   3. erst dann den Server starten.
   **Nicht** vorher `kontowiderrufbuch-neu` auf das leere `data/` anwenden und danach zurückspielen: Das neue Buch hat einen
   fremden Anker, `wiederherstellen` bricht mit „gehört zu einem anderen Konto-Widerrufbuch“ ab.
4. Wird das Anlegen der Bücher ausgelassen: Der Server startet (`/gesund` „warnung“), aber **jede Anmeldung mit Konto
   scheitert mit 503** (fail-closed); Zugangscodes funktionieren.
5. **Folge ohne Kopie der Widerrufbücher:** Alles, was nur im verlorenen `zustand/` stand, gilt wieder: nach dem Sicherungsstand
   widerrufene Zugangscodes (Anmeldung wieder möglich), nach dem Sicherungsstand gesperrte Konten (wieder aktiv), eingelöste
   Verlustfälle (der ersetzte zweite Faktor gilt wieder). **Vor dem Umschalten von Adresse und Proxy** (der neue Host ist bis dahin
   nicht erreichbar) diese Liste aus Rückmeldungen und Belegen außerhalb des Hosts erneut ausführen (Abschnitt 3).
6. Danach: Anmeldeprobe mit einem synthetischen oder bekannten Zugang, `/gesund`, Stichproben je Betrieb; nach dem Sicherungsstand
   geänderte Daten fehlen (RPO, [BETRIEB-SICHERUNG.md](BETRIEB-SICHERUNG.md) §5 „Grenzen“).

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

Schlägt eine Probe fehl: [BETRIEB-SICHERUNG.md](BETRIEB-SICHERUNG.md) §3 (Tabelle nach `schritt`).
