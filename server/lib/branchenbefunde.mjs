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
import {
  BRANCHENMODULE, ermittleAktiveTarifRegelgruppen, hatAktivierteBranchenregelwerke,
  modulAktiv, pruefeRegelwert, regelwertAnwenden, regelwertFuer, regelwertMigrieren,
} from "./branchenmodule.mjs";
import { regelGeprueft } from "./regelstatus.mjs";
import { pruefeRegel } from "./regelbaukasten.mjs";
import { addDays, dauerAm, kompetenzStand, ruhezeitAusgenommen } from "./regelwerk.mjs";
import { ohneZeiten } from "./schutzpruefung.mjs";
import { anlagenBefunde, anlagenBedarf, anlagenIndex } from "./modul-anlagen.mjs";
import { maschinenqualBefunde, maschinenqualIndex } from "./modul-maschinenqual.mjs";
import { geteilterdienstBefunde } from "./modul-geteilterdienst.mjs";
import { postenBefunde, postenPlanIndex } from "./modul-posten.mjs";
import { bereichsplanBefunde, bereichsplanIndex } from "./modul-bereichsplan.mjs";
import { funktionsBefunde, funktionsdienstIndex } from "./modul-funktionsdienst.mjs";
import { pflegequalBefunde, pflegequalIndex } from "./modul-pflegequal.mjs";
import { rotationBefunde, rotationUeberschneidungenIndex, rotationWirksam } from "./modul-rotation.mjs";
import { bereitschaftIndex, bereitschaftWochenBefunde, bereitschaftRuheBefunde } from "./modul-bereitschaftsdienst.mjs";
import { tourenplanBefunde, tourenplanIndex } from "./modul-tourenplan.mjs";
import { lagerwellenBefunde, lagerwellenIndex } from "./modul-lagerwellen.mjs";
import { revierkontrolleBefunde, revierkontrolleIndex } from "./modul-revierkontrolle.mjs";
import { wechselschichtBefunde, wechselschichtIndex } from "./modul-wechselschicht.mjs";

const istObjekt = (x) => !!x && typeof x === "object" && !Array.isArray(x);

/**
 * Prüft, ob im Betrieb mindestens eine Regel eines aktiven Branchenmoduls über einen
 * speicherbaren, geprüften Regelwert (`einstellungen.regelwerte`) auf „achtung“ gesetzt ist (G4/G5).
 * @param {any} m Betrieb
 * @param {readonly any[]} [module]
 * @param {string} [tag] Optionaler Stichtag JJJJ-MM-TT für die Gültigkeitsprüfung
 * @returns {boolean}
 */
export function hatVerbindlicheModulregeln(m, module = BRANCHENMODULE, tag = undefined) {
  const rw = m && istObjekt(m.einstellungen) && istObjekt(m.einstellungen.regelwerte) ? m.einstellungen.regelwerte : null;
  if (!rw) return false;
  const aktiveRegeln = new Set();
  for (const mod of Array.isArray(module) ? module : BRANCHENMODULE) {
    if (mod && typeof mod.id === "string" && Array.isArray(mod.regelIds) && modulAktiv(m, mod.id, module)) {
      for (const rid of mod.regelIds) aktiveRegeln.add(rid);
    }
  }
  if (!aktiveRegeln.size) return false;
  for (const [regelId, roh] of Object.entries(rw)) {
    if (!aktiveRegeln.has(regelId)) continue;
    const wert = regelwertMigrieren(roh);
    if (!istObjekt(wert) || wert.stufe !== "achtung") continue;
    if (tag !== undefined) {
      const aktiv = regelwertFuer(m, regelId, tag);
      if (aktiv && aktiv.stufe === "achtung" && regelGeprueft({ ...aktiv, fassung: aktiv.version }, { heute: tag })) {
        return true;
      }
    } else if (!pruefeRegelwert(regelId, wert) && regelGeprueft({ ...wert, fassung: wert.version })) {
      return true;
    }
  }
  return false;
}

/**
 * Aktiv-Zustände der neun in branchenBefunde/Planer ausgewerteten Module für einen Betrieb.
 * @param {any} m Betrieb @param {readonly any[]} [module]
 */
