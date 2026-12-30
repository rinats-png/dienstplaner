# W22-B — Technischer Prüf- und Referenzbericht (Nicht-Modul-Bereiche)

**Stand:** 2026-12-19  
**Zweck:** Dokumentiert den geprüften technischen Stand außerhalb der Branchenmodule (ohne Schutzgrenzen zu öffnen, ohne Rechtsfreigaben oder Unternehmensangaben zu erfinden).

---

## 1. Selbststart, Registrierung und Rechtstexte (B-03, B-06)

### Schutzgrenzen (unverändert bestätigt)
- `FREIGEGEBENER_STAND = null` (`server/lib/einwilligung.mjs:40`)
- `FREIGEGEBENE_UNTERLAGEN = null` (`server/lib/vertragsannahme.mjs:24`)
- `SELBSTBUCHUNG_FREIGEGEBEN = false` (`server/lib/selbstbuchung.mjs:25`)
- `SELBSTSTART_BUCHT_PAKET = false` (`server/lib/paketstand.mjs:100`)
- `CENTRIC_SELBSTSTART = false` (`server/funktionen/starten.mjs:67`, nur genau `"true"`)
- `CENTRIC_SELBSTSTART_PERSONENGEBUNDEN`: laut Betriebshandbuch (`docs/BETRIEBSHANDBUCH.md:82,242`) produktiv auf `true` gesetzt, aber wirkungslos solange `FREIGEGEBENER_STAND = null` und `CENTRIC_SELBSTSTART = false`.

### Geprüfte Konsistenzpunkte
- **Selbststart (`/starten`):** `selbststartOffen()` verlangt `CENTRIC_SELBSTSTART === "true" && freigegebenerStand() !== null` (`server/funktionen/starten.mjs:72`). Der Demo-Stand (`CENTRIC_DEMO_REGISTRIERUNG`) öffnet `/starten` ausdrücklich nicht. Bei `CENTRIC_SELBSTSTART_PERSONENGEBUNDEN=true` entsteht nur der Leitungscode (`starten.mjs:169-170`); Rollback bei Teilanlage via `raumLoeschen` unter Raumsperre (`starten.mjs:244-252`).
- **Selbstregistrierung (`/api/registrierung*`):** `oeffentlicheRegistrierungOffen()` verlangt `CENTRIC_PUBLIC_REGISTRATION === "true" && rechtstextStand() !== null` (`server/funktionen/registrierung.mjs:86`). Verifizierungs-Token werden nur im JSON-Rumpf angenommen (nie Query-String), generische Antworten verhindern Konten-Enumeration (`registrierung.mjs:30-46,320-362`). Im Demo-Modus (`demoStandAktiv()`) greifen `einwilligungHinweis(grund)` mit Demotext-Wortlaut (`server/lib/einwilligung.mjs:124-128`), Honigtopf, Mailwegprüfung, Zeitmarke und Tagesgrenze.
- **Freischaltprüfung (`server/lib/registrierung-bereit.mjs`):** Liest nur ja/nein ohne Umgebungs- oder Geheimniswerte; prüft u. a. Mailweg, `CENTRIC_PFEFFER`, `CENTRIC_BASIS`, `rechtstexte`, `ablaufjob`, `CENTRIC_ADMIN` (nicht gesetzt), 2FA für aktive Verwalter- und Betreibercodes.
- **Vertragsannahme & Kündigung (`server/lib/vertragsannahme.mjs`):** Hashverkettete Betreiberablage (`vertragsannahme:<raum>:<betrieb>`), gesperrt bis `FREIGEGEBENE_UNTERLAGEN` gesetzt und `CENTRIC_VERTRAGSDATEN=true` ist.
- **Stapeleinladung (B-06, `server/lib/einladung-stapel.mjs`):** Schalter `CENTRIC_EINLADUNG_STAPEL` (Vorgabe aus). Links gehen **immer nur an bestätigte Adressen** (`adresseBestaetigt`, unabhängig von `CENTRIC_MAILBESTAETIGUNG`, Zeilen 22-25). Unbestätigte Adressen werden als `adresse-unbestaetigt` gemeldet; Token bleiben nur im Arbeitsspeicher (max. 1 h).

