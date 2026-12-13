/* ==========================================================================
   GROSSE ANFRAGERÜMPFE BEGRENZEN (je Prozess, server.mjs)

   Ein großer Rumpf (Speichern eines ganzen Bestands, Datei) kostet Speicher,
   bevor die Lesegrenze (lesegrenze.mjs) greift: beim Einlesen und beim
   Zerlegen. Deshalb zwei Stufen, beide nur ab RUMPFGRENZE.schwelle und nur für
   bekannte Sitzungen (ohne Sitzung liest server.mjs ohnehin nur kleine Rümpfe):

     Empfang       vor dem Einlesen: begrenzte Summe der Bytes im Speicher.
                   Wer warten muss, dessen Rumpf bleibt in der Leitung.
     Verarbeitung  nach dem Einlesen, vor dem Zerlegen: Anteil der Heapgrenze.
                   Ein langsam sendender Aufrufer belegt hier noch nichts.

   Wer nicht passt, wartet der Reihe nach; nach Ablauf der Wartezeit oder bei
   voller Reihe kommt eine Absage (server.mjs: 503 mit Retry-After) — dann ist
   nichts gelesen und nichts geschrieben. Eine einzelne Anfrage läuft immer.
   Je Sitzung laufen nur wenige zugleich, und ein Betrieb bekommt höchstens
   einen Teil des Empfangs, damit er andere nicht aussperrt.

   Reihenfolge der Belegung: Empfang, Verarbeitung, Lesegrenze. Wer eine
   spätere Stufe hält, wartet nie auf eine frühere.
   ========================================================================== */
import v8 from "node:v8";

/** Stellschrauben; nur für Prüfungen verstellbar. */
export const RUMPFGRENZE = {
  /** Kleinere Rümpfe (Stempel, Teilspeichern, Formulare) laufen ungebremst. */
  schwelle: 256 * 1024,
  /** Bytes großer Rümpfe, die zugleich eingelesen sein dürfen. */
  empfangBytes: 24 * 1024 * 1024,
  /** Davon höchstens dieser Teil für einen Betrieb. */
  betriebAnteil: 2 / 3,
  empfangJeSitzung: 2,
  /** Verarbeitung: Anteil der Heapgrenze und geschätzter Heapbedarf je Byte Rumpf. */
  heapAnteil: 0.25,
  faktor: 8,
  warteMs: 20_000,
  reiheMax: 32,
  /** Nur für Prüfungen: Heapgrenze in Bytes statt v8. */
  heapGrenze: /** @type {null | number} */ (null),
};

/** @typedef {{kosten: number, sitzung: string, betrieb: string, fertig: (frei: (() => void) | null) => void, uhr: any}} Eintrag */

/** Eine Reihe mit Budget. @param {() => {budget: number, jeBetrieb: number, jeSitzung: number}} grenzen */
function stufe(grenzen) {
  /** @type {Eintrag[]} */
  const reihe = [];
  let belegt = 0;
  const sitzungen = new Map(), betriebe = new Map();
  const zaehlen = (m, k, d) => { const n = (m.get(k) || 0) + d; if (n > 0) m.set(k, n); else m.delete(k); };

  function weiter() {
    const g = grenzen();
    for (let i = 0; i < reihe.length;) {
      const e = reihe[i];
      /* An der eigenen Grenze (Sitzung, Betrieb): wartet, hält aber niemanden auf. */
      const eigen = betriebe.get(e.betrieb) || 0;
      if ((sitzungen.get(e.sitzung) || 0) >= g.jeSitzung || (eigen > 0 && eigen + e.kosten > g.jeBetrieb)) { i += 1; continue; }
      if (belegt > 0 && belegt + e.kosten > g.budget) return;   // der Reihe nach: niemand zieht vorbei
      reihe.splice(i, 1);
      clearTimeout(e.uhr);
      belegt += e.kosten;
      zaehlen(sitzungen, e.sitzung, 1);
      zaehlen(betriebe, e.betrieb, e.kosten);
      let frei = false;
      e.fertig(() => {
        if (frei) return;
        frei = true;
        belegt -= e.kosten;
        zaehlen(sitzungen, e.sitzung, -1);
        zaehlen(betriebe, e.betrieb, -e.kosten);
        weiter();
      });
    }
  }

  return {
    /** Freigabe oder null (Reihe voll, Wartezeit um, abgebrochen).
        @param {number} kosten @param {string} sitzung @param {string} betrieb @param {AbortSignal} [abbruch]
        @returns {Promise<(() => void) | null>} */
    belegen(kosten, sitzung, betrieb, abbruch) {
      return new Promise((fertig) => {
        if (abbruch?.aborted) { fertig(null); return; }
        /** @type {Eintrag} */
        const e = { kosten, sitzung, betrieb, fertig, uhr: null };
        reihe.push(e);
        weiter();
        if (!reihe.includes(e)) return;
        const aufgeben = () => {
          const i = reihe.indexOf(e);
          if (i < 0) return;
          reihe.splice(i, 1);
          clearTimeout(e.uhr);
          fertig(null);
          weiter();
        };
        if (reihe.length > RUMPFGRENZE.reiheMax) { aufgeben(); return; }
        e.uhr = setTimeout(aufgeben, RUMPFGRENZE.warteMs);
        e.uhr.unref?.();
        abbruch?.addEventListener("abort", aufgeben, { once: true });
      });
    },
    stand: () => ({ belegt, wartend: reihe.length }),
    leeren() { for (const e of reihe.splice(0)) { clearTimeout(e.uhr); e.fertig(null); } belegt = 0; sitzungen.clear(); betriebe.clear(); },
  };
}

const empfang = stufe(() => ({ budget: RUMPFGRENZE.empfangBytes,
  jeBetrieb: RUMPFGRENZE.empfangBytes * RUMPFGRENZE.betriebAnteil, jeSitzung: RUMPFGRENZE.empfangJeSitzung }));
const verarbeitung = stufe(() => ({
  budget: (RUMPFGRENZE.heapGrenze ?? v8.getHeapStatistics().heap_size_limit) * RUMPFGRENZE.heapAnteil,
  jeBetrieb: Infinity, jeSitzung: 1 }));

/**
 * Platz für einen großen Rumpf.
 * @param {number} bytes  angekündigte Länge (ohne Angabe: Obergrenze des Wegs)
 * @param {{sitzung: string, betrieb: string, abbruch?: AbortSignal}} wer
 * @returns {Promise<null | {verarbeiten: () => Promise<boolean>, frei: () => void}>}  null = keine Zusage
 */
export async function rumpfPlatz(bytes, { sitzung, betrieb, abbruch }) {
  const da = await empfang.belegen(bytes, sitzung, betrieb, abbruch);
  if (!da) return null;
  /** @type {null | (() => void)} */
  let rechnen = null;
  return {
    async verarbeiten() {
      rechnen = await verarbeitung.belegen(bytes * RUMPFGRENZE.faktor, sitzung, betrieb, abbruch);
      return !!rechnen;
    },
    frei() { if (rechnen) rechnen(); da(); },
  };
}

/** Stand und Zurücksetzen nur für Prüfungen. */
export const rumpfgrenzeStand = () => ({ empfang: empfang.stand(), verarbeitung: verarbeitung.stand() });
export function rumpfgrenzeZuruecksetzen() { empfang.leeren(); verarbeitung.leeren(); }
