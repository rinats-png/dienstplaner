/* ==========================================================================
   OBJEKTBERICHT — AUSGABE ALS CSV (WP-19.3, O4 b)

   Kein JSX (wie posten-pflege.js): objektbericht.jsx (Vorschau) bleibt
   unverändert (V4-Pin). Hängt in index.js unter der Vorschau.

   Die Datei ist genau objektberichtCsv(objektberichtDaten(...)) aus
   server/lib/modul-objektbericht.mjs: aggregiert, ohne Namen und
   Personenkennungen (O1 a), Ereignisse ohne Freitext (O2 b), unbekannte
   Dienstzeit „ungeklärt“ (O3 a). Keine neue Prüfung, kein neues Recht:
     - Zugriff nur „voll“ (Planung, Leitung; zugriff.js berichtZugriffFuer),
     - nur bei wirkendem Modul (modulAktiv: Paket, Schalter, Mitbestimmung,
       Abhängigkeit Posten) — nach dem Abschalten keine Ausgabe,
     - nur der eigene Betrieb (k.m) mit der Dienstzeit aus modulKontext
       (dienstzeit.js: bestätigte Ist-Zeit, nur eigener Betrieb).
   Erzeugt wird im Browser aus den Daten, die die Rolle ohnehin hat; es gibt
   keinen Serverweg und nichts wird gespeichert.
   ========================================================================== */
import { createElement as h, useState } from "react";
import { objektberichtDaten, objektberichtCsv, OBJEKTBERICHT_GRENZEN } from "../../server/lib/modul-objektbericht.mjs";
import { modulAktiv } from "../../server/lib/branchenmodule.mjs";
import { lade } from "../lib/download.js";
import { FELD, EINGABE, ZEILE, knopf, liste, meldungZeile, statusZeile } from "./modul-pflege.js";

export const AUSGABE_TEXTE = Object.freeze({
  knopf: "Als CSV herunterladen",
  keinZugriff: "Die Ausgabe des Objektberichts ist nur für Planung und Leitung.",
  modulAus: "Der Objektbericht wirkt in diesem Betrieb nicht.",
  gespeichert: "Objektbericht als CSV gespeichert.",
  fehlgeschlagen: "Die Datei konnte nicht erstellt werden.",
});
const T = AUSGABE_TEXTE;

const dateiteil = (s) => String(s).replace(/[^A-Za-z0-9-]+/g, "_").replace(/^_+|_+$/g, "") || "objekt";

/**
 * Die Datei für Objekt und Zeitraum — oder ein Grund.
 * @param {any} k Kontext der Moduloberfläche (index.js, zugriff.js)
 * @param {{ objektId: string, von: string, bis: string }} wahl
 * @returns {{ name: string, inhalt: string, typ: string } | { grund: string }}
 */
export function objektberichtDatei(k, { objektId, von, bis }) {
  if (!k || k.berichtZugriff !== "voll") return { grund: T.keinZugriff };
  if (!modulAktiv(k.m, "objektbericht")) return { grund: T.modulAus };
  const dienstzeit = typeof k.dienstzeit === "function" ? k.dienstzeit : () => null;
  const b = objektberichtDaten(k.m, { objektId, von, bis, zugriff: k.berichtZugriff, dienstzeit });
  if (b.grund) return { grund: b.grund };
  return { name: `objektbericht_${dateiteil(objektId)}_${von}_${bis}.csv`, inhalt: objektberichtCsv(b), typ: "text/csv;charset=utf-8" };
}

/**
 * Datei erzeugen und herunterladen.
 * @param {any} k @param {{ objektId: string, von: string, bis: string }} wahl
 * @param {(name: string, inhalt: string, typ: string) => boolean} [laden]
 * @returns {{ status: string } | { fehler: string }}
 */
export function ausgabeAusloesen(k, wahl, laden = lade) {
  const d = objektberichtDatei(k, wahl);
  if ("grund" in d) return { fehler: d.grund };
  return laden(d.name, d.inhalt, d.typ) ? { status: T.gespeichert } : { fehler: T.fehlgeschlagen };
}

/** Objekt und Zeitraum wählen, CSV herunterladen. Ohne Zugriff, ohne wirkendes Modul oder ohne Objekte: nichts. @param {{ k: any }} p */
export function ObjektberichtAusgabe({ k }) {
  const objekte = liste(k && k.m && k.m.objekte).filter((o) => o.id);
  const heute = (k && k.heute) || "";
  const [objektId, setObjektId] = useState(objekte[0] ? objekte[0].id : "");
  const [von, setVon] = useState(heute);
  const [bis, setBis] = useState(heute);
  const [ergebnis, setErgebnis] = useState(/** @type {any} */ (null));
  if (!k || k.berichtZugriff !== "voll" || !modulAktiv(k.m, "objektbericht") || !objekte.length) return null;
  const gewaehlt = objekte.some((o) => o.id === objektId) ? objektId : objekte[0].id;
  return h("div", { style: { display: "grid", gap: 8, marginTop: 8 } },
    h("div", { style: ZEILE },
      h("label", { style: FELD }, "Objekt",
        h("select", { value: gewaehlt, onChange: (e) => setObjektId(e.target.value), style: EINGABE },
          objekte.map((o) => h("option", { key: o.id, value: o.id }, o.name || o.id)))),
      h("label", { style: FELD }, "Von", h("input", { type: "date", value: von, onChange: (e) => setVon(e.target.value), style: EINGABE })),
      h("label", { style: FELD }, "Bis", h("input", { type: "date", value: bis, onChange: (e) => setBis(e.target.value), style: EINGABE }))),
    h("p", { style: { margin: 0, fontSize: 13 } },
      `Höchstens ${OBJEKTBERICHT_GRENZEN.spanneTage} Tage. Die Datei enthält nur Soll, Ist und Fehlbestand je Posten sowie die Ereignisse ohne Text, keine Namen.`),
    h("div", { style: ZEILE }, knopf(T.knopf, () => setErgebnis(ausgabeAusloesen(k, { objektId: gewaehlt, von, bis })))),
    ergebnis && ergebnis.fehler ? meldungZeile(ergebnis.fehler) : null,
    ergebnis && ergebnis.status ? statusZeile(ergebnis.status) : null);
}
