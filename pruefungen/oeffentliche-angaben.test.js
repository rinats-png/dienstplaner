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
const TR = "[ \\t_.,'\\u2019\\u00A0\\u2007\\u2009\\u202F/-]?";

/** Dateien, die ein Muster schon vor dieser Bereinigung öffentlich enthielten (Stand rel4/kandidat-1112). */
const SCHON_OEFFENTLICH = "schon im öffentlichen Stand rel4/kandidat-1112 enthalten; eine Änderung entfernt nichts aus der Historie";
const ERSETZT = "WIRD ERSETZT: Text eines anderen Arbeitsstrangs (Rücksprung/Deployment, Messung); nach der Integration streichen";
const TESTGROESSE = "Abmessung der Testdaten, Leistungsziel oder Attrappenwert eines Tests im öffentlichen Stand d754c3c3 (keine Lastgrenze, kein Absturz, keine Lücke); wortgleich dort vorhanden, je Zeile eingetragen";
const ALLGEMEINTEXT = "Allgemeine Aussage ohne Bezug zu Abbildern oder Rücksprung im öffentlichen Stand d754c3c3 („Schutz“ vor Überschreiben bei gleichzeitigem Arbeiten); wortgleich dort vorhanden";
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
  { name: "Lastgrenze in Testtitel oder Kommentar", re: sp(z("33,7 ", "MB|79 ", "MB|33 729 ", "681|113 ", "MB")), erlaubt: {},
    zeilen: {
      "pruefungen/lesegrenze.test.js": { grund: TESTGROESSE, h: ["3ff52d0450ec"] } } },
  // Messwerte in jeder Schreibweise (Leerzeichen, Tab, geschütztes und schmales Leerzeichen, Apostroph, Punkt, Komma, Unterstrich, Bindestrich, Schrägstrich, ohne Trenner). Die Größe, bei der ein Lauf nicht bestand, steht nirgends.
  { name: "Größe eines nicht bestandenen Lastlaufs (jede Schreibweise)", re: new RegExp(z("79", TR, "474", TR, "833")), erlaubt: {} },
  { name: "Gemessener Bestand (jede Schreibweise) außer als Prüfwert der Bestandsgrenze", re: new RegExp(z("33", TR, "729", TR, "681")),
    erlaubt: { "pruefungen/intelligence-planer-bestandsgrenze.test.js": "Prüfwert, der das Verhalten bestimmt (Grenze liegt darüber, höchstens fünf Prozent); kein Kommentar zur Messung" } },
  { name: "Größe im Namen der VPS-Messungen", re: new RegExp(z("(150", "x24|300", "x36|400", "x36)")),
    pfade: [/^werkzeug\/vps-messung\//, /^pruefungen\/vps-messung/], erlaubt: {} },
  { name: "Beschreibung, wie die Sperre der Protokolldatei zu verkürzen wäre", re: new RegExp(z("verkürzt Löschen|", "Restgrenze", "\\.|", "Restgrenze", "“ unten")),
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
    re: new RegExp(z("(?<![\\d.,])\\d[\\d.]{0,5}", SP, "?(Person(en)?|Beschäftigte[n]?|Mitarbeitende[n]?|Mitarbeiter[n]?|Konten?|Betriebe[n]?|Mandanten?|Nutzer)", SP, "?(?:[×x*]|mal|,|über|und|mit|bei|für|je)", SP, "?\\d{1,4}", SP, "?(Monate[n]?|Monat|Wochen?|Tage[n]?|Jahre[n]?|Abrufe|Stempel|Runden|Schichten)")),
    ausser: OHNE_ALTBESTAND, erlaubt: {},
    zeilen: {
      "pruefungen/intelligence-planer-aggregate.test.js": { grund: TESTGROESSE, h: ["aab64ec75d99", "e9283f84a94a", "c41c78007007"] },
      "pruefungen/monatsabschluss-nachtrag.test.js": { grund: TESTGROESSE, h: ["5fad225d5227", "e3d083b9306b", "c9b3cab33042"] },
      "pruefungen/w122-wp48-messung-rauch.test.js": { grund: TESTGROESSE, h: ["f37b16eff5de"] },
      "pruefungen/w131-haeppchen-schleifen.test.js": { grund: TESTGROESSE, h: ["c1f74212767e"] },
      "pruefungen/w133-stempel-messung-rauch.test.js": { grund: TESTGROESSE, h: ["f3c4581303f9"] },
      "pruefungen/wp16c-messung.test.js": { grund: TESTGROESSE, h: ["10e22f34430f"] },
      "pruefungen/wp19-gd-leistung.test.js": { grund: TESTGROESSE, h: ["080252c78c0f", "094c41150cd3"] },
      "pruefungen/wp48-teilweg.test.js": { grund: TESTGROESSE, h: ["46abb6699d98", "c3e53c04beee"] },
      "pruefungen/engine-luckenursache.test.js": { grund: TESTGROESSE, h: ["542ae5621a12"] },
      "pruefungen/import-schichtmodelle-imp6.test.js": { grund: TESTGROESSE, h: ["dd1c31443659"] },
      "pruefungen/intelligence-aenderungsuebersicht-rest.test.js": { grund: TESTGROESSE, h: ["a6dccdf6ffd6"] },
      "pruefungen/nachpruefung-wp11.test.js": { grund: TESTGROESSE, h: ["f945881cf319", "462624b780cf"] },
      "pruefungen/objektbericht-endpunkt.test.js": { grund: TESTGROESSE, h: ["db2022bb329e"] } } },
  // V2/W2: Betriebsgrößen als reine Zahlenpaare mit beliebigem ersten Faktor und üblichen Monatszahlen (Kommentare des Servers, der Oberfläche und der Betriebsdokumente).
  { name: "Messgröße „Zahl × Monate“ in Kommentaren und Betriebsdokumenten (beliebiger erster Faktor)",
    re: new RegExp(z("(?<![\\d.,])\\d{2,4}", SP, "?[×x]", SP, "?(6|12|18|24|36|48|60)(?![\\d])")),
    pfade: [/^(server|src)\//, /^docs\/[A-Za-z0-9-]+\.md$/, /^BEREITSTELLUNG\.md$/], erlaubt: {} },
  { name: "Zeitfenster der Erkennung und Umgehungshinweise im Betriebshandbuch", re: sp(z("Erkennungs", "verzug|verstellter ", "Systemuhr|Root-", "Werkzeugen am Dateisystem|hebelt ", "jede|wirken sie ", "ungeprüft|Dort gilt jeder nie ", "benutzte|das die Sperre ", "nicht kennt|nicht „kritisch“: sonst ", "ginge")),
    pfade: [/^docs\/(BETRIEBSHANDBUCH|RESTORE-ANLEITUNG|INCIDENT-RUNBOOK)\.md$/], erlaubt: {} },
  { name: "Kennung eines internen Kandidaten oder Commits der Bereinigung", re: new RegExp(z("5b91f7", "e|4b25a3", "5|5fb574", "1|ae7d67", "7|ac482f", "d|f514a9", "7|705120", "8")),
    erlaubt: {},
    zeilen: {
      "werkzeug/gesamtlauf-lokal.mjs": { grund: ERSETZT, h: ["880c1a50a897"] } } },

  /* a) und b) Abbild-Kennungen und Umgehungsbeschreibungen in Betriebsdokumenten, Rücksprung-Prosa und zugehörigen Tests. */
  { name: "Behauptung, ein früheres Abbild sei ungeschützt",
    re: sp(z("ohne P0[- ]", "Schutz|ohne diesen ", "Schutz|ungeschützte[nrsm]? (alte[nrsm]? )?", "(Abbild|Image)|alte[sn]? ungeschützte[sn]? ", "Abbild|„ungeschützt", "“|Ziel ungeschützt|als ungeschütz", "t")),
    ausser: OHNE_ALTBESTAND,
    erlaubt: {},
    zeilen: {
      "BEREITSTELLUNG.md": { grund: ERSETZT, h: ["059647ea2d63"] },
      "deploy/ruecksprung.sh": { grund: ERSETZT, h: ["91bea742b45f"] },
      "docs/BETRIEBSHANDBUCH.md": { grund: ERSETZT, h: ["1784fda6f207", "571f23723cb2", "31b372809c01", "8f8c229d0184", "4f627433049c", "03b7d672a293", "44fea1d85224", "86f9a239d982", "5f508920f605"] },
      "docs/DEPLOY-AUTOMATISIERUNG.md": { grund: ERSETZT, h: ["2a50144745c3", "da43f9bc615b", "6dfeb617b4fc", "f1b28ce6398d"] },
      "docs/INCIDENT-RUNBOOK.md": { grund: ERSETZT, h: ["a0dbc684d6ee", "5bdc856755c3"] },
      "docs/RESTORE-ANLEITUNG.md": { grund: ERSETZT, h: ["b08d6cd1c050", "219da4991ef5", "3b8cbbb7fc36", "21aa85681a4f"] },
      "pruefungen/deploy-automatik.test.js": { grund: ERSETZT, h: ["43d3804cda17", "b16538588552"] },
      "pruefungen/ruecksprungsperre.test.js": { grund: ERSETZT, h: ["5b06a958ea02", "38d89bd5833c", "1cdccdfe645e", "daf46e732748"] },
      "src/handbuch-inhalt.js": { grund: ALLGEMEINTEXT, h: ["49a8fae19b47"] },
      "src/pruefung.jsx": { grund: ALLGEMEINTEXT, h: ["49a8fae19b47"] } } },
  { name: "Abbild-Kennungen in der Rücksprung-Prosa", re: new RegExp(z("006029", "bd|ad8329", "20")),
    pfade: [/^docs\/[A-Z-]+\.md$/, /^BEREITSTELLUNG\.md$/],
    erlaubt: {},
    zeilen: {
      "BEREITSTELLUNG.md": { grund: ERSETZT, h: ["059647ea2d63"] },
      "docs/BETRIEBSHANDBUCH.md": { grund: ERSETZT, h: ["2fd1ecfb6c70", "571f23723cb2", "74dd55b288c5"] },
      "docs/RESTORE-ANLEITUNG.md": { grund: ERSETZT, h: ["94a9c3fa4eac", "3b8cbbb7fc36"] } } },
  { name: "Beschreibung, wie die Sperre umgangen würde oder welche Lücke ein Pfad hat",
    re: sp(z("Bild vor P0 kennt|und ignoriert sie|ist die Lücke also so zu ", "schließen|umgeht die Sperre ", "und|kann die Erkennung ", "aushebeln|Sie sind nur ", "dicht|KENNZEICHNUNG DER OFFENEN ", "LÜCKE|kennt die Sperre ", "nicht|Sperre nicht ", "kennt|öffnet sonst die ", "Lücke|Lücke ist ohne ", "Codeänderung|ohne äußere ", "Referenz|Rest", "verhalten")),
    ausser: OHNE_ALTBESTAND,
    erlaubt: {},
    zeilen: {
      "BEREITSTELLUNG.md": { grund: ERSETZT, h: ["d92be96aba15"] },
      "docs/BETRIEBSHANDBUCH.md": { grund: ERSETZT, h: ["8f8c229d0184", "c47219f09c3a", "f0b14b70da84"] },
      "docs/INCIDENT-RUNBOOK.md": { grund: ERSETZT, h: ["5bdc856755c3"] },
      "pruefungen/deploy-automatik.test.js": { grund: ERSETZT, h: ["d9f0794a2e46"] },
      "pruefungen/ruecksprungsperre.test.js": { grund: ERSETZT, h: ["815bba1545ab", "8d87bf7e39d5"] } } },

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
      "werkzeug/vps-messung/vorlage-pruefen.mjs": { grund: ERSETZT, h: ["9095535feae6"] } } },
];

const dateien = () => execFileSync("git", ["ls-files", "-z"], { cwd: wurzel, encoding: "utf8", maxBuffer: 64 * 1024 * 1024 })
  .split("\0").filter((d) => d && d !== "package-lock.json" && d !== path.relative(wurzel, fileURLToPath(import.meta.url)));
const text = (d) => { try { const b = readFileSync(path.join(wurzel, d)); return b.includes(0) ? null : b.toString("utf8"); } catch { return null; } };
/* Normalisierung vor dem Abgleich (Review 15.12.2026): Großschreibung, geschützter Bindestrich, Nullbreiten- und weiche Trennzeichen,
   zerlegte Zeichen, Markdown (fett, Code), Kommentarpräfixe und Zeilenumbrüche mitten im Satz dürfen einen Treffer nicht verstecken.
   Jede Zeile wird normalisiert (NFKC, unsichtbare Zeichen entfernt, Bindestrich-Varianten und gleich aussehende kyrillische/griechische
   Buchstaben auf lateinische Zeichen, Kommentar- und Listenpräfix und Markdown-Zeichen entfernt, Leerraum auf ein Leerzeichen); die
   Zeilen einer Datei werden zu einem Text zusammengezogen (nach/vor einem Bindestrich ohne Leerzeichen), das Muster läuft ohne
   Beachtung der Großschreibung über diesen Text. Ein Treffer gehört zu der Zeile, in der er beginnt. */
const GLEICHAUSSEHEND = { "а": "a", "е": "e", "о": "o", "р": "p", "с": "c", "х": "x", "у": "y", "і": "i", "ј": "j", "ѕ": "s", "ο": "o", "α": "a", "ε": "e", "ι": "i", "ρ": "p", "κ": "k", "ν": "v", "υ": "u", "τ": "t", "χ": "x" };
const NICHT_ASCII = /[^\x00-\x7F]/;
const normZeile = (l) => {
  let t = l;
  if (NICHT_ASCII.test(t)) {
    t = t.normalize("NFKC").replace(/[\u00AD\u200B-\u200D\u2060\uFEFF]/g, "").replace(/[\u2010-\u2015\u2212\uFE58\uFE63\uFF0D]/g, "-")
      .replace(/[\u0370-\u03FF\u0400-\u04FF]/g, (c) => GLEICHAUSSEHEND[c.toLowerCase()] ?? c);
  }
  for (let i = 0; i < 4; i++) t = t.replace(/^\s*(?:\/\/+|\/\*+|\*+\/?|#+(?=\s)|>+|[-+•](?=\s)|\d+[.)](?=\s))\s*/, "");
  t = t.trimEnd(); if (t.endsWith("*/")) t = t.slice(0, -2);
  return t.replace(/[*_`~#>]/g, "").replace(/\s+/g, " ").trim();
};
/** Fingerabdruck einer bereits normalisierten Zeile (normZeile): SHA-256, 12 Hexzeichen. Bekannte Alttexte stehen so nicht im Klartext. */
const fp = (zeile) => createHash("sha256").update(zeile).digest("hex").slice(0, 12);
const analysiere = (t) => {
  const norm = []; const nr = []; const start = []; const teile = []; let laenge = 0; let letzter = "";
  t.split("\n").forEach((l, i) => {
    const n = normZeile(l); if (!n) return;
    if (laenge > 0 && !(letzter === "-" || n[0] === "-")) { teile.push(" "); laenge += 1; }
    start.push(laenge); teile.push(n); laenge += n.length; letzter = n[n.length - 1]; norm.push(n); nr.push(i + 1);
  });
  return { joined: teile.join(""), start, norm, nr };
};
const global_ = (re) => new RegExp(re.source, [...new Set([...re.flags, "i", "g"])].join(""));
/** Trefferzeilen eines Musters im analysierten Text: [{ n: Zeilennummer, h: Fingerabdruck }], je Anfangszeile einmal. */
const treffer = (m, an) => {
  m.rg ??= global_(m.re); const aus = new Map();
  for (const x of an.joined.matchAll(m.rg)) {
    let lo = 0; let hi = an.start.length - 1;
    while (lo < hi) { const mitte = (lo + hi + 1) >> 1; if (an.start[mitte] <= x.index) lo = mitte; else hi = mitte - 1; }
    aus.set(lo, { n: an.nr[lo], h: fp(an.norm[lo]) });
  }
  return [...aus.values()];
};

describe("Öffentliche Angaben: keine Betriebsangaben in versionierten Dateien", () => {
  const alle = dateien();
  const inhalt = new Map(alle.map((d) => [d, text(d)]).filter(([, t]) => t !== null));
  const analysen = new Map();
  const analyse = (d) => { if (!analysen.has(d)) analysen.set(d, analysiere(inhalt.get(d))); return analysen.get(d); };
  for (const m of MUSTER) {
    const zeilen = m.zeilen ?? {};
    it(`${m.name}: nur in den schon öffentlichen Dateien und bekannten Zeilen`, () => {
      const funde = [];
      for (const d of inhalt.keys()) {
        if (m.pfade && !m.pfade.some((p) => p.test(d))) continue;
        if (m.ausser && m.ausser.some((p) => p.test(d))) continue;
        const tr = treffer(m, analyse(d));
        if (!tr.length || d in m.erlaubt) continue;
        if (!(d in zeilen)) { funde.push(`${d}:${tr.map((x) => x.n).join(",")}`); continue; }
        // Ausnahme nur für die bekannten Zeilen (jede Zeile höchstens so oft wie eingetragen): ein neuer Treffer in derselben Datei ist ein Fund.
        const frei = [...zeilen[d].h];
        for (const x of tr) { const i = frei.indexOf(x.h); if (i < 0) funde.push(`${d}:${x.n} #${x.h}`); else frei.splice(i, 1); }
      }
      expect(funde).toEqual([]);
    });
    it(`${m.name}: jede erlaubte Ausnahme trifft noch (Liste darf nur schrumpfen)`, () => {
      for (const d of Object.keys(m.erlaubt)) expect(inhalt.has(d) && treffer(m, analyse(d)).length > 0, d).toBe(true);
      for (const [d, e] of Object.entries(zeilen)) {
        expect(inhalt.has(d), d).toBe(true);
        const frei = [...e.h];
        for (const x of treffer(m, analyse(d))) { const i = frei.indexOf(x.h); if (i >= 0) frei.splice(i, 1); }
        expect(frei, `${d}: eingetragene Zeile trifft nicht mehr`).toEqual([]);
      }
    });
  }
});

