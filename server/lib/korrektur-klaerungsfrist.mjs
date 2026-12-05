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
 * Offene Anträge „offen – Klärung“ an Tagen des Monats (nur Zahlen, keine Personen): offen gesamt und davon mit abgelaufener Frist.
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
  ? "1 Korrekturantrag in eigener Sache ist ungeklärt: Im Betrieb entscheidet ihn keine zweite Person. "
  : `${n} Korrekturanträge in eigener Sache sind ungeklärt: Im Betrieb entscheidet sie keine zweite Person. `)
  + "Es zählt der Originalwert; der beantragte Wert ist nicht bestätigt und geht nicht in die Abrechnung. "
  + `Die Klärungsfrist endet mit dem ${KLAERUNGSFRIST_ABSCHLUESSE}. Monatsabschluss ab dem betroffenen Monat; danach bleibt nur der nachträgliche Klärungsweg.`;
/** Hinweis bei Lohnexport und Lohnfreigabe. @param {{offen: number, abgelaufen: number}} k */
export const KLAERUNGSFRIST_HINWEIS_LOHN = (k) => `Achtung: ${k.offen === 1 ? "1 ungeklärter Korrekturantrag" : `${k.offen} ungeklärte Korrekturanträge`} in eigener Sache`
  + `${k.abgelaufen ? ` (davon ${k.abgelaufen} mit abgelaufener Klärungsfrist)` : ""}. Abgerechnet wird der Originalwert; `
  + "die beantragten Werte sind nicht bestätigt und nicht enthalten.";
