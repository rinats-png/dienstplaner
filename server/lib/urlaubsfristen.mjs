/* ==========================================================================
   URLAUBSÜBERTRAG UND FRISTEN (Betreiberauftrag 13.12.2026, 13 Uhr)

   Resturlaub je Anspruchsjahr und Anspruchsart, Übertrag ins Folgejahr, mögliche
   Verfallsfristen, Mitwirkung des Arbeitgebers (Hinweis, Aufforderung, Kenntnis-
   nahme), langandauernde Arbeitsunfähigkeit, § 9 BUrlG und Historie — als REINE
   Rechnung über gespeicherte Ereignisse. Nichts wird hier gebucht, gelöscht oder
   versendet.

   Grundsätze (Auftrag):
   - Der Übertrag ist abgeleitet, nie gebucht: der Rest eines Jahres ist der Anfang
     des nächsten. Wiederholtes Rechnen ergibt dasselbe — keine doppelte Gutschrift.
   - Kein Verfall ohne ausdrückliche Feststellung (Ereignis `verfall`). Die Rechnung
     zeigt nur, ab wann ein Verfall möglich wäre und was dafür fehlt. Eine
     Feststellung ist nur zulässig, wenn alle Voraussetzungen nachgewiesen sind und
     nichts zur Prüfung offen ist (`verfallPruefen`); sonst bleibt der Anspruch.
   - Gesetzlicher Urlaub (Mindest- und Zusatzurlaub, § 7 Abs. 3 BUrlG, § 208 SGB IX):
     Frist 31.12., mit dokumentiertem Übertragungsgrund 31.03. des Folgejahres —
     jeweils nur, wenn der Arbeitgeber rechtzeitig konkret hingewiesen, zur
     Inanspruchnahme aufgefordert und über den Verfall belehrt hat (EuGH C-684/16,
     BAG 19.02.2019, 9 AZR 423/16) und die Kenntnisnahme nachgewiesen ist. Ein
     versendeter Hinweis allein genügt nicht. Ohne erfüllte Mitwirkung tritt der Rest
     zum Urlaub des Folgejahres und teilt dessen Frist.
   - Langandauernde Arbeitsunfähigkeit: 15 Monate nach Ende des Urlaubsjahres nur,
     wenn sie das ganze Urlaubsjahr bestand, oder wenn der Hinweis vor ihrem Beginn
     erfüllt war (BAG 20.12.2022, 9 AZR 245/19 und 9 AZR 401/19). Stets zur Prüfung
     gekennzeichnet — die Rechnung stellt hier nie selbst einen Verfall fest.
   - Verjährung (BAG 20.12.2022, 9 AZR 266/20): beginnt erst mit Schluss des Jahres,
     in dem der Arbeitgeber seine Mitwirkung erfüllt hat; sie ist eine Einrede und
     wird nie automatisch angewandt.
   - Tariflicher und vertraglicher Mehrurlaub folgt dem Gesetz, solange der Betrieb
     keine abweichende Regel mit Fundstelle hinterlegt hat (`einstellungen.regeln`).
   - Unbekannte Anspruchsart („unbestimmt“, etwa Altbestand oder fehlende Aufteilung)
     wird wie gesetzlicher Urlaub behandelt und zur Prüfung gekennzeichnet.
   - Austritt: Rest wird abgegolten (§ 7 Abs. 4 BUrlG), kein Verfall; zur Prüfung.

   Ablage am Betrieb (nur über den eigenen Endpunkt, nie über das allgemeine Speichern):
     m.urlaubskonten = { "<personId>": { ereignisse: [Ereignis, …] } }   nur anhängen
     m.einstellungen.urlaubsfristen = { ab: Jahr, tilgung?, tilgungGrundlage?, hinweisVorlaufTage?, regeln?: { tarif?, vertrag? }, halbeTage?: { grundlage } }
   Halbe Urlaubstage (Betreiberentscheidung 13.12. 6B, Vorgabe aus): Ereignis `halbtag` zählt 0,5 Tage ausschließlich gegen
   tariflichen oder vertraglichen Mehrurlaub, nie gegen gesetzlichen oder nicht zugeordneten Urlaub; ohne Deckung wird er nicht
   angerechnet. Einschalten nur mit dokumentierter Rechtsgrundlage. Offen und vom Betrieb zu klären: ob die Grundlage halbe Tage
   trägt, Mitbestimmung (§ 87 Abs. 1 Nr. 5 BetrVG), Arbeitszeit und Entgelt des halben Tages (hier nicht gerechnet).
   Verrechnung (Betreiberentscheidung 13.12. 8B; BAG 01.03.2022, 9 AZR 353/21; § 366 BGB): ältestes Anspruchsjahr zuerst, darin
   gesetzlicher Urlaub zuerst. Eine andere Reihenfolge nur mit dokumentierter Grundlage (`tilgungGrundlage`), sonst gilt die Vorgabe.
   Ereignis: { id, typ, am (ISO-Zeit, Server), von: { personId, name, rolle }, … } — Typen in EREIGNIS_FORMEN.
   Rein: kein Netz, keine Ablage, keine Uhr (Stichtag kommt herein).
   ========================================================================== */

import { luecken, lueckeUeber } from "./beschaeftigung.mjs";
import { betriebstag } from "./betriebszeit.mjs";
const TAG_DATUM = /^(\d{4})-(\d{2})-(\d{2})$/;
function gueltigesDatum(s) {
  const t = typeof s === "string" ? TAG_DATUM.exec(s) : null;
  if (!t) return false;
  return new Date(Date.UTC(Number(t[1]), Number(t[2]) - 1, Number(t[3]))).toISOString().slice(0, 10) === s;
}

export const KONTEN_FELD = "urlaubskonten";
export const EINSTELLUNG_FELD = "urlaubsfristen";
export const ANSPRUCHSARTEN = Object.freeze(["mindest", "zusatz", "tarif", "vertrag", "unbestimmt"]);
/** Arten, die stets dem gesetzlichen Fristenregime folgen („unbestimmt“ zum Schutz ebenfalls). */
export const GESETZLICH = Object.freeze(["mindest", "zusatz", "unbestimmt"]);
export const ART_TEXT = Object.freeze({ mindest: "gesetzlicher Mindesturlaub", zusatz: "gesetzlicher Zusatzurlaub",
  tarif: "tariflicher Mehrurlaub", vertrag: "vertraglicher Mehrurlaub", unbestimmt: "Urlaub (Art nicht zugeordnet)" });
export const TILGUNG = Object.freeze(["gesetzlichZuerst", "fruehesteFrist", "mehrurlaubZuerst"]);
/** Reihenfolge ohne abweichende Grundlage. */
export const TILGUNG_STANDARD = "gesetzlichZuerst";
export const KENNTNIS_WEGE = Object.freeze(["app", "unterschrift", "empfangsbestaetigung", "zugangsnachweis"]);
export const GRUENDE = Object.freeze(["betrieblich", "persoenlich"]);
export const HINWEIS_VORLAUF_STANDARD = 92;
/** Ereignisse, die eine spätere Stornierung aufheben darf (Hinweise und Kenntnisnahmen bleiben als Nachweis stehen). */
export const STORNIERBAR = Object.freeze(["aufteilung", "uebernahme", "korrektur", "uebertragungsgrund", "arbeitsunfaehigkeit", "verfall", "halbtag"]);

const istTag = gueltigesDatum;
const istObjekt = (x) => !!x && typeof x === "object" && !Array.isArray(x);
const r2 = (x) => Math.round(x * 100) / 100;
const zahl = (x) => typeof x === "number" && Number.isFinite(x);
const ms = (d) => Date.UTC(Number(d.slice(0, 4)), Number(d.slice(5, 7)) - 1, Number(d.slice(8, 10)));
const iso = (t) => new Date(t).toISOString().slice(0, 10);
const tagDiff = (a, b) => Math.round((ms(b) - ms(a)) / 86400000);
const plusTage = (d, n) => iso(ms(d) + n * 86400000);
export const tagVon = (zeit) => {
  if (typeof zeit !== "string" || !istTag(zeit.slice(0, 10))) return null;
  if (zeit.length === 10) return zeit;
  if (zeit[10] === "T") {
    const t = Date.parse(zeit);
    if (Number.isFinite(t)) return betriebstag(new Date(t));
  }
  return null;
};
/** Letzter Tag des Monats, der k Monate nach dem Dezember des Jahres j liegt (k = 0: 31.12.j, 3: 31.03.j+1). */
export const monatsende = (j, k) => iso(Date.UTC(j, 12 + k, 0));
export const de = (d) => `${d.slice(8, 10)}.${d.slice(5, 7)}.${d.slice(0, 4)}`;
const tageText = (n) => `${String(r2(n)).replace(".", ",")} ${n === 1 ? "Tag" : "Tage"}`;

