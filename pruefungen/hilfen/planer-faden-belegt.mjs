// Testfaden für pruefungen/intelligence-gutachten.test.js: nimmt Aufträge an und antwortet nie. Die Plätze der Warteschlange
// bleiben so belegt, bis der Pool geschlossen wird — ohne Rechenzeit und unabhängig von der Rechnerlast. Kein Netz, keine Datei.
import { parentPort } from "node:worker_threads";

parentPort?.on("message", () => {});
