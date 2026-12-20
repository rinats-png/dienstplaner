/* ==========================================================================
   MODUL-QUALSCORE — Additives Ranking für Nachbesetzung (W11 / P0-C)

   Eigenes Randmodul ohne Kopplung an branchenbefunde.mjs, damit Test-Spies
   auf branchenbefunde.mjs (z. B. branchen-app.test.js) unberührt bleiben.
   ========================================================================== */
import { BRANCHENMODULE, modulAktiv } from "./branchenmodule.mjs";
import { kompetenzGilt } from "./regelwerk.mjs";

const istObjekt = (x) => !!x && typeof x === "object" && !Array.isArray(x);

/**
 * Additives Qualifikations-Ranking für die Nachbesetzung (`ersatzVorschlaege`, P0-C):
 * bewertet Pflegequalifikationen (`pflegeNiveaus`), Maschinenqualifikationen (`kompetenzen`),
 * Posten (`postenPlan`/`objekte`) und Funktionsbereiche (`funktionsPlan`/`funktionsbereiche`).
 * Liefert `{ punkte: number, gruende: string[] }` ohne bestehende Sperrregeln zu verändern.
 * @param {any} m
 * @param {any} p
 * @param {string} d
 * @param {any} da
 * @param {{ qualGueltig?: (m: any, p: any, qid: any, tag: string) => boolean, heute?: string, module?: readonly any[] }} [opt]
 */
export function modulQualScore(m, p, d, da, { qualGueltig, heute, module = BRANCHENMODULE } = {}) {
  let punkte = 0;
  const gruende = [];
  if (!m || !p || !da) return { punkte, gruende };
  const tag = heute || d;
  const qualOk = (qid) => (typeof qualGueltig === "function" ? qualGueltig(m, p, qid, tag) : false);

  // Pflege: Qualifikationsniveau (pflegeNiveaus)
  if (modulAktiv(m, "pflegequal", module) && Array.isArray(m.pflegeNiveaus)) {
    const fachNiveaus = m.pflegeNiveaus.filter((n) => istObjekt(n) && (n.niveau === "fachkraft" || n.stufe === "fachkraft" || n.istFachkraft === true));
    const qualIds = fachNiveaus.flatMap((n) => (Array.isArray(n.qualifikationen) ? n.qualifikationen : (n.qualId ? [n.qualId] : [])));
    if (qualIds.some(qualOk)) { punkte += 18; gruende.push("Pflege-Fachkraftniveau erfüllt"); }
  }

  // Industrie: Maschinenqualifikation (m.kompetenzen + p.kompetenzNachweise)
  if (modulAktiv(m, "maschinenqual", module) && Array.isArray(m.kompetenzen) && Array.isArray(p.kompetenzNachweise)) {
    const bedienKomps = m.kompetenzen.filter((k) => istObjekt(k) && k.anlageId && k.art !== "befaehigt");
    if (bedienKomps.length) {
      const hatKomp = bedienKomps.some((k) =>
        p.kompetenzNachweise.some((n) => istObjekt(n) && n.kompetenzId === k.id && kompetenzGilt(k, n, tag)));
      if (hatKomp) { punkte += 16; gruende.push("Maschinenqualifikation vorhanden"); }
      else { punkte -= 16; gruende.push("Maschinenqualifikation fehlt"); }
    }
  }

  // Sicherheit: Posten-Qualifikation
  if (modulAktiv(m, "posten", module) && istObjekt(m.postenPlan) && Array.isArray(m.objekte)) {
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
  if (modulAktiv(m, "funktionsdienst", module) && istObjekt(m.funktionsPlan) && Array.isArray(m.funktionsbereiche)) {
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
