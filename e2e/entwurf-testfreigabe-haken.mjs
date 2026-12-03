/* P18-13: Lade-Haken (node:module register) des Test-Einstiegs e2e/entwurf-testfreigabe.mjs. Ersetzt beim Laden von
   server/lib/entwurfsmodell.mjs die Schalterzeile `false` durch `true` (e2e/entwurf-freigabe.mjs schalterQuelleAnheben; fehlt die Zeile
   oder steht sie mehrfach da, scheitert das Laden). Die Quelle auf der Platte bleibt unverändert. Wird nur registriert, wenn die
   Voraussetzungen erfüllt sind. */
import path from "node:path";
import { fileURLToPath } from "node:url";
import { istSchalterModul, schalterQuelleAnheben } from "./entwurf-freigabe.mjs";

const WURZEL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

export async function load(url, context, nextLoad) {
  const r = await nextLoad(url, context);
  if (!istSchalterModul(url, WURZEL)) return r;
  const quelle = typeof r.source === "string" ? r.source : Buffer.from(/** @type {any} */ (r.source)).toString("utf8");
  return { ...r, format: r.format || "module", source: schalterQuelleAnheben(quelle), shortCircuit: true };
}
