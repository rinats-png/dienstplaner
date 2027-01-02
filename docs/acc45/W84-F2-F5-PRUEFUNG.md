# W84 – Prüfung F2 (Tarifwechsel) und F5 (Einlösegrenze für Einladungen)

Stand 04.12.2026, Zweig `w84/f2-f5-f8` von `origin/acc45/steuerung-archiv`. Hier wird nur geprüft: kein Bau, keine Codeänderung. Für jede Änderung braucht es das Ok des Koordinators.

## F2 – Läuft ein Tarifwechsel als Neubuchung unter der aktuellen Preisversion?

**Erfüllt:**
- Ein Tarifwechsel an einem gespeicherten Vertrag gilt als neue Buchung. Er geht nur, wenn der Vertrag ab dem Folgemonat unter der aktuell
  freigegebenen Preisversion rechnet; sonst kommt 422 `PREISVERSION_NICHT_AKTUELL`.
  - Regel: `server/lib/preise.mjs:200-218`
  - Aufruf im Betreiber-PUT: `server/lib/rechte.mjs:2272-2274`
  - Weitergabe als 422: `server/funktionen/daten.mjs:2173-2177`
  - Tests: `pruefungen/w62-w59-nacharbeit.test.js:358-389`
- Nur der Betreiber kann den Tarif ändern.
  - Der Tarif ist ein kaufmännisches Feld (`rechte.mjs:661`) und ein Vertragsfeld (`rechte.mjs:704`). Für alle anderen Rollen gilt der gespeicherte Stand (`rechte.mjs:1070`).
  - Teilweg: Der Tarif ist dort ein reines Serverfeld (`server/lib/teilweg.mjs:64`).
  - Wiederherstellen übernimmt den Tarif aus dem jetzigen Stand, nicht aus der Sicherung (`server/lib/sicherungen.mjs:318`).
- Ein neuer Betrieb bekommt immer die aktuelle Preisversion (`rechte.mjs:2262`, `preise.mjs:174-177`).
- Ausgestellte Rechnungen sind unveränderlich; ein Storno geht nur als Gegenbuchung (`server/lib/rechnungsausgang.mjs`, Kopf, Nr. 1 und 5). Ein Tarifwechsel ändert deshalb keine Rechnung im Nachhinein.

**Lücken** (geprüft mit `R.zusammenfuehren` als Betreiber auf einem synthetischen Vertrag unter der aktuellen Version):
1. **Keine ausdrückliche Zustimmung.** Der Wechsel `pro → basis` wird ohne jeden Zustimmungsvermerk angenommen. Anders als beim Wechsel der Preisversion
   (`preise.mjs:149-157`: wer, Datum vom Server) und bei `paketZustimmungen` wird weder festgehalten, wer zugestimmt hat, noch wann.
   Die Oberfläche setzt den Tarif direkt aus der Auswahlliste (`src/app/aktionen/betreiber.js:27-28`, `src/ansichten/betreibermandanten.jsx:58`), ohne nach einer Zustimmung zu fragen.
   Es entsteht nur ein Protokolleintrag „Tarifwechsel“.
2. **Kein Wirkungsbeginn und kein Verlauf: Gefahr der Rückwirkung.** Geprüft wird gegen den Folgemonat (`preise.mjs:214`). Das Feld `tarif` wirkt aber sofort und für jeden Monat.
   - `paketeImMonat` liest für jeden, auch einen vergangenen Rechnungsmonat den **heutigen** Tarif (`rechnungsausgang.mjs:206`).
   - Eine neue Rechnung für den laufenden oder einen vergangenen Monat wird also nach dem neuen Tarif geprüft (inklusive Pakete).
   - Dasselbe gilt für die Stufengrenze der Vorgaben (`server/lib/vorgaben.mjs:328`; siehe F8, Fall 2).
   - Ein Verlauf wie `preisversionZustimmungen` fehlt.
3. **Unbekannter Tarif wird gespeichert.** Der Wechsel auf `phantasie` wird angenommen (`verweigert: null`).
   - Erst `preisRechnen` wirft bei einem unbekannten Tarif (`preise.mjs:266`).
   - Die Stufengrenze der Vorgaben fällt dann auf Basis zurück (fail closed).

**Vorschlag (nicht gebaut):** Ein eigener Weg `POST /api/tarifwechsel`, nach dem Muster von `POST /api/preisversion` (`daten.mjs:4243-4274`):
- nur für den Betreiber;
- mit Pflichtangabe „wer hat zugestimmt“;
- Datum vom Server, wirksam ab dem Folgemonat;
- ein Verlaufseintrag `{ von, datum, von_tarif, zu_tarif, ab }`, aus dem Abrechnung und Grenzen den Tarif für einen Monat lesen;
- Tarif-ID gegen die aktuelle Preisversion geprüft.

Der Tarif im Betreiber-PUT wäre dann ein Serverfeld.

## F5 – Bewertung der Grenze 200 Einlösungen je 300 s

**Was gilt:**
- `POST /api/einladung/annehmen` zählt in der eigenen Art `einladung-annehmen` (`server/funktionen/einladung.mjs:223-228`).
- **Je Herkunft:** 8 je 300 s, gleitend. Darüber gibt es eine Sperre von 300 s, die sich bei jeder weiteren Sperre verdoppelt, bis 7 200 s. Die Stufe baut sich um eine Stufe je Stunde ab, und die Sperre greift auch bei einem Fehler der Ablage (fail-closed) (`server/lib/schutz.mjs:328-329`, `:1137-1168`).
  - Herkunft heißt: die volle IPv4-Adresse oder das IPv6-/64-Netz (`schutz.mjs:712-721`).