### Festgestellte Text-/Versions-Drifts in `rechtliches/` (nur dokumentiert, nicht eigenmächtig geändert wegen Prüfsumme `RECHTSTEXT_PRUEFSUMME = "8e3637a8"`)
1. **`rechtliches/agb.md:43` vs. `rechtliches/agb.md:45`:** Abs. 1 nennt „nicht je Standort und nicht je Beschäftigten“, Abs. 2 direkt darunter berechnet zusätzliche Standorte über das Tarifkontingent (gestaffelt nach Standortgröße). Widerspruch bei Textüberarbeitung auflösen.
2. **Tarifbezeichnung Mitte:** `server/lib/preise.mjs:106`, `website/preise.json:20` und `rechtliches/agb.md:43` verwenden Anzeigename **`Business`** (interne ID `pro`). In neueren Betreiberbeschlüssen wird derselbe Tarif auch als `PRO` bezeichnet — einheitliche Außendarstellung vor Freigabe bestätigen.
3. **Jahresrabatt:** `server/lib/preise.mjs` Version `2026-12-11` (`15 %`, Zeile 123), `website/preise.json:307` (`15 %`) und `rechtliches/agb.md:51` (`15 %`) sind **konsistent**. Der ältere Wert `10 %` in `docs/acc45/ENTSCHEIDUNG-PREISE-INTELLIGENCE-2026-12-03.md:16` entspricht der historischen Version `2026-12-03` (`PREISVERSION_1203`) und bleibt wegen Bestands-/Rückwirkungsregel unverändert.
4. **Revisionskennung:** `src/lib/rechtstext-stand.js:15` führt `RECHTSTEXT_REVISION = "R3"`, während die Dateien in `rechtliches/` bereits `Revision R3.2, Stand 2026-12-11` ausweisen. Bei der nächsten bewussten Textänderung/Freigabe mitziehen.
5. **Entwicklungswerkzeug-Nennung:** `rechtliches/datenschutz.md:97`, `auftragsverarbeitung.md:213`, `verarbeitungsverzeichnis.md:112`, `tom-register.md:37`, `PLATZHALTER.md:49`, `README.md:40` nennen ausschließlich Claude Code (Anthropic). Bei Textüberarbeitung an die tatsächliche Entwicklungsplattform anpassen.
6. **Sicherungsort / `kunde`-Altkonten:** Offene Konsistenzpunkte gemäß `docs/legal/RECHTSTEXTE-PRUEFPUNKTE.md` (I-18 restic-Repository vs. externe Sicherung) und `rechtliches/auftragsverarbeitung.md:149` (Migrationsstand `kunde`-Altkonten).
7. **Wichtig:** Jede Änderung an den fünf ausgespielten Dateien (`impressum.md`, `datenschutz.md`, `agb.md`, `auftragsverarbeitung.md`, `verarbeitungsverzeichnis.md`) ändert die SHA-256-Prüfsumme (`pruefungen/selbststart-oberflaeche.test.js`) und erfordert ein bewusstes Nachziehen von `src/lib/rechtstext-stand.js`.

---

## 2. Kalender-Umstellung (`CENTRIC_KALENDER_UMSTELLUNG`) & Schichtmodell-Wirkung (`P2-29`)

### Kalender-Umstellung
- Technisch vollständig umgesetzt hinter `CENTRIC_KALENDER_UMSTELLUNG` und `CENTRIC_KALENDER_UMSTELLUNG_BETRIEBE` (`server/lib/schalter.mjs:497-545`, `server/funktionen/kalender.mjs:185-225,532`, `server/lib/kalender-altlinks.mjs`).
- Frühester zulässiger Stichtag im Code: `KALENDER_UMSTELLUNG_FRUEHESTENS = "2026-12-25"` (seit `NEU-3B`, `24.12.2026`; historisch `"2027-02-01"`). Frühere, ungültige oder widersprüchliche Einträge werden verworfen (fail-closed) und unter `/einrichten/umgebung` gemeldet.
- Keine pauschale Abschaltung: Nur im Betrieb eingetragene Altfeeds ohne `herkunft` liefern ab dem Betriebsstichtag `404`.
- Ergänzt in W22-B: `docs/acc45/KALENDER-UMSTELLUNG-KUNDENINFO-VORLAGE.md` (Vorlage für Leitung + Beschäftigte, ohne Aktivierung).

### Exakte Code-Referenzen zu P2-29 (Schichtmodell-Wirkung, Teilrollen)
- **Umgesetzt (Variante B, W201):**
  - `server/lib/schichtfolge-teilrollen.mjs:98-125` (`schichtfolgeFuerSicht`): liefert für **alle** Personen der Sicht mit Schichtfolge einheitlich den gerechneten Dienst — auch für Personen, die nur dem Betriebsmodell folgen (kein `null` als Zuordnungsmarke; `null` nur bei Entwurfstagen für Beschäftigte per `P2-31 B` in Zeile 105 oder außerhalb des BR-Geltungsbereichs per W186 in Zeile 103).
  - `server/lib/fachpruefung.mjs:465-469,567`: einheitliche Lage-Art `{ l: "k" }` (kein Modell) und `{ l: "u" }` (uneindeutig/ungültig) ohne Offenlegung von Modellname, Zuordnung oder Grund.
  - `server/funktionen/daten.mjs:3003-3018`: weist bei eingeschalteter Planwirkung Änderungen von Teilrollen außerhalb des Sichtfensters einheitlich mit `403 AUSSERHALB_SICHTFENSTER` ab (`aenderungAusserhalbFenster`), **vor** jeder Schutzrechnung (schließt den Ruhezeit-Schreib-Nebenkanal).
  - `server/lib/schalter.mjs:403-405`: dokumentiert den Status sowie den verbleibenden DSB-Klärungspunkt.
