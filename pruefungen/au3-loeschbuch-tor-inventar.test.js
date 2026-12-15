/* ==========================================================================
   PINN-INVENTAR: WER LIEST EINEN RAUM, UND WER PRÜFT DAS LÖSCHBUCH?

   AU-3, Review M-2. Kein Verhalten, nur ein Inventar nach dem Muster von sitzungsinventar.test.js: Jede Datei unter
   server/funktionen/, die `arbeitssitzungLesen` benutzt (also im Raum einer Sitzung arbeitet), steht entweder in TOR
   (sie fragt die Löschbuch-Freigabe) oder in OFFEN (kein Tor, bewusst festgehalten). Wird ein Tor eingebaut oder
   ausgebaut, oder kommt ein Handler hinzu, scheitert der Test, bis das Inventar bewusst nachgezogen ist.

   OFFEN heißt: Der Handler liest den Raum, ohne die Freigabe zu fragen. Geschützt ist er nur dadurch, dass der Start
   das Löschbuch vor der Auslieferung anwendet (`loeschbuchStart`) und dass daten.mjs die Freigabe beim ersten Aufruf
   einer Sitzung prüft. Nach einer Wiederherstellung bei laufendem Dienst ist die Lücke offen, bis daten.mjs einmal
   aufgerufen wurde; die Wiederherstellungsunterlage verlangt deshalb den Neustart. Eine Entscheidung vor dem
   Einschalten von CENTRIC_LOESCHBUCH steht im Bericht (stabil/au3.md, M-2), nicht hier.
   ========================================================================== */
import { describe, it, expect, beforeAll } from "vitest";
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";

const WURZEL = path.resolve(new URL("..", import.meta.url).pathname);
const ohneKommentare = (t) => t.replace(/\/\*[\s\S]*?\*\//g, "").split("\n").filter((z) => !/^\s*\/\//.test(z)).join("\n");
const TOR_MUSTER = /\b(raumTor|raumBedienbar|raumFreigabe|bestandVorFreigabe)\b/;

/** Mit Freigabe-Prüfung (Löschbuch). */
const TOR = ["daten", "einladung", "kalender", "planhistorie", "rueckmeldung", "zustellung"];
/** Ohne Prüfung; je Eintrag der Grund. */
const OFFEN = {
  altplan: "liest den Raum", ausfallvorschlag: "liest den Raum", einsatzauswertung: "liest den Raum", erklaerer: "liest den Raum",
  fragendaten: "liest den Raum", governance: "liest den Raum", gutachten: "liest den Raum", hilfe: "liest den Raum",
  import: "liest den Raum (Leitung/Planung, Vorschau und Übernahme)", lage: "Betreiberlage, liest keinen Raum der Sitzung",
  nachrichtenwerkstatt: "liest den Raum", planaenderungen: "liest den Raum", vertretung: "liest den Raum",
};

const quellen = new Map();
beforeAll(async () => {
  for (const n of await readdir(path.join(WURZEL, "server/funktionen"))) {
    if (!n.endsWith(".mjs")) continue;
    quellen.set(n.replace(/\.mjs$/, ""), ohneKommentare(await readFile(path.join(WURZEL, "server/funktionen", n), "utf8")));
  }
});
const nutzer = () => [...quellen].filter(([, t]) => /\barbeitssitzungLesen\b/.test(t)).map(([n]) => n).sort();

describe("Löschbuch-Tor: Inventar der Handler mit Raumsitzung", () => {
  it("jeder Handler mit arbeitssitzungLesen ist als TOR oder als OFFEN eingetragen, und nur diese", () => {
    expect(nutzer()).toEqual([...TOR, ...Object.keys(OFFEN)].sort());
  });
  it("TOR: jede dieser Dateien fragt die Freigabe", () => {
    for (const n of TOR) expect(TOR_MUSTER.test(quellen.get(n)), n).toBe(true);
  });
  it("OFFEN: keine dieser Dateien fragt die Freigabe (sonst ins TOR-Inventar verschieben)", () => {
    for (const n of Object.keys(OFFEN)) expect(TOR_MUSTER.test(quellen.get(n)), n).toBe(false);
  });
  it("die Gründe sind ausgefüllt", () => {
    for (const [n, g] of Object.entries(OFFEN)) expect(String(g).length, n).toBeGreaterThan(5);
  });
});
