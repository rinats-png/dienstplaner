/* ==========================================================================
   AUSWERTUNG FÜR DEN BETRIEBSRAT — nur Aggregate (WP-27)

   Der Betriebsrat bekommt keine Ist-Zeiten einzelner Personen (sicht.mjs,
   E1) und das Bestätigungsprotokoll nur als Zählwerte (WP-10). Für die
   Mitbestimmung braucht er dennoch Belastung und Arbeitszeit des Betriebs.
   Diese Auswertung rechnet der Server aus dem vollständigen Bestand und gibt
   nur Summen je Monat und Einheit (und für den ganzen Betrieb) heraus:

     dienste, nachtdienste, sonntagsdienste, langeDienste (über zehn Stunden),
     ruhezeitUnter11 (zwischen zwei Diensten nach Plan), istStunden und
     istErfasst (bestätigte Ist-Zeiten, nur vergangene Tage)

   Dieselben Rechnungen wie anderswo, keine zweite Logik (Nachtrag WP-27b, B5):
     - Ist-Dauer eines Tages: istZeitFuer (server/lib/istdaten.mjs) wie
       Stundenkonto und Lohnausgabe — mit der bei der Korrektur genannten
       Pause (WP-14) und der Zeitumstellung.
     - Bestätigte ungeplante Dienste (WP-13, ungeplanterDienst) zählen im Ist
       und bei den Beitragenden, an einem Abwesenheitstag nicht (wie das Konto).
     - Rufbereitschaft (form „ruf“; seit 2026-11-29 nur die Form, ein Merker
       allein nicht) erkennt rufbereitschaft() der Fachprüfung: kein langer
       Dienst, keine Ruhezeit.
     - Ruhezeit unter 11 h und Dienste über zehn Stunden mit der
       Zeitumstellung (uhrversatz, dauerAm), wie die
       Planprüfung (befunde.mjs); bis 2026-11-29 nach der Uhr.

   Mindestgruppe k: die zentrale Mindestgruppe (kleingruppe.mjs,
   Betreiberentscheidung 2026-11-29: 5, je Betrieb nur erhöhbar; bis dahin
   hier eine eigene Konstante 3). Haben in einer Zeile weniger als k Personen
   Dienst, stehen dort keine Zahlen, nur „<k" — eine kleine Einheit ließe
   sonst auf einzelne Personen schließen. Personen werden nie genannt.

   IST-ZEITEN (Review WP-27, F1). Das Ist zählt nur, wer seine Zeit bestätigt
   hat — das sind oft weniger Personen als die mit geplantem Dienst. Darum
   gilt für Ist-Stunden und Ist-Erfassungen eine eigene Mindestgruppe:
     - mindestens k Personen tragen zum Ist der Zeile bei,
     - der Monat ist abgeschlossen UND die Frist zum nachträglichen Bestätigen
       (RUECKBLICK_TAGE) ist vorbei. Vorher änderte jede Bestätigung die
       Summe, und zwei Abrufe an aufeinanderfolgenden Tagen ergäben die
       Zeit einer einzelnen Person als Differenz.
     - Zweitsperre: trägt in einem Monat eine Einheit mit 1 bis k−1 Personen
       zum Ist bei, fällt auch das Ist der Gesamtzeile weg.
     - Eingefrorene Monate (siehe EINGEFROREN) gehen beim Ausliefern erneut
       durch diese Sperren: Ein unter k = 3 eingefrorenes Ist einer Zeile, die
       heute unter k liegt, erscheint nicht mehr (nie mehr als damals).
   Sonst stehen Ist-Stunden und Ist-Erfassungen als null („–"): Plan-Zahlen
   bleiben (der Betriebsrat sieht den Plan ohnehin), das Ist nicht.

   RECHNEN OHNE BLOCKIEREN (F3). Je Person und Tag über neun Monate ist bei
   2000 Personen Sekundensache. Die Rechnung ist ein Generator, der nach
   höchstens BR_HAEPPCHEN_MS nachgibt; auswertungHolen rechnet sie im
   Hintergrund (setImmediate) und merkt das Ergebnis im Prozessspeicher je
   Raum, Betrieb und Tag (nicht je Stand der Ablage, siehe unten). Bis es
   fertig ist, bekommt der Abruf „wird berechnet" (Wiederholen), nie einen
   blockierten Prozess. Dauerhaft gespeichert wird nur das einmal ausgegebene
   Ist je Monat (brist:<raum>:<betrieb>:<monat>, siehe EINGEFROREN).
   ========================================================================== */
import { addDays, between, dow, dauerAm, ruhezeitStunden, ruhezeitLageFuer, AUSGLEICH_WOCHEN, DURCHSCHNITT_TAG, HOECHST_TAG, ausgleichszeitraum, tagesgrenzeVerletzt } from "./regelwerk.mjs";
import { KLEINGRUPPE_K, kleingruppeK } from "./kleingruppe.mjs";
import { dienstAm, einheitAm, imDienst, nachtAnteil, nachtschwelle, rufbereitschaft } from "./fachpruefung.mjs";
import { RUECKBLICK_TAGE } from "./zeiterfassung.mjs";
import { istZeitFuer, ungeplanterDienst } from "./istdaten.mjs";
import { eingefrorenerTag, eingefrorenerMonat, abschlussLuecke, freezeStatus } from "./isteinfrieren.mjs";
import { istStunden, sollStunden, istTag } from "./engine/plan.mjs";
import { unterRaumsperre } from "./raumsperre.mjs";
import { kernSchluessel } from "./scherben.mjs";
import { istEntwurfstag, entwurfVerbergenFuer } from "./planfreigabe.mjs";

/** Untergrenze der Mindestgruppe für Zählwerte an den Betriebsrat (kleingruppe.mjs; wirksam je Betrieb: kleingruppeK). */
export const BR_MINDESTGRUPPE = KLEINGRUPPE_K;
/** Zeilen, deren Kennzahlen die Sperren dieser Rechnung zurückhalten — auch eingefrorene Werte werden dann nicht ausgegeben. */
const IST_ZURUECK = new WeakSet();
const MEHR_ZURUECK = new WeakSet();
const AUSGL_ZURUECK = new WeakSet();
/** Zeitraum der Auswertung: so viele ganze Monate zurück und voraus. */
export const BR_MONATE_ZURUECK = 6;
export const BR_MONATE_VORAUS = 2;
/** Längste Rechenzeit am Stück, dann gibt die Rechnung nach (wie die Fachprüfung). */
export const BR_HAEPPCHEN_MS = 12;

