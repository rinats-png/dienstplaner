/* ==========================================================================
   BRANCHENBEFUNDE — Befunde aktiver Branchenmodule zu einem Dienst (WP-19, A2)

   Sammelt, was die Branchenmodule zu einem Dienst an einem Tag melden, in
   der Form von einteilungsBefunde (server/lib/fachpruefung.mjs): Befundart
   „branche", höchstens Hinweis, sperrt nie (BEFUND_KATALOG.branche).

   Ein Modul liefert nur, wenn es im Betrieb aktiv ist (modulAktiv in
   server/lib/branchenmodule.mjs) — sonst nichts. Gerechnet wird mit dem
   Regelbaukasten (server/lib/regelbaukasten.mjs) und dem Kompetenzstand des
   Regelwerks (server/lib/regelwerk.mjs): keine eigene Prüfmaschine.

   Die Besetzung des Dienstes kennt nur der Aufrufer (personenImDienst):
   die Oberfläche aus ihrem vollständigen Plan. Die Nachrechnung des
   Servers (schutzdurchsetzung.mjs, in Häppchen) reicht sie nicht herein
   und rechnet deshalb keine Branchenbefunde — sie setzt nur sperrende und
   bestätigungspflichtige Regeln durch, und „branche" ist keine davon.

   Ein geprüfter Regelwert des Betriebs (einstellungen.regelwerte, WP-19.0)
   hebt einen Befund auf „Achtung“ (regelwertAnwenden) — nie auf „recht“.

   Rein: keine Ablage, keine Uhr.
   ========================================================================== */
import { BRANCHENMODULE, modulAktiv, regelwertAnwenden } from "./branchenmodule.mjs";
import { pruefeRegel } from "./regelbaukasten.mjs";
import { kompetenzStand, kompetenzGilt } from "./regelwerk.mjs";
import { anlagenBefunde } from "./modul-anlagen.mjs";
import { maschinenqualBefunde } from "./modul-maschinenqual.mjs";
import { geteilterdienstBefunde } from "./modul-geteilterdienst.mjs";
import { postenBefunde } from "./modul-posten.mjs";
import { bereichsplanBefunde } from "./modul-bereichsplan.mjs";
import { funktionsBefunde } from "./modul-funktionsdienst.mjs";
import { pflegequalBefunde } from "./modul-pflegequal.mjs";
import { rotationBefunde } from "./modul-rotation.mjs";
import { bereitschaftIndex, bereitschaftWochenBefunde, bereitschaftRuheBefunde } from "./modul-bereitschaftsdienst.mjs";

const istObjekt = (x) => !!x && typeof x === "object" && !Array.isArray(x);

/** Prüft, ob im Betrieb mindestens ein aktives Branchenmodul verbindlich geschaltet ist. */
export function hatVerbindlicheModulregeln(m, module = BRANCHENMODULE) {
  const bm = m && m.einstellungen && m.einstellungen.branchenmodule;
  if (!istObjekt(bm)) return false;
  return Object.entries(bm).some(([id, cfg]) => istObjekt(cfg) && cfg.verbindlich === true && modulAktiv(m, id, module));
}

/**
 * Die Befunde aktiver Branchenmodule zu Dienstart `da` am Tag `d`.
 * @param {any} m0 Betrieb
 * @param {any} da Dienstart
 * @param {string} d Tag JJJJ-MM-TT
 * @param {{ personenImDienst: (d: string, daId: any) => any[], nachtraege?: (m: any) => any, person?: any, dienstAm?: (p: any, d: string) => any, qualGueltig?: (m: any, p: any, qid: string, heute: string) => boolean, einheitAm?: (p: any, d: string) => any, heute?: string, module?: readonly any[], verbindlich?: boolean }} o
 */
