/* ==========================================================================
   LESENDE AUSWERTUNGEN AM SERVER (WP-I4 Plan-Probelauf; WP-I29 Leitstand-Hinweise)

   Rechte immer hier: Rolle aus der Sitzung, nie Demo, nie Sicherungsschlüssel, immer der eigene Betrieb. Nur lesen —
   kein Schreiben, kein Netz, kein Modell. Der Weg selbst existiert nur mit seinem Schalter (daten.mjs).
   ========================================================================== */
import { bestandLesenStreng } from "./bestand.mjs";
import { eigenerMandant, darf } from "./rechte.mjs";
import { betriebstag } from "./betriebszeit.mjs";
import { mitTagesdatum } from "./engine/zeit.mjs";
import { vorgabeProbelauf } from "./vorgaben-probelauf.mjs";

const STATUS = { "anfrage-ungueltig": 422, "monat-ungueltig": 422, "vorgabe-ungueltig": 422, "betrieb-ungueltig": 422, aufwand: 422,
  "vorgabe-unbekannt": 404, "betrieb-unbekannt": 404, "keine-berechtigung": 403, "pruefung-fehlgeschlagen": 500 };
const nein = (code) => ({ status: STATUS[code] || 409, ausgang: "abgewiesen", daten: { ok: false, code, fehler: code } });
const rumpfNur = (r, felder) => !!r && typeof r === "object" && !Array.isArray(r) && Object.keys(r).every((k) => felder.includes(k));
const sitzungOk = (s) => !!s && s.nurSicherung !== true && s.demo !== true && s.rolle !== "betreiber";

async function eigenerBetrieb(store, sitzung) {
  const g = await bestandLesenStreng(store, sitzung.bestand);
  return g && g.bestand ? eigenerMandant(g.bestand, sitzung) : null;
}

/** POST /api/vorgaben-probelauf — nur wer Vorgaben ändern darf (org.edit). */
export async function probelaufAusgeben({ store, sitzung, rumpf, jetzt }) {
  if (!sitzungOk(sitzung) || !darf(sitzung.rolle, "org.edit")) return nein("keine-berechtigung");
  if (!rumpfNur(rumpf, ["id", "ym"]) || typeof rumpf.id !== "string") return nein("anfrage-ungueltig");
  let m;
  try { m = await eigenerBetrieb(store, sitzung); } catch { return nein("pruefung-fehlgeschlagen"); }
  if (!m) return nein("betrieb-unbekannt");
  const e = mitTagesdatum(betriebstag(jetzt), () => vorgabeProbelauf(m, rumpf.id, rumpf.ym));
  if (!e.ok) return nein(e.grund);
  return { status: 200, ausgang: "erfolg", daten: e };
}
