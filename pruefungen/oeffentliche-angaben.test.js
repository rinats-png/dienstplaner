/* ==========================================================================
   ÖFFENTLICHE ANGABEN (Stabilisierung 15.12.2026, Bereinigung P-2 / Entscheidung 15)

   Das Repository ist öffentlich. Betriebsangaben, die einem Angreifer die Erkundung erleichtern, gehören nicht in
   Tests, Beispiele, Skriptköpfe und Dokumente: Platzhalter statt SSH-Alias, Serverpfaden, Heimatpfaden, dem Pfad der
   vertraulichen Ablage und dem Pfad des Sicherungsarchivs; keine Lastgrenzen in Testtiteln; keine Anleitung zum
   Verkürzen einer Sperre in der Betriebsdokumentation. Die Werte, die die VPS-Messung zur Laufzeit braucht, kommen aus
   der Umgebung des Betreibers (docs/BETRIEBSHANDBUCH.md, Abschnitt „Konfiguration außerhalb des Repositorys“).

   Regelliste für öffentliche Texte (15.12.2026, Veröffentlichungsbereinigung):
     a) keine Behauptung, ein bestimmtes früher ausgeliefertes Abbild sei „ungeschützt“ oder „ohne Schutz“, keine Nennung
        der Abbild-Kennungen in der Rücksprung-Prosa (die Freigabeliste selbst bleibt Datei mit Daten);
     b) keine Beschreibung, wie die Sperre umgangen werden könnte oder welche Lücke ein Pfad hat: Betriebsregeln positiv;
     c) keine konkreten Belastungsgrößen, Absturzangaben, Zeitfenster der Erkennung und keine Kennungen interner Kandidaten;
     d) bekannte Abweichungen der Vergleichsprobe nur als „bekannte, dokumentierte Abweichung“, ohne Wirkungsbeschreibung;
     e) keine Pfade, Aliase oder Verweise auf die vertrauliche Ablage.
   Ausnahmen mit dem Vermerk „WIRD ERSETZT“ gelten nur für einzelne, bekannte Zeilen (Fingerabdruck der Zeile, nicht die
   ganze Datei) von Texten anderer Arbeitsstränge, die nach ihrer Integration die Regeln erfüllen; ein neuer Treffer in
   derselben Datei ist ein Fund. Ändert sich eine solche Zeile, wird der Test rot (Ausnahme trifft nicht mehr) und der
   Eintrag ist zu streichen.

   Geprüft wird jede versionierte Textdatei. Erlaubt sind nur die Dateien, die diese Angaben schon im öffentlichen
   Stand `rel4/kandidat-1112` enthielten (je Muster aufgeführt, mit Grund); die Liste darf nur schrumpfen. Die Muster
   stehen hier zerlegt, damit diese Datei sich nicht selbst findet.
   Aufruf: npx vitest run pruefungen/oeffentliche-angaben.test.js
   ========================================================================== */
// zeit-ok: liest nur versionierte Dateien; keine Uhr, kein Datum.
import { describe, it, expect } from "vitest";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const wurzel = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const z = (...teile) => teile.join("");
/** Leerzeichen eines Musters (außerhalb von Zeichenklassen) gelten auch für geschützte, schmale und Ziffernbreite-Leerzeichen. */
const SP = "[ \\u00A0\\u2007\\u2009\\u202F]";
const sp = (quelle) => { let t = ""; let in_klasse = false; for (const c of quelle) { if (c === "[") in_klasse = true; if (c === "]") in_klasse = false; t += c === " " && !in_klasse ? SP : c; } return new RegExp(t); };
/** Tausendertrenner einer Zahl: Leerzeichen, geschütztes/schmales/Ziffernbreite-Leerzeichen, Apostroph (gerade und typografisch), Punkt, Komma, Unterstrich. */
const TR = "[ _.,'\\u2019\\u00A0\\u2007\\u2009\\u202F]?";

