/* ==========================================================================
   OBJEKTBERICHT — SERVERSEITIGE RECHNUNG UND LESEWEG (WP-19.3, M-OB1)

   GET /api/objektbericht?objekt=<Kennung>&von=JJJJ-MM-TT&bis=JJJJ-MM-TT[&format=csv]
   rechnet den Bericht am Server (Modulplan 3 c: nicht aus Client-Daten). Der Weg ist
   der reine Kern hier (ohne Ablage, ohne Uhr); der Handler in server/funktionen/daten.mjs
   liest den Bestand und ruft ihn auf.

   Keine neuen Rechte, keine neue Wirkung:
     Wer      Leitung und Planung (Zugriff „voll“, wie src/module/zugriff.js
              berichtZugriffFuer). Nicht: Schichtverantwortung (R-5, Vorschlag nein),
              Beschäftigte, Betriebsrat, Kundenrolle, Betreiber, Sicherungsschlüssel.
              Die Rolle kommt aus der Sitzung (wirksame Rolle), nie aus der Anfrage.
     Wann     nur bei wirkendem Modul (modulAktiv: gebucht, eingeschaltet, Mitbestimmung
              bestätigt, Abhängigkeit Posten); sonst 403. Gerechnet wird auf dem
              gespeicherten Betrieb der Sitzung — nie auf einem Betrieb aus der Anfrage.
     Sicht    gerechnet wird auf der SICHT der Rolle (bestandFuerAntwort), also mit
              denselben Rollenschutzregeln wie GET /api/bestand (istVerfuegbar). Die
              Dienstzeit kommt nur aus der bestätigten Ist-Erfassung (OB-2), nie aus dem
              Plan; unbekannt heißt „ungeklärt“, nie 0.
     Inhalt   O1 a: aggregiert, keine Namen und Kennungen von Personen. O2 b: Ereignisse
              nur Datum, Uhrzeit, Art (kein Text). Dazu die Mindestaggregation je Posten
              (modul-objektbericht.mjs objektberichtVerdichtung) mit Hinweis bei kleinen
              Zahlen. CSV (format=csv) ist genau objektberichtCsv des Berichts.
     Nicht    PDF (keine neue Abhängigkeit) und die Weitergabe an Dritte (OB-1/3/4: Rechts-
              grundlage offen). Der Weg schreibt nichts.
   ========================================================================== */
import { modulAktiv, BRANCHENMODULE } from "./branchenmodule.mjs";
import { objektberichtDaten, objektberichtCsv, objektberichtVerdichtung } from "./modul-objektbericht.mjs";
import { dienstzeitQuelle } from "./modul-objektbericht-dienstzeit.mjs";

/** Codes der Absagen (die Antwort trägt nie Daten). */
export const OB = Object.freeze({
  ROLLE: "OBJEKTBERICHT_ROLLE",
  MODUL: "OBJEKTBERICHT_MODUL_WIRKT_NICHT",
  ANGABE: "OBJEKTBERICHT_ANGABE",
  OBJEKT: "OBJEKTBERICHT_OBJEKT_UNBEKANNT",
  ZEITRAUM: "OBJEKTBERICHT_ZEITRAUM",
  ZU_VIEL: "OBJEKTBERICHT_ZU_VIEL",
  BETRIEB: "OBJEKTBERICHT_KEIN_BETRIEB",
});

/** Die Rollen mit Berichtszugriff „voll“ — dieselbe Zuordnung wie berichtZugriffFuer in src/module/zugriff.js. */
export const OBJEKTBERICHT_ROLLEN = Object.freeze(["leitung", "planer"]);
export const objektberichtRolle = (/** @type {any} */ rolle) => typeof rolle === "string" && OBJEKTBERICHT_ROLLEN.includes(rolle);

const SCHLUESSEL = Object.freeze(["objekt", "von", "bis", "format"]);
const KENNUNG_MAX = 100;
const istObjekt = (x) => !!x && typeof x === "object" && !Array.isArray(x);
const idSchluessel = (id) => (typeof id === "string" ? (id.trim().length >= 1 ? id : null) : typeof id === "number" && Number.isFinite(id) ? String(id) : null);

/**
 * Die Abfrage prüfen: genau die vier bekannten Schlüssel, je höchstens einmal; objekt, von, bis Pflicht;
 * format nur „json“ (Vorgabe) oder „csv“. Die Datumsprüfung selbst macht der Bericht.
 * @param {URLSearchParams} params
 * @returns {{ objekt: string, von: string, bis: string, format: "json" | "csv" } | { fehler: string }}
 */
