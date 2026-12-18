/* ==========================================================================
   INTELLIGENCE — F3 AUSFALL-VORSCHLAG, SERVERSEITIGER KERN (WP-I20 Teil 1)

   Planung oder Leitung nennt AUSDRÜCKLICH, wer an welchem Tag (oder in welchem kurzen Zeitraum) ausfällt.
   Der Kern rechnet dafür aus der Engine (ersatzKandidaten → ersatzVorschlaege → hindernisBefunde: Ruhezeit,
   Qualifikation, Verfügbarkeit, Schutzregeln) die Kandidaten für den Dienst, den die Person an dem Tag hätte
   (direkt zulässig; Near-Miss, an dem nur die Ruhezeit hindert) — als Vorschlag, noch keine Änderung.

   NICHT hier: Ein Sprachmodell wird nicht gerufen (kein Gateway, kein Anbieter); der Text ist immer „nicht
   verfügbar“. Es wird nichts eingeteilt, geschrieben oder versendet. Die Vorbereitung für offene Krankmeldungen
   (RB-5) bleibt, wie sie ist: Dies ist der ausdrückliche Weg, den Planung/Leitung selbst auslöst.

   Reihenfolge (jede Stufe verweigert im Zweifel):
   1  Schalter gatewayAn(schalter) — Vorgabe AUS (KI_AUS), vor allem anderen.
   2  Sitzung: Rolle, Person, Raum, Betrieb nur aus der Sitzung.
   3  Funktion F3 und Rolle gegen die Positivliste (leitung, planer — nie Schichtverantwortung, Betriebsrat,
      Betreiber, Kunde, Beschäftigte).
   4  Freigabe der Funktion (funktionenFreigegeben enthält "F3").
   5  Anfrage: nur { ausfaelle: [{ personId, von, bis? }] } — höchstens AUSFALL_GRENZEN.ausfaelle Ausfälle (30), je höchstens
      14 Tage, zusammen höchstens 100 Personentage (eine Grippewelle: 15 Ausfälle über je 5 Tage = 75); kein weiterer Schlüssel
      (kein Grund, keine Art, keine Rolle, kein Raum).
   6  Bestand nur über bestandFuerRolle (Rollensicht). Höchstens 400 Personen.
   7  Rechnung auf einer GEDACHTEN Kopie: die genannte Person fehlt an den genannten Tagen (neutral, ohne Grund,
      nur im Speicher), ebenso — nur als „fehlt“, nie als Kandidat — wer an dem Tag laut
      `ausgeschlossenAm` (Aufrufer, Pflicht; die Intelligence-Schicht liest keine Krankmeldungsfälle selbst,
      RB-5) auszuschließen ist. Sonst gilt die Engine unverändert (auch für Betriebsratsmitglieder). Die Personen werden nach Kennung geordnet (Ausgabe
      unabhängig von der Reihenfolge im Bestand);
      der Fall selbst, Abwesenheitsart, Grund, Notizen, Klärungsmarkierung und Betriebsrat-Mitglieder kommen
      nicht in die Ausgabe.
   8  Ausgabe: Kennungen, Name aus der Sicht, Dienstkürzel und -zeit, Punkte, Hinderung (Regelkennung),
      Spielraum und ruhezeit.ist in Minuten — nichts sonst. Deterministisch.
   9  Lösungswege (nur wenn es keinen direkten Kandidaten gibt; jeder vom Rechenkern einzeln durchgerechnet):
      Tauschkette (A übernimmt den Dienst des Ausfalls, B übernimmt A's bisherigen Dienst; beide Schritte
      „direkt zulässig“ nach der Engine) und, wenn weder ein Kandidat noch ein Weg bleibt, „nicht lösbar ohne
      Regelabweichung“ mit der betroffenen Ruheregel und dem Spielraum in Minuten. Teilung, Verschiebung, Bereitschaft,
      Mehrarbeit und der Weg über einen anderen Standort sind NICHT gebaut (Produktentscheidung offen, siehe
      docs/acc45/wp-i20-nachweis.md). Nichts wird eingeteilt; ein Weg ist ein Vorschlag.
   10 Folgeprüfung (wie der Planer, engine/einsatz.mjs folgeVorwaerts und planbefundeNeu): „direkt zulässig“ prüft nur den Ausfalltag.
      Wer dort einspringt, kann an den Tagen DANACH eine Regel verletzen, die am Ausfalltag noch niemand sieht — Dienste in Folge mit
      den schon geplanten Diensten, Nachtdienste in Folge, freie Sonntage im Jahr und Ersatzruhe (§ 11 ArbZG, auch über den
      Monatswechsel). Solche Personen stehen nicht unter „direkt“, sondern unter „nahe“ mit der Regelkennung (ohne Spielraum in
      Minuten); dasselbe gilt für beide Schritte einer Tauschkette. Nicht prüfbar heißt: nicht direkt (fail closed).
   ========================================================================== */