const liste = (w) => (Array.isArray(w) ? w : []).filter((x) => x && typeof x === "object");
const monatVon = (d) => d.slice(0, 7);
const monatPlus = (monat, n) => {
  const [j, m] = monat.split("-").map(Number);
  const z = j * 12 + (m - 1) + n;
  return `${Math.floor(z / 12)}-${String((z % 12) + 1).padStart(2, "0")}`;
};
const runde1 = (x) => Math.round(x * 10) / 10;
const PLAN_ZAHLEN = ["dienste", "nachtdienste", "sonntagsdienste", "langeDienste", "ruhezeitUnter11"];
const AGG_FELDER = ["istUeber10", "mehrarbeitStunden", "ausgleichUeberschreitungen", "ausgleichUeberhangStunden", "ausgleichBewertet", "ausgleichNichtBewertbar"];
const STANDORT_AGG_FELDER = ["istStunden", "istErfasst", ...AGG_FELDER];
const AUSGL_FELDER = ["ausgleichUeberschreitungen", "ausgleichUeberhangStunden", "ausgleichBewertet", "ausgleichNichtBewertbar"];


/**
 * Die Auswertung eines Betriebs in Häppchen: der Generator gibt nach
 * höchstens BR_HAEPPCHEN_MS am Stück nach.
 * Ergänzt (Issue #13): Tagesüberschreitungen im Ist (> HOECHST_TAG = 10 h, ohne Rufbereitschaft),
 * Mehrarbeitsstunden (Monatszuwachs max(0, ist − soll) über bestehende Plan-/Sollrechnung),
 * Ausgleichszeitraum-Überschreitungen (§ 3 ArbZG über ausgleichszeitraum) sowie Standort-Aggregate —
 * alle strikt unter derselben Mindestgruppe k = kleingruppeK(m), Zweitsperre, Wartefrist (istFrei)
 * und atomarem Einfrieren (bragg: neben brist:).
 * @param {any} m Betrieb (vollständig)
 * @param {string} heute JJJJ-MM-TT
 * @param {boolean} [brVerbergen] nur für Prüfungen: BR_ENTWURF_VERBERGEN (planfreigabe.mjs)
 * @returns {Generator<void, Auswertung, void>}
 *
 * @typedef {{ monat: string, einheitId: string | null, personen: number | string, gesperrt: boolean,
 *   dienste?: number, nachtdienste?: number, sonntagsdienste?: number, langeDienste?: number,
 *   ruhezeitUnter11?: number, istStunden?: number | null, istErfasst?: number | null,
 *   istUeber10?: number | null, mehrarbeitStunden?: number | null,
 *   ausgleichUeberschreitungen?: number | null, ausgleichUeberhangStunden?: number | null,
 *   ausgleichBewertet?: number | null, ausgleichNichtBewertbar?: number | null,
 *   istKorrigiert?: boolean, istNichtVerfuegbar?: boolean }} AuswertungsZeile
 * @typedef {{ monat: string, standortId: string, personen: number | string, gesperrt: boolean,
 *   dienste?: number, nachtdienste?: number, sonntagsdienste?: number, langeDienste?: number,
 *   ruhezeitUnter11?: number, istStunden?: number | null, istErfasst?: number | null,
 *   istUeber10?: number | null, mehrarbeitStunden?: number | null,
 *   ausgleichUeberschreitungen?: number | null, ausgleichUeberhangStunden?: number | null,
 *   ausgleichBewertet?: number | null, ausgleichNichtBewertbar?: number | null,
 *   istKorrigiert?: boolean }} StandortZeile
 * @typedef {{ stand: string, von: string, bis: string, mindestgruppe: number,
 *   zeilen: AuswertungsZeile[], standorte: StandortZeile[] }} Auswertung
 */
