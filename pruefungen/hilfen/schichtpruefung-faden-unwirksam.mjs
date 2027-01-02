/* Prüfhilfe A2 (Review #690 C1): meldet, dass die Speichergrenze des Fadens nicht wirksam ist (wie der echte Faden bei prozessweitem --max-old-space-size). */
import { parentPort } from "node:worker_threads";
parentPort.postMessage({ typ: "fehler", code: "PRUEFUNG_SPEICHER_UNWIRKSAM" });