import { bestandFuerRolle } from "../../rechte.mjs";
import { addDays } from "../../regelwerk.mjs";
import { personTag, kontoPrognose, personenSpeicherUebernehmen } from "../../engine/plan.mjs";
import { mitTagesdatum } from "../../engine/zeit.mjs";
import { mitMerkmalen } from "../../engine/befunde.mjs";
import { ersatzKandidaten, ruheIst, KANDIDATEN_MAX } from "../../engine/ersatzfakten.mjs";
import { folgeVorwaerts, planbefundeNeu, nachtJahr } from "../../engine/einsatz.mjs";
import { neuesVorgabenBudget } from "../../vorgabenwirkung.mjs";
import { funktionEintrag, rolleDarf } from "../positivliste.mjs";
import { betriebIndexAusSitzung } from "../alias.mjs";
import { KiFehler } from "../fehler.mjs";
import { nachtraegeAmRand } from "../../berichtigung-rand.mjs";
import { nachgeben } from "../../nachgeben.mjs";

/* Kein Import aus gateway/*: Der Server-Graph (server/funktionen/ausfallvorschlag.mjs) darf das Gateway nicht erreichen
   (pruefungen/abnahme-c-schalter.test.js, D). Die Zwei-Ebenen-Regel ist dieselbe wie gatewayAn (gateway/schalter.mjs): beide
   Ebenen müssen genau "an" liefern; alles andere — auch ein Wurf — heißt aus. Der Fehler trägt dieselben Merkmale wie
   GatewayFehler("KI_AUS", …). Die Gleichheit pinnt pruefungen/intelligence-ausfallvorschlag.test.js („Schalter wie das Gateway“). */
const ebeneAn = (lies) => { try { return typeof lies === "function" && lies() === "an"; } catch { return false; } };
const zweiEbenenAn = (sch) => !!sch && ebeneAn(sch.prozess) && ebeneAn(sch.laufzeit);
const SCHALTER_AUS = Object.freeze({ prozess: () => "aus", laufzeit: () => "aus" });
class AusFehler extends KiFehler {
  constructor() { super("KI_INTERN", "Intelligence ist ausgeschaltet."); this.name = "GatewayFehler"; this.code = "KI_AUS"; }
}

export const F3_TEXT = "Der erklärende Text ist derzeit nicht verfügbar. Die Kandidaten unten sind vollständig und geprüft.";
export const F3_HINWEIS = "Vorschlag, noch keine Änderung";
export const AUSFALL_GRENZEN = Object.freeze({ ausfaelle: 30, tageJeAusfall: 14, tageGesamt: 100, personen: 400 });
/** Obergrenzen der Wegesuche je Ausfalltag (zählend statt nach der Uhr: gleiche Eingabe, gleiche Ausgabe). */
export const WEGE_GRENZEN = Object.freeze({ tauschpartner: 6, wege: 3 });

