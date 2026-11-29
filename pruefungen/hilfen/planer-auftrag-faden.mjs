// Testfaden für pruefungen/intelligence-planer-auftrag.test.js (B-4 Schritt 2): gleiches Protokoll wie server/lib/planer-rechenworker.mjs.
// Monat endet auf „-03“: der Faden stirbt (Ausfall); sonst rechnet er endlos (Abbruch, Laufzeitgrenze). Kein Netz, keine Datei, keine Uhr.
import { parentPort, workerData } from "node:worker_threads";

if (parentPort && workerData && workerData.marke === "centric-planer-rechenworker-1") {
  parentPort.on("message", (n) => {
    if (!n || n.typ !== "rechnen") return;
    if (typeof n.ym === "string" && n.ym.endsWith("-03")) process.exit(3);
    parentPort.postMessage({ typ: "fortschritt", id: n.id, phase: "gestartet", erledigt: 0, gesamt: 1 });
    const z = new Int32Array(1);
    for (;;) z[0]++;
  });
}
