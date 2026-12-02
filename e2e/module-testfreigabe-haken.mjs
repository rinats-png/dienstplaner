/* E1 (WP-19, Browser-E2E der Branchenmodule): Lade-Haken (node:module register) des Test-Einstiegs e2e/module-testfreigabe.mjs. Hebt beim
   Laden von server/lib/branchenmodule.mjs die zwölf Module auf „vorlaeufig“ (registryQuelleAnheben; fehlt eine erwartete Stelle oder steht
   sie mehrfach da, scheitert das Laden). Jedes andere Modul bleibt unberührt. Wird nur registriert, wenn die Voraussetzungen erfüllt sind. */
import path from "node:path";
import { fileURLToPath } from "node:url";
import { istRegistryModul, registryQuelleAnheben } from "./module-freigabe.mjs";

const WURZEL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

export async function load(url, context, nextLoad) {
  const r = await nextLoad(url, context);
  if (!istRegistryModul(url, WURZEL)) return r;
  const quelle = typeof r.source === "string" ? r.source : Buffer.from(/** @type {any} */ (r.source)).toString("utf8");
  return { ...r, format: r.format || "module", source: registryQuelleAnheben(quelle), shortCircuit: true };
}
