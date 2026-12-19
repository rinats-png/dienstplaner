/* ==========================================================================
   MODUL FUNKTIONSDIENST — Funktionsbereiche mit eigener Besetzung (WP-19, Strang B)

   Nach der Entscheidungsmatrix (vorläufig bis zur Nutzerentscheidung):
     F1 a  Funktionsbereiche (OP, Anästhesie, Endoskopie …) mit eigener
           Sollbesetzung je Dienstart und verlangten Qualifikationen.
           Tagesaufgaben bleiben in der bestehenden Aufgabenfunktion.
     F2 a  Fehlende Besetzung oder Qualifikation ist ein Hinweis, nie eine
           Sperre. Verbindlich wird nur eine geprüfte, versionierte Regel
           (Regelregister, Stufe nach Nutzerentscheidung).

   Betriebsfelder: `funktionsbereiche` (Sachfeld, Liste mit id) und
   `funktionsPlan` (Personenfeld, Form „personId|Tag“ → Bereichs-Kennung).
   Rein: keine Ablage, keine Uhr.
   ========================================================================== */
import { modulAktiv, BRANCHENMODULE } from "./branchenmodule.mjs";
import { REGELN_BRANCHEN, alsEinteilungsBefund } from "./branchenkatalog.mjs";
import { inLuecke } from "./beschaeftigung.mjs";
import { geteilteAbschnitte } from "./schutzpruefung.mjs";
import { fensterMinuten } from "./modul-bereitschaftsdienst.mjs";

export const FUNKTION_GRENZEN = Object.freeze({ bereiche: 100, sollMax: 99, planEintraege: 200_000, tageSpanne: 731, qualifikationen: 50, textMax: 120, idMax: 60 });

const istObjekt = (x) => !!x && typeof x === "object" && !Array.isArray(x);
const liste = (w) => (Array.isArray(w) ? w.filter(istObjekt) : []);
const gleich = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const hat = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
const TAG = /^\d{4}-\d{2}-\d{2}$/;
const ZEIT = /^([01]\d|2[0-3]):[0-5]\d$/;
const uhrMin = (s) => Number(s.slice(0, 2)) * 60 + Number(s.slice(3, 5));
const tagPlus = (s, n) => new Date(new Date(`${s}T12:00:00Z`).getTime() + n * 86400000).toISOString().slice(0, 10);
const echterTag = (s) => { if (!TAG.test(s)) return false; const t = new Date(`${s}T12:00:00Z`); return !Number.isNaN(t.getTime()) && t.toISOString().slice(0, 10) === s; };
const imFenster = (s, jetzt = Date.now()) => Math.abs(new Date(`${s}T12:00:00Z`).getTime() - jetzt) <= FUNKTION_GRENZEN.tageSpanne * 86400000 + 43200000;
const idOk = (s) => typeof s === "string" && s.length >= 1 && s.length <= FUNKTION_GRENZEN.idMax;

/**
 * Prüft die Funktionsbereiche. Leer oder fehlend ist in Ordnung.
 * @param {any} bereiche
 * @returns {string | null}
 */
export function pruefeFunktionsbereiche(bereiche) {
  if (bereiche === undefined || bereiche === null) return null;
  if (!Array.isArray(bereiche)) return "Funktionsbereiche: erwartet wird eine Liste.";
  if (bereiche.length > FUNKTION_GRENZEN.bereiche) return `Funktionsbereiche: höchstens ${FUNKTION_GRENZEN.bereiche}.`;
  const ids = new Set();
  for (const b of bereiche) {
    if (!istObjekt(b)) return "Funktionsbereich: erwartet wird ein Datensatz.";
    const wo = `Funktionsbereich ${String(b.name || b.id || "").slice(0, 40)}`.trim();
    if (Object.keys(b).some((k) => !["id", "name", "soll", "qualifikationen"].includes(k))) return `${wo}: unbekannte Felder.`;
    if (!idOk(b.id)) return `${wo}: Kennung fehlt oder ist zu lang.`;
    if (ids.has(b.id)) return `${wo}: Kennung kommt doppelt vor.`;
    ids.add(b.id);
    if (typeof b.name !== "string" || !b.name.trim() || b.name.length > FUNKTION_GRENZEN.textMax) return `${wo}: Name fehlt oder ist zu lang.`;
    if (b.soll !== undefined && b.soll !== null) {
      if (!istObjekt(b.soll)) return `${wo}: Sollbesetzung je Dienstart erwartet.`;
      for (const [k, n] of Object.entries(b.soll))
        if (k.length > 12 || !Number.isInteger(n) || n < 0 || n > FUNKTION_GRENZEN.sollMax)
          return `${wo}: Sollbesetzung ist eine ganze Zahl von 0 bis ${FUNKTION_GRENZEN.sollMax}.`;
    }
    if (b.qualifikationen !== undefined && b.qualifikationen !== null
      && (!Array.isArray(b.qualifikationen) || b.qualifikationen.length > FUNKTION_GRENZEN.qualifikationen || b.qualifikationen.some((q) => !idOk(q))))
      return `${wo}: Qualifikationen als Liste von Kennungen erwartet.`;
  }
  return null;
}

