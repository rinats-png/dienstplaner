/* ==========================================================================
   INTELLIGENCE — FAKTEN, VERGLEICH & ERKLÄRUNG FÜR F8 (Schichtmodell-Analyse)

   Schließt Spezifikationslücke S1 (54-F8: Schichtmodell-Vergleich und -Erklärung).
   Die Zahlen rechnet lib/schichtmodell-analyse.mjs ohne Modell. Ein Modelltext
   bekommt ausschließlich Summen: keine Person, kein Name, keine Einheit, kein
   Fremdtext. Nur im Tarif >= Enterprise und nur für die Leitung bei offenem
   BE-02-Gate und freigegebener Betriebssteuerung (`F8`).
   Ohne offenes Gate arbeitet der deterministische Kern unverändert (0 Netz).
   ========================================================================== */
import { schichtmodellAnalyse, f8ImTarif, F8_ROLLEN, HINWEIS_SCHICHTMODELL } from "../../schichtmodell-analyse.mjs";
import { mitTagesdatum } from "../../engine/zeit.mjs";
import { betriebSicht } from "../../sicht.mjs";
import { kiBetriebsEntscheidung } from "../../ki-steuerung.mjs";
import { funktionEintrag, rolleDarf } from "../positivliste.mjs";
import { sperrlisteBilden, textPruefen, bekannteAliasPlatzhalterEntfernen } from "../leckpruefung.mjs";
import { ausgabeZahlenInMenge } from "./personalansatz-fakten.mjs";

export const F8_ERKLAERUNG_NICHT_VERFUEGBAR = "Eine ausformulierte Schichtmodell-Erklärung ist derzeit nicht verfügbar. Es gelten die berechneten Kennzahlen und Zustände.";

const F8_GEMINI_TEXT_MAX = 4000;
const ZEIT_HHMM = /^(?:[01]\d|2[0-3]):[0-5]\d$/;
const VERGLEICH_EBENEN = Object.freeze(["legalitaet", "machbarkeit", "robustheit", "wechselbelastung"]);
const FREMD = (s) => s.demo === true || s.nurSicherung === true || s.intelligence === true || s.platzhalter === true || s.support === true;
const ebeneAn = (lies) => { try { return typeof lies === "function" && lies() === "an"; } catch { return false; } };
const zweiEbenenAn = (sch) => !!sch && ebeneAn(sch.prozess) && ebeneAn(sch.laufzeit);
const runden1 = (x) => Math.round(x * 10) / 10;
const minuten = (z) => { const [h, mi] = z.split(":").map(Number); return h * 60 + mi; };

function dienstartZeitenUndDauern(dienstarten, zielZahlen) {
  /** @type {string[]} */
  const zeiten = [];
  if (!Array.isArray(dienstarten)) return zeiten;
  for (const da of dienstarten) {
    if (!da || typeof da !== "object") continue;
    const s = typeof da.start === "string" && ZEIT_HHMM.test(da.start) ? da.start : null;
    const e = typeof da.ende === "string" && ZEIT_HHMM.test(da.ende) ? da.ende : null;
    if (s && !zeiten.includes(s)) zeiten.push(s);
    if (e && !zeiten.includes(e)) zeiten.push(e);
    if (s && e) {
      let d = minuten(e) - minuten(s);
      if (d <= 0) d += 1440;
      if (Number.isFinite(d)) zielZahlen.add(d);
    }
  }
  return zeiten;
}

/** Sammelt alle endlichen Kennzahlen aus Analyse- und optionalen Vergleichsebenen (für P-10/Zahlenabgleich). */
function zahlenAusEbenen(ebenen, ziel) {
  if (!ebenen || typeof ebenen !== "object") return;
  for (const ebene of Object.values(ebenen)) {
    if (!ebene || typeof ebene !== "object" || Array.isArray(ebene)) continue;
    for (const v of Object.values(ebene)) {
      if (typeof v === "number" && Number.isFinite(v)) {
        ziel.add(Object.is(v, -0) ? 0 : v);
      } else if (v && typeof v === "object" && !Array.isArray(v)) {
        for (const teil of [v.basis, v.variante, v.differenz]) {
          if (typeof teil === "number" && Number.isFinite(teil)) ziel.add(Object.is(teil, -0) ? 0 : teil);
        }
      }
    }
  }
}

