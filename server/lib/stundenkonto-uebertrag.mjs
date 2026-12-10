/* ==========================================================================
   STUNDENKONTO — JAHRESWECHSEL (Betreiberentscheidung E-KONTO-3 A, docs/acc45/E-KONTO-3-ENTWURF.md)

   Anfang(J) des Kontos im Jahr J, rein abgeleitet (keine Buchung, nichts summiert sich bei wiederholter Rechnung):
   - J ≤ 2026 (bisherige Jahre): der Stundenübertrag der Person, wie bisher.
   - J ≥ 2027, die Person hatte im Vorjahr ein Konto: die Regel des Jahres auf den Endsaldo des Vorjahres
     (abgeschlossener Dezember: sein eingefrorenes Konto; sonst zum 31.12. gerechnet). Der Stundenübertrag wirkt
     dann nicht noch einmal — er steckt schon im Endsaldo.
   - sonst (Kontobeginn oder Eintritt erst in J): der Stundenübertrag als Anfangssaldo.
   Regeln je Jahr (einstellungen.stundenkontoUebertrag): voll (Vorgabe), grenzen (+plus/−minus, gilt bis zur nächsten
   Regel), neustart (nur dieses Jahr). Was nicht übertragen wird, bleibt ausgewiesen (nichtUebertragen) — nie still weg.
   Ob eine Kappung oder ein Neustart zulässig ist, prüft der Betrieb; hier steht keine Rechtsgrundlage.

   Rein und ohne Importe außer stundenkonto-beginn.mjs: plan.mjs (Oberfläche) und isteinfrieren.mjs (Abschluss) geben
   den Endsaldo des Vorjahres als Funktion mit — jeweils in ihrer eigenen Rechnung.
   ========================================================================== */
import { kontoAbAus, kontobasis, kontobeginn, istKalendertag, monateMitAbschlussGeschichte } from "./stundenkonto-beginn.mjs";

/** Das erste Jahr, dessen Anfang aus dem Vorjahr übertragen wird (Jahreswechsel 2026 → 2027). */
export const ERSTES_UEBERTRAG_JAHR = 2027;
export const UEBERTRAG_FELD = "stundenkontoUebertrag";
export const UEBERTRAG_ARTEN = Object.freeze(["voll", "grenzen", "neustart"]);
export const UEBERTRAG_GRENZE_MAX = 10000;

const objekt = (x) => !!x && typeof x === "object" && !Array.isArray(x);
const r1 = (x) => Math.round(x * 10) / 10;
const JAHR = /^\d{4}$/;
const grenzwert = (x) => (x === null || x === undefined ? null : x);

/** Fehlertext für einen Regeleintrag — oder null, wenn er gültig ist. */
export function regelFehler(e) {
  if (!objekt(e) || !UEBERTRAG_ARTEN.includes(e.art)) return "Die Regel muss „voll“, „grenzen“ oder „neustart“ sein.";
  if (e.art !== "grenzen") return null;
  for (const f of ["plus", "minus"]) {
    const v = grenzwert(e[f]);
    if (v !== null && !(typeof v === "number" && Number.isFinite(v) && v >= 0 && v <= UEBERTRAG_GRENZE_MAX))
      return `Die Grenze (${f === "plus" ? "Plusstunden" : "Minusstunden"}) muss leer oder eine Zahl von 0 bis ${UEBERTRAG_GRENZE_MAX} sein.`;
  }
  if (grenzwert(e.plus) === null && grenzwert(e.minus) === null) return "Für eine Grenze bitte Plus- oder Minusstunden angeben.";
  return null;
}

/** Die gültigen Regeleinträge des Betriebs je Jahr (ungültige zählen nicht — dann gilt dort der volle Übertrag). */
export function uebertragRegeln(m) {
  const roh = m && objekt(m.einstellungen) && objekt(m.einstellungen[UEBERTRAG_FELD]) ? m.einstellungen[UEBERTRAG_FELD] : {};
  const aus = {};
  for (const [j, e] of Object.entries(roh)) if (JAHR.test(j) && Number(j) >= ERSTES_UEBERTRAG_JAHR && !regelFehler(e)) aus[j] = e;
  return aus;
}

/**
 * Die wirksame Regel für den Anfang des Jahres `jahr`: ein Neustart nur im eigenen Jahr; sonst die letzte Regel
 * „voll“/„grenzen“ bis zu diesem Jahr; ohne: voll. `quelle`: das Jahr des Eintrags (null = Vorgabe).
 * `regeln` (optional) ersetzt die gespeicherten — für die Vorschau einer noch nicht übernommenen Einstellung.
 */