/* ------------------------------ Einstellungen ------------------------------ */

/** Gültige Regel für tariflichen/vertraglichen Mehrurlaub — oder null (dann gilt das Gesetz). */
function regelGueltig(r) {
  if (!istObjekt(r)) return null;
  const k = r.verfallMonate;
  if (!(Number.isInteger(k) && k >= 0 && k <= 24)) return null;
  if (typeof r.fundstelle !== "string" || !r.fundstelle.trim()) return null;
  return { verfallMonate: k, mitwirkung: r.mitwirkung !== false, fundstelle: r.fundstelle.trim().slice(0, 200) };
}

/** Fehlertext der Einstellung — oder null. */
export function einstellungFehler(e) {
  if (!istObjekt(e)) return "Keine gültige Form.";
  if (!(Number.isInteger(e.ab) && e.ab >= 2000 && e.ab <= 2100)) return "„ab“: das erste Jahr, für das Fristen geführt werden.";
  if (e.tilgung !== undefined && !TILGUNG.includes(e.tilgung)) return `„tilgung“: ${TILGUNG.join(", ")}.`;
  if (e.tilgung !== undefined && e.tilgung !== TILGUNG_STANDARD && !text(e.tilgungGrundlage))
    return "Eine andere Reihenfolge als „gesetzlicher Urlaub zuerst“ braucht eine dokumentierte Grundlage (Tarifvertrag, Vertragsklausel oder Tilgungsbestimmung).";
  if (e.hinweisVorlaufTage !== undefined && !(Number.isInteger(e.hinweisVorlaufTage) && e.hinweisVorlaufTage >= 14 && e.hinweisVorlaufTage <= 365))
    return "„hinweisVorlaufTage“: 14 bis 365.";
  if (e.altbestandJahr !== undefined && !(Number.isInteger(e.altbestandJahr) && e.altbestandJahr >= 2000 && e.altbestandJahr <= 2100))
    return "„altbestandJahr“: Bezugsjahr des bisherigen Urlaubsübertrags.";
  if (e.halbeTage !== undefined && e.halbeTage !== null && !(istObjekt(e.halbeTage) && text(e.halbeTage.grundlage)))
    return "Halbe Urlaubstage brauchen eine dokumentierte Rechtsgrundlage (Tarifvertrag, Betriebsvereinbarung oder Vertragsklausel).";
  if (e.regeln !== undefined) {
    if (!istObjekt(e.regeln) || Object.keys(e.regeln).some((k) => k !== "tarif" && k !== "vertrag")) return "„regeln“: nur „tarif“ und „vertrag“.";
    for (const [k, r] of Object.entries(e.regeln))
      if (r !== null && !regelGueltig(r)) return `Regel „${k}“: verfallMonate 0 bis 24 und eine Fundstelle (Tarifvertrag oder Vertragsklausel).`;
  }
  return null;
}

/** Wirksame Einstellung eines Betriebs — oder null, wenn der Betrieb keine Fristen führt. */
export function einstellungVon(m) {
  const roh = m && istObjekt(m.einstellungen) ? m.einstellungen[EINSTELLUNG_FELD] : null;
  /* Gespeicherte abweichende Reihenfolge ohne Grundlage: die Fristen bleiben eingeschaltet, verrechnet wird nach der Vorgabe. */
  const e = istObjekt(roh) && !text(roh.tilgungGrundlage) && TILGUNG.includes(roh.tilgung) ? { ...roh, tilgung: TILGUNG_STANDARD } : roh;
  if (!istObjekt(e) || einstellungFehler(e)) return null;
  const regeln = {};
  for (const k of ["tarif", "vertrag"]) { const r = regelGueltig(e.regeln && e.regeln[k]); if (r) regeln[k] = r; }
  return { ab: e.ab, tilgung: e.tilgung || TILGUNG_STANDARD, hinweisVorlaufTage: e.hinweisVorlaufTage || HINWEIS_VORLAUF_STANDARD, regeln,
    ...(Number.isInteger(e.altbestandJahr) ? { altbestandJahr: e.altbestandJahr } : {}),
    ...(e.halbeTage ? { halbeTage: { grundlage: e.halbeTage.grundlage } } : {}) };
}

/* ------------------------------- Ereignisse -------------------------------- */

const posten = (x) => Array.isArray(x) ? x : [];
const artOk = (a) => ANSPRUCHSARTEN.includes(a);
const jahrOk = (j) => Number.isInteger(j) && j >= 1990 && j <= 2100;
const text = (t, max = 500) => typeof t === "string" && t.trim().length > 0 && t.length <= max;

/** Prüfung der fachlichen Felder je Typ (ohne id/am/von, die der Server setzt). Rückgabe: Fehlertext oder null. */
export const EREIGNIS_FORMEN = Object.freeze({
  /** Aufteilung des Jahresanspruchs nach Arten; die Summe soll dem Jahresanspruch entsprechen. */
  aufteilung: (e) => (!jahrOk(e.jahr) ? "Jahr fehlt." : !istObjekt(e.tage) || !Object.keys(e.tage).length
    || Object.entries(e.tage).some(([a, t]) => !artOk(a) || a === "unbestimmt" || !zahl(t) || t < 0 || t > 366) ? "Tage je Art (mindest, zusatz, tarif, vertrag)." : null),
  /** Bestehender Resturlaub aus der Zeit vor dem Fristenkonto (Anfangsbestand). */
  uebernahme: (e) => (!jahrOk(e.jahr) ? "Anspruchsjahr fehlt." : !artOk(e.art) ? "Anspruchsart fehlt." : !zahl(e.tage) || e.tage <= 0 || e.tage > 366 ? "Tage: über 0 bis 366." : !text(e.grund) ? "Grund fehlt." : null),
  /** Gutschrift (+) oder Abzug (−) mit Grund; wirkt ab ihrem Zeitpunkt. */
  korrektur: (e) => (!jahrOk(e.jahr) ? "Anspruchsjahr fehlt." : !artOk(e.art) ? "Anspruchsart fehlt." : !zahl(e.tage) || e.tage === 0 || Math.abs(e.tage) > 366 ? "Tage: ungleich 0, höchstens 366." : !text(e.grund) ? "Grund fehlt." : null),
  /** Hinweis an die beschäftigte Person; `posten` nennt je Anspruchsjahr/-art die Tage und die Frist. */
  hinweis: (e) => (!posten(e.posten).length || e.posten.length > 50 || e.posten.some((p) => !istObjekt(p) || !jahrOk(p.jahr) || (p.art !== null && p.art !== undefined && !artOk(p.art)) || !zahl(p.tage) || p.tage < 0 || !istTag(p.fristEnde))
    ? "Posten: Anspruchsjahr, Art (oder leer für alle), Tage und Fristende." : typeof e.aufforderung !== "boolean" || typeof e.belehrung !== "boolean" ? "Aufforderung und Verfallsbelehrung angeben (ja/nein)."
      : !text(e.kanal, 40) ? "Kanal fehlt." : e.text !== undefined && !(typeof e.text === "string" && e.text.length <= 4000) ? "Text: höchstens 4000 Zeichen."
        : e.nachrichtId !== undefined && !text(e.nachrichtId, 80) ? "Bezug auf die Mitteilung ungültig." : null),
  /** Nachweis, dass der Hinweis die Person erreicht hat. */
  kenntnisnahme: (e) => (!text(e.hinweisId, 80) ? "Bezug auf den Hinweis fehlt." : !KENNTNIS_WEGE.includes(e.weg) ? `Weg: ${KENNTNIS_WEGE.join(", ")}.`
    : e.weg !== "app" && !text(e.nachweis) ? "Nachweis beschreiben (etwa: unterschriebene Empfangsbestätigung vom …)." : e.datum !== undefined && !istTag(e.datum) ? "Datum ungültig." : null),
  /** Dringender betrieblicher oder persönlicher Grund für die Übertragung zum 31.03. (§ 7 Abs. 3 Satz 2 BUrlG). */
  uebertragungsgrund: (e) => (!jahrOk(e.jahr) ? "Jahr fehlt." : !GRUENDE.includes(e.grund) ? "Grund: betrieblich oder persönlich." : e.art !== undefined && e.art !== null && !artOk(e.art) ? "Art ungültig." : !text(e.text) ? "Begründung fehlt." : null),
  /** Arbeitsunfähigkeit: `nachweis` (ärztlich, § 9 BUrlG) und `langandauernd` (gesonderte Fristbehandlung). */
  arbeitsunfaehigkeit: (e) => (!istTag(e.vonTag) ? "Beginn fehlt." : e.bisTag !== null && e.bisTag !== undefined && (!istTag(e.bisTag) || e.bisTag < e.vonTag) ? "Ende ungültig." : typeof e.nachweis !== "boolean" || typeof e.langandauernd !== "boolean" ? "Nachweis und langandauernd angeben (ja/nein)." : null),
  /** Ein halber Urlaubstag aus dem Mehrurlaub. */
  halbtag: (e) => (!istTag(e.datum) ? "Datum fehlt." : null),
  /** Vermerk über eine Prüfung (ändert keinen Stand). */
  pruefvermerk: (e) => (e.jahr !== undefined && !jahrOk(e.jahr) ? "Jahr ungültig." : e.art !== undefined && e.art !== null && !artOk(e.art) ? "Art ungültig."
    : !text(e.text, 1000) ? "Vermerk fehlt." : null),
  /** Festgestellter Verfall — nur, wenn verfallPruefen ihn zulässt. */
  verfall: (e) => (!jahrOk(e.jahr) ? "Anspruchsjahr fehlt." : !artOk(e.art) ? "Anspruchsart fehlt." : !istTag(e.fristEnde) ? "Fristende fehlt." : !zahl(e.tage) || e.tage <= 0 ? "Tage fehlen." : !text(e.begruendung) ? "Begründung fehlt." : null),
  /** Festgehaltener Stand zum Jahreswechsel (Historie; wirkt nicht auf die Rechnung). */
  jahresstand: (e) => (!jahrOk(e.jahr) ? "Jahr fehlt." : !posten(e.posten).length && !Array.isArray(e.posten) ? "Posten fehlen." : null),
  /** Hebt ein früheres Ereignis auf (es bleibt in der Historie). */
  storno: (e) => (!text(e.bezug, 80) ? "Bezug fehlt." : !text(e.grund) ? "Grund fehlt." : null),
});

