/* ==========================================================================
   REGELREGISTER — Ablage (W210, N-07 a). Das Register (regelregister.mjs) liegt als EIN Eintrag in der Betreiberablage
   (`regelregister:stand`, Klasse A: wird mitgesichert). Lesen prüft die Unversehrtheit; ein beschädigtes Register wird nie
   überschrieben, der Schreibweg meldet 503 (fail-closed).
   W210 M1: Optionaler externer Hash-Anker außerhalb der Ablage (über `mitAnker: true` mit CENTRIC_ZUSTAND oder injizierten
   `ankerPfad`/`zustandVerz`). Ohne gesetztes CENTRIC_ZUSTAND und ohne injizierten Pfad strikt rückwärtskompatibel.
   ========================================================================== */
import {
  registerAnkerAbgleichen,
  RegelregisterAnkerFehler,
  registerAnkerLesen,
  registerAnkerPfad,
  registerAnkerPruefen,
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

let schreibReihe = Promise.resolve();
function schreibNacheinander(fn) {
  const r = schreibReihe.then(fn, fn);
  schreibReihe = r.catch(() => {});
  return r;
}

/**
 * Schreibt nur ein unversehrtes Register und überschreibt nie einen beschädigten oder längeren/abweichenden Stand.
 * Mit `mitAnker`/`ankerPfad`/`zustandVerz` wird der externe Hash-Anker zuerst lesend geprüft (Kürzung, Zurückrollen und
 * Hash-Abweichung werfen vor dem Schreiben der Ablage), dann die Ablage geschrieben und anschließend der Anker monoton
 * und atomar fortgeschrieben. Scheitert das Fortschreiben des Ankers, wird die Ablage best-effort zurückgesetzt.
 * @param {any} store @param {any} register
 * @param {{mitAnker?: boolean, ankerPfad?: string, zustandVerz?: string, pfeffer?: string, am?: string}} [opt]
 */
export function registerSchreiben(store, register, opt = {}) {
  return schreibNacheinander(async () => {
    if (!registerPruefen(register).ok) throw new Error("Regelregister: nicht unversehrt, nicht geschrieben");
    const mitAnker = ankerGewuenscht(opt);
    let vorher = undefined;
    if (mitAnker) {
      const ziel = await registerAnkerPfad(opt);
      if (ziel) {
        const anker = await registerAnkerLesen({ ...opt, ankerPfad: ziel });
        if (anker !== null) {
          const abgleich = registerAnkerPruefen(register, anker, { pfeffer: opt.pfeffer });
          if (abgleich.ok !== true) throw new RegelregisterAnkerFehler(`Regelregister-Anker lehnt Stand ab (${abgleich.grund}).`);
        }
      }
      try { vorher = await store.get(REGISTER_SCHLUESSEL, { type: "json" }); }
      catch { throw new RegelregisterAnkerFehler("Regelregister: gespeicherter Stand nicht lesbar, nicht überschrieben."); }
      if (vorher !== null && vorher !== undefined) {
        const prVorher = registerPruefen(vorher);
        if (prVorher.ok !== true) {
          throw new RegelregisterAnkerFehler(`Regelregister: gespeicherter Stand nicht unversehrt (${prVorher.grund}), nicht überschrieben.`);
        }
        if (register.historie.length < vorher.historie.length) {
          throw new RegelregisterAnkerFehler("Regelregister: Kürzung oder Rücksprung gegenüber gespeichertem Stand.");
        }
        for (let i = 0; i < vorher.historie.length; i++) {
          if (register.historie[i].hash !== vorher.historie[i].hash) {
            throw new RegelregisterAnkerFehler(`Regelregister: Hash-Abweichung bei Eintrag ${i + 1} gegenüber gespeichertem Stand.`);
          }
        }
      }
    }
    await store.setJSON(REGISTER_SCHLUESSEL, register);
    if (mitAnker) {
      try {
        await registerAnkerSchreiben(register, opt);
      } catch (e) {
        try {
          if (vorher === null || vorher === undefined) await store.delete(REGISTER_SCHLUESSEL);
          else await store.setJSON(REGISTER_SCHLUESSEL, vorher);
        } catch { /* Rollback best-effort; ursprünglichen Fehler nicht verschlucken */ }
        throw e;
      }
    }
  });
}