export function regelFuer(m, jahr, regeln = uebertragRegeln(m)) {
  const j = String(jahr);
  const eigen = regeln[j];
  if (eigen && eigen.art === "neustart") return { art: "neustart", plus: null, minus: null, quelle: j };
  const frueher = Object.keys(regeln).filter((x) => x <= j && regeln[x].art !== "neustart").sort();
  const k = frueher[frueher.length - 1];
  if (!k) return { art: "voll", plus: null, minus: null, quelle: null };
  const e = regeln[k];
  return e.art === "grenzen" ? { art: "grenzen", plus: grenzwert(e.plus), minus: grenzwert(e.minus), quelle: k }
    : { art: "voll", plus: null, minus: null, quelle: k };
}

/** Die Regel auf einen Endsaldo angewandt: Anfang des neuen Jahres und was davon nicht übertragen wird (beides 0,1 h). */
export function regelAnwenden(saldo, regel) {
  const s = r1(saldo);
  let a = s;
  if (regel.art === "neustart") a = 0;
  else if (regel.art === "grenzen") {
    if (regel.plus !== null && a > regel.plus) a = regel.plus;
    if (regel.minus !== null && a < -regel.minus) a = -regel.minus;
  }
  a = r1(a);
  return { anfang: a, nichtUebertragen: r1(s - a) };
}

/** Hatte die Person im Jahr `jahr` ein Konto (Kontobeginn des Dezembers und Eintritt spätestens am 31.12.)? */
export function kontoImJahr(m, p, jahr) {
  const ende = `${jahr}-12-31`;
  if (kontoAbAus(kontobasis(m, `${jahr}-12`), jahr) > ende) return false;
  return !(typeof p?.eintritt === "string" && p.eintritt.slice(0, 10) > ende);
}

/** Der Startsaldo der Person (Feld stundenuebertrag), sonst 0. */
export const startsaldo = (p) => (Number.isFinite(Number(p?.stundenuebertrag)) ? Number(p.stundenuebertrag) : 0);

/**
 * Bis wann ein Löschlauf die Plandaten schon geräumt hat (Tag, vor dem sie fehlen können) — oder null (kein Lauf).
 * Wie aufbewahrung.mjs stichtage(): Plandatenfrist des Betriebs, nie unter 24 Monaten.
 */
export function geraeumtVor(m) {
  const a = m && objekt(m.aufbewahrung) ? m.aufbewahrung : {};
  const tag = typeof a.zuletztGeraeumt === "string" && /^\d{4}-\d{2}-\d{2}/.test(a.zuletztGeraeumt) ? a.zuletztGeraeumt.slice(0, 10) : null;
  if (!tag) return null;
  const n = Number(a.plandatenMonate);
  const monate = Math.max(Number.isInteger(n) && n >= 1 && n <= 600 ? n : 24, 24);
  const [j, mo, t] = tag.split("-").map(Number);
  const g = j * 12 + (mo - 1) - monate, jj = Math.floor(g / 12), mm = g - jj * 12 + 1;
  const letzter = new Date(Date.UTC(jj, mm, 0)).getUTCDate();
  return `${jj}-${String(mm).padStart(2, "0")}-${String(Math.min(t, letzter)).padStart(2, "0")}`;
}

/* --------------------------------------------------------------------------
   STARTSALDO (Betreiberentscheidung E-KONTO-2 B): Saldo der Person aus der Zeit vor CENTRIC.
   Feld `startsaldo` an der Person: { ab: Kontobeginn (Tag), stunden, am, von } — am/von setzt der Server.
   - Er gilt nur im Jahr des Kontobeginns (`ab` und der Kontobeginn des Betriebs liegen im selben Jahr) und ersetzt dort den
     bisherigen `stundenuebertrag` (nie zusätzlich). Ab dem Folgejahr steckt er im Endsaldo und läuft mit ihm weiter (Jahresübertrag);
     eine zweite Anrechnung gibt es nicht, weil sie rein abgeleitet ist.
   - Ohne Eintrag gilt wie bisher der `stundenuebertrag`; bestehende Konten ändern sich nicht.
   -------------------------------------------------------------------------- */
export const STARTSALDO_FELD = "startsaldo";
export const STARTSALDO_MAX = 10000;

/** Der gültige Startsaldo-Eintrag der Person ({ ab, stunden, … }) — oder null (fehlt oder ungültig: zählt nicht). */
export function startsaldoEintrag(p) {
  const s = p && objekt(p) ? p[STARTSALDO_FELD] : null;
  return objekt(s) && istKalendertag(s.ab) && typeof s.stunden === "number" && Number.isFinite(s.stunden) ? s : null;
}

