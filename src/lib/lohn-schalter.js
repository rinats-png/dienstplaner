/* ==========================================================================
   Lohnschalter der Oberfläche (W9-Lohn, Betreiberentscheidung 03.12. §5)

   Quelle ist allein der Server (server/lib/schalter.mjs, lohnSchalterFuer; jeder Schalter Vorgabe AUS). GET
   /api/bestand meldet `lohn: { … }` nur mit eingeschalteten Schaltern; src/speicher.js (lies) setzt sie hier. Fehlt
   die Angabe, bleibt alles aus (fail-closed). Die Merker steuern nur die Anzeige — prüfen und rechnen tut der Server.
   ========================================================================== */
import { isoKalendertag } from "../../server/lib/betriebszeit.mjs";
import { heute } from "./datum.js";

/** Die Rolle, nach der der Server entscheidet (ohne Import aus planer-oberflaeche.js wegen Laufzeitbild-Hülle). @param {any} sitz */
const sitzRolle = (sitz) => {
  if (!sitz) return null;
  if (typeof sitz.zugangRolle === "string" && sitz.zugangRolle) return sitz.zugangRolle;
  return sitz.person && typeof sitz.person.rolle === "string" ? sitz.person.rolle : null;
};

const BEKANNT = ["lohnartenEditor", "mehrarbeitWahl", "zuschlagsbasis", "zweiteFreigabe", "storno", "klaerung", "ausnahmeGesetzlich", "freigabePerson", "vierAugen"];
const LF_KARENZ_TAGE = 14;
const LF_TAG_MS = 86400000;
const istObjekt = (x) => !!x && typeof x === "object" && !Array.isArray(x);
const tagPlus = (iso, n) => {
  const tag = isoKalendertag(iso);
  if (!tag) return null;
  return new Date(Date.parse(`${tag}T00:00:00Z`) + n * LF_TAG_MS).toISOString().slice(0, 10);
};
const personAktiv = (p, tag) => istObjekt(p) && !p.anonym && p.demo !== true
  && !(typeof p.austritt === "string" && p.austritt && p.austritt.slice(0, 10) < tag);
/** @type {Record<string, boolean>} */
let stand = {};
/** Nur aus src/speicher.js (Antwort des Servers) und aus Prüfungen. @param {unknown} wert */
export function lohnSchalterSetzen(wert) {
  const w = wert && typeof wert === "object" && !Array.isArray(wert) ? /** @type {Record<string, unknown>} */ (wert) : {};
  stand = Object.fromEntries(BEKANNT.map((k) => [k, w[k] === true]));
}
/** Ist der Lohnschalter `name` an? @param {string} name */
export const lohnSchalter = (name) => stand[name] === true;
/** Hat die angemeldete Person der Planung ein freigegebenes, wirksames Einzelrecht zur Lohnfreigabe? Nur Anzeige; prüfen
 *  tut der Server (Parität zu `lfStand` in lohnvorbereitung.jsx und `einzelrechtStand` in lohnfreigabe-person.mjs).
 *  @param {any} sitz @param {string} [heuteTag] */
export function hatLohnfreigabeEinzelrecht(sitz, heuteTag = heute()) {
  if (!lohnSchalter("freigabePerson") || !sitz || sitz.demo === true) return false;
  if (sitz.mandant && sitz.mandant.demo === true) return false;
  const tag = isoKalendertag(heuteTag);
  if (!tag) return false;
  const p = sitz.person;
  if (!personAktiv(p, tag) || sitzRolle(sitz) !== "planer") return false;
  const r = p.lohnfreigabe;
  if (!istObjekt(r) || p.rolle !== "planer" || r.rolle !== "planer" || !isoKalendertag(r.am)) return false;
  let ab = r.am;
  if (Object.prototype.hasOwnProperty.call(r, "betreiberFreigabe")) {
    const bf = r.betreiberFreigabe;
    if (!istObjekt(bf) || bf.status !== "freigegeben" || !isoKalendertag(bf.am)) return false;
    ab = bf.am;
  }
  const wirksamAb = tagPlus(ab, LF_KARENZ_TAGE);
  return wirksamAb !== null && wirksamAb <= tag;
}
