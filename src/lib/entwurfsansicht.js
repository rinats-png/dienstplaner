/* ==========================================================================
   P18-10 b — Entwurfsansicht (WP-23 Option C; ENTSCHEIDUNG-ABSCHLUSS-2026-12-03 §4)

   Rein bis auf die Aktionen am Ende (sie rufen den Server über src/speicher.js):
   - differenzListe: je künftige Entwurfszelle des Monats veröffentlicht → Entwurf, Herkunft und Konflikt. Konflikt wie
     der Server (plan-veroeffentlichen.mjs, Konfliktmodell 2.5): veröffentlicht ≠ Basis und Entwurf ≠ veröffentlicht.
     „Veröffentlicht“ ist der Plan der Sicht (Abweichungen und Schichtfolge); die Entwurfszellen überlagern ihn nicht.
   - Verwerfen und Konflikt lösen gehen über POST /api/plan-entwurf (wert null bzw. der Entwurfswert neu auf die heutige
     Basis); Veröffentlichen über POST /api/plan-veroeffentlichen, erst im Prüfmodus, dann mit `bestaetigt`.
   - Dunkel: ohne ENTWURFSMODELL_AN genau true oder ohne Marke des Betriebs nichts.
   ========================================================================== */
import { ENTWURFSMODELL_AN, betriebMarkiert, aufgeloesterMonat, entwurfUeberlagert } from "../../server/lib/entwurfsmodell.mjs";
import { betriebstag } from "../../server/lib/betriebszeit.mjs";
import { planDienst } from "../../server/lib/fachpruefung.mjs";
import { uid } from "./format.js";
import { bestaetigungVermerken } from "./fachlogik.js";
import * as SP from "../speicher.js";
import { eigenesSpeichernAbschliessen, EIGENES_OFFEN } from "./entwurfsweg.js";

const istObjekt = (x) => !!x && typeof x === "object" && !Array.isArray(x);
const tagDes = (k) => String(k).slice(String(k).lastIndexOf("|") + 1);
const personDes = (k) => String(k).slice(0, String(k).lastIndexOf("|"));

/** Herkunft einer Entwurfszelle, für Menschen. */
export const HERKUNFT_TEXT = Object.freeze({
  "mensch": "Planung",
  "centric-vorschlag": "Vorschlag von CENTRIC",
  "centric-verbessern": "Verbesserung von CENTRIC",
  "wiederherstellung": "Wiederherstellung",
});

/** Ist das Entwurfsmodell für diesen Betrieb an? @param {any} m @param {any} [an] Schalter — nur für Prüfungen */
export function entwurfAktiv(m, an = ENTWURFSMODELL_AN) {
  return an === true && istObjekt(m) && betriebMarkiert(m);
}

/**
 * Der Stand, den die Planung im Monat bearbeitet: im Entwurfsmodell der veröffentlichte Plan mit den Entwurfszellen des Monats
 * (entwurfUeberlagert), sonst der Betrieb selbst (dasselbe Objekt). Rein; wirft nie. Für Rechnungen der Planung auf dem Arbeitsstand
 * (Umsetzungen, src/lib/planer-umsetzen.js) — keine Anzeige für Beschäftigte.
 * @param {any} m @param {string} ym @param {any} [an] Schalter — nur für Prüfungen
 */
export function planungsStand(m, ym, an = ENTWURFSMODELL_AN) {
  try { return entwurfAktiv(m, an) && istObjekt(m.entwurfAbweichungen) ? entwurfUeberlagert(m, ym) : m; } catch { return m; }
}

const versionIm = (m, ym) => {
  const f = istObjekt(m.freigaben) ? m.freigaben[ym] : null;
  return istObjekt(f) && Number.isInteger(f.stand) && f.stand >= 1 ? f.stand : null;
};
/**
 * P18-10 c (Beschäftigte): „Stand vom … (Version N)“ des veröffentlichten Monats, aus freigaben[ym] der Sicht (stand, zeit).
 * Null ohne Schalter, ohne Marke oder ohne veröffentlichte Version — die Oberfläche zeigt dann wie bisher. Die Zeit schreiben
 * die Serverwege als ISO; ohne gültige Zeit nur „Version N“.
 * @param {any} m @param {string} ym @param {any} [an] Schalter — nur für Prüfungen
 */
