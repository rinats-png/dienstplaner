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
   Einträge mit dem Grund „WIRD ERSETZT“ stehen für Texte anderer Arbeitsstränge, die nach ihrer Integration die Regeln
   erfüllen; der Test wird dann rot (Ausnahme trifft nicht mehr) und die Einträge sind zu streichen.

   Geprüft wird jede versionierte Textdatei. Erlaubt sind nur die Dateien, die diese Angaben schon im öffentlichen
   Stand `rel4/kandidat-1112` enthielten (je Muster aufgeführt, mit Grund); die Liste darf nur schrumpfen. Die Muster
   stehen hier zerlegt, damit diese Datei sich nicht selbst findet.
   Aufruf: npx vitest run pruefungen/oeffentliche-angaben.test.js
   ========================================================================== */
// zeit-ok: liest nur versionierte Dateien; keine Uhr, kein Datum.
import { describe, it, expect } from "vitest";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const wurzel = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const z = (...teile) => teile.join("");

/** Dateien, die ein Muster schon vor dieser Bereinigung öffentlich enthielten (Stand rel4/kandidat-1112). */
const SCHON_OEFFENTLICH = "schon im öffentlichen Stand rel4/kandidat-1112 enthalten; eine Änderung entfernt nichts aus der Historie";
const ERSETZT = "WIRD ERSETZT: Text eines anderen Arbeitsstrangs (Rücksprung/Deployment, Messung); nach der Integration streichen";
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
  { name: "Lastgrenze in Testtitel oder Kommentar", re: new RegExp(z("33,7 ", "MB|79 ", "MB|33 729 ", "681|113 ", "MB")), erlaubt: {} },
  // Messwerte in jeder Schreibweise (Leerzeichen, Unterstrich, Punkt, ohne Trenner). Die Größe, bei der ein Lauf nicht bestand, steht nirgends.
  { name: "Größe eines nicht bestandenen Lastlaufs (jede Schreibweise)", re: new RegExp(z("79[_. ,]?474", "[_. ,]?833")), erlaubt: {} },
  { name: "Gemessener Bestand (jede Schreibweise) außer als Prüfwert der Bestandsgrenze", re: new RegExp(z("33[_. ,]?729", "[_. ,]?681")),
    erlaubt: { "pruefungen/intelligence-planer-bestandsgrenze.test.js": "Prüfwert, der das Verhalten bestimmt (Grenze liegt darüber, höchstens fünf Prozent); kein Kommentar zur Messung" } },
  { name: "Größe im Namen der VPS-Messungen", re: new RegExp(z("(150", "x24|300", "x36|400", "x36)")),
    pfade: [/^werkzeug\/vps-messung\//, /^pruefungen\/vps-messung/], erlaubt: {} },
  { name: "Beschreibung, wie die Sperre der Protokolldatei zu verkürzen wäre", re: new RegExp(z("verkürzt Löschen|", "Restgrenze", "\\.\\*\\*|", "Restgrenze", "“ unten")),
    pfade: [/^docs\/BETRIEBSHANDBUCH\.md$/], erlaubt: {} },
  { name: "Abholweg im Kopf der Lenovo-Skripte", re: new RegExp(z("bestehenden, lesenden ", "Abholweg|gleicher ", "Schlüssel, nur Lesen")),
    pfade: [/^werkzeug\/sicherung-alarm\//], erlaubt: {} },

  /* c) Belastungsgrößen und Absturzangaben in Kommentaren und Texten (Zahlenkonstanten im Code bleiben). */
  { name: "Belastungsgröße oder Absturzangabe in Kommentar oder Text",
    re: new RegExp(z("beendeten so den ", "Prozess|beendete der Aufbau den ", "Serverprozess|stürzte der Server ", "ab|bei 512 MiB ", "rund 65|512-MiB-", "Container\\)|1 bis 2 MB ", "je Schub|20 KB", "/s|126 KB", "/s|über hundert ", "Megabyte|rund 2 MB", "\\)|rund 36 MB", "\\)|zu rund 32 ", "MB|gemessene Größen eines ", "Raumbestands")),
    pfade: [/^(server|src|pruefungen|werkzeug|docs)\//], ausser: OHNE_ALTBESTAND, erlaubt: {} },
  { name: "Messgröße „Personen × Monate“ in Kommentaren und Betriebsdokumenten des Servers",
    re: /(?<![0-9.])(60|100|150|175|200|300|400|450|600) ?[×x] ?(12|24|36)(?![0-9])/,
    pfade: [/^(server|src)\//, /^docs\/[A-Z-]+\.md$/], erlaubt: {} },
  { name: "Zeitfenster der Erkennung und Umgehungshinweise im Betriebshandbuch", re: new RegExp(z("Erkennungs", "verzug|verstellter ", "Systemuhr|Root-", "Werkzeugen am Dateisystem|hebelt ", "jede|wirken sie ", "ungeprüft|Dort gilt jeder nie ", "benutzte|das die Sperre ", "nicht kennt|nicht „kritisch“: sonst ", "ginge")),
    pfade: [/^docs\/(BETRIEBSHANDBUCH|RESTORE-ANLEITUNG|INCIDENT-RUNBOOK)\.md$/], erlaubt: {} },
  { name: "Kennung eines internen Kandidaten oder Commits der Bereinigung", re: new RegExp(z("5b91f7", "e|4b25a3", "5|5fb574", "1|ae7d67", "7|ac482f", "d|f514a9", "7|705120", "8")),
    erlaubt: { "werkzeug/gesamtlauf-lokal.mjs": ERSETZT } },

  /* a) und b) Abbild-Kennungen und Umgehungsbeschreibungen in Betriebsdokumenten, Rücksprung-Prosa und zugehörigen Tests. */
  { name: "Behauptung, ein früheres Abbild sei ungeschützt",
    re: new RegExp(z("ohne P0-", "Schutz|ohne diesen ", "Schutz|ungeschützte[nrsm]? (alte[nrsm]? )?", "(Abbild|Image)|alte[sn]? ungeschützte[sn]? ", "Abbild|„ungeschützt", "“|Ziel ungeschützt|als ungeschütz", "t")),
    ausser: OHNE_ALTBESTAND,
    erlaubt: { "BEREITSTELLUNG.md": ERSETZT, "deploy/ruecksprung.sh": ERSETZT, "docs/BETRIEBSHANDBUCH.md": ERSETZT, "docs/DEPLOY-AUTOMATISIERUNG.md": ERSETZT,
      "docs/INCIDENT-RUNBOOK.md": ERSETZT, "docs/RESTORE-ANLEITUNG.md": ERSETZT, "pruefungen/deploy-automatik.test.js": ERSETZT, "pruefungen/ruecksprungsperre.test.js": ERSETZT } },
  { name: "Abbild-Kennungen in der Rücksprung-Prosa", re: new RegExp(z("006029", "bd|ad8329", "20")),
    pfade: [/^docs\/[A-Z-]+\.md$/, /^BEREITSTELLUNG\.md$/],
    erlaubt: { "BEREITSTELLUNG.md": ERSETZT, "docs/BETRIEBSHANDBUCH.md": ERSETZT, "docs/RESTORE-ANLEITUNG.md": ERSETZT } },
  { name: "Beschreibung, wie die Sperre umgangen würde oder welche Lücke ein Pfad hat",
    re: new RegExp(z("Bild vor P0 kennt|und \\*\\*ignoriert sie|ist die Lücke also so zu ", "schließen|umgeht die Sperre ", "und|kann die Erkennung ", "aushebeln|Sie sind nur ", "dicht|KENNZEICHNUNG DER OFFENEN ", "LÜCKE|kennt die Sperre ", "nicht|Sperre nicht ", "kennt|öffnet sonst die ", "Lücke|Lücke ist ohne ", "Codeänderung|ohne äußere ", "Referenz|Rest", "verhalten")),
    ausser: OHNE_ALTBESTAND,
    erlaubt: { "BEREITSTELLUNG.md": ERSETZT, "docs/BETRIEBSHANDBUCH.md": ERSETZT, "docs/INCIDENT-RUNBOOK.md": ERSETZT,
      "pruefungen/deploy-automatik.test.js": ERSETZT, "pruefungen/ruecksprungsperre.test.js": ERSETZT } },

  /* d) Vergleichsprobe der Wiederherstellung: nur „bekannte, dokumentierte Abweichung“, keine Wirkungsbeschreibung. */
  { name: "Wirkungsbeschreibung bekannter Abweichungen der Wiederherstellungsprobe", re: new RegExp(z("Lü", "cke|[Ll]ue", "cke|Rest", "verhalten|lebt wieder ", "auf|belebt ", "alle|alles lebt ", "auf|Rest", "grenze|nicht ", "erkennbar")),
    pfade: [/^werkzeug\/wiederherstellungsprobe\//, /^pruefungen\/hilfen\/wiederherstellungsprobe\//, /^pruefungen\/wiederherstellungsprobe-abgrenzung/], erlaubt: {} },
  { name: "Wirkungsbeschreibung in der Tabelle der Vergleichsprobe (Wiederherstellungsanleitung)", re: new RegExp(z("Rest", "verhalten|Lü", "cke|ließe sie sich durch ", "Neustarten umgehen")),
    pfade: [/^docs\/RESTORE-ANLEITUNG\.md$/], erlaubt: {} },

  /* e) Verweise auf Berichte der vertraulichen Ablage. */
  { name: "Verweis auf einen Bericht der vertraulichen Ablage", re: new RegExp(z("stabil", "/[a-z0-9-]+\\.md")),
    ausser: OHNE_ALTBESTAND,
    erlaubt: { "pruefungen/vps-messung.test.js": ERSETZT, "werkzeug/vps-messung/vorlage-pruefen.mjs": ERSETZT } },
];

const dateien = () => execFileSync("git", ["ls-files", "-z"], { cwd: wurzel, encoding: "utf8", maxBuffer: 64 * 1024 * 1024 })
  .split("\0").filter((d) => d && d !== "package-lock.json" && d !== path.relative(wurzel, fileURLToPath(import.meta.url)));
const text = (d) => { try { const b = readFileSync(path.join(wurzel, d)); return b.includes(0) ? null : b.toString("utf8"); } catch { return null; } };

describe("Öffentliche Angaben: keine Betriebsangaben in versionierten Dateien", () => {
  const alle = dateien();
  const inhalt = new Map(alle.map((d) => [d, text(d)]).filter(([, t]) => t !== null));
  for (const m of MUSTER) {
    it(`${m.name}: nur in den schon öffentlichen Dateien`, () => {
      const funde = [];
      for (const [d, t] of inhalt) {
        if (m.pfade && !m.pfade.some((p) => p.test(d))) continue;
        if (m.ausser && m.ausser.some((p) => p.test(d))) continue;
        if (m.re.test(t) && !(d in m.erlaubt)) funde.push(d);
      }
      expect(funde).toEqual([]);
    });
    it(`${m.name}: jede erlaubte Ausnahme trifft noch (Liste darf nur schrumpfen)`, () => {
      for (const d of Object.keys(m.erlaubt)) expect(inhalt.has(d) && m.re.test(inhalt.get(d)), d).toBe(true);
    });
  }
});
