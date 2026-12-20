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