function dispatcherBereit(d) {
  if (!d || typeof d.ausfuehren !== "function" || typeof d.status !== "function") return false;
  try { return d.status()?.bereit === true; } catch { return false; }
}

function ebeneDifferenz(basisWerte, varianteWerte) {
  if (!basisWerte || !varianteWerte || typeof basisWerte !== "object" || typeof varianteWerte !== "object") return null;
  const schluessel = [...new Set([...Object.keys(basisWerte), ...Object.keys(varianteWerte)])];
  /** @type {Record<string, { basis: number|null, variante: number|null, differenz: number|null }>} */
  const erg = {};
  for (const k of schluessel) {
    const a = typeof basisWerte[k] === "number" && Number.isFinite(basisWerte[k]) ? basisWerte[k] : null;
    const b = typeof varianteWerte[k] === "number" && Number.isFinite(varianteWerte[k]) ? varianteWerte[k] : null;
    erg[k] = { basis: a, variante: b, differenz: a !== null && b !== null ? runden1(b - a) : null };
  }
  return erg;
}

/**
 * Rechnet unpersönliche F8-Schichtmodell-Kennzahlen geprüft: gibt `null` ohne Tarif
 * oder bei ungültiger Eingabe/Analyse zurück (fail closed für P-10-Gegenrechnung).
 * @param {any} sicht @param {string} tag
 * @returns {Array<{ feld: string, ref: string, wert: number }> | null}
 */
export function schichtmodellKennzahlenGeprueft(sicht, tag) {
  if (!sicht || typeof sicht !== "object" || typeof tag !== "string" || !f8ImTarif(sicht, tag)) return null;
  const r = /** @type {any} */ (mitTagesdatum(tag, () => schichtmodellAnalyse(sicht, { stichtag: tag })));
  if (!r || r.ok !== true || !r.ebenen || typeof r.ebenen !== "object") return null;
  return Object.entries(r.ebenen).flatMap(([ebene, werte]) => Object.entries(werte || {})
    .filter(([, wert]) => typeof wert === "number" && Number.isFinite(wert))
    .map(([id, wert]) => ({ feld: "kennzahl.wert", ref: `${ebene}.${id}`, wert })));
}

const TAG_ISO = /^\d{4}-\d{2}-\d{2}$/;
const istIsoDatum = (s) => typeof s === "string" && TAG_ISO.test(s)
  && !Number.isNaN(Date.parse(`${s}T00:00:00Z`))
  && new Date(`${s}T00:00:00Z`).toISOString().slice(0, 10) === s;

/**
 * Faktenquelle des Gateways (WP-I12-Schnittstelle). Die Sicht ist die Rollensicht des Faktenpakets;
 * ein angegebener Stichtag (`zeitraum.von`) hat Vorrang vor `heute()`.
 * @param {() => string} heute JJJJ-MM-TT
 */
export const schichtmodellFaktenquelle = (heute) => ({ funktion, sicht, zeitraum } = /** @type {any} */ ({})) => {
  if (funktion !== "F8") return [];
  const fallback = typeof heute === "function" ? heute() : heute;
  const stichtag = zeitraum && typeof zeitraum === "object" && !Array.isArray(zeitraum) && istIsoDatum(zeitraum.von)
    ? zeitraum.von
    : fallback;
  return schichtmodellKennzahlenGeprueft(sicht, stichtag) || [];
};

/**
 * Deterministischer, wertungsfreier Vergleich zweier Schichtmodelle (S1 für 54-F8).
 * Respektiert Kleingruppen-Schutz: ist eine Personalebene in einem der Modelle
 * verdeckt (`null`), wird die Vergleichsebene vollständig `null`.
 * @param {any} modellBasis
 * @param {any} modellVariante
 * @param {{ stichtag: string }} opt
 */
