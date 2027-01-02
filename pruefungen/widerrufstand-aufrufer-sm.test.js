/* ==========================================================================
   AUFRUFER DER ZENTRALEN PRÜFSTELLEN DES WIDERRUFSTANDS, statisch: Jeder Aufruf ist eingeordnet. Ein neuer Aufrufer
   macht diese Prüfung rot, bis er hier mit seiner Raumangabe steht.
     raum       nennt den Raum, den er öffnet
     ohneRaum   reiner Kontoweg, öffnet keinen Raum
     betreiber  eigener Zugang des Betreibers ausgenommen
     ohne       keine Angabe: zu, sobald irgendein Raum gesperrt ist (nur für Werkzeuge mit eigenem Prozess)
   ========================================================================== */
import { describe, it, expect } from "vitest";
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const WURZEL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

async function quellen() {
  const aus = ["server.mjs"];
  for (const ordner of ["server", "werkzeug"])
    for (const e of await readdir(path.join(WURZEL, ordner), { withFileTypes: true, recursive: true }))
      if (e.isFile() && e.name.endsWith(".mjs")) aus.push(path.relative(WURZEL, path.join(e.parentPath, e.name)));
  return aus.sort();
}
const ohneKommentare = (t) => t.replace(/\/\*[\s\S]*?\*\//g, " ").replace(/(^|[\s;{}(),])\/\/[^\n]*/g, "$1");

/** Die Argumente jedes Aufrufs von `name` (ohne die Vereinbarung der Funktion). */
function aufrufe(text, name) {
  const aus = [];
  for (const m of text.matchAll(new RegExp(`(?<![\\w$])${name}\\s*\\(`, "g"))) {
    if (/function\s+$/.test(text.slice(0, m.index))) continue;
    let tiefe = 1, i = m.index + m[0].length;
    const von = i;
    for (; i < text.length && tiefe; i++) tiefe += text[i] === "(" ? 1 : text[i] === ")" ? -1 : 0;
    aus.push(text.slice(von, i - 1));
  }
  return aus;
}
const art = (args) => [/\braum\b/.test(args) && "raum", /\bohneRaum:\s*true\b/.test(args) && "ohneRaum",
  /\bbetreiber\b/.test(args) && "betreiber"].filter(Boolean).join("+") || "ohne";

async function einordnen(name, was) {
  const aus = {};
  for (const datei of await quellen()) {
    const gefunden = aufrufe(ohneKommentare(await readFile(path.join(WURZEL, datei), "utf8")), name);
    if (gefunden.length) aus[datei] = was === "zahl" ? gefunden.length : gefunden.map(art);
  }
  return aus;
}

describe("Aufrufer der zentralen Prüfstellen", () => {
  it("istWiderrufen", async () => {
    expect(await einordnen("istWiderrufen")).toEqual({
      "server/funktionen/daten.mjs": ["raum+betreiber"],
      "server/lib/arbeitssitzung.mjs": ["raum+betreiber"],
      "server/lib/betreiber-wiedererteilung.mjs": ["ohne", "ohne", "ohne"],
      "server/lib/eigensperre.mjs": ["raum"],
      "server/lib/feedherkunft.mjs": ["raum"],
      "server/lib/kalender-altlinks.mjs": ["raum"],
      "server/lib/loeschbuch.mjs": ["betreiber"],
      "server/lib/zugangscode-ersteinrichtung.mjs": ["raum", "raum"],
      "werkzeug/ersteinrichtungscode-neu.mjs": ["ohne"],
    });
  });

  it("kontoZugangImBuch", async () => {
    expect(await einordnen("kontoZugangImBuch")).toEqual({
      "server/lib/accountanmeldung.mjs": ["ohneRaum", "ohneRaum"],
      "server/lib/arbeitssitzung.mjs": ["raum", "raum"],
      "server/lib/betreiber-wiedererteilung.mjs": ["raum", "ohne", "ohne", "raum"],
      "server/lib/betriebsauswahl.mjs": ["raum"],
      "server/lib/eigensperre.mjs": ["raum"],
      "server/lib/einladungen.mjs": ["raum"],
      "server/lib/feedherkunft.mjs": ["raum"],
      "server/lib/passwortzuruecksetzen.mjs": ["ohneRaum"],
      "server/lib/registrierung.mjs": ["ohneRaum"],
      "server/lib/verlustbenachrichtigung.mjs": ["raum"],
    });
  });

  it("kontobuchLesbar (nur im Konto-Widerrufbuch selbst)", async () => {
    expect(await einordnen("kontobuchLesbar", "zahl")).toEqual({ "server/lib/kontowiderrufbuch.mjs": 4 });
  });

  it("die Wege mit eigener Raumprüfung", async () => {
    expect(await einordnen("sicherungsschluesselPruefen", "zahl")).toEqual({
      "server/funktionen/daten.mjs": 4, "server/lib/arbeitssitzung.mjs": 1 });
    expect(await einordnen("arbeitssitzungPruefen", "zahl")).toEqual({ "server/lib/arbeitssitzung.mjs": 1 });
    expect(await einordnen("feedHerkunftGilt", "zahl")).toEqual({ "server/funktionen/kalender.mjs": 1 });
    expect(await einordnen("sitzungLesen", "zahl")).toEqual({ "server/lib/arbeitssitzung.mjs": 1 });
  });

  it("wer das Tor selbst fragt", async () => {
    expect(await einordnen("widerrufstandZuFuer", "zahl")).toEqual({
      "server/funktionen/kalender.mjs": 1,
      "server/lib/arbeitssitzung.mjs": 2,
      "server/lib/einladungen.mjs": 1,
      "server/lib/kontowiderrufbuch.mjs": 1,
      "server/lib/versand.mjs": 1,
      "server/lib/widerrufbuch.mjs": 1,
      "server/lib/widerrufstand.mjs": 1,
    });
  });

  it("Aufrufer ohne Raumangabe laufen nicht im Server", async () => {
    for (const datei of await quellen()) {
      /* werkzeug/ und server/werkzeug/ sind eigene Prozesse. */
      if (/(^|\/)werkzeug\//.test(datei)) continue;
      expect(ohneKommentare(await readFile(path.join(WURZEL, datei), "utf8")), datei)
        .not.toMatch(/(from\s+|import\()\s*"[^"]*betreiber-wiedererteilung\.mjs"/);
    }
  });
});
