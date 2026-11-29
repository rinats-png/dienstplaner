// Testfaden für pruefungen/intelligence-rechenpool.test.js (B-4): gleiches Nachrichtenprotokoll wie server/lib/planer-rechenworker.mjs,
// aber kleine synthetische Aufgaben statt echter Planerläufe. Keine Uhr (Warten mit Atomics.wait), kein Netz, keine Datei.
import { parentPort, workerData } from "node:worker_threads";

/** Muss gleich RECHENWORKER_MARKE sein (geprüft im Test). */
export const MARKE = "centric-planer-rechenworker-1";
export const VERHALTEN = Object.freeze({ echo: 1, warten: 2, endlos: 3, exit: 4, werfen: 5, speicher: 6, fortschritt: 7, umgebung: 8, falscheId: 9, fehler: 10, gross: 11 });

const schlafen = (ms) => { Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms); };

if (parentPort && workerData && workerData.marke === MARKE) {
  const port = parentPort;
  port.on("message", (n) => {
    const o = n.optionen || {}, id = n.id;
    const fertig = (ergebnis) => port.postMessage({ typ: "fertig", id, ergebnis });
    switch (o.verhalten) {
      case VERHALTEN.warten: schlafen(o.ms || 0); fertig({ wert: o.wert ?? null }); break;
      case VERHALTEN.endlos: { const z = new Int32Array(1); for (;;) z[0]++; }
      case VERHALTEN.exit: process.exit(3); break;
      case VERHALTEN.werfen: setTimeout(() => { throw new Error("Testabsturz"); }, 0); break;
      case VERHALTEN.speicher: {
        const halde = [];
        for (let i = 0; i < (o.mb || 1); i++) halde.push(Array.from({ length: 131072 }, (_, k) => k + 0.5));
        fertig({ bloecke: halde.length });
        break;
      }
      case VERHALTEN.fortschritt:
        port.postMessage({ typ: "fortschritt", id, phase: "aufbauen", erledigt: 3, gesamt: 10 });
        schlafen(o.ms || 0);
        fertig({ wert: o.wert ?? null });
        break;
      case VERHALTEN.umgebung: fertig({ schluessel: Object.keys(process.env).sort(), umgebung: n.umgebung }); break;
      case VERHALTEN.falscheId: port.postMessage({ typ: "fertig", id: "pa-fremd", ergebnis: {} }); break;
      case VERHALTEN.fehler: port.postMessage({ typ: "fehler", id, code: o.wert === 1 ? "planer-rechenfehler" : "erfunden" }); break;
      case VERHALTEN.gross: fertig({ wert: o.wert ?? null, text: "x".repeat((o.kb || 1) * 1024) }); break;
      default: fertig({ wert: o.wert ?? null, abweichungen: n.bestand && n.bestand.abweichungen, heute: n.heute, ym: n.ym });
    }
  });
}
