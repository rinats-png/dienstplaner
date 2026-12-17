/* ==========================================================================
   PLANER — BEDARF JE EINHEIT (Wohnbereich, Station)

   Der Bedarf eines Pflegebetriebs gilt je Wohnbereich (`einheiten[].bedarf`, einheitsbedarf.mjs), Personen gehören zu einer Einheit, der
   Springerpool springt einheitsübergreifend ein. Dieses Modul rechnet für den Planer (planer.mjs) und die Übernahme (planer-uebernahme.mjs)
   dieselbe Lage je Tag und Dienstart — mit derselben Zurechnung wie die Bereichsansicht (bereich.mjs einsatzZurechnungAm: Tageszuordnung,
   Rotation, Zugehörigkeit) und demselben Bedarf (bedarfEinheitFuer).

   Einheitenmodus: mindestens eine Einheit (nicht der Pool) trägt einen Bedarf. Eine Dienstart ist an einem Tag „getragen“, wenn mindestens
   eine Einheit dafür einen Bedarf hat; nur dort gelten die Regeln unten. Alles andere (Dienstarten ohne Bedarf je Einheit, Personen einer
   Einheit ohne Bedarf für die Dienstart) folgt der betriebsweiten Regel wie bisher. Ohne Einheitenbedarf ist der Rechner aus (`an: false`).

   Regeln (nur Auswahl unter zulässigen Personen; keine Prüfung des Planers wird gelockert):
   1. Personen der Einheit zuerst: Eine Person einer Einheit mit Bedarf für die Dienstart kommt nur für ihre eigene Einheit in Frage, und nur,
      solange dort Personen fehlen (oder, bei voller Kopfzahl, eine Fachkraft zur Quote fehlt und sie Fachkraft ist). Sie besetzt nie eine
      andere Einheit und überbesetzt die eigene nicht.
   2. Springerpool nur, wo die Einheit sonst unterbesetzt bleibt: Personen ohne Einsatzbereich (Springerpool, ohne Zugehörigkeit) kommen erst
      in Frage, wenn der Aufrufer es freigibt (`pool`; der Planer: am Ende jeder Stufe, nach den Personen der Einheiten) und nur, solange die
      Einheiten zusammen mehr Lücken haben, als schon Springer ohne Tageszuordnung in diesem Dienst stehen.
   3. Springer ohne Tageszuordnung zählen in keiner Einheit (bereich.mjs). Der Planer schreibt keine Tageszuordnung (`einsatzbereiche` liegt
      außerhalb des Vorschlags; die Übernahme schreibt allein `abweichungen`). Gerechnet wird deshalb mit der NETTO-Lücke: fehlende
      Besetzungen aller Einheiten des Diensts abzüglich der Springer ohne Tageszuordnung im selben Dienst. Welcher Einheit ein Springer am
      Tag hilft, legt die Planung oder Schichtverantwortung mit der Tageszuordnung fest; bis dahin weist die Bereichsansicht die Lücke aus.
   4. Fachkraftquote je Einheit (nur mit wirkender Quote, befunde.mjs fachkraftQuoteDienste; Rechnung wie fachkraftQuoteLuecke): gebraucht
      werden je Einheit aufrunden(Bedarf × Quote) Fachkräfte. Solange die offenen Plätze einer Einheit nicht mehr sind als die dafür noch
      fehlenden Fachkräfte, sind sie Fachkräften vorbehalten (`fkReserve`; der Planer hebt das in der letzten Stufe auf — lieber besetzt als
      leer, die verfehlte Quote steht dann im Ergebnis).

   Rein: keine Uhr, kein Zufall, keine Ablage; Eingaben werden nie verändert. Ergebnisse nennen nur Einheiten und Zahlen, keine Person.
   ========================================================================== */
import { besetzung } from "./plan.mjs";
import { bereichsEinheiten, einheitHatBedarf, einsatzZurechnungAm, bedarfEinheitFuer } from "./bereich.mjs";
import { istFachkraftQuote } from "./befunde.mjs";

/** Ergebnis von `passt`: nicht einteilen · Person der Einheit füllt ihre Einheit · Springer füllt eine Einheit · betriebsweite Regel wie bisher. */
export const EINHEIT_PASST = Object.freeze({ nein: 0, einheit: 1, pool: 2, betrieb: 3 });

const AUS = Object.freeze({ an: false });

/**
 * Rechner für einen Betrieb. `an: false`, wenn keine Einheit einen Bedarf trägt (dann gibt es keine weiteren Funktionen zu rufen).
 * Zurechnung, Bedarf und Fachkraft-Eigenschaft werden gegen `m` gelesen und behalten — sie ändern sich durch Einteilungen nicht.
 * @param {any} m Betrieb @param {Map<any, { quote: number, quals: string[] }>} [qInfo] wirkende Quoten je Dienstart
 */