/** Dateien, die ein Muster schon vor dieser Bereinigung öffentlich enthielten (Stand rel4/kandidat-1112). */
const SCHON_OEFFENTLICH = "schon im öffentlichen Stand rel4/kandidat-1112 enthalten; eine Änderung entfernt nichts aus der Historie";
const ERSETZT = "WIRD ERSETZT: Text eines anderen Arbeitsstrangs (Rücksprung/Deployment, Messung); nach der Integration streichen";
const TESTGROESSE = "Abmessung der Testdaten oder Option eines Messwerkzeugs im öffentlichen Stand (keine Lastgrenze, kein Absturz, keine Lücke); je Zeile eingetragen";
/** Ältere Berichte und Nachweise des öffentlichen Stands werden von den Regeln a bis d nicht erfasst. */
const OHNE_ALTBESTAND = [/^docs\/acc45\//, /^docs\/berichte\//, /^docs\/archiv\//, /^docs\/UEBERGABE-/];
const MUSTER = [
  { name: "SSH-Alias des Servers", re: new RegExp(z("centric", "-vps")),
    erlaubt: { "docs/UEBERGABE-STAND-2026-12-03.md": SCHON_OEFFENTLICH, "docs/berichte/2026-12-03/0805-FORTSCHRITT.md": SCHON_OEFFENTLICH,
      "docs/berichte/2026-12-03/1617-FORTSCHRITT.md": SCHON_OEFFENTLICH, "docs/berichte/2026-12-03/1817-FORTSCHRITT.md": SCHON_OEFFENTLICH,
      "docs/berichte/2026-12-04/0700-FORTSCHRITT.md": SCHON_OEFFENTLICH } },
  { name: "Serverpfad des Messordners", re: new RegExp(z("centric", "-vm-", "messung")), erlaubt: {} },
  { name: "Heimatpfad des Betreibers", re: new RegExp(z("/home/", "p15")),
    erlaubt: { "CLAUDE.md": SCHON_OEFFENTLICH, "design/referenz/entpacken.py": SCHON_OEFFENTLICH, "docs/UEBERGABE-STAND-2026-12-03.md": SCHON_OEFFENTLICH,
      "docs/acc45/WERKZEUGE-2026-12-03.md": SCHON_OEFFENTLICH } },
  { name: "Pfad der vertraulichen Ablage", re: new RegExp(z("centric", "-vertraulich")),
    erlaubt: { "CLAUDE.md": SCHON_OEFFENTLICH, "docs/acc45/VARIANTE-C-MESSUNG.md": SCHON_OEFFENTLICH, "docs/acc45/zwischenabnahme-2026-12-11.md": SCHON_OEFFENTLICH,
      "docs/berichte/2026-12-11/1900-TAGESABSCHLUSS.md": SCHON_OEFFENTLICH,
      "pruefungen/w247-pruef-isolation.test.js": `${SCHON_OEFFENTLICH}; die Prüfung muss den echten Ordner im Heimatverzeichnis nennen, um zu belegen, dass er unsichtbar ist` } },
  { name: "Pfad des Sicherungsarchivs auf dem Server", re: new RegExp(z("widerrufbuch", "-restic-", "repo")), erlaubt: {} },
  { name: "Benutzerpfad auf dem Server", re: new RegExp(z("/home/", "admin")),
    // Vorhandene Fundstellen außerhalb der Alarm-Dateien stehen in geschützten Pfaden oder Betriebsdokumenten des öffentlichen Stands.
    pfade: [/^werkzeug\/sicherung-alarm\//, /^pruefungen\/sicherung-alarm/], erlaubt: {} },
  { name: "Lastgrenze in Testtitel oder Kommentar", re: sp(z("33,7 ", "MB|79 ", "MB|33 729 ", "681|113 ", "MB")), erlaubt: {} },
  // Messwerte in jeder Schreibweise (Leerzeichen, geschütztes und schmales Leerzeichen, Apostroph, Punkt, Komma, Unterstrich, ohne Trenner). Die Größe, bei der ein Lauf nicht bestand, steht nirgends.
  { name: "Größe eines nicht bestandenen Lastlaufs (jede Schreibweise)", re: new RegExp(z("79", TR, "474", TR, "833")), erlaubt: {} },
  { name: "Gemessener Bestand (jede Schreibweise) außer als Prüfwert der Bestandsgrenze", re: new RegExp(z("33", TR, "729", TR, "681")),
    erlaubt: { "pruefungen/intelligence-planer-bestandsgrenze.test.js": "Prüfwert, der das Verhalten bestimmt (Grenze liegt darüber, höchstens fünf Prozent); kein Kommentar zur Messung" } },
  { name: "Größe im Namen der VPS-Messungen", re: new RegExp(z("(150", "x24|300", "x36|400", "x36)")),
    pfade: [/^werkzeug\/vps-messung\//, /^pruefungen\/vps-messung/], erlaubt: {} },
  { name: "Beschreibung, wie die Sperre der Protokolldatei zu verkürzen wäre", re: new RegExp(z("verkürzt Löschen|", "Restgrenze", "\\.\\*\\*|", "Restgrenze", "“ unten")),
    pfade: [/^docs\/BETRIEBSHANDBUCH\.md$/], erlaubt: {} },
  { name: "Abholweg im Kopf der Lenovo-Skripte", re: new RegExp(z("bestehenden, lesenden ", "Abholweg|gleicher ", "Schlüssel, nur Lesen")),
    pfade: [/^werkzeug\/sicherung-alarm\//], erlaubt: {} },

  /* c) Belastungsgrößen und Absturzangaben in Kommentaren und Texten (Zahlenkonstanten im Code bleiben). */
  { name: "Belastungsgröße oder Absturzangabe in Kommentar oder Text",
    re: sp(z("beendeten so den ", "Prozess|beendete der Aufbau den ", "Serverprozess|stürzte der Server ", "ab|bei 512 MiB ", "rund 65|512-MiB-", "Container\\)|1 bis 2 MB ", "je Schub|20 KB", "/s|126 KB", "/s|über hundert ", "Megabyte|rund 2 MB", "\\)|rund 36 MB", "\\)|zu rund 32 ", "MB|gemessene Größen eines ", "Raumbestands")),
    pfade: [/^(server|src|pruefungen|werkzeug|docs)\//], ausser: OHNE_ALTBESTAND, erlaubt: {} },
  { name: "Messgröße „Personen × Monate“ in Kommentaren und Betriebsdokumenten des Servers",
    re: /(?<![0-9.])(60|100|150|175|200|300|400|450|600) ?[×x] ?(12|24|36)(?![0-9])/,
    pfade: [/^(server|src)\//, /^docs\/[A-Z-]+\.md$/], erlaubt: {} },
  // W2: Betriebsgröße als „<Zahl> Personen × <Zahl> Monate“ (und verwandte Wörter) in jeder Textdatei des aktuellen Bestands.
  { name: "Betriebsgröße in Worten („<Zahl> Personen × <Zahl> Monate“ und verwandte Angaben)",
    re: new RegExp(z("(?<![\\d.,])\\d[\\d.]{0,5}", SP, "?(Personen|Beschäftigte[n]?|Mitarbeitende[n]?|Mitarbeiter[n]?|Konten|Betriebe[n]?|Mandanten|Nutzer)", SP, "?[×x*]", SP, "?\\d{1,4}", SP, "?(Monate[n]?|Wochen|Tage[n]?|Jahre[n]?|Abrufe|Stempel|Runden|Schichten)")),
    ausser: OHNE_ALTBESTAND, erlaubt: {},
    zeilen: {
      "pruefungen/intelligence-planer-aggregate.test.js": { grund: TESTGROESSE, h: ["0b0463c33e0a", "e06520bf392c"] },
      "pruefungen/monatsabschluss-nachtrag.test.js": { grund: TESTGROESSE, h: ["e22e49accbec", "7eaf094e427b", "4947c80b4c38"] },
      "pruefungen/w122-wp48-messung-rauch.test.js": { grund: TESTGROESSE, h: ["f37b16eff5de"] },
      "pruefungen/w131-haeppchen-schleifen.test.js": { grund: TESTGROESSE, h: ["3d8a4305b999"] },
      "pruefungen/w133-stempel-messung-rauch.test.js": { grund: TESTGROESSE, h: ["f3c4581303f9"] },
      "pruefungen/wp16c-messung.test.js": { grund: TESTGROESSE, h: ["7c30cc99d328"] },
      "pruefungen/wp19-gd-leistung.test.js": { grund: TESTGROESSE, h: ["52aa300a0d1e", "bc2d813d0e3d"] },
      "pruefungen/wp48-teilweg.test.js": { grund: TESTGROESSE, h: ["d9c8bb66fc71", "a3576c7e0bb2"] },
      "werkzeug/vps-messung/lokal.mjs": { grund: TESTGROESSE, h: ["dc182c7d3846"] } } },
  // V2/W2: Betriebsgrößen als reine Zahlenpaare mit beliebigem ersten Faktor und üblichen Monatszahlen (Kommentare des Servers, der Oberfläche und der Betriebsdokumente).
  { name: "Messgröße „Zahl × Monate“ in Kommentaren und Betriebsdokumenten (beliebiger erster Faktor)",
    re: new RegExp(z("(?<![\\d.,])\\d{2,4}", SP, "?[×x]", SP, "?(6|12|18|24|36|48|60)(?![\\d])")),
    pfade: [/^(server|src)\//, /^docs\/[A-Za-z0-9-]+\.md$/, /^BEREITSTELLUNG\.md$/], erlaubt: {} },
  { name: "Zeitfenster der Erkennung und Umgehungshinweise im Betriebshandbuch", re: sp(z("Erkennungs", "verzug|verstellter ", "Systemuhr|Root-", "Werkzeugen am Dateisystem|hebelt ", "jede|wirken sie ", "ungeprüft|Dort gilt jeder nie ", "benutzte|das die Sperre ", "nicht kennt|nicht „kritisch“: sonst ", "ginge")),
    pfade: [/^docs\/(BETRIEBSHANDBUCH|RESTORE-ANLEITUNG|INCIDENT-RUNBOOK)\.md$/], erlaubt: {} },
  { name: "Kennung eines internen Kandidaten oder Commits der Bereinigung", re: new RegExp(z("5b91f7", "e|4b25a3", "5|5fb574", "1|ae7d67", "7|ac482f", "d|f514a9", "7|705120", "8")),
    erlaubt: {},
    zeilen: {
      "werkzeug/gesamtlauf-lokal.mjs": { grund: ERSETZT, h: ["c0fd7dbbaca0"] } } },

  /* a) und b) Abbild-Kennungen und Umgehungsbeschreibungen in Betriebsdokumenten, Rücksprung-Prosa und zugehörigen Tests. */
  { name: "Behauptung, ein früheres Abbild sei ungeschützt",
    re: sp(z("ohne P0-", "Schutz|ohne diesen ", "Schutz|ungeschützte[nrsm]? (alte[nrsm]? )?", "(Abbild|Image)|alte[sn]? ungeschützte[sn]? ", "Abbild|„ungeschützt", "“|Ziel ungeschützt|als ungeschütz", "t")),
    ausser: OHNE_ALTBESTAND,
    erlaubt: {},
    zeilen: {
      "BEREITSTELLUNG.md": { grund: ERSETZT, h: ["f61ddaa9a855"] },
      "deploy/ruecksprung.sh": { grund: ERSETZT, h: ["4cec20a05ee5"] },
      "docs/BETRIEBSHANDBUCH.md": { grund: ERSETZT, h: ["0d504beba32c", "165ee8a5619f", "232d6458b9c4", "b55b43eed592", "4f627433049c", "8a32ae55a0e8", "ef211f5e9ce5", "86f9a239d982", "ef90364e3502"] },
      "docs/DEPLOY-AUTOMATISIERUNG.md": { grund: ERSETZT, h: ["2a50144745c3", "da43f9bc615b", "2a4357a5534d"] },
      "docs/INCIDENT-RUNBOOK.md": { grund: ERSETZT, h: ["75a3d440b3ae", "5bdc856755c3"] },
      "docs/RESTORE-ANLEITUNG.md": { grund: ERSETZT, h: ["ea88efacb689", "f220a6b2e8ed", "51f64eb32519", "21aa85681a4f"] },
      "pruefungen/deploy-automatik.test.js": { grund: ERSETZT, h: ["4483bbe1ce5b", "9214a931d57c"] },
      "pruefungen/ruecksprungsperre.test.js": { grund: ERSETZT, h: ["5b06a958ea02", "38d89bd5833c", "43b4185a6104", "0d6adb030c0c"] } } },
  { name: "Abbild-Kennungen in der Rücksprung-Prosa", re: new RegExp(z("006029", "bd|ad8329", "20")),
    pfade: [/^docs\/[A-Z-]+\.md$/, /^BEREITSTELLUNG\.md$/],
    erlaubt: {},
    zeilen: {
      "BEREITSTELLUNG.md": { grund: ERSETZT, h: ["f61ddaa9a855"] },
      "docs/BETRIEBSHANDBUCH.md": { grund: ERSETZT, h: ["dc56fbe2b43c", "165ee8a5619f", "30d3c0b3404e"] },
      "docs/RESTORE-ANLEITUNG.md": { grund: ERSETZT, h: ["769d85eba316", "51f64eb32519"] } } },
  { name: "Beschreibung, wie die Sperre umgangen würde oder welche Lücke ein Pfad hat",
    re: sp(z("Bild vor P0 kennt|und \\*\\*ignoriert sie|ist die Lücke also so zu ", "schließen|umgeht die Sperre ", "und|kann die Erkennung ", "aushebeln|Sie sind nur ", "dicht|KENNZEICHNUNG DER OFFENEN ", "LÜCKE|kennt die Sperre ", "nicht|Sperre nicht ", "kennt|öffnet sonst die ", "Lücke|Lücke ist ohne ", "Codeänderung|ohne äußere ", "Referenz|Rest", "verhalten")),
    ausser: OHNE_ALTBESTAND,
    erlaubt: {},
    zeilen: {
      "BEREITSTELLUNG.md": { grund: ERSETZT, h: ["30cde296996a"] },
      "docs/BETRIEBSHANDBUCH.md": { grund: ERSETZT, h: ["b55b43eed592", "f8220440f940", "f0b14b70da84"] },
      "docs/INCIDENT-RUNBOOK.md": { grund: ERSETZT, h: ["5bdc856755c3"] },
      "pruefungen/deploy-automatik.test.js": { grund: ERSETZT, h: ["54f218954cb7"] },
      "pruefungen/ruecksprungsperre.test.js": { grund: ERSETZT, h: ["815bba1545ab", "3276ee561c01"] } } },

  /* d) Vergleichsprobe der Wiederherstellung: nur „bekannte, dokumentierte Abweichung“, keine Wirkungsbeschreibung. */
  { name: "Wirkungsbeschreibung bekannter Abweichungen der Wiederherstellungsprobe", re: new RegExp(z("Lü", "cke|[Ll]ue", "cke|Rest", "verhalten|lebt wieder ", "auf|belebt ", "alle|alles lebt ", "auf|Rest", "grenze|nicht ", "erkennbar")),
    pfade: [/^werkzeug\/wiederherstellungsprobe\//, /^pruefungen\/hilfen\/wiederherstellungsprobe\//, /^pruefungen\/wiederherstellungsprobe-abgrenzung/], erlaubt: {} },
  { name: "Wirkungsbeschreibung in der Tabelle der Vergleichsprobe (Wiederherstellungsanleitung)", re: new RegExp(z("Rest", "verhalten|Lü", "cke|ließe sie sich durch ", "Neustarten umgehen")),
    pfade: [/^docs\/RESTORE-ANLEITUNG\.md$/], erlaubt: {} },

  /* e) Verweise auf Berichte der vertraulichen Ablage. */
  { name: "Verweis auf einen Bericht der vertraulichen Ablage", re: new RegExp(z("stabil", "/[a-z0-9-]+\\.md")),
    ausser: OHNE_ALTBESTAND,
    erlaubt: {},
    zeilen: {
      "pruefungen/vps-messung.test.js": { grund: ERSETZT, h: ["4307e535c808"] },
      "werkzeug/vps-messung/vorlage-pruefen.mjs": { grund: ERSETZT, h: ["e66ace7a004f"] } } },
];

const dateien = () => execFileSync("git", ["ls-files", "-z"], { cwd: wurzel, encoding: "utf8", maxBuffer: 64 * 1024 * 1024 })
  .split("\0").filter((d) => d && d !== "package-lock.json" && d !== path.relative(wurzel, fileURLToPath(import.meta.url)));
const text = (d) => { try { const b = readFileSync(path.join(wurzel, d)); return b.includes(0) ? null : b.toString("utf8"); } catch { return null; } };
/** Fingerabdruck einer Zeile (SHA-256 der Zeile ohne Randleerzeichen, 12 Hexzeichen): bekannte Alttexte stehen hier nicht im Klartext. */
const fp = (zeile) => createHash("sha256").update(zeile.trim()).digest("hex").slice(0, 12);
/** Trefferzeilen eines Musters in einer Datei: [{ n, h }]. */
const trefferzeilen = (m, t) => t.split("\n").map((l, i) => ({ n: i + 1, h: fp(l), l })).filter((x) => m.re.test(x.l));

describe("Öffentliche Angaben: keine Betriebsangaben in versionierten Dateien", () => {
  const alle = dateien();
  const inhalt = new Map(alle.map((d) => [d, text(d)]).filter(([, t]) => t !== null));
  for (const m of MUSTER) {
    const zeilen = m.zeilen ?? {};
    it(`${m.name}: nur in den schon öffentlichen Dateien und bekannten Zeilen`, () => {
      const funde = [];
      for (const [d, t] of inhalt) {
        if (m.pfade && !m.pfade.some((p) => p.test(d))) continue;
        if (m.ausser && m.ausser.some((p) => p.test(d))) continue;
        if (!m.re.test(t) || d in m.erlaubt) continue;
        if (!(d in zeilen)) { funde.push(d); continue; }
        // Ausnahme nur für die bekannten Zeilen (jede Zeile höchstens so oft wie eingetragen): ein neuer Treffer in derselben Datei ist ein Fund.
        const frei = [...zeilen[d].h];
        for (const x of trefferzeilen(m, t)) { const i = frei.indexOf(x.h); if (i < 0) funde.push(`${d}:${x.n} #${x.h}`); else frei.splice(i, 1); }
      }
      expect(funde).toEqual([]);
    });
    it(`${m.name}: jede erlaubte Ausnahme trifft noch (Liste darf nur schrumpfen)`, () => {
      for (const d of Object.keys(m.erlaubt)) expect(inhalt.has(d) && m.re.test(inhalt.get(d)), d).toBe(true);
      for (const [d, e] of Object.entries(zeilen)) {
        expect(inhalt.has(d), d).toBe(true);
        const frei = [...e.h];
        for (const x of trefferzeilen(m, inhalt.get(d))) { const i = frei.indexOf(x.h); if (i >= 0) frei.splice(i, 1); }
        expect(frei, `${d}: eingetragene Zeile trifft nicht mehr`).toEqual([]);
      }
    });
  }
});
