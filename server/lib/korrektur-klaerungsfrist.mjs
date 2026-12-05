/* ==========================================================================
   KORREKTUR-KLÄRUNGSFRIST (W193 = F12 Variante C, dunkel hinter CENTRIC_KORREKTUR_KLAERUNGSFRIST)

   Betreiberentscheidung 2026-12-05 11:00 F12 (mit verbindlicher Fassung): Ein Korrekturantrag in eigener Sache, den im
   Betrieb keine andere Person entscheiden darf („offen – Klärung“, W78 F4, antrag.selbstKlaerung), bleibt offen; es zählt
   der Originalwert. Keine Selbstgenehmigung, keine Zweitidentität, keine Genehmigung durch Zeitablauf.

   - Eskalationsfrist: Sie endet mit dem dritten Monatsabschluss ab dem Monat des Antragstags (Monat des Tags, der
     folgende und der übernächste — die strengere Lesart von „spätestens mit dem dritten Monatsabschluss nach dem
     Zeitraum“). Gezählt werden Monate ab dem Antragsmonat, die je abgeschlossen wurden (auch später wiedergeöffnet).
   - Nach Fristende endet nur der gewöhnliche Antragsweg: Genehmigen oder Ablehnen nur noch über den nachträglichen
     Klärungsweg (Begründung Pflicht, entscheidende Person wie sonst: nie die eigene, alt genug; im abgeschlossenen Monat
     erst nach dem Wiederöffnen bzw. über die Korrekturrevision). Der Antrag bleibt offen — der Zeitablauf entscheidet nie.
   - Der Betreiberweg (/api/korrektur-betreiberfreigabe) ist für gewöhnliche Fälle gesperrt; es bleibt der Notweg
     „datenrettung“ mit längerer Begründung, einmal je Antrag, protokolliert, nur der eine Antrag (kein pauschaler Zugriff).
     Er genehmigt nicht — nur Vermerk mit objektivem Kriterium (siehe unten, Nacharbeit Lücke 1).

   Rein; liest nur den Stand des Monatsabschlusses (Blattmodul, kein Schalter — den liest daten.mjs).
   ========================================================================== */
import { ABSCHLUSS_FELD } from "./monatsabschluss-stand.mjs";

export const KLAERUNGSFRIST_ABSCHLUESSE = 3;
export const KLAERUNGSFRIST_ABGELAUFEN = "KLAERUNGSFRIST_ABGELAUFEN";
export const BETREIBERWEG_GESPERRT = "BETREIBERWEG_GESPERRT";
export const NOTWEG_DATENRETTUNG = "datenrettung";
/** Begründung des Notwegs: länger als die gewöhnliche Betreiberfreigabe (20–300), damit sie den Rettungsfall benennt. */
export const NOTWEG_GRUND = Object.freeze({ min: 40, max: 300 });
export const NACHKLAERUNG_GRUND = Object.freeze({ min: 20, max: 300 });

const objekt = (x) => !!x && typeof x === "object" && !Array.isArray(x);
const MONAT = /^\d{4}-\d{2}$/;
/** @param {string} ym @param {number} n */
export function monatPlus(ym, n) {
  const [j, mo] = ym.split("-").map(Number);
  const z = j * 12 + (mo - 1) + n;
  return `${Math.floor(z / 12)}-${String((z % 12) + 1).padStart(2, "0")}`;
}
/** Letzter Monat, dessen Abschluss die Frist beendet (Antragsmonat + 2). @param {string} datum JJJJ-MM-TT */
export const klaerungFristMonat = (datum) => monatPlus(String(datum).slice(0, 7), KLAERUNGSFRIST_ABSCHLUESSE - 1);

/** Je abgeschlossen (jetzt oder laut Verlauf früher)? */
const jeAbgeschlossen = (e) => objekt(e) && (e.abgeschlossen === true || (Array.isArray(e.verlauf) && e.verlauf.some((x) => objekt(x) && x.art === "abschluss")));

/**
 * Wie viele Monate ab `ab` (einschließlich) wurden je abgeschlossen?
 * @param {any} m @param {string} ab JJJJ-MM
 */
