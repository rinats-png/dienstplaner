/* ==========================================================================
   ÖFFENTLICHE ANGABEN (Stabilisierung 15.12.2026, Bereinigung P-2 / Entscheidung 15)

   Das Repository ist öffentlich. Betriebsangaben, die einem Angreifer die Erkundung erleichtern, gehören nicht in
   Tests, Beispiele, Skriptköpfe und Dokumente: Platzhalter statt SSH-Alias, Serverpfaden, Heimatpfaden, dem Pfad der
   vertraulichen Ablage und dem Pfad des Sicherungsarchivs; keine Lastgrenzen in Testtiteln; keine Anleitung zum
   Verkürzen einer Sperre in der Betriebsdokumentation. Die Werte, die die VPS-Messung zur Laufzeit braucht, kommen aus
   der Umgebung des Betreibers (docs/BETRIEBSHANDBUCH.md, Abschnitt „Konfiguration außerhalb des Repositorys“).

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
  { name: "Lastgrenze in Testtitel oder Kommentar", re: new RegExp(z("33,7 ", "MB|79 ", "MB|33 729 ", "681|113 ", "MB")),
    erlaubt: { "server/lib/planer-auftrag.mjs": "Kommentar im Abbild; Bereinigung getrennt im zweiten Schritt", "server/lib/sendefrist.mjs": "Kommentar im Abbild; Bereinigung getrennt im zweiten Schritt" } },
  { name: "Größe im Namen der VPS-Messungen", re: new RegExp(z("(150", "x24|300", "x36|400", "x36)")),
    pfade: [/^werkzeug\/vps-messung\//, /^pruefungen\/vps-messung/], erlaubt: {} },
  { name: "Beschreibung, wie die Sperre der Protokolldatei zu verkürzen wäre", re: new RegExp(z("verkürzt Löschen|", "Restgrenze", "\\.\\*\\*|", "Restgrenze", "“ unten")),
    pfade: [/^docs\/BETRIEBSHANDBUCH\.md$/], erlaubt: {} },
  { name: "Abholweg im Kopf der Lenovo-Skripte", re: new RegExp(z("bestehenden, lesenden ", "Abholweg|gleicher ", "Schlüssel, nur Lesen")),
    pfade: [/^werkzeug\/sicherung-alarm\//], erlaubt: {} },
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
        if (m.re.test(t) && !(d in m.erlaubt)) funde.push(d);
      }
      expect(funde).toEqual([]);
    });
    it(`${m.name}: jede erlaubte Ausnahme trifft noch (Liste darf nur schrumpfen)`, () => {
      for (const d of Object.keys(m.erlaubt)) expect(inhalt.has(d) && m.re.test(inhalt.get(d)), d).toBe(true);
    });
  }
});
