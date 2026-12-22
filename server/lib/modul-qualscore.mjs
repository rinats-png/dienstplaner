/* ==========================================================================
   MODUL-QUALSCORE — Additives Ranking für Nachbesetzung (W11 / P0-C)

   Eigenes Randmodul ohne Kopplung an branchenbefunde.mjs, damit Test-Spies
   auf branchenbefunde.mjs (z. B. branchen-app.test.js) unberührt bleiben.
   ========================================================================== */
import { BRANCHENMODULE, modulAktiv } from "./branchenmodule.mjs";
import { kompetenzGilt } from "./regelwerk.mjs";
import { istAnlage } from "./modul-anlagen.mjs";

const istObjekt = (x) => !!x && typeof x === "object" && !Array.isArray(x);
const idSchluessel = (id) => (typeof id === "string" ? (id ? id : null) : typeof id === "number" && Number.isFinite(id) ? String(id) : null);

/**
 * Additives Qualifikations-Ranking für die Nachbesetzung (`ersatzVorschlaege`, P0-C):
 * bewertet Pflegequalifikationen (`pflegeNiveaus`), Maschinenqualifikationen (`kompetenzen`),
 * Posten (`postenPlan`/`objekte`) und Funktionsbereiche (`funktionsPlan`/`funktionsbereiche`).
 * Liefert `{ punkte: number, gruende: string[] }` ohne bestehende Sperrregeln zu verändern.
 * @param {any} m
 * @param {any} p
 * @param {string} d
 * @param {any} da
 * @param {{ qualGueltig?: (m: any, p: any, qid: any, tag: string) => boolean, heute?: string, module?: readonly any[], aktiv?: any }} [opt]
 */
export function modulQualScore(m, p, d, da, { qualGueltig, heute, module = BRANCHENMODULE, aktiv = null } = {}) {
  let punkte = 0;
  const gruende = [];
  if (!m || !p || !da) return { punkte, gruende };
  const tag = heute || d;
  const qualOk = (qid) => (typeof qualGueltig === "function" ? qualGueltig(m, p, qid, tag) : false);

  // Pflege: Qualifikationsniveau (pflegeNiveaus)
  // Kanonisches Schema (modul-pflegequal.mjs): n.gruppe === "fachkraft".
  // Ist n.gruppe gesetzt, entscheidet ausschließlich dieses Feld; Fallback nur für Altbestand ohne n.gruppe.
  if ((aktiv ? aktiv.pflegeAn : modulAktiv(m, "pflegequal", module)) && Array.isArray(m.pflegeNiveaus)) {
    const fachNiveaus = m.pflegeNiveaus.filter((n) => istObjekt(n) && (
      typeof n.gruppe === "string"
        ? n.gruppe === "fachkraft"
        : (n.niveau === "fachkraft" || n.stufe === "fachkraft" || n.istFachkraft === true)
    ));
    const qualIds = fachNiveaus.flatMap((n) => (Array.isArray(n.qualifikationen) ? n.qualifikationen : (n.qualId ? [n.qualId] : [])));
    if (qualIds.some(qualOk)) { punkte += 18; gruende.push("Pflege-Fachkraftniveau erfüllt"); }
  }

  // Industrie: Maschinenqualifikation (m.kompetenzen + p.kompetenzNachweise)
  // Kanonisches Schema (modul-maschinenqual.mjs): art === "geraet", betriebsmittelId → Anlage, befaehigtePerson !== true.
  // Fallback für Altbestand: k.anlageId (ohne art === "befaehigt" / befaehigtePerson === true).
  if ((aktiv ? aktiv.maschinenAn : modulAktiv(m, "maschinenqual", module)) && Array.isArray(m.kompetenzen) && Array.isArray(p.kompetenzNachweise)) {
    const anlagenFilter = Array.isArray(m.betriebsmittel) && m.betriebsmittel.length > 0
      ? new Set(m.betriebsmittel.filter((b) => istObjekt(b) && istAnlage(b) && idSchluessel(b.id) !== null).map((b) => idSchluessel(b.id)))
      : null;
    const bedienKomps = m.kompetenzen.filter((k) => {
      if (!istObjekt(k) || k.befaehigtePerson === true || k.art === "befaehigt") return false;
      const bmKey = idSchluessel(k.betriebsmittelId);
      if (k.art === "geraet" && bmKey !== null) return anlagenFilter === null || anlagenFilter.has(bmKey);
      return idSchluessel(k.anlageId) !== null;
    });
    if (bedienKomps.length) {
      const hatKomp = bedienKomps.some((k) => {
        const kKey = idSchluessel(k.id);
        return kKey !== null && p.kompetenzNachweise.some((n) => istObjekt(n) && idSchluessel(n.kompetenzId) === kKey && kompetenzGilt(k, n, tag));
      });
      if (hatKomp) { punkte += 16; gruende.push("Maschinenqualifikation vorhanden"); }
      else { punkte -= 16; gruende.push("Maschinenqualifikation fehlt"); }
    }
  }

  // Sicherheit: Posten-Qualifikation
  if ((aktiv ? aktiv.postenAn : modulAktiv(m, "posten", module)) && istObjekt(m.postenPlan) && Array.isArray(m.objekte)) {
    const pidWert = m.postenPlan[`${p.id}|${d}`];
    const pids = typeof pidWert === "string" ? [pidWert] : (Array.isArray(pidWert) ? pidWert : []);
    if (pids.length) {
      for (const ob of m.objekte) {
        for (const po of (Array.isArray(ob && ob.posten) ? ob.posten : [])) {
          if (!po || !pids.includes(po.id)) continue;
          const reqs = Array.isArray(po.qualifikationen) ? po.qualifikationen : (po.qualifikation ? [po.qualifikation] : []);
          if (reqs.length) {
            if (reqs.every(qualOk)) { punkte += 20; gruende.push(`Posten-Qualifikation erfüllt (${po.name || po.id})`); }
            else { punkte -= 20; gruende.push(`Posten-Qualifikation fehlt (${po.name || po.id})`); }
          }
        }
      }
    }
  }

  // Klinik: Funktionsbereich-Qualifikation
  if ((aktiv ? aktiv.funktionAn : modulAktiv(m, "funktionsdienst", module)) && istObjekt(m.funktionsPlan) && Array.isArray(m.funktionsbereiche)) {
    const bid = m.funktionsPlan[`${p.id}|${d}`];
    if (bid) {
      const b = m.funktionsbereiche.find((x) => x && x.id === bid);
      const reqs = b && Array.isArray(b.qualifikationen) ? b.qualifikationen : [];
      if (reqs.length) {
        if (reqs.every(qualOk)) { punkte += 20; gruende.push(`Funktionsbereich-Qualifikation erfüllt (${b.name || b.id})`); }
        else { punkte -= 20; gruende.push(`Funktionsbereich-Qualifikation fehlt (${b.name || b.id})`); }
      }
    }
  }

  return { punkte, gruende };
}
