// Messung der Planqualität des Planvorschlags an synthetischen Betrieben (Sicherheit, Pflege, Klinik). Rein lokal, erfundene Daten,
// kein Netzwerk, keine Ablage, keine Schalter geändert (Freigabe je Aufruf). Misst nur die Engine, nicht den Server.
//
// Aufruf: node werkzeug/messung-planqualitaet.mjs [--json]
//
// Je Betrieb zwei Lagen: „folge“ (Schichtfolge der Vorlage, Lücken durch Abwesenheiten) und „frei“ (ohne Schichtfolge: der Monat ist leer).
// Je Lage zwei Läufe: „fest“ (Höchstzahl je Person pauschal, der Stand vor der Soll-orientierten Höchstzahl) und „soll“
// (Option sollOrientiert, der Weg „Planvorschlag“ des Servers). Kennzahlen:
//   fehlt        fehlende Besetzungen (Summe über Tag × Dienst), vorher = Bestand ohne Vorschlag
//   qual         Stellen (Tag × Dienst), an denen eine verlangte Qualifikation fehlt
//   leer         Stellen mit Bedarf und ohne jede Person
//   max          größte Lücke einer einzelnen Stelle
//   ueber        Besetzungen über dem Bedarf (darf durch den Vorschlag nicht ohne Nutzen wachsen)
//   ueberSollH   Stunden, die der Vorschlag Personen über ihr Monatssoll hinaus gibt (Summe), tzUeberH: davon bei Teilzeit
//   gruende      offene Stellen nach Grund bzw. Ursache
//   kapazitaet   (Lauf „soll“) fehlende Besetzungen im Bestand gegen die Dienste, die Monatssoll (bisSoll) und Mehrarbeit (hoechstens) aller
//                Personen im Schichtdienst zulassen; fehlt nachher kann nie unter fehltVorher − hoechstens liegen
// Stand nach dem gezielten Umbesetzen (planer.mjs, Kopf), Lauf „soll“, fehlende Besetzungen vorher → nachher: Sicherheit ohne Schichtfolge
// 6 → 4, Pflege mit Schichtfolge 100 → 98, Klinik mit Schichtfolge 140 → 137 (Stellen ohne Qualifikation 8 → 7), Klinik ohne Schichtfolge
// Stellen ohne Qualifikation 2 → 0. Ohne Schichtfolge ist damit überall die Grenze der Kapazität erreicht (Pflege 766 − 668 = 98,
// Klinik 963 − 834 = 129, Sicherheit 445 − 441 = 4): mehr geht nur mit mehr Personal oder mehr zugelassener Mehrarbeit.
// Stand 17.12.2026 (Monatssoll nach Schichtmodell, monatssoll.mjs; Mehrarbeit je Betrieb, planer-mehrarbeit.mjs — ohne Einstellung 3 wie
// zuvor): Lauf „soll“ mit Schichtfolge Sicherheit 86 → 0, Pflege 178 → 98, Klinik 224 → 136 (vorher 137); ohne Schichtfolge unverändert.
// Lauf „umsetzen“ (Lage „folge“; planer-umsetzen.mjs, nur Vorschlag): Umsetzungen vom überbesetzten in den unterbesetzten Dienst
// desselben Tags im Bestand — Zahl, fehlende und überzählige Besetzungen vorher → mit allen Umsetzungen, und was der Lauf „soll“ danach
// noch offen lässt: Pflege 14 Umsetzungen (fehlt 178 → 164, über Bedarf 23 → 9; danach Lauf „soll“ 84 statt 98 offen), Klinik 27
// (224 → 197, 41 → 14; danach 109 statt 136), Sicherheit 4 (86 → 82, 4 → 0; danach 4 statt 0 offen — eine Umsetzung bewertet nur die
// Besetzung ihres Tags, nicht den späteren Planvorschlag; deshalb entscheidet die Planung je Zeile).
// Lage „gross“ (nur Lauf „soll“): der Klinikbetrieb ohne Schichtfolge mit doppelter und dreifacher Größe (Personen und Bedarf). Zeigt, wie
// weit ein Lauf mit den beiden Budgets kommt (Aufwand in Personenprüfungen, Planbefunde in Personentagen): gesetzte Einteilungen, Stellen
// mit Grund „aufwand“, Verbrauch beider Budgets. Vergleichswerte vor den Zwischenergebnissen (inkrementelle Rechnung, planer.mjs Kopf):
// einfache Größe 834 gesetzt (Planbefunde zu neun Zehnteln verbraucht), doppelte 928 (93 Stellen „aufwand“), dreifache 975 (93 Stellen „aufwand“).
// Dazu der Ausfall-Vorschlag auf dem Plan nach dem Lauf „soll“ (Lage „folge“): für jede dritte Einteilung einer Woche fällt die Person
// gedacht aus; gezählt werden die am Ausfalltag zulässigen Kandidaten und davon jene, die an Folgetagen eine Regel verletzten
// (Dienste in Folge, Nachtfolge, freie Sonntage, Ersatzruhe) — diese führt der Ausfall-Vorschlag seit der Folgeprüfung nicht mehr als „direkt“.
import { baueMandant } from "../src/lib/fachlogik.js";
import { planeVorschlag, zufallAus } from "../server/lib/engine/planer.mjs";
import { umsetzungenVorschlagen } from "../server/lib/engine/planer-umsetzen.mjs";
import { besetzung, personTag, sollStunden, istStunden } from "../server/lib/engine/plan.mjs";
import { ersatzKandidaten } from "../server/lib/engine/ersatzfakten.mjs";
import { folgeHinderung } from "../server/lib/intelligence/funktionen/ausfallvorschlag.mjs";
import { mitTagesdatum } from "../server/lib/engine/zeit.mjs";
import { addDays, dim_, pad } from "../server/lib/regelwerk.mjs";
import { dauer } from "../server/lib/schutzpruefung.mjs";

