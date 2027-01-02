/* ==========================================================================
   MODUL KONTIMODELLE — Kontischichtmodelle mit Stufenversatz (WP-19, Strang C)

   Ein Assistent, kein Prüfer. Er rechnet aus einer Dienstfolge, der Zahl
   der Schichtgruppen und dem Versatz die Kennzahlen eines Modells
   (Wochenstunden, längste Serie, Nachtserie, Ruhezeit beim Wechsel,
   Rückwärtswechsel, Deckungslücken), schlägt einen gleichmäßigen Versatz
   vor und stellt die Wochenarbeitszeit des Modells der Sollzeit gegenüber.

   Nach der Entscheidungsmatrix (Empfehlungen, vorläufig bis zur
   Nutzerentscheidung):
     K1 a  arbeitswissenschaftliche Empfehlungen nur als Kennzahl und
           Hinweistext — keine Registerregel, keine Stufe, kein Befund;
     K2 c  Abweichung von der Sollzeit ausweisen UND Freischichten
           vorschlagen — nie automatisch eintragen;
     K3 a  bei Sonn- und Feiertagsarbeit ein neutraler Hinweis auf mögliche
           Ausnahme- und Ausgleichsanforderungen (§§ 9–13 ArbZG, im Einzelfall
           zu prüfen); keine Aussage zur Zulässigkeit oder Unzulässigkeit.

   Die Rechnung entspricht modellPruefen() in src/App.jsx (Modellvorlagen),
   nimmt die Dienstarten aber als Argument statt aus DIENST_VORLAGEN. Die
   Vorlagen werden in pruefungen/modul-kontimodelle.test.js mit ihren dort
   dokumentierten Kennzahlen nachgerechnet. Sobald das Modul „vorläufig"
   wird, ruft modellPruefen diese Fassung auf (eine Rechnung, nicht zwei).

   Rein: keine Ablage, keine Uhr.
   ========================================================================== */

/**
 * Ein Schichtmodell.
 * @typedef {{ tage: string[], gruppen: number, versatzTage: number, vollkonti?: boolean, dienste?: string[] }} KontiModell
 */
/** @typedef {Record<string, { start: string, ende: string }>} Dienstzeiten */

/**
 * Richtwerte für Hinweise — arbeitswissenschaftliche Empfehlungen, kein
 * Gesetz (§ 6 Abs. 1 ArbZG verweist auf „gesicherte arbeitswissenschaftliche
 * Erkenntnisse", ohne Zahlen zu nennen). Vorläufig bis zur Nutzerentscheidung.
 */
export const KONTI_RICHTWERTE = Object.freeze({ serie: 5, nachtserie: 3 });

/** Grenzen der Eingabe des Assistenten (gegen unsinnige oder teure Eingaben). */
export const KONTI_GRENZEN = Object.freeze({ gruppenMax: 40, zyklusMax: 366 });

import { addDays, between, dauer, dauerAm, dow, ruhezeitStunden, uhrversatz } from "./regelwerk.mjs";
import { zweiterAbschnittLage } from "./schutzpruefung.mjs";

const FREI = (t) => !t || t === "-";
const toMin = (s) => { const [h, m] = String(s).split(":").map(Number); return h * 60 + m; };
const dauerH = (d) => {
  if (!d || typeof d !== "object") return 0;
  const p = Number.isFinite(d.pause) && d.pause > 0 ? d.pause : 0;
  const res = dauer({ ...d, pause: p });
  return Number.isFinite(res) && res > 0 ? res : 0;
};
const NACHT_FENSTER_KONTI = [[0, 360], [1380, 1800], [2820, 2880]];
/** Stunden eines Dienstes (inkl. gültigem zweitem Abschnitt) im Nachtfenster 23–6 Uhr (wie modellPruefen). */
const nachtH = (d) => {
  const teil = (von, bis) => {
    let sum = 0;
    for (const [a, b] of NACHT_FENSTER_KONTI) sum += Math.max(0, Math.min(bis, b) - Math.max(von, a));
    return sum;
  };
  const s = toMin(d.start); let e = toMin(d.ende); if (e <= s) e += 1440;
  const z = zweiterAbschnittLage(d);
  return (teil(s, e) + (z ? teil(z.von, z.bis) : 0)) / 60;
};
const mod = (a, n) => ((a % n) + n) % n;
const r2 = (x) => Math.round(x * 100) / 100;