const TAG = /^\d{4}-\d{2}-\d{2}$/;
const istObj = (w) => !!w && typeof w === "object" && !Array.isArray(w);
const liste = (w) => (Array.isArray(w) ? w.filter(istObj) : []);
const tagGueltig = (s) => typeof s === "string" && TAG.test(s) && new Date(`${s}T00:00:00Z`).toISOString().slice(0, 10) === s;
const tageZwischen = (a, b) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86400000);
const gleich = (a, b) => a !== null && a !== undefined && b !== null && b !== undefined && String(a) === String(b);
const EINGABE = () => new KiFehler("KI_EINGABE", "Anfrage ungültig.");

/** Strenge Prüfung der Anfrage; liefert [{ personId, tage: [JJJJ-MM-TT…] }]. */
function anfrageLesen(anfrage) {
  if (!istObj(anfrage) || Object.keys(anfrage).some((k) => k !== "ausfaelle") || !Array.isArray(anfrage.ausfaelle)
    || anfrage.ausfaelle.length < 1 || anfrage.ausfaelle.length > AUSFALL_GRENZEN.ausfaelle) throw EINGABE();
  let gesamt = 0;
  const aus = anfrage.ausfaelle.map((a) => {
    if (!istObj(a) || Object.keys(a).some((k) => k !== "personId" && k !== "von" && k !== "bis")) throw EINGABE();
    if (!(typeof a.personId === "string" && a.personId.length > 0 && a.personId.length <= 64)) throw EINGABE();
    const bis = a.bis === undefined ? a.von : a.bis;
    if (!tagGueltig(a.von) || !tagGueltig(bis) || bis < a.von) throw EINGABE();
    const n = tageZwischen(a.von, bis) + 1;
    gesamt += n;
    if (n > AUSFALL_GRENZEN.tageJeAusfall || gesamt > AUSFALL_GRENZEN.tageGesamt) throw EINGABE();
    const tage = [];
    for (let d = a.von; d <= bis; d = addDays(d, 1)) tage.push(d);
    return { personId: a.personId, tage };
  });
  return aus;
}

function sichtVon(bestand, sitzung, idx) {
  const sb = bestandFuerRolle(bestand, { ...sitzung, betrieb: idx });
  const m = sb && Array.isArray(sb.mandanten) ? sb.mandanten[0] : null;
  if (!istObj(m)) throw new KiFehler("KI_NICHT_GEFUNDEN", "Nicht gefunden.");
  return m;
}

/* Rechenbare Arbeitskopie: nur Listen, die die Engine braucht; die Sicht bleibt unberührt. */
const nachKennung = (a, b) => (String(a.id) < String(b.id) ? -1 : String(a.id) > String(b.id) ? 1 : 0);
const rechenbar = (m) => ({ ...m, personen: liste(m.personen).sort(nachKennung), dienstarten: liste(m.dienstarten),
  abwesenheiten: liste(m.abwesenheiten), abweichungen: istObj(m.abweichungen) ? m.abweichungen : {},
  einspruenge: liste(m.einspruenge), qualifikationen: liste(m.qualifikationen), einheiten: liste(m.einheiten),
  einstellungen: istObj(m.einstellungen) ? m.einstellungen : {} });

const name = (p) => `${p.vorname ?? ""} ${p.nachname ?? ""}`.trim();


const dienstInfo = (da) => ({ id: String(da.id), kurz: typeof da.kurz === "string" ? da.kurz : (typeof da.name === "string" ? da.name : String(da.id)),
  beginn: da.start ?? null, ende: da.ende ?? null,
  ...(da.zweiterAbschnitt && da.zweiterAbschnitt.start && da.zweiterAbschnitt.ende ? { zweiter: { beginn: da.zweiterAbschnitt.start, ende: da.zweiterAbschnitt.ende } } : {}) });