export const MESS_YM = "2027-01";
export const MESS_HEUTE = "2026-12-17";
const T0 = "2026-11-28T10:00:00.000Z";
const FREI = { betrieb: { an: true, am: T0, vonRolle: "leitung" }, betriebsratFrage: { antwort: "nein", am: T0, vonRolle: "leitung" }, planerSchalter: { an: true, am: T0, vonRolle: "leitung" } };
const tageVon = (ym) => { const [y, mo] = ym.split("-").map(Number); return Array.from({ length: dim_(y, mo - 1) }, (_, i) => `${ym}-${pad(i + 1)}`); };

const grund = { land: "HE", tarif: "pro", status: "aktiv", seit: "2025-01-01", kontakt: "leitung@example.org", anschrift: "", domain: "example.org", posten: null };
/** Drei erfundene Betriebe nach dem Muster der Demo-Vorlage (baueMandant): Einheiten mit Schichtfolge, Springerpool, Qualifikationen,
    Teilzeit, Mindestbesetzung und Mindestqualifikation je Dienstart. */
export const MESS_BETRIEBE = Object.freeze({
  sicherheit: { ...grund, name: "Synthetik Sicherheit", branche: "sicherheit", einheitLabel: "Schichtgruppe", vorlage: "v5", wochenstunden: 40, groesse: 5, ort: "Objekt", pool: 3, pakete: ["sicherheit"],
    qualifikationen: [["Sachkunde §34a", "SK", null, true, true, true], ["Schichtleitung", "SL", null, false], ["Erste Hilfe", "EH", 24, true]],
    mindest: { F: { mo_do: 5, fr: 5, sa: 4, so: 4 }, S: { mo_do: 5, fr: 5, sa: 4, so: 4 }, N: { mo_do: 5, fr: 5, sa: 5, so: 5 } },
    mindestQual: { F: { q1: 3, q2: 1 }, S: { q1: 3, q2: 1 }, N: { q1: 3, q2: 1 } } },
  pflege: { ...grund, name: "Synthetik Pflege", branche: "pflege", einheitLabel: "Wohnbereich", vorlage: "v4", wochenstunden: 38.5, groesse: 8, ort: "Haus", pool: 3, pakete: ["pflege"],
    qualifikationen: [["Pflegefachkraft", "PFK", null, true, true, false], ["Wohnbereichsleitung", "WBL", null, false], ["Betreuungskraft §43b", "BK", null, true]],
    mindest: { F: { mo_do: 10, fr: 10, sa: 8, so: 8 }, S: { mo_do: 10, fr: 10, sa: 8, so: 8 }, N: { mo_do: 6, fr: 6, sa: 6, so: 6 } },
    mindestQual: { F: { q1: 5 }, S: { q1: 5 }, N: { q1: 3 } } },
  klinik: { ...grund, name: "Synthetik Klinik", branche: "klinik", einheitLabel: "Station", vorlage: "v4", wochenstunden: 38.5, groesse: 10, ort: "Station", pool: 4, pakete: ["klinik"],
    qualifikationen: [["Pflegefachkraft", "PFK", null, true, true, false], ["Stationsleitung", "STL", null, false], ["Praxisanleitung", "PA", null, true]],
    mindest: { F: { mo_do: 13, fr: 13, sa: 10, so: 10 }, S: { mo_do: 13, fr: 13, sa: 10, so: 10 }, N: { mo_do: 7, fr: 7, sa: 7, so: 7 } },
    mindestQual: { F: { q1: 7, q2: 1 }, S: { q1: 7, q2: 1 }, N: { q1: 4 } } },
});

