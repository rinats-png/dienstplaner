/* ==========================================================================
   PLANER UND BERICHTIGUNGEN NACH ART. 16 (W98, Betreiberauftrag Nr. 15; Prüfung docs/acc45/PLANER-BERICHTIGUNG-PRUEFUNG.md)

   Der Planer (Vorschlag, Verbessern) und die Übernahme rechnen auf dem Rohstand des Betriebs. Mit CENTRIC_BERICHTIGUNG_NACHTRAG
   zeigen Oberfläche, Klärung und Ausfallvorschlag aber den berichtigten Wert (rechte.mjs bestandFuerRolle) — für `postenPlan` und
   `bereichsPlan` (die einzigen berichtigbaren Felder, die eine Rechnung des Planers liest: postenBefunde, bereichsplanBefunde)
   rechnete der Planer bisher mit dem Original. Hier der Rechenstand: dieselben Felder in derselben Form, mit den wirkenden
   Nachträgen (berichtigungenWirken) — sonst nichts. `modulBerichtigungen` (Aktenzeichen, Grund, Prüfwert, `von`) geht nie an den
   Faden; FADEN_FELDER bleibt, wie es ist. Geschrieben wird weiter nur auf den Rohstand (die Aufrufer patchen `m` bzw. `ev.roh`).

   `nachtraege`: Kennung (Hash) der angewandten Werte oder null. Sie bindet Vorschlag und Verbessern-Liste an den Stand der Nachträge
   (wie `entwurf`): Ein Nachtrag nach dem Vorschlag ⇒ „seit-vorschlag-geaendert“. Die Basis (vorschlagBasis) bleibt unverändert.

   Rein bis auf den Hash: keine Ablage, keine Uhr, keine Umgebung (der Schalter kommt als Angabe, gelesen am Rand).
   ========================================================================== */
import { createHash } from "node:crypto";
import { berichtigungenWirken } from "./modul-berichtigung.mjs";

/** Die berichtigbaren Felder, die eine Rechnung des Planers liest. */
export const PLANER_BERICHTIGT_FELDER = Object.freeze(["postenPlan", "bereichsPlan"]);

const istObjekt = (x) => !!x && typeof x === "object" && !Array.isArray(x);

/** Stabile Textform (Schlüssel sortiert). */
function stabil(x) {
  if (Array.isArray(x)) return `[${x.map(stabil).join(",")}]`;
  if (istObjekt(x)) return `{${Object.keys(x).sort().map((k) => `${JSON.stringify(k)}:${stabil(x[k])}`).join(",")}}`;
  return JSON.stringify(x === undefined ? null : x);
}

/**
 * Der Stand, mit dem der Planer rechnet. Ohne Schalter oder ohne wirkenden Nachtrag zu diesen Feldern: derselbe Betrieb (dasselbe
 * Objekt), `nachtraege: null`.
 * @param {any} roh Betrieb (Rohstand oder Entwurfssicht)
 * @param {{ an?: boolean }} [o] an: CENTRIC_BERICHTIGUNG_NACHTRAG
 * @returns {{ m: any, nachtraege: string | null }}
 */
export function planerRechenstandAus(roh, { an = false } = {}) {
  if (an !== true || !istObjekt(roh) || !Array.isArray(roh.modulBerichtigungen) || !roh.modulBerichtigungen.length) return { m: roh, nachtraege: null };
  const w = berichtigungenWirken(roh);
  if (w === roh) return { m: roh, nachtraege: null };
  /** @type {Record<string, any>} */
  const angewandt = {};
  let aus = roh;
  for (const f of PLANER_BERICHTIGT_FELDER) {
    if (!istObjekt(w[f]) || w[f] === roh[f]) continue;
    const vorher = istObjekt(roh[f]) ? roh[f] : {};
    const je = Object.keys(w[f]).filter((k) => stabil(w[f][k]) !== stabil(vorher[k])).sort();
    if (!je.length) continue;
    angewandt[f] = Object.fromEntries(je.map((k) => [k, w[f][k]]));
    if (aus === roh) aus = { ...roh };
    aus[f] = w[f];
  }
  if (aus === roh) return { m: roh, nachtraege: null };
  return { m: aus, nachtraege: `sha256:${createHash("sha256").update(stabil(angewandt)).digest("hex")}` };
}