/** Die wirksamen Ereignisse: ohne stornierte und ohne Stornos selbst. */
export function wirksameEreignisse(liste) {
  const alle = posten(liste).filter((e) => istObjekt(e) && typeof e.typ === "string");
  const storniert = new Set(alle.filter((e) => e.typ === "storno").map((e) => String(e.bezug)));
  return alle.filter((e) => e.typ !== "storno" && !storniert.has(String(e.id)));
}

/* --------------------------------- Rechnung -------------------------------- */

function artRang(tilgung, regeln) {
  const g = { mindest: 0, zusatz: 1, unbestimmt: 2, tarif: 3, vertrag: 4 };
  if (tilgung === "gesetzlichZuerst") return (a) => g[a];
  if (tilgung === "mehrurlaubZuerst") return (a) => ({ vertrag: 0, tarif: 1, unbestimmt: 2, zusatz: 3, mindest: 4 })[a];
  /* früheste Frist: Mehrurlaub mit kürzerer hinterlegter Frist zuerst, sonst gesetzlich zuerst. */
  return (a) => ((regeln[a] ? regeln[a].verfallMonate : 0) * 10 + g[a]);
}

const beschaeftigtIm = (j, eintritt, austritt) => (!istTag(eintritt) || Number(eintritt.slice(0, 4)) <= j) && (!istTag(austritt) || Number(austritt.slice(0, 4)) >= j);

/**
 * Resturlaub, Übertrag und Fristen einer Person.
 * @param {object} e
 * @param {{ab:number, tilgung:string, hinweisVorlaufTage:number, regeln:any, altbestandJahr?:number}} e.einstellung  aus einstellungVon
 * @param {string} e.stichtag  heute (Betriebstag)
 * @param {number} e.bisJahr   letztes zu rechnendes Anspruchsjahr (meist das Jahr des Stichtags)
 * @param {Record<string, number|null>} e.ansprueche  Jahresanspruch je Jahr (anspruchImJahr), ohne Übertrag
 * @param {{datum:string, tage:number}[]} e.verbrauch  Urlaubstage (gezählt wie im Urlaubskonto), auch geplante
 * @param {string[]} [e.krankImUrlaub]  Urlaubstage, an denen zugleich Krankheit eingetragen ist (§ 9)
 * @param {Record<string, number|null>} [e.arbeitstage]  Arbeitstage je Woche je Jahr (für „rechtzeitig“)
 * @param {number} [e.altbestand]  bisheriger Urlaubsübertrag der Person (nur ohne Übernahme-Ereignisse)
 * @param {string} [e.eintritt] @param {string|null} [e.austritt]
 * @param {{von: string, ab: string}[]} [e.unterbrechungen]  Lücken bei Wiedereintritt
 * @param {any[]} [e.ereignisse]
 */