/**
 * Synthetischer Betrieb: Personen und Schichtfolge aus der Demo-Vorlage, dazu feste Kennungen, Abwesenheiten im Messmonat (Urlaub bei
 * etwa jeder fünften, Krankheit bei etwa jeder siebten Person im Schichtdienst; eigener Zufallsgenerator mit festem Startwert) und der
 * freigegebene Planer. `frei`: ohne Schichtfolge (alle Tage der Folge frei).
 * `faktor`: Vielfaches der Größe (Personen je Einheit, Springer, Bedarf und verlangte Qualifikationen).
 * @param {keyof typeof MESS_BETRIEBE} art @param {{ frei?: boolean, startwert?: number, ym?: string, faktor?: number }} [o]
 */
export function synthetischerBetrieb(art, { frei = false, startwert = 7, ym = MESS_YM, faktor = 1 } = {}) {
  const b = MESS_BETRIEBE[art];
  const mal = (o) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, Object.fromEntries(Object.entries(v).map(([a, n]) => [a, Math.round(n * faktor)]))]));
  const def = faktor === 1 ? b : { ...b, groesse: Math.round(b.groesse * faktor), pool: Math.round(b.pool * faktor), mindest: mal(b.mindest), mindestQual: mal(b.mindestQual) };
  const m = mitTagesdatum(MESS_HEUTE, () => baueMandant(def, startwert));
  const r = zufallAus(startwert * 101);
  m.personen.forEach((p, i) => { p.id = `sp-${String(i).padStart(3, "0")}`; });
  m.abwesenheiten = []; m.abweichungen = {}; m.einspruenge = [];
  m.personen.filter((p) => p.imSchichtdienst !== false).forEach((p, i) => {
    const x = r();
    if (x < 0.22) { const von = addDays(`${ym}-01`, Math.floor(r() * 24) - 2); m.abwesenheiten.push({ id: `a-u${i}`, personId: p.id, art: "urlaub", von, bis: addDays(von, 6 + Math.floor(r() * 7)), notiz: "" }); }
    else if (x < 0.36) { const von = addDays(`${ym}-01`, Math.floor(r() * 28)); m.abwesenheiten.push({ id: `a-k${i}`, personId: p.id, art: "krank", von, bis: addDays(von, 1 + Math.floor(r() * 5)), notiz: "" }); }
  });
  if (frei) m.zyklus = { ...m.zyklus, tage: m.zyklus.tage.map(() => "-") };
  m.einstellungen = { ...m.einstellungen, kiSteuerung: structuredClone(FREI) };
  return m;
}

/** Kennzahlen der Besetzung eines Monats (Kopf). `abweichungen`: der Plan mit dem Vorschlag; ohne: der Bestand. */
export function besetzungKennzahlen(m, ym, abweichungen) {
  const s = abweichungen ? { ...m, abweichungen } : m;
  const z = { bedarf: 0, fehlt: 0, qual: 0, stellen: 0, leer: 0, max: 0, ueber: 0 };
  for (const d of tageVon(ym)) for (const x of Object.values(besetzung(s, d))) {
    z.bedarf += x.soll; z.fehlt += Math.max(0, -x.diff); z.ueber += Math.max(0, x.diff); z.max = Math.max(z.max, -x.diff);
    if (x.qualFehlt) z.qual++;
    if (x.diff < 0 || x.qualFehlt) z.stellen++;
    if (x.soll > 0 && x.anzahl === 0) z.leer++;
  }
  return z;
}

/** Stunden über dem Monatssoll, die der Vorschlag verursacht (je Person: geplante und gutgeschriebene Stunden mit dem Vorschlag über dem Soll,
    höchstens die Stunden der eigenen Einteilungen). */
export function ueberSollStunden(m, ym, ergebnis) {
  const s = { ...m, abweichungen: ergebnis.abweichungen };
  let alle = 0, teilzeit = 0;
  for (const p of m.personen) {
    const eigene = ergebnis.gesetzt.filter((g) => g.personId === p.id).reduce((a, g) => a + dauer(m.dienstarten.find((x) => x.id === g.dienstId)), 0);
    if (!eigene) continue;
    const soll = sollStunden(s, p, ym), ist = /** @type {any} */ (istStunden(s, p, ym)).gesamt;
    if (typeof soll !== "number" || typeof ist !== "number") continue;
    const ueber = Math.max(0, Math.min(eigene, ist - soll));
    alle += ueber;
    if (p.teilzeit && p.teilzeit.aktiv) teilzeit += ueber;
  }
  return { alle: Math.round(alle), teilzeit: Math.round(teilzeit) };
}