/* Gegenproben des Abgleichs: Jede dieser Schreibweisen muss vom jeweiligen Muster gefunden werden (Review 15.12.2026). Die Texte stehen
   zerlegt, damit diese Datei sich nicht selbst findet. */
describe("Öffentliche Angaben: der Abgleich erkennt versteckte Schreibweisen", () => {
  const finde = (vorsilbe, t) => { const m = MUSTER.find((x) => x.name.startsWith(vorsilbe)); expect(m, vorsilbe).toBeTruthy(); return treffer(m, analysiere(t)).length; };
  const ungeschuetzt = [
    z("ohne P0-", "Schutz"), z("Ohne P0-", "Schutz"), z("OHNE P0-", "SCHUTZ"), z("ohne P0", "\u2011Schutz"), z("ohne P0", "\u200B-Schutz"), z("ohne P0", "\u00AD-Schutz"),
    z("ungeschu", "\u0308tztes Abbild"), z("UNGESCHÜTZTES ", "ABBILD"), z("ohne **P0-", "Schutz**"), z("`ohne P0`-", "Schutz"), z("ohne P0 ", "Schutz"),
    z("// ohne P0-\n// ", "Schutz"), z(" * ohne P0-\n * ", "Schutz"), z("- ohne\n  P0-", "Schutz"), z("ohne\nP0-", "Schutz"), z("ohne P0\n-", "Schutz"),
    z("\u043e", "hne P0-Schutz"), z("ohne P0-", "Schutz\u200B"), z("<!-- ohne P0-", "Schutz -->"), z("> ohne P0-\n> ", "Schutz"),
  ];
  for (const t of ungeschuetzt) it(`Behauptung ungeschützt: ${JSON.stringify(t)}`, () => expect(finde("Behauptung, ein früheres Abbild", t)).toBeGreaterThan(0));
  const messwerte = [
    z("79", "\u00A0474\u00A0833"), z("79", "\u202F474\u202F833"), z("79", "\u2009474\u2009833"), z("79", "'474'833"), z("79", "\u2019474\u2019833"),
    z("79", "-474-833"), z("79", "/474/833"), z("79", "\t474\t833"), z("79", "\u200B474\u200B833"), z("79", "_474_833"), z("79", ".474.833"), z("79", ",474,833"), z("79", "474833"),
    z("79 474", " 833"), z("79", " 474\n833"),
  ];
  for (const t of messwerte) it(`Lastlauf-Größe: ${JSON.stringify(t)}`, () => expect(finde("Größe eines nicht bestandenen", t)).toBeGreaterThan(0));
  it("Gemessener Bestand: andere Trenner", () => {
    for (const t of [z("33", "\u00A0729\u00A0681"), z("33", "-729-681"), z("33", "\u2019729\u2019681"), z("33", "/729/681")]) expect(finde("Gemessener Bestand", t), t).toBeGreaterThan(0);
  });
  const groessen = [
    z("200 Personen ", "× 24 Monate"), z("200 Personen\n", "× 24 Monate"), z("200 Personen ×\n24 Monate", ""), z("200 Personen ", "X 24 Monate"), z("200 Person ", "× 24 Monat"),
    z("200 Personen", ", 24 Monate"), z("200 Personen ", "mal 24 Monate"), z("500 Konten ", "x 18 Monate"), z("321 Personen ", "x 7 Wochen"), z("**200 Personen** ", "× `24 Monate`"),
    z("// 200 Personen\n// ", "× 24 Monate"), z("200\u00A0Personen ", "×\u00A024 Monate"),
  ];
  for (const t of groessen) it(`Betriebsgröße: ${JSON.stringify(t)}`, () => expect(finde("Betriebsgröße in Worten", t)).toBeGreaterThan(0));
  it("Zahlenpaar mit Monatszahl", () => { for (const t of [z("200 ", "× 24"), z("400 ", "X 36"), z("321 ", "x 48"), z("// 150\n// ", "× 12")]) expect(finde("Messgröße „Zahl × Monate“", t), t).toBeGreaterThan(0); });
  it("Umgehung, Kandidat, Berichtsverweis in versteckter Schreibweise", () => {
    expect(finde("Beschreibung, wie die Sperre umgangen", z("KENNT DIE SPERRE ", "NICHT"))).toBeGreaterThan(0);
    expect(finde("Beschreibung, wie die Sperre umgangen", z("// kennt die\n// Sperre ", "nicht"))).toBeGreaterThan(0);
    expect(finde("Beschreibung, wie die Sperre umgangen", z("kennt die\u200B Sperre ", "nicht"))).toBeGreaterThan(0);
    expect(finde("Kennung eines internen Kandidaten", z("5B91F7", "E"))).toBeGreaterThan(0);
    expect(finde("Kennung eines internen Kandidaten", z("5b91", "\u200Bf7e"))).toBeGreaterThan(0);
    expect(finde("Verweis auf einen Bericht", z("**stabil", "/p0-last.md**"))).toBeGreaterThan(0);
  });
  it("kein Fehlalarm bei harmlosem Text", () => {
    for (const m of MUSTER) expect(treffer(m, analysiere("Der Plan wird gespeichert.\nDie Leitung prüft den Monat.\n// 5 Tage Frist")).length, m.name).toBe(0);
  });
});