export function objektberichtAbfrage(params) {
  const nein = (/** @type {string} */ fehler) => ({ fehler });
  if (!params || typeof params.keys !== "function") return nein("Abfrage fehlt.");
  const schluessel = [...params.keys()];
  if (schluessel.some((k) => !SCHLUESSEL.includes(k))) return nein("Unbekannte Angabe in der Abfrage.");
  if (new Set(schluessel).size !== schluessel.length) return nein("Jede Angabe nur einmal.");
  const objekt = params.get("objekt"), von = params.get("von"), bis = params.get("bis"), format = params.get("format") ?? "json";
  if (typeof objekt !== "string" || !objekt.trim() || objekt.length > KENNUNG_MAX) return nein("Angabe objekt (Kennung des Objekts) fehlt oder ist ungültig.");
  if (typeof von !== "string" || typeof bis !== "string" || !von || !bis) return nein("Zeitraum: Angaben von und bis (JJJJ-MM-TT) fehlen.");
  if (format !== "json" && format !== "csv") return nein("Angabe format: json oder csv.");
  return { objekt, von, bis, format };
}

/**
 * Der Bericht für einen Betrieb in der Sicht der Rolle. Rolle und Modul werden hier geprüft (fail-closed), nicht im Handler.
 * @param {{ rolle: any, roh: any, sicht: any, abfrage: { objekt: string, von: string, bis: string, format: string }, liste?: readonly any[] }} o
 * @returns {{ status: number, code: string, grund: string }
 *   | { status: 200, bericht: any, verdichtung: any }
 *   | { status: 200, csv: { name: string, inhalt: string, typ: string }, hinweise: string[] }}
 */
export function objektberichtErzeugen({ rolle, roh, sicht, abfrage, liste = BRANCHENMODULE } = /** @type {any} */ ({})) {
  const nein = (/** @type {number} */ status, /** @type {string} */ code, /** @type {string} */ grund) => ({ status, code, grund });
  if (!objektberichtRolle(rolle)) return nein(403, OB.ROLLE, "Der Objektbericht ist nur für Planung und Leitung.");
  if (!istObjekt(roh) || !istObjekt(sicht)) return nein(404, OB.BETRIEB, "Kein Betrieb vorhanden.");
  const rohId = idSchluessel(roh.id), sichtId = idSchluessel(sicht.id);
  if (rohId !== null && sichtId !== null && rohId !== sichtId) return nein(403, OB.ROLLE, "Betrieb stimmt nicht mit der Sitzung überein.");
  if (!istObjekt(abfrage) || typeof abfrage.objekt !== "string" || !abfrage.objekt.trim() || abfrage.objekt.length > KENNUNG_MAX)
    return nein(400, OB.ANGABE, "Angabe objekt (Kennung des Objekts) fehlt oder ist ungültig.");
  const format = abfrage.format === undefined ? "json" : abfrage.format;
  if (format !== "json" && format !== "csv") return nein(400, OB.ANGABE, "Angabe format: json oder csv.");
  /* Maßgeblich ist der gespeicherte Betrieb, nicht die gekürzte Sicht. */
  if (!modulAktiv(roh, "objektbericht", liste))
    return nein(403, OB.MODUL, "Das Branchenmodul Objektbericht wirkt in diesem Betrieb nicht (nicht gebucht, aus, ohne bestätigte Mitbestimmung oder ohne Modul Posten).");
  const d = objektberichtDaten(sicht, { objektId: abfrage.objekt, von: abfrage.von, bis: abfrage.bis, zugriff: "voll", dienstzeit: dienstzeitQuelle(sicht, abfrage.objekt) });
  if ("grund" in d) {
    const status = d.code === "objekt" ? 404 : d.code === "ereignisse" ? 422 : d.code === "zugriff" ? 403 : 400;
    const code = d.code === "objekt" ? OB.OBJEKT : d.code === "ereignisse" ? OB.ZU_VIEL : d.code === "zugriff" ? OB.ROLLE : OB.ZEITRAUM;
    return nein(status, code, d.grund);
  }
  const verdichtung = objektberichtVerdichtung(d);
  const dateiteil = abfrage.objekt.replace(/[^A-Za-z0-9-]+/g, "_").replace(/^_+|_+$/g, "") || "objekt";
  /* Je Format eine Antwort, nicht beide: format=csv liefert die Datei (mit UTF-8-Kennung für Excel, wie die übrigen CSV-Ausgaben) und die
     Hinweise, ohne den Bericht noch einmal als JSON. */
  if (format === "csv")
    return { status: 200, csv: { name: `objektbericht_${dateiteil}_${abfrage.von}_${abfrage.bis}.csv`, inhalt: "\uFEFF" + objektberichtCsv(d), typ: "text/csv;charset=utf-8" },
      hinweise: verdichtung.hinweise };
  return { status: 200, bericht: d, verdichtung };
}