/**
 * Prüft die Eingabe des Assistenten. Liefert den Grund, sonst null.
 * @param {any} modell
 * @returns {string | null}
 */
export function pruefeKontiModell(modell) {
  if (!modell || typeof modell !== "object") return "Kein Modell angegeben.";
  const { tage, gruppen, versatzTage } = modell;
  if (!Array.isArray(tage) || !tage.length || tage.length > KONTI_GRENZEN.zyklusMax)
    return `Die Dienstfolge braucht 1 bis ${KONTI_GRENZEN.zyklusMax} Tage.`;
  if (tage.some((t) => typeof t !== "string" || t.length > 12)) return "Jeder Tag der Folge ist eine Dienstkennung oder „-“.";
  if (!Number.isInteger(gruppen) || gruppen < 1 || gruppen > KONTI_GRENZEN.gruppenMax)
    return `Die Zahl der Gruppen liegt zwischen 1 und ${KONTI_GRENZEN.gruppenMax}.`;
  if (!Number.isInteger(versatzTage) || versatzTage < 0 || versatzTage >= KONTI_GRENZEN.zyklusMax)
    return "Der Versatz ist eine ganze Zahl von Tagen ab 0.";
  return null;
}

/** Wie viele Gruppen je Dienst an Tag i im Dienst sind. */
function besetzungAm(modell, i) {
  const len = modell.tage.length;
  /** @type {Record<string, number>} */
  const z = {};
  for (let g = 0; g < modell.gruppen; g++) {
    const t = modell.tage[mod(i - g * modell.versatzTage, len)];
    if (!FREI(t)) z[t] = (z[t] || 0) + 1;
  }
  return z;
}

/** Höchste zulässige Spanne für einen expliziten Ausgleichszeitraum (4 Jahre inkl. Schaltjahr). */
export const KONTI_AUSGLEICH_TAGE_MAX = 1461;

const ISO_DATUM_RE = /^\d{4}-\d{2}-\d{2}$/;
const UHR_START_RE = /^([01]\d|2[0-3]):[0-5]\d$/;
const UHR_ENDE_RE = /^(([01]\d|2[0-3]):[0-5]\d|24:00)$/;
const dienstzeitOk = (x) => !!x && typeof x === "object"
  && typeof x.start === "string" && UHR_START_RE.test(x.start)
  && typeof x.ende === "string" && UHR_ENDE_RE.test(x.ende);
