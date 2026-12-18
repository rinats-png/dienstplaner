/* Prüfhilfe A2 (Review #690 B1): rechnet wie der echte Faden, antwortet aber erst nach einer Verzögerung — Zeit für eine
   parallele Analyse desselben Vorgangs. Die Marke wird vor dem Laden des echten Fadens entfernt, damit dieser nicht selbst
   sofort antwortet. */
import { parentPort, workerData } from "node:worker_threads";
const eingabe = workerData.eingabe;
workerData.marke = "prüfhilfe";
const { pruefungRechnen } = await import("../../server/lib/import/schichtpruefung-worker.mjs");
const r = pruefungRechnen(eingabe);
setTimeout(() => parentPort.postMessage(r.ok ? { typ: "fertig", ergebnis: r.ergebnis } : { typ: "fehler", code: r.code }), 1500);