export function* auswertungSchritte(m, heute, brVerbergen = undefined) {
  const entwurfBr = entwurfVerbergenFuer(m, "betriebsrat", brVerbergen);
  const von = `${monatPlus(monatVon(heute), -BR_MONATE_ZURUECK)}-01`;
  const bisMonat = monatPlus(monatVon(heute), BR_MONATE_VORAUS);
  const bis = addDays(`${monatPlus(bisMonat, 1)}-01`, -1);
  const einst = (m && m.einstellungen) || {};
  const mindest = kleingruppeK(m);                                           // zentrale Mindestgruppe, je Betrieb nur erhöhbar
  const ausglWochen = Number.isInteger(einst.ausgleichWochen) && einst.ausgleichWochen >= 1 && einst.ausgleichWochen <= AUSGLEICH_WOCHEN
    ? einst.ausgleichWochen : AUSGLEICH_WOCHEN;
  const da = new Map(liste(m && m.dienstarten).map((x) => [String(x.id), x]));
  const erfassung = m && m.erfassung && typeof m.erfassung === "object" ? m.erfassung : {};
  /* Zuordnung Einheit → Standort wie in fachlogik.js (einheitenAmStandort): ohne standortId zählt der erste Standort, sonst „ohne“. */
  const { standorte: rohStandorte } = m || {};
  const standorteListe = liste(rohStandorte);
  const ersterStandort = standorteListe.length > 0 && standorteListe[0].id !== undefined && standorteListe[0].id !== null && String(standorteListe[0].id) !== ""
    ? String(standorteListe[0].id) : null;
  const einheitZuStandort = new Map();
  for (const e of liste(m && m.einheiten)) {
    if (e.id === undefined || e.id === null) continue;
    const sid = e.standortId !== undefined && e.standortId !== null && String(e.standortId) !== ""
      ? String(e.standortId) : (ersterStandort || "ohne");
    einheitZuStandort.set(String(e.id), sid);
  }
  const standortVonEinheit = (eid) => (eid === "ohne" ? "ohne" : (einheitZuStandort.get(String(eid)) || ersterStandort || "ohne"));
  /* Das Ist eines Monats ist erst frei, wenn niemand mehr nachbestätigen kann. */
  const monatEnde = (monat) => addDays(`${monatPlus(monat, 1)}-01`, -1);
  const istFrei = (monat) => heute > addDays(monatEnde(monat), RUECKBLICK_TAGE);
  const neuerEimer = () => ({ personenSet: new Set(), istSet: new Set(), mehrarbeitSet: new Set(), ausgleichSet: new Set(),
    dienste: 0, nachtdienste: 0, sonntagsdienste: 0, langeDienste: 0, ruhezeitUnter11: 0,
    istStunden: 0, istErfasst: 0, istUeber10: 0,
    mehrarbeitStunden: 0, ausgleichUeberschreitungen: 0, ausgleichUeberhangStunden: 0, ausgleichBewertet: 0, ausgleichNichtBewertbar: 0 });
  /** zeile je „monat|einheit" und „monat|*" */
  const zeilen = new Map();
  const zeile = (monat, eid) => {
    const k = `${monat}|${eid}`;
    let z = zeilen.get(k);
    if (!z) { z = { monat, einheitId: eid === "*" ? null : eid, ...neuerEimer() }; zeilen.set(k, z); }
    return z;
  };
  /** standortZeile je „monat|standortId" */
  const standortZeilen = new Map();
  const standortZeile = (monat, sid) => {
    const k = `${monat}|${sid}`;
    let z = standortZeilen.get(k);
    if (!z) { z = { monat, standortId: sid, ...neuerEimer() }; standortZeilen.set(k, z); }
    return z;
  };
  const eimerFuer = (monat, eid) => [zeile(monat, eid), zeile(monat, "*"), standortZeile(monat, standortVonEinheit(eid))];
  const abw = new Map();                                                     // Person → Abwesenheiten
  for (const a of liste(m && m.abwesenheiten)) {
    const k = String(a.personId);
    if (!abw.has(k)) abw.set(k, []);
    abw.get(k).push(a);
  }
  const abwesendAm = (p, d) => (abw.get(String(p.id)) || []).some((a) => a.von <= d && a.bis >= d);
  /** Ein bestätigter Ist-Tag: trägt zum Ist bei (für die Mindestgruppe auch, bevor der Monat frei ist) und zählt
      danach mit der Dauer aus istZeitFuer — derselben Rechnung wie Stundenkonto und Lohnausgabe. */
  const istZaehlen = (p, d, dienstart, eid) => {
    const r = istZeitFuer(m, p, d, dienstart);
    if (r.std === null || r.std === undefined || !r.erfasst) return;
    const monat = monatVon(d);
    const std = Math.max(0, r.std);
    const ueber10 = !rufbereitschaft(dienstart) && tagesgrenzeVerletzt(std, HOECHST_TAG);
    for (const z of eimerFuer(monat, eid)) {
      z.istSet.add(String(p.id));
      if (istFrei(monat)) {
        z.istStunden += std;
        z.istErfasst++;
        if (ueber10) z.istUeber10++;
      }
    }
  };
  const aktiveJeMonat = new Map();                                           // monat → Map(personId → { p, eid }) nur für istFrei-Monate
  const merkeAktiv = (monat, p, eid) => {
    if (!istFrei(monat)) return;
    let map = aktiveJeMonat.get(monat);
    if (!map) { map = new Map(); aktiveJeMonat.set(monat, map); }
    map.set(String(p.id), { p, eid });
  };
  const personenAlle = liste(m && m.personen).filter((p) => !(p.rolle === "betriebsrat" && p.imSchichtdienst === false));
  let t = performance.now();
  let n = 0;
  for (const p of personenAlle) {
    let vorher = null;                                                       // { d, da } des letzten Dienstes
    for (let d = von; d <= bis; d = addDays(d, 1)) {
      if ((++n & 15) === 0 && performance.now() - t > BR_HAEPPCHEN_MS) { yield; t = performance.now(); }
      const monat = monatVon(d);
      /* Abgeschlossener Monat (WP-16, Review H1): Das Ist kommt nur aus dem eingefrorenen Stand —
         eine spätere Plan-, Dienstart- oder Abwesenheitsänderung ändert es nicht. Bestätigt erfasste
         Tage (auch ungeplante Dienste, WP-13), wie im offenen Monat; die Stunden hat der Abschluss mit
         derselben Rechnung wie Konto und Lohn (istZeitFuer) eingefroren. */
      const fz = eingefrorenerTag(m, p, d);
      if (fz && fz.da && fz.e && d < heute) {
        /* Zugehörigkeit wie zum Abschluss (WP-16, Nachtrag M-neu-2): eine spätere Versetzung ordnet nicht um. */
        const eidF = String((fz.u !== undefined ? fz.u : einheitAm(p, d)) || "ohne");
        const stdF = Math.max(0, Number(fz.std) || 0);
        const ueber10F = !rufbereitschaft(fz.da) && tagesgrenzeVerletzt(stdF, HOECHST_TAG);
        for (const z of eimerFuer(monat, eidF)) {
          z.istSet.add(String(p.id));
          if (istFrei(monat)) {
            z.istStunden += stdF;
            z.istErfasst++;
            if (ueber10F) z.istUeber10++;
          }
        }
        if (imDienst(p, d)) merkeAktiv(monat, p, eidF);
      }
      if (!imDienst(p, d)) { vorher = null; continue; }
      merkeAktiv(monat, p, String((fz && fz.u !== undefined ? fz.u : einheitAm(p, d)) || "ohne"));
      /* WP-23 Option C: Gilt der Entwurfsfilter für den Betriebsrat (BR_ENTWURF_VERBERGEN), zählt ein Entwurfstag nicht. */
      const id = entwurfBr && istEntwurfstag(m, d, heute) ? null : dienstAm(m, p, d);
      const ist = fz === undefined ? erfassung[`${p.id}|${d}`] : null;     // abgeschlossen: oben aus dem eingefrorenen Ist
      if (!id) {
        vorher = null;
        /* Kein Dienst nach Plan: Ein bestätigter ungeplanter Dienst (WP-13) zählt im
           Ist und bei den Beitragenden — wie im Stundenkonto (ungeplantAm, src/App.jsx):
           nur im Beschäftigungsverhältnis und nicht an einem Abwesenheitstag. Die
           Plan-Zahlen (Dienste, Nacht, Ruhezeit) bleiben Plan. */
        if (d < heute && ist && ist.ungeplant === true && ist.bestaetigt === true && !abwesendAm(p, d)) {
          const u = ungeplanterDienst(m, p, d);
          if (u) istZaehlen(p, d, u, String(einheitAm(p, d) || "ohne"));
        }
        continue;
      }
      const x = da.get(String(id));
      if (!x || !x.start || !x.ende) continue;
      const eid = String(einheitAm(p, d) || "ohne");
      const ruf = rufbereitschaft(x);                                      // dieselben Merker wie die Fachprüfung
      for (const z of eimerFuer(monat, eid)) {
        z.personenSet.add(String(p.id));
        z.dienste++;
        if (nachtAnteil(x, einst) >= nachtschwelle(einst)) z.nachtdienste++;
        if (dow(d) === 6) z.sonntagsdienste++;
        if (!ruf && dauerAm(d, x) > 10) z.langeDienste++;                     // mit Zeitumstellung (2026-11-29)
        /* Wie befunde.mjs (ruhezeitStunden, mit Zeitumstellung; Jugendliche < 18: mind. 12 h nach E7.2 / § 13 JArbSchG). */
        if (vorher && !ruf && ruhezeitStunden(vorher.d, fz === undefined ? vorher.da : { ...vorher.da, zweiterAbschnitt: null }, x,
          between(vorher.d, d)) < ruhezeitLageFuer(einst.ruhezeit, p, vorher.d).gesetzlich) z.ruhezeitUnter11++;
      }
      if (d < heute && ist && ist.bestaetigt) istZaehlen(p, d, x, eid);
      vorher = ruf ? vorher : { d, da: x };
    }
  }
  /* Zweiter Durchgang (nur für istFrei-Monate mit mindestens einer Einheit >= mindest im Ist):
     Mehrarbeitsstunden (Monatszuwachs) und Ausgleichszeitraum-Überschreitungen (§ 3 ArbZG).
     Ohne bestätigtes Ist (>= k) entsteht 0 Rechenaufwand (Event-Loop bei 2000 Personen unverändert). */
  const zeitraumHatEntwurf = (a, b) => {
    if (!entwurfBr) return false;
    for (let d = a; d <= b; d = addDays(d, 1)) if (istEntwurfstag(m, d, heute)) return true;
    return false;
  };
  const sollFuerMonat = (p, monat) => {
    const fm = eingefrorenerMonat(m, p, monat);
    if (fm && Number.isFinite(fm.s) && !abschlussLuecke(m, p, monat)) return fm.s;
    const st = freezeStatus(m, monat);
    if (st && (st.unbekannt || st.schema >= 2) && !(fm && !Number.isFinite(fm.s) && !abschlussLuecke(m, p, monat))) return null;
    if (p.wochenstunden === undefined || p.wochenstunden === null || p.wochenstunden === "") return null;
    const w = Number(p.wochenstunden);
    if (!Number.isFinite(w) || w < 0) return null;
    const s = sollStunden(m, p, monat);
    return Number.isFinite(s) && s >= 0 ? s : null;
  };
  const hatAbschlussLueckeImZeitraum = (p, a, b) => {
    for (let ym = monatVon(a); ym <= monatVon(b); ym = monatPlus(ym, 1)) {
      if (!abschlussLuecke(m, p, ym)) continue;
      const mVon = `${ym}-01` > a ? `${ym}-01` : a;
      const mBis = monatEnde(ym) < b ? monatEnde(ym) : b;
      for (let d = mVon; d <= mBis; d = addDays(d, 1)) if (imDienst(p, d)) return true;
    }
    return false;
  };
  for (const [monat, aktive] of aktiveJeMonat) {
    const hatEinheitMitIst = [...zeilen.values()].some((z) => z.monat === monat && z.einheitId !== null && z.istSet.size >= mindest);
    if (!hatEinheitMitIst) continue;
    const mVon = `${monat}-01`;
    const mBis = monatEnde(monat);
    const ausglVon = addDays(mBis, -(ausglWochen * 7 - 1));
    const entwurfMonat = zeitraumHatEntwurf(mVon, mBis);
    const entwurfAusgl = zeitraumHatEntwurf(ausglVon, mBis);
    const bearbeitetAusgl = new Set();
    const pruefeAusgleich = (p, eid) => {
      if (entwurfAusgl) return;
      const zUnit = zeilen.get(`${monat}|${eid}`);
      if (!zUnit || zUnit.istSet.size < mindest) return;
      const pid = String(p.id);
      bearbeitetAusgl.add(pid);
      const ziele = eimerFuer(monat, eid);
      if (hatAbschlussLueckeImZeitraum(p, ausglVon, mBis)) {
        for (const z of ziele) z.ausgleichNichtBewertbar++;
        return;
      }
      let lueckeGefunden = false;
      const e = ausgleichszeitraum((d) => {
        if (!imDienst(p, d)) return 0;
        const tag = istTag(m, p, d);
        if (tag.luecke) { lueckeGefunden = true; return 0; }
        if (tag.abwesenheit || !tag.da || !tag.idn || !Number.isFinite(tag.idn.std)) return 0;
        return Math.max(0, tag.idn.std);
      }, mBis, { wochen: ausglWochen, grenze: DURCHSCHNITT_TAG });
      if (lueckeGefunden || e.ungueltig) {
        for (const z of ziele) z.ausgleichNichtBewertbar++;
        return;
      }
      for (const z of ziele) {
        z.ausgleichSet.add(pid);
        z.ausgleichBewertet++;
        if (!e.eingehalten) {
          z.ausgleichUeberschreitungen++;
          z.ausgleichUeberhangStunden += e.ueberhang;
        }
      }
    };
    for (const { p, eid } of aktive.values()) {
      if ((++n & 7) === 0 && performance.now() - t > BR_HAEPPCHEN_MS) { yield; t = performance.now(); }
      const zUnit = zeilen.get(`${monat}|${eid}`);
      if (!zUnit || zUnit.istSet.size < mindest) continue;
      if (!entwurfMonat && !abschlussLuecke(m, p, monat)) {
        const soll = sollFuerMonat(p, monat);
        if (soll !== null) {
          const istRes = istStunden(m, p, monat);
          if (istRes && !istRes.nichtVerfuegbar && !istRes.abschlussLuecke && Number.isFinite(istRes.gesamt) && istRes.gesamt >= 0) {
            const ma = Math.max(0, istRes.gesamt - soll);
            const pid = String(p.id);
            for (const z of eimerFuer(monat, eid)) {
              z.mehrarbeitSet.add(pid);
              z.mehrarbeitStunden += ma;
            }
          }
        }
      }
      pruefeAusgleich(p, eid);
    }
    /* Personen, die im Ausgleichszeitraum [ausglVon, mBis] noch aktiv waren, aber im Monat selbst schon ausgeschieden sind. */
    if (!entwurfAusgl) {
      for (const p of personenAlle) {
        const pid = String(p.id);
        if (bearbeitetAusgl.has(pid)) continue;
        if ((++n & 7) === 0 && performance.now() - t > BR_HAEPPCHEN_MS) { yield; t = performance.now(); }
        let letzteEid = null;
        for (let d = mBis; d >= ausglVon; d = addDays(d, -1)) {
          if (imDienst(p, d)) {
            const fz = eingefrorenerTag(m, p, d);
            letzteEid = String((fz && fz.u !== undefined ? fz.u : einheitAm(p, d)) || "ohne");
            break;
          }
        }
        if (letzteEid && zeilen.has(`${monat}|${letzteEid}`)) pruefeAusgleich(p, letzteEid);
      }
    }
  }
  const aus = [];
  const standortAus = [];
  /* Zweitsperre: Ist in einem Monat eine Einheit gesperrt, fällt auch die
     Gesamtzeile des Betriebs weg — und ebenso der zugehörige Standort — sonst
     ergäbe Gesamt/Standort minus übrige Einheiten die Zahlen der kleinen Einheit.
     Dasselbe, getrennt, für Ist, Mehrarbeit und Ausgleich. */
  const monatGesperrt = new Set();
  const monatIstGesperrt = new Set();
  const monatMehrGesperrt = new Set();
  const monatAusglGesperrt = new Set();
  const stGesperrt = new Set();
  const stIstGesperrt = new Set();
  const stMehrGesperrt = new Set();
  const stAusglGesperrt = new Set();
  for (const z of zeilen.values()) {
    if (z.einheitId === null) continue;
    const sk = `${z.monat}|${standortVonEinheit(z.einheitId)}`;
    if (z.personenSet.size < mindest) { monatGesperrt.add(z.monat); stGesperrt.add(sk); }
    if (z.istSet.size > 0 && z.istSet.size < mindest) { monatIstGesperrt.add(z.monat); stIstGesperrt.add(sk); }
    if (z.mehrarbeitSet.size > 0 && z.mehrarbeitSet.size < mindest) { monatMehrGesperrt.add(z.monat); stMehrGesperrt.add(sk); }
    if ((z.ausgleichSet.size > 0 || z.ausgleichNichtBewertbar > 0) && z.ausgleichSet.size < mindest) { monatAusglGesperrt.add(z.monat); stAusglGesperrt.add(sk); }
  }
  const befuellen = (z, basis, { planGesperrt, istZweitGesperrt, mehrZweitGesperrt, ausglZweitGesperrt }) => {
    const nPers = z.personenSet.size;
    if (nPers < mindest || planGesperrt) return { ...basis, personen: `<${mindest}`, gesperrt: true };
    const r = { ...basis, personen: nPers, gesperrt: false };
    for (const f of PLAN_ZAHLEN) r[f] = z[f];
    /* Ist: eigene Mindestgruppe der Beitragenden und Wartezeit nach Monatsende (F1). */
    const istOffen = istFrei(z.monat) && z.istSet.size >= mindest && !istZweitGesperrt;
    r.istStunden = istOffen ? runde1(z.istStunden) : null;
    r.istErfasst = istOffen ? z.istErfasst : null;
    r.istUeber10 = istOffen ? z.istUeber10 : null;
    if (!istOffen) IST_ZURUECK.add(r);                                       // auch eingefrorene Ist-Werte bleiben dann weg (einfrieren)
    const mehrOffen = istOffen && z.mehrarbeitSet.size >= mindest && !mehrZweitGesperrt;
    r.mehrarbeitStunden = mehrOffen ? runde1(z.mehrarbeitStunden) : null;
    if (!mehrOffen) MEHR_ZURUECK.add(r);
    const ausglOffen = istOffen && z.ausgleichSet.size >= mindest && !ausglZweitGesperrt;
    r.ausgleichUeberschreitungen = ausglOffen ? z.ausgleichUeberschreitungen : null;
    r.ausgleichUeberhangStunden = ausglOffen ? runde1(z.ausgleichUeberhangStunden) : null;
    r.ausgleichBewertet = ausglOffen ? z.ausgleichBewertet : null;
    r.ausgleichNichtBewertbar = ausglOffen ? z.ausgleichNichtBewertbar : null;
    if (!ausglOffen) AUSGL_ZURUECK.add(r);
    return r;
  };
  for (const z of zeilen.values()) {
    const gesamt = z.einheitId === null;
    aus.push(befuellen(z, { monat: z.monat, einheitId: z.einheitId }, {
      planGesperrt: gesamt && monatGesperrt.has(z.monat),
      istZweitGesperrt: gesamt && monatIstGesperrt.has(z.monat),
      mehrZweitGesperrt: gesamt && monatMehrGesperrt.has(z.monat),
      ausglZweitGesperrt: gesamt && monatAusglGesperrt.has(z.monat),
    }));
  }
  for (const s of standortZeilen.values()) {
    const sk = `${s.monat}|${s.standortId}`;
    standortAus.push(befuellen(s, { monat: s.monat, standortId: s.standortId }, {
      planGesperrt: stGesperrt.has(sk),
      istZweitGesperrt: stIstGesperrt.has(sk),
      mehrZweitGesperrt: stMehrGesperrt.has(sk),
      ausglZweitGesperrt: stAusglGesperrt.has(sk),
    }));
  }
  aus.sort((a, b) => a.monat.localeCompare(b.monat) || String(a.einheitId ?? "").localeCompare(String(b.einheitId ?? "")));
  standortAus.sort((a, b) => a.monat.localeCompare(b.monat) || String(a.standortId).localeCompare(String(b.standortId)));
  return { stand: heute, von, bis, mindestgruppe: mindest, zeilen: aus, standorte: standortAus };
}