/**
 * Prüft die Einteilung ({ "personId|Tag": bereichId }). Mit `alt` werden nur neue
 * oder geänderte Einträge streng geprüft.
 * @param {any} plan
 * @param {any} [alt]
 * @returns {string | null}
 */
export function pruefeFunktionsPlan(plan, alt) {
  if (plan === undefined || plan === null) return null;
  if (!istObjekt(plan)) return "Funktionsplan: erwartet wird { \"Person|Tag\": Bereich }.";
  const schluessel = Object.keys(plan);
  if (schluessel.length > FUNKTION_GRENZEN.planEintraege) return `Funktionsplan: höchstens ${FUNKTION_GRENZEN.planEintraege} Einträge.`;
  const vorher = istObjekt(alt) ? alt : {};
  for (const k of schluessel) {
    if (hat(vorher, k) && vorher[k] === plan[k]) continue;
    const i = k.lastIndexOf("|");
    if (i < 1 || i > FUNKTION_GRENZEN.idMax || !echterTag(k.slice(i + 1))) return "Funktionsplan: Schlüssel haben die Form „Person|JJJJ-MM-TT“.";
    if (!imFenster(k.slice(i + 1))) return "Funktionsplan: der Tag liegt mehr als zwei Jahre von heute entfernt.";
    if (!idOk(plan[k])) return "Funktionsplan: der Bereich ist eine Kennung.";
  }
  return null;
}

/** Alle Funktionsbereiche eines Betriebs nach Kennung. @param {any} m */
export function funktionsIndex(m) {
  return new Map(liste(m && m.funktionsbereiche).map((b) => [b.id, b]));
}

const bereichDerPerson = (m, pid, d) => (istObjekt(m && m.funktionsPlan) ? m.funktionsPlan[`${pid}|${d}`] : undefined);

/**
 * Soll und Ist je Funktionsbereich für einen Dienst an einem Tag. Nur Bereiche
 * mit Soll in diesem Dienst. Ist: wer im Dienst ist und dem Bereich zugeteilt ist.
 * Ist die Dienstzeit unbekannt (`personenImDienst` null), heißt die Zeile „ungeklärt“.
 * @param {any} m
 * @param {string} datum
 * @param {string} dienstId
 * @param {any[] | null} personenImDienst
 */
export function funktionsLage(m, datum, dienstId, personenImDienst) {
  const aus = [];
  for (const b of liste(m && m.funktionsbereiche)) {
    const soll = b.soll && Number.isInteger(b.soll[dienstId]) ? b.soll[dienstId] : 0;
    if (soll <= 0) continue;
    if (personenImDienst === null || personenImDienst === undefined) { aus.push({ bereich: b.id, name: b.name, soll, ist: null, fehlt: null, status: "ungeklaert" }); continue; }
    const gesehen = new Set();
    const ist = [];
    for (const x of liste(personenImDienst)) {
      if (x.id === undefined || x.id === null) continue;
      const id = String(x.id);
      if (gesehen.has(id) || bereichDerPerson(m, x.id, datum) !== b.id) continue;
      gesehen.add(id);
      ist.push(x.id);
    }
    aus.push({ bereich: b.id, name: b.name, soll, ist, fehlt: Math.max(0, soll - ist.length), status: "ok" });
  }
  return aus;
}

const regelNach = (id) => {
  const r = REGELN_BRANCHEN.find((x) => x.id === id);
  if (!r) throw new Error(`${id} fehlt im Branchenkatalog.`);
  return r;
};

const personNichtImDienst = (p, d) => {
  if (p.eintritt === null || p.eintritt === "") return true;
  if (typeof p.eintritt === "string" && p.eintritt && d < p.eintritt) return true;
  if (typeof p.austritt === "string" && p.austritt && d > p.austritt) return true;
  if (inLuecke(p, d)) return true;
  return p.status === "gesperrt" || p.status === "archiviert" || p.status === "inaktiv";
};