export function abschluesseSeit(m, ab) {
  const a = m && objekt(m[ABSCHLUSS_FELD]) ? m[ABSCHLUSS_FELD] : {};
  return Object.keys(a).filter((k) => MONAT.test(k) && k >= ab && jeAbgeschlossen(a[k])).length;
}

/**
 * Stand der Klärungsfrist eines Antrags — nur für einen offenen Antrag in eigener Sache („offen – Klärung“), sonst null.
 * Entscheidet nie: `abgelaufen` schließt nur den gewöhnlichen Weg.
 * @param {any} m @param {any} antrag @param {string} datum
 * @returns {{ bis: string, abschluesse: number, abgelaufen: boolean } | null}
 */
export function klaerungsfristStand(m, antrag, datum) {
  if (!objekt(antrag) || antrag.status !== "offen" || antrag.selbstKlaerung !== true || !/^\d{4}-\d{2}-\d{2}$/.test(String(datum))) return null;
  const n = abschluesseSeit(m, String(datum).slice(0, 7));
  return { bis: klaerungFristMonat(datum), abschluesse: Math.min(n, KLAERUNGSFRIST_ABSCHLUESSE), abgelaufen: n >= KLAERUNGSFRIST_ABSCHLUESSE };
}

/**
 * Offene Anträge „offen – Klärung“ an Tagen des Monats (Korrekturanträge und Selbstauskünfte; nur Zahlen, keine Personen):
 * offen gesamt und davon mit abgelaufener Frist.
 * `opt.nurMitFrist`: nur Anträge mit Frist (klaerungBis; setzt der Server nur mit Schalter) — so bleibt die Oberfläche ohne Schalter unverändert.
 * @param {any} m @param {string} monat JJJJ-MM @param {{ nurMitFrist?: boolean }} [opt]
 */
export function klaerungenImMonat(m, monat, opt = {}) {
  const st = m && objekt(m.einstempeln) ? m.einstempeln : {};
  let offen = 0, abgelaufen = 0;
  for (const k of Object.keys(st)) {
    const datum = k.split("|")[1] || "";
    if (datum.slice(0, 7) !== monat || !objekt(st[k])) continue;
    for (const a of Array.isArray(st[k].antraege) ? st[k].antraege : []) {
      const f = klaerungsfristStand(m, a, datum);
      if (!f || (opt.nurMitFrist === true && typeof a.klaerungBis !== "string")) continue;
      offen++;
      if (f.abgelaufen) abgelaufen++;
    }
  }
  const erf = m && objekt(m.erfassung) ? m.erfassung : {};
  for (const k of Object.keys(erf)) {
    const datum = k.split("|")[1] || "";
    const sa = objekt(erf[k]) ? erf[k].selbstauskunft : null;
    if (datum.slice(0, 7) !== monat || !objekt(sa)) continue;
    const f = klaerungsfristStand(m, sa, datum);
    if (!f || (opt.nurMitFrist === true && typeof sa.klaerungBis !== "string")) continue;
    offen++;
    if (f.abgelaufen) abgelaufen++;
  }
  return { offen, abgelaufen };
}

const monatName = (ym) => {
  const [j, mo] = String(ym).split("-");
  return `${["Januar", "Februar", "März", "April", "Mai", "Juni", "Juli", "August", "September", "Oktober", "November", "Dezember"][Number(mo) - 1] || ym} ${j}`;
};

/** Hinweis beim Stellen des Antrags (vor dem ersten betroffenen Monatsabschluss). */
export const KLAERUNGSFRIST_HINWEIS_ANTRAG = (/** @type {string} */ bis) =>
  "Im Betrieb kann niemand außer dir diesen Antrag entscheiden. Er bleibt offen (Klärung); bis dahin zählt der Originalwert, "
  + "der beantragte Wert wird nicht als bestätigt abgerechnet. Entscheiden kann ihn eine andere berechtigte Person, sobald es sie gibt — "
  + `auf dem gewöhnlichen Weg bis zum Abschluss von ${monatName(bis)}, danach nur über den nachträglichen Klärungsweg mit Begründung. `
  + "Durch Zeitablauf wird nichts genehmigt.";