/** `ruhezeitStunden` weist „24:00“ als NaN ab; als Tagesende entspricht es „00:00“ (Folgetag-Mitternacht). */
const ruhezeitDienst = (x) => (x && x.ende === "24:00" ? { ...x, ende: "00:00" } : x);
const echtesIsoDatum = (s) => {
  if (typeof s !== "string" || !ISO_DATUM_RE.test(s)) return false;
  const j = Number(s.slice(0, 4));
  const m = Number(s.slice(5, 7));
  const t = Number(s.slice(8, 10));
  const dt = new Date(Date.UTC(j, m - 1, t));
  return dt.getUTCFullYear() === j && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === t;
};
const istSchaltjahr = (j) => (j % 4 === 0 && j % 100 !== 0) || j % 400 === 0;
const MONATSTAGE = [0, 31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
const tageImMonat = (j, m) => (m === 2 && istSchaltjahr(j) ? 29 : MONATSTAGE[m]);
const monateAddieren = (datumIso, monate) => {
  const j0 = Number(datumIso.slice(0, 4));
  const m0 = Number(datumIso.slice(5, 7));
  const t0 = Number(datumIso.slice(8, 10));
  const gesamt = (m0 - 1) + monate;
  const j = j0 + Math.floor(gesamt / 12);
  const m = mod(gesamt, 12) + 1;
  const t = Math.min(t0, tageImMonat(j, m));
  return `${String(j).padStart(4, "0")}-${String(m).padStart(2, "0")}-${String(t).padStart(2, "0")}`;
};

/** Stunden eines Dienstes (inkl. gültigem zweitem Abschnitt) im Nachtfenster 23–6 Uhr am realen Kalendertag (inkl. DST-Sprung). */
const nachtHAm = (datum, d) => {
  const basis = between("2000-01-01", datum) * 1440;
  const teil = (von, bis) => {
    let sum = 0;
    for (const [a, b] of NACHT_FENSTER_KONTI) {
      const ov0 = Math.max(von, a);
      const ov1 = Math.min(bis, b);
      if (ov1 > ov0) sum += Math.max(0, ov1 - ov0 + uhrversatz(basis + ov0, basis + ov1));
    }
    return sum;
  };
  const s = toMin(d.start); let e = toMin(d.ende); if (e <= s) e += 1440;
  const z = zweiterAbschnittLage(d);
  return (teil(s, e) + (z ? teil(z.von, z.bis) : 0)) / 60;
};

/**
 * Löst einen echten Ausgleichszeitraum auf (`von`, `bis`, `tage`) unter Beachtung
 * von Schaltjahren, Monatsgrenzen und Jahreswechsel. Ohne Optionen: `null`
 * (bisherige 52-Wochen-Darstellung). Ungültige explizite Angaben liefern `{ fehler }`.
 * @param {{ von?: string, bis?: string, stichtag?: string, monate?: number, jahr?: number, tageImJahr?: number }} [opt]
 * @returns {null | { fehler: string } | { von: string | null, bis: string | null, tage: number }}
 */
export function ausgleichsZeitraum(opt) {
  if (!opt || typeof opt !== "object") return null;
  const { von, bis, stichtag, monate, jahr, tageImJahr } = opt;
  if (von === undefined && bis === undefined && stichtag === undefined
    && monate === undefined && jahr === undefined && tageImJahr === undefined) return null;
  if (von !== undefined || bis !== undefined) {
    if (!echtesIsoDatum(von) || !echtesIsoDatum(bis) || bis < von)
      return { fehler: "Ausgleichszeitraum: gültige Kalendertage von und bis (JJJJ-MM-TT, von ≤ bis) erforderlich." };
    const tage = between(von, bis) + 1;
    if (tage > KONTI_AUSGLEICH_TAGE_MAX)
      return { fehler: `Ausgleichszeitraum: höchstens ${KONTI_AUSGLEICH_TAGE_MAX} Tage.` };
    return { von, bis, tage };
  }
  if (stichtag !== undefined) {
    if (!echtesIsoDatum(stichtag))
      return { fehler: "Ausgleichszeitraum: Stichtag ist kein gültiges Kalenderdatum (JJJJ-MM-TT)." };
    if (tageImJahr !== undefined) {
      if (!Number.isInteger(tageImJahr) || tageImJahr < 1 || tageImJahr > KONTI_AUSGLEICH_TAGE_MAX)
        return { fehler: `Ausgleichszeitraum: Tage zwischen 1 und ${KONTI_AUSGLEICH_TAGE_MAX}.` };
      return { von: stichtag, bis: addDays(stichtag, tageImJahr - 1), tage: tageImJahr };
    }
    const mAnz = monate === undefined ? 12 : monate;
    if (!Number.isInteger(mAnz) || mAnz < 1 || mAnz > 48)
      return { fehler: "Ausgleichszeitraum: Kalendermonate zwischen 1 und 48." };
    const ende = addDays(monateAddieren(stichtag, mAnz), -1);
    const tage = between(stichtag, ende) + 1;
    if (tage > KONTI_AUSGLEICH_TAGE_MAX)
      return { fehler: `Ausgleichszeitraum: höchstens ${KONTI_AUSGLEICH_TAGE_MAX} Tage.` };
    return { von: stichtag, bis: ende, tage };
  }
  if (jahr !== undefined) {
    if (!Number.isInteger(jahr) || jahr < 1970 || jahr > 2999)
      return { fehler: "Ausgleichszeitraum: Jahr zwischen 1970 und 2999 erwartet." };
    return { von: `${jahr}-01-01`, bis: `${jahr}-12-31`, tage: istSchaltjahr(jahr) ? 366 : 365 };
  }
  if (tageImJahr !== undefined) {
    if (!Number.isInteger(tageImJahr) || tageImJahr < 1 || tageImJahr > KONTI_AUSGLEICH_TAGE_MAX)
      return { fehler: `Ausgleichszeitraum: Tage zwischen 1 und ${KONTI_AUSGLEICH_TAGE_MAX}.` };
    return { von: null, bis: null, tage: tageImJahr };
  }
  return { fehler: "Ausgleichszeitraum in Monaten erfordert einen Stichtag (JJJJ-MM-TT)." };
}

/**
 * Summiert die realen DST-bereinigten Arbeitsstunden eines Modells über einen
 * echten Kalenderzeitraum `[von, bis]` (inklusive). Berücksichtigt Schaltjahre,
 * Monatsgrenzen, Jahreswechsel sowie Sommer-/Winterzeitumstellungen exakt einmal
 * je tatsächlichem Übergang.
 * @param {KontiModell} modell
 * @param {Dienstzeiten} dienstzeiten
 * @param {{ von: string, bis: string }} zeitraum
 */
export function kontiZeitraumStunden(modell, dienstzeiten, { von, bis }) {
  const zr = ausgleichsZeitraum({ von, bis });
  if (!zr || "fehler" in zr) return zr || { fehler: "Ausgleichszeitraum fehlt." };
  if (!modell || !Array.isArray(modell.tage) || !modell.tage.length)
    return { fehler: "Schichtmodell fehlt oder hat keine Tage." };
  const len = modell.tage.length;
  const da = (k) => (dienstzeiten && Object.prototype.hasOwnProperty.call(dienstzeiten, k) ? dienstzeiten[k] : null);
  let istStunden = 0;
  let ohneDstStunden = 0;
  let ruheUnter11 = 0;
  for (let i = 0; i < zr.tage; i++) {
    const tag = addDays(zr.von, i);
    const c = modell.tage[mod(i, len)];
    const x = !FREI(c) ? da(c) : null;
    if (!FREI(c) && !dienstzeitOk(x))
      return { fehler: `Dienstart „${String(c).slice(0, 12)}“ hat keine gültigen Zeiten (HH:MM) — Ausgleichszeitraum nicht bewertbar.` };
    if (x) {
      istStunden += dauerAm(tag, x);
      ohneDstStunden += dauer(x);
    }
    if (i + 1 < zr.tage) {
      const nx = modell.tage[mod(i + 1, len)];
      const y = !FREI(nx) ? da(nx) : null;
      if (x && dienstzeitOk(y) && ruhezeitStunden(tag, ruhezeitDienst(x), ruhezeitDienst(y)) < 11) ruheUnter11++;
    }
  }
  return {
    von: zr.von,
    bis: zr.bis,
    tage: zr.tage,
    istStunden: r2(istStunden),
    dstVersatzStunden: r2(istStunden - ohneDstStunden),
    ruheUnter11,
  };
}

/**
 * Kennzahlen eines Modells.
 * Optionales `{ stichtag: "JJJJ-MM-TT" }` aktiviert DST-genaue Dauer (`dauerAm`),
 * Nachtstunden (`nachtHAm`), Ruhezeit (`ruhezeitStunden`) und reale Wochentage
 * (`sonntagsarbeit`) über die Kalendertage des Zyklus.
 * @param {KontiModell} modell
 * @param {Dienstzeiten} dienstzeiten
 * @param {{ stichtag?: string }} [opt]
 */
export function kontiKennzahlen(modell, dienstzeiten, opt = {}) {
  const len = modell.tage.length;
  const dienste = modell.dienste && modell.dienste.length ? modell.dienste
    : [...new Set(modell.tage.filter((t) => !FREI(t)))];
  const da = (k) => (dienstzeiten && Object.prototype.hasOwnProperty.call(dienstzeiten, k) ? dienstzeiten[k] : null);
  const unbekannteDienste = [...new Set(modell.tage.filter((t) => !FREI(t) && !da(t)))];
  const werktag = (i) => modell.vollkonti || i % 7 < 5;          // Wochenende ohne Vollkonti ist Absicht
  const stichtag = opt && echtesIsoDatum(opt.stichtag) ? opt.stichtag : null;

  /** @type {Record<string, number>} */
  const luecken = Object.fromEntries(dienste.map((d) => [d, 0]));
  /** @type {Record<string, number>[]} */
  const proTag = [];
  for (let i = 0; i < len; i++) {
    const z = besetzungAm(modell, i);
    proTag.push(z);
    if (!werktag(i)) continue;
    for (const d of dienste) if (!z[d]) luecken[d]++;
  }

  let stunden = 0, anzahl = 0;
  for (let i = 0; i < len; i++) {
    const t = modell.tage[i];
    const x = !FREI(t) ? da(t) : null;
    if (x) {
      stunden += stichtag ? dauerAm(addDays(stichtag, i), x) : dauerH(x);
      anzahl++;
    }
  }

  const rang = Object.fromEntries(dienste.map((d, i) => [d, i]));
  let maxSerie = 0, serie = 0, maxNacht = 0, nserie = 0, ruheUnter11 = 0, einzel = 0, rueckwaerts = 0;
  for (let i = 0; i < len; i++) {
    const c = modell.tage[i], nx = modell.tage[(i + 1) % len], pv = modell.tage[mod(i - 1, len)];
    if (FREI(c)) { serie = 0; nserie = 0; continue; }
    serie++; maxSerie = Math.max(maxSerie, serie);
    const nStd = da(c) ? (stichtag ? nachtHAm(addDays(stichtag, i), da(c)) : nachtH(da(c))) : 0;
    if (da(c) && nStd >= 2) { nserie++; maxNacht = Math.max(maxNacht, nserie); } else nserie = 0;
    if (FREI(pv) && FREI(nx)) einzel++;
    if (!FREI(nx) && da(c) && da(nx)) {
      if (stichtag) {
        if (ruhezeitStunden(addDays(stichtag, i), ruhezeitDienst(da(c)), ruhezeitDienst(da(nx))) < 11) ruheUnter11++;
      } else {
        const z = zweiterAbschnittLage(da(c));
        let e = z ? z.bis : toMin(da(c).ende);
        if (!z && e <= toMin(da(c).start)) e += 1440;
        if ((1440 + toMin(da(nx).start) - e) / 60 < 11) ruheUnter11++;
      }
      if (rang[nx] !== undefined && rang[c] !== undefined && rang[nx] < rang[c]) rueckwaerts++;
    }
  }

  /** @type {Record<string, number>} */
  const mindestJeDienst = {};
  for (const d of dienste) {
    const werte = proTag.map((z, i) => (werktag(i) ? (z[d] || 0) : null)).filter((x) => x !== null);
    mindestJeDienst[d] = werte.length ? Math.min(...werte) : 0;
  }

  /* Sonntagsarbeit: mit Stichtag über reale Wochentage (inkl. Nachtdienste Sa → So);
     ohne Stichtag über sieben Zyklen, damit jeder Wochentag jede Stelle trifft. */
  let sonntagsarbeit = false;
  if (stichtag) {
    for (let i = 0; i < 7 * len && !sonntagsarbeit; i++) {
      const wt = dow(addDays(stichtag, i));
      const diensteAmTag = Object.keys(besetzungAm(modell, i));
      if (!diensteAmTag.length) continue;
      if (wt === 6) sonntagsarbeit = true;
      else if (wt === 5 && diensteAmTag.some((k) => {
        const x = da(k);
        if (!x) return false;
        const z = zweiterAbschnittLage(x);
        if (z && z.bis > 1440) return true;
        const s = toMin(x.start);
        let e = toMin(x.ende);
        if (e <= s) e += 1440;
        return e > 1440;
      })) sonntagsarbeit = true;
    }
  } else {
    for (let i = 6; i < 7 * len && !sonntagsarbeit; i += 7) sonntagsarbeit = Object.keys(besetzungAm(modell, i)).length > 0;
  }

  return { zyklus: len, wochenstunden: len ? r2(stunden / (len / 7)) : 0, dienste: anzahl,
    luecken: Object.values(luecken).reduce((a, b) => a + b, 0),
    maxSerie, maxNacht, ruheUnter11, einzel, rueckwaerts, mindestJeDienst, sonntagsarbeit, unbekannteDienste, proTag };
}

/**
 * Schlägt den Versatz vor, bei dem jeder Dienst an jedem Tag gleich oft
 * besetzt ist. Zuerst Zykluslänge / Gruppen, dann jeder andere Versatz.
 * @param {string[]} tage
 * @param {number} gruppen
 * @returns {{ versatzTage: number|null, gleichmaessig: boolean, besetzung?: Record<string, number>, grund?: string }}
 */
export function versatzVorschlag(tage, gruppen) {
  if (!Array.isArray(tage) || !tage.length || tage.length > KONTI_GRENZEN.zyklusMax
    || tage.some((t) => typeof t !== "string" || t.length > 12)) {
    return { versatzTage: null, gleichmaessig: false, grund: `Die Dienstfolge braucht 1 bis ${KONTI_GRENZEN.zyklusMax} gültige Tage.` };
  }
  if (!Number.isInteger(gruppen) || gruppen < 1 || gruppen > KONTI_GRENZEN.gruppenMax) {
    return { versatzTage: null, gleichmaessig: false, grund: `Die Zahl der Gruppen liegt zwischen 1 und ${KONTI_GRENZEN.gruppenMax}.` };
  }
  const len = tage.length;
  const dienste = [...new Set(tage.filter((t) => !FREI(t)))];
  if (!dienste.length) {
    return { versatzTage: null, gleichmaessig: false, grund: "Die Dienstfolge enthält keinen Dienst." };
  }
  const kandidaten = [];
  const teiler = len % gruppen === 0 ? (gruppen === 1 ? 0 : len / gruppen) : null;
  if (teiler !== null) kandidaten.push(teiler);
  for (let v = 1; v < len; v++) if (!kandidaten.includes(v)) kandidaten.push(v);
  for (const v of kandidaten) {
    const m = { tage, gruppen, versatzTage: v };
    const erster = besetzungAm(m, 0);
    let gleich = dienste.every((d) => (erster[d] || 0) > 0);
    for (let i = 1; i < len && gleich; i++) {
      const z = besetzungAm(m, i);
      gleich = dienste.every((d) => (z[d] || 0) === (erster[d] || 0));
    }
    if (gleich) return { versatzTage: v, gleichmaessig: true, besetzung: erster };
  }
  return { versatzTage: teiler, gleichmaessig: false,
    grund: `Mit ${gruppen} Gruppen und ${len} Tagen Folge gibt es keinen Versatz, der jeden Dienst täglich gleich besetzt.` };
}

/**
 * Die Schichtfolge je Gruppe über `anzahlTage` Tage.
 * @param {{ tage: string[], gruppen: number, versatzTage: number }} modell
 * @param {number} anzahlTage
 * @returns {string[][]}
 */
export function kontiSchichtfolge(modell, anzahlTage) {
  if (pruefeKontiModell(modell) !== null || !Number.isInteger(anzahlTage) || anzahlTage < 1 || anzahlTage > KONTI_AUSGLEICH_TAGE_MAX) {
    return [];
  }
  const len = modell.tage.length;
  const zeilen = [];
  for (let g = 0; g < modell.gruppen; g++) {
    const z = [];
    for (let i = 0; i < anzahlTage; i++) z.push(modell.tage[mod(i - g * modell.versatzTage, len)]);
    zeilen.push(z);
  }
  return zeilen;
}

/**
 * Wochenarbeitszeit des Modells gegen die Sollzeit (K2 c). Freischichten
 * werden nur vorgeschlagen (abgerundet), nie eingetragen.
 * Optionales `{ von, bis }`, `{ stichtag, monate }`, `{ jahr }` oder `{ tageImJahr }`
 * rechnet über den echten Ausgleichszeitraum (Schaltjahre, Monatsgrenzen,
 * Jahreswechsel statt starrer 52 Wochen = 364 Tage). Mit `{ modell, dienstzeiten }`
 * und konkreten Kalenderdaten erfolgt die DST-genaue Tag-für-Tag-Summierung.
 * Ohne Option bleibt die bisherige 52-Wochen-Darstellung.
 * @param {{ wochenstunden: number }} kennzahlen
 * @param {number|null} sollWochenstunden
 * @param {number} stundenJeFreischicht
 * @param {{ von?: string, bis?: string, stichtag?: string, monate?: number, jahr?: number, tageImJahr?: number, modell?: KontiModell, dienstzeiten?: Dienstzeiten }} [opt]
 */
export function jahresabgleich(kennzahlen, sollWochenstunden, stundenJeFreischicht, opt = {}) {
  if (!Number.isFinite(sollWochenstunden) || !(sollWochenstunden > 0))
    return { offen: true, text: "Sollzeit nicht hinterlegt — ohne sie lässt sich die Jahresarbeitszeit nicht abgleichen.", eingetragen: false };
  if (!kennzahlen || typeof kennzahlen !== "object"
    || typeof kennzahlen.wochenstunden !== "number"
    || !Number.isFinite(kennzahlen.wochenstunden)
    || kennzahlen.wochenstunden < 0)
    return { offen: true, text: "Wochenstunden des Modells nicht bewertbar — ohne gültige Kennzahl lässt sich die Jahresarbeitszeit nicht abgleichen.", eingetragen: false };
  const zrRoh = ausgleichsZeitraum(opt);
  if (zrRoh && "fehler" in zrRoh)
    return { offen: true, text: zrRoh.fehler, eingetragen: false };
  const zr = zrRoh && !("fehler" in zrRoh) ? zrRoh : null;
  const wochenFaktor = zr ? zr.tage / 7 : 52;
  let differenzJahr;
  let dstVersatzStunden;
  if (zr && zr.von && zr.bis && opt && opt.modell && Array.isArray(opt.modell.tage) && opt.modell.tage.length && opt.dienstzeiten) {
    const exakt = kontiZeitraumStunden(opt.modell, opt.dienstzeiten, { von: zr.von, bis: zr.bis });
    if ("fehler" in exakt) return { offen: true, text: exakt.fehler, eingetragen: false };
    if ("istStunden" in exakt) {
      differenzJahr = r2(exakt.istStunden - sollWochenstunden * wochenFaktor);
      dstVersatzStunden = exakt.dstVersatzStunden;
    } else {
      differenzJahr = r2((kennzahlen.wochenstunden - sollWochenstunden) * wochenFaktor);
    }
  } else {
    differenzJahr = r2((kennzahlen.wochenstunden - sollWochenstunden) * wochenFaktor);
  }
  const freischichtenVorschlag = differenzJahr > 0 && Number.isFinite(stundenJeFreischicht) && stundenJeFreischicht > 0
    ? Math.floor(differenzJahr / stundenJeFreischicht + 1e-9) : 0;
  return {
    offen: false,
    differenzJahr,
    freischichtenVorschlag,
    eingetragen: false,
    ...(zr ? { tageImJahr: zr.tage } : {}),
    ...(zr && zr.von && zr.bis ? { von: zr.von, bis: zr.bis } : {}),
    ...(dstVersatzStunden !== undefined ? { dstVersatzStunden } : {}),
  };
}

/**
 * Hinweistexte zum Modell (K1 a, K3 a). Keine Stufe, kein Befund.
 * @param {ReturnType<typeof kontiKennzahlen>} k
 * @param {KontiModell} modell
 * @returns {{ kennung: string, text: string }[]}
 */
export function kontiHinweise(k, modell) {
  const aus = [];
  if (k.maxSerie > KONTI_RICHTWERTE.serie)
    aus.push({ kennung: "serie", text: `${k.maxSerie} Dienste am Stück. Als ungeprüfter Richtwert gelten höchstens ${KONTI_RICHTWERTE.serie} (Richtwert, kein Gesetz, Quelle nicht geprüft).` });
  if (k.maxNacht > KONTI_RICHTWERTE.nachtserie)
    aus.push({ kennung: "nachtserie", text: `${k.maxNacht} Nachtdienste am Stück. Als ungeprüfter Richtwert gelten höchstens ${KONTI_RICHTWERTE.nachtserie} (kein Gesetz; § 6 Abs. 1 ArbZG verweist auf gesicherte arbeitswissenschaftliche Erkenntnisse und nennt keine Zahl).` });
  if (k.rueckwaerts > 0)
    aus.push({ kennung: "rueckwaerts", text: `${k.rueckwaerts} Wechsel gegen die Reihenfolge Früh – Spät – Nacht. Vorwärts wechselnde Folgen gelten als verträglicher.` });
  if (k.ruheUnter11 > 0)
    aus.push({ kennung: "ruhezeit", text: `${k.ruheUnter11} Wechsel mit weniger als elf Stunden Ruhe (§ 5 ArbZG). Die Planprüfung meldet das bei der Einteilung.` });
  if (k.luecken > 0)
    aus.push({ kennung: "luecken", text: `${k.luecken} Dienst-Tage ohne Gruppe im Zyklus. Prüfe Gruppenzahl und Versatz.` });
  if (k.unbekannteDienste.length)
    aus.push({ kennung: "unbekannt", text: `Dienstarten ohne Zeiten: ${k.unbekannteDienste.join(", ")} — Stunden und Ruhezeit dazu sind nicht bewertbar.` });
  if (k.sonntagsarbeit || modell.vollkonti)
    aus.push({ kennung: "sonntag", text: "Das Modell plant Arbeit an Sonn- und Feiertagen. Das kann eine Ausnahme oder Bewilligung nach dem Arbeitszeitgesetz (§§ 9 bis 13 ArbZG) und Ersatzruhetage erfordern; die Voraussetzungen sind im Einzelfall zu prüfen. Dieser Hinweis sagt nichts über die Zulässigkeit." });
  return aus;
}
