/* ==========================================================================
   REGELREGISTER — Ablage (W210, N-07 a). Das Register (regelregister.mjs) liegt als EIN Eintrag in der Betreiberablage
   (`regelregister:stand`, Klasse A: wird mitgesichert). Lesen prüft die Unversehrtheit; ein beschädigtes Register wird nie
   überschrieben, der Schreibweg meldet 503 (fail-closed). Hinweis für die Freigabe einer Löschwirkung: Eine zurückgespielte
   ältere Sicherung brächte einen älteren Stand zurück; dafür braucht es dann einen Anker außerhalb der Ablage (wie
   kontowiderrufbuch.mjs) — solange das Register nicht wirkt, ist das ohne Folge.
   ========================================================================== */
import { registerLeer, registerPruefen } from "./regelregister.mjs";

export const REGISTER_SCHLUESSEL = "regelregister:stand";

/**
 * @param {any} store
 * @returns {Promise<{ok: true, register: any, leer: boolean} | {ok: false, grund: string}>}
 */
export async function registerLesen(store) {
  let roh;
  try { roh = await store.get(REGISTER_SCHLUESSEL, { type: "json" }); } catch { return { ok: false, grund: "Ablage" }; }
  if (roh === null || roh === undefined) return { ok: true, register: registerLeer(), leer: true };
  const p = registerPruefen(roh);
  return p.ok === true ? { ok: true, register: roh, leer: false } : { ok: false, grund: p.grund };
}

/** Schreibt nur ein unversehrtes Register. @param {any} store @param {any} register */
export async function registerSchreiben(store, register) {
  if (!registerPruefen(register).ok) throw new Error("Regelregister: nicht unversehrt, nicht geschrieben");
  await store.setJSON(REGISTER_SCHLUESSEL, register);
}
