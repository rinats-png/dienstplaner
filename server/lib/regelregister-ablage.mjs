/* ==========================================================================
   REGELREGISTER — Ablage (W210, N-07 a). Das Register (regelregister.mjs) liegt als EIN Eintrag in der Betreiberablage
   (`regelregister:stand`, Klasse A: wird mitgesichert). Lesen prüft die Unversehrtheit; ein beschädigtes Register wird nie
   überschrieben, der Schreibweg meldet 503 (fail-closed).
   W210 M1: Optionaler externer Hash-Anker außerhalb der Ablage (über `mitAnker: true` mit CENTRIC_ZUSTAND oder injizierten
   `ankerPfad`/`zustandVerz`). Ohne gesetztes CENTRIC_ZUSTAND und ohne injizierten Pfad strikt rückwärtskompatibel.
   ========================================================================== */
import {
  registerAnkerAbgleichen,
  registerAnkerLesen,
  registerAnkerPfad,
  registerAnkerSchreiben,
  registerLeer,
  registerPruefen,
} from "./regelregister.mjs";

export const REGISTER_SCHLUESSEL = "regelregister:stand";

const ankerGewuenscht = (opt) => Boolean(opt && (opt.mitAnker === true || opt.ankerPfad || opt.zustandVerz));

/**
 * @param {any} store
 * @param {{mitAnker?: boolean, ankerPfad?: string, zustandVerz?: string, pfeffer?: string}} [opt]
 * @returns {Promise<{ok: true, register: any, leer: boolean, verankert?: boolean} | {ok: false, grund: string}>}
 */
export async function registerLesen(store, opt = {}) {
  let roh;
  try { roh = await store.get(REGISTER_SCHLUESSEL, { type: "json" }); } catch { return { ok: false, grund: "Ablage" }; }
  const pruefeAnker = ankerGewuenscht(opt);
  if (roh === null || roh === undefined) {
    if (pruefeAnker) {
      try {
        const ziel = await registerAnkerPfad(opt);
        if (ziel) {
          const anker = await registerAnkerLesen({ ...opt, ankerPfad: ziel });
          if (anker && anker.anzahl > 0) return { ok: false, grund: "Anker weicht ab (Register fehlt, obwohl externer Anker Einträge kennt)" };
        }
      } catch (e) { return { ok: false, grund: /** @type {Error} */ (e).message }; }
    }
    return { ok: true, register: registerLeer(), leer: true };
  }
  const p = registerPruefen(roh);
  if (p.ok !== true) return { ok: false, grund: p.grund };
  if (pruefeAnker) {
    const ab = await registerAnkerAbgleichen(roh, opt);
    if (ab.ok !== true) return { ok: false, grund: ab.grund };
    return { ok: true, register: roh, leer: false, verankert: ab.verankert };
  }
  return { ok: true, register: roh, leer: false };
}

/**
 * Schreibt nur ein unversehrtes Register. Mit `mitAnker`/`ankerPfad`/`zustandVerz` wird zuvor der externe Hash-Anker
 * monoton und atomar fortgeschrieben (Kürzung, Zurückrollen und Hash-Abweichung werfen vor dem Schreiben der Ablage).
 * @param {any} store @param {any} register
 * @param {{mitAnker?: boolean, ankerPfad?: string, zustandVerz?: string, pfeffer?: string, am?: string}} [opt]
 */
export async function registerSchreiben(store, register, opt = {}) {
  if (!registerPruefen(register).ok) throw new Error("Regelregister: nicht unversehrt, nicht geschrieben");
  if (ankerGewuenscht(opt)) await registerAnkerSchreiben(register, opt);
  await store.setJSON(REGISTER_SCHLUESSEL, register);
}