export function schichtmodellVergleich(modellBasis, modellVariante, { stichtag }) {
  const a = mitTagesdatum(stichtag, () => schichtmodellAnalyse(modellBasis, { stichtag }));
  if (!a || !a.ok) return { ok: false, seite: "basis", grund: (a && a.grund) || "kein-zyklus" };
  const b = mitTagesdatum(stichtag, () => schichtmodellAnalyse(modellVariante, { stichtag }));
  if (!b || !b.ok) return { ok: false, seite: "variante", grund: (b && b.grund) || "kein-zyklus" };

  /** @type {Record<string, any>} */
  const ebenen = {};
  for (const ebene of VERGLEICH_EBENEN) {
    ebenen[ebene] = ebeneDifferenz(a.ebenen[ebene], b.ebenen[ebene]);
  }
  const basisZ = new Set(a.zustaende);
  const varianteZ = new Set(b.zustaende);
  const hinzu = b.zustaende.filter((z) => !basisZ.has(z));
  const entfallen = a.zustaende.filter((z) => !varianteZ.has(z));

  const saetze = [];
  const leg = ebenen.legalitaet;
  if (leg) {
    saetze.push(`Legalität (Differenz Variante minus Basis): Ruhezeitverletzungen ${leg.ruhezeitVerletzungen.differenz ?? 0}, Wochenstunden ${String(leg.wochenstunden.differenz ?? 0).replace(".", ",")}.`);
  }
  if (!ebenen.machbarkeit || !ebenen.robustheit) {
    saetze.push("Machbarkeit und Robustheit im Vergleich: nicht ausgewiesen, weil mindestens eine Gruppe unter der Mindestgröße liegt.");
  } else {
    const dg = ebenen.machbarkeit.deckungsgrad.differenz;
    const ud = ebenen.machbarkeit.unterdeckteDienste.differenz;
    saetze.push(`Machbarkeit (Differenz Variante minus Basis): Deckungsgrad ${dg === null ? "nicht verfügbar" : `${String(dg).replace(".", ",")} Prozentpunkte`}, unterdeckte Dienste ${ud === null ? "nicht verfügbar" : ud}.`);
  }
  if (ebenen.wechselbelastung) {
    const wb = ebenen.wechselbelastung;
    saetze.push(`Wechselbelastung (Differenz Variante minus Basis): Nachtserie ${wb.nachtserie.differenz ?? 0}, Rückwärtswechsel ${wb.rueckwaertswechsel.differenz ?? 0}.`);
  }
  if (hinzu.length) saetze.push(`Neu auftretende Zustände: ${hinzu.join(", ")}.`);
  if (entfallen.length) saetze.push(`Entfallende Zustände: ${entfallen.join(", ")}.`);

  return {
    ok: true,
    stichtag,
    basis: { zyklusTage: a.zyklusTage, betrachteteTage: a.betrachteteTage, zustaende: a.zustaende },
    variante: { zyklusTage: b.zyklusTage, betrachteteTage: b.betrachteteTage, zustaende: b.zustaende },
    zustaende: { basis: a.zustaende, variante: b.zustaende, hinzu, entfallen },
    ebenen,
    saetze,
    hinweis: HINWEIS_SCHICHTMODELL,
  };
}

/**
 * F8 Schichtmodell-Erklärung (inkl. optionalem Vergleich) mit optionaler Gemini-Dispatcher-Verdrahtung.
 * Fail-closed bei fehlender Berechtigung, Tarif < Enterprise, fehlendem Betriebs-Opt-in oder geschlossenem Gate.
 * @param {{
 *   sitzung: any,
 *   m: any,
 *   stichtag: string,
 *   vergleichsModell?: any,
 *   dispatcher?: { status: () => { bereit: boolean }, ausfuehren: (e: any) => Promise<any> } | null,
 *   schalter?: { prozess: () => unknown, laufzeit: () => unknown },
 *   funktionenFreigegeben?: Iterable<string>,
 * }} o
 */
