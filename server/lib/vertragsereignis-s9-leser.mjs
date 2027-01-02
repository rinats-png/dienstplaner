/* ==========================================================================
   OP09 W4-2 — Fail-closed S-9-Leser für Vertragsereignisse.

   Bindet `vertragsereignisTakt` an eine streng prüfende Leseschnittstelle für
   Löschfreigaben, Aufbewahrungsprüfungen und Vollzugsnachweise.
   Solange keine persistierte, verankerte S-9-Quelle existiert (`quelle !== function`),
   liefert der Leser strikt `null` (fail-closed). Es gibt keinen automatischen
   Löschweg und keine synthetisierten Freigaben oder Nachweise.
   ========================================================================== */
import { vertragLesen } from "./vertragsstatus-ablage.mjs";
import { genehmigteExportVerlaengerungTage, kuendigungsVorgangId } from "./vertragsstatus.mjs";
import { mitnahmeTermine } from "./vertragsfristen.mjs";
import {
  LOESCHBUCH_ANKER,
  eintraegeDesRaums,
  erfassungAn,
  loeschbuchAn,
  loeschbuchGeprueft,
  loeschbuchLage,
} from "./loeschbuch.mjs";
import { loeschfreigabePruefen } from "./betriebs-richtlinien.mjs";
import { betriebstag } from "./betriebszeit.mjs";
import { datenschutzModus } from "./aufbewahrung.mjs";
import { LOESCHREGELN, regelStatus } from "./loeschregeln.mjs";
import {
  S9_AKTIVDATEN_LOESCHZIEL_TAGE,
  S9_SICHERUNG_LOESCHZIEL_TAGE,
  s9LoeschgrundPruefen,
  s9PlusTage,
} from "./s9-ablage.mjs";

const TAG_RE = /^\d{4}-\d{2}-\d{2}$/;
const HEX64_RE = /^[0-9a-f]{64}$/;
const CLIENT_NACHWEIS_FELDER = Object.freeze([
  "belegId",
  "nachweis",
  "vollzugsnachweis",
  "clientNachweis",
  "loeschbuchId",
  "loeschbuchN",
  "loeschbuchMac",
  "freigegeben",
  "verifiziert",
  "zulaessigAm",
  "aufbewahrungGeprueft",
  "gesperrt",
  "antrag",
]);

const objekt = (x) => !!x && typeof x === "object" && !Array.isArray(x);
const tagGueltig = (t) => typeof t === "string" && TAG_RE.test(t)
  && !Number.isNaN(Date.parse(`${t}T00:00:00Z`))
  && new Date(`${t}T00:00:00Z`).toISOString().slice(0, 10) === t;
