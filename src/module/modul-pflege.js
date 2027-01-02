/* ==========================================================================
   PFLEGEMASKEN DER BRANCHENMODULE — gemeinsamer Schreibweg und Bausteine (M-UI-4)

   Kein JSX (createElement, wie posten-pflege.js): Die Dateien der Masken
   zählen nicht zu den 13 Ansichtsdateien der Hauptansicht „Branchenmodule"
   (V4-Inventar, gepinnt); die Übersichten (*.jsx) bleiben, wie sie sind.
   Form nur über das Token var(--v4-r-klein); keine Farb- oder Formliteralwerte.

   modulSchreibeVon(k, felder, { modul, stufe, liste })
       Der Schreibweg einer Maske aus dem Kontext der Moduloberflächen
       (kern.jsx): nur mit Pflegestufe der Rolle (zugriff.js modulPflegeFuer),
       nur solange das Modul im Betrieb wirkt (modulAktiv — dieselbe Frage
       wie der Server, altmodul-schreiben.js; ausgeschaltet heißt nur lesen,
       G3) und nur für die genannten Felder. Sonst null: keine Eingabefelder.
       Der Server prüft jeden Schreibweg selbst und entscheidet (403 mit Grund).
   ========================================================================== */
import { createElement as h, useState } from "react";
import * as SP from "../speicher.js";
import { BRANCHENMODULE } from "../../server/lib/branchenmodule.mjs";
import { modulSchreibbar } from "./altmodul-schreiben.js";