/** Synchron zu Ende rechnen (Prüfungen, kleine Betriebe). Im Betrieb: auswertungHolen. */
export function betriebsratAuswertung(m, heute, brVerbergen = undefined) {
  const it = auswertungSchritte(m, heute, brVerbergen);
  let r = it.next();
  while (!r.done) r = it.next();
  return r.value;
}

/* --------------------------------------------------------------------------
   Im Hintergrund rechnen und merken — je Raum, Betrieb und Tag, im Mindestabstand (F2, N1, K1)

   Der Schlüssel enthält den Raum UND den Betrieb (Mandant) der Sitzung: Ein
   Raum kann mehrere Betriebe tragen, das Ergebnis gehört genau einem von
   ihnen (Review K1: sonst bekäme der Betriebsrat von Betrieb B die Zahlen von
   Betrieb A). Und den Tag. NICHT den Stand der Ablage: Jeder Schreibvorgang —
   auch ein Stempel — macht einen neuen Stand. Mit dem Stand im Schlüssel wäre
   unter Schreiblast nie etwas fertig geworden, und jeder Abruf hätte eine
   neue Vollrechnung gestartet (Review N1).

   - Das letzte Ergebnis wird immer ausgeliefert, mit dem Zeitpunkt seiner
     Berechnung (berechnetUm). Bis zum ersten Ergebnis: „wird berechnet“.
   - Neu gerechnet wird frühestens nach BR_NEUBERECHNUNG_MS, nie mehr als eine
     Rechnung je Raum und Betrieb gleichzeitig (höchstens BR_MAX_GLEICHZEITIG
     insgesamt). Eine laufende Rechnung wird nicht durch einen neuen Stand ersetzt.
   - Datenschutz bleibt: Mindestgruppe, Wartefrist, Zweitsperre stecken in der
     Rechnung selbst; Zeitstempel und Zwischenspeicher geben nichts frei.

   EINGEFROREN — JE MONAT, IN EINEM STÜCK (F1-Rest, Nachtrag WP-27b B1–B4).
   Nach Ablauf der Nachbestätigungsfrist kann die Planung bestätigte Zeiten
   noch korrigieren (bis ANTRAG_RUECKBLICK_TAGE zurück), offene Prüffälle
   bestätigen, verspätete Offline-Stempel annehmen. Zwei Ausgaben, die sich um
   so eine Änderung unterscheiden, ergäben deren Wirkung als Differenz — auch
   über einen Neustart hinweg. Darum steht das Ist eines Monats DAUERHAFT in
   EINEM Schlüssel der Ablage (brist:<raum>:<betrieb>:<monat>):
     { am, zeilen: { <einheit> | "*": { istStunden, istErfasst } } }   (am: JJJJ-MM seit F38/W187; Altbestand: voller Zeitstempel)
   - Eingefroren wird der Monat als Ganzes, sobald irgendeine seiner Zeilen
     ein Ist hat: alle Zeilen, die in diesem Augenblick ein Ist haben, in
     einem atomaren Schreibvorgang (setJSONWennNeu). Danach wird der
     gespeicherte Rahmen erneut gelesen und NUR er ausgegeben — hat ein
     zweiter Lauf zwischen Lesen und Schreiben eingefroren, gilt seiner (B3).
   - Eine Zeile, die im Rahmen fehlt (damals unter der Mindestgruppe, in
     Prüfung, gesperrt), bekommt NIE mehr ein Ist: istNichtVerfuegbar. Sonst
     ergäbe eine später frisch gerechnete Zeile neben eingefrorenen die
     Änderung einer einzelnen Person als Differenz (Sonde P1: Gesamt − B − A
     = Korrektur von a0). Weicht der frische Wert einer eingefrorenen Zeile
     ab, steht „istKorrigiert“ daran — ohne Zahl.
   - Ist die Ablage nicht les- oder schreibbar oder der Rahmen unlesbar, hat
     der ganze Monat kein Ist (fail-closed) — nie einzelne Zeilen (Sonde P2).
   - Geschrieben wird nur unter der Raumsperre (wie raumLoeschen) und nur,
     solange der Kern des Raums besteht: Eine Rechnung, die während der
     Raumlöschung läuft, legt keine Waisen mehr an (B2).
   - Aufgeräumt wird gezielt je Schlüssel, ohne die Ablage zu listen, einmal
     je Monatswechsel und Prozess: die BR_AUFRAEUMEN_MONATE Monate vor dem
     Auswertungszeitraum (B4). Den Rest nimmt die Raumlöschung (Präfix brist:).
     Schlüssel der Vorgängerfassung je Einheit (brist:…:<monat>:<einheit>,
     nur im Integrationsstand) werden nicht mehr gelesen; die Raumlöschung
     nimmt sie mit.
   -------------------------------------------------------------------------- */
