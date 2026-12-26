/* ==========================================================================
   LÖSCHLAUF: WÜRDE DIE SCHREIBKETTE DIE BESTÄTIGUNG ABWEISEN? (W149, W151)

   Ausgelagert aus lib/loeschlauf.mjs, damit auch die Oberfläche (Weg ohne Teilweg, src/app/aktionen/ausgaben.js)
   dieselbe Prüfung nutzt: ohne node:crypto, browsertauglich. Nur geprüft, nichts geändert.
   ========================================================================== */
import { STANDORT_FELDER, berichtstext, raeumen, vorschau } from "./aufbewahrung.mjs";
import { stempelWiderspruch, selbstErfassungWiderspruch } from "./stempelintegritaet.mjs";
import { abschlussWiderspruch, IST_FELDER } from "./monatsabschluss.mjs";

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
 * @param {{ stichtage: { standort: string }, personen?: Array<any> }} plan Berichtsgrundlage der Vorschau
 * @param {string | undefined | null} bericht Bericht der Vorschau (fehlt er oder ist `kette.faellig === true`, wird er aus `plan` mit `{ faellig: true }` erzeugt)
 * @param {{ roh?: any, eigen?: (pid: string) => boolean, entscheidend?: ((pid: string) => boolean) | null, entscheidetAlt?: boolean, faellig?: boolean }} [kette]
 * @returns {{ bericht: string, warnung: string, gesperrt: number } | null}
 */
export function loeschlaufSperre(m, geraeumt, heute, plan, bericht, kette = {}) {
  /* S3: Ein ausdrücklich übergebener `bericht` wird nicht still verworfen; nur wenn er fehlt oder `kette.faellig === true`
     gesetzt ist, wird ein vollständiger Vorschau-Plan als fällig („zu entfernen“) formuliert. */
  const nutzeFaellig = !bericht || (kette && kette.faellig === true);
  const faelligBericht = nutzeFaellig && plan && Array.isArray(plan.personen)
    ? berichtstext(/** @type {any} */ (plan), { faellig: true })
    : bericht;
  const gesperrt = loeschlaufGesperrt(m, geraeumt, heute);
  if (gesperrt.length) return { ...gesperrtText(gesperrt, faelligBericht, plan), gesperrt: gesperrt.length };
  const sperre = kette && kette.roh ? loeschlaufKettenSperre(kette.roh, geraeumt, heute, kette) : null;
  if (sperre) return { ...kettenText(sperre, faelligBericht), gesperrt: 1 };
  return null;
}

/* ==========================================================================
   F23 (c), W179: TEILAUSFÜHRUNG — eine gesperrte Kategorie hält den übrigen Löschlauf nicht auf
   (docs/acc45/F23-LOESCHWEG.md Abschnitt 4; nur mit CENTRIC_LOESCHWEG_KONTROLLIERT, der Aufrufer entscheidet)

   Statt alles oder nichts: Würde die Schreibkette den Rumpf abweisen, wird die auslösende Kategorie bestimmt, in die
   Sperrmenge von `raeumen` (aufbewahrung.mjs, `gesperrt`) genommen und neu gerechnet, bis die Kette nichts mehr abweist.
   Zuordenbar sind genau zwei Fälle:
     standort  Stempel, deren einzige Änderung das Entfernen von Standort-Ergebnissen ist (Stempel-Unveränderlichkeit).
     stamm     abgeschlossener Monat, in dem sich nur die Personalangaben `nm` des eingefrorenen Ist ändern (Anonymisierung).
   Alles andere (andere Stempeländerung, eigene Ist-Zeit, entscheidende Person, anderes Feld im abgeschlossenen Monat)
   ist nicht zuordenbar: dann bleibt es bei der bisherigen Absage, nichts wird gelöscht (fail-closed).
   Die Meldung nennt Kategorie, Code, Anzahl und Monat — keinen Schlüssel „Person|Tag“, keinen Wert.
   Rein, ohne Uhr; nur gerechnet, nichts geändert.
   ========================================================================== */

/** Kategorien, die die Teilausführung sperren kann, in fester Reihenfolge. */
export const TEIL_KATEGORIEN = Object.freeze(["standort", "stamm"]);