/** Ein Lauf des Planers mit Kennzahlen. */
export function planqualitaet(m, ym, optionen = {}) {
  return mitTagesdatum(MESS_HEUTE, () => {
    const vorher = besetzungKennzahlen(m, ym);
    const t0 = performance.now();
    const r = planeVorschlag(m, ym, { freigabe: true, ...optionen });
    const ms = Math.round(performance.now() - t0);
    const gruende = {};
    for (const o of r.offen) { const k = o.grund || o.ursache || "-"; gruende[k] = (gruende[k] || 0) + 1; }
    const nachher = r.status === "ok" ? besetzungKennzahlen(m, ym, r.abweichungen) : null;
    const us = r.status === "ok" ? ueberSollStunden(m, ym, r) : null;
    return { status: r.status, vorher, nachher, gesetzt: r.gesetzt.length, gruende, kapazitaet: r.kapazitaet || null, ueberSollH: us && us.alle, tzUeberH: us && us.teilzeit, ms,
      aufwand: r.aufwand ? { verbraucht: r.aufwand.verbraucht, grenze: r.aufwand.grenze, ausgeschoepft: r.aufwand.ausgeschoepft,
        ...(r.aufwand.planbefund ? { planbefund: { verbraucht: r.aufwand.planbefund.verbraucht, grenze: r.aufwand.planbefund.grenze, ausgeschoepft: r.aufwand.planbefund.ausgeschoepft } } : {}) } : null, ergebnis: r };
  });
}

/** Ausfall-Vorschlag auf einem Plan (Kopf): Kandidaten am Ausfalltag und davon mit Folgeverstoß. */
export function ausfallKennzahlen(m, ym, abweichungen, { von = 11, bis = 17, jede = 3 } = {}) {
  return mitTagesdatum(MESS_HEUTE, () => {
    const s = { ...m, abweichungen };
    const z = { ausfaelle: 0, mitDirektemKandidaten: 0, zulaessigAmTag: 0, davonFolgeverstoss: 0, ohneKandidatNachFolgepruefung: 0 };
    let nr = 0;
    for (let i = von; i <= bis; i++) {
      const d = `${ym}-${pad(i)}`;
      for (const p of s.personen) {
        const id = personTag(s, p, d).dienstId;
        const da = id ? s.dienstarten.find((x) => x.id === id) : null;
        if (!da || da.posten || da.rufbereitschaft || nr++ % jede) continue;
        const gedacht = { ...s, abwesenheiten: [...s.abwesenheiten, { id: "gedacht", personId: p.id, art: "abwesend", von: d, bis: d }] };
        const direkt = ersatzKandidaten(gedacht, d, da.id).direkt;
        const verstoss = direkt.filter((c) => folgeHinderung(gedacht, gedacht.personen.find((x) => String(x.id) === c.personId), d, da)).length;
        z.ausfaelle++; z.zulaessigAmTag += direkt.length; z.davonFolgeverstoss += verstoss;
        if (direkt.length > verstoss) z.mitDirektemKandidaten++;
        if (direkt.length && direkt.length === verstoss) z.ohneKandidatNachFolgepruefung++;
      }
    }
    return z;
  });
}

