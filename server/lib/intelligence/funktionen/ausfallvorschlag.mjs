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
   6  Bestand nur über bestandFuerRolle (Rollensicht). Höchstens 3000 Personen.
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
      Tauschkette (Tiefe 2), Bereitschaft/Rufbereitschaft, Standortwechsel/Springerpool (nur innerhalb der
      Rollensicht), Teilung der Schicht (2 Hälften ≥ 120 Min.), Verschiebung von Beginn/Ende (gedeckelt,
      Standard ±60 Min. oder einstellungen.maxVerschiebungMin ≤ 180) und Mehrarbeit (nur bei ausdrücklich
      rein betrieblicher Grenze maxDiensteWocheBetrieb, strikt innerhalb § 3 ArbZG ≤ 48 h/Woche und
      Stundenkonto-Grenzen). Wenn weder ein Kandidat noch ein Weg bleibt: „nicht lösbar ohne Regelabweichung“
      mit der betroffenen Ruheregel und dem Spielraum in Minuten. Nichts wird eingeteilt; ein Weg ist ein Vorschlag.
   10 Folgeprüfung (wie der Planer, engine/einsatz.mjs folgeVorwaerts und planbefundeNeu): „direkt zulässig“ prüft nur den Ausfalltag.
      Wer dort einspringt, kann an den Tagen DANACH eine Regel verletzen, die am Ausfalltag noch niemand sieht — Dienste in Folge mit
      den schon geplanten Diensten, Nachtdienste in Folge, freie Sonntage im Jahr und Ersatzruhe (§ 11 ArbZG, auch über den
      Monatswechsel). Solche Personen stehen nicht unter „direkt“, sondern unter „nahe“ mit der Regelkennung (ohne Spielraum in
      Minuten); dasselbe gilt für beide Schritte einer Tauschkette. Nicht prüfbar heißt: nicht direkt (fail closed).
   ========================================================================== */
import { bestandFuerRolle } from "../../rechte.mjs";
import { addDays, toMin, pad, dauer, dauerAm } from "../../regelwerk.mjs";
import { rufbereitschaft, einheitAm } from "../../fachpruefung.mjs";
import { bereitschaftIndex } from "../../modul-bereitschaftsdienst.mjs";
import { mehrarbeitWirksam, MEHRARBEIT } from "../../planer-mehrarbeit.mjs";
import { kontoGrenzen } from "../../kontogrenzen.mjs";
import { anheftungenLesen, anheftungSperrt } from "../../engine/anheften.mjs";
import { personTag, kontoPrognose, personenSpeicherUebernehmen, abwesenheitAm } from "../../engine/plan.mjs";
import { mitTagesdatum } from "../../engine/zeit.mjs";
import { mitMerkmalen } from "../../engine/befunde.mjs";
import { ersatzKandidaten, ruheIst, ruheZuNachbarn, KANDIDATEN_MAX } from "../../engine/ersatzfakten.mjs";
import { nachtJahr, folgeHinderung, hindernisBefunde, istRuheGeteilt, stufeRang, wochenStundenGeplant } from "../../engine/einsatz.mjs";
import { neuesVorgabenBudget, vorgabenBefunde } from "../../vorgabenwirkung.mjs";
import { funktionEintrag, rolleDarf } from "../positivliste.mjs";
import { betriebIndexAusSitzung } from "../alias.mjs";
import { sperrlisteBilden, leckPruefen, bekannteAliasPlatzhalterEntfernen } from "../leckpruefung.mjs";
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
export const AUSFALL_GRENZEN = Object.freeze({ ausfaelle: 30, tageJeAusfall: 14, tageGesamt: 100, personen: 3000 });
/** Obergrenzen der Wegesuche je Ausfalltag (zählend statt nach der Uhr: gleiche Eingabe, gleiche Ausgabe). */
export const WEGE_GRENZEN = Object.freeze({ tauschpartner: 6, wege: 3 });
export const WEGE_ARTEN = Object.freeze(["tauschkette", "bereitschaft", "standortwechsel", "teilung", "verschiebung", "mehrarbeit"]);
export const VERSCHIEBUNG_GRENZEN = Object.freeze({ standardMaxMin: 60, absolutMaxMin: 180, schrittMin: 30 });
export const TEILUNG_GRENZEN = Object.freeze({ dienstMin: 240, haelfteMin: 120 });

const fremdeSitzung = (s) => s.demo === true || s.nurSicherung === true || s.intelligence === true || s.platzhalter === true || s.support === true;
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
 * Folgeprüfung (Kopf, Punkt 10): einzige Quelle in server/lib/engine/einsatz.mjs (re-exportiert für bestehende Aufrufer).
 */