export async function schichtmodellErklaeren(o = /** @type {any} */ ({})) {
  const { sitzung, m, stichtag, vergleichsModell, dispatcher, schalter, funktionenFreigegeben } = o;
  if (!sitzung || typeof sitzung !== "object" || FREMD(sitzung)
    || !F8_ROLLEN.includes(sitzung.rolle) || !rolleDarf(funktionEintrag("F8"), sitzung.rolle)) {
    return { ok: false, grund: "keine-berechtigung" };
  }
  if (!m || !f8ImTarif(m, stichtag)) return { ok: false, grund: "tarif" };
  if (kiBetriebsEntscheidung(m.einstellungen, "F8") !== "OK") return { ok: false, grund: "nicht-freigegeben" };
  if (funktionenFreigegeben !== undefined && !new Set(funktionenFreigegeben).has("F8")) {
    return { ok: false, grund: "nicht-freigegeben" };
  }

  const sichtBasis = betriebSicht(m, sitzung);
  const analyse = mitTagesdatum(stichtag, () => schichtmodellAnalyse(sichtBasis, { stichtag }));
  if (!analyse || !analyse.ok) return analyse || { ok: false, grund: "kein-zyklus" };

  let vergleich = null;
  if (vergleichsModell !== undefined && vergleichsModell !== null) {
    vergleich = schichtmodellVergleich(sichtBasis, betriebSicht(vergleichsModell, sitzung), { stichtag });
  }

  const saetze = [...analyse.bewertung, ...(vergleich && vergleich.ok ? vergleich.saetze : [])];
  let erklaerung = {
    verfuegbar: false,
    quelle: "berechnet",
    text: F8_ERKLAERUNG_NICHT_VERFUEGBAR,
    saetze,
  };

  const schalterOk = schalter === undefined || zweiEbenenAn(schalter);
  if (schalterOk && dispatcherBereit(dispatcher)) {
    try {
      const erg = await dispatcher.ausfuehren({
        funktion: "F8",
        sitzung,
        anfrage: { funktion: "F8", eingabe: { zeitraum: { von: stichtag, bis: stichtag } } },
        deterministischerRueckfall: () => null,
      });
      if (erg && erg.ok === true && erg.modus === "gemini_gateway" && erg.ergebnis) {
        const g = erg.ergebnis;
        const t = g.status === "fertig" && g.ergebnis && typeof g.ergebnis.text === "string" ? g.ergebnis.text.trim() : "";
        const k = g.kennzeichnung;
        if (t && [...t].length <= F8_GEMINI_TEXT_MAX && k && k.kiGestuetzt === true && k.entwurf === true && k.veroeffentlicht === false) {
          /** @type {Set<number>} */
          const erlaubteZahlen = new Set();
          zahlenAusEbenen(analyse.ebenen, erlaubteZahlen);
          if (vergleich && vergleich.ok) zahlenAusEbenen(vergleich.ebenen, erlaubteZahlen);
          const erlaubteZeiten = dienstartZeitenUndDauern(sichtBasis.dienstarten, erlaubteZahlen);
          const sperrliste = sperrlisteBilden(m, typeof sitzung.bestand === "string" ? { raum: sitzung.bestand } : {});
          const pruefText = bekannteAliasPlatzhalterEntfernen(t, {
            dienstarten: sichtBasis.dienstarten,
            einheiten: sichtBasis.einheiten,
          });
          if (!/[{}]/.test(pruefText)
            && ausgabeZahlenInMenge({ text: pruefText }, erlaubteZahlen, { erlaubteDaten: [stichtag], erlaubteZeiten })
            && textPruefen(t, sperrliste).ok) {
            erklaerung = {
              verfuegbar: true,
              quelle: "gemini",
              text: t,
              kennzeichnung: { kiGestuetzt: true, entwurf: true, veroeffentlicht: false, geprueft: k.geprueft === true },
              saetze,
            };
          }
        }
      }
    } catch {
      /* deterministischer Rückfall ohne Fehlertext */
    }
  }

  return {
    ok: true,
    funktion: "F8",
    stichtag,
    analyse,
    ...(vergleich ? { vergleich } : {}),
    erklaerung,
    hinweis: HINWEIS_SCHICHTMODELL,
  };
}
