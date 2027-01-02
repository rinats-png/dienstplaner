/* ==========================================================================
   IMP-7 — Historische Dienstpläne: Analyse wiederkehrender Muster (rein, nur lesend)

   Kein I/O, keine Uhrzeit, keine Zufallszahl, keine KI, kein Schreiben. Eingabe ist der Rohinhalt
   aus dem Parser (IMP-2, docs/acc45/IMPORT-VERTRAG.md §6), Ausgabe ein Analyseergebnis. Nichts wird
   in den Bestand übernommen, kein vorhandener Plan wird berührt (Akzeptanz IMP-7: keine
   unbeabsichtigte Änderung vorhandener Pläne; historische Daten klar von künftiger Planung getrennt).
   Der Weg ist durch CENTRIC_IMPORT_PLANMUSTER geschaltet (Vorgabe aus, server/lib/schalter.mjs).

   Tabelle (lange Form, eine Zeile je Person und Tag; Spaltenerkennung wie IMP-6):

       Personalnummer | Datum | Dienst

   - Dienst: Kürzel einer Dienstart DES BETRIEBS (m.dienstarten[].kurz) oder „-“ für frei. Eine leere
     Zelle ist eine Lücke (Fehler, der Tag gilt als unbekannt), nie „frei“. Ein Tag ohne Zeile ist ebenfalls
     unbekannt: fehlende Angaben werden nicht ergänzt und nie als frei gewertet.
   - Es zählen nur vergangene Tage (Datum vor `heute`). Heute und die Zukunft gehören der Planung und
     werden nicht ausgewertet, nur gezählt.
   - Personen werden nur über die Personalnummer dem eigenen Betrieb zugeordnet (nie über den Namen);
     auch eine Person, die im Betrieb nicht (mehr) vorhanden ist, wird als Muster ausgewertet, aber ohne
     Zuordnung gekennzeichnet. Ausgegeben werden weder Namen noch Personalnummern noch Zelltexte
     (unbekannte Kürzel nur als „?1“, „?2“ …).

   Mustererkennung (Vorschlag, nie eine Festlegung): Je Person wird die kleinste Zykluslänge L
   (1 … `laengeMax`, ein Ressourcenlimit, keine Geschäftsregel) gesucht, bei der jeder Zyklustag (Tag
   modulo L) an mindestens `mindestBeobachtungen` bekannten Tagen belegt ist und derselbe Dienst
   wiederkehrt. Erst wird ein exaktes Muster gesucht, dann eines mit Abweichungen (je Zyklustag
   mindestens `klasseMin` Übereinstimmung, insgesamt mindestens `uebereinstimmungMin`). Ein Zyklustag
   ohne ausreichende Beobachtung wird nicht geraten: dann gibt es kein Muster („zu-wenig-daten“ bzw.
   „kein-muster“). Abweichungen werden mit Datum genannt. Gleiche Muster (auch gegeneinander verschoben)
   werden zu einem Modellkandidaten zusammengefasst; `beginn` und `versatz` je Person sind im Format der
   Zuordnung aus IMP-6 (am Beginn arbeitet die Person Zyklustag Versatz + 1 des Kandidaten).
   ========================================================================== */

import { zellText, datumAusZelle, ocrNummerSchluessel } from "./personen.mjs";
import { FREI, tabelle, kuerzelIndex } from "./schichtmodelle.mjs";
import { norm as bezNorm, abwesend } from "../bezeichnungen.mjs";
import { ABWESENHEIT_HINWEIS } from "../intelligence/funktionen/altplan.mjs";
import { mappingAufloesen } from "../intelligence/funktionen/altplan-tabelle.mjs";