/** Hinweis im Monatsabschluss (Prüffall vor dem Abschließen und im Verlauf). */
export const KLAERUNGSFRIST_HINWEIS_ABSCHLUSS = (/** @type {number} */ n) => (n === 1
  ? "1 Antrag in eigener Sache (Korrektur oder Selbstauskunft) ist ungeklärt: Im Betrieb entscheidet ihn keine zweite Person. "
  : `${n} Anträge in eigener Sache (Korrektur oder Selbstauskunft) sind ungeklärt: Im Betrieb entscheidet sie keine zweite Person. `)
  + "Es zählt der Originalwert; der beantragte Wert ist nicht bestätigt und geht nicht in die Abrechnung. "
  + `Die Klärungsfrist endet mit dem ${KLAERUNGSFRIST_ABSCHLUESSE}. Monatsabschluss ab dem betroffenen Monat; danach bleibt nur der nachträgliche Klärungsweg.`;
/** Hinweis bei Lohnexport und Lohnfreigabe. @param {{offen: number, abgelaufen: number}} k */
export const KLAERUNGSFRIST_HINWEIS_LOHN = (k) => `Achtung: ${k.offen === 1 ? "1 ungeklärter Antrag" : `${k.offen} ungeklärte Anträge`} in eigener Sache (Korrektur oder Selbstauskunft)`
  + `${k.abgelaufen ? ` (davon ${k.abgelaufen} mit abgelaufener Klärungsfrist)` : ""}. Abgerechnet wird der Originalwert; `
  + "die beantragten Werte sind nicht bestätigt und nicht enthalten.";

/* --------------------------------------------------------------------------
   W193 Nacharbeit (Opus, Lücke 1): Der Notweg genehmigt nicht. Datenrettung ist von der Genehmigung getrennt: Der Notweg
   vermerkt einen technisch beschädigten bzw. verlorenen Stand am Fall (Antrag oder Selbstauskunft) — er trifft keine
   arbeitsrechtliche Entscheidung, der Fall bleibt offen, der beantragte Wert wird nicht übernommen, die Ist-Zeit bleibt.
   Er ist an ein objektives Kriterium gebunden: einen Integritätsbefund am Fall (vom Server gerechnet) oder einen
   dokumentierten Auftrag des Betriebs (Kennzeichen am Fall, das nur die Leitung setzt). Sonst 409.
   -------------------------------------------------------------------------- */
export const NOTWEG_OHNE_KRITERIUM = "NOTWEG_OHNE_KRITERIUM";
export const NOTWEG_SCHON_VERMERKT = "NOTWEG_SCHON_VERMERKT";
export const KEIN_KLAERUNGSFALL = "KEIN_KLAERUNGSFALL";
export const DATENRETTUNG_AUFTRAG_SCHON = "DATENRETTUNG_AUFTRAG_SCHON";
export const DATENRETTUNG_EIGENER_FALL = "DATENRETTUNG_EIGENER_FALL";
/** Begründung des Auftrags der Leitung (wie der Notweg). */
export const DATENRETTUNG_AUFTRAG_GRUND = NOTWEG_GRUND;
/** Fallarten: Korrekturantrag am Stempel oder Selbstauskunft in der Erfassung. */
export const FALL_ARTEN = Object.freeze(["antrag", "selbstauskunft"]);

const UHR = /^([01]\d|2[0-3]):[0-5]\d$/;
const zeitpunkt = (x) => typeof x === "string" && Number.isFinite(Date.parse(x));
const uhrOderLeer = (x) => x === null || x === undefined || UHR.test(String(x));

/**
 * Den Fall finden (nur lesen).
 * @param {any} m @param {string} art "antrag" | "selbstauskunft" @param {string} personId @param {string} datum @param {string} id
 * @returns {{ fall: any, schluessel: string } | null}
 */
export function fallFinden(m, art, personId, datum, id) {
  const schluessel = `${personId}|${datum}`;
  if (art === "selbstauskunft") {
    const e = m && objekt(m.erfassung) ? m.erfassung[schluessel] : null;
    const sa = objekt(e) ? e.selbstauskunft : null;
    return objekt(sa) && sa.id === id ? { fall: sa, schluessel } : null;
  }
  const st = m && objekt(m.einstempeln) ? m.einstempeln[schluessel] : null;
  const a = objekt(st) && Array.isArray(st.antraege) ? st.antraege.find((x) => objekt(x) && x.id === id) : null;
  return a ? { fall: a, schluessel } : null;
}