export function modulAktivSatz(m, module = BRANCHENMODULE) {
  return {
    anlagenAn: modulAktiv(m, "anlagen", module),
    maschinenAn: modulAktiv(m, "maschinenqual", module),
    bereichsAn: modulAktiv(m, "bereichsplan", module),
    postenAn: modulAktiv(m, "posten", module),
    funktionAn: modulAktiv(m, "funktionsdienst", module),
    pflegeAn: modulAktiv(m, "pflegequal", module),
    bdAn: modulAktiv(m, "bereitschaftsdienst", module),
    geteiltAn: modulAktiv(m, "geteilterdienst", module),
    rotationAn: modulAktiv(m, "rotation", module),
    tourenAn: modulAktiv(m, "tourenplan", module),
    lagerAn: modulAktiv(m, "lagerwellen", module),
    revierAn: modulAktiv(m, "revierkontrolle", module),
    wechselAn: modulAktiv(m, "wechselschicht", module),
  };
}

/**
 * Prüft, ob für den übergebenen Aktiv-Satz und Dienst kein einziges in `branchenBefunde`
 * ausgewertetes Branchenmodul (inkl. der vier BE-12-Module) greifen kann.
 * Zentrale Quelle für alle Kurzschlüsse (`branchenBefunde`, `einteilungsBefunde`, `hindernisBefunde`).
 * @param {ReturnType<typeof modulAktivSatz> | null | undefined} aktiv
 * @param {any} [da]
 * @returns {boolean}
 */
export function branchenAktivLeer(aktiv, da = null) {
  if (!aktiv) return false;
  return !aktiv.anlagenAn && !aktiv.maschinenAn && !aktiv.bereichsAn && !aktiv.postenAn
    && !aktiv.funktionAn && !aktiv.pflegeAn && !aktiv.bdAn
    && aktiv.geteiltAn === false && aktiv.rotationAn === false && !(da && da.zweiterAbschnitt)
    && !aktiv.tourenAn && !aktiv.lagerAn && !aktiv.revierAn && !aktiv.wechselAn;
}

/**
 * Prüft G10-konform (innerhalb `branchenbefunde.mjs`), ob das Rotationsmodul im
 * Betrieb für den Zeitraum `[startTag, endTag]` wirksame Zuordnungen trägt.
 * @param {any} m
 * @param {string} [startTag]
 * @param {string} [endTag]
 * @returns {boolean}
 */
export function rotationHatAktiveZuordnung(m, startTag, endTag) {
  if (!m || !istObjekt(m.rotationen) || !modulAktiv(m, "rotation")) return false;
  for (const e of Object.values(m.rotationen)) {
    if (!rotationWirksam(e)) continue;
    if (!startTag || !endTag || (e.von <= endTag && (e.bis === undefined || e.bis === null || e.bis >= startTag))) return true;
  }
  return false;
}

/**
 * Rein hinweisgebende Befunde aus betrieblich aktivierten Branchenregelwerken
 * (Teilfreigaben inkl. Auslaufhinweisen und ausgeschlossenen ungeklärten/abgelaufenen
 * Gruppen). Niemals Sperre, niemals in abgeschlossenen Abrechnungsmonaten.
 * @param {any} m
 * @param {string} d JJJJ-MM-TT
 * @param {{ regelwerke?: readonly any[] | null }} [opt]
 */
export function branchenregelwerkBefunde(m, d, { regelwerke = null } = {}) {
  if (!m || !hatAktivierteBranchenregelwerke(m, regelwerke)) return [];
  const tr = ermittleAktiveTarifRegelgruppen(m, d, regelwerke);
  if (!tr.ok || tr.rueckwirkungBlockiert) return [];
  const out = [];
  for (const ag of tr.ausgeschlosseneGruppen) {
    out.push({
      stufe: "hinweis",
      art: "branche",
      regel: "branche",
      modul: "branchenregelwerke",
      regelId: "TARIF-GRUPPE-AUSGESCHLOSSEN-01",
      offen: false,
      sperrt: false,
      text: ag.hinweis,
      quelle: `Branchenregelwerk ${ag.regelwerkId} (${ag.gruppe})`,
    });
  }
  for (const ah of tr.auslaufHinweise) {
    out.push({
      stufe: "hinweis",
      art: "branche",
      regel: "branche",
      modul: "branchenregelwerke",
      regelId: "TARIF-AUSLAUF-01",
      offen: false,
      sperrt: false,
      text: ah.status === "abgelaufen"
        ? `Tarifstand ${ah.pfad} ist zum ${ah.gueltigBis} abgelaufen und wird nicht angewendet.`
        : `Tarifstand ${ah.pfad} läuft in ${ah.tageBisAblauf} Tag(en) ab (${ah.gueltigBis}).`,
      quelle: `Branchenregelwerk ${ah.regelwerkId}`,
    });
  }
  return out;
}