/** Frühestens nach dieser Zeit wird ein Raum neu gerechnet. */
export const BR_NEUBERECHNUNG_MS = 5 * 60 * 1000;
export const BR_MAX_GLEICHZEITIG = 3;
export const BR_MAX_TAGE_GEMERKT = 40;
/** So viele Monate vor dem Auswertungszeitraum räumt der Monatswechsel gezielt ab. */
export const BR_AUFRAEUMEN_MONATE = 12;
const FERTIG = new Map();                    // `${raum}\0${betrieb}\0${tag}` → { wert, zeit }
const LAEUFT = new Map();                    // `${raum}\0${betrieb}` → true
const EINGEFROREN = new Map();               // ohne Ablage (kleine Prüfungen): `${raum}\0${betrieb}\0${monat}` → { zeilen }
const EINGEFROREN_AGG = new Map();           // ohne Ablage: `${raum}\0${betrieb}\0${monat}` → { zeilen, standorte }
const AUFGERAEUMT = new Map();               // `${raum}\0${betrieb}` → erster Monat des Zeitraums, für den schon aufgeräumt ist
const STATISTIK = { gestartet: 0, fertig: 0 };
const betriebVon = (mandant) => (mandant && (typeof mandant.id === "string" || typeof mandant.id === "number") && String(mandant.id) ? String(mandant.id) : null);
const laufVon = (raum, betrieb) => `${raum}\u0000${betrieb}`;
const schluesselVon = (raum, betrieb, tag) => `${raum}\u0000${betrieb}\u0000${tag}`;
/** Schlüssel der dauerhaften Ablage: das eingefrorene Ist eines Monats. */
export const istSchluessel = (raum, betrieb, monat) =>
  `brist:${encodeURIComponent(raum)}:${encodeURIComponent(betrieb)}:${monat}`;