export function urlaubsfristenRechnen({ einstellung, stichtag, bisJahr, ansprueche = {}, verbrauch = [], krankImUrlaub = [],
  arbeitstage = {}, altbestand = 0, eintritt = null, austritt = null, unterbrechungen = [], ereignisse = [] }) {
  const ab = einstellung.ab;
  const aktiv = wirksameEreignisse(ereignisse);
  const nach = (typ) => aktiv.filter((x) => x.typ === typ);
  const personPruefen = [];
  /** @type {Map<string, any>} */
  const P = new Map();
  const schl = (j, a) => `${j}|${a}`;
  const hol = (j, a) => {
    const k = schl(j, a);
    if (!P.has(k)) P.set(k, { schluessel: k, jahr: j, art: a, gesetzlich: GESETZLICH.includes(a) || !einstellung.regeln[a],
      anspruch: 0, uebernommen: 0, korrektur: 0, gutschrift9: 0, verbraucht: 0, verfallen: 0, rest: 0, kette: [], pruefen: [] });
    return P.get(k);
  };
  const zeitachse = [];   // { datum, ord, tu }
  const bis = Math.max(ab, bisJahr);

  /* Ansprüche je Jahr, nach Arten aufgeteilt. */
  for (let j = ab; j <= bis; j++) {
    if (!beschaeftigtIm(j, eintritt, austritt) || lueckeUeber({ unterbrechungen }, `${j}-01-01`, `${j}-12-31`)) continue;
    const gesamt = ansprueche[String(j)];
    if (!zahl(gesamt)) { personPruefen.push(`Für ${j} ist kein Jahresanspruch hinterlegt.`); continue; }
    const auf = nach("aufteilung").filter((x) => x.jahr === j).pop();
    let teile = { unbestimmt: gesamt };
    if (auf) {
      const summe = r2(Object.values(auf.tage).reduce((s, t) => s + t, 0));
      if (summe > gesamt + 1e-9) personPruefen.push(`Aufteilung ${j} (${tageText(summe)}) übersteigt den Jahresanspruch (${tageText(gesamt)}); nicht angewandt.`);
      else {
        teile = { ...auf.tage };
        if (summe < gesamt - 1e-9) { teile.unbestimmt = r2(gesamt - summe); personPruefen.push(`Aufteilung ${j} deckt ${tageText(r2(gesamt - summe))} nicht ab (Art nicht zugeordnet).`); }
      }
    }
    for (const [a, t] of Object.entries(teile)) if (t > 0) zeitachse.push({ datum: `${j}-01-01`, ord: 0, tu: () => { const p = hol(j, a); p.anspruch = r2(p.anspruch + t); p.rest = r2(p.rest + t); } });
  }

  /* Aufhebungen (Storno): Buchende Einträge wirken bis zur Aufhebung und werden ab deren Zeitpunkt zurückgenommen — nie
     rückwirkend in abgeschlossene Jahre. Was nur bewertet (Hinweis, Grund, Aufteilung, Arbeitsunfähigkeit für die Frist),
     zählt nach dem wirksamen Stand; eine aufgehobene Aufteilung wird zur Prüfung gemeldet. */
  const alle = posten(ereignisse).filter((e) => istObjekt(e) && typeof e.typ === "string");
  const stornoAm = new Map();
  for (const s0 of alle.filter((e) => e.typ === "storno")) if (!stornoAm.has(String(s0.bezug))) stornoAm.set(String(s0.bezug), tagVon(s0.am));
  const buchend = (typ) => alle.filter((x) => x.typ === typ);
  const start = `${ab}-01-01`;
  const abDatum = (d) => (d && d > start ? d : start);
  /** Einen buchenden Schritt planen; bei Aufhebung die Rücknahme ab deren Tag (nicht vor dem Schritt selbst). */
  const buchen = (e, datum, ord, hin, zurueck) => {
    let wert = 0;
    zeitachse.push({ datum, ord, tu: () => { wert = hin(); } });
    const s0 = stornoAm.get(String(e.id));
    if (s0 !== undefined) zeitachse.push({ datum: s0 && s0 > datum ? s0 : datum, ord: 1, tu: () => zurueck(wert) });
  };
  for (const a of alle.filter((e) => e.typ === "aufteilung" && stornoAm.has(String(e.id))))
    personPruefen.push(`Aufteilung ${a.jahr} wurde aufgehoben; die Zuordnung der Arten gilt rückwirkend neu — bitte prüfen.`);

  /* Anfangsbestand: der bisherige Urlaubsübertrag (Altbestand). Sein Bezugsjahr (altbestandJahr, beim Einrichten
     festgehalten) bestimmt, wie er zählt:
     - gleich dem ersten Fristenjahr: Rest des Vorjahres;
     - früher: mit Ansprüchen und Verbrauch der Jahre bis zum Fristenbeginn fortgeschrieben;
     - später oder unbekannt: nichts angenommen, zur Prüfung (nichts geht verloren, nichts doppelt).
     Übernahmen ordnen ihn Jahren und Arten zu; ein nicht zugeordneter Teil bleibt als „unbestimmt“ stehen. */
  const bj = Number.isInteger(einstellung.altbestandJahr) ? einstellung.altbestandJahr : null;
  const roh = zahl(altbestand) ? altbestand : 0;
  let alt = 0;
  if (roh !== 0 && istTag(eintritt) && eintritt >= start)
    personPruefen.push(`Bisheriger Urlaubsübertrag (${tageText(roh)}) bei Eintritt am ${de(eintritt)} nach Beginn des Fristenkontos: Herkunft prüfen.`);
  if (beschaeftigtIm(ab, eintritt, austritt) || roh !== 0) {
    if (bj === null) {
      alt = roh;
      if (roh) personPruefen.push(`Bezugsjahr des bisherigen Urlaubsübertrags (${tageText(roh)}) nicht festgehalten; als Rest von ${ab - 1} angenommen.`);
    } else if (bj > ab) {
      if (roh) personPruefen.push(`Bisheriger Urlaubsübertrag (${tageText(roh)}, Bezugsjahr ${bj}) liegt nach dem ersten Fristenjahr ${ab}; nicht angerechnet — bitte als Übernahme oder Korrektur erfassen.`);
    } else {
      alt = roh;
      if (bj < ab) {
        for (let y = bj; y < ab; y++) {
          if (!beschaeftigtIm(y, eintritt, austritt)) continue;
          const a = ansprueche[String(y)];
          if (!zahl(a)) personPruefen.push(`Für ${y} ist kein Jahresanspruch hinterlegt (Fortschreibung des Altbestands).`);
          else alt += a;
        }
        alt -= posten(verbrauch).filter((v) => istObjekt(v) && istTag(v.datum) && zahl(v.tage) && v.datum >= `${bj}-01-01` && v.datum < start)
          .reduce((x, v) => x + v.tage, 0);
        alt = r2(alt);
        personPruefen.push(`Altbestand ${bj}–${ab - 1} fortgeschrieben: ${tageText(alt)} (Art nicht zugeordnet).`);
      }
    }
  }
  /* Wirkungszeitraum je Übernahme [von, bis): eine aufgehobene wirkt bis zum Tag des Stornos. Was erst nach einem solchen
     Storno für dasselbe (Jahr, Art) erfasst wurde (Ersatz), wirkt ab dessen Tag — sonst stünde der Bestand bis dahin doppelt. */
  const uebern = [];
  const gesehen = new Set();
  const abgeloestAm = new Map();
  const uebernNachId = new Map();
  for (const x of alle) {
    if (x.typ === "uebernahme" && x.jahr < ab && !uebernNachId.has(String(x.id))) uebernNachId.set(String(x.id), x);
  }
  for (const u of alle) {
    if (u.typ === "storno") {
      const d = tagVon(u.am);
      const ziel = uebernNachId.get(String(u.bezug));
      if (d && ziel) {
        const k = schl(ziel.jahr, ziel.art);
        const bisher = abgeloestAm.get(k) || start;
        if (d > bisher) abgeloestAm.set(k, d);
      }
      continue;
    }
    if (u.typ !== "uebernahme" || u.jahr >= ab) continue;
    const aufgehoben = stornoAm.has(String(u.id));
    const k = schl(u.jahr, u.art);
    if (!aufgehoben && gesehen.has(k)) { personPruefen.push(`Übernahme ${u.jahr} (${ART_TEXT[u.art]}) doppelt erfasst; nur die erste zählt.`); continue; }
    if (!aufgehoben) gesehen.add(k);
    const vonTag = abgeloestAm.get(k) || start;
    const bisTag = aufgehoben ? abDatum(stornoAm.get(String(u.id))) : null;
    if (bisTag === null || bisTag > vonTag) uebern.push({ u, von: vonTag, bis: bisTag });
  }
  /** Nicht zugeordneter Teil des Altbestands bei Summe S der jeweils wirkenden Übernahmen. */
  const altRest = (S) => (alt > 0 ? Math.max(0, r2(alt - S)) : alt);
  const nehmen = (u, tage) => { const p = hol(u.jahr, u.art); p.uebernommen = r2(p.uebernommen + tage); p.rest = r2(p.rest + tage); };
  let S = 0;
  for (const x of uebern.filter((y) => y.von === start)) { S = r2(S + x.u.tage); zeitachse.push({ datum: start, ord: 0, tu: () => nehmen(x.u, x.u.tage) }); }
  const altStart = altRest(S);
  /* Spätere Wechsel je Tag in einem Schritt; der zuvor zugeordnete Teil des Altbestands fällt an „unbestimmt“ zurück. */
  for (const d of [...new Set(uebern.flatMap((x) => [x.von, x.bis]))].filter((d) => d && d > start).sort()) {
    zeitachse.push({ datum: d, ord: 1, tu: () => {
      const vorher = altRest(S);
      for (const x of uebern) {
        const tage = x.von === d ? x.u.tage : x.bis === d ? -x.u.tage : 0;
        if (tage) { S = r2(S + tage); nehmen(x.u, tage); }
      }
      const diff = r2(altRest(S) - vorher);
      if (diff) { const q = hol(ab - 1, "unbestimmt"); q.uebernommen = r2(q.uebernommen + diff); q.rest = r2(q.rest + diff); }
    } });
  }
  const zugeordnetSumme = r2(uebern.filter((x) => x.bis === null).reduce((a, x) => a + x.u.tage, 0));
  if (alt > 0 && zugeordnetSumme > alt) personPruefen.push(`Übernahmen (${tageText(zugeordnetSumme)}) übersteigen den bisherigen Urlaubsübertrag (${tageText(alt)}); bitte prüfen.`);
  if (altStart !== 0) zeitachse.push({ datum: start, ord: 0, tu: () => { const p = hol(ab - 1, "unbestimmt"); p.uebernommen = r2(p.uebernommen + altStart); p.rest = r2(p.rest + altStart);
    p.pruefen.push(altStart < 0 ? "Negativer Altbestand (Urlaub über den Anspruch hinaus genommen): mit späteren Ansprüchen verrechnet."
      : "Altbestand aus dem bisherigen Urlaubsübertrag: Anspruchsjahr und Art nicht erfasst."); } });
  for (const u of nach("uebernahme").filter((x) => x.jahr >= ab)) personPruefen.push(`Übernahme für ${u.jahr} liegt im Fristenkonto (ab ${ab}) und zählt nicht; bitte als Korrektur erfassen.`);

  /* Korrekturen wirken ab ihrem Zeitpunkt (nie rückwirkend), ihre Aufhebung ebenso. */
  for (const k of buchend("korrektur")) {
    const d = tagVon(k.am);
    if (!d) continue;
    buchen(k, abDatum(d), 1, () => { const p = hol(k.jahr, k.art); p.korrektur = r2(p.korrektur + k.tage); p.rest = r2(p.rest + k.tage); return k.tage; },
      (w) => { const p = hol(k.jahr, k.art); p.korrektur = r2(p.korrektur - w); p.rest = r2(p.rest - w); });
  }

  /* § 9 BUrlG: nachgewiesene Arbeitsunfähigkeit im Urlaub — die Tage zählen nicht; ohne erfassten Nachweis zur Prüfung.
     Die Gutschrift wirkt ab der Erfassung der Arbeitsunfähigkeit (abgeschlossene Zeiträume bleiben unverändert), ihre
     Aufhebung ab deren Tag. */
  const au = nach("arbeitsunfaehigkeit");
  const auMit = (d, f = (/** @type {any} */ _a) => true) => au.find((a) => f(a) && a.vonTag <= d && (!a.bisTag || a.bisTag >= d));
  const nachweise = buchend("arbeitsunfaehigkeit").filter((a) => a.nachweis);
  /** Zeiträume [von, bis), in denen für den Urlaubstag d ein Nachweis erfasst und nicht aufgehoben war (vereinigt: nie
      doppelt; eine aufgehobene Erfassung zählt nur bis zum Storno, die wirksame ab ihrer Erfassung). */
  const nachgewiesen = (d) => {
    const teile = nachweise.filter((a) => a.vonTag <= d && (!a.bisTag || a.bisTag >= d)).map((a) => {
      const erfasst = tagVon(a.am), von = erfasst && erfasst > d ? erfasst : d;
      return { von, bis: stornoAm.has(String(a.id)) ? stornoAm.get(String(a.id)) || von : null };
    }).filter((x) => x.bis === null || x.bis > x.von).sort((a, b) => (a.von < b.von ? -1 : a.von > b.von ? 1 : 0));
    const aus = [];
    for (const t of teile) {
      const l = aus[aus.length - 1];
      if (l && (l.bis === null || t.von <= l.bis)) l.bis = l.bis === null || t.bis === null ? null : t.bis > l.bis ? t.bis : l.bis;
      else aus.push({ ...t });
    }
    return aus;
  };
  const krank = new Set(posten(krankImUrlaub).filter(istTag));
  const ungeklaert = [];
  for (const v of posten(verbrauch)) {
    if (!istObjekt(v) || !istTag(v.datum) || !zahl(v.tage) || v.tage <= 0 || v.datum < start) continue;
    zeitachse.push({ datum: v.datum, ord: 2, tu: () => verbrauchen(v.datum, v.tage) });
    for (const z of nachgewiesen(v.datum)) {
      let ziel = null;
      zeitachse.push({ datum: z.von, ord: 5, tu: () => {
        ziel = P.get(zugeordnet.get(v.datum)) || hol(Number(v.datum.slice(0, 4)), "unbestimmt");
        ziel.gutschrift9 = r2(ziel.gutschrift9 + v.tage); ziel.rest = r2(ziel.rest + v.tage); } });
      if (z.bis) zeitachse.push({ datum: z.bis, ord: 1, tu: () => { if (ziel) { ziel.gutschrift9 = r2(ziel.gutschrift9 - v.tage); ziel.rest = r2(ziel.rest - v.tage); } } });
    }
    if (krank.has(v.datum) && !auMit(v.datum, (x) => x.nachweis)) ungeklaert.push(v.datum);
  }
  if (ungeklaert.length) personPruefen.push(`Krankheit im Urlaub ohne erfassten ärztlichen Nachweis an ${ungeklaert.length} ${ungeklaert.length === 1 ? "Tag" : "Tagen"} (§ 9 BUrlG): als Urlaub gezählt, bitte klären.`);

  /* Halbe Urlaubstage: nur aus Mehrurlaub; ohne volle Deckung oder neben einem ganzen Urlaubstag nicht angerechnet. */
  const halbJeJahr = {}, halbUngedeckt = [];
  const ganzeTage = new Set(posten(verbrauch).filter((v) => istObjekt(v) && v.tage > 0).map((v) => v.datum));
  const halbGesehen = new Set();
  for (const h of nach("halbtag").filter((x) => istTag(x.datum) && x.datum >= start && x.datum <= `${bis}-12-31`)) {
    zeitachse.push({ datum: h.datum, ord: 2, tu: () => {
      const j = Number(h.datum.slice(0, 4));
      const quellen = reihe(j).filter((p) => p.art === "tarif" || p.art === "vertrag");
      const grund = ganzeTage.has(h.datum) ? "an diesem Tag ist schon ein ganzer Urlaubstag eingetragen"
        : halbGesehen.has(h.datum) ? "für diesen Tag ist schon ein halber Tag erfasst"
          : r2(quellen.reduce((a, p) => a + p.rest, 0)) < 0.5 ? "kein Mehrurlaub in diesem Umfang offen" : null;
      if (grund) { halbUngedeckt.push(String(h.id)); personPruefen.push(`Halber Urlaubstag am ${de(h.datum)} nicht angerechnet: ${grund}.`); return; }
      halbGesehen.add(h.datum);
      let offen = 0.5;
      for (const p of quellen) {
        const n = Math.min(p.rest, offen);
        if (n <= 0) continue;
        p.rest = r2(p.rest - n); p.verbraucht = r2(p.verbraucht + n); offen = r2(offen - n);
      }
      halbJeJahr[j] = r2((halbJeJahr[j] || 0) + 0.5);
    } });
  }

  /* Tilgung: ältestes Anspruchsjahr zuerst, innerhalb des Jahres nach der Einstellung. Die § 9-Gutschrift geht an das
     Jahr des Urlaubstags und die zuerst belastete Art (zugeordnet). */
  const rang = artRang(einstellung.tilgung, einstellung.regeln);
  const zugeordnet = new Map();
  const reihe = (j) => [...P.values()].filter((p) => p.jahr <= j && p.rest > 0).sort((a, b) => a.jahr - b.jahr || rang(a.art) - rang(b.art));
  function verbrauchen(datum, tage) {
    const j = Number(datum.slice(0, 4));
    let offen = tage;
    for (const p of reihe(j)) {
      if (offen <= 0) break;
      const n = Math.min(p.rest, offen);
      if (!zugeordnet.has(datum)) zugeordnet.set(datum, p.schluessel);
      p.rest = r2(p.rest - n); p.verbraucht = r2(p.verbraucht + n); offen = r2(offen - n);
    }
    if (offen > 0) {
      const p = hol(j, "unbestimmt");
      p.rest = r2(p.rest - offen); p.verbraucht = r2(p.verbraucht + offen);
      if (!p.pruefen.includes("Mehr Urlaub eingetragen als Anspruch vorhanden.")) p.pruefen.push("Mehr Urlaub eingetragen als Anspruch vorhanden.");
    }
  }
  /** Überziehungen (negative Posten) mit verfügbaren Ansprüchen verrechnen — der Verbrauch wandert zum deckenden Posten. */
  function verrechnen(datum) {
    const j = Number(datum.slice(0, 4));
    for (const neg of [...P.values()].filter((p) => p.rest < 0).sort((a, b) => a.jahr - b.jahr)) {
      for (const p of reihe(j)) {
        if (neg.rest >= 0) break;
        const n = Math.min(p.rest, -neg.rest);
        p.rest = r2(p.rest - n); p.verbraucht = r2(p.verbraucht + n);
        neg.rest = r2(neg.rest + n); neg.verbraucht = r2(neg.verbraucht - n);
      }
    }
  }

  /* Festgestellter Verfall wirkt mit Ablauf des Fristendes, höchstens im Umfang des dann noch offenen Rests; eine
     Aufhebung gibt die Tage ab ihrem Tag zurück. */
  for (const v of buchend("verfall")) buchen(v, v.fristEnde, 4, () => {
    const p = hol(v.jahr, v.art); const n = Math.max(0, Math.min(p.rest, v.tage));
    if (n < v.tage) p.pruefen.push(`Festgestellter Verfall (${tageText(v.tage)} zum ${de(v.fristEnde)}) höher als der damalige Rest; angewandt: ${tageText(n)}.`);
    p.verfallen = r2(p.verfallen + n); p.rest = r2(p.rest - n);
    if (!stornoAm.has(String(v.id))) p.kette.push({ frist: v.fristEnde, ergebnis: "verfallen", tage: n, ereignis: v.id });
    return n; },
  (w) => { const p = hol(v.jahr, v.art); p.verfallen = r2(p.verfallen - w); p.rest = r2(p.rest + w); });

  /* Monatsenden: Stand vor einem möglichen Verfall (für Fristprüfung) und Jahreswerte. */
  const stand = new Map(), standNach = new Map(), eigen = new Map();
  for (let j = ab - 1; j <= bis + 3; j++) for (let k = 1; k <= 12; k++) {
    const d = iso(Date.UTC(j, k, 0));
    zeitachse.push({ datum: d, ord: 3, tu: () => stand.set(d, new Map([...P.values()].map((p) => [p.schluessel, p.rest]))) });
    if (k === 12) zeitachse.push({ datum: d, ord: 6, tu: () => {
      standNach.set(d, new Map([...P.values()].map((p) => [p.schluessel, p.rest])));
      eigen.set(d, r2([...P.values()].filter((p) => p.jahr >= j).reduce((a, p) => a + p.korrektur + p.gutschrift9 - p.verfallen, 0)));
    } });
  }
  /* Wiedereintritt: Reste früherer Jahre gehen nie von selbst in die neue Beschäftigung — sie enden dort sichtbar zur Prüfung. */
  for (const u of luecken({ unterbrechungen })) zeitachse.push({ datum: u.ab, ord: -1, tu: () => {
    for (const p of P.values()) if (p.jahr < Number(u.ab.slice(0, 4)) && p.rest !== 0) {
      p.frueher = { ab: u.ab, rest: p.rest };
      p.pruefen.push(`Rest aus der früheren Beschäftigung (${tageText(p.rest)}) nicht übertragen: Abgeltung oder Fortbestand prüfen.`);
      p.rest = 0;
    }
    if (u.von.slice(0, 4) === u.ab.slice(0, 4)) personPruefen.push(`Austritt und Wiedereintritt ${u.ab.slice(0, 4)}: Anspruch beider Zeiträume prüfen.`);
  } });
  zeitachse.sort((a, b) => (a.datum < b.datum ? -1 : a.datum > b.datum ? 1 : a.ord - b.ord));
  for (const z of zeitachse) { z.tu(); if (z.ord !== 2 && z.ord !== 3 && z.ord !== 6) verrechnen(z.datum); }
  const restAm = (d, k) => { const s = stand.get(d); return s && s.has(k) ? s.get(k) : (P.get(k) || { rest: 0 }).rest; };

  /* ---------------------------- Fristen je Posten ---------------------------- */
  const hinweise = nach("hinweis");
  const kenntnis = nach("kenntnisnahme");
  const gruende = nach("uebertragungsgrund");
  const atw = (j) => { const n = arbeitstage[String(j)]; return zahl(n) && n > 0 && n <= 7 ? n : null; };
  const langAu = au.filter((a) => a.langandauernd);
  const auDurchgehend = (von, bisD) => {
    let d = von;
    for (let i = 0; i < 400 && d <= bisD; i++) {
      const a = langAu.filter((x) => x.vonTag <= d && (!x.bisTag || x.bisTag >= d)).sort((x, y) => ((x.bisTag || "9999") < (y.bisTag || "9999") ? 1 : -1))[0];
      if (!a) return false;
      if (!a.bisTag) return true;
      d = plusTage(a.bisTag, 1);
    }
    return d > bisD;
  };
  const auEnde = (d) => { let e = d; for (let i = 0; i < 400; i++) { const a = langAu.find((x) => x.vonTag <= e && (!x.bisTag || x.bisTag >= e)); if (!a) return plusTage(e, -1); if (!a.bisTag) return null; e = plusTage(a.bisTag, 1); } return null; };
  const auBeginn = (d) => { let b = d; for (let i = 0; i < 400; i++) { const v = plusTage(b, -1); const a = langAu.find((x) => x.vonTag <= v && (!x.bisTag || x.bisTag >= v)); if (!a) return b; b = a.vonTag; } return b; };

  /** Mitwirkung für den Posten zur Frist D (spätestens bis `bisZeit` erbracht). */
  function mitwirkung(p, D, rest, bisZeit = D) {
    const passend = hinweise.map((h) => ({ h, eintrag: posten(h.posten).find((x) => x.jahr === p.jahr && (x.art === p.art || x.art === null || x.art === undefined) && x.fristEnde === D) }))
      .filter((x) => x.eintrag && tagVon(x.h.am) && tagVon(x.h.am) <= bisZeit);
    if (!passend.length) {
      const andere = hinweise.some((h) => posten(h.posten).some((x) => x.jahr === p.jahr && (x.art === p.art || !x.art)));
      return { erfuellt: false, abgedeckt: 0, fehlt: [andere ? `Kein Hinweis mit dem Fristende ${de(D)}.` : "Kein Hinweis dokumentiert."] };
    }
    let best = null;
    for (const { h, eintrag } of passend) {
      const f = [];
      if (h.aufforderung !== true) f.push("Aufforderung zur Inanspruchnahme nicht dokumentiert.");
      if (h.belehrung !== true) f.push("Belehrung über den Verfall nicht dokumentiert.");
      const kn = kenntnis.filter((k) => String(k.hinweisId) === String(h.id)).map((k) => ({ k, tag: k.datum || tagVon(k.am) })).filter((x) => x.tag && x.tag <= bisZeit)
        .sort((a, b) => (a.tag < b.tag ? -1 : 1))[0];
      if (!kn) f.push("Kenntnisnahme oder Zugang nicht nachgewiesen (Versand allein genügt nicht).");
      const ab0 = kn ? (kn.tag > tagVon(h.am) ? kn.tag : tagVon(h.am)) : tagVon(h.am);
      const n = atw(Number(D.slice(0, 4))) || atw(p.jahr);
      const abgedeckt = r2(Math.min(eintrag.tage, rest));
      if (!n) f.push("Rechtzeitigkeit nicht prüfbar: Arbeitstage je Woche unbekannt.");
      else if (tagDiff(ab0, D) < Math.ceil(abgedeckt * 7 / n)) f.push(`Nicht rechtzeitig: ab ${de(ab0)} bis ${de(D)} lassen sich ${tageText(abgedeckt)} nicht mehr nehmen.`);
      if (eintrag.tage < rest) f.push(`Hinweis nennt ${tageText(eintrag.tage)}, offen sind ${tageText(rest)}: der Unterschied bleibt erhalten.`);
      const kern = f.filter((x) => !x.startsWith("Hinweis nennt"));
      const r = { erfuellt: kern.length === 0, abgedeckt: kern.length === 0 ? abgedeckt : 0, fehlt: f, hinweisId: h.id, kenntnisId: kn ? kn.k.id : null };
      if (!best || (r.erfuellt && !best.erfuellt) || (r.erfuellt === best.erfuellt && r.fehlt.length < best.fehlt.length)) best = r;
    }
    return best;
  }

  const grundFuer = (y, p) => gruende.find((g) => g.jahr === y && (!g.art || g.art === p.art));
  const horizont = `${bis + 3}-12-31`;

  for (const p of P.values()) {
    const regel = !GESETZLICH.includes(p.art) ? einstellung.regeln[p.art] : null;
    const festgestellt = new Map(p.kette.filter((s) => s.ergebnis === "verfallen").map((s) => [s.frist, s]));
    /** @type {any[]} */
    const kette = [];
    let naechste = null;
    let y = p.jahr;
    let erste = true;
    if (p.frueher) kette.push({ frist: p.frueher.ab, regel: "gesetzlich", rest: p.frueher.rest, ergebnis: "abgeltung", gruende: ["Wiedereintritt: Rest der früheren Beschäftigung nicht übertragen (§ 7 Abs. 4 BUrlG prüfen)."] });
    for (let i = 0; !p.frueher && i < 40 && p.rest !== undefined; i++) {
      let D, art = "gesetzlich";
      if (erste && regel) { D = monatsende(p.jahr, regel.verfallMonate); art = "regel"; }
      else { D = `${y}-12-31`; const g = grundFuer(y, p); if (g) { D = `${y + 1}-03-31`; art = "uebertragungsgrund"; } }
      erste = false;
      if (D > horizont) break;
      if (D < `${ab}-01-01`) { y = Math.max(y, ab - 1) + (D.endsWith("-12-31") ? 1 : 0); if (y < ab) y = ab; continue; }   // vor dem Fristenkonto
      const rest = restAm(D, p.schluessel);
      const schritt = { frist: D, regel: art, rest };
      if (istTag(austritt) && austritt <= D) {
        kette.push({ ...schritt, frist: austritt, ergebnis: "abgeltung", gruende: ["Austritt: Resturlaub ist abzugelten (§ 7 Abs. 4 BUrlG), kein Verfall."] });
        if (rest > 0 || p.rest > 0) p.pruefen.push("Abgeltung bei Austritt prüfen.");
        break;
      }
      if (festgestellt.has(D)) {
        kette.push({ ...schritt, ergebnis: "verfallen", tage: festgestellt.get(D).tage });
        y = Number(D.slice(0, 4)) + (D.endsWith("-12-31") ? 1 : 0); continue;
      }
      if (rest <= 0) break;
      /* Langandauernde Arbeitsunfähigkeit zur Frist: 15-Monats-Regel, stets zur Prüfung. */
      if (auMit(D, (a) => a.langandauernd) && GESETZLICH.concat(regel ? [] : [p.art]).includes(p.art)) {
        const d15 = monatsende(p.jahr + 1, 3);
        const ganzesJahr = auDurchgehend(`${p.jahr}-01-01`, `${p.jahr}-12-31`);
        const beginn = auBeginn(D);
        if (auDurchgehend(D, d15)) {
          const vorBeginn = ganzesJahr ? null : (() => {   // erfüllter Hinweis vor Beginn der AU, gleich zu welcher Frist
            for (const h of hinweise) {
              const e = posten(h.posten).find((x) => x.jahr === p.jahr && (x.art === p.art || !x.art));
              if (e && tagVon(h.am) && tagVon(h.am) < beginn) { const m = mitwirkung(p, e.fristEnde, rest, plusTage(beginn, -1)); if (m.erfuellt) return m; }
            }
            return null;
          })();
          const moeglich = ganzesJahr || (vorBeginn && vorBeginn.erfuellt);
          const s = { ...schritt, frist: d15, regel: "arbeitsunfaehigkeit",
            gruende: [ganzesJahr ? "Arbeitsunfähig im ganzen Urlaubsjahr: Verfall frühestens 15 Monate nach dessen Ende (BAG 9 AZR 245/19)."
              : moeglich ? "Hinweis vor Beginn der Arbeitsunfähigkeit erfüllt: Verfall frühestens 15 Monate nach Ende des Urlaubsjahres."
                : "Kein erfüllter Hinweis vor Beginn der Arbeitsunfähigkeit: kein Verfall nach 15 Monaten (BAG 9 AZR 401/19)."] };
          p.pruefen.push("Langandauernde Arbeitsunfähigkeit: Frist gesondert prüfen.");
          if (!moeglich) { kette.push({ ...s, ergebnis: "erhalten" }); naechste = null; break; }
          if (d15 >= stichtag) { kette.push({ ...s, ergebnis: "offen" }); naechste = { am: d15, regel: "arbeitsunfaehigkeit", fehlt: [], mitwirkungNoetig: false }; break; }
          kette.push({ ...s, ergebnis: "verfallReif", abgedeckt: restAm(d15, p.schluessel) }); break;
        }
        const ende = auEnde(D);
        kette.push({ ...schritt, ergebnis: "uebertragen", gruende: [`Arbeitsunfähig zur Frist; sie endete am ${ende ? de(ende) : "—"}. Danach gilt die Frist des Genesungsjahres mit Hinweis.`] });
        p.pruefen.push("Langandauernde Arbeitsunfähigkeit: Frist gesondert prüfen.");
        y = ende ? Number(ende.slice(0, 4)) : y + 1;
        if (`${y}-12-31` <= D) y = Number(D.slice(0, 4)) + 1;
        continue;
      }
      const ohneHinweis = art === "regel" && regel && !regel.mitwirkung;
      const mw = ohneHinweis ? { erfuellt: true, abgedeckt: rest, fehlt: [] } : mitwirkung(p, D, rest);
      if (ohneHinweis && !p.pruefen.some((x) => x.startsWith("Abweichende Regel")))
        p.pruefen.push(`Abweichende Regel ohne Hinweispflicht (${regel.fundstelle}): Wirksamkeit prüfen.`);
      if (D >= stichtag) {
        naechste = { am: D, regel: art, mitwirkungNoetig: !ohneHinweis, fehlt: mw.fehlt, erfuellt: mw.erfuellt };
        kette.push({ ...schritt, ergebnis: "offen", gruende: mw.fehlt });
        break;
      }
      if (mw.erfuellt && mw.abgedeckt > 0) {
        kette.push({ ...schritt, ergebnis: "verfallReif", abgedeckt: mw.abgedeckt, hinweisId: mw.hinweisId, kenntnisId: mw.kenntnisId, gruende: mw.fehlt });
        if (mw.abgedeckt >= rest) break;
      } else kette.push({ ...schritt, ergebnis: "uebertragen", gruende: mw.fehlt });
      y = Number(D.slice(0, 4)) + (D.endsWith("-12-31") ? 1 : 0);
    }
    p.kette = kette;
    p.naechsteFrist = naechste;
    p.verfallReif = kette.filter((s) => s.ergebnis === "verfallReif" && !festgestellt.has(s.frist)).map((s) => ({ frist: s.frist, tage: s.abgedeckt, regel: s.regel }));
    p.status = kette.some((s) => s.ergebnis === "abgeltung") ? "abgeltung" : p.verfallReif.length ? "verfallReif"
      : p.rest <= 0 && p.verfallen > 0 ? "verfallen" : p.rest <= 0 ? "genommen" : "offen";
    if (!GESETZLICH.includes(p.art) && !regel) p.hinweisRegel = "Keine abweichende Regel hinterlegt: es gilt das Gesetz.";
    if (p.art === "unbestimmt" && p.rest > 0 && !p.pruefen.some((x) => x.startsWith("Altbestand"))) p.pruefen.push("Anspruchsart nicht zugeordnet: wie gesetzlicher Urlaub behandelt.");
    const wechsel = Object.keys(arbeitstage).filter((j) => Number(j) > p.jahr && atw(j) && atw(p.jahr) && atw(j) !== atw(p.jahr));
    if (wechsel.length && p.rest > 0) p.pruefen.push(`Arbeitstage je Woche geändert (${wechsel.join(", ")}): Umrechnung des Rests nicht automatisch.`);
    p.pruefen = [...new Set(p.pruefen)];
  }

  /* Jahreswerte und abgeleiteter Übertrag. */
  const jahre = {};
  for (let j = ab; j <= bis; j++) {
    const ende = standNach.get(`${j}-12-31`), vorher = standNach.get(`${j - 1}-12-31`);
    const summe = (s, f) => r2([...P.values()].filter(f).reduce((a, p) => a + (s && s.has(p.schluessel) ? s.get(p.schluessel) : 0), 0));
    const anspruch = r2([...P.values()].filter((p) => p.jahr === j).reduce((a, p) => a + p.anspruch, 0));
    const postenStand = ende
      ? [...P.values()].filter((p) => ende.has(p.schluessel))
        .sort((a, b) => a.jahr - b.jahr || ANSPRUCHSARTEN.indexOf(a.art) - ANSPRUCHSARTEN.indexOf(b.art))
        .map((p) => ({ jahr: p.jahr, art: p.art, rest: ende.get(p.schluessel) }))
      : [];
    jahre[j] = { uebertrag: summe(vorher, (p) => p.jahr < j) || r2([...P.values()].filter((p) => p.jahr < ab && j === ab).reduce((a, p) => a + p.uebernommen, 0)),
      anspruch, rest: summe(ende, () => true), nachtraege: eigen.get(`${j}-12-31`) || 0,
      posten: postenStand,
      ...(halbJeJahr[j] ? { halbeTage: halbJeJahr[j] } : {}) };
  }
  /* Festgehaltene Jahresstände mit der Rechnung vergleichen (Historie, keine Wirkung). */
  for (const s of nach("jahresstand")) {
    const jetzt = jahre[s.jahr] ? jahre[s.jahr].rest : null;
    const damals = r2(posten(s.posten).reduce((a, x) => a + (zahl(x.rest) ? x.rest : 0), 0));
    if (jetzt !== null && Math.abs(jetzt - damals) > 1e-9) personPruefen.push(`Stand zum 31.12.${s.jahr} weicht vom festgehaltenen ab (${tageText(damals)} → ${tageText(jetzt)}).`);
  }

  const liste = [...P.values()].sort((a, b) => a.jahr - b.jahr || ANSPRUCHSARTEN.indexOf(a.art) - ANSPRUCHSARTEN.indexOf(b.art));
  return { ab, stichtag, posten: liste, jahre, rest: r2(liste.reduce((a, p) => a + p.rest, 0)),
    hinweiseFaellig: hinweiseFaellig(liste, stichtag, einstellung.hinweisVorlaufTage),
    ...(halbUngedeckt.length ? { halbUngedeckt } : {}),
    pruefen: [...new Set(personPruefen)], pruefenAnzahl: personPruefen.length + liste.reduce((a, p) => a + p.pruefen.length, 0) };
}