/** Nur die Personalangaben `nm` unterscheiden zwei Einträge des eingefrorenen Ist? */
function nurNm(a, n) {
  if (!objekt(a) || !objekt(n)) return false;
  const ohne = (x) => { const r = { ...x }; delete r.nm; return r; };
  return stabil(ohne(a)) === stabil(ohne(n));
}

/**
 * Welche Kategorie löst die Absage „abgeschlossener Monat“ an diesem Schlüssel aus? null: nicht zuordenbar.
 * @param {any} roh gespeicherter Betrieb @param {any} neu Betrieb nach raeumen @param {string} k Schlüssel „Person|Tag“
 */
export function abschlussKategorie(roh, neu, k) {
  const felder = IST_FELDER.filter((f) => {
    const a = objekt(roh && roh[f]) ? roh[f][k] : undefined;
    const n = objekt(neu && neu[f]) ? neu[f][k] : undefined;
    return stabil(a) !== stabil(n);
  });
  if (felder.length !== 1) return null;
  const f = felder[0];
  const a = roh[f][k], n = objekt(neu[f]) ? neu[f][k] : undefined;
  if (f === "einstempeln" && objekt(a) && objekt(n) && stabil(ohneStandortFelder(a)) === stabil(ohneStandortFelder(n))) return "standort";
  if (f !== "einstempeln" && f !== "erfassung" && nurNm(a, n)) return "stamm";
  return null;
}

const monatVonSchluessel = (k) => String(k || "").split("|")[1]?.slice(0, 7) || "";

/**
 * F23 (c): Sperrmenge für eine Teilausführung.
 * @param {any} m eigener Betrieb (Sicht der Leitung) @param {string} heute
 * @param {{ roh?: any, eigen?: (pid: string) => boolean, entscheidend?: ((pid: string) => boolean) | null, entscheidetAlt?: boolean }} [kette]
 * @param {Set<string>} [vorab]  von der Leitung abgewählte Kategorien: von Anfang an gesperrt (keine Meldung „zurückgehalten“)
 * @returns {{ gesperrt: Set<string>, liste: { kategorie: string, code: string, anzahl: number, monate: string[], grund: string }[] }
 *   | { nichtZuordenbar: true }}
 */
export function loeschlaufTeilplan(m, heute, kette = {}, vorab = new Set()) {
  /** @type {Set<string>} */
  const gesperrt = new Set(vorab);
  const liste = [];
  for (let runde = 0; runde <= TEIL_KATEGORIEN.length; runde++) {
    const geraeumt = raeumen(m, heute, { gesperrt }).mandant;
    const st = loeschlaufGesperrt(m, geraeumt, heute);
    let eintrag = null;
    if (st.length) {
      if (!st.every((g) => g.nurStandort)) return { nichtZuordenbar: true };
      const monate = [...new Set(st.map((g) => monatVonSchluessel(g.schluessel)).filter(Boolean))].sort();
      eintrag = { kategorie: "standort", code: "STEMPEL_UNVERAENDERLICH", anzahl: st.length, monate,
        grund: `Standort-Ergebnisse an ${st.length} Stempel${st.length === 1 ? "" : "n"}: Stempel sind Belege und lassen sich über diesen Weg nicht verändern.` };
    } else {
      const sp = kette && kette.roh ? loeschlaufKettenSperre(kette.roh, geraeumt, heute, kette) : null;
      if (!sp) return { gesperrt, liste };
      const kat = sp.code === "MONAT_ABGESCHLOSSEN" && sp.schluessel ? abschlussKategorie(kette.roh, geraeumt, sp.schluessel) : null;
      if (!kat) return { nichtZuordenbar: true };
      const anzahl = kat === "stamm" ? vorschau(m, heute, { gesperrt }).personen.length : 1;
      const monat = monatVonSchluessel(sp.schluessel);
      eintrag = { kategorie: kat, code: sp.code, anzahl, monate: monat ? [monat] : [],
        grund: kat === "stamm"
          ? `Anonymisierung von ${anzahl} Person${anzahl === 1 ? "" : "en"}: Der Monat ${monat} ist abgeschlossen.`
          : `Standort-Ergebnisse: Der Monat ${monat} ist abgeschlossen.` };
    }
    if (gesperrt.has(eintrag.kategorie)) return { nichtZuordenbar: true };
    gesperrt.add(eintrag.kategorie);
    liste.push(eintrag);
  }
  return { nichtZuordenbar: true };
}