export const istPraefix = (raum) => `brist:${encodeURIComponent(raum)}:`;
/** Schlüssel der dauerhaften Ablage: erweiterte Aggregate (Überschreitungen, Mehrarbeit, Ausgleich, Standorte) je Monat. */
export const aggSchluessel = (raum, betrieb, monat) =>
  `bragg:${encodeURIComponent(raum)}:${encodeURIComponent(betrieb)}:${monat}`;
export const aggPraefix = (raum) => `bragg:${encodeURIComponent(raum)}:`;
const zeilenSchluessel = (einheitId) => (einheitId === null || einheitId === undefined ? "*" : String(einheitId));
const zahl = (v) => typeof v === "number" && Number.isFinite(v);
/** Ein gespeicherter Rahmen: Objekt mit `zeilen` (Objekt). Alles andere ist unlesbar. */
const rahmenGueltig = (v) => !!v && typeof v === "object" && !!v.zeilen && typeof v.zeilen === "object" && !Array.isArray(v.zeilen);
const aggRahmenGueltig = (v) => !!v && typeof v === "object" && !Array.isArray(v)
  && !!v.zeilen && typeof v.zeilen === "object" && !Array.isArray(v.zeilen)
  && !!v.standorte && typeof v.standorte === "object" && !Array.isArray(v.standorte);
const hatAggDaten = (f) => Object.keys(f.zeilen).length > 0 || Object.keys(f.standorte).length > 0;
class RaumWeg extends Error {}

/**
 * Den Rahmen eines Monats holen: gespeichert, sonst (wenn es ein Ist gibt) jetzt atomar anlegen und
 * erneut lesen. null: kein Rahmen und nichts einzufrieren. Wirft, wenn nichts Gesichertes vorliegt.
 * Der Erweiterungsrahmen (bragg:) wird nur gemeinsam mit einem neu angelegten brist:-Rahmen geschrieben,
 * nie nachträglich zu einem bestehenden Alt-Rahmen (verhindert gemischte Einfrierzeitpunkte).
 * @param {{ get: Function, setJSON?: Function, setJSONWennNeu?: Function } | null} ablage
 * @param {Record<string, { istStunden: number, istErfasst: number }>} frisch
 * @param {{ zeilen: Record<string, Record<string, number>>, standorte: Record<string, Record<string, number>> }} frischAgg
 */