export function standHinweis(m, ym, an = ENTWURFSMODELL_AN) {
  if (!entwurfAktiv(m, an)) return null;
  const v = versionIm(m, ym);
  if (!v) return null;
  const z = m.freigaben[ym].zeit;
  const ms = typeof z === "string" && /^\d{4}-\d{2}-\d{2}T/.test(z) ? Date.parse(z) : NaN;
  if (Number.isNaN(ms)) return `Version ${v}`;
  const wann = new Date(ms).toLocaleString("de-DE", { timeZone: "Europe/Berlin", day: "2-digit", month: "2-digit",
    year: "numeric", hour: "2-digit", minute: "2-digit" });
  return `Stand vom ${wann} (Version ${v})`;
}
const entwurfIm = (m, ym) => (istObjekt(m.entwuerfe) && istObjekt(m.entwuerfe[ym]) ? m.entwuerfe[ym] : null);
const zellenIm = (m, ym) => Object.entries(istObjekt(m.entwurfAbweichungen) ? m.entwurfAbweichungen : {})
  .filter(([k, z]) => istObjekt(z) && tagDes(k).startsWith(`${ym}-`));

/**
 * Differenzliste eines Monats (rein).
 * @param {any} m Betrieb (Sicht der Planung) @param {string} ym @param {Date} jetzt @param {any} [an]
 * @returns {{ zeilen: Array<{ schluessel: string, person: string, name: string, tag: string, vorher: (string|null),
 *   nachher: (string|null), herkunft: string, konflikt: boolean }>, verfallen: number, konflikte: number }}
 */
export function differenzListe(m, ym, jetzt, an = ENTWURFSMODELL_AN) {
  const leer = { zeilen: [], verfallen: 0, konflikte: 0 };
  if (!entwurfAktiv(m, an)) return leer;
  const heute = betriebstag(jetzt);
  const veroeffentlicht = aufgeloesterMonat(m, ym);
  const personen = new Map((Array.isArray(m.personen) ? m.personen : []).filter(istObjekt).map((p) => [String(p.id), p]));
  let verfallen = 0;
  const zeilen = [];
  for (const [k, z] of zellenIm(m, ym)) {
    const tag = tagDes(k);
    if (tag <= heute) { verfallen++; continue; }
    const person = personDes(k);
    const p = personen.get(person);
    const vorher = typeof veroeffentlicht[k] === "string" ? veroeffentlicht[k] : null;
    /* wert null: zurück zur Schichtfolge — der Wert der Folge an diesem Tag. */
    const nachher = typeof z.wert === "string" ? z.wert : p ? planDienst(m, p, tag) || "-" : null;
    const basis = typeof z.basis === "string" ? z.basis : null;
    zeilen.push({ schluessel: k, person, name: p ? `${p.vorname || ""} ${p.nachname || ""}`.trim() : person, tag, vorher, nachher,
      herkunft: String(z.herkunft || ""), konflikt: vorher !== basis && nachher !== vorher });
  }
  zeilen.sort((a, b) => (a.tag === b.tag ? a.name.localeCompare(b.name, "de") : a.tag < b.tag ? -1 : 1));
  return { zeilen, verfallen, konflikte: zeilen.filter((z) => z.konflikt).length };
}

const entwurfsRumpf = (m, ym, zellen) => {
  const basisVersion = versionIm(m, ym);
  const e = entwurfIm(m, ym);
  const marke = e && typeof e.marke === "string" ? e.marke : null;
  if (!basisVersion || !marke || !zellen.length) return null;
  return { ym, basisVersion, marke, zellen };
};
const kuenftigeZelle = (m, ym, k, heute) => {
  const z = istObjekt(m.entwurfAbweichungen) ? m.entwurfAbweichungen[k] : null;
  return istObjekt(z) && tagDes(k).startsWith(`${ym}-`) && tagDes(k) > heute ? z : null;
};

/**
 * Rumpf für POST /api/plan-entwurf, der Zellen verwirft (wert null) — die genannten oder alle künftigen (null).
 * @param {any} m @param {string} ym @param {string[]|null} schluessel @param {Date} jetzt
 */
export function verwerfenRumpf(m, ym, schluessel, jetzt) {
  if (!istObjekt(m)) return null;
  const heute = betriebstag(jetzt);
  const keys = Array.isArray(schluessel) ? schluessel : zellenIm(m, ym).map(([k]) => k);
  const zellen = keys.filter((k) => kuenftigeZelle(m, ym, k, heute)).map((k) => ({ person: personDes(k), tag: tagDes(k), wert: null }));
  return entwurfsRumpf(m, ym, zellen);
}

