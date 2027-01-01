/* ==========================================================================
   OP09 W4-2 — Fail-closed S-9-Leser für Vertragsereignisse.

   Bindet `vertragsereignisTakt` an eine streng prüfende Leseschnittstelle für
   Löschfreigaben, Aufbewahrungsprüfungen und Vollzugsnachweise.
   Solange keine persistierte, verankerte S-9-Quelle existiert (`quelle !== function`),
   liefert der Leser strikt `null` (fail-closed). Es gibt keinen automatischen
   Löschweg und keine synthetisierten Freigaben oder Nachweise.
   ========================================================================== */
import { vertragLesen } from "./vertragsstatus-ablage.mjs";
import { kuendigungsVorgangId } from "./vertragsstatus.mjs";
import {
  LOESCHBUCH_ANKER,
  erfassungAn,
  loeschbuchAn,
  loeschbuchGeprueft,
  loeschbuchLage,
} from "./loeschbuch.mjs";
import { loeschfreigabePruefen } from "./betriebs-richtlinien.mjs";
import { betriebstag } from "./betriebszeit.mjs";
import { datenschutzModus } from "./aufbewahrung.mjs";

const TAG_RE = /^\d{4}-\d{2}-\d{2}$/;
const HEX64_RE = /^[0-9a-f]{64}$/;

const objekt = (x) => !!x && typeof x === "object" && !Array.isArray(x);
const tagGueltig = (t) => typeof t === "string" && TAG_RE.test(t)
  && !Number.isNaN(Date.parse(`${t}T00:00:00Z`))
  && new Date(`${t}T00:00:00Z`).toISOString().slice(0, 10) === t;
const kennungGueltig = (k) => typeof k === "string" && k.length > 0 && k === k.trim();

/**
 * Erzeugt den serverinternen, fail-closed S-9-Leser für `vertragsereignisTakt`.
 * @param {any} store
 * @param {{
 *   ankerOpt?: { mitAnker?: boolean, ankerPfad?: string, zustandVerz?: string, pfeffer?: string },
 *   quelle?: ((eingabe: { raum: string, mandantId: string, vorgangId: string, anker: string }) => Promise<any>) | null,
 * }} [opt]
 */
export function erstelleVertragsereignisS9Leser(store, { ankerOpt = { mitAnker: true }, quelle = null } = {}) {
  return async function leseS9Stand(eingabe) {
    try {
      if (!store || typeof quelle !== "function") return null;
      if (!objekt(eingabe)) return null;
      const { raum, mandantId, vorgangId, anker } = eingabe;
      if (!kennungGueltig(raum) || !kennungGueltig(mandantId) || !kennungGueltig(vorgangId)) return null;
      if (typeof anker !== "string" || !HEX64_RE.test(anker)) return null;

      /* 1. Live-Anker und Vertragsvorgang erneut streng gegen die Ablage prüfen. */
      const vr = await vertragLesen(store, raum, mandantId, ankerOpt);
      if (!vr || vr.ok !== true || !vr.vertrag || vr.verankert !== true) return null;
      const v = vr.vertrag;
      if (!Array.isArray(v.historie) || v.historie.length === 0) return null;
      if (kuendigungsVorgangId(v) !== vorgangId) return null;
      if (v.historie.at(-1)?.hash !== anker) return null;

      /* 2. Live-Status von Löschlauf und Löschbuch prüfen, ohne ein fehlendes Buch anzulegen. */
      if (datenschutzModus() !== "an" || !loeschbuchAn() || !erfassungAn()) return null;
      const buchAnker = await store.get(LOESCHBUCH_ANKER, { type: "json" });
      if (!objekt(buchAnker)) return null;
      const buch = await loeschbuchGeprueft(store, { lesend: true });
      if (!buch || !Array.isArray(buch.eintraege)) return null;
      const lage = loeschbuchLage();
      if (Array.isArray(lage.ursachen) && (lage.ursachen.includes("buch") || lage.ursachen.includes("nachtrag"))) {
        return null;
      }

      /* 3. Interne Quelle lesen und sämtliche S-9-Invarianten fail-closed prüfen. */
      const roh = await quelle({ raum, mandantId, vorgangId, anker });
      if (!objekt(roh)) return null;
      if (roh.raum !== raum || roh.mandantId !== mandantId || roh.vorgangId !== vorgangId || roh.anker !== anker) {
        return null;
      }
      if (roh.verifiziert !== true || roh.freigegeben !== true
        || roh.aufbewahrungGeprueft !== true || roh.gesperrt !== false) {
        return null;
      }
      if (!tagGueltig(roh.zulaessigAm)) return null;
      if (!objekt(roh.antrag) || roh.antrag.mandantId !== mandantId) return null;
      const lf = loeschfreigabePruefen(v.pilotRichtlinie, roh.antrag);
      if (!lf.ok) return null;

      const antrag = {
        mandantId: lf.mandantId,
        berechtigtePersonId: lf.berechtigtePersonId,
        primaerKanal: lf.primaerKanal,
        bestaetigungsKanal: lf.bestaetigungsKanal,
        zweiterKontaktwegBestaetigt: lf.zweiterKontaktwegBestaetigt,
        bestaetigtAm: lf.bestaetigtAm,
        bestaetigungsRef: lf.bestaetigungsRef,
      };

      let nachweis = null;
      if (roh.nachweis !== undefined && roh.nachweis !== null) {
        if (!objekt(roh.nachweis)) return null;
        const n = roh.nachweis;
        const heute = betriebstag();
        if (n.verifiziert !== true || n.vollzogen !== true) return null;
        if (n.raum !== raum || n.mandantId !== mandantId || n.vorgangId !== vorgangId) return null;
        if (typeof n.belegId !== "string" || n.belegId.trim().length === 0) return null;
        if (!tagGueltig(n.am) || n.am > heute || n.am < roh.zulaessigAm) return null;
        if (typeof n.umfang !== "string" || n.umfang.trim().length < 3) return null;
        nachweis = {
          raum,
          mandantId,
          vorgangId,
          verifiziert: true,
          vollzogen: true,
          belegId: n.belegId.trim(),
          am: n.am,
          umfang: n.umfang.trim(),
        };
      }

      return {
        raum,
        mandantId,
        vorgangId,
        anker,
        verifiziert: true,
        freigegeben: true,
        aufbewahrungGeprueft: true,
        gesperrt: false,
        zulaessigAm: roh.zulaessigAm,
        antrag,
        nachweis,
      };
    } catch {
      return null;
    }
  };
}