async function rahmenHolen(ablage, raum, betrieb, monat, frisch, frischAgg) {
  const leer = Object.keys(frisch).length === 0;
  const hatAgg = hatAggDaten(frischAgg);
  if (!ablage) {
    const k = `${raum}\u0000${betrieb}\u0000${monat}`;
    if (!EINGEFROREN.has(k) && (!leer || hatAgg)) {
      EINGEFROREN.set(k, { zeilen: { ...frisch } });
      if (hatAgg) EINGEFROREN_AGG.set(k, JSON.parse(JSON.stringify(frischAgg)));
    }
    return { rahmen: EINGEFROREN.get(k) || null, aggRahmen: EINGEFROREN_AGG.get(k) || null };
  }
  const k = istSchluessel(raum, betrieb, monat);
  const kAgg = aggSchluessel(raum, betrieb, monat);
  let alt = await ablage.get(k, { type: "json" });
  if (alt === null || alt === undefined) {
    if (leer && !hatAgg) return { rahmen: null, aggRahmen: null };
    if (typeof ablage.setJSONWennNeu !== "function") throw new Error("Ablage ohne atomares Anlegen");
    /* Unter der Raumsperre, die auch raumLoeschen hält, und nur, solange der Raum besteht (B2). */
    await unterRaumsperre(raum, async () => {
      if (!(await ablage.get(kernSchluessel(raum), { type: "json" }))) throw new RaumWeg("Raum gelöscht");
      /* F38 (W187): `am` nur auf den Monat genau — der Tag des ersten Abrufs wäre bei einem einköpfigen Betriebsrat mittelbar
         einer Person zuzuordnen. Gelesen wird `am` nirgends; ältere Rahmen mit vollem Zeitstempel vergröbert amVergroebern. */
      const am = new Date().toISOString().slice(0, 7);
      const neu = await ablage.setJSONWennNeu(k, { am, zeilen: frisch });
      if (neu === true && hatAgg) {
        try { await ablage.setJSONWennNeu(kAgg, { am, zeilen: frischAgg.zeilen, standorte: frischAgg.standorte }); }
        catch { /* fail-closed: dann bleiben erweiterte Aggregate dieses Monats weg */ }
      }
    });
    alt = await ablage.get(k, { type: "json" });                            // ausgegeben wird, was gespeichert ist (B3)
  }
  if (!rahmenGueltig(alt)) throw new Error("Rahmen unlesbar");
  if (typeof alt.am === "string" && AM_ZEITSTEMPEL.test(alt.am)) await amVergroebern(ablage, raum, k);
  let aggRahmen = null;
  try {
    const rohAgg = await ablage.get(kAgg, { type: "json" });
    if (aggRahmenGueltig(rohAgg)) aggRahmen = rohAgg;
  } catch { aggRahmen = null; }                                             // fail-closed: erweiterte Aggregate bleiben weg
  return { rahmen: alt, aggRahmen };
}

/** Ein `am` mit vollem Zeitstempel (Rahmen von vor F38). Alles andere — Monat, unlesbar, fehlend — bleibt, wie es ist. */
const AM_ZEITSTEMPEL = /^\d{4}-\d{2}-\d{2}T/;
/** Wie lange das Zurückschreiben auf die Raumsperre wartet; danach beim nächsten Lesen erneut. */
const AM_SPERRE_MS = 1000;

/**
 * F38-Nachtrag (W187, Weg 1): einen älteren Rahmen beim Lesen einmalig auf `am` = JJJJ-MM vergröbern — unter der Raumsperre,
 * nur solange der Raum besteht, die Zeilen bytegleich (gelesen und unverändert zurückgeschrieben). Scheitert es (Sperre belegt,
 * Ablage wirft, Raum weg), bleibt die Auswertung unberührt: kein Fehler, erneuter Versuch beim nächsten Lesen. Die Ausgabe
 * hängt nicht davon ab — ausgegeben wird der gelesene Rahmen, `am` liest niemand.
 */
async function amVergroebern(ablage, raum, k) {
  if (typeof ablage.setJSON !== "function") return;
  try {
    await unterRaumsperre(raum, async () => {
      if (!(await ablage.get(kernSchluessel(raum), { type: "json" }))) return;
      const jetzt = await ablage.get(k, { type: "json" });
      if (!rahmenGueltig(jetzt) || typeof jetzt.am !== "string" || !AM_ZEITSTEMPEL.test(jetzt.am)) return;
      await ablage.setJSON(k, { ...jetzt, am: jetzt.am.slice(0, 7) });
    }, { zeitgrenzeMs: AM_SPERRE_MS });
  } catch {
    /* bewusst still: das nächste Lesen versucht es erneut */
  }
}

/**
 * Das Ist der Auswertung je Monat einfrieren und nur das Eingefrorene ausgeben.
 * @param {{ get: Function, setJSON?: Function, setJSONWennNeu?: Function, delete?: Function } | null} ablage
 */
async function einfrieren(ablage, raum, betrieb, wert) {
  const monate = new Map();
  const standortMonate = new Map();
  for (const z of wert.zeilen) {
    if (z.gesperrt) continue;
    if (!monate.has(z.monat)) monate.set(z.monat, []);
    monate.get(z.monat).push(z);
  }
  for (const s of wert.standorte || []) {
    if (s.gesperrt) continue;
    if (!standortMonate.has(s.monat)) standortMonate.set(s.monat, []);
    standortMonate.get(s.monat).push(s);
    if (!monate.has(s.monat)) monate.set(s.monat, []);
  }
  const auswahl = (obj, felder) => {
    /** @type {Record<string, number>} */
    const out = {};
    for (const f of felder) if (zahl(obj[f])) out[f] = obj[f];
    return Object.keys(out).length > 0 ? out : null;
  };
  const feldGesperrt = (obj, f) => (f === "mehrarbeitStunden" ? MEHR_ZURUECK.has(obj)
    : AUSGL_FELDER.includes(f) ? AUSGL_ZURUECK.has(obj) : IST_ZURUECK.has(obj));
  for (const [monat, zs] of monate) {
    const sts = standortMonate.get(monat) || [];
    /** @type {Record<string, { istStunden: number, istErfasst: number }>} */
    const frisch = {};
    for (const z of zs) if (zahl(z.istStunden) && zahl(z.istErfasst)) frisch[zeilenSchluessel(z.einheitId)] = { istStunden: z.istStunden, istErfasst: z.istErfasst };
    /** @type {{ zeilen: Record<string, Record<string, number>>, standorte: Record<string, Record<string, number>> }} */
    const frischAgg = { zeilen: {}, standorte: {} };
    for (const z of zs) {
      const a = auswahl(z, AGG_FELDER);
      if (a) frischAgg.zeilen[zeilenSchluessel(z.einheitId)] = a;
    }
    for (const s of sts) {
      const a = auswahl(s, STANDORT_AGG_FELDER);
      if (a) frischAgg.standorte[String(s.standortId)] = a;
    }
    let rahmen, aggRahmen;
    try { ({ rahmen, aggRahmen } = await rahmenHolen(ablage, raum, betrieb, monat, frisch, frischAgg)); }
    catch { rahmen = undefined; aggRahmen = undefined; }                   // nicht gesichert: der ganze Monat ohne Ist
    if (rahmen === null) continue;                                         // kein Ist in diesem Monat, nichts eingefroren
    for (const z of zs) {
      const sk = zeilenSchluessel(z.einheitId);
      const g = rahmen ? rahmen.zeilen[sk] : undefined;
      const f = frisch[sk];
      /* Kleingruppenschutz auch für Eingefrorenes (k = 5 seit 2026-11-29): hält die Rechnung das Ist der Zeile heute
         zurück (unter k Beitragende, Zweitsperre), bleibt auch ein früher — etwa unter k = 3 — eingefrorenes Ist weg. */
      if (IST_ZURUECK.has(z) && g) { z.istStunden = null; z.istErfasst = null; }
      else if (rahmen && g && zahl(g.istStunden) && zahl(g.istErfasst)) {
        z.istStunden = g.istStunden; z.istErfasst = g.istErfasst;
        if (!f || f.istStunden !== g.istStunden || f.istErfasst !== g.istErfasst) z.istKorrigiert = true;
      } else {
        z.istStunden = null; z.istErfasst = null;
        if (rahmen) z.istNichtVerfuegbar = true;                             // dauerhaft: der Monat ist ohne diese Zeile eingefroren
      }
      const gAgg = aggRahmen && aggRahmen.zeilen ? aggRahmen.zeilen[sk] : undefined;
      const fAgg = frischAgg.zeilen[sk];
      for (const feld of AGG_FELDER) {
        if (feldGesperrt(z, feld)) { z[feld] = null; continue; }
        if (rahmen && gAgg && zahl(gAgg[feld])) {
          z[feld] = gAgg[feld];
          if (!fAgg || fAgg[feld] !== gAgg[feld]) z.istKorrigiert = true;
        } else {
          z[feld] = null;
        }
      }
    }
    for (const s of sts) {
      const sk = String(s.standortId);
      const gSt = aggRahmen && aggRahmen.standorte ? aggRahmen.standorte[sk] : undefined;
      const fSt = frischAgg.standorte[sk];
      for (const feld of STANDORT_AGG_FELDER) {
        if (feldGesperrt(s, feld)) { s[feld] = null; continue; }
        if (rahmen && gSt && zahl(gSt[feld])) {
          s[feld] = gSt[feld];
          if (!fSt || fSt[feld] !== gSt[feld]) s.istKorrigiert = true;
        } else {
          s[feld] = null;
        }
      }
    }
  }
}