export function einheitenRechner(m, qInfo = new Map()) {
  const eids = bereichsEinheiten(m).filter((e) => einheitHatBedarf(m, e.id)).map((e) => e.id);
  if (!eids.length) return AUS;
  const zuMerk = new Map(), sollMerk = new Map(), fkMerk = new Map(), tragMerk = new Map();
  /** @type {WeakMap<any, Map<string, any>>} */
  const LAGE = new WeakMap();
  const zu = (p, d) => { const k = `${p.id}|${d}`; let z = zuMerk.get(k); if (!z) { z = einsatzZurechnungAm(m, p, d); zuMerk.set(k, z); } return z; };
  const soll = (eid, daId, d) => { const k = `${eid}|${daId}|${d}`; let s = sollMerk.get(k); if (s === undefined) { s = bedarfEinheitFuer(m, eid, daId, d); sollMerk.set(k, s); } return s; };
  /** Einheiten, die an dem Tag einen Bedarf für die Dienstart tragen (leer: nicht getragen). */
  const traeger = (daId, d) => { const k = `${daId}|${d}`; let l = tragMerk.get(k); if (!l) { l = eids.filter((eid) => soll(eid, daId, d) !== null); tragMerk.set(k, l); } return l; };
  const fk = (p, daId) => {
    const info = qInfo.get(daId);
    if (!info) return false;
    const k = `${p.id}|${daId}`;
    let v = fkMerk.get(k);
    if (v === undefined) { v = istFachkraftQuote(m, p, info); fkMerk.set(k, v); }
    return v;
  };
  /**
   * Lage eines getragenen Diensts auf einem Stand, oder null (nicht getragen). `e`: je Einheit { soll, anzahl, fk, fkSoll, fkIst };
   * `frei`/`freiFk`: Personen ohne Einsatzbereich im Dienst; `netto`: fehlende Besetzungen abzüglich `frei`; `fkSollNetto`: fehlende
   * Fachkräfte bis zur Quote des Bedarfs, `fkIstNetto`: fehlende Fachkräfte zur Quote der tatsächlichen Besetzung (beide abzüglich `freiFk`).
   */
  const lage = (stand, d, daId) => {
    const tr = traeger(daId, d);
    if (!tr.length) return null;
    let je = LAGE.get(stand);
    if (!je) { je = new Map(); LAGE.set(stand, je); }
    const k = `${d}|${daId}`;
    let L = je.get(k);
    if (L) return L;
    const b = besetzung(stand, d)[daId];
    if (!b) return null;
    const info = qInfo.get(daId);
    const e = new Map(tr.map((eid) => [eid, { soll: soll(eid, daId, d), anzahl: 0, fk: 0, fkSoll: 0, fkIst: 0 }]));
    let frei = 0, freiFk = 0;
    for (const p of b.personen) {
      const z = zu(p, d);
      const u = z.einheit !== null ? e.get(z.einheit) : undefined;
      if (u) { u.anzahl++; if (info && fk(p, daId)) u.fk++; }
      else if (z.einheit === null && z.art !== "andere") { frei++; if (info && fk(p, daId)) freiFk++; }
    }
    let fehlt = 0, ueber = 0, fkSoll = 0, fkIst = 0, quoteVerfehlt = 0;
    for (const u of e.values()) {
      fehlt += Math.max(0, u.soll - u.anzahl); ueber += Math.max(0, u.anzahl - u.soll);
      if (info) {
        u.fkSoll = Math.max(0, Math.ceil(Math.max(u.soll, u.anzahl) * info.quote) - u.fk);
        u.fkIst = Math.max(0, Math.ceil(u.anzahl * info.quote) - u.fk);
        fkSoll += u.fkSoll; fkIst += u.fkIst; if (u.fkIst > 0) quoteVerfehlt++;
      }
    }
    L = { e, quote: !!info, frei, freiFk, fehlt, ueber, netto: Math.max(0, fehlt - frei), fkSollNetto: Math.max(0, fkSoll - freiFk), fkIstNetto: Math.max(0, fkIst - freiFk), quoteVerfehlt };
    je.set(k, L);
    return L;
  };
  /** Netto-Lücke nach Köpfen, wenn je Einheit nur der Anteil `anteil` des Bedarfs besetzt sein soll. */
  const kopfOffen = (L, anteil) => {
    if (anteil >= 1) return L.netto;
    let s = 0;
    for (const u of L.e.values()) s += Math.max(0, Math.ceil(u.soll * anteil - 1e-9) - u.anzahl);
    return Math.max(0, s - L.frei);
  };
  /** Trägt an dem Tag eine Einheit einen Bedarf für die Dienstart? */
  const traegt = (daId, d) => traeger(daId, d).length > 0;
  /** Ist am getragenen Dienst noch etwas zu füllen (Köpfe; bei vollem Anteil auch eine fehlende Fachkraft zur Quote)? Nicht getragen: false. */
  const offen = (stand, d, daId, anteil = 1) => {
    const L = lage(stand, d, daId);
    return !!L && (kopfOffen(L, anteil) > 0 || (anteil >= 1 && L.fkIstNetto > 0));
  };
  /**
   * Kommt die Person für den Dienst an dem Tag in Frage (Kopf, Regeln 1 bis 4)? Die Person steht auf `stand` an dem Tag nicht im Dienst.
   * @param {any} stand @param {any} p @param {string} d @param {any} daId
   * @param {number} [anteil] Anteil des Bedarfs, der in diesem Durchgang besetzt werden soll @param {boolean} [pool] Springer freigegeben
   * @param {boolean} [fkReserve] offene Plätze, die die Quote braucht, nur für Fachkräfte
   * @returns {number} EINHEIT_PASST
   */
  const passt = (stand, p, d, daId, anteil = 1, pool = true, fkReserve = false) => {
    const L = lage(stand, d, daId);
    if (!L) return EINHEIT_PASST.betrieb;
    const z = zu(p, d);
    const u = z.einheit !== null ? L.e.get(z.einheit) : undefined;
    const istFk = L.quote && fk(p, daId);
    if (u) {
      const ziel = anteil >= 1 ? u.soll : Math.ceil(u.soll * anteil - 1e-9);
      if (u.anzahl < ziel) {
        if (kopfOffen(L, anteil) <= 0) return EINHEIT_PASST.nein;             // Springer ohne Tageszuordnung decken die Lücke schon
        if (fkReserve && L.quote && !istFk && u.soll - u.anzahl <= u.fkSoll) return EINHEIT_PASST.nein;
        return EINHEIT_PASST.einheit;
      }
      return anteil >= 1 && istFk && u.anzahl >= u.soll && u.fkIst > 0 && L.fkIstNetto > 0 ? EINHEIT_PASST.einheit : EINHEIT_PASST.nein;
    }
    if (z.einheit !== null) return EINHEIT_PASST.betrieb;                      // Einheit ohne Bedarf für diese Dienstart
    if (z.art === "andere" || !pool) return EINHEIT_PASST.nein;
    if (L.netto > 0) return fkReserve && L.quote && !istFk && L.netto <= L.fkSollNetto ? EINHEIT_PASST.nein : EINHEIT_PASST.pool;
    if (istFk && L.fkIstNetto > 0) return EINHEIT_PASST.pool;
    return EINHEIT_PASST.betrieb;
  };
  /** Steht die Fachkraft vor den anderen (ihrer Einheit bzw. den Einheiten zusammen fehlen Fachkräfte bis zur Quote des Bedarfs)? */
  const fkVor = (stand, p, d, daId) => {
    const L = lage(stand, d, daId);
    if (!L || !L.quote || !fk(p, daId)) return false;
    const z = zu(p, d);
    const u = z.einheit !== null ? L.e.get(z.einheit) : undefined;
    return u ? u.fkSoll > 0 : z.einheit === null && L.fkSollNetto > 0;
  };
  /** Wert eines Tags für den Vergleich von Zügen: Netto-Lücke nach Köpfen und fehlende Fachkräfte zur Quote über die Dienstarten. */
  const tagWert = (stand, d, dienstarten) => {
    let kopf = 0, quote = 0;
    for (const da of dienstarten) { const L = lage(stand, d, da.id); if (L) { kopf += L.netto; quote += L.fkIstNetto; } }
    return { kopf, quote };
  };
  /**
   * Konto je Einheit über die Tage (nur Zahlen): fehlende und überzählige Besetzungen, Dienste mit verfehlter Quote; dazu die Summen, die
   * Zahl der Springerdienste ohne Tageszuordnung in getragenen Diensten und die Netto-Lücke (Regel 3).
   */
  const konto = (stand, tage, dienstarten) => {
    const je = new Map(eids.map((eid) => [eid, { einheitId: eid, fehlt: 0, ueber: 0, quoteFehlt: 0 }]));
    let fehlt = 0, ueber = 0, quoteFehlt = 0, springerOhneZuordnung = 0, netto = 0;
    for (const d of tage) for (const da of dienstarten) {
      const L = lage(stand, d, da.id);
      if (!L) continue;
      for (const [eid, u] of L.e) {
        const x = je.get(eid);
        x.fehlt += Math.max(0, u.soll - u.anzahl); x.ueber += Math.max(0, u.anzahl - u.soll); if (u.fkIst > 0) x.quoteFehlt++;
      }
      fehlt += L.fehlt; ueber += L.ueber; quoteFehlt += L.quoteVerfehlt; springerOhneZuordnung += L.frei; netto += L.netto;
    }
    return { fehlt, ueber, quoteFehlt, springerOhneZuordnung, netto, einheiten: [...je.values()] };
  };
  /** Die Lage aller Tage außer `d` gilt auf dem neuen Stand weiter (er unterscheidet sich vom alten nur an diesem Tag). */
  const erben = (alt, neu, d) => {
    const a = LAGE.get(alt);
    if (!a || !a.size) return;
    const n = new Map();
    const vorn = `${d}|`;
    for (const [k, v] of a) if (!k.startsWith(vorn)) n.set(k, v);
    LAGE.set(neu, n);
  };
  return { an: true, einheiten: eids, traegt, lage, offen, passt, fkVor, tagWert, konto, erben };
}