/**
 * Die Befunde aktiver Branchenmodule zu Dienstart `da` am Tag `d`.
 * @param {any} m0 Betrieb
 * @param {any} da Dienstart
 * @param {string} d Tag JJJJ-MM-TT
 * @param {{ personenImDienst: (d: string, daId: any) => any[], personenImDienstBasis?: (d: string, daId: any) => any[], nachtraege?: (m: any) => any, person?: any, dienstAm?: (p: any, d: string) => any, qualGueltig?: (m: any, p: any, qid: string, heute: string) => boolean, einheitAm?: (p: any, d: string) => any, heute?: string, module?: readonly any[], verbindlich?: boolean, vorab?: any, branchenregelwerke?: readonly any[] | null }} o
 */
export function branchenBefunde(m0, da, d, { personenImDienst, personenImDienstBasis, nachtraege, person, dienstAm, qualGueltig, einheitAm, heute, module = BRANCHENMODULE, verbindlich = false, vorab = null, branchenregelwerke = null }) {
  if (!m0 || !da || typeof personenImDienst !== "function") return [];
  /* W86 (Opus-Befund 1): Die Befunde rechnen mit dem Wert, den die Anzeige zeigt — wirkende Nachträge nach Art. 16
     (modul-berichtigung.mjs), nur mit CENTRIC_BERICHTIGUNG_NACHTRAG (wie bestandFuerRolle). W93: Der Schalter wird am Rand
     gelesen und kommt als Wert (`nachtraege`, etwa berichtigungenWirken) — diese Datei liegt in der Engine-Kette und importiert
     weder schalter.mjs noch modul-berichtigung.mjs (Importzyklus, Umgebung des Fadens). Ohne `nachtraege` dasselbe Objekt;
     in der Sicht der Oberfläche sind sie schon angewandt. */
  const m = typeof nachtraege === "function" ? nachtraege(m0) : m0;
  const vorabIndex = (cacheName, bauen) => {
    if (!vorab) return null;
    let byM = vorab[cacheName];
    if (!byM) { byM = new WeakMap(); vorab[cacheName] = byM; }
    let idx = byM.get(m);
    if (!idx) { idx = bauen(); byM.set(m, idx); }
    return idx;
  };
  let aktiv;
  if (vorab) {
    if (module === BRANCHENMODULE) {
      if (!vorab.aktivByM) vorab.aktivByM = new WeakMap();
      aktiv = vorab.aktivByM.get(m);
      if (!aktiv) {
        aktiv = modulAktivSatz(m, module);
        vorab.aktivByM.set(m, aktiv);
      }
    } else {
      let byMod = vorab.aktivByModByM;
      if (!byMod) { byMod = new WeakMap(); vorab.aktivByModByM = byMod; }
      let byM = byMod.get(module);
      if (!byM) { byM = new WeakMap(); byMod.set(module, byM); }
      aktiv = byM.get(m);
      if (!aktiv) {
        aktiv = modulAktivSatz(m, module);
        byM.set(m, aktiv);
      }
    }
  } else {
    aktiv = modulAktivSatz(m, module);
  }
  const {
    anlagenAn, maschinenAn, bereichsAn, postenAn, funktionAn, pflegeAn, bdAn, geteiltAn, rotationAn,
    tourenAn, lagerAn, revierAn, wechselAn,
  } = aktiv;
  const tarifHinweise = branchenregelwerkBefunde(m, d, { regelwerke: branchenregelwerke });
  if (branchenAktivLeer(aktiv, da)) {
    return tarifHinweise;
  }
  let anlagenIdx = null;
  let anlagenNoetig = false;
  if (anlagenAn) {
    anlagenIdx = vorab ? vorabIndex("anlagenIdxByM", () => anlagenIndex(m)) : anlagenIndex(m);
    if (vorab) {
      if (!vorab.anlagenBedarfByMD) vorab.anlagenBedarfByMD = new WeakMap();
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
    maschinenIdx = vorab ? vorabIndex("maschinenIdxByM", () => maschinenqualIndex(m)) : maschinenqualIndex(m);
    maschinenNoetig = maschinenIdx.anlagen.length > 0;
  }
  const pflegeBrauchtVoll = typeof qualGueltig === "function" && pflegeAn && typeof personenImDienstBasis !== "function";
  const brauchtBesetzung = anlagenNoetig || maschinenNoetig || (typeof einheitAm === "function" && bereichsAn)
    || (typeof qualGueltig === "function" && (postenAn || funktionAn)) || pflegeBrauchtVoll;
  let personen = [];
  if (brauchtBesetzung) {
    const rohPersonen = personenImDienst(d, da.id) || [];
    if (vorab && Array.isArray(rohPersonen)) {
      if (!vorab.gefiltertByArr) vorab.gefiltertByArr = new WeakMap();
      let gefiltert = vorab.gefiltertByArr.get(rohPersonen);
      if (!gefiltert) {
        gefiltert = rohPersonen.filter((p) => p && typeof p === "object");
        vorab.gefiltertByArr.set(rohPersonen, gefiltert);
      }
      personen = gefiltert;
    } else {
      personen = rohPersonen.filter((p) => p && typeof p === "object");
    }
  }
  const auswerten = pruefeRegel;
  /* W14-Sister: Qualifikationsabläufe am Einsatztag d prüfen, nicht an heute (wie tourenplan/lagerwellen). */

  let bIndex = null;
  const bereitschaft = [];
  if (person && person.id !== undefined && bdAn) {
    bIndex = vorab ? vorabIndex("bdIndexByM", () => bereitschaftIndex(m)) : bereitschaftIndex(m);
    const pid = String(person.id);
    if (bIndex.nachPerson.has(pid)) {
      const daById = typeof dienstAm === "function"
        ? (vorab
          ? vorabIndex("daByIdByM", () => new Map((Array.isArray(m.dienstarten) ? m.dienstarten : []).filter(Boolean).map((x) => [x.id, x])))
          : new Map((Array.isArray(m.dienstarten) ? m.dienstarten : []).filter(Boolean).map((x) => [x.id, x])))
        : null;
      const tagCache = daById ? new Map() : null;
      const regTag = daById
        ? (_pid, tag) => {
          if (tagCache.has(tag)) return tagCache.get(tag);
          const xx = tag === d ? da : (() => { const sid = dienstAm(person, tag); return sid ? daById.get(sid) : null; })();
          const min = xx && !ohneZeiten(xx) && !ruhezeitAusgenommen(xx) ? Math.max(0, Math.round(dauerAm(tag, xx) * 60)) : 0;
          tagCache.set(tag, min);
          return min;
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
  if (typeof qualGueltig === "function" && pflegeAn && vorab) {
    if (vorab.pflegeIdxByM) {
      pflegeIdx = vorab.pflegeIdxByM.get(m);
      if (!pflegeIdx) { pflegeIdx = pflegequalIndex(m); vorab.pflegeIdxByM.set(m, pflegeIdx); }
    } else {
      pflegeIdx = vorabIndex("pflegeIdxByM", () => pflegequalIndex(m));
    }
  }
  const bereichsIdx = typeof einheitAm === "function" && bereichsAn && vorab ? vorabIndex("bereichsIdxByM", () => bereichsplanIndex(m)) : null;
  const postenIdx = typeof qualGueltig === "function" && postenAn && vorab ? vorabIndex("postenIdxByM", () => postenPlanIndex(m)) : null;
  const funktionsIdx = typeof qualGueltig === "function" && funktionAn && vorab ? vorabIndex("funktionsIdxByM", () => funktionsdienstIndex(m)) : null;

  let rotationList = null;
  if (rotationAn !== false && person && person.id !== undefined && typeof d === "string" && d) {
    const rotUeberIdx = vorab ? vorabIndex("rotationUeberByM", () => rotationUeberschneidungenIndex(m.rotationen)) : null;
    if (vorab) {
      let rotMap;
      if (module === BRANCHENMODULE) {
        if (!vorab.rotationByM) vorab.rotationByM = new WeakMap();
        rotMap = vorab.rotationByM;
      } else {
        if (!vorab.rotationByModByM) vorab.rotationByModByM = new WeakMap();
        rotMap = vorab.rotationByModByM.get(module);
        if (!rotMap) { rotMap = new WeakMap(); vorab.rotationByModByM.set(module, rotMap); }
      }
      let byKey = rotMap.get(m);
      if (!byKey) { byKey = new Map(); rotMap.set(m, byKey); }
      const rk = `${person.id}|${d}`;
      rotationList = byKey.get(rk);
      if (!rotationList) { rotationList = rotationBefunde(m, { module, personId: person.id, tag: d, index: rotUeberIdx }); byKey.set(rk, rotationList); }
    } else {
      rotationList = rotationBefunde(m, { module, personId: person.id, tag: d, index: rotUeberIdx });
    }
  }

  let pflegePersonen = personen;
  if (typeof qualGueltig === "function" && pflegeAn && typeof personenImDienstBasis === "function") {
    pflegePersonen = personenImDienstBasis(d, da.id) || [];
  }
  const tagesModulBefunde = (istAktiv, cacheName, rechnen) => {
    if (!istAktiv || typeof d !== "string" || !d) return [];
    const norm = (liste) => (Array.isArray(liste) ? liste : [])
      .filter((b) => b && typeof b === "object")
      .map((b) => ({ ...b, art: "branche", regel: b.regel || "branche", stufe: "hinweis" }));
    if (vorab) {
      let byM;
      if (module === BRANCHENMODULE) {
        byM = vorab[cacheName];
        if (!byM) { byM = new WeakMap(); vorab[cacheName] = byM; }
      } else {
        const modCacheName = `${cacheName}ByMod`;
        let byMod = vorab[modCacheName];
        if (!byMod) { byMod = new WeakMap(); vorab[modCacheName] = byMod; }
        byM = byMod.get(module);
        if (!byM) { byM = new WeakMap(); byMod.set(module, byM); }
      }
      let byD = byM.get(m);
      if (!byD) { byD = new Map(); byM.set(m, byD); }
      let cached = byD.get(d);
      if (!cached) { cached = norm(rechnen()); byD.set(d, cached); }
      return cached;
    }
    return norm(rechnen());
  };
  const tourenIdx = tourenAn && vorab ? vorabIndex("tourenIdxByM", () => tourenplanIndex(m)) : null;
  const lagerIdx = lagerAn && vorab ? vorabIndex("lagerIdxByM", () => lagerwellenIndex(m)) : null;
  const revierIdx = revierAn && vorab ? vorabIndex("revierIdxByM", () => revierkontrolleIndex(m)) : null;
  const wechselIdx = wechselAn && vorab ? vorabIndex("wechselIdxByM", () => wechselschichtIndex(m)) : null;
  const z3Befunde = [
    ...tagesModulBefunde(tourenAn, "tourenByM", () => tourenplanBefunde(m, d, { module, qualGueltig, index: tourenIdx })),
    ...tagesModulBefunde(lagerAn, "lagerByM", () => lagerwellenBefunde(m, d, { module, qualGueltig, index: lagerIdx })),
    ...tagesModulBefunde(revierAn, "revierByM", () => revierkontrolleBefunde(m, d, { module, qualGueltig, index: revierIdx })),
    ...tagesModulBefunde(wechselAn, "wechselByM", () => wechselschichtBefunde(m, d, { module, index: wechselIdx })),
  ];

  const basisBefunde = [
    ...(anlagenNoetig ? anlagenBefunde(m, d, da.id, personen.map((p) => ({ id: p.id, merkmale: [] })), { auswerten, module, index: anlagenIdx }) : []),
    ...(maschinenNoetig ? maschinenqualBefunde(m, d, da.id, personen, { auswerten, stand: kompetenzStand, module, index: maschinenIdx }) : []),
    ...(geteiltAn !== false || da.zweiterAbschnitt ? geteilterdienstBefunde(m, da, d, { person, dienstAm, auswerten, module }) : []),
    ...(typeof einheitAm === "function" && bereichsAn ? bereichsplanBefunde(m, da, d, person, personen, { auswerten, einheitAm, module, index: bereichsIdx }) : []),
    ...(typeof qualGueltig === "function" && postenAn ? postenBefunde(m, da, d, person, personen, { auswerten, qualGueltig, heute: d, module, index: postenIdx }) : []),
    /* WP-19.8 (F2 a): Besetzung und Qualifikation im Funktionsbereich der Person — Hinweis, sperrt nie; ohne Einteilung der Person nichts. */
    ...(typeof qualGueltig === "function" && funktionAn ? funktionsBefunde(m, da, d, person, personen, { auswerten, qualGueltig, heute: d, module, index: funktionsIdx }) : []),
    /* W21-P (Q3 b): Besetzung nach Qualifikationsniveau gegen die Mindestwerte des Betriebs — leer (0) = keine Prüfung, nur Hinweis. */
    ...(typeof qualGueltig === "function" && pflegeAn ? pflegequalBefunde(m, da, d, person, pflegePersonen, { auswerten, qualGueltig, heute: d || heute, module, index: pflegeIdx }) : []),
    ...bereitschaft,
    ...(rotationList || []),
    ...z3Befunde,
    ...tarifHinweise,
  ];

  /* Betriebliche Regelwerte (WP-19.0, G4) heben Hinweise auf „Achtung“ — nur geprüft, gültig und je Regel
     über `einstellungen.regelwerte[regelId]`. Die Aufrufer-Option `verbindlich: true` hebt nachgewiesene
     Verletzungen (`!b.offen`) ebenfalls auf „achtung“ (nie „recht“, nie Sperre — G5). */
  return basisBefunde.map((b) => {
    const mitRegelwert = regelwertAnwenden(m, b, d);
    if (verbindlich === true && mitRegelwert && !mitRegelwert.offen && mitRegelwert.art === "branche" && mitRegelwert.stufe === "hinweis") {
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