/**
 * Zählt Einteilungen in `funktionsPlan` für einen Bereich am Tag `d`, deren
 * Person unbekannt (gelöscht), nicht im Dienst (archiviert/inaktiv/ausgetreten)
 * oder am Tag `d` abwesend ist. Ohne Personenliste oder ohne `funktionsPlan`
 * nur Nullen. Liefert bewusst keine Namen, Kennungen oder Abwesenheitsarten.
 * @param {any} m
 * @param {string} d
 * @param {string} bereichId
 * @returns {{ unbekannt: number, nichtImDienst: number, abwesend: number }}
 */
export function funktionsPlanUnstimmigkeiten(m, d, bereichId) {
  const aus = { unbekannt: 0, nichtImDienst: 0, abwesend: 0 };
  if (!m || !istObjekt(m.funktionsPlan) || !echterTag(d) || !Array.isArray(m.personen)) return aus;
  const personen = new Map(liste(m.personen).map((p) => [String(p.id), p]));
  const abwesend = new Set();
  for (const a of liste(m.abwesenheiten)) {
    if (a.personId !== undefined && a.personId !== null && typeof a.von === "string" && typeof a.bis === "string" && a.von <= d && a.bis >= d)
      abwesend.add(String(a.personId));
  }
  const suffix = `|${d}`;
  for (const [k, v] of Object.entries(m.funktionsPlan)) {
    if (v !== bereichId || !k.endsWith(suffix)) continue;
    const pid = k.slice(0, -suffix.length);
    if (!pid) continue;
    const p = personen.get(pid);
    if (!p) aus.unbekannt++;
    else if (personNichtImDienst(p, d)) aus.nichtImDienst++;
    else if (abwesend.has(pid)) aus.abwesend++;
  }
  return aus;
}

/** Zeitfenster einer Dienstart in Minuten ab Mitternacht des Tages `d`; geteilte Dienste als zwei Abschnitte. null: Zeiten fehlen. */
function dienstFenster(da) {
  if (!istObjekt(da)) return null;
  const g = geteilteAbschnitte(da);
  if (g && "abschnitte" in g) return g.abschnitte.map((a) => [a.von, a.bis]);
  if (typeof da.start !== "string" || typeof da.ende !== "string" || !ZEIT.test(da.start) || !ZEIT.test(da.ende)) return null;
  const s = uhrMin(da.start);
  let e = uhrMin(da.ende);
  if (e <= s) e += 1440;
  return [[s, e]];
}

/**
 * Kreuzprüfung Funktionsdienst ↔ Bereitschaftsdienst am selben Tag `d` (inkl.
 * über Mitternacht laufender Bereitschaft vom Vortag). Nur wenn beide Module
 * aktiv sind; erzeugt ausschließlich nicht-blockierende Hinweise (nie Sperren,
 * keine Personennamen, keine erfundenen gesetzlichen Grenzwerte).
 * @param {any} m
 * @param {any} da
 * @param {string} d
 * @param {any} person
 * @param {{ module?: readonly any[] }} [o]
 */
export function funktionsBereitschaftBefunde(m, da, d, person, { module = BRANCHENMODULE } = {}) {
  if (!m || !person || !da || !echterTag(d) || !modulAktiv(m, "funktionsdienst", module) || !modulAktiv(m, "bereitschaftsdienst", module)) return [];
  if (!istObjekt(m.bereitschaft)) return [];
  const bid = bereichDerPerson(m, person.id, d);
  const b = bid ? funktionsIndex(m).get(bid) : null;
  if (!b) return [];
  const pid = String(person.id);
  const stufen = new Map(liste(m.bereitschaftStufen).map((s) => [String(s.id), s]));
  const fenster = dienstFenster(da);
  const rb = regelNach("FUNKTION-BESETZUNG-01");
  const wo = `Funktionsbereich ${b.name}`;
  const aus = [];
  for (const { tag, offset } of [{ tag: tagPlus(d, -1), offset: -1440 }, { tag: d, offset: 0 }]) {
    const e = m.bereitschaft[`${pid}|${tag}`];
    if (!istObjekt(e) || typeof e.beginn !== "string" || typeof e.ende !== "string" || !ZEIT.test(e.beginn) || !ZEIT.test(e.ende)) continue;
    const dauer = fensterMinuten(e.beginn, e.ende);
    if (dauer <= 0) continue;
    const bVon = offset + uhrMin(e.beginn);
    const bBis = bVon + dauer;
    if (offset < 0 && bBis <= 0) continue;
    const stufe = e.stufe !== undefined && e.stufe !== null ? stufen.get(String(e.stufe)) : null;
    const art = stufe && stufe.art === "rufbereitschaft" ? "Rufbereitschaft"
      : stufe && stufe.art === "bereitschaft" ? "Bereitschaftsdienst" : "Bereitschaftseintrag (Stufe unbekannt)";
    const vortag = offset < 0;
    if (!fenster) {
      const f = alsEinteilungsBefund(rb, { zustand: "offen",
        text: `${wo}: ${art} ${e.beginn}–${e.ende}${vortag ? " (Vortag)" : ""} am selben Tag — zeitliche Überschneidung nicht bewertbar (Dienstzeiten fehlen)` });
      if (f) aus.push(f);
      continue;
    }
    if (!fenster.some(([v, bis]) => Math.min(bis, bBis) > Math.max(v, bVon))) continue;
    const f = alsEinteilungsBefund(rb, { zustand: stufe ? "verletzt" : "offen",
      text: `${wo}: zeitliche Überschneidung mit ${art} (${e.beginn}–${e.ende}${vortag ? ", Vortag" : ""}) — bitte prüfen` });
    if (f) aus.push(f);
  }
  return aus;
}

