/* Prüfhilfe A2: ein Faden mit einer Antwort außerhalb des Protokolls. */
import { parentPort } from "node:worker_threads";
parentPort.postMessage({ typ: "fehler", code: "<script>" });