const kennungGueltig = (k) => typeof k === "string" && k.length > 0 && k === k.trim();
const hatClientNachweisFelder = (o) => CLIENT_NACHWEIS_FELDER.some((k) => Object.hasOwn(o, k) && o[k] !== undefined);
const hatNichtLoeschgrund = (o) => {
  for (const feld of ["ausloeser", "loeschgrund"]) {
    if (!s9LoeschgrundPruefen(o[feld]).ok) return true;
  }
  if (Object.hasOwn(o, "grund") && o.grund !== undefined && s9LoeschgrundPruefen(o.grund).nichtLoeschgrund) {
    return true;
  }
  return false;
};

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
      if (hatClientNachweisFelder(eingabe) || hatNichtLoeschgrund(eingabe)) return null;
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
      const plan = mitnahmeTermine(v, genehmigteExportVerlaengerungTage(v));
      if (!plan) return null;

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
      if (!objekt(roh) || hatNichtLoeschgrund(roh)) return null;
      if (roh.raum !== raum || roh.mandantId !== mandantId || roh.vorgangId !== vorgangId || roh.anker !== anker) {
        return null;
      }
      if (roh.verifiziert !== true || roh.freigegeben !== true
        || roh.aufbewahrungGeprueft !== true || roh.gesperrt !== false) {
        return null;
      }
      if (!tagGueltig(roh.zulaessigAm)) return null;
      if (roh.zulaessigAm < plan.loeschziel || roh.zulaessigAm <= plan.exportEnde) return null;
      if (!objekt(roh.antrag) || roh.antrag.mandantId !== mandantId) return null;
      const lf = loeschfreigabePruefen(v.pilotRichtlinie, roh.antrag);
      if (!lf.ok) return null;

      if (roh.loeschsperren !== undefined && roh.loeschsperren !== null) {
        if (!objekt(roh.loeschsperren)) return null;
        if (roh.loeschsperren.gesperrt === true
          || (typeof roh.loeschsperren.anzahlAktiv === "number" && roh.loeschsperren.anzahlAktiv > 0)
          || (Array.isArray(roh.loeschsperren.eintraege) && roh.loeschsperren.eintraege.length > 0)) {
          return null;
        }
      }
      if (roh.aufbewahrungspruefung !== undefined && roh.aufbewahrungspruefung !== null) {
        if (!objekt(roh.aufbewahrungspruefung) || roh.aufbewahrungspruefung.geprueft !== true) return null;
      }
      if (roh.regelstand !== undefined && roh.regelstand !== null && !objekt(roh.regelstand)) return null;
      if (roh.identitaetsbestaetigung !== undefined && roh.identitaetsbestaetigung !== null) {
        const idb = roh.identitaetsbestaetigung;
        if (!objekt(idb) || idb.bestaetigt !== true || idb.zweiterKontaktwegBestaetigt !== true
          || idb.mandantId !== mandantId || idb.berechtigtePersonId !== lf.berechtigtePersonId
          || idb.bestaetigungsRef !== lf.bestaetigungsRef) {
          return null;
        }
      }
      if (roh.zulaessigerLoeschtermin !== undefined && roh.zulaessigerLoeschtermin !== null) {
        if (!objekt(roh.zulaessigerLoeschtermin) || roh.zulaessigerLoeschtermin.aktivdatenAm !== roh.zulaessigAm) {
          return null;
        }
      }
      if (roh.loeschumfang !== undefined && roh.loeschumfang !== null) {
        if (!objekt(roh.loeschumfang) || typeof roh.loeschumfang.art !== "string" || !roh.loeschumfang.art.trim()
          || typeof roh.loeschumfang.beschreibung !== "string" || roh.loeschumfang.beschreibung.trim().length < 3) {
          return null;
        }
      }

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
      let vollzugsnachweis = null;
      if (roh.nachweis !== undefined && roh.nachweis !== null) {
        if (!objekt(roh.nachweis)) return null;
        const n = roh.nachweis;
        const heute = betriebstag();
        if (n.verifiziert !== true || n.vollzogen !== true) return null;
        if (n.raum !== raum || n.mandantId !== mandantId || n.vorgangId !== vorgangId) return null;
        if (typeof n.belegId !== "string" || n.belegId.trim().length === 0) return null;
        if (!tagGueltig(n.am) || n.am > heute || n.am < roh.zulaessigAm) return null;
        if (typeof n.umfang !== "string" || n.umfang.trim().length < 3) return null;
        const raumEintraege = eintraegeDesRaums(buch, raum, ankerOpt?.pfeffer).filter((e) => e && e.art === "raum" && e.am === n.am);
        if (raumEintraege.length === 0) return null;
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
        if (roh.vollzugsnachweis !== undefined && roh.vollzugsnachweis !== null) {
          if (!objekt(roh.vollzugsnachweis)) return null;
          const vn = roh.vollzugsnachweis;
          if (vn.verifiziert !== true || vn.vollzogen !== true
            || vn.raum !== raum || vn.mandantId !== mandantId || vn.vorgangId !== vorgangId
            || vn.belegId !== nachweis.belegId || vn.am !== nachweis.am || vn.umfang !== nachweis.umfang) {
            return null;
          }
          if (vn.loeschbuchId !== undefined && (!Array.isArray(buch.ids) || !buch.ids.includes(vn.loeschbuchId))) {
            return null;
          }
          if (vn.loeschbuchN !== undefined
            && (!Number.isInteger(vn.loeschbuchN) || !raumEintraege.some((e) => e.n === vn.loeschbuchN))) {
            return null;
          }
          vollzugsnachweis = {
            ...nachweis,
            quelle: "loeschbuch",
            ...(vn.loeschbuchId !== undefined ? { loeschbuchId: vn.loeschbuchId } : {}),
            ...(vn.loeschbuchN !== undefined ? { loeschbuchN: vn.loeschbuchN } : {}),
          };
        } else {
          vollzugsnachweis = {
            ...nachweis,
            quelle: "loeschbuch",
          };
        }
      } else if (roh.vollzugsnachweis !== undefined && roh.vollzugsnachweis !== null) {
        return null;
      }

      const regelstand = objekt(roh.regelstand)
        ? { ...roh.regelstand }
        : {
          regelId: LOESCHREGELN.vertragsKommunikation.regelId,
          status: regelStatus(LOESCHREGELN.vertragsKommunikation),
        };
      const aufbewahrungspruefung = objekt(roh.aufbewahrungspruefung)
        ? { ...roh.aufbewahrungspruefung, geprueft: true }
        : { geprueft: true };
      const loeschsperren = {
        gesperrt: false,
        anzahlAktiv: 0,
        eintraege: [],
        aufgehobeneSperren: typeof roh.loeschsperren?.aufgehobeneSperren === "number"
          ? roh.loeschsperren.aufgehobeneSperren
          : 0,
      };
      const identitaetsbestaetigung = objekt(roh.identitaetsbestaetigung)
        ? { ...roh.identitaetsbestaetigung }
        : {
          bestaetigt: true,
          mandantId: antrag.mandantId,
          berechtigtePersonId: antrag.berechtigtePersonId,
          primaerKanal: antrag.primaerKanal,
          bestaetigungsKanal: antrag.bestaetigungsKanal,
          zweiterKontaktwegBestaetigt: true,
          bestaetigtAm: antrag.bestaetigtAm,
          bestaetigungsRef: antrag.bestaetigungsRef,
        };
      const zulaessigerLoeschtermin = {
        aktivdatenAm: roh.zulaessigAm,
        vertragsendeZielAm: plan.loeschziel,
        bezugAktivdaten: "Tag 60 nach wirksamem Vertragsende",
        zielTageAktivdaten: S9_AKTIVDATEN_LOESCHZIEL_TAGE,
        sicherungenAm: nachweis ? s9PlusTage(nachweis.am, S9_SICHERUNG_LOESCHZIEL_TAGE) : null,
        bezugSicherungen: "60 Tage nach produktiver Löschung",
        zielTageSicherungen: S9_SICHERUNG_LOESCHZIEL_TAGE,
      };
      const loeschumfang = objekt(roh.loeschumfang)
        ? {
          art: roh.loeschumfang.art.trim(),
          beschreibung: roh.loeschumfang.beschreibung.trim(),
          nebenablagenErhalten: roh.loeschumfang.nebenablagenErhalten !== false,
        }
        : {
          art: "datenraum_vollstaendig",
          beschreibung: nachweis ? nachweis.umfang : "Datenraum (nach separater Freigabe und Aufbewahrungsprüfung)",
          nebenablagenErhalten: true,
        };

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
        regelstand,
        aufbewahrungspruefung,
        loeschsperren,
        identitaetsbestaetigung,
        zulaessigerLoeschtermin,
        loeschumfang,
        vollzugsnachweis,
      };
    } catch {
      return null;
    }
  };
}