/**
 * Befunde zur Einteilung einer Person auf einen Funktionsbereich: Unterbesetzung,
 * fehlende Qualifikation, Kreuzprüfung mit Bereitschaftsdienst sowie Hinweise auf
 * unbekannte, nicht im Dienst befindliche oder abwesende Personen im Funktionsplan
 * (F2 a: nur Hinweise, nie Sperren). Inaktives Modul → keine.
 * @param {any} m
 * @param {{ id: any, start?: string, ende?: string, zweiterAbschnitt?: any }} da Dienstart
 * @param {string} d Tag
 * @param {any} person
 * @param {any[]} personen alle im Dienst
 * @param {{ auswerten: (r: any, k: any) => any, qualGueltig: (m: any, p: any, qid: string, heute: string) => boolean, heute: string, module?: readonly any[] }} o
 */
export function funktionsBefunde(m, da, d, person, personen, { auswerten, qualGueltig, heute, module = BRANCHENMODULE }) {
  if (!person || !da || !modulAktiv(m, "funktionsdienst", module)) return [];
  const bid = bereichDerPerson(m, person.id, d);
  const b = bid ? funktionsIndex(m).get(bid) : null;
  if (!b) return [];
  if (typeof auswerten !== "function" || typeof qualGueltig !== "function") throw new Error("funktionsBefunde: Auswertung oder Qualifikationsprüfung fehlt.");
  const wo = `Funktionsbereich ${b.name}`;
  const aus = [];
  const rbBasis = regelNach("FUNKTION-BESETZUNG-01");

  /* Kreuzprüfung Funktionsdienst ↔ Bereitschaftsdienst (nur wenn beide Module aktiv sind). */
  aus.push(...funktionsBereitschaftBefunde(m, da, d, person, { module }));

  /* Nicht-blockierender Hinweis auf verwaiste, nicht im Dienst befindliche oder abwesende Einteilungen im selben Bereich. */
  const u = funktionsPlanUnstimmigkeiten(m, d, bid);
  const teile = [];
  if (u.unbekannt) teile.push(u.unbekannt === 1 ? "1 unbekannte Person" : `${u.unbekannt} unbekannte Personen`);
  if (u.nichtImDienst) teile.push(u.nichtImDienst === 1 ? "1 Person nicht im Dienst" : `${u.nichtImDienst} Personen nicht im Dienst`);
  if (u.abwesend) teile.push(u.abwesend === 1 ? "1 abwesende Person" : `${u.abwesend} abwesende Personen`);
  if (teile.length) {
    const f = alsEinteilungsBefund(rbBasis, { zustand: "offen", text: `${wo}: ${teile.join(", ")} im Funktionsplan am ${d} — bitte prüfen` });
    if (f) aus.push(f);
  }

  const soll = b.soll && Number.isInteger(b.soll[da.id]) ? b.soll[da.id] : 0;
  if (soll <= 0) return aus;

  const gesehen = new Set();
  const ist = [];
  for (const x of liste(personen)) {
    if (x.id === undefined || x.id === null) continue;
    const id = String(x.id);
    if (gesehen.has(id) || bereichDerPerson(m, x.id, d) !== bid) continue;
    gesehen.add(id);
    ist.push(x);
  }
  if (!gesehen.has(String(person.id))) ist.push(person);
  const rb = { ...rbBasis, parameter: { anforderungen: [{ art: "anzahl", min: soll }] } };
  const eb = auswerten(rb, { personen: ist.map((x) => ({ id: x.id })), datum: d });
  if (eb.status === "verletzt") {
    const f = alsEinteilungsBefund(rb, { ...eb, text: `${wo}: ${ist.length} von ${soll} besetzt` });
    if (f) aus.push(f);
  }

  const quals = Array.isArray(b.qualifikationen) ? b.qualifikationen : [];
  for (const qid of quals) {
    const q = liste(m.qualifikationen).find((x) => x.id === qid);
    const rq = { ...regelNach("FUNKTION-QUAL-01"), bezeichnung: `Qualifikation für ${wo}`,
      parameter: { anforderungen: [{ art: "anzahlMit", merkmal: `qual:${qid}`, min: 1 }] } };
    if (!q) {
      const f = alsEinteilungsBefund(rq, { zustand: "offen", text: `${wo}: Qualifikation „${String(qid).slice(0, 30)}" ist nicht bekannt — nicht bewertbar` });
      if (f) aus.push(f);
      continue;
    }
    const merkmale = qualGueltig(m, person, qid, heute) ? [`qual:${qid}`] : [];
    const eq = auswerten(rq, { personen: [{ id: person.id, merkmale }], datum: d });
    if (eq.status === "verletzt") {
      const f = alsEinteilungsBefund(rq, { ...eq, text: `${q.name} fehlt oder ist abgelaufen — verlangt für ${wo}` });
      if (f) aus.push(f);
    }
  }
  return aus;
}

