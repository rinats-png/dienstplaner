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
import { addDays, dauerAm, kompetenzStand, ruhezeitAusgenommen } from "./regelwerk.mjs";
import { ohneZeiten } from "./schutzpruefung.mjs";
import { anlagenBefunde, anlagenBedarf, anlagenIndex } from "./modul-anlagen.mjs";
import { maschinenqualBefunde, maschinenqualIndex } from "./modul-maschinenqual.mjs";
import { geteilterdienstBefunde } from "./modul-geteilterdienst.mjs";
import { postenBefunde } from "./modul-posten.mjs";
import { bereichsplanBefunde } from "./modul-bereichsplan.mjs";
import { funktionsBefunde } from "./modul-funktionsdienst.mjs";
import { pflegequalBefunde, pflegequalIndex } from "./modul-pflegequal.mjs";
import { rotationBefunde } from "./modul-rotation.mjs";
import { bereitschaftIndex, bereitschaftWochenBefunde, bereitschaftRuheBefunde } from "./modul-bereitschaftsdienst.mjs";

const istObjekt = (x) => !!x && typeof x === "object" && !Array.isArray(x);

/** Prüft, ob genau dieses Branchenmodul im Betrieb aktiv und verbindlich geschaltet ist. */
const modulVerbindlich = (m, id, module = BRANCHENMODULE) => {
  const bm = m && m.einstellungen && m.einstellungen.branchenmodule;
  return istObjekt(bm) && istObjekt(bm[id]) && bm[id].verbindlich === true && modulAktiv(m, id, module);
};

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
 * @param {{ personenImDienst: (d: string, daId: any) => any[], personenImDienstBasis?: (d: string, daId: any) => any[], nachtraege?: (m: any) => any, person?: any, dienstAm?: (p: any, d: string) => any, qualGueltig?: (m: any, p: any, qid: string, heute: string) => boolean, einheitAm?: (p: any, d: string) => any, heute?: string, module?: readonly any[], verbindlich?: boolean, vorab?: any }} o
 */
