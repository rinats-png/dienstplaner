/* ==========================================================================
   LÖSCHLAUF: WÜRDE DIE SCHREIBKETTE DIE BESTÄTIGUNG ABWEISEN? (W149, W151)

   Ausgelagert aus lib/loeschlauf.mjs, damit auch die Oberfläche (Weg ohne Teilweg, src/app/aktionen/ausgaben.js)
   dieselbe Prüfung nutzt: ohne node:crypto, browsertauglich. Nur geprüft, nichts geändert.
   ========================================================================== */
import { STANDORT_FELDER } from "./aufbewahrung.mjs";
import { stempelWiderspruch, selbstErfassungWiderspruch } from "./stempelintegritaet.mjs";
import { abschlussWiderspruch } from "./monatsabschluss.mjs";

/** Stabiles JSON (sortierte Schlüssel), nur zum Vergleich. */
function stabil(x) {
  if (x === undefined || x === null || typeof x !== "object") return JSON.stringify(x ?? null);
  if (Array.isArray(x)) return `[${x.map(stabil).join(",")}]`;
  return `{${Object.keys(x).filter((k) => x[k] !== undefined).sort().map((k) => `${JSON.stringify(k)}:${stabil(x[k])}`).join(",")}}`;
}

const objekt = (x) => !!x && typeof x === "object" && !Array.isArray(x);
const datumDe = (iso) => (/^\d{4}-\d{2}-\d{2}$/.test(String(iso)) ? `${iso.slice(8, 10)}.${iso.slice(5, 7)}.${iso.slice(0, 4)}` : String(iso));

/**
 * W149: Welche Stempel des geräumten Betriebs würde die Schreibkette abweisen? Dieselbe Stempelprüfung wie die
 * Ausführung (daten.mjs: stempelWiderspruch mit loeschlauf und vollSicht, der Rumpf aus dem eben gelesenen Stand,
 * also jeder Monat unverändert), je Stempel einzeln, damit alle gesperrten gezählt werden und nicht nur der erste.
 * Nur Stempel, die das Räumen verändert. Nur gezählt, nichts geändert.
 * @param {any} m eigener Betrieb (Sicht der Leitung) @param {any} geraeumt derselbe Betrieb nach raeumen @param {string} heute
 * @returns {{ schluessel: string, grund: string, nurStandort: boolean }[]}
 */
export function loeschlaufGesperrt(m, geraeumt, heute) {
  const altS = objekt(m && m.einstempeln) ? m.einstempeln : {};
  const neuS = objekt(geraeumt && geraeumt.einstempeln) ? geraeumt.einstempeln : {};
  const aus = [];
  for (const k of Object.keys(altS)) {
    const neu = Object.prototype.hasOwnProperty.call(neuS, k) ? neuS[k] : undefined;
    if (neu === altS[k] || stabil(neu) === stabil(altS[k])) continue;
    const monat = String(k).split("|")[1]?.slice(0, 7) || "";
    const w = stempelWiderspruch({ id: m.id, aufbewahrung: m.aufbewahrung, einstempeln: { [k]: altS[k] } },
      { einstempeln: neu === undefined ? {} : { [k]: neu } },
      { loeschlauf: true, vollSicht: true, heute, unveraendert: new Set([`${m.id}::${monat}`]) });
    if (w) aus.push({ schluessel: k, grund: w.grund, nurStandort: objekt(neu) && stabil(ohneStandortFelder(altS[k])) === stabil(ohneStandortFelder(neu)) });
  }
  return aus;
}
/** Ein Stempel ohne Standort-Ergebnisse (oben und am zweiten Stempelpaar), nur zum Vergleich. */
function ohneStandortFelder(e) {
  if (!objekt(e)) return e;
  const rest = { ...e };
  for (const f of STANDORT_FELDER) delete rest[f];
  if (objekt(rest.abschnitt2)) { rest.abschnitt2 = { ...rest.abschnitt2 }; for (const f of STANDORT_FELDER) delete rest.abschnitt2[f]; }
  return rest;
}

/**
 * W151 (Opus zu W149): Die übrigen Absagen der Schreibkette nach der Stempelprüfung, in derselben Reihenfolge und mit
 * denselben Eingaben wie die Ausführung (daten.mjs, PUT-Kette): gespeicherter Betrieb (roh) gegen den Rumpf der
 * Bestätigung. 1. eigene Ist-Zeit (selbstErfassungWiderspruch mit `eigen`), 2. Ist-Zeit einer entscheidenden Person bei
 * zu neuer Sitzung (`entscheidend`, `entscheidetAlt`; nur mit Person, `entscheidend` dann gesetzt), 3. abgeschlossener
 * Monat (abschlussWiderspruch mit Löschlauf und voller Sicht). Nur geprüft, nichts geändert.
 * @param {any} roh gespeicherter Betrieb @param {any} neu Betrieb im Rumpf der Bestätigung @param {string} heute
 * @param {{ eigen?: (pid: string) => boolean, entscheidend?: ((pid: string) => boolean) | null, entscheidetAlt?: boolean }} o
 * @returns {{ code: string, grund: string, schluessel: string|null } | null}
 */