const NICHT_SICHTBAR_RE = /^(#{3,}|\.{3}|…|\[ausgeblendet\]|\[versteckt\]|versteckt|ausgeblendet|hidden)$/i;
const NICHT_LESBAR_RE = /^(#(ref|n\/a|value|name|div\/0|num|null)!?|\?{2,}|\uFFFD+|\[unlesbar\]|unlesbar|□+)$/i;
const hatZiffer = (s) => /\d/.test(String(s ?? ""));
const zellObjStatus = (z) => {
  if (!z || typeof z !== "object") return null;
  if (z.versteckt === true || z.ausgeblendet === true || z.sichtbar === false || z.hidden === true) return "nicht_sichtbar";
  if (z.unlesbar === true || z.lesbar === false || z.typ === "fehler") return "nicht_lesbar";
  return null;
};

export const PLAN_FELDER = Object.freeze(["personalnummer", "datum", "dienst"]);
export const PLAN_PFLICHT = PLAN_FELDER;
/** Technische Grenzen (Ressourcen, keine Geschäftsregeln). */
export const MUSTER_GRENZEN = Object.freeze({
  zeilenMax: 20000,          // wie die Zeilengrenze des Parsers (Vertrag §3)
  laengeMax: 84,             // längste gesuchte Zykluslänge (zwölf Wochen); Kosten O(Tage × Länge)
  mindestBeobachtungen: 2,   // je Zyklustag mindestens so viele bekannte Tage
  uebereinstimmungMin: 0.9,  // insgesamt, nur für Muster mit Abweichungen
  klasseMin: 0.75,           // je Zyklustag, nur für Muster mit Abweichungen
  tokenMax: 64,              // verschiedene Dienste je Person
  personalnummerLaenge: 50,
  dienstLaenge: 20,
  personenAnzeige: 500,
  gruppenAnzeige: 100,
  abweichungenAnzeige: 10,
});
export const HINWEIS_PLANMUSTER = "Nur Analyse: Es wurde nichts gespeichert und kein vorhandener Plan verändert. Ausgewertet werden nur vergangene Tage mit einer Zeile; ein Tag ohne Zeile oder mit leerem Dienst gilt als unbekannt, nicht als frei. Muster sind Vorschläge und werden nicht übernommen.";

const MUSTER = {
  personalnummer: ["personalnummer", "persnr", "pnr", "personalnr", "mitarbeiternummer", "mitarbeiternr", "maid"],
  datum: ["datum", "dienstdatum", "kalendertag", "tag", "date"],
  dienst: ["dienst", "dienstart", "schicht", "kuerzel", "kurz", "code"],
};
const vergleich = (s) => String(s ?? "").normalize("NFC").replace(/\u00a0/g, " ").trim().toLowerCase();
const TAG_MS = 86400000;
const tagNr = (iso) => Math.round(Date.UTC(Number(iso.slice(0, 4)), Number(iso.slice(5, 7)) - 1, Number(iso.slice(8, 10))) / TAG_MS);
const tagIso = (n) => new Date(n * TAG_MS).toISOString().slice(0, 10);
const modul = (a, l) => ((a % l) + l) % l;
const gueltigesDatum = (d) => typeof d === "string" && /^\d{4}-\d{2}-\d{2}$/.test(d) && tagIso(tagNr(d)) === d;
const teiler = (n) => { const l = []; for (let d = 1; d < n; d++) if (n % d === 0) l.push(d); return l; };

/** Kleinste Drehung eines Musters (Token-Indizes als Zahlenliste): lexikographisch kleinste Folge, `s` = Verschiebung. */
function kanonisch(p) {
  const n = p.length;
  let best = 0;
  for (let s = 1; s < n; s++) {
    for (let i = 0; i < n; i++) {
      const a = p[(s + i) % n], b = p[(best + i) % n];
      if (a !== b) { if (a < b) best = s; break; }
    }
  }
  return best;
}

/**
 * Wiederkehrendes Muster einer Tagesfolge. `tage` aufsteigend (Tagesnummern), `werte` gleich lang (Token-Indizes, 0 … tokenZahl−1).
 * @returns {{ ergebnis: "muster", laenge: number, muster: number[], exakt: boolean, abweichungen: number[], uebereinstimmung: number }
 *   | { ergebnis: "zu-wenig-daten" | "kein-muster", geprueftBis?: number }}
 */
export function musterErkennen(tage, werte, tokenZahl, G = MUSTER_GRENZEN) {
  const n = tage.length;
  if (n < G.mindestBeobachtungen) return { ergebnis: "zu-wenig-daten" };
  const maxL = Math.min(G.laengeMax, Math.floor(n / G.mindestBeobachtungen));
  if (maxL < 1) return { ergebnis: "zu-wenig-daten" };
  let gefunden = null;
  let genug = false;          // gab es eine Länge, bei der jeder Zyklustag ausreichend belegt ist?
  for (const exakt of [true, false]) {
    for (let L = 1; L <= maxL && !gefunden; L++) {
      const zaehl = new Int32Array(L * tokenZahl);
      const anzahl = new Int32Array(L);
      for (let i = 0; i < n; i++) { const r = modul(tage[i], L); zaehl[r * tokenZahl + werte[i]]++; anzahl[r]++; }
      let belegt = true, passt = true, summeTop = 0;
      const muster = new Array(L);
      for (let r = 0; r < L; r++) {
        if (anzahl[r] < G.mindestBeobachtungen) { belegt = false; break; }
        let top = -1, topN = 0;
        for (let t = 0; t < tokenZahl; t++) { const c = zaehl[r * tokenZahl + t]; if (c > topN) { topN = c; top = t; } }
        if (exakt ? topN !== anzahl[r] : topN / anzahl[r] < G.klasseMin) passt = false;
        muster[r] = top; summeTop += topN;
      }
      if (belegt) genug = true;
      if (belegt && passt && (exakt || summeTop / n >= G.uebereinstimmungMin)) gefunden = { L, muster, exakt, summeTop };
    }
    if (gefunden) break;
  }
  if (!gefunden) return { ergebnis: genug ? "kein-muster" : "zu-wenig-daten", geprueftBis: maxL };
  /* Auf die kleinste Periode zurückführen (ein Teiler der Länge, dessen Wiederholung das Muster ergibt). */
  let { L, muster } = gefunden;
  for (const d of teiler(L)) {
    let gleich = true;
    for (let i = 0; i < L; i++) if (muster[i] !== muster[i % d]) { gleich = false; break; }
    if (gleich) { muster = muster.slice(0, d); L = d; break; }
  }
  const abweichungen = [];
  for (let i = 0; i < n; i++) if (werte[i] !== muster[modul(tage[i], L)]) abweichungen.push(tage[i]);
  return { ergebnis: "muster", laenge: L, muster, exakt: abweichungen.length === 0, abweichungen,
    uebereinstimmung: (n - abweichungen.length) / n };
}

/**
 * Historische Dienstpläne lesen und auf wiederkehrende Muster auswerten. Rein; schreibt nichts.
 * @param {{ zeilen: any[][], zuordnung?: any, mandant: any, heute?: string|null, von?: string|null, bis?: string|null }} e
 */
export function planhistorieAnalysieren({ zeilen, zuordnung, mandant, heute = null, von = null, bis = null, mappings = null, standortId = null, vorlageId = null, legendeHash = null }) {
  const G = MUSTER_GRENZEN;
  const t = tabelle(zeilen, zuordnung, PLAN_FELDER, MUSTER, PLAN_PFLICHT);
  if (!t.ok) return t;
  const { daten, spalten, fehlendePflicht, hol } = t;
  const leer = { spalten, zuordnung: t.zuordnung, fehlendePflicht };
  if (fehlendePflicht.length) return { ok: true, ...leer, ergebnis: null };
  if (daten.length > G.zeilenMax) return { ok: false, code: "ZU_VIELE_ZEILEN", nachricht: "Die Tabelle hat zu viele Zeilen." };
  if (heute !== null && !gueltigesDatum(heute)) return { ok: false, code: "HEUTE_UNGUELTIG", nachricht: "Das Tagesdatum fehlt." };
  if ((von !== null || bis !== null) && !(gueltigesDatum(von) && gueltigesDatum(bis) && von <= bis))
    return { ok: false, code: "ZEITRAUM_UNGUELTIG", nachricht: "Der Zeitraum ist ungültig (von und bis als JJJJ-MM-TT, von nicht nach bis)." };

  const finde = kuerzelIndex(mandant && mandant.dienstarten);
  const nachNummer = new Map();
  const nachOcr = new Map();
  for (const p of (mandant && Array.isArray(mandant.personen) ? mandant.personen : []).filter((x) => x && typeof x === "object")) {
    const nr = vergleich(p.personalnummer);
    if (nr) {
      const l = nachNummer.get(nr); if (l) l.push(p); else nachNummer.set(nr, [p]);
      const ok = ocrNummerSchluessel(nr);
      if (ok) { const ol = nachOcr.get(ok); if (ol) ol.push(p); else nachOcr.set(ok, [p]); }
    }
  }

  /* Token je Dienst: Index in `tokenText` (Ausgabe); unbekannte Kürzel nur als „?n“. */
  const tokenText = [];
  const tokenIndex = new Map();
  const token = (text) => { let i = tokenIndex.get(text); if (i === undefined) { i = tokenText.length; tokenIndex.set(text, i); tokenText.push(text); } return i; };
  const unbekannt = new Map();
  const unbekanntNr = (roh) => { const k = vergleich(roh); let n = unbekannt.get(k); if (!n) { n = unbekannt.size + 1; unbekannt.set(k, n); } return `?${n}`; };

  const z = { zeilen: daten.length, fehlerhaft: 0, dienstUnbekannt: 0, dienstMehrdeutig: 0, zukunft: 0, ausserhalbZeitraum: 0,
    doppelt: 0, widerspruch: 0, personenMehrdeutig: 0, personenOcrVerdacht: 0,
    leer: 0, nichtSichtbar: 0, nichtLesbar: 0, abwesenheit: 0 };
  const jePerson = new Map();     // Schlüssel (Personalnummer, klein) → { tage: Map(tagNr → tokenIndex|-1 bei Widerspruch), nr, rohHatZiffer }
  const mandantId = mandant && typeof mandant.id === "string" ? mandant.id : null;
  for (const zeile of daten) {
    const pnr = zellText(hol("personalnummer", zeile));
    const d = datumAusZelle(hol("datum", zeile));
    const dienstRoh = hol("dienst", zeile);
    const objStatus = zellObjStatus(dienstRoh);
    const dienst = zellText(dienstRoh);
    if (objStatus === "nicht_sichtbar") { z.nichtSichtbar++; z.fehlerhaft++; continue; }
    if (objStatus === "nicht_lesbar") { z.nichtLesbar++; z.fehlerhaft++; continue; }
    if (!dienst) { z.leer++; z.fehlerhaft++; continue; }
    if (NICHT_SICHTBAR_RE.test(dienst)) { z.nichtSichtbar++; z.fehlerhaft++; continue; }
    if (NICHT_LESBAR_RE.test(dienst)) { z.nichtLesbar++; z.fehlerhaft++; continue; }
    if (!pnr || pnr.length > G.personalnummerLaenge || d.leer || d.ungueltig || dienst.length > G.dienstLaenge) { z.fehlerhaft++; continue; }
    if (heute !== null && d.wert >= heute) { z.zukunft++; continue; }
    if (von !== null && (d.wert < von || d.wert > bis)) { z.ausserhalbZeitraum++; continue; }
    let tok;
    if (dienst === FREI) tok = token(FREI);
    else {
      const f = finde(dienst);
      if (f.da) tok = token(String(f.da.kurz ?? "").trim());
      else {
        const mapped = mappingAufloesen(mappings, {
          mandantId, standortId, vorlageId, typ: "kuerzel", rohCode: dienst, aktLegendeHash: legendeHash,
        });
        if (mapped.status === "treffer" && mapped.ziel.rolle === "dienstfrei") tok = token(FREI);
        else if (mapped.status === "treffer" && mapped.ziel.rolle === "abwesenheit") { z.abwesenheit++; continue; }
        else if (abwesend(bezNorm(dienst))) { z.abwesenheit++; continue; }
        else { if (f.mehrdeutig) z.dienstMehrdeutig++; else z.dienstUnbekannt++; tok = token(unbekanntNr(dienst)); }
      }
    }
    const key = vergleich(pnr);
    let p = jePerson.get(key);
    if (!p) { p = { nr: jePerson.size + 1, tage: new Map(), rohHatZiffer: hatZiffer(pnr) }; jePerson.set(key, p); }
    const tn = tagNr(d.wert);
    const alt = p.tage.get(tn);
    if (alt === undefined) p.tage.set(tn, tok);
    else if (alt === tok) z.doppelt++;
    else if (alt !== -1) { p.tage.set(tn, -1); z.widerspruch++; }     // gleicher Tag, anderer Dienst: unbekannt statt raten
  }
  const tokenZahl = Math.max(1, tokenText.length);

  /* Muster je Person. */
  const personen = [];
  const gruppen = new Map();
  let erstes = null, letztes = null;
  for (const [key, p] of jePerson) {
    const l = nachNummer.get(key) || [];
    const personId = l.length === 1 ? String(l[0].id) : null;
    if (l.length > 1) z.personenMehrdeutig++;
    /* OCR-Verwechslung (O↔0, I/l↔1) nur melden, NIE automatisch zuordnen! */
    let ocrVerdacht = false;
    if (l.length === 0) {
      const ok = ocrNummerSchluessel(key);
      const ocrKand = (ok ? nachOcr.get(ok) || [] : []).filter((x) => vergleich(x.personalnummer) !== key && (p.rohHatZiffer || hatZiffer(x.personalnummer)));
      if (ocrKand.length) { ocrVerdacht = true; z.personenOcrVerdacht++; }
    }
    const eintraege = [...p.tage.entries()].filter(([, w]) => w !== -1).sort((a, b) => a[0] - b[0]);
    const tage = Int32Array.from(eintraege, (e) => e[0]);
    const werte = Int32Array.from(eintraege, (e) => e[1]);
    const o = { nr: p.nr, personId, imBetrieb: personId !== null, ...(ocrVerdacht ? { ocrVerdacht: true } : {}), tage: tage.length,
      von: tage.length ? tagIso(tage[0]) : null, bis: tage.length ? tagIso(tage[tage.length - 1]) : null };
    if (tage.length) { if (erstes === null || tage[0] < erstes) erstes = tage[0]; if (letztes === null || tage[tage.length - 1] > letztes) letztes = tage[tage.length - 1]; }
    const m = new Set(werte).size > G.tokenMax ? { ergebnis: "kein-muster" } : musterErkennen(tage, werte, tokenZahl, G);
    o.ergebnis = m.ergebnis;
    /* Unbekannte Tage zwischen erstem und letztem ausgewerteten Tag (keine Zeile, leerer Dienst, Widerspruch): nie als frei gewertet. */
    o.luecken = tage.length ? tage[tage.length - 1] - tage[0] + 1 - tage.length : 0;
    if (m.geprueftBis !== undefined) o.geprueftBis = m.geprueftBis;
    if (m.ergebnis === "muster") {
      const s = kanonisch(m.muster);
      const kan = m.muster.map((_, i) => m.muster[(s + i) % m.laenge]);
      const gk = kan.join(",");
      let g = gruppen.get(gk);
      if (!g) {
        const kuerzel = kan.map((i) => tokenText[i]);
        const unbek = kuerzel.some((k) => k.startsWith("?"));
        g = { nr: gruppen.size + 1, laenge: m.laenge, kuerzel, modellFaehig: !unbek, personen: 0, exakt: 0, mitAbweichungen: 0, tageGesamt: 0, abweichungenGesamt: 0 };
        gruppen.set(gk, g);
      }
      g.personen++; g.tageGesamt += tage.length; g.abweichungenGesamt += m.abweichungen.length;
      if (m.exakt) g.exakt++; else g.mitAbweichungen++;
      /* Am ersten ausgewerteten Tag der Person ist die Position im Kandidaten: (Tag − Verschiebung) modulo Länge. */
      o.gruppe = g.nr; o.laenge = m.laenge; o.exakt = m.exakt;
      o.beginn = o.von; o.versatz = modul(tage[0] - s, m.laenge);
      o.uebereinstimmung = Math.round(m.uebereinstimmung * 1000) / 1000;
      o.abweichungen = m.abweichungen.length;
      o.abweichungstage = m.abweichungen.slice(0, G.abweichungenAnzeige).map(tagIso);
    }
    personen.push(o);
  }
  const zaehler = { ...z, personen: personen.length, mitMuster: personen.filter((x) => x.ergebnis === "muster").length,
    keinMuster: personen.filter((x) => x.ergebnis === "kein-muster").length, zuWenigDaten: personen.filter((x) => x.ergebnis === "zu-wenig-daten").length,
    gruppen: gruppen.size, tageAusgewertet: personen.reduce((a, x) => a + x.tage, 0) };
  return { ok: true, ...leer, ergebnis: {
    zaehler,
    daten: { erstes: erstes === null ? null : tagIso(erstes), letztes: letztes === null ? null : tagIso(letztes) },
    gruppen: [...gruppen.values()].slice(0, G.gruppenAnzeige),
    personen: personen.slice(0, G.personenAnzeige), personenGesamt: personen.length,
    unbekannteDienste: unbekannt.size,
    ...(z.abwesenheit > 0 ? { abwesenheitHinweis: ABWESENHEIT_HINWEIS } : {}),
  } };
}

/**
 * Aus einem voranalysierten Altplan-Strukturergebnis (`altplanStrukturAusTabelle`) die
 * datensparsame Historienübersicht bilden: bewahrt Mehrfachschichten je (Person, Datum)
 * als Array, trennt alle Zellzustände strikt und hält Abwesenheiten ohne Art/Grund.
 */
export function planhistorieAusStruktur({ struktur, heute = null } = {}) {
  if (!struktur || typeof struktur !== "object" || !Array.isArray(struktur.eintraege)) {
    return { ok: false, code: "STRUKTUR_UNGUELTIG", nachricht: "Keine Strukturdaten vorhanden." };
  }
  const zustaende = { dienst: 0, leer: 0, dienstfrei: 0, abwesenheit: 0, nicht_sichtbar: 0, nicht_lesbar: 0 };
  const proPersonTag = Object.create(null);
  let zukunft = 0;
  for (const e of struktur.eintraege) {
    if (e.datum && heute && e.datum >= heute) { zukunft++; continue; }
    if (Object.prototype.hasOwnProperty.call(zustaende, e.zellZustand)) zustaende[e.zellZustand]++;
    if (e.zellZustand === "dienst" && e.personSchluessel && e.datum) {
      const k = `${e.personSchluessel}|${e.datum}`;
      if (!proPersonTag[k]) proPersonTag[k] = [];
      proPersonTag[k].push({
        dienstId: e.dienstId ?? null,
        beginn: e.beginn ?? null,
        ende: e.ende ?? null,
        ueberMitternacht: Boolean(e.ueberMitternacht),
        endTagOffset: e.endTagOffset ?? 0,
        geteilt: Boolean(e.geteilt),
        status: e.quelle?.status || "klaeren",
      });
    }
  }
  const mehrfachSchichten = Object.values(proPersonTag).filter((l) => l.length > 1).length;
  return {
    ok: true,
    zustaende,
    zukunft,
    mehrfachSchichten,
    tageMitDienst: Object.keys(proPersonTag).length,
    abwesenheitHinweis: zustaende.abwesenheit > 0 ? ABWESENHEIT_HINWEIS : null,
    geschuetzteBloecke: (Array.isArray(struktur.bloecke) ? struktur.bloecke : []).filter((b) => b.blockGeschuetzt).length,
    rueckfragen: Array.isArray(struktur.rueckfragen) ? struktur.rueckfragen : [],
  };
}

/**
 * 1B (Betreiber 13.12.): die Tage eines gewählten Zeitraums für die getrennte, schreibgeschützte Ablage (lib/planhistorie.mjs).
 * Dieselben Regeln wie die Analyse, aber datensparsam: nur Personen, die über die Personalnummer eindeutig dem Betrieb
 * zugeordnet und nicht anonymisiert sind (alles andere wäre weder auskunfts- noch löschfähig), nur vergangene Tage, als
 * Dienst nur ein Kürzel des Betriebs, „-“ (frei) oder „?“ — nie der Zelltext (er kann Abwesenheitsgründe tragen).
 * @param {{ zeilen: any[][], zuordnung?: any, mandant: any, heute: string, von: string, bis: string }} e
 */
export function planhistorieTage({ zeilen, zuordnung, mandant, heute, von, bis }) {
  if (!gueltigesDatum(heute)) return { ok: false, code: "HEUTE_UNGUELTIG", nachricht: "Das Tagesdatum fehlt." };
  if (!gueltigesDatum(von) || !gueltigesDatum(bis) || von > bis)
    return { ok: false, code: "ZEITRAUM_UNGUELTIG", nachricht: "Der Zeitraum ist ungültig (von und bis als JJJJ-MM-TT, von nicht nach bis)." };
  const t = tabelle(zeilen, zuordnung, PLAN_FELDER, MUSTER, PLAN_PFLICHT);
  if (!t.ok) return t;
  if (t.fehlendePflicht.length) return { ok: false, code: "PFLICHTSPALTE_FEHLT", nachricht: "Nicht alle Pflichtspalten sind zugeordnet." };
  if (t.daten.length > MUSTER_GRENZEN.zeilenMax) return { ok: false, code: "ZU_VIELE_ZEILEN", nachricht: "Die Tabelle hat zu viele Zeilen." };
  const finde = kuerzelIndex(mandant && mandant.dienstarten);
  const nachNummer = new Map();
  for (const p of (mandant && Array.isArray(mandant.personen) ? mandant.personen : [])) {
    const nr = p && typeof p === "object" ? vergleich(p.personalnummer) : "";
    if (nr) nachNummer.set(nr, nachNummer.has(nr) ? null : p);   // null: mehrdeutig
  }
  const jePerson = new Map();
  const dienste = new Map();
  const ohnePerson = new Set();
  for (const zeile of t.daten) {
    const pnr = vergleich(zellText(t.hol("personalnummer", zeile)));
    const d = datumAusZelle(t.hol("datum", zeile));
    const dienstRoh = t.hol("dienst", zeile);
    if (zellObjStatus(dienstRoh) !== null) continue;
    const dienst = zellText(dienstRoh);
    if (!pnr || pnr.length > MUSTER_GRENZEN.personalnummerLaenge || d.leer || d.ungueltig || !dienst || dienst.length > MUSTER_GRENZEN.dienstLaenge) continue;
    if (NICHT_SICHTBAR_RE.test(dienst) || NICHT_LESBAR_RE.test(dienst)) continue;
    if (d.wert >= heute || d.wert < von || d.wert > bis) continue;
    const p = nachNummer.get(pnr);
    if (!p || p.anonym === true) { ohnePerson.add(pnr); continue; }
    let kurz = dienst === FREI ? FREI : "?";
    const f = dienst === FREI ? null : finde(dienst);
    if (f && f.da) { kurz = String(f.da.kurz ?? "").trim(); dienste.set(kurz, String(f.da.name ?? kurz).slice(0, 80)); }
    const id = String(p.id);
    let tage = jePerson.get(id);
    if (!tage) { tage = new Map(); jePerson.set(id, tage); }
    const alt = tage.get(d.wert);
    tage.set(d.wert, alt === undefined || alt === kurz ? kurz : "?");   // Widerspruch: unbekannt statt raten
  }
  return { ok: true, ohneZuordnung: ohnePerson.size, dienste: [...dienste],
    personen: [...jePerson].map(([personId, tage]) => ({ personId, tage: [...tage].sort((a, b) => a[0].localeCompare(b[0])) })) };
}