/**
 * Rumpf, der den Konflikt einer Zelle löst: „meins“ schreibt den Entwurfswert neu (der Server setzt die heutige Basis),
 * „veroeffentlicht“ verwirft die Zelle.
 * @param {any} m @param {string} ym @param {string} k Schlüssel „Person|Tag“ @param {"meins"|"veroeffentlicht"} wahl @param {Date} jetzt
 */
export function konfliktRumpf(m, ym, k, wahl, jetzt) {
  if (!istObjekt(m)) return null;
  if (wahl === "veroeffentlicht") return verwerfenRumpf(m, ym, [k], jetzt);
  if (wahl !== "meins") return null;
  const z = kuenftigeZelle(m, ym, k, betriebstag(jetzt));
  if (!z) return null;
  const zelle = typeof z.wert === "string" ? { person: personDes(k), tag: tagDes(k), wert: z.wert } : { person: personDes(k), tag: tagDes(k), folge: true };
  return entwurfsRumpf(m, ym, [zelle]);
}

/**
 * Rumpf für POST /api/plan-veroeffentlichen. Ohne `bestaetigt` prüft der Server nur (Prüfmodus).
 * @param {any} m @param {string} ym @param {{ bestaetigt?: boolean, bestaetigungen?: any[] }} [extra]
 */
export function veroeffentlichenRumpf(m, ym, extra = {}) {
  const e = istObjekt(m) ? entwurfIm(m, ym) : null;
  return { ym, basisVersion: (istObjekt(m) && versionIm(m, ym)) || 0, entwurf: e && typeof e.entwurf === "string" ? e.entwurf : null, ...extra };
}

/**
 * Stand, auf den sich ein Prüfergebnis bezieht (Review W10 L-40): Basisversion und Entwurf-Hash. Ändert er sich, gilt die Prüfung nicht mehr.
 * @param {any} m @param {string} ym @returns {{ basisVersion: number, entwurf: (string|null) }}
 */
export function pruefStand(m, ym) {
  const r = veroeffentlichenRumpf(m, ym);
  return { basisVersion: r.basisVersion, entwurf: r.entwurf };
}
/** Gilt das Prüfergebnis noch für diesen Stand? @param {any} pruefung @param {any} m @param {string} ym */
export function pruefungGilt(pruefung, m, ym) {
  if (!istObjekt(pruefung) || !istObjekt(pruefung.stand)) return false;
  const s = pruefStand(m, ym);
  return pruefung.stand.basisVersion === s.basisVersion && pruefung.stand.entwurf === s.entwurf;
}

/** Antwort des Prüfmodus, für die Anzeige. @param {any} d */
export function pruefErgebnis(d) {
  const x = istObjekt(d) ? d : {};
  const b = istObjekt(x.befunde) ? x.befunde : {};
  const zahl = (v) => (Number.isInteger(v) && v >= 0 ? v : 0);
  const sperrend = Number.isInteger(b.sperrend) ? b.sperrend : 1;   // ohne Befunde: nicht freigebbar
  const e = { aenderungen: zahl(x.aenderungen), betroffene: zahl(x.betroffene), konflikte: zahl(x.konflikte), sperrend,
    warnend: zahl(b.warnend), stammdatenGeaendert: x.stammdatenGeaendert === true,
    /* Bekannte Ruhezeitunterschreitungen (Betreiberentscheidung 12.12.2026, Abschnitt 3), vom Server gezählt. */
    ruheUnter: zahl(istObjekt(x.ruhezeit) ? x.ruhezeit.unterschreitungen : 0), ruheAbs2: zahl(istObjekt(x.ruhezeit) ? x.ruhezeit.ausnahmenAbs2 : 0),
    /* § 5 Abs. 2 ArbZG (Entscheidung 12.12.2026 ab 19:00, Abschnitt 2): Zustände der Ausgleiche, wenn der Server sie mitgibt. */
    ruheAbs2Zustaende: istObjekt(x.ruhezeit) && istObjekt(x.ruhezeit.abs2) ? x.ruhezeit.abs2 : null };
  return { ...e, freigebbar: x.ok === true && e.sperrend === 0 && e.konflikte === 0 };
}

/**
 * Bestätigungen aus der Lage `bestaetigung-noetig` (wie die Bestätigungsfrage beim Speichern), Aktion „veroeffentlichen“.
 * @param {any} m @param {{ fachbefunde?: any[], sammelVorschlag?: any[] }} lage @param {boolean} gelesen
 * @param {boolean} sammel @param {any} wer
 */