/** Posten, für die zur nächsten Frist ein Hinweis fällig ist (kein vollständig nachgewiesener Hinweis, Frist im Vorlauf). */
export function hinweiseFaellig(liste, stichtag, vorlauf = HINWEIS_VORLAUF_STANDARD) {
  return liste.filter((p) => p.rest > 0 && p.naechsteFrist && p.naechsteFrist.mitwirkungNoetig && !p.naechsteFrist.erfuellt
    && tagDiff(stichtag, p.naechsteFrist.am) <= vorlauf && p.naechsteFrist.am >= stichtag)
    .map((p) => ({ jahr: p.jahr, art: p.art, tage: p.rest, fristEnde: p.naechsteFrist.am, fehlt: p.naechsteFrist.fehlt }));
}

/**
 * Sachlicher Hinweistext aus den Daten. ENTWURF: der Wortlaut ist rechtlich nicht geprüft (`entwurf: true`);
 * er nennt nur Zahlen, Fristen und die Bitte um Antrag.
 * @param {{jahr:number, art:string, tage:number, fristEnde:string}[]} faellig @param {string} stichtag
 */
export function hinweisEntwurf(faellig, stichtag) {
  const zeilen = posten(faellig).map((f) => `- aus dem Urlaubsjahr ${f.jahr}: ${tageText(f.tage)} ${ART_TEXT[f.art] || "Urlaub"}, zu nehmen bis ${de(f.fristEnde)}`);
  return { entwurf: true, text: [`Stand ${de(stichtag)}: Ihr offener Urlaub`, ...zeilen,
    "Bitte beantragen Sie diesen Urlaub so, dass Sie ihn bis zum genannten Datum nehmen können.",
    "Wird er bis dahin nicht genommen, kann er mit Ablauf dieses Datums verfallen.",
    "Bitte bestätigen Sie den Erhalt dieses Hinweises."].join("\n"),
    posten: posten(faellig).map((f) => ({ jahr: f.jahr, art: f.art, tage: f.tage, fristEnde: f.fristEnde })) };
}