const istHauptmodul = process.argv[1] && import.meta.url.endsWith(process.argv[1].replace(/\\/g, "/").split("/").pop());
if (istHauptmodul) {
  const json = process.argv.includes("--json");
  const zeilen = [];
  for (const art of Object.keys(MESS_BETRIEBE)) for (const frei of [false, true]) {
    let planSoll = null, betrieb = null;
    for (const lauf of ["fest", "soll"]) {
      const m = synthetischerBetrieb(/** @type {any} */ (art), { frei });
      const q = planqualitaet(m, MESS_YM, lauf === "soll" ? { sollOrientiert: true } : {});
      if (lauf === "soll") { planSoll = q.ergebnis; betrieb = m; }
      const { ergebnis: _e, ...rest } = q; // eslint-disable-line no-unused-vars
      zeilen.push({ betrieb: art, lage: frei ? "frei" : "folge", lauf, personen: m.personen.length, ...rest });
    }
    if (!frei && planSoll && planSoll.status === "ok") zeilen.push({ betrieb: art, lage: "folge", lauf: "ausfall", ...ausfallKennzahlen(betrieb, MESS_YM, planSoll.abweichungen) });
    if (!frei) {
      /* Umsetzungen im Bestand (nur Vorschlag) und der Lauf „soll“ auf dem Stand mit allen Umsetzungen. */
      const m = synthetischerBetrieb(/** @type {any} */ (art), {});
      const u = umsetzungenVorschlagen(m, MESS_YM, { heute: MESS_HEUTE });
      const mitU = { ...m, abweichungen: { ...m.abweichungen } };
      for (const v of u.vorschlaege) mitU.abweichungen[`${v.personId}|${v.datum}`] = v.nachDienstId;
      const q = planqualitaet(mitU, MESS_YM, { sollOrientiert: true });
      zeilen.push({ betrieb: art, lage: "folge", lauf: "umsetzen", umsetzungen: u.vorschlaege.length, fehltVorher: u.fehltVorher, fehltNachher: u.fehltNachher, ueberVorher: u.ueberVorher, ueberNachher: u.ueberNachher,
        unvollstaendig: u.unvollstaendig, danachSoll: q.nachher ? { fehlt: q.nachher.fehlt, qual: q.nachher.qual, ueber: q.nachher.ueber, gesetzt: q.gesetzt } : null });
    }
  }
  for (const faktor of [1, 2, 3]) {
    const m = synthetischerBetrieb("klinik", { frei: true, faktor });
    const { ergebnis: _e, ...rest } = planqualitaet(m, MESS_YM, { sollOrientiert: true }); // eslint-disable-line no-unused-vars
    zeilen.push({ betrieb: "klinik", lage: "gross", lauf: `x${faktor}`, personen: m.personen.length, ...rest });
  }
  if (json) console.log(JSON.stringify(zeilen, null, 1));
  else for (const z of zeilen) {
    if (z.lauf === "ausfall") { console.log(`${z.betrieb.padEnd(10)} folge ausfall | Ausfälle ${z.ausfaelle}, mit direktem Kandidaten ${z.mitDirektemKandidaten}, am Tag zulässig ${z.zulaessigAmTag}, davon Folgeverstoß ${z.davonFolgeverstoss}, nur Kandidaten mit Folgeverstoß ${z.ohneKandidatNachFolgepruefung}`); continue; }
    if (z.lauf === "umsetzen") { console.log(`${z.betrieb.padEnd(10)} folge umsetzen | Umsetzungen ${z.umsetzungen}${z.unvollstaendig ? " (unvollständig)" : ""} | fehlt ${z.fehltVorher} -> ${z.fehltNachher} | ueber ${z.ueberVorher} -> ${z.ueberNachher} | danach Lauf soll: fehlt ${z.danachSoll ? z.danachSoll.fehlt : "-"}, qual ${z.danachSoll ? z.danachSoll.qual : "-"}, ueber ${z.danachSoll ? z.danachSoll.ueber : "-"}, gesetzt ${z.danachSoll ? z.danachSoll.gesetzt : "-"}`); continue; }
    const n = z.nachher;
    if (z.lage === "gross") { const a = z.aufwand || {}, pb = a.planbefund || {}; console.log(`${z.betrieb.padEnd(10)} gross ${z.lauf}   | Personen im Betrieb ${z.personen} | Bedarf ${z.vorher.bedarf}, fehlt ${z.vorher.fehlt} -> ${n ? n.fehlt : "-"} | gesetzt ${z.gesetzt} | Stellen mit Grund aufwand ${z.gruende.aufwand || 0} | Aufwand ${a.verbraucht}/${a.grenze} | Planbefunde ${pb.verbraucht}/${pb.grenze} | ${z.ms} ms`); continue; }
    console.log(`${z.betrieb.padEnd(10)} ${z.lage.padEnd(5)} ${z.lauf} | Bedarf ${z.vorher.bedarf}, fehlt ${z.vorher.fehlt} -> ${n ? n.fehlt : "-"} | qual ${z.vorher.qual} -> ${n ? n.qual : "-"} | leer ${z.vorher.leer} -> ${n ? n.leer : "-"} | max ${n ? n.max : "-"} | ueber ${z.vorher.ueber} -> ${n ? n.ueber : "-"} | gesetzt ${z.gesetzt} | ueberSollH ${z.ueberSollH} (Teilzeit ${z.tzUeberH}) | ${z.ms} ms | ${JSON.stringify(z.gruende)}${z.kapazitaet ? ` | Kapazität: fehlt vorher ${z.kapazitaet.fehltVorher}, bis Soll ${z.kapazitaet.bisSoll}, höchstens ${z.kapazitaet.hoechstens}` : ""}`);
  }
}