export function branchenBefunde(m0, da, d, { personenImDienst, nachtraege, person, dienstAm, qualGueltig, einheitAm, heute, module = BRANCHENMODULE, verbindlich = false }) {
  if (!m0 || !da || typeof personenImDienst !== "function") return [];
  /* W86 (Opus-Befund 1): Die Befunde rechnen mit dem Wert, den die Anzeige zeigt — wirkende Nachträge nach Art. 16
     (modul-berichtigung.mjs), nur mit CENTRIC_BERICHTIGUNG_NACHTRAG (wie bestandFuerRolle). W93: Der Schalter wird am Rand
     gelesen und kommt als Wert (`nachtraege`, etwa berichtigungenWirken) — diese Datei liegt in der Engine-Kette und importiert
     weder schalter.mjs noch modul-berichtigung.mjs (Importzyklus, Umgebung des Fadens). Ohne `nachtraege` dasselbe Objekt;
     in der Sicht der Oberfläche sind sie schon angewandt. */
  const m = typeof nachtraege === "function" ? nachtraege(m0) : m0;
  const personen = (personenImDienst(d, da.id) || []).filter((p) => p && typeof p === "object");
  const auswerten = (r, kontext) => pruefeRegel(r, kontext);
  const tag = heute || d;

  const bereitschaft = [];
  if (person && person.id !== undefined && modulAktiv(m, "bereitschaftsdienst", module)) {
    const bIndex = bereitschaftIndex(m);
    const pid = String(person.id);
    if (bIndex.nachPerson.has(pid)) {
      for (const w of bereitschaftWochenBefunde(m, { personId: pid, von: d, bis: d, index: bIndex, module })) {
        if (w.zustand === "verletzt" && w.befund) bereitschaft.push({ ...w.befund, offen: false });
      }
      if (typeof da.start === "string") {
        for (const r of bereitschaftRuheBefunde(m, { personId: pid, von: d, bis: d, dienstStart: (t) => (t === d ? da.start : null), index: bIndex, module })) {
          bereitschaft.push({
            stufe: "hinweis",
            art: "branche",
            regel: "branche",
            regelId: "BEREITSCHAFT-RUHE-01",
            offen: false,
            text: r.text || `Ruhezeit nach Bereitschafts-Inanspruchnahme am ${r.tag} unterschritten`,
            quelle: "Bereitschaftsdienst (Ruhezeit nach Inanspruchnahme)",
          });
        }
      }
    }
  }

  const basisBefunde = [
    ...anlagenBefunde(m, d, da.id, personen.map((p) => ({ id: p.id, merkmale: [] })), { auswerten, module }),
    ...maschinenqualBefunde(m, d, da.id, personen, { auswerten, stand: kompetenzStand, module }),
    ...geteilterdienstBefunde(m, da, d, { person, dienstAm, auswerten, module }),
    ...(typeof einheitAm === "function" ? bereichsplanBefunde(m, da, d, person, personen, { auswerten, einheitAm, module }) : []),
    ...(typeof qualGueltig === "function" ? postenBefunde(m, da, d, person, personen, { auswerten, qualGueltig, heute: tag, module }) : []),
    /* WP-19.8 (F2 a): Besetzung und Qualifikation im Funktionsbereich der Person — Hinweis, sperrt nie; ohne Einteilung der Person nichts. */
    ...(typeof qualGueltig === "function" ? funktionsBefunde(m, da, d, person, personen, { auswerten, qualGueltig, heute: tag, module }) : []),
    /* W21-P (Q3 b): Besetzung nach Qualifikationsniveau gegen die Mindestwerte des Betriebs — leer (0) = keine Prüfung, nur Hinweis. */
    ...(typeof qualGueltig === "function" ? pflegequalBefunde(m, da, d, person, personen, { auswerten, qualGueltig, heute: tag, module }) : []),
    ...bereitschaft,
    ...rotationBefunde(m, { module }),
  ];

  const hart = verbindlich === true || hatVerbindlicheModulregeln(m, module);
  /* Betriebliche Regelwerte (WP-19.0, G4) heben Hinweise auf „Achtung“. Bei verbindlichen Modulregeln
     (`verbindlich: true` oder `einstellungen.branchenmodule[id].verbindlich === true`) werden nachgewiesene
     Verletzungen (`!b.offen`) ebenfalls auf „achtung“ gehoben und blockieren ungültige Vorschläge. */
  return basisBefunde.map((b) => {
    const mitRegelwert = regelwertAnwenden(m, b, d);
    if (hart && mitRegelwert && !mitRegelwert.offen && mitRegelwert.art === "branche" && mitRegelwert.stufe === "hinweis") {
      return { ...mitRegelwert, stufe: "achtung" };
    }
    return mitRegelwert;
  });
}

/** Bequemer Einstieg für verbindliche Branchen-Modulprüfung (z. B. automatische Vorschlagssperre). */
export function verbindlicheBranchenBefunde(m0, da, d, opt) {
  return branchenBefunde(m0, da, d, { ...opt, verbindlich: true });
}

/**
 * Additives Qualifikations-Ranking für die Nachbesetzung (`ersatzVorschlaege`, P0-C):
 * bewertet Pflegequalifikationen (`pflegeNiveaus`), Maschinenqualifikationen (`kompetenzen`),
 * Posten (`postenPlan`/`objekte`) und Funktionsbereiche (`funktionsPlan`/`funktionsbereiche`).
 * Liefert `{ punkte: number, gruende: string[] }` ohne bestehende Sperrregeln zu verändern.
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