/**
 * Darf zu diesem Posten und Fristende ein Verfall festgestellt werden? Nur bei `verfallReif` ohne offene Prüfpunkte,
 * nach Ablauf der Frist und höchstens im abgedeckten Umfang. Rückgabe: Fehlertext oder null.
 */
export function verfallPruefen(ergebnis, { jahr, art, fristEnde, tage }, stichtag) {
  const p = (ergebnis && ergebnis.posten || []).find((x) => x.jahr === jahr && x.art === art);
  if (!p) return "Diesen Posten gibt es nicht.";
  if (!istTag(stichtag) || !istTag(fristEnde)) return "Datum der Frist oder des Stichtags ist ungültig.";
  if (!(fristEnde < stichtag)) return "Die Frist ist noch nicht abgelaufen.";
  if (p.pruefen.length || ergebnis.pruefen.length) return "Es sind Punkte zur Prüfung offen; der Anspruch bleibt erhalten.";
  const r = p.verfallReif.find((x) => x.frist === fristEnde);
  if (!r) return "Die Voraussetzungen für einen Verfall zu diesem Fristende sind nicht nachgewiesen.";
  if (r.regel === "arbeitsunfaehigkeit") return "Bei langandauernder Arbeitsunfähigkeit stellt CENTRIC keinen Verfall fest.";
  if (!(Number.isFinite(tage) && tage > 0 && tage <= r.tage + 1e-9)) return `Höchstens ${tageText(r.tage)}.`;
  return null;
}