/**
 * Der Startsaldo, der im Jahr `jahr` wirkt — oder null. Er ist strikt an den Kontobeginn gebunden: sein Tag `ab` ist der Kontobeginn,
 * den das Konto dieses Jahres verwendet (`kontobasis` des Dezembers: bei abgeschlossenem Monat der des Abschlusses), und der liegt in `jahr`.
 */
export function startsaldoFuerJahr(m, p, jahr) {
  const s = startsaldoEintrag(p);
  if (!s || Number(s.ab.slice(0, 4)) !== Number(jahr)) return null;
  const kb = kontobasis(m, `${jahr}-12`);
  return kb && istKalendertag(kb) && kb.slice(0, 4) === String(jahr) && s.ab === kb ? s : null;
}

/**
 * Wirkt der Startsaldo der Person tatsächlich? Er wirkt nur, wenn das Konto im Jahr des Kontobeginns bei ihm beginnt
 * (Startfall von jahresAnfang): nicht, wenn die Person im Jahr noch kein Konto hat (Eintritt später), wenn schon ein Vorjahreskonto
 * läuft (Kontobeginn nach abgeschlossenen Monaten des Vorjahres) oder wenn der Wiedereintritt-Schutz greift (schon früher angerechnet).
 * @returns {{ wirkt: boolean, grund: "kein-eintrag"|"kein-konto"|"vorjahr"|"frueher-angerechnet"|"ab-passt-nicht"|null }}
 */
export function startsaldoWirkung(m, p) {
  const s = startsaldoEintrag(p);
  if (!s) return { wirkt: false, grund: "kein-eintrag" };
  const jahr = Number(s.ab.slice(0, 4));
  if (!startsaldoFuerJahr(m, p, jahr)) return { wirkt: false, grund: "ab-passt-nicht" };
  if (!kontoImJahr(m, p, jahr)) return { wirkt: false, grund: "kein-konto" };
  const ja = jahresAnfang(m, p, jahr, () => 0, undefined);
  /* Wiedereintritt (Review B-N1): schon angerechnet, unabhängig vom Betrag — auch ein Startsaldo 0 bewirkt dort nichts. */
  if (ja && ja.art === "start" && jahr >= ERSTES_UEBERTRAG_JAHR && fruehereKontoMonate(m, p, jahr).length) return { wirkt: false, grund: "frueher-angerechnet" };
  if (ja && ja.startsaldo) return { wirkt: true, grund: null };
  return { wirkt: false, grund: ja && ja.startsaldoAngerechnet !== undefined ? "frueher-angerechnet" : "vorjahr" };
}

/** Der Grund in Worten (ohne Personennamen — er geht ins Protokoll). */
export const STARTSALDO_WIRKT_NICHT_TEXT = Object.freeze({
  "ab-passt-nicht": "Der Tag des Startsaldos ist nicht der Kontobeginn, den das Konto verwendet.",
  "kein-konto": "Die Person hat im Jahr des Kontobeginns noch kein Konto (Eintritt später).",
  vorjahr: "Für das Vorjahr läuft schon ein Konto (Kontobeginn nach abgeschlossenen Monaten); der Saldo kommt aus dem Vorjahr.",
  "frueher-angerechnet": "Der Startsaldo wurde schon früher angerechnet (Wiedereintritt).",
});

/**
 * Sperre des Startsaldos: der letzte Monat ab dem Tag `ab` mit Abschlussgeschichte (abgeschlossen, wiedergeöffnet, exportiert,
 * Revision, Korrektur) — oder null. Danach ist der Startsaldo nicht mehr änderbar (Entscheidung E-KONTO-2 B).
 */
export function startsaldoSperre(m, ab) {
  if (!istKalendertag(ab)) return null;
  const von = ab.slice(0, 7);
  const spaet = monateMitAbschlussGeschichte(m).filter((x) => x >= von);
  return spaet.length ? spaet[spaet.length - 1] : null;
}

/** Der Kontobeginn des Betriebs als Tag oder null — für den Schreibweg (rechte.mjs). */
export const kontobeginnTag = (m) => kontobeginn(m);

/** Anfangswert im Startfall (erstes Kontojahr bzw. bis 2026): Startsaldo, der ihn ersetzt, sonst der Stundenübertrag. */
function startFall(m, p, j) {
  const s = startsaldoFuerJahr(m, p, j);
  return s ? { wert: s.stunden, roh: s.stunden, startsaldo: { ab: s.ab, stunden: s.stunden, ersetzt: startsaldo(p) } }
    : { wert: startsaldo(p), roh: startsaldo(p) };
}