/**
 * Objektive Integritätsbefunde am Fall (Kennungen, keine Inhalte). Leer: kein technischer Schaden erkennbar.
 * @param {any} m @param {string} art @param {string} personId @param {string} datum @param {any} fall
 * @returns {string[]}
 */
export function notwegIntegritaet(m, art, personId, datum, fall) {
  if (!objekt(fall)) return ["fall-fehlt"];
  const b = [];
  const v = fall.vorschlag;
  const vorschlagHeil = objekt(v) && (art === "antrag" ? UHR.test(String(v.start)) && UHR.test(String(v.ende)) : uhrOderLeer(v.start) && uhrOderLeer(v.ende));
  if (!vorschlagHeil) b.push("vorschlag-beschaedigt");
  if (!objekt(fall.von) || String(fall.von.personId) !== String(personId)) b.push("zuordnung-beschaedigt");
  if (!zeitpunkt(fall.gestellt)) b.push("zeitpunkt-beschaedigt");
  const ist = m && objekt(m.erfassung) ? m.erfassung[`${personId}|${datum}`] : undefined;
  if (art === "antrag") {
    if (!objekt(fall.original)) b.push("original-fehlt");
    /* Der Antrag nennt eine Ist-Zeit, die Erfassung hat keine mehr: verlorener Stand. */
    if (objekt(fall.ist) && !objekt(ist)) b.push("ist-verloren");
  } else if (objekt(ist) && fall.status === "offen" && (ist.bestaetigt === true || !!ist.start || !!ist.ende)) {
    /* Eine offene Selbstauskunft ist nie Ist — steht dort eine Zeit, ist der Stand widersprüchlich. */
    b.push("ist-widerspruch");
  }
  return b;
}

/**
 * Welches objektive Kriterium trägt den Notweg? "integritaet" (Befund am Fall) vor "auftrag" (Kennzeichen der Leitung), sonst null.
 * @param {any} m @param {string} art @param {string} personId @param {string} datum @param {any} fall
 * @returns {{ kriterium: "integritaet" | "auftrag", befunde: string[] } | null}
 */
export function notwegKriterium(m, art, personId, datum, fall) {
  const befunde = notwegIntegritaet(m, art, personId, datum, fall);
  if (befunde.length) return { kriterium: "integritaet", befunde };
  const au = objekt(fall) ? fall.datenrettungAuftrag : null;
  if (objekt(au) && objekt(au.durch) && au.durch.rolle === "leitung" && typeof au.grund === "string" && au.grund.length >= DATENRETTUNG_AUFTRAG_GRUND.min)
    return { kriterium: "auftrag", befunde: [] };
  return null;
}

/** Den Fall um ein Feld ergänzen (Status, Entscheidung, Vorschlag und Ist bleiben). */
function fallErgaenzen(m, art, schluessel, id, feld, wert) {
  if (art === "selbstauskunft") {
    const e = m.erfassung[schluessel];
    const fall = { ...e.selbstauskunft, [feld]: wert };
    const eintrag = { ...e, selbstauskunft: fall };
    return { antrag: fall, eintrag, mandant: { ...m, erfassung: { ...m.erfassung, [schluessel]: eintrag } } };
  }
  const st = m.einstempeln[schluessel];
  /** @type {any} */
  let fall = null;
  const antraege = st.antraege.map((x) => (objekt(x) && x.id === id ? (fall = { ...x, [feld]: wert }) : x));
  const eintrag = { ...st, antraege };
  return { antrag: fall, eintrag, mandant: { ...m, einstempeln: { ...m.einstempeln, [schluessel]: eintrag } } };
}

/**
 * Auftrag des Betriebs zur Datenrettung setzen (nur die Leitung; Rolle und Person prüft der Aufrufer). Einmal je Fall.
 * Nie für den eigenen Fall (Antragsteller oder betroffene Person, Nacharbeit Opus) und nie aus einer Zweitidentität
 * (`opt.gleicheIdentitaet`, gleiche Personalnummer — vom Aufrufer geprüft): 403 DATENRETTUNG_EIGENER_FALL.
 * @param {any} m @param {any} r {art?, personId, datum, antragId, grund}
 * @param {{personId: any, name?: any, rolle: string}} durch @param {Date} jetzt @param {{gleicheIdentitaet?: boolean}} [opt]
 * @returns {{status: number, grund: string, code?: string} | {antrag: any, eintrag: any, mandant: any}}
 */
