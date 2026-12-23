// Testfaden für pruefungen/intelligence-planer-auftrag.test.js (B-4 Schritt 2): gleiches Protokoll wie server/lib/planer-rechenworker.mjs.
// Monat endet auf „-03“: der Faden stirbt (Ausfall). Auf „-05“ (nur Verbessern): nach 2 s eine feste Änderungsliste mit EINER Änderung —
// das Fenster, in dem die Prüfung den Bestand ändert (veraltet); ohne die Basis-Prüfung im Abschluss würde diese Liste gehalten.
// Mit globalThis.__losDatei (Vorschlag, über Wrapper im Temp-Ordner): wartet deterministisch auf die Freigabedatei und liefert dann einen gültigen Vorschlag
// mit EINER Einteilung — ohne Basis-Prüfung im Abschluss würde er gehalten. Sonst rechnet er endlos (Abbruch, Laufzeitgrenze). Kein Netz.
import { existsSync } from "node:fs";
import { parentPort, workerData } from "node:worker_threads";

const LOS_DATEI = typeof globalThis.__losDatei === "string" ? globalThis.__losDatei : null;
const LISTE = Object.freeze({ verbessern: { ok: true, ym: "", startwert: 0, monatFreigegeben: false, konflikte: 1, konflikteAbgeschnitten: false, unveraendert: 0,
  mitgeloest: 0, ungeprueft: 0, angeheftet: 0, nichtBewertet: [], aufwand: { grenze: 1, verbraucht: 1, ausgeschoepft: false },
  aenderungen: [{ typ: "umbesetzen", datum: "", dienstId: "d-test", vonPersonId: "tp-1000", nachPersonId: "tp-1001", grund: "test",
    wirkung: { vorher: { konflikte: 1 }, nachher: { konflikte: 0 } } }] } });

if (parentPort && workerData && workerData.marke === "centric-planer-rechenworker-1") {
  parentPort.on("message", (n) => {
    if (!n || n.typ !== "rechnen") return;
    if (typeof n.ym === "string" && n.ym.endsWith("-03")) process.exit(3);
    parentPort.postMessage({ typ: "fortschritt", id: n.id, phase: "gestartet", erledigt: 0, gesamt: 1 });
    if (n.art === "vorschlag" && LOS_DATEI) {
      const warte = new Int32Array(new SharedArrayBuffer(4));
      for (let i = 0; i < 1200 && !existsSync(LOS_DATEI); i++) Atomics.wait(warte, 0, 0, 25);
      const dienstId = n.bestand?.dienstarten?.[0]?.id || "F";
      parentPort.postMessage({ typ: "fertig", id: n.id, ergebnis: {
        planer: { status: "ok", modus: "knopfdruck", gesetzt: [{ personId: "tp-1000", datum: `${n.ym}-10`, dienstId, art: "neu" }], offen: [] },
        bericht: null, berichtFehler: false,
      } });
      return;
    }
    if (n.art === "verbessern" && typeof n.ym === "string" && n.ym.endsWith("-05")) {
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 2000);
      const v = { ...LISTE.verbessern, ym: n.ym, aenderungen: LISTE.verbessern.aenderungen.map((x) => ({ ...x, datum: `${n.ym}-10` })) };
      parentPort.postMessage({ typ: "fertig", id: n.id, ergebnis: { verbessern: v } });
      return;
    }
    const z = new Int32Array(1);
    for (;;) z[0]++;
  });
}