/**
 * Folgeprüfung (Kopf, Punkt 10): Regelkennung, wenn die Übernahme von `da` am Tag `d` an späteren Tagen der Person oder in der Bilanz
 * (Nachtfolge, freie Sonntage, Ersatzruhe) einen neuen Befund auslöst; sonst null. `stand`: der gedachte Stand OHNE die Übernahme.
 * Kein eigenes Regelwerk: dieselben zwei Prüfungen wie Planer und Planungsassistent. Ein Fehler der Prüfung gilt als Hindernis.
 */
export function folgeHinderung(stand, p, d, da) {
  try {
    const f = folgeVorwaerts(stand, p, d, da, () => true);
    if (f) return "folge";
    /** @type {any} */
    const z = planbefundeNeu(stand, p, d, da, () => true);
    return z ? String(z.regel || "nichtPruefbar") : null;
  } catch { return "nichtPruefbar"; }
}

/**
 * Tauschketten der Tiefe 2 für den ausgefallenen Dienst `da` am Tag `d` (nur im Speicher auf Kopien gerechnet):
 * A (hat an dem Tag einen anderen Dienst X) übernimmt `da` — nur wenn die Engine A für `da` direkt zulässt, nachdem A
 * X abgegeben hat — und B übernimmt X — nur wenn die Engine B für X direkt zulässt, nachdem A `da` übernommen hat.
 * Reihenfolge: nach Personenkennung; höchstens WEGE_GRENZEN.tauschpartner geprüfte Partner, höchstens WEGE_GRENZEN.wege Wege.
 * Wer an dem Tag fehlt (Ausfall, offener Fall), hat in `gedacht` keinen Dienst und kommt nie als A oder B vor.
 * `vergeben`: Personen, die für einen anderen Ausfall der Anfrage am Tag d schon vorgemerkt sind (nie als A; als B scheiden sie aus,
 * weil sie in `gedacht` bereits einen Dienst haben).
 */
function tauschketten(gedacht, d, da, opt, vergeben = new Set()) {
  const wege = [];
  let geprueft = 0;
  for (const a of gedacht.personen) {
    if (wege.length >= WEGE_GRENZEN.wege || geprueft >= WEGE_GRENZEN.tauschpartner) break;
    if (vergeben.has(String(a.id))) continue;   // schon für einen anderen Ausfall dieser Anfrage vorgemerkt
    let xId = null;
    try { xId = personTag(gedacht, a, d).dienstId || null; } catch { xId = null; }
    const xda = xId ? gedacht.dienstarten.find((x) => gleich(x.id, xId)) : null;
    if (!xda || xda.posten || gleich(xda.id, da.id)) continue;
    geprueft++;
    /* Der Stand mit der Änderung an A: die Zwischenergebnisse aller anderen Personen gelten unverändert (kein neues Konto für 200 Personen). */
    const mitA = (wert) => {
      const st = { ...gedacht, abweichungen: { ...gedacht.abweichungen, [`${a.id}|${d}`]: wert } };
      personenSpeicherUebernehmen(gedacht, st, new Set([String(a.id)]));
      return st;
    };
    const ohneX = mitA("-");
    if (!ersatzKandidaten(ohneX, d, String(da.id), opt).direkt.some((c) => gleich(c.personId, a.id))) continue;
    if (folgeHinderung(ohneX, a, d, da)) continue;
    const mitDa = mitA(String(da.id));
    const pb = ersatzKandidaten(mitDa, d, String(xda.id), opt).direkt.filter((c) => !gleich(c.personId, a.id))
      .map((c) => gedacht.personen.find((x) => gleich(x.id, c.personId))).find((x) => x && !folgeHinderung(mitDa, x, d, xda));
    if (!pb) continue;
    wege.push({ weg: "tauschkette", schritte: [
      { personId: String(a.id), name: name(a), uebernimmt: dienstInfo(da), ruheIstMin: ruheIst(ohneX, a, d, da) },
      { personId: String(pb.id), name: name(pb), uebernimmt: dienstInfo(xda), ruheIstMin: ruheIst(mitDa, pb, d, xda) }] });
  }
  return wege;
}