export function loeschlaufKettenSperre(roh, neu, heute, o = {}) {
  if (!objekt(roh) || !objekt(neu)) return null;
  if (typeof o.eigen === "function") {
    const ws = selbstErfassungWiderspruch(roh, neu, o.eigen, { heute });
    if (ws) return { code: "SELBSTKORREKTUR", grund: `Ist-Zeit in eigener Sache (${ws.schluessel}): ${ws.grund}`, schluessel: ws.schluessel };
    if (typeof o.entscheidend === "function") {
      const wn = selbstErfassungWiderspruch(roh, neu, o.entscheidend, { heute });
      if (wn && o.entscheidetAlt !== true)
        return { code: "ENTSCHEIDENDE_NEU", grund: `Ist-Zeit einer entscheidenden Person (${wn.schluessel}): die Sitzung ist dafür zu neu.`, schluessel: wn.schluessel };
    }
  }
  const wa = abschlussWiderspruch(roh, neu, { loeschlauf: true, vollSicht: true, heute });
  if (wa) return { code: "MONAT_ABGESCHLOSSEN", grund: wa.grund, schluessel: wa.schluessel || null };
  return null;
}

/** W151: Bericht und Warnung, wenn eine der übrigen Absagen der Schreibkette greifen würde. */
function kettenText(sperre, bericht) {
  return {
    bericht: `Nicht ausführbar: Das Löschen würde abgewiesen (${sperre.code}). Eine Bestätigung wird abgewiesen, es wird `
      + `nichts gelöscht. Nach den Fristen fällig: ${bericht}`,
    warnung: `Gesperrt: ${sperre.grund} Bitte den Betreiber verständigen; bis dahin bleibt alles unverändert.`,
  };
}

/** W149: Bericht und Warnung einer Vorschau, deren Bestätigung abgewiesen würde. */
function gesperrtText(gesperrt, bericht, plan) {
  const n = gesperrt.length;
  const standort = gesperrt.filter((g) => g.nurStandort).length;
  const stempel = (x) => `${x} Stempel`;                              // Nominativ und Akkusativ
  const anStempeln = (x) => `${x} Stempel${x === 1 ? "" : "n"}`;      // Dativ
  const teile = [];
  if (standort) teile.push(`Standort-Ergebnisse an ${anStempeln(standort)} vor dem ${datumDe(plan.stichtage.standort)}`);
  if (n - standort) teile.push(`${stempel(n - standort)}: ${gesperrt.find((g) => !g.nurStandort).grund}`);
  return {
    bericht: `Nicht ausführbar: Das Löschen würde ${stempel(n)} verändern, und Stempel sind Belege. Eine Bestätigung wird `
      + `abgewiesen, es wird nichts gelöscht. Nach den Fristen fällig: ${bericht}`,
    warnung: `Gesperrt (Stempel-Unveränderlichkeit): ${teile.join("; ")}. Bitte den Betreiber verständigen; bis dahin bleibt alles unverändert.`,
  };
}

/**
 * W151: Bericht und Warnung, wenn die Bestätigung abgewiesen würde — erst die Stempelprüfung (W149), dann die übrigen
 * Absagen der Schreibkette (wenn `kette.roh` gegeben). null: ausführbar.
 * @param {any} m Betrieb (Sicht) @param {any} geraeumt derselbe nach raeumen @param {string} heute
 * @param {{ stichtage: { standort: string } }} plan @param {string} bericht Bericht der Vorschau
 * @param {{ roh?: any, eigen?: (pid: string) => boolean, entscheidend?: ((pid: string) => boolean) | null, entscheidetAlt?: boolean }} [kette]
 * @returns {{ bericht: string, warnung: string, gesperrt: number } | null}
 */
export function loeschlaufSperre(m, geraeumt, heute, plan, bericht, kette = {}) {
  const gesperrt = loeschlaufGesperrt(m, geraeumt, heute);
  if (gesperrt.length) return { ...gesperrtText(gesperrt, bericht, plan), gesperrt: gesperrt.length };
  const sperre = kette && kette.roh ? loeschlaufKettenSperre(kette.roh, geraeumt, heute, kette) : null;
  if (sperre) return { ...kettenText(sperre, bericht), gesperrt: 1 };
  return null;
}