export function branchenBefunde(m0, da, d, { personenImDienst, personenImDienstBasis, nachtraege, person, dienstAm, qualGueltig, einheitAm, heute, module = BRANCHENMODULE, verbindlich = false, vorab = null }) {
  if (!m0 || !da || typeof personenImDienst !== "function") return [];
  /* W86 (Opus-Befund 1): Die Befunde rechnen mit dem Wert, den die Anzeige zeigt — wirkende Nachträge nach Art. 16
     (modul-berichtigung.mjs), nur mit CENTRIC_BERICHTIGUNG_NACHTRAG (wie bestandFuerRolle). W93: Der Schalter wird am Rand
     gelesen und kommt als Wert (`nachtraege`, etwa berichtigungenWirken) — diese Datei liegt in der Engine-Kette und importiert
     weder schalter.mjs noch modul-berichtigung.mjs (Importzyklus, Umgebung des Fadens). Ohne `nachtraege` dasselbe Objekt;
     in der Sicht der Oberfläche sind sie schon angewandt. */
  const m = typeof nachtraege === "function" ? nachtraege(m0) : m0;
  let aktiv;
  if (vorab && vorab.aktivByM && module === BRANCHENMODULE) {
    aktiv = vorab.aktivByM.get(m);
    if (!aktiv) {
      aktiv = {
        anlagenAn: modulAktiv(m, "anlagen", module),
        maschinenAn: modulAktiv(m, "maschinenqual", module),
        bereichsAn: modulAktiv(m, "bereichsplan", module),
        postenAn: modulAktiv(m, "posten", module),
        funktionAn: modulAktiv(m, "funktionsdienst", module),
        pflegeAn: modulAktiv(m, "pflegequal", module),
        bdAn: modulAktiv(m, "bereitschaftsdienst", module),
        hatVerbindlich: hatVerbindlicheModulregeln(m, module),
      };
      vorab.aktivByM.set(m, aktiv);
    }
  } else {
    aktiv = {
      anlagenAn: modulAktiv(m, "anlagen", module),
      maschinenAn: modulAktiv(m, "maschinenqual", module),
      bereichsAn: modulAktiv(m, "bereichsplan", module),
      postenAn: modulAktiv(m, "posten", module),
      funktionAn: modulAktiv(m, "funktionsdienst", module),
      pflegeAn: modulAktiv(m, "pflegequal", module),
      bdAn: modulAktiv(m, "bereitschaftsdienst", module),
      hatVerbindlich: hatVerbindlicheModulregeln(m, module),
    };
  }
  const { anlagenAn, maschinenAn, bereichsAn, postenAn, funktionAn, pflegeAn, bdAn } = aktiv;
  let anlagenIdx = null;
  let anlagenNoetig = false;
  if (anlagenAn) {
    if (vorab && vorab.anlagenIdxByM) {
      anlagenIdx = vorab.anlagenIdxByM.get(m);
      if (!anlagenIdx) { anlagenIdx = anlagenIndex(m); vorab.anlagenIdxByM.set(m, anlagenIdx); }
    } else {
      anlagenIdx = anlagenIndex(m);
    }
    if (vorab && vorab.anlagenBedarfByMD) {
      let byD = vorab.anlagenBedarfByMD.get(m);
      if (!byD) { byD = new Map(); vorab.anlagenBedarfByMD.set(m, byD); }
      const bk = `${d}|${da.id}`;
      let hit = byD.get(bk);
      if (hit === undefined) { hit = anlagenBedarf(m, d, da.id, anlagenIdx).summe > 0; byD.set(bk, hit); }
      anlagenNoetig = hit;
    } else {
      anlagenNoetig = anlagenBedarf(m, d, da.id, anlagenIdx).summe > 0;
    }
  }
  let maschinenIdx = null;
  let maschinenNoetig = false;
  if (maschinenAn) {
    if (vorab && vorab.maschinenIdxByM) {
      maschinenIdx = vorab.maschinenIdxByM.get(m);
      if (!maschinenIdx) { maschinenIdx = maschinenqualIndex(m); vorab.maschinenIdxByM.set(m, maschinenIdx); }
    } else {
      maschinenIdx = maschinenqualIndex(m);
    }
    maschinenNoetig = maschinenIdx.anlagen.length > 0;
  }
  const pflegeBrauchtVoll = typeof qualGueltig === "function" && pflegeAn && typeof personenImDienstBasis !== "function";
  const brauchtBesetzung = anlagenNoetig || maschinenNoetig || (typeof einheitAm === "function" && bereichsAn)
    || (typeof qualGueltig === "function" && (postenAn || funktionAn)) || pflegeBrauchtVoll;
  const personen = brauchtBesetzung ? (personenImDienst(d, da.id) || []).filter((p) => p && typeof p === "object") : [];
  const auswerten = (r, kontext) => pruefeRegel(r, kontext);
  const tag = heute || d;

  const bereitschaft = [];
  if (person && person.id !== undefined && bdAn) {
    let bIndex = null;
    if (vorab && vorab.bdIndexByM) {
      bIndex = vorab.bdIndexByM.get(m);
      if (!bIndex) { bIndex = bereitschaftIndex(m); vorab.bdIndexByM.set(m, bIndex); }
    } else {
      bIndex = bereitschaftIndex(m);
    }
    const pid = String(person.id);
    if (bIndex.nachPerson.has(pid)) {
      const daById = typeof dienstAm === "function"
        ? new Map((Array.isArray(m.dienstarten) ? m.dienstarten : []).filter(Boolean).map((x) => [x.id, x]))
        : null;
      const regTag = daById
        ? (_pid, tag) => {
          const xx = tag === d ? da : (() => { const sid = dienstAm(person, tag); return sid ? daById.get(sid) : null; })();
          return xx && !ohneZeiten(xx) && !ruhezeitAusgenommen(xx) ? Math.max(0, Math.round(dauerAm(tag, xx) * 60)) : 0;
        }
        : undefined;
      const regWoche = regTag
        ? (_pid, mo) => { let s = 0; for (let k = 0; k < 7; k++) s += regTag(_pid, addDays(mo, k)); return s; }
        : undefined;
      for (const w of bereitschaftWochenBefunde(m, { personId: pid, von: d, bis: d, regulaerMinuten: regWoche, regulaerTagMinuten: regTag, index: bIndex, module })) {
        if (w.zustand === "verletzt" && w.befund) bereitschaft.push({ ...w.befund, offen: false });
      }
      if (!ruhezeitAusgenommen(da) && !ohneZeiten(da) && typeof da.start === "string") {
        for (const r of bereitschaftRuheBefunde(m, { personId: pid, von: d, bis: d, dienstStart: (t) => (t === d ? da.start : null), index: bIndex, module })) {
          bereitschaft.push({
            stufe: "hinweis",
            art: "branche",
            regel: "branche",
            modul: "bereitschaftsdienst",
            regelId: "BEREITSCHAFT-RUHE-01",
            offen: false,
            text: r.text || `Ruhezeit nach Bereitschafts-Inanspruchnahme am ${r.tag} unterschritten`,
            quelle: "Bereitschaftsdienst (Ruhezeit nach Inanspruchnahme)",
          });
        }
      }
    }
  }

  let pflegeIdx = null;
  if (typeof qualGueltig === "function" && pflegeAn && vorab && vorab.pflegeIdxByM) {
    pflegeIdx = vorab.pflegeIdxByM.get(m);
    if (!pflegeIdx) { pflegeIdx = pflegequalIndex(m); vorab.pflegeIdxByM.set(m, pflegeIdx); }
  }
  let rotationList = null;
  if (person && person.id !== undefined && typeof d === "string" && d) {
    if (vorab && vorab.rotationByM && module === BRANCHENMODULE) {
      let byKey = vorab.rotationByM.get(m);
      if (!byKey) { byKey = new Map(); vorab.rotationByM.set(m, byKey); }
      const rk = `${person.id}|${d}`;
      rotationList = byKey.get(rk);
      if (!rotationList) { rotationList = rotationBefunde(m, { module, personId: person.id, tag: d }); byKey.set(rk, rotationList); }
    } else {
      rotationList = rotationBefunde(m, { module, personId: person.id, tag: d });
    }
  }

  let pflegePersonen = personen;
  if (typeof qualGueltig === "function" && pflegeAn && typeof personenImDienstBasis === "function") {
    pflegePersonen = personenImDienstBasis(d, da.id) || [];
  }
  const basisBefunde = [
    ...(anlagenNoetig ? anlagenBefunde(m, d, da.id, personen.map((p) => ({ id: p.id, merkmale: [] })), { auswerten, module, index: anlagenIdx }) : []),
    ...(maschinenNoetig ? maschinenqualBefunde(m, d, da.id, personen, { auswerten, stand: kompetenzStand, module, index: maschinenIdx }) : []),
    ...geteilterdienstBefunde(m, da, d, { person, dienstAm, auswerten, module }),
    ...(typeof einheitAm === "function" && bereichsAn ? bereichsplanBefunde(m, da, d, person, personen, { auswerten, einheitAm, module }) : []),
    ...(typeof qualGueltig === "function" && postenAn ? postenBefunde(m, da, d, person, personen, { auswerten, qualGueltig, heute: tag, module }) : []),
    /* WP-19.8 (F2 a): Besetzung und Qualifikation im Funktionsbereich der Person — Hinweis, sperrt nie; ohne Einteilung der Person nichts. */
    ...(typeof qualGueltig === "function" && funktionAn ? funktionsBefunde(m, da, d, person, personen, { auswerten, qualGueltig, heute: tag, module }) : []),
    /* W21-P (Q3 b): Besetzung nach Qualifikationsniveau gegen die Mindestwerte des Betriebs — leer (0) = keine Prüfung, nur Hinweis. */
    ...(typeof qualGueltig === "function" && pflegeAn ? pflegequalBefunde(m, da, d, person, pflegePersonen, { auswerten, qualGueltig, heute: tag, module, index: pflegeIdx }) : []),
    ...bereitschaft,
    ...(rotationList || []),
  ];

  /* Betriebliche Regelwerte (WP-19.0, G4) heben Hinweise auf „Achtung“. Bei verbindlichen Modulregeln
     (`verbindlich: true` oder `einstellungen.branchenmodule[modul].verbindlich === true`) werden nachgewiesene
     Verletzungen (`!b.offen`) ebenfalls auf „achtung“ gehoben (nie „recht“, nie Sperre — G5). */
  return basisBefunde.map((b) => {
    const mitRegelwert = regelwertAnwenden(m, b, d);
    const modulHart = verbindlich === true || (!!mitRegelwert && typeof mitRegelwert.modul === "string" && modulVerbindlich(m, mitRegelwert.modul, module));
    if (modulHart && mitRegelwert && !mitRegelwert.offen && mitRegelwert.art === "branche" && mitRegelwert.stufe === "hinweis") {
      return { ...mitRegelwert, stufe: "achtung" };
    }
    return mitRegelwert;
  });
}

/** Bequemer Einstieg für verbindliche Branchen-Modulprüfung (z. B. automatische Vorschlagssperre). */
export function verbindlicheBranchenBefunde(m0, da, d, opt) {
  return branchenBefunde(m0, da, d, { ...opt, verbindlich: true });
}

export { modulQualScore } from "./modul-qualscore.mjs";