/**
 * @param {{
 *   sitzung: { rolle: string, person: string, bestand: string, betrieb?: number|string },
 *   anfrage: { ausfaelle: { personId: string, von: string, bis?: string }[] },
 *   heute: string,
 *   ladeBestand: (raum: string) => any|Promise<any>,
 *   ausgeschlossenAm: (sicht: any, tag: string) => Iterable<string|number>,   // Pflicht: Personen, die an dem Tag nie Kandidat sind
 *   schalter?: { prozess: () => unknown, laufzeit: () => unknown },
 *   funktionenFreigegeben?: Iterable<string>,
 * }} o
 */
export async function ausfallVorschlag(o) {
  const schalter = (o && o.schalter) || SCHALTER_AUS;
  if (!zweiEbenenAn(schalter)) throw new AusFehler();
  const sitzung = o.sitzung;
  if (!istObj(sitzung) || typeof sitzung.rolle !== "string" || typeof sitzung.person !== "string" || typeof sitzung.bestand !== "string"
    || !sitzung.person || !sitzung.bestand) throw new KiFehler("KI_NICHT_ANGEMELDET", "Nicht angemeldet.");
  if (!rolleDarf(funktionEintrag("F3"), sitzung.rolle)) throw new KiFehler("KI_ROLLE", "Diese Rolle darf die Funktion nicht auslösen.");
  if (!new Set(o.funktionenFreigegeben || []).has("F3")) throw new KiFehler("KI_FUNKTION", "Diese Funktion ist nicht freigeschaltet.");
  const ausfaelle = anfrageLesen(o.anfrage);
  if (!tagGueltig(o.heute)) throw EINGABE();
  /* Fail closed: ohne die Ausschlussfunktion (offene Fälle gehören nicht in diese Schicht) wird nichts gerechnet. */
  if (typeof o.ausgeschlossenAm !== "function") throw new KiFehler("KI_INTERN", "Verdrahtung unvollständig.");

  const bestand = await o.ladeBestand(sitzung.bestand);
  const idx = betriebIndexAusSitzung(sitzung, bestand);
  if (idx === null) throw new KiFehler("KI_NICHT_GEFUNDEN", "Nicht gefunden.");
  const sicht = sichtVon(bestand, sitzung, idx);
  if (liste(sicht.personen).length > AUSFALL_GRENZEN.personen) throw EINGABE();

  const r = rechenbar(sicht);
  const person = (id) => r.personen.find((x) => gleich(x.id, id));
  const vomFall = new Map();   // Tag → Kennungen mit offenem Fall (ein Aufruf je Tag, nicht je Person)
  const imFallAm = (d) => {
    if (!vomFall.has(d)) {
      let l; try { l = [...o.ausgeschlossenAm(sicht, d)]; } catch { throw new KiFehler("KI_INTERN", "Ausschluss nicht berechenbar."); }
      vomFall.set(d, new Set(l.map(String)));
    }
    return vomFall.get(d);
  };

  /* Aufgaben: jede Person und jeder Tag nur einmal (Wiederholung bekommt dieselbe Antwort, nie einen zweiten Ersatz), Reihenfolge der
     Rechnung nach Tag, dann Kennung; die Ausgabe folgt danach wieder der Anfrage. */
  const schluessel = (pid, d) => `${String(pid)}|${d}`;
  const aufgaben = new Map();
  for (const a of ausfaelle) if (person(a.personId)) for (const d of a.tage) if (!aufgaben.has(schluessel(a.personId, d))) aufgaben.set(schluessel(a.personId, d), { personId: a.personId, d });
  const reihe = [...aufgaben.values()].sort((x, y) => (x.d < y.d ? -1 : x.d > y.d ? 1 : String(x.personId) < String(y.personId) ? -1 : String(x.personId) > String(y.personId) ? 1 : 0));
  const stapel = reihe.length > 1;
  /* Gedacht für die ganze Anfrage: genau die genannten Personen fehlen an den genannten Tagen (neutral, nur im Speicher). */
  const ausfallAbw = ausfaelle.filter((a) => person(a.personId))
    .map((a, i) => ({ id: `f3-gedacht-a${i}`, personId: a.personId, art: "abwesend", von: a.tage[0], bis: a.tage[a.tage.length - 1] }));
  const vorgemerkt = {};   // "Person|Tag" → Dienstkennung: für einen früheren Ausfall dieser Anfrage als eingeteilt gedacht
  /* Grundstand der Anfrage (nur die genannten Ausfälle): Soll, Ist, Nächte und Konto je Person werden je Monat EINMAL gerechnet und in die
     Stände der einzelnen Ausfalltage übernommen — ausgenommen, wer dort anders dasteht (offener Fall am Tag, Vormerkung). */
  const grund = { ...r, abwesenheiten: [...r.abwesenheiten, ...ausfallAbw] };
  const vorbereitet = new Set();
  const grundRechnen = (d) => {
    const ym = d.slice(0, 7);
    if (vorbereitet.has(ym)) return;
    vorbereitet.add(ym);
    for (const q of r.personen) { kontoPrognose(grund, q, ym); nachtJahr(grund, q, Number(ym.slice(0, 4))); }
  };
  const vorgabenBudget = neuesVorgabenBudget();   // WP-I5: ein Budget für alle Ausfalltage dieser Anfrage
  const ergebnisAn = new Map();

  const rechneEinen = ({ personId, d }) => mitTagesdatum(o.heute, () => mitMerkmalen(() => false, () => {
    const p = person(personId);
    const kopf = { personId, datum: d, hinweis: F3_HINWEIS };
    /* Der Dienst, den die Person ohne den Ausfall hätte: die Sicht ohne ihre Abwesenheiten am Tag. */
    const ohneAbw = { ...r, abwesenheiten: r.abwesenheiten.filter((x) => !gleich(x.personId, p.id)) };
    let dienstId = null;
    try { dienstId = personTag(ohneAbw, p, d).dienstId || null; } catch { dienstId = null; }
    const da = dienstId ? r.dienstarten.find((x) => gleich(x.id, dienstId)) : null;
    if (!da) return { ...kopf, name: name(p), status: "kein_dienst", dienst: null, direkt: [], nahe: [], wege: [], abweichung: null };
    /* Gedacht: die genannten Personen fehlen (auch in anderen Ausfällen der Anfrage), dazu wer an dem Tag einen offenen Fall hat; die
       schon vorgemerkten Einteilungen früherer Ausfälle gelten. */
    const imFall = imFallAm(d);
    const fehlen = r.personen.filter((q) => !gleich(q.id, p.id) && imFall.has(String(q.id)));
    grundRechnen(d);
    const gedacht = { ...r, abwesenheiten: [...r.abwesenheiten, ...ausfallAbw, ...fehlen.map((q, i) => ({ id: `f3-gedacht-${i}`, personId: q.id, art: "abwesend", von: d, bis: d }))],
      abweichungen: Object.keys(vorgemerkt).length ? { ...r.abweichungen, ...vorgemerkt } : r.abweichungen };
    personenSpeicherUebernehmen(grund, gedacht, new Set([...fehlen.map((q) => String(q.id)), ...Object.keys(vorgemerkt).map((x) => x.slice(0, x.lastIndexOf("|")))]));
    try {
      const k = ersatzKandidaten(gedacht, d, String(da.id), { vorgabenBudget, nachtraege: nachtraegeAmRand() });
      /* Folgeprüfung (Punkt 10): wer am Ausfalltag zulässig ist, aber danach eine Regel verletzte, ist kein direkter Kandidat. */
      const direkt = [], mitFolge = [];
      for (const c of k.direkt.slice(0, KANDIDATEN_MAX)) {
        const q = person(c.personId);
        const eintrag = { personId: String(c.personId), name: name(q), punkte: c.punkte };
        const regel = folgeHinderung(gedacht, q, d, da);
        if (regel) mitFolge.push({ ...eintrag, hinderung: regel, spielraumMin: null, ruheIstMin: ruheIst(gedacht, q, d, da) });
        else direkt.push({ ...eintrag, ruheIstMin: ruheIst(gedacht, q, d, da) });
      }
      const nahe = [...k.nahe.map((c) => ({ personId: String(c.personId), name: name(person(c.personId)), punkte: c.punkte, hinderung: c.hinderung,
        spielraumMin: c.spielraumMin, ruheIstMin: c.ruheVorMin })), ...mitFolge].slice(0, KANDIDATEN_MAX);
      /* Nur ohne direkten Kandidaten: Tauschketten; bleibt auch dann nichts, die Aussage „nicht lösbar ohne Regelabweichung“. */
      let wege = [], wegeFehler = false;
      if (!direkt.length) {
        const vergeben = new Set(Object.keys(vorgemerkt).filter((x) => x.endsWith(`|${d}`)).map((x) => x.slice(0, -(d.length + 1))));
        try { wege = tauschketten(gedacht, d, da, { vorgabenBudget, nachtraege: nachtraegeAmRand() }, vergeben); } catch { wege = []; wegeFehler = true; }
      }
      /* Ein Fehler der Wegesuche ist keine Aussage „nicht lösbar“: dann bleibt es bei Kandidaten und Near-Miss. */
      const abweichung = direkt.length || wege.length || wegeFehler ? null
        : { aussage: "nicht_loesbar_ohne_regelabweichung", regel: nahe.length ? nahe[0].hinderung : null, spielraumMin: nahe.length ? nahe[0].spielraumMin : null };
      /* Stapel: der erste Vorschlag gilt für die folgenden Ausfälle als eingeteilt (nur im Speicher, Punkt 11). */
      if (stapel) {
        if (direkt.length) { vorgemerkt[`${direkt[0].personId}|${d}`] = String(da.id); direkt[0].vorgemerkt = true; }
        else if (wege.length) {
          for (const st of wege[0].schritte) vorgemerkt[`${st.personId}|${d}`] = st.uebernimmt.id;
          wege[0].vorgemerkt = true;
        }
      }
      return { ...kopf, name: name(p), status: "ok", dienst: dienstInfo(da), direkt, nahe, wege, abweichung };
    } catch { return { ...kopf, name: name(p), status: "nicht_rechenbar", dienst: null, direkt: [], nahe: [], wege: [], abweichung: null }; }
  }));

  for (const a of reihe) {
    /* Jeder Ausfalltag ist ein Stück Rechenarbeit am Stück; dazwischen darf die Ereignisschleife andere Anfragen bedienen. */
    if (ergebnisAn.size) await nachgeben();
    ergebnisAn.set(schluessel(a.personId, a.d), rechneEinen(a));
  }

  const ergebnisse = [];
  const geliefert = new Set();
  for (const a of ausfaelle) {
    const p = person(a.personId);
    for (const d of a.tage) {
      const kopf = { personId: a.personId, datum: d, hinweis: F3_HINWEIS };
      if (!p) { ergebnisse.push({ ...kopf, name: null, status: "unbekannt", dienst: null, direkt: [], nahe: [], wege: [], abweichung: null }); continue; }
      const e = ergebnisAn.get(schluessel(a.personId, d));
      ergebnisse.push(geliefert.has(schluessel(a.personId, d)) ? structuredClone(e) : e);
      geliefert.add(schluessel(a.personId, d));
    }
  }
  return { funktion: "F3", quelle: "berechnet", zusammenfassung: { verfuegbar: false, text: F3_TEXT }, ergebnisse };
}