export const RAHMEN = Object.freeze({ border: "1px solid currentColor", borderRadius: "var(--v4-r-klein)", padding: 12, overflowWrap: "anywhere" });
export const FELD = Object.freeze({ display: "grid", gap: 4, maxWidth: "100%" });
export const EINGABE = Object.freeze({ maxWidth: "100%", boxSizing: "border-box", width: "100%" });
export const ZEILE = Object.freeze({ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" });
export const UEBERSCHRIFT = Object.freeze({ margin: 0, fontSize: 15 });

export const personName = (p) => `${(p && p.vorname) || ""} ${(p && p.nachname) || ""}`.trim() || "?";
export const knopf = (text, onClick, extra = {}) => h("button", { type: "button", onClick, ...extra }, text);
export const istObjekt = (x) => !!x && typeof x === "object" && !Array.isArray(x);
export const liste = (w) => (Array.isArray(w) ? w.filter(istObjekt) : []);
/** Eine neue Kennung, die im Betrieb noch nicht vorkommt (Präfix + Zufall, wie uid in src/lib/format.js). */
export function neueKennung(praefix, vorhanden = []) {
  const belegt = new Set(vorhanden.map(String));
  for (;;) {
    const id = `${praefix}_${Math.random().toString(36).slice(2, 9)}`;
    if (!belegt.has(id)) return id;
  }
}
/** Die Meldungszeile einer Maske (role=alert nur mit Inhalt). */
export const meldungZeile = (text) => (text ? h("p", { role: "alert", style: { margin: 0 } }, text) : null);
/** Die Statuszeile nach einer Bedienung (role=status, höflich angesagt). */
export const statusZeile = (text) => (text ? h("p", { role: "status", "aria-live": "polite", style: { margin: 0 } }, text) : null);

export const NICHT_GESPEICHERT = "Noch nicht gespeichert — siehe die Anzeige „Nicht gespeichert“.";
export const KONFLIKT_OFFEN = "Konflikt (409): Der gespeicherte Stand wurde inzwischen geändert. Bitte zuerst den Konflikt klären oder neu laden.";

/** Besteht in der Speicherschicht ein offener Versionskonflikt (409 / vollGesperrt)? */
export function konfliktAktiv() {
  const lage = typeof SP.ausstehend === "function" ? SP.ausstehend() : null;
  return !!(typeof SP.konfliktLage === "function" && SP.konfliktLage())
    || !!(lage && (lage.status === 409 || lage.art === "konfliktOffen" || lage.art === "vollGesperrt"));
}

/** Sichtbare Warnzeile bei offenem Versionskonflikt (role=alert), sonst null. */
export const konfliktZeile = (aktiv = konfliktAktiv()) => (aktiv ? meldungZeile(KONFLIKT_OFFEN) : null);

/**
 * Statuszeile einer Maske nach dem Schreiben eines Betriebsfelds: erst `text` (wird gespeichert), „Gespeichert.“ nur, wenn der
 * Server einen Stand mit dem Wert angenommen hat, sonst „Noch nicht gespeichert“ (bei 409 mit Konflikthinweis). Nur die jüngste Bedienung meldet.
 * @returns {[string, (text: string) => void, (text: string, m: any, feld: string, wert: any, erkennt?: (m: any) => boolean) => void]}
 */
export function useSpeicherStatus() {
  const [status, setStatus] = useState("");
  const [lauf] = useState(() => ({ n: 0 }));
  const setze = (text) => { lauf.n += 1; setStatus(text); };
  const warte = (text, m, feld, wert, erkennt) => {
    setze(text);
    const n = lauf.n, soll = JSON.stringify(wert);
    const melde = (t) => { if (lauf.n === n) setStatus(t); };
    const pruefe = typeof erkennt === "function"
      ? (x) => x.id === m.id && erkennt(x)
      : (x) => x.id === m.id && JSON.stringify(x[feld]) === soll;
    SP.bestaetigungErwarten((b) => liste(b && b.mandanten).some(pruefe),
      () => melde("Gespeichert."),
      () => melde(konfliktAktiv() ? `Konflikt (409): Der Stand wurde inzwischen geändert. ${NICHT_GESPEICHERT}` : NICHT_GESPEICHERT));
  };
  return [status, setze, warte];
}

/**
 * Ausnahmeweg Art. 16/17/18 (kern.jsx): „ausgeführt“ erst, wenn der Server den Stand mit der Änderung angenommen hat.
 * @param {any} m @param {{ ausnahme: any, aendern: (m: any) => any, erkennt: (m: any) => boolean }} angabe
 * @param {(ausnahme: any, aendern: any, erkennt: any) => void} ausfuehren @param {(text: string) => void} zeige
 */
export function ausnahmeAusfuehren(m, angabe, ausfuehren, zeige) {
  SP.bestaetigungErwarten((b) => liste(b && b.mandanten).some((x) => x.id === m.id && angabe.erkennt(x)),
    () => zeige("Ausnahmeweg ausgeführt und gespeichert."), () => zeige(`Ausnahmeweg nicht ausgeführt. ${NICHT_GESPEICHERT}`));
  zeige("Ausnahmeweg wird gespeichert. Der Server prüft und protokolliert ihn.");
  ausfuehren(angabe.ausnahme, angabe.aendern, angabe.erkennt);
}

export const VERALTET = "Der gespeicherte Stand hat sich inzwischen geändert. Bitte „verwerfen“ und die Änderung erneut eintragen.";

/** Der Entwurf nach einem neuen gespeicherten Stand. @param {{ basis: string, wert: any }} z @param {any} gespeichert */
export function entwurfFolgen(z, gespeichert) {
  const stand = JSON.stringify(gespeichert), eigen = JSON.stringify(z.wert);
  const folgen = eigen === z.basis || eigen === stand;
  return { basis: stand, wert: folgen ? gespeichert : z.wert, veraltet: !folgen };
}

/**
 * Entwurf einer Maske, der dem gespeicherten Stand folgt: Unverändert übernimmt er jeden neuen Stand (Abgleich, Konflikt,
 * zweite Person). Wurde er bearbeitet und hat sich der Stand darunter geändert, ist er `veraltet` — dann darf er nicht
 * übernommen werden (er überschriebe die fremde Änderung).
 * @param {any} gespeichert
 * @returns {[any, (wert: any) => void, boolean, () => void]} Entwurf, setzen, veraltet, verwerfen
 */
export function useEntwurf(gespeichert) {
  const stand = JSON.stringify(gespeichert);
  const [z, setZ] = useState(() => ({ basis: stand, wert: gespeichert, veraltet: false }));
  if (z.basis !== stand) setZ(entwurfFolgen(z, gespeichert));
  return [z.wert, (wert) => setZ((x) => ({ ...x, wert: typeof wert === "function" ? wert(x.wert) : wert })), z.veraltet, () => setZ({ basis: stand, wert: gespeichert, veraltet: false })];
}

const STUFEN = Object.freeze({ leitung: 2, planung: 1 });

/**
 * Der Schreibweg einer Maske. `stufe`: die Mindeststufe ("planung" oder "leitung").
 * @param {any} k Kontext der Moduloberflächen (kern.jsx + zugriff.js)
 * @param {readonly string[]} felder die Betriebsfelder, die diese Maske schreiben darf
 * @param {{ modul: string, stufe: "planung" | "leitung", liste?: readonly any[] }} o
 * @returns {((feld: string, wert: any) => void) | null}
 */
export function modulSchreibeVon(k, felder, { modul, stufe, liste: register = BRANCHENMODULE }) {
  const akt = k && k.akt;
  if (!k || !akt || typeof akt.setzeFeld !== "function") return null;
  const hat = STUFEN[k.modulPflege] || 0;
  if (!STUFEN[stufe] || hat < STUFEN[stufe]) return null;
  if (!modulSchreibbar(k.m, modul, register)) return null;
  return (feld, wert) => { if (felder.includes(feld)) akt.setzeFeld(feld, wert); };
}

/** Text, wenn die Rolle eine Maske nicht bedienen darf (oder das Modul nicht wirkt). */
export const NUR_LEITUNG = "Pflegen kann nur die Leitung, solange das Modul wirkt.";
export const NUR_PLANUNG = "Pflegen können Leitung und Planung, solange das Modul wirkt.";