export function bestaetigungenFuer(m, lage, gelesen, sammel, wer, begruendung = "") {
  if (sammel) return (Array.isArray(lage.sammelVorschlag) ? lage.sammelVorschlag : []).map((g) => ({ id: uid("bs"), art: "sammel",
    regel: g.regel, einheitId: g.einheitId, von: g.von, bis: g.bis, aktion: "veroeffentlichen", gelesen }));
  const best = { eintraege: (Array.isArray(lage.fachbefunde) ? lage.fachbefunde : []).map((f) => ({ personId: f.personId, datum: f.datum,
    dienstId: f.dienstId, befunde: f.befunde })), gelesen, grundArt: begruendung ? "sonstiges" : null, grundText: begruendung };
  const bekannt = new Set((istObjekt(m) && Array.isArray(m.bestaetigungen) ? m.bestaetigungen : []).map((e) => e && e.id));
  const neu = bestaetigungVermerken(istObjekt(m) ? m : {}, best, wer, "veroeffentlichen");
  return (neu.bestaetigungen || []).filter((e) => e && !bekannt.has(e.id));
}

/* ------------------------------ Aktionen -------------------------------- */
const ABGEMELDET = "Abgemeldet — bitte neu anmelden. Es wurde nichts geschrieben.";
const UNKLAR = "Ausgang unklar: Möglicherweise wurde gespeichert. Der Stand ist neu geladen — bitte prüfen, bevor du es erneut versuchst.";
const GELADEN = " Der aktuelle Stand ist geladen — bitte erneut prüfen.";
const TEXTE = {
  "entwurf-konflikt": (d) => `${d.konflikte || "Einige"} Zelle${d.konflikte === 1 ? "" : "n"} im Konflikt mit dem veröffentlichten Plan — bitte zuerst lösen.`,
  "befund-sperrt": (d) => `Eine Regel sperrt: ${String(d.text || "").replace(/\.$/, "") || "Prüfung"}.`,
  "bestaetigung-ungueltig": (d) => `Die Bestätigung wurde nicht angenommen${d.text ? `: ${d.text}` : ""}.`,
  "bereits-veroeffentlicht": (d) => `Dieser Entwurf ist bereits veröffentlicht${Number.isInteger(d.version) ? ` (Version ${d.version})` : ""}.`,
  "veroeffentlichung-geaendert": () => `Der Plan wurde inzwischen veröffentlicht oder geändert.${GELADEN}`,
  "entwurf-geaendert": () => `Der Entwurf wurde inzwischen geändert.${GELADEN}`,
  "entwurf-unstimmig": () => `Der Entwurf ist nicht stimmig.${GELADEN}`,
  "pruefung-zu-lang": () => "Die Prüfung hat zu lange gedauert. Bitte später erneut versuchen.",
  "monat-abgeschlossen": () => "Dieser Monat ist abgeschlossen.",
  "vergangen": () => "Der Monat oder Tag ist inzwischen vorbei.",
  "keine-berechtigung": () => "Dafür fehlt die Berechtigung.",
  "einrichtung-fehlt": () => "Der Entwurf ist auf diesem Server nicht eingerichtet. Bitte den Betreiber informieren.",
};
const NACHLADEN = new Set(["veroeffentlichung-geaendert", "entwurf-geaendert", "entwurf-unstimmig", "bereits-veroeffentlicht"]);
const grundText = (d) => { const t = TEXTE[d.code]; return t ? t(d) : String(d.text || d.fehler || "Nicht ausgeführt."); };
const betriebDer = (k) => {
  const s = k.ref.current;
  return s && Array.isArray(s.mandanten) ? s.mandanten.find((x) => x.id === s.session.mandantId) || null : null;
};

/* Review W10 L-41: Status ab 500 oder leere Daten heißt „Ausgang unklar“ (etwa 504 vom Proxy: geschrieben oder nicht) — neu laden.
   I-w: „nicht-angemeldet“ (401) eigens melden; die Anfrage wurde nicht ausgeführt. */