/**
 * Anfang des Kontos im Jahr `jahr`.
 * @param {(jahr: number) => (number|null)} endsaldo  Konto der Person zum 31.12. des Jahres (null: nicht rechenbar)
 * @returns {{ anfang: number, art: "start"|"uebertrag", regel?: object, vorjahr?: number|null, nichtUebertragen?: number|null, startsaldoAngerechnet?: number, startsaldo?: { ab: string, stunden: number, ersetzt: number } } | null}
 *   null: Der Vorjahressaldo ist nicht rechenbar — dann ist auch das Konto unbekannt (nie geschätzt).
 */
export function jahresAnfang(m, p, jahr, endsaldo, regeln) {
  const j = Number(jahr);
  if (!(j >= ERSTES_UEBERTRAG_JAHR) || !kontoImJahr(m, p, j - 1)) {
    /* Review B4: Wiedereintritt (Eintritt nach einem Jahr ohne Konto, aber abgeschlossene Monate mit Konto davor) — der alte
       Startsaldo wirkte schon einmal und wird nicht erneut angerechnet. Sichtbar (startsaldoAngerechnet). */
    const st = startFall(m, p, j);
    if (j >= ERSTES_UEBERTRAG_JAHR && st.wert !== 0 && fruehereKontoMonate(m, p, j).length)
      return { anfang: 0, art: "start", startsaldoAngerechnet: st.wert };
    return { anfang: st.wert, art: "start", ...(st.startsaldo ? { startsaldo: st.startsaldo } : {}) };
  }
  const regel = regelFuer(m, j, regeln);
  const v = endsaldo(j - 1);
  if (v === null || v === undefined || !Number.isFinite(v)) {
    /* Review B2: Ein bewusster Neustart braucht keinen Vorjahressaldo — Anfang 0, nicht Übertragenes unbekannt. */
    if (regel.art === "neustart") return { anfang: 0, art: "uebertrag", regel, vorjahr: null, nichtUebertragen: null };
    return null;
  }
  const { anfang, nichtUebertragen } = regelAnwenden(v, regel);
  return { anfang, art: "uebertrag", regel, vorjahr: r1(v), nichtUebertragen };
}

/** Abgeschlossene Monate der Person vor dem Jahr `jahr` mit Konto (eingefroren, k rechenbar), aufsteigend. */
export function fruehereKontoMonate(m, p, jahr) {
  const w = m && objekt(m.istEingefroren) ? m.istEingefroren : {};
  const vor = `${jahr}-01`, praefix = `${p?.id}|`;
  return Object.keys(w).filter((k) => k.startsWith(praefix) && /^\d{4}-(0[1-9]|1[0-2])$/.test(k.slice(praefix.length))
    && k.slice(praefix.length) < vor && objekt(w[k]) && Number.isFinite(w[k].k)).map((k) => k.slice(praefix.length)).sort();
}

/**
 * Review B1: Ist der Startsaldo (stundenuebertrag) der Person schon in einen Übertrag eingegangen? Ab 2027 ja, sobald die
 * Person ein Konto in einem Vorjahr hatte (bis 2026 oder seit dem Kontobeginn) oder abgeschlossene Monate mit Konto vor
 * dem laufenden Jahr hat. Dann würde eine Änderung — etwa das bisher übliche Nachpflegen im Januar — doppelt wirken.
 */
export function startsaldoVerbraucht(m, p, heuteJahr) {
  const j = Number(heuteJahr);
  if (!(j >= ERSTES_UEBERTRAG_JAHR)) return false;
  for (let y = j - 1; y >= ERSTES_UEBERTRAG_JAHR - 1; y--) if (kontoImJahr(m, p, y)) return true;
  return fruehereKontoMonate(m, p, j).length > 0;
}

/** Kurzform einer Regel für Abschluss und Anzeige: "voll", "neustart", "grenzen +40/-20" (leer: unbegrenzt). */
export function regelKurz(r) {
  if (!r || r.art !== "grenzen") return r ? r.art : "voll";
  return `grenzen +${r.plus === null ? "∞" : r.plus}/-${r.minus === null ? "∞" : r.minus}`;
}

/** Die Regel in Worten (Oberfläche, Protokoll). */
export function regelText(r) {
  if (!r || r.art === "voll") return "voller Übertrag";
  if (r.art === "neustart") return "Neustart bei 0";
  const z = (x) => String(x).replace(".", ",");
  return `Übertrag begrenzt (${r.plus === null ? "Plus unbegrenzt" : `höchstens +${z(r.plus)} h`}, `
    + `${r.minus === null ? "Minus unbegrenzt" : `höchstens −${z(r.minus)} h`})`;
}