/** Urlaubstage mit Datum aus Abwesenheiten (Zähler je Tag kommt vom Urlaubskonto); Hilfe für den Aufrufer. */
export function verbrauchAusTagen(tage) {
  return posten(tage).filter(istTag).sort().map((datum) => ({ datum, tage: 1 }));
}

/* ------------------------- Löschen und Anonymisieren ------------------------- */
const FREITEXTE = Object.freeze(["grund", "text", "nachweis", "begruendung"]);

/**
 * Datenschutz (bestehende Fristen, keine neuen): Das Konto einer anonymisierten Person entfällt ganz (auch die
 * Gesundheitsangaben der Arbeitsunfähigkeit); Freitexte in Einträgen vor dem Stichtag der Gründe (aufbewahrung.mjs,
 * `stichtage().grund`) werden geleert — Zahlen, Daten und Nachweisart bleiben, damit die Rechnung gleich bleibt.
 * Unverändert: dieselbe Referenz. Rein.
 * @param {any} m @param {{ grundStichtag?: string|null, heute?: string|null }} [o]
 */
export function urlaubskontenBereinigen(m, { grundStichtag = null, heute = null } = {}) {
  if (!istObjekt(m) || !istObjekt(m[KONTEN_FELD])) return m;
  const anonym = new Set(posten(m.personen).filter((p) => istObjekt(p) && p.anonym === true).map((p) => String(p.id)));
  let geaendert = false;
  const neu = {};
  for (const [pid, k] of Object.entries(m[KONTEN_FELD])) {
    if (anonym.has(String(pid))) { geaendert = true; continue; }
    if (!grundStichtag || !istObjekt(k) || !Array.isArray(k.ereignisse)) { neu[pid] = k; continue; }
    let anders = false;
    const ereignisse = k.ereignisse.map((e) => {
      const d = istObjekt(e) ? tagVon(e.am) : null;
      if (!d || d >= grundStichtag || !FREITEXTE.some((f) => typeof e[f] === "string" && e[f])) return e;
      anders = true;
      const r = { ...e, textGeloescht: heute || grundStichtag };
      for (const f of FREITEXTE) if (typeof r[f] === "string") r[f] = "";
      return r;
    });
    if (anders) geaendert = true;
    neu[pid] = anders ? { ...k, ereignisse } : k;
  }
  return geaendert ? { ...m, [KONTEN_FELD]: neu } : m;
}