async function rufen(k, senden, rumpf) {
  /* P18-13 F-1: erst die eigene Speicherwarteschlange (entwurfsweg.js eigenesSpeichernAbschliessen). */
  if (!(await eigenesSpeichernAbschliessen())) { k.melde(EIGENES_OFFEN); return null; }
  let r;
  try { r = await senden(rumpf); }
  catch (e) {
    if (e && e.message === "nicht-angemeldet") { k.melde(ABGEMELDET); return null; }
    await k.serverstandNachladen((s) => s); k.melde(UNKLAR); return null;
  }
  const d = r && istObjekt(r.daten) ? r.daten : {};
  if (!r || !Number.isInteger(r.status) || r.status >= 500 || !Object.keys(d).length) {
    await k.serverstandNachladen((s) => s); k.melde(UNKLAR); return null;
  }
  return { r, d };
}
async function absage(k, d) {
  if (d.neuAnmelden === true) { k.melde(String(d.text || d.fehler || "Bitte neu anmelden.")); return; }
  if (NACHLADEN.has(d.code)) await k.serverstandNachladen((s) => s);
  k.melde(grundText(d));
}
async function entwurfSchreiben(k, rumpf, erfolg) {
  if (!rumpf) { k.melde("Nichts zu ändern."); return false; }
  const a = await rufen(k, SP.planEntwurfSenden, rumpf);
  if (!a) return false;
  if (a.r.status === 200 && a.d.ok === true) { await k.serverstandNachladen((s) => s); k.melde(erfolg); return true; }
  await absage(k, a.d);
  return false;
}

/** Zellen verwerfen (die genannten oder alle künftigen des Monats). @param {any} k @param {string} ym @param {string[]|null} schluessel */
export function entwurfVerwerfen(k, ym, schluessel) {
  const m = betriebDer(k);
  return entwurfSchreiben(k, m ? verwerfenRumpf(m, ym, schluessel, new Date()) : null, "Aus dem Entwurf verworfen.");
}
/** Konflikt einer Zelle lösen. @param {any} k @param {string} ym @param {string} schluessel @param {"meins"|"veroeffentlicht"} wahl */
export function konfliktLoesen(k, ym, schluessel, wahl) {
  const m = betriebDer(k);
  return entwurfSchreiben(k, m ? konfliktRumpf(m, ym, schluessel, wahl, new Date()) : null,
    wahl === "meins" ? "Entwurf beibehalten — auf den aktuellen Plan bezogen." : "Veröffentlichter Wert übernommen.");
}
/**
 * Prüfmodus: Ergebnis für die Anzeige samt dem geprüften Stand (`stand`, L-40) oder null (Grund gemeldet).
 * @param {any} k @param {string} ym
 */
export async function veroeffentlichungPruefen(k, ym) {
  const m = betriebDer(k);
  if (!m) return null;
  const rumpf = veroeffentlichenRumpf(m, ym);
  const a = await rufen(k, SP.planVeroeffentlichenSenden, rumpf);
  if (!a) return null;
  if (a.r.status === 200 && a.d.ok === true) return { ...pruefErgebnis(a.d), stand: { basisVersion: rumpf.basisVersion, entwurf: rumpf.entwurf } };
  await absage(k, a.d);
  return null;
}
/**
 * Veröffentlichen (mit `bestaetigt`). `{ ok: true }`, `{ ok: false }` (Grund gemeldet) oder `{ bestaetigen: lage }`, wenn der
 * Server Bestätigungen verlangt — der zweite Aufruf trägt sie mit. Review W10 L-40: `stand` ist der Stand aus dem Prüfmodus; gesendet wird
 * genau er (nie der inzwischen geladene), damit nur das veröffentlicht wird, was geprüft wurde.
 * @param {any} k @param {string} ym @param {any[]} [bestaetigungen] @param {{ basisVersion: number, entwurf: (string|null) }} [stand]
 */
export async function veroeffentlichen(k, ym, bestaetigungen, stand) {
  const m = betriebDer(k);
  if (!m) return { ok: false };
  const rumpf = veroeffentlichenRumpf(m, ym, { bestaetigt: true, ...(Array.isArray(bestaetigungen) && bestaetigungen.length ? { bestaetigungen } : {}) });
  if (istObjekt(stand)) { rumpf.basisVersion = stand.basisVersion; rumpf.entwurf = stand.entwurf; }
  const a = await rufen(k, SP.planVeroeffentlichenSenden, rumpf);
  if (!a) return { ok: false };
  if (a.r.status === 200 && a.d.ok === true && a.d.geschrieben === true) {
    await k.serverstandNachladen((s) => s);
    k.melde(`Veröffentlicht — Version ${a.d.version}.`);
    return { ok: true };
  }
  if (a.d.code === "bestaetigung-noetig")
    return { bestaetigen: { fachbefunde: Array.isArray(a.d.fachbefunde) ? a.d.fachbefunde : [], sammelVorschlag: Array.isArray(a.d.sammelVorschlag) ? a.d.sammelVorschlag : [] } };
  await absage(k, a.d);
  return { ok: false };
}