/**
 * Schreibweg: prüft Bereiche und Einteilung. Mit `altM` nur Geändertes streng.
 * Waisenschutz (M-UI-4, Option `waisen`, Vorgabe an): Ein gespeicherter Funktionsbereich, den die Übermittlung entfernt, darf in der
 * Einteilung (übermittelt, sonst gespeichert) nicht mehr vorkommen — sonst zeigte eine Einteilung auf nichts. Aus nur auf dem geprüften
 * Ausnahmeweg dieses Moduls (Art. 16/17, modul-wege.mjs), der Sachfeld und Einteilung je eigens löscht (wie bisher). Der Grund nennt
 * den Bereich, keine Person.
 * @param {any} neuM
 * @param {any} [altM]
 * @param {{ waisen?: boolean }} [o]
 * @returns {{ grund?: string }}
 */
export function funktionsZusammen(neuM, altM, { waisen = true } = {}) {
  if (!neuM || typeof neuM !== "object") return {};
  if (waisen && altM && Array.isArray(altM.funktionsbereiche) && neuM.funktionsbereiche !== undefined) {
    const bleibt = new Set(liste(neuM.funktionsbereiche).map((b) => b.id));
    const plan = istObjekt(neuM.funktionsPlan) ? neuM.funktionsPlan : istObjekt(altM.funktionsPlan) ? altM.funktionsPlan : {};
    const belegt = new Set(Object.values(plan));
    const b0 = liste(altM.funktionsbereiche).find((b) => !bleibt.has(b.id) && belegt.has(b.id));
    if (b0) return { grund: `Funktionsbereich ${String(b0.name || b0.id).slice(0, 40)}: Es sind noch Personen eingeteilt — erst die Einteilungen lösen.` };
  }
  if (!(altM && gleich(neuM.funktionsbereiche, altM.funktionsbereiche))) {
    const f = pruefeFunktionsbereiche(neuM.funktionsbereiche);
    if (f) return { grund: f };
  }
  const f2 = pruefeFunktionsPlan(neuM.funktionsPlan, altM && altM.funktionsPlan);
  if (f2) return { grund: f2 };
  /* Verweise: der Bereich gehört zum Betrieb, die Person ebenso (nur neue oder geänderte Einträge). */
  if (istObjekt(neuM.funktionsPlan)) {
    const bereiche = new Set((Array.isArray(neuM.funktionsbereiche) ? neuM.funktionsbereiche : []).filter(istObjekt).map((b) => b.id));
    const personen = Array.isArray(neuM.personen) ? new Set(neuM.personen.filter(istObjekt).map((p) => String(p.id))) : null;
    const vorher = istObjekt(altM && altM.funktionsPlan) ? altM.funktionsPlan : {};
    for (const [k, v] of Object.entries(neuM.funktionsPlan)) {
      if (hat(vorher, k) && vorher[k] === v) continue;
      if (!bereiche.has(v)) return { grund: "Funktionsplan: der Bereich ist unbekannt." };
      if (personen && !personen.has(k.slice(0, k.lastIndexOf("|")))) return { grund: "Funktionsplan: die Person gehört nicht zum Betrieb." };
    }
  }
  return {};
}