- **Gesamt:** 200 je 300 s über die ganze Installation, also alle Betriebe (`schutz.mjs:515`, `:520`). Bei Überschreitung kommt nur 429 bis zum Ende des Fensters, ohne Sperre und ohne Stufe (`schutz.mjs:1087-1095`).
- **Gelungene Einlösungen zählen in beiden Zählern mit.** Anders als bei der Anmeldung nimmt der Einlöseweg die Vermerke nicht zurück (`einladung.mjs:223-245`).
- **Je Zugang:**
  - Das Token ist 256 Bit lang und 7 Tage gültig (`server/lib/einladungen.mjs:71`).
  - Es lässt sich genau einmal einlösen, gesichert über `setJSONWennNeu` (`einladungen.mjs:692`).
  - Es ist widerrufbar.
  - Ein Ziel (Raum) als Zähldimension gibt es nicht, weil das Token den Raum vor der Prüfung nicht nennt.
- **Je Person:** Beim Einlösen gibt es keine eigene Dimension, weil das Token die Person bindet. Danach gilt für den Zugangscode die Anmeldebremse.

**Rechnung für Betriebe bis 500 Personen:**
- *Einladungen per E-Mail, eingelöst über die Frist verteilt:* 500 Einlösungen in 7 Tagen. Selbst wenn sich alles auf einen Arbeitstag von 8 h ballt, sind das etwa 5 je 300 s. Das sind etwa 3 % der Gesamtgrenze; **unkritisch**.
- *Einführungsveranstaltung, alle 500 lösen in 15 Minuten ein:* etwa 167 je 300 s, also 83 % der Gesamtgrenze. Mit einem zweiten Betrieb zur selben Zeit oder einem Angreifer kommt es zu kurzen 429-Antworten (Wartezeit bis zum Fensterende, höchstens 300 s). **Grenzwertig, aber ohne Sperre.**
- ***Engpass ist die Herkunft, nicht die Gesamtgrenze.*** Lösen die Beschäftigten im Firmen-WLAN mit einer gemeinsamen öffentlichen IPv4 ein, ist nach **8 Einlösungen** in 5 Minuten Schluss.
  - Dann folgt eine Sperre von 300 s für alle an diesem Anschluss.
  - Wiederholt es sich, verdoppelt sich die Sperre bis 2 h.
  - Eine Schulung mit 30 Personen an einem Anschluss scheitert also, bei 500 Personen erst recht.
- *Angriff:* 200 Anfragen mit falschen Tokens aus mindestens 25 Herkünften (8 je Herkunft) halten das Einlösen **für alle Betriebe** je 5 Minuten an.
  - Mit IPv6 genügt dafür ein Anschluss mit vielen /64-Netzen.
  - Das ist das bekannte Gegengewicht zur Gesamtgrenze (`docs/acc45/SICHERHEITSBEWERTUNG-ABN-A2-S2.md` §4.6 und §8). Eine Übernahme ist so nicht möglich, nur ein vorübergehender Ausfall.

**Bewertung:**
- Für verteilte Einladungen ist 200 je 300 s ausreichend.
- Für Einführungsveranstaltungen ist die Grenze je Herkunft (8) der eigentliche Engpass. Dort entstehen echte Sperren mit steigender Dauer; die Gesamtgrenze gibt nur kurze 429-Antworten.
- Alle Schutzmechanismen je Herkunft, je Zugang (Einmaligkeit, Frist, Widerruf) und installationsweit sind erhalten.

**Mögliche Änderungen** (nur mit Ok; die Schutzmechanismen je Person, Zugang und Herkunft blieben unberührt):
1. Gelungene Einlösungen nehmen ihre Vermerke in Herkunft und Gesamt zurück, wie bei der Anmeldung. Dann zählen nur Fehlversuche. Das behebt den Fall „Firmen-WLAN“, ohne die Ratefläche zu vergrößern.
2. Die Gesamtgrenze bleibt bei 200; sie betrifft legitime Aktionen erst ab etwa 600 Einlösungen je Viertelstunde.
3. Für angekündigte Großaktionen bekommt der Betrieb im Betriebshandbuch den Hinweis „in Gruppen einlösen oder mobile Daten nutzen“, solange 1. nicht umgesetzt ist.

**Umsetzung (W190, Betreiberentscheidung F5 Option 1, 05.12.2026):** Eine gelungene Einlösung nimmt jetzt nur ihre eigenen Vermerke zurück (`server/lib/schutz.mjs` `eigeneVermerkeZuruecknehmen`, aufgerufen in `server/funktionen/einladung.mjs`):
- **Herkunft:** der eigene Versuchsvermerk in der Ablage und genau ein Zeitstempel im Prozessspeicher.
- **Gesamt:** der eigene Gesamtvermerk.

Unverändert bleiben:
- Fehlversuche, auch die eigenen früheren derselben Herkunft;
- bestehende Sperren und Sperrstufen (anders als `entlasten` bei der Anmeldung);
- die Gesamtgrenze 200/300 s.

Ein atomarer Zähler (`REDIS_REST_*`) wird nicht verringert; dort zählt die Einlösung im Zweifel weiter.

Tests in `pruefungen/abn-a2-s2-sicherheit.test.js` („W190“): Firmen-WLAN mit 30 Einlösungen von einer IPv4, eigene Fehlversuche bleiben gezählt, verbrauchte bzw. widerrufene Einladung erneut, parallele Einlösungen, Angreifer mit eigenem gültigem Token gegen eine fremde Sperre.