/** Aufräumen beim Monatswechsel: gezielt die Monate vor dem Zeitraum, ohne die Ablage zu listen (B4). */
async function aufraeumen(ablage, raum, betrieb, vonMonat) {
  if (!ablage || typeof ablage.delete !== "function") return;
  const k = laufVon(raum, betrieb);
  if (AUFGERAEUMT.get(k) === vonMonat) return;
  if (AUFGERAEUMT.size >= 10000) AUFGERAEUMT.clear();
  /* W188 (Opus-Prüfung, optional): unter der Raumsperre wie das Anlegen und raumLoeschen — kein Löschen zwischen Lesen und
     Zurückschreiben eines anderen Ablaufs. Ist die Sperre länger als AUFRAEUMEN_SPERRE_MS belegt, rechnet die Auswertung ohne
     Aufräumen fertig; der Monat gilt dann nicht als aufgeräumt, der nächste Lauf versucht es erneut. */
  try {
    await unterRaumsperre(raum, async () => {
      for (let i = 1; i <= BR_AUFRAEUMEN_MONATE; i++) {
        const mon = monatPlus(vonMonat, -i);
        try { await ablage.delete(istSchluessel(raum, betrieb, mon)); }
        catch { /* Aufräumen darf nie die Ausgabe verhindern */ }
        try { await ablage.delete(aggSchluessel(raum, betrieb, mon)); }
        catch { /* Aufräumen darf nie die Ausgabe verhindern */ }
      }
    }, { zeitgrenzeMs: AUFRAEUMEN_SPERRE_MS });
    AUFGERAEUMT.set(k, vonMonat);
  } catch { /* Sperre belegt: beim nächsten Lauf */ }
}
/** Wie lange das Aufräumen auf die Raumsperre wartet. */
const AUFRAEUMEN_SPERRE_MS = 1000;

/**
 * @param {{ raum: string, heute: string, mandant: any, jetzt?: number, ablage?: any }} a
 *   `ablage`: der Store für das dauerhafte Einfrieren (im Betrieb immer); `jetzt` nur für Prüfungen.
 * @returns {{ fertig: true, wert: Auswertung, berechnetUm: string } | { fertig: false, ausgelastet?: boolean, ungueltig?: true }}
 *   `ungueltig`: der Betrieb hat keine Kennung — die Auswertung lässt sich keinem Betrieb zuordnen (kein endloses „wird berechnet“).
 */
export function auswertungHolen({ raum, heute, mandant, jetzt = Date.now(), ablage = null }) {
  if (typeof raum !== "string" || !raum) return { fertig: false };
  const betrieb = betriebVon(mandant);
  if (!betrieb) return { fertig: false, ungueltig: true };
  const k = schluesselVon(raum, betrieb, heute);
  const lauf = laufVon(raum, betrieb);
  const eintrag = FERTIG.get(k);
  const veraltet = !eintrag || jetzt - eintrag.zeit >= BR_NEUBERECHNUNG_MS;
  if (veraltet && !LAEUFT.has(lauf) && LAEUFT.size < BR_MAX_GLEICHZEITIG) {
    LAEUFT.set(lauf, true);
    STATISTIK.gestartet++;
    (async () => {
      try {
        const it = auswertungSchritte(mandant, heute);
        let r = it.next();
        while (!r.done) { await new Promise((weiter) => setImmediate(weiter)); r = it.next(); }
        await einfrieren(ablage, raum, betrieb, r.value);
        await aufraeumen(ablage, raum, betrieb, r.value.von.slice(0, 7));
        /* Vortage dieses Raums und Betriebs verwerfen; Obergrenze insgesamt. */
        for (const alt of [...FERTIG.keys()]) if (alt.startsWith(`${raum}\u0000${betrieb}\u0000`) && alt !== k) FERTIG.delete(alt);
        if (FERTIG.size >= BR_MAX_TAGE_GEMERKT) FERTIG.delete(FERTIG.keys().next().value);
        FERTIG.set(k, { wert: r.value, zeit: Date.now() });
        STATISTIK.fertig++;
      } catch { /* nicht gemerkt: der nächste Abruf versucht es neu */ }
      finally { LAEUFT.delete(lauf); }
    })();
  }
  if (eintrag) return { fertig: true, wert: eintrag.wert, berechnetUm: new Date(eintrag.zeit).toISOString() };
  return { fertig: false, ausgelastet: !LAEUFT.has(lauf) };
}

/** Nur für Prüfungen. */
export function auswertungenVergessen() { FERTIG.clear(); LAEUFT.clear(); EINGEFROREN.clear(); EINGEFROREN_AGG.clear(); AUFGERAEUMT.clear(); STATISTIK.gestartet = 0; STATISTIK.fertig = 0; }
export const auswertungStatistik = () => ({ ...STATISTIK, laeuft: LAEUFT.size });
