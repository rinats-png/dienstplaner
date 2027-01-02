/* ==========================================================================
   PINN-INVENTAR: WER LIEST EINEN RAUM, UND WER PRÜFT DAS LÖSCHBUCH?

   AU-3, Review M-2. Kein Verhalten, nur ein Inventar nach dem Muster von sitzungsinventar.test.js: Jede Datei unter
   server/funktionen/, die `arbeitssitzungLesen` benutzt (also im Raum einer Sitzung arbeitet), steht entweder in TOR
   (sie fragt die Löschbuch-Freigabe), in ZENTRAL (zentrale Prüfung, BE-E7b) oder in OFFEN (kein Tor, bewusst festgehalten). Wird ein Tor eingebaut oder
   ausgebaut, oder kommt ein Handler hinzu, scheitert der Test, bis das Inventar bewusst nachgezogen ist.

   OFFEN heißt: Der Handler fragt die Freigabe nicht (heute nur die Betreiberlage, die keinen Raum liest). Vor BE-E7b waren es 13 Wege; sie
   waren nur dadurch geschützt, dass der Start
   das Löschbuch vor der Auslieferung anwendet (`loeschbuchStart`) und dass daten.mjs die Freigabe beim ersten Aufruf
   einer Sitzung prüft. Nach einer Wiederherstellung wird der Dienst neu gestartet (Wiederherstellungsunterlage). Eine Entscheidung
   vor dem Einschalten von CENTRIC_LOESCHBUCH liegt beim Betreiber.
   ========================================================================== */
import { describe, it, expect, beforeAll } from "vitest";
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";

const WURZEL = path.resolve(new URL("..", import.meta.url).pathname);
const ohneKommentare = (t) => t.replace(/\/\*[\s\S]*?\*\//g, "").split("\n").filter((z) => !/^\s*\/\//.test(z)).join("\n");
const TOR_MUSTER = /\b(raumTor|raumBedienbar|raumFreigabe|bestandVorFreigabe)\b/;
/** BE-E7b: die zentrale Prüfung (lib/loeschbuch.mjs, sitzungsRaumTor) für die Wege ohne eigenes Tor. */
const ZENTRAL_MUSTER = /\bsitzungsRaumTor\b/;

/** Mit eigener Freigabe-Prüfung (Löschbuch). */
const TOR = ["daten", "einladung", "kalender", "planhistorie", "rueckmeldung", "sla-wartung", "zustellung"];
/** BE-E7b: mit der zentralen Prüfung `sitzungsRaumTor` (seit der Betreiberentscheidung 16.12.2026, Variante B). */
const ZENTRAL = ["altplan", "altplan-upload", "altplan-zuordnungen", "aufbewahrung-verwaltung", "ausfallvorschlag", "branchenregelwerke", "dienstmodell", "einladung-stapel", "einrichtungszugriff", "einsatzauswertung", "erklaerer", "fragendaten", "governance", "gutachten", "hilfe",
  "import", "lagerwellen", "mitbestimmung", "nachrichtenwerkstatt", "personalansatz", "planaenderungen", "planvorschlag-erklaerung", "preisverwaltung", "preiswiedervorlage", "qa-testausgang", "rabatte", "regel-erklaerer", "revierkontrolle", "schichtmodell-analyse", "supportzugriff", "tarifwechsel", "tourenplan", "vertretung", "wechselschicht", "zahlungsstatus"];
/** Ohne Prüfung; je Eintrag der Grund. */
const OFFEN = {
  abrechnung: "Nur-Betreiber-Rechnungsautomatisierung (WR-07 / Track B) mit unbedingter 2FA-Pflicht (zweifaktor === true), liest keinen Kunden-Sitzungsraum (sonst 401/403)",
  "bank-abgleich": "Nur-Betreiber-Bankabgleich (W11-UI / W-R14) mit unbedingter 2FA-Pflicht (zweifaktor === true), liest keinen Kunden-Sitzungsraum (sonst 401/403)",
  "betreiber-dok": "Nur-Betreiber-Route (E26 / O-3 Dokumentenverarbeitung § 7) mit unbedingter 2FA-Pflicht (zweifaktor === true), frischer Sitzung und frischem Code auf POST, liest keinen Kunden-Sitzungsraum (sonst 401/403)",
  "betreiber-freigaben": "Nur-Betreiber-Route (P0-Sperren Bereich H, zentrale 13 Freigabeschalter) mit unbedingter 2FA-Pflicht (zweifaktor === true), frischer Sitzung und frischem Code auf POST, liest keinen Kunden-Sitzungsraum (sonst 401/403)",
  "betreiber-wr4-status": "Nur-Betreiber-Statusroute (WR-4, rein lesend) mit unbedingter 2FA-Pflicht (zweifaktor === true), liest keinen Kunden-Sitzungsraum (sonst 401/403)",
  grosskunden: "Betreiber-Großkundenverwaltung, liest keinen Kunden-Sitzungsraum (nur Betreiber, sonst 403)",
  "ki-kosten": "Nur-Betreiber-Route (W-KIM-07 KI-Kosten-Monitoring) mit unbedingter 2FA-Pflicht (zweifaktor === true), liest keinen Kunden-Sitzungsraum (sonst 401/403)",
  "ki-loeschkontrolle": "Nur-Betreiber-Route mit unbedingter 2FA-Pflicht (zweifaktor === true), liest keinen Kunden-Sitzungsraum (sonst 401/403)",
  lage: "Betreiberlage, liest keinen Raum der Sitzung (nur Betreiber, sonst 403)",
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
    expect(nutzer()).toEqual([...TOR, ...ZENTRAL, ...Object.keys(OFFEN)].sort());
  });
  it("TOR: jede dieser Dateien fragt die Freigabe", () => {
    for (const n of TOR) expect(TOR_MUSTER.test(quellen.get(n)), n).toBe(true);
  });
  it("ZENTRAL: jede dieser Dateien ruft die zentrale Prüfung sitzungsRaumTor", () => {
    for (const n of ZENTRAL) expect(ZENTRAL_MUSTER.test(quellen.get(n)), n).toBe(true);
  });
  it("OFFEN: keine dieser Dateien fragt die Freigabe (sonst ins Inventar TOR oder ZENTRAL verschieben)", () => {
    for (const n of Object.keys(OFFEN)) {
      expect(TOR_MUSTER.test(quellen.get(n)), n).toBe(false);
      expect(ZENTRAL_MUSTER.test(quellen.get(n)), n).toBe(false);
    }
  });
  it("die drei Inventare überschneiden sich nicht", () => {
    const alle = [...TOR, ...ZENTRAL, ...Object.keys(OFFEN)];
    expect(new Set(alle).size).toBe(alle.length);
  });
  it("die Gründe sind ausgefüllt", () => {
    for (const [n, g] of Object.entries(OFFEN)) expect(String(g).length, n).toBeGreaterThan(5);
  });
});
