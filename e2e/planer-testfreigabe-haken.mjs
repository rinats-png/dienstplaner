/* WP-I7/WP-I8-Abnahme: Lade-Haken (node:module register) des Test-Einstiegs e2e/planer-testfreigabe.mjs. Ersetzt beim Laden von
   server/lib/engine/planer.mjs genau die Zeile `export const PLANER_AN = false;` durch `true` (planerQuelleFreigeben; fehlt sie oder steht
   sie mehrfach da, scheitert das Laden). Jedes andere Modul bleibt unberührt. Wird nur registriert, wenn die Voraussetzungen erfüllt sind. */
import path from "node:path";
import { fileURLToPath } from "node:url";
import { istPlanerModul, planerQuelleFreigeben } from "./planer-freigabe.mjs";

const WURZEL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

export async function load(url, context, nextLoad) {
  const r = await nextLoad(url, context);
  if (!istPlanerModul(url, WURZEL)) return r;
  const quelle = typeof r.source === "string" ? r.source : Buffer.from(/** @type {any} */ (r.source)).toString("utf8");
  return { ...r, format: r.format || "module", source: planerQuelleFreigeben(quelle), shortCircuit: true };
}
