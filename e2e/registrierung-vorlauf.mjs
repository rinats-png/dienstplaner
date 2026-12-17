/* P1-D1: Rechtstextstand NUR im Wegwerfserver des Browserlaufs öffnen (e2e/registrierung-lauf.mjs).

   Die öffentliche Registrierung ist nach SELBSTSTART-1 auch bei eingeschaltetem Schalter geschlossen, solange
   FREIGEGEBENER_STAND (server/lib/einwilligung.mjs) null ist — und der ist es heute (rechtliche Freigabe fehlt). Der
   Stand ist absichtlich kein Schalter und keine Umgebungsvariable; standFuerPruefungen() wirft außerhalb von vitest.
   Für die Browserprobe der Strecke wird er hier im Prozess des Prüfservers gesetzt — für die Dauer des Aufrufs mit
   gesetztem VITEST und nur unter allen folgenden Bedingungen. Der Quelltext des Servers bleibt unverändert;
   in einer Auslieferung ist diese Datei nie geladen (NODE_OPTIONS setzt nur der Lauf).

   Bedingungen (alle, sonst Abbruch bzw. keine Wirkung):
   - der Prozess ist server.mjs (nicht der Test-Runner, nicht der Bau),
   - NODE_ENV ist nicht production,
   - CENTRIC_LAUSCHADRESSE ist 127.0.0.1 (nur Loopback),
   - E2E_RECHTSSTAND_OEFFNEN=ja ausdrücklich gesetzt. */
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const WURZEL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const ist = process.argv[1] ? path.resolve(process.argv[1]) : "";

if (ist === path.join(WURZEL, "server.mjs") && process.env.E2E_RECHTSSTAND_OEFFNEN === "ja") {
  if (process.env.NODE_ENV === "production") throw new Error("e2e/registrierung-vorlauf.mjs ist nur für den lokalen Testserver.");
  if (process.env.CENTRIC_LAUSCHADRESSE !== "127.0.0.1") throw new Error("e2e/registrierung-vorlauf.mjs: nur mit CENTRIC_LAUSCHADRESSE=127.0.0.1.");
  const vorher = process.env.VITEST;
  process.env.VITEST = "e2e-registrierung";
  try {
    const { standFuerPruefungen } = await import(pathToFileURL(path.join(WURZEL, "server", "lib", "einwilligung.mjs")).href);
    const { RECHTSTEXT_STAND } = await import(pathToFileURL(path.join(WURZEL, "src", "lib", "rechtstext-stand.js")).href);
    standFuerPruefungen(RECHTSTEXT_STAND);
  } finally {
    if (vorher === undefined) delete process.env.VITEST; else process.env.VITEST = vorher;
  }
}