export { folgeHinderung };

/**
 * Tauschketten der Tiefe 2 für den ausgefallenen Dienst `da` am Tag `d` (nur im Speicher auf Kopien gerechnet):
 * A (hat an dem Tag einen anderen Dienst X) übernimmt `da` — nur wenn die Engine A für `da` direkt zulässt, nachdem A
 * X abgegeben hat — und B übernimmt X — nur wenn die Engine B für X direkt zulässt, nachdem A `da` übernommen hat.
 * Reihenfolge: nach Personenkennung; höchstens WEGE_GRENZEN.tauschpartner geprüfte Partner, höchstens WEGE_GRENZEN.wege Wege.
 * Wer an dem Tag fehlt (Ausfall, offener Fall), hat in `gedacht` keinen Dienst und kommt nie als A oder B vor.
 * `vergeben`: Personen, die für einen anderen Ausfall der Anfrage am Tag d schon vorgemerkt sind (nie als A; als B scheiden sie aus,
 * weil sie in `gedacht` bereits einen Dienst haben).
 */
function tauschketten(gedacht, d, da, opt, vergeben = new Set(), maxWege = WEGE_GRENZEN.wege) {
  const wege = [];
  let geprueft = 0;
  for (const a of gedacht.personen) {
    if (wege.length >= maxWege || geprueft >= WEGE_GRENZEN.tauschpartner) break;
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

const uhrText = (min) => {
  const m = ((min % 1440) + 1440) % 1440;
  return `${pad(Math.floor(m / 60))}:${pad(m % 60)}`;
};
const eindeutigeKennung = (dienstarten, basis) => {
  const belegt = new Set(dienstarten.map((x) => String(x.id)));
  let id = basis;
  let n = 0;
  while (belegt.has(id)) { n += 1; id = `${basis}${n}`; }
  return id;
};
const dienstOhneTag = (gedacht, p, d) => {
  try { return personTag(gedacht, p, d).dienstId || null; } catch { return null; }
};
const direktUndFolgeOk = (stand, p, d, da, opt) => ersatzKandidaten(stand, d, String(da.id), opt).direkt
  .some((c) => gleich(c.personId, p.id)) && !folgeHinderung(stand, p, d, da);
/** Prüft interne Vorgaben gegen die originale Dienstart-Kennung (damit synthetische Teil-/Verschub-IDs keine Vorgabe umgehen). */
const vorgabeOkFuerOriginal = (stand, p, d, daMitOrigId, opt) => {
  if (stand.vorgaben === undefined || (Array.isArray(stand.vorgaben) && !stand.vorgaben.length)) return true;
  const bef = vorgabenBefunde(stand, p, d, daMitOrigId, {
    dienstAm: (x, t) => dienstOhneTag(stand, x, t),
    einheitAm,
    abwesendAm: (x, t) => { const ab = abwesenheitAm(stand, x.id, t); return ab ? ab.art : null; },
    budget: opt && opt.vorgabenBudget,
  });
  return !bef.some((b) => stufeRang(b.stufe) >= 2);
};

/** Bereitschaft / Rufbereitschaft am Tag `d` (nur Dienstart mit rufbereitschaft(), sauber im Stand freigestellt;
    offene Rufbereitschafts-Lücke wird ausdrücklich gemeldet). Modul-Einträge in `bereitschaft` werden fail-closed
    nicht ohne definiertes Umbuchungsmodell freigegeben (keine Doppelbelegung). */
function bereitschaftWege(gedacht, ausfallP, d, da, opt, vergeben, maxWege) {
  const wege = [];
  if (maxWege <= 0) return wege;
  const anh = anheftungenLesen(gedacht);
  const bdIdx = bereitschaftIndex(gedacht);
  const vortag = addDays(d, -1);
  for (const q of gedacht.personen) {
    if (wege.length >= maxWege) break;
    if (gleich(q.id, ausfallP.id) || vergeben.has(String(q.id)) || q.imSchichtdienst === false) continue;
    if (anheftungSperrt(anh, q.id, d)) continue;
    const hatModul = (bdIdx.nachPerson.get(q.id) || bdIdx.nachPerson.get(String(q.id)) || []).some((e) => {
      if (!e) return false;
      if (e.tag === d) return true;
      if (e.tag !== vortag) return false;
      /* Vor `toMin` auf String prüfen, da `toMin(undefined)` 0 liefert; nicht-normierte/fehlende Zeiten blocken fail-closed. */
      if (!istObj(e.eintrag) || typeof e.eintrag.beginn !== "string" || typeof e.eintrag.ende !== "string") return true;
      const b = toMin(e.eintrag.beginn);
      const en = toMin(e.eintrag.ende);
      return !Number.isFinite(b) || !Number.isFinite(en) || en <= b;
    });
    if (hatModul) continue;
    const curId = dienstOhneTag(gedacht, q, d);
    const curDa = curId ? gedacht.dienstarten.find((x) => gleich(x.id, curId)) : null;
    if (!curDa || !rufbereitschaft(curDa)) continue;
    const frei = { ...gedacht, abweichungen: { ...gedacht.abweichungen, [`${q.id}|${d}`]: "-" } };
    personenSpeicherUebernehmen(gedacht, frei, new Set([String(q.id)]));
    if (!direktUndFolgeOk(frei, q, d, da, opt)) continue;
    wege.push({
      weg: "bereitschaft",
      offeneLuecke: { art: "rufbereitschaft", dienst: dienstInfo(curDa) },
      hinweis: "Rufbereitschaft wird frei und muss neu besetzt werden.",
      schritte: [{ personId: String(q.id), name: name(q), uebernimmt: dienstInfo(da), ruheIstMin: ruheIst(frei, q, d, da) }],
    });
  }
  return wege;
}

/** Fügt einen eintägigen Einheitswechsel in die Zugehörigkeitshistorie ein, ohne Vergangenheit oder Zukunft zu überschreiben. */
export function zugehoerigkeitFuerTag(historie, d, zielEinheitId, rueckEinheitId) {
  const folge = addDays(d, 1);
  const quelle = Array.isArray(historie) ? historie.filter((z) => istObj(z)) : [];
  const hatFolgeEintrag = quelle.some((z) => z.ab === folge);
  const vor = [], nach = [];
  for (const z of quelle) {
    if (z.ab === d) continue;
    if (!z.ab || z.ab < d) vor.push(z);
    else nach.push(z);
  }
  const aus = [...vor, { ab: d, einheitId: zielEinheitId }];
  if (!hatFolgeEintrag) aus.push({ ab: folge, einheitId: rueckEinheitId ?? null });
  aus.push(...nach);
  return aus;
}

/** Anderer Standort oder Springerpool innerhalb der Rollensicht des eigenen Betriebs (nur mit voller Engine-Prüfung). */
function standortWege(gedacht, ausfallP, d, da, opt, vergeben, maxWege) {
  const wege = [];
  if (maxWege <= 0) return wege;
  const einheitById = new Map(gedacht.einheiten.map((e) => [String(e.id), e]));
  const zielEinheitId = da.einheitId !== undefined && da.einheitId !== null ? String(da.einheitId)
    : (() => { try { const e = einheitAm(ausfallP, d); return e !== null && e !== undefined ? String(e) : null; } catch { return null; } })();
  if (!zielEinheitId) return wege;
  const zielEinheit = einheitById.get(zielEinheitId) || null;
  const zielStandort = zielEinheit && zielEinheit.standortId !== undefined && zielEinheit.standortId !== null
    ? String(zielEinheit.standortId) : null;
  const anh = anheftungenLesen(gedacht);
  for (let qi = 0; qi < gedacht.personen.length; qi++) {
    if (wege.length >= maxWege) break;
    const q = gedacht.personen[qi];
    if (gleich(q.id, ausfallP.id) || vergeben.has(String(q.id)) || q.imSchichtdienst === false) continue;
    if (anheftungSperrt(anh, q.id, d) || abwesenheitAm(gedacht, q.id, d) || dienstOhneTag(gedacht, q, d)) continue;
    const qEinheitRaw = (() => { try { return einheitAm(q, d); } catch { return q.bereich ?? null; } })();
    const qEinheitId = qEinheitRaw !== null && qEinheitRaw !== undefined ? String(qEinheitRaw) : null;
    const qEinheit = qEinheitId ? einheitById.get(qEinheitId) || null : null;
    const qStandort = qEinheit && qEinheit.standortId !== undefined && qEinheit.standortId !== null
      ? String(qEinheit.standortId) : null;
    const andererStandort = zielStandort !== null && qStandort !== null && qStandort !== zielStandort;
    const istPool = !!(q.springer === true || (qEinheit && qEinheit.pool === true));
    if (!andererStandort && !istPool) continue;
    if (qEinheitId === zielEinheitId) continue;
    /* Warme Einzelprüfungen (O(1)) vor Kopie von `mitZiel` / folgeHinderung / Gesamtsuche. */
    if (ruheZuNachbarn(gedacht, q, d, da).verletzt) continue;
    const qKopie = { ...q, zugehoerigkeit: zugehoerigkeitFuerTag(q.zugehoerigkeit, d, zielEinheitId, qEinheitId) };
    const planOhne = istObj(gedacht.bereichsPlan) ? (() => {
      const bp = { ...gedacht.bereichsPlan };
      delete bp[`${q.id}|${d}`];
      return bp;
    })() : gedacht.bereichsPlan;
    const personenKopie = gedacht.personen.slice();
    personenKopie[qi] = qKopie;
    const mitZiel = {
      ...gedacht,
      personen: personenKopie,
      ...(planOhne !== undefined ? { bereichsPlan: planOhne } : {}),
    };
    if (ruheZuNachbarn(mitZiel, qKopie, d, da).verletzt) continue;
    if (hindernisBefunde(mitZiel, qKopie, d, da, opt).some((b) => !istRuheGeteilt(b) && stufeRang(b.stufe) >= 2)) continue;
    if (folgeHinderung(mitZiel, qKopie, d, da)) continue;
    personenSpeicherUebernehmen(gedacht, mitZiel, new Set([String(q.id)]));
    if (!ersatzKandidaten(mitZiel, d, String(da.id), opt).direkt.some((c) => gleich(c.personId, qKopie.id))) continue;
    wege.push({ weg: "standortwechsel", pool: istPool, schritte: [
      { personId: String(q.id), name: name(q), uebernimmt: dienstInfo(da), ruheIstMin: ruheIst(mitZiel, qKopie, d, da) }] });
  }
  return wege;
}

export const pauseFuerDauerMin = (min) => (min > 540 ? 45 : min > 360 ? 30 : 0);
/** Explizite Positivliste für synthetische Teil-/Verschub-Dienstarten (keine doppelten Pausen, Zuschläge oder Pauschalen). */
function dienstHaelfte(da, id, kurz, start, ende, minuten) {
  return {
    id, kurz, name: kurz, start, ende, pause: pauseFuerDauerMin(minuten), posten: false,
    ...(da.mindest ? { mindest: da.mindest } : {}),
    ...(Array.isArray(da.qualifikationen) ? { qualifikationen: da.qualifikationen } : {}),
    ...(Array.isArray(da.aufgaben) ? { aufgaben: da.aufgaben } : {}),
    ...(da.einheitId !== undefined ? { einheitId: da.einheitId } : {}),
    ...(da.bereich !== undefined ? { bereich: da.bereich } : {}),
    ...(da.fachkraft !== undefined ? { fachkraft: da.fachkraft } : {}),
    ...(da.form !== undefined ? { form: da.form } : {}),
  };
}

/** Schichtteilung in zwei Hälften (je mindestens TEILUNG_GRENZEN.haelfteMin Minuten), beide einzeln von der Engine geprüft. */
function teilungsWege(gedacht, ausfallP, d, da, opt, vergeben, maxWege) {
  const wege = [];
  if (maxWege <= 0 || da.posten || da.zweiterAbschnitt || rufbereitschaft(da) || !da.start || !da.ende) return wege;
  const startMin = toMin(da.start), endRaw = toMin(da.ende);
  if (!Number.isFinite(startMin) || !Number.isFinite(endRaw) || endRaw === startMin) return wege;
  const gesamtMin = endRaw > startMin ? endRaw - startMin : (endRaw + 1440) - startMin;
  if (gesamtMin < TEILUNG_GRENZEN.dienstMin) return wege;
  const halbMin = Math.round(gesamtMin / 60) * 30;
  const restMin = gesamtMin - halbMin;
  if (halbMin < TEILUNG_GRENZEN.haelfteMin || restMin < TEILUNG_GRENZEN.haelfteMin) return wege;
  /* Fail closed: Begänne die zweite Hälfte erst am Folgetag (≥ 24:00), prüfte fenster(d, daB) sie 24 h zu früh (§ 5 ArbZG). */
  if (startMin + halbMin >= 1440) return wege;
  const mitte = uhrText(startMin + halbMin);
  const idA = eindeutigeKennung(gedacht.dienstarten, "__f3_teil_a__");
  const idB = eindeutigeKennung([...gedacht.dienstarten, { id: idA }], "__f3_teil_b__");
  const basisKurz = typeof da.kurz === "string" ? da.kurz : (typeof da.name === "string" ? da.name : String(da.id));
  const daA = dienstHaelfte(da, idA, `${basisKurz} 1/2`, da.start, mitte, halbMin);
  const daB = dienstHaelfte(da, idB, `${basisKurz} 2/2`, mitte, da.ende, restMin);
  const mitTeilen = { ...gedacht, dienstarten: [...gedacht.dienstarten, daA, daB] };
  personenSpeicherUebernehmen(gedacht, mitTeilen, new Set());
  const kandA = ersatzKandidaten(mitTeilen, d, idA, opt).direkt
    .map((c) => gedacht.personen.find((x) => gleich(x.id, c.personId)))
    .filter((q) => q && !gleich(q.id, ausfallP.id) && !vergeben.has(String(q.id))
      && vorgabeOkFuerOriginal(mitTeilen, q, d, { ...daA, id: da.id }, opt) && !folgeHinderung(mitTeilen, q, d, daA));
  for (const p1 of kandA) {
    if (wege.length >= maxWege) break;
    const mitP1 = { ...mitTeilen, abweichungen: { ...mitTeilen.abweichungen, [`${p1.id}|${d}`]: idA } };
    personenSpeicherUebernehmen(mitTeilen, mitP1, new Set([String(p1.id)]));
    const p2 = ersatzKandidaten(mitP1, d, idB, opt).direkt
      .map((c) => gedacht.personen.find((x) => gleich(x.id, c.personId)))
      .find((q) => q && !gleich(q.id, ausfallP.id) && !gleich(q.id, p1.id) && !vergeben.has(String(q.id))
        && vorgabeOkFuerOriginal(mitP1, q, d, { ...daB, id: da.id }, opt) && !folgeHinderung(mitP1, q, d, daB));
    if (!p2) continue;
    wege.push({ weg: "teilung", schritte: [
      { personId: String(p1.id), name: name(p1), uebernimmt: { id: String(da.id), kurz: daA.kurz, beginn: daA.start, ende: daA.ende, pauseMin: daA.pause }, ruheIstMin: ruheIst(mitTeilen, p1, d, daA) },
      { personId: String(p2.id), name: name(p2), uebernimmt: { id: String(da.id), kurz: daB.kurz, beginn: daB.start, ende: daB.ende, pauseMin: daB.pause }, ruheIstMin: ruheIst(mitP1, p2, d, daB) }] });
  }
  return wege;
}

/** Verschiebung von Beginn und Ende NUR für den Ausfalltag (synthetische Dienstart; Vortag und Folgetage bleiben auf Original-`da`, § 5 ArbZG). */
function verschiebungsWege(gedacht, ausfallP, d, da, opt, vergeben, maxWege) {
  const wege = [];
  if (maxWege <= 0 || da.posten || da.zweiterAbschnitt || rufbereitschaft(da) || !da.start || !da.ende) return wege;
  const roh = gedacht.einstellungen ? gedacht.einstellungen.maxVerschiebungMin : undefined;
  if (roh !== undefined && roh !== null && (typeof roh !== "number" || !Number.isInteger(roh) || roh < 0)) return wege;
  const rohMax = roh === undefined || roh === null ? VERSCHIEBUNG_GRENZEN.standardMaxMin : roh;
  if (rohMax <= 0) return wege;
  const maxMin = Math.min(rohMax, VERSCHIEBUNG_GRENZEN.absolutMaxMin);
  const startMin = toMin(da.start), endMin = toMin(da.ende);
  if (!Number.isFinite(startMin) || !Number.isFinite(endMin) || endMin === startMin) return wege;
  const gleicherTag = endMin > startMin;
  const origDauer = dauer(da);
  const deltas = [];
  for (let s = VERSCHIEBUNG_GRENZEN.schrittMin; s <= maxMin; s += VERSCHIEBUNG_GRENZEN.schrittMin) {
    deltas.push(s, -s);
  }
  const gesehen = new Set();
  const idV = eindeutigeKennung(gedacht.dienstarten, "__f3_verschub__");
  for (const delta of deltas) {
    if (wege.length >= maxWege) break;
    /* Fail closed: Ein Überlauf über Mitternacht ließe fenster(d, daV) den Dienst 24 h zu früh prüfen (§ 5 ArbZG). */
    if (gleicherTag ? (startMin + delta < 0 || endMin + delta > 1440)
      : (startMin + delta < 0 || startMin + delta >= 1440 || endMin + delta <= 0 || endMin + delta > 1440)) continue;
    const daV = { ...da, id: idV, start: uhrText(startMin + delta), ende: uhrText(endMin + delta) };
    if (dauer(daV) !== origDauer) continue;
    const mitV = { ...gedacht, dienstarten: [...gedacht.dienstarten, daV] };
    personenSpeicherUebernehmen(gedacht, mitV, new Set());
    const kand = ersatzKandidaten(mitV, d, idV, opt).direkt
      .map((c) => gedacht.personen.find((x) => gleich(x.id, c.personId)))
      .filter((q) => q && !gleich(q.id, ausfallP.id) && !vergeben.has(String(q.id)) && !gesehen.has(String(q.id))
        && vorgabeOkFuerOriginal(mitV, q, d, { ...daV, id: da.id }, opt) && !folgeHinderung(mitV, q, d, daV))
      .sort(nachKennung);
    for (const q of kand) {
      if (wege.length >= maxWege) break;
      gesehen.add(String(q.id));
      wege.push({ weg: "verschiebung", verschiebungMin: delta, schritte: [
        { personId: String(q.id), name: name(q), uebernimmt: { ...dienstInfo(daV), id: String(da.id) }, ruheIstMin: ruheIst(mitV, q, d, daV) }] });
    }
  }
  return wege;
}

/** Mehrarbeit nur bei ausdrücklich gesetztem Opt-in (planerMehrarbeit.dienste > 0) und ausschließlich rein betrieblicher Grenze
    (maxDiensteWocheBetrieb), strikt innerhalb § 3 ArbZG (≤ 48 h/Woche) und definierter Kontogrenzen (fail closed bei fehlender Prognose/Grenze). */
function mehrarbeitWege(gedacht, ausfallP, d, da, opt, vergeben, maxWege, imFall = new Set()) {
  const wege = [];
  if (maxWege <= 0) return wege;
  const ki = gedacht.einstellungen && istObj(gedacht.einstellungen.kiSteuerung) ? gedacht.einstellungen.kiSteuerung : null;
  const eingestellt = ki && istObj(ki.planerMehrarbeit) ? ki.planerMehrarbeit.dienste : undefined;
  /* Opt-in fail closed: mehrarbeitWirksam(m, null) fällt sonst still auf Standard 3 zurück. */
  if (typeof eingestellt !== "number" || !Number.isInteger(eingestellt) || eingestellt <= 0) return wege;
  const wirksam = mehrarbeitWirksam(gedacht, eingestellt);
  if (!(wirksam.dienste > 0)) return wege;
  const daDauer = Number(dauerAm(d, da)) || 0;
  if (!(daDauer > 0)) return wege;
  const kg = kontoGrenzen(gedacht);
  const obergrenze = kg && typeof kg.hart === "number" && Number.isFinite(kg.hart) ? kg.hart
    : (wirksam.grenzen && typeof wirksam.grenzen.ausgleichGrenze === "number" && Number.isFinite(wirksam.grenzen.ausgleichGrenze)
      ? wirksam.grenzen.ausgleichGrenze : null);
  if (obergrenze === null) return wege;
  const ym = d.slice(0, 7);
  const anh = anheftungenLesen(gedacht);
  for (const q of gedacht.personen) {
    if (wege.length >= maxWege) break;
    if (gleich(q.id, ausfallP.id) || vergeben.has(String(q.id)) || imFall.has(String(q.id)) || q.imSchichtdienst === false) continue;
    if (abwesenheitAm(gedacht, q.id, d) || dienstOhneTag(gedacht, q, d) || anheftungSperrt(anh, q.id, d)) continue;
    const ernst = hindernisBefunde(gedacht, q, d, da, opt).filter((b) => stufeRang(b.stufe) >= 2);
    if (!ernst.length || !ernst.every((b) => b.regel === "maxDiensteWocheBetrieb")) continue;
    /* Geteilte Nachbardienste wie in ersatzfakten.mjs gegen die volle Ruhezeit (Minuten) prüfen (§ 5 ArbZG, fail-closed). */
    const rn = ruheZuNachbarn(gedacht, q, d, da);
    if (rn.verletzt) continue;
    if (wochenStundenGeplant(gedacht, q, d) + daDauer > MEHRARBEIT.gesetzWoche + 1e-9) continue;
    const kto = kontoPrognose(gedacht, q, ym);
    if (typeof kto !== "number" || !Number.isFinite(kto)) continue;
    if (kto + daDauer > obergrenze + 1e-9) continue;
    if (folgeHinderung(gedacht, q, d, da)) continue;
    wege.push({
      weg: "mehrarbeit",
      hinweis: "Nur mit Zustimmung und unter Beachtung der Mitbestimmung; wird nicht automatisch eingeteilt.",
      schritte: [{ personId: String(q.id), name: name(q), uebernimmt: dienstInfo(da), ruheIstMin: ruheIst(gedacht, q, d, da) }],
    });
  }
  return wege;
}

function loesungswege(gedacht, ausfallP, d, da, opt, vergeben = new Set(), imFall = new Set()) {
  const wege = [];
  let fehler = false;
  const sucher = [
    () => tauschketten(gedacht, d, da, opt, vergeben, WEGE_GRENZEN.wege - wege.length),
    () => bereitschaftWege(gedacht, ausfallP, d, da, opt, vergeben, WEGE_GRENZEN.wege - wege.length),
    () => standortWege(gedacht, ausfallP, d, da, opt, vergeben, WEGE_GRENZEN.wege - wege.length),
    () => teilungsWege(gedacht, ausfallP, d, da, opt, vergeben, WEGE_GRENZEN.wege - wege.length),
    () => verschiebungsWege(gedacht, ausfallP, d, da, opt, vergeben, WEGE_GRENZEN.wege - wege.length),
    () => mehrarbeitWege(gedacht, ausfallP, d, da, opt, vergeben, WEGE_GRENZEN.wege - wege.length, imFall),
  ];
  for (const s of sucher) {
    if (wege.length >= WEGE_GRENZEN.wege) break;
    try { wege.push(...s().slice(0, WEGE_GRENZEN.wege - wege.length)); } catch { fehler = true; }
  }
  return { wege, fehler };
}

const F3_GEMINI_TEXT_MAX = 4000;
const F3_ZEITRAUM_MAX_TAGE = 62;
const F3_AUSSCHLUSS_MAX = 3000;

function ausgabeLeckfrei(text, sperrliste, sicht) {
  if (!sperrliste) return false;
  const ohnePlatzhalter = sicht ? bekannteAliasPlatzhalterEntfernen(text, sicht) : text;
  return leckPruefen({ text: ohnePlatzhalter }, sperrliste).ok === true;
}

function dispatcherBereit(d) {
  if (!d || typeof d.ausfuehren !== "function" || typeof d.status !== "function") return false;
  try { return d.status()?.bereit === true; } catch { return false; }
}

/**
 * RB-5 + Mehrfachausfall: Sammelt für die ausgewählten Ausfalltage (ohne Grund/Status)
 * sowohl die Personen mit offenem Fall (`imFallAm(tag)`) als auch alle im selben
 * Antrag zugleich ausfallenden Personen, damit `hilfe/gateway.mjs` sie aus den
 * LLM-Kandidatenfakten ausschließt. Überlauf oder Ausschlussfehler → fail closed (`null`).
 */
function f3AusschlussListe(ausfallTage, anfrageAusfaelle, imFallAm) {
  const gesehen = new Set();
  const listeOut = [];
  const tage = [...new Set(ausfallTage.map((x) => x.datum))];
  const aufnehmen = (datum, personId) => {
    const pid = String(personId);
    if (!pid) return true;
    const key = `${datum}|${pid}`;
    if (gesehen.has(key)) return true;
    if (listeOut.length >= F3_AUSSCHLUSS_MAX) return false;
    gesehen.add(key);
    listeOut.push({ datum, personId: pid });
    return true;
  };
  for (const datum of tage) {
    for (const a of Array.isArray(anfrageAusfaelle) ? anfrageAusfaelle : []) {
      if (a && Array.isArray(a.tage) && a.tage.includes(datum)) {
        if (!aufnehmen(datum, a.personId)) return null;
      }
    }
    if (typeof imFallAm === "function") {
      let imFall;
      try { imFall = imFallAm(datum); } catch { return null; }
      for (const pid of imFall || []) {
        if (!aufnehmen(datum, pid)) return null;
      }
    }
  }
  listeOut.sort((a, b) => (a.datum < b.datum ? -1 : a.datum > b.datum ? 1 : a.personId < b.personId ? -1 : a.personId > b.personId ? 1 : 0));
  return listeOut;
}

async function geminiF3Zusammenfassung(dispatcher, sitzung, von, bis, creditsFreigabe, sperrliste, sicht, ergebnisse, anfrageAusfaelle = [], imFallAm = null) {
  if (!dispatcherBereit(dispatcher) || !tagGueltig(von) || !tagGueltig(bis)) return null;
  const bisGekappt = tageZwischen(von, bis) + 1 > F3_ZEITRAUM_MAX_TAGE ? addDays(von, F3_ZEITRAUM_MAX_TAGE - 1) : bis;
  const gesehen = new Set();
  const ausfaelle = [];
  for (const e of Array.isArray(ergebnisse) ? ergebnisse : []) {
    if (!e || e.status !== "ok" || !e.dienst || e.dienst.id === undefined || e.dienst.id === null) continue;
    if (!tagGueltig(e.datum) || e.datum < von || e.datum > bisGekappt) continue;
    const dienst = String(e.dienst.id);
    if (!dienst) continue;
    const key = `${e.datum}|${dienst}`;
    if (gesehen.has(key)) continue;
    gesehen.add(key);
    if (ausfaelle.length < 5) ausfaelle.push({ datum: e.datum, dienst });
  }
  const ausfaelleGesamt = gesehen.size;
  const ausschluss = ausfaelle.length ? f3AusschlussListe(ausfaelle, anfrageAusfaelle, imFallAm) : [];
  if (ausschluss === null) return null;
  const anfrage = {
    funktion: "F3",
    eingabe: { zeitraum: { von, bis: bisGekappt } },
    ...(Number.isInteger(creditsFreigabe) && creditsFreigabe >= 0 && creditsFreigabe <= 40 ? { creditsFreigabe } : {}),
  };
  try {
    const erg = await dispatcher.ausfuehren({
      funktion: "F3",
      sitzung,
      anfrage,
      ...(ausfaelle.length ? { ausfaelle } : {}),
      ...(ausschluss.length ? { ausschluss } : {}),
      deterministischerRueckfall: () => null,
    });
    if (!erg || erg.ok !== true || erg.modus !== "gemini_gateway" || !erg.ergebnis) return null;
    const g = erg.ergebnis;
    const t = g.status === "fertig" && g.ergebnis && typeof g.ergebnis.text === "string" ? g.ergebnis.text.trim() : "";
    const k = g.kennzeichnung;
    if (!t || [...t].length > F3_GEMINI_TEXT_MAX || !k || k.kiGestuetzt !== true || k.entwurf !== true || k.veroeffentlicht !== false) return null;
    if (!ausgabeLeckfrei(t, sperrliste, sicht)) return null;
    return {
      verfuegbar: true,
      text: t,
      quelle: "gemini",
      kennzeichnung: { kiGestuetzt: true, entwurf: true, veroeffentlicht: false, geprueft: k.geprueft === true },
      ...(ausfaelleGesamt > ausfaelle.length
        ? { hinweis: `KI-Zusammenfassung berücksichtigt die ersten ${ausfaelle.length} von ${ausfaelleGesamt} Ausfällen.` }
        : {}),
    };
  } catch {
    return null;
  }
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
 *   rohMandant?: any,
 *   dispatcher?: { status: () => { bereit: boolean }, ausfuehren: (e: any) => Promise<any> } | null,
 *   creditsFreigabe?: number,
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
  const roh = bestand && Array.isArray(bestand.mandanten) && istObj(bestand.mandanten[idx]) ? bestand.mandanten[idx] : null;
  const sicht = sichtVon(bestand, sitzung, idx);
  if (liste(sicht.personen).length > AUSFALL_GRENZEN.personen) {
    const f = /** @type {any} */ (EINGABE());
    f.grund = "personen-grenze";
    throw f;
  }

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
        const erg = loesungswege(gedacht, p, d, da, { vorgabenBudget, nachtraege: nachtraegeAmRand() }, vergeben, imFall);
        wege = erg.wege;
        wegeFehler = erg.fehler;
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
  let zusammenfassung = { verfuegbar: false, text: F3_TEXT };
  if (reihe.length && ergebnisse.some((e) => e.status === "ok") && !fremdeSitzung(sitzung) && dispatcherBereit(o.dispatcher)) {
    const von = reihe[0].d;
    const bis = reihe[reihe.length - 1].d;
    const rohBasis = istObj(o.rohMandant) && ((o.rohMandant.id === undefined && sicht.id === undefined) || gleich(o.rohMandant.id, sicht.id))
      ? o.rohMandant
      : (istObj(roh) ? roh : r);
    const sperrliste = sperrlisteBilden(rohBasis, { raum: sitzung.bestand });
    const ki = await geminiF3Zusammenfassung(o.dispatcher, sitzung, von, bis, o.creditsFreigabe, sperrliste, r, ergebnisse, ausfaelle, imFallAm);
    if (ki) zusammenfassung = ki;
  }
  return { funktion: "F3", quelle: "berechnet", zusammenfassung, ergebnisse };
}