- **Verbleibender Restkanal (offen vor Einschalten):**
  - Mehrtägige Schutzregeln am Rand des Sichtfensters der Schichtverantwortung (Ruhezeit am ersten Tag `-60` gegen `-61` und am letzten Tag `+90` gegen `+91`, sowie Ausgleichszeiträume über den Fensterrand) rechnen intern weiter mit dem wahren Plan. Vor Einschalten von `CENTRIC_SCHICHTMODELL_WIRKUNG` für produktive Betriebe mit dem Datenschutzbeauftragten klären (`docs/acc45/ABSCHLUSS-ABGLEICH.md:85,96`).

---

## 3. Datenschutz, Regelregister, BR-Rechte, KI-Pause & W17-A

### Geprüfter technischer Stand
- **Schutzgrenzen (unverändert):**
  - `LOESCHWIRKUNG_FREIGEGEBEN = false` (`server/lib/regelregister.mjs:41`)
  - `CENTRIC_DATENSCHUTZLAUF` Vorgabe `vorschau`
  - `CENTRIC_LOESCHBUCH` produktiv `true` (`server/lib/loeschbuch.mjs`)
  - `GENEHMIGT_DURCH_ZEITABLAUF = false` (`server/lib/klaerungsbericht.mjs:30`)
  - `CENTRIC_HILFE_ASSISTENT = suche` (`server/lib/schalter.mjs:354-364`, `server/funktionen/hilfe.mjs:21`)
- **Externer Hash-Anker (Review W210 M1 & W215 G4):**
  - `server/lib/regelregister.mjs` besitzt eine interne SHA-256-Hashkette, aber **noch keinen** Anker außerhalb der Ablage (wie `server/lib/kontowiderrufbuch.mjs` unter `CENTRIC_ZUSTAND` mit `CENTRIC_PFEFFER`-Siegel).
  - `wirksameRegeln(regeln, register, heute)` (`server/lib/regelregister.mjs:276-279`) gibt unverändert die Tafel zurück (Überlagerung bewusst nicht gebaut).
  - Gleiches Muster gilt für `server/lib/vertragsstatus.mjs` (Review W215 G4, `LOESCHUNG_DURCH_VERTRAGSENDE = false`).
  - Beide harten Bedingungen sind in `docs/acc45/ABSCHLUSS-ABGLEICH.md:237-267` dokumentiert und bleiben zwingende Voraussetzung vor `LOESCHWIRKUNG_FREIGEGEBEN = true` bzw. jeder automatischen Vertragsende-Wirkung.
- **BR-Rechte & KI-Pause (`CENTRIC_KI_BR_PAUSE`):**
  - `server/lib/schalter.mjs:143`: nur genau `"true"` erlaubt dem Betriebsrat, die getrennte Pause `einstellungen.kiSteuerung.pause` zu setzen (nie aufzuheben).
  - Ohne Schalter (Stand heute) bleibt der in A-6 gebaute Weg `kiSteuerung.pauseVerlangen` aktiv (`server/lib/ki-steuerung.mjs:38,100`, `server/funktionen/daten.mjs:2621`). Die Leitungspause `leitungPause` ist vollständig getrennt.

### Dokumentierte Abweichung aus W17-A: `genehmigungsStand.naechste` vs. `darfStufe`
In `src/lib/fachlogik.js:3731-3741` (gespiegelt in `src/pruefung.jsx:2947-2954`, aufgerufen in `src/ansichten/antraegegeteilt.jsx:79,82,206-207`) weichen Anzeigetext und Berechtigungsprüfung an zwei Stellen voneinander ab:

```js
export function genehmigungsStand(m, a) {
  const noetig = stufenFuer(m, a.art || a.typ);
  const erteilt = (a.freigaben || []).length;
  return { noetig, erteilt, offen: Math.max(0, noetig - erteilt), fertig: erteilt >= noetig,
    naechste: erteilt === 0 ? "Schichtverantwortung oder Planung" : "Organisationsleitung" };
}
export function darfStufe(sitz, a, stand) {
  if (stand.erteilt === 0) return darf(sitz, "req.approve.unit") || darf(sitz, "req.approve.all");
  return darf(sitz, "req.approve.all") || darf(sitz, "org.edit");
}
```

1. **Stufe 1 (`erteilt === 0`):** `genehmigungsStand.naechste` nennt nur `"Schichtverantwortung oder Planung"`; `darfStufe` prüft `req.approve.unit || req.approve.all` und schließt damit auch die Organisationsleitung (bzw. jede Rolle mit `req.approve.all`) ein.
2. **Stufe 2+ (`erteilt >= 1`):** `genehmigungsStand.naechste` nennt ausschließlich `"Organisationsleitung"`; `darfStufe` prüft `req.approve.all || org.edit`, was je nach Rechtekonfiguration auch Planung oder andere berechtigte Rollen zulässt.

**Bewertung:** Kein Sicherheitsleck (Serverprüfung entscheidet maßgeblich), aber ein UI-Text-/Fachdrift. Vor einer Anpassung von `fachlogik.js` (oder der Rechteprüfung) ist zu entscheiden, ob (a) der Anzeigetext an die bestehenden Rechte angepasst wird oder (b) `darfStufe` für Stufe 2+ streng auf `org.edit` begrenzt werden soll.