export function datenrettungAuftragSetzen(m, r, durch, jetzt, opt = {}) {
  const art = r && r.art !== undefined ? r.art : "antrag";
  if (!FALL_ARTEN.includes(art)) return { status: 400, grund: "Art: antrag oder selbstauskunft." };
  const grund = typeof (r && r.grund) === "string" ? r.grund.trim() : "";
  if (grund.length < DATENRETTUNG_AUFTRAG_GRUND.min || grund.length > DATENRETTUNG_AUFTRAG_GRUND.max)
    return { status: 422, grund: `Der Auftrag braucht eine Begründung (${DATENRETTUNG_AUFTRAG_GRUND.min}–${DATENRETTUNG_AUFTRAG_GRUND.max} Zeichen).` };
  const f = fallFinden(m, art, String(r.personId), String(r.datum), String(r.antragId));
  if (!f) return { status: 404, grund: "Diesen Antrag gibt es nicht." };
  const ich = durch && durch.personId !== undefined && durch.personId !== null ? String(durch.personId) : null;
  if (ich === null || ich === String(r.personId) || (objekt(f.fall.von) && String(f.fall.von.personId) === ich) || opt.gleicheIdentitaet === true)
    return { status: 403, grund: "Den Auftrag zur Datenrettung gibt eine andere Person der Leitung, nicht die betroffene.", code: DATENRETTUNG_EIGENER_FALL };
  if (f.fall.status !== "offen" || f.fall.selbstKlaerung !== true)
    return { status: 409, grund: "Ein Auftrag zur Datenrettung gilt nur für einen offenen Klärungsfall.", code: KEIN_KLAERUNGSFALL };
  if (objekt(f.fall.datenrettungAuftrag)) return { status: 409, grund: "Für diesen Fall liegt schon ein Auftrag vor.", code: DATENRETTUNG_AUFTRAG_SCHON };
  return fallErgaenzen(m, art, f.schluessel, f.fall.id, "datenrettungAuftrag",
    { durch: { personId: durch.personId ?? null, name: durch.name || null, rolle: durch.rolle }, wann: jetzt.toISOString(), grund });
}

/**
 * Notweg Datenrettung: vermerkt den Rettungsfall am Fall — keine Genehmigung; der Fall bleibt offen, Ist und Vorschlag bleiben.
 * @param {any} m @param {{art: string, personId: string, datum: string, antragId: string}} r @param {string} grund @param {Date} jetzt
 * @returns {{status: number, grund: string, code?: string} | {antrag: any, eintrag: any, mandant: any, kriterium: string}}
 */
export function datenrettungVermerken(m, r, grund, jetzt) {
  const f = fallFinden(m, r.art, String(r.personId), String(r.datum), String(r.antragId));
  if (!f) return { status: 404, grund: "Diesen Antrag gibt es nicht." };
  if (f.fall.status !== "offen") return { status: 409, grund: "Dieser Antrag ist schon entschieden." };
  if (objekt(f.fall.datenrettung)) return { status: 409, grund: "Der Notweg ist für diesen Fall schon vermerkt.", code: NOTWEG_SCHON_VERMERKT };
  const k = notwegKriterium(m, r.art, String(r.personId), String(r.datum), f.fall);
  if (!k) return { status: 409, code: NOTWEG_OHNE_KRITERIUM, grund: "Der Notweg braucht ein objektives Kriterium: einen technischen Schaden am Fall "
    + "oder einen dokumentierten Auftrag der Leitung. Über den Antrag entscheidet der Betrieb, nicht der Betreiber." };
  return { ...fallErgaenzen(m, r.art, f.schluessel, f.fall.id, "datenrettung", { durch: { personId: null, name: "Betreiber", rolle: "betreiber" },
    wann: jetzt.toISOString(), grund, kriterium: k.kriterium, ...(k.befunde.length ? { befunde: k.befunde } : {}) }), kriterium: k.kriterium };
}
