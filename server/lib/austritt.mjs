/* ==========================================================================
   AUSTRITT (W250) — Prüfung, Rückfrage, Protokollzeile, Namen im Löschlauf

   Der Austritt beendet Zugänge und ist der Anker der Anonymisierung im Löschlauf.
   Geprüft wird nur ein NEUER oder GEÄNDERTER Wert: Ein gespeicherter Altwert
   (freier Text, vor dem Eintritt) bleibt speicherbar. Keine neuen Datenfelder.
   Läuft auch im Browser (keine Node-Importe).
   ========================================================================== */

import { kalendertagEcht } from "./betriebszeit.mjs";
import { aktuellerBeginn } from "./beschaeftigung.mjs";

export const AUSTRITT_UNGUELTIG = "AUSTRITT_UNGUELTIG";

const leer = (w) => w === undefined || w === null || w === "";
const betriebe = (b) => (b && Array.isArray(b.mandanten) ? b.mandanten : []).filter((x) => x && typeof x === "object");
const personen = (m) => (m && Array.isArray(m.personen) ? m.personen : []).filter((p) => p && typeof p === "object");
const deutsch = (s) => (/^\d{4}-\d{2}-\d{2}/.test(String(s)) ? `${String(s).slice(8, 10)}.${String(s).slice(5, 7)}.${String(s).slice(0, 4)}` : "unbekannt");

/** Grund, warum `wert` kein zulässiger Austritt ist, oder null. Leer (Rücknahme) ist zulässig. */
export function austrittWertFehler(wert, eintritt) {
  if (leer(wert)) return null;
  if (!kalendertagEcht(wert)) return "Der Austritt ist kein gültiges Datum (JJJJ-MM-TT).";
  const e = typeof eintritt === "string" ? eintritt.slice(0, 10) : "";
  if (kalendertagEcht(e) && wert < e) return `Der Austritt ${deutsch(wert)} liegt vor dem Eintritt ${deutsch(e)}.`;
  return null;
}

/** Mehr als zwölf Monate vor `heute` (JJJJ-MM-TT)? Dann fragt die Oberfläche nach. */
export function austrittWeitZurueck(wert, heute) {
  return kalendertagEcht(wert) && wert < `${Number(heute.slice(0, 4)) - 1}${heute.slice(4, 10)}`;
}

/** Alle geänderten Austrittswerte in Betrieben, die schon gespeichert sind (Rücknahme: neu = null). */
export function austrittAenderungen(altB, neuB) {
  const alt = new Map(betriebe(altB).map((m) => [m.id, m]));
  const out = [];
  for (const m of betriebe(neuB)) {
    const a = alt.get(m.id);
    if (!a) continue;
    const vorher = new Map(personen(a).map((p) => [String(p.id), p]));
    for (const p of personen(m)) {
      const v = vorher.get(String(p.id));
      const von = v && !leer(v.austritt) ? v.austritt : null;
      const nach = leer(p.austritt) ? null : p.austritt;
      if (JSON.stringify(von) !== JSON.stringify(nach)) out.push({ mandantId: m.id, id: p.id, eintritt: aktuellerBeginn(p), von, nach });
    }
  }
  return out;
}

/** Erster unzulässiger neuer Austritt: { code, grund } oder null. */
export function austrittFehler(altB, neuB) {
  for (const x of austrittAenderungen(altB, neuB)) {
    const grund = austrittWertFehler(x.nach, x.eintritt);
    if (grund) return { code: AUSTRITT_UNGUELTIG, grund };
  }
  return null;
}

export const LETZTE_LEITUNG = "LETZTE_LEITUNG";

/** Ein NEU eingetragener Austritt darf nicht die letzte Organisationsleitung ohne Austritt treffen (dieselbe Regel wie in
    der Oberfläche, plan.js setzeAustritt): { code, grund } oder null. Ein schon eingetragener Austritt bleibt änderbar. */
export function letzteLeitungFehler(altB, neuB) {
  for (const x of austrittAenderungen(altB, neuB)) {
    if (x.von !== null || x.nach === null) continue;
    const finde = (b) => personen(betriebe(b).find((m) => m.id === x.mandantId));
    const vorher = finde(altB).find((p) => p.id === x.id);
    if (!vorher || vorher.rolle !== "leitung") continue;
    const nachfolge = mitRuhe(finde(neuB), finde(altB)).some((p) => p.id !== x.id && p.rolle === "leitung"
      && (p.status === undefined || p.status === "aktiv") && !p.anonym && leer(p.austritt) && !p.zugangRuht);
    if (!nachfolge) return { code: LETZTE_LEITUNG,
      grund: "Für die letzte Organisationsleitung kann kein Austritt eingetragen werden. Erst eine Nachfolge bestimmen." };
  }
  return letzteAktiveLeitungFehler(altB, neuB);
}

/* Ebenso Status und Anonymisierung: Die letzte aktive Leitung lässt sich nicht stilllegen. Nur, wenn es vorher eine gab. */
const aktiveLeitung = (p) => p.rolle === "leitung" && (p.status === undefined || p.status === null || p.status === "aktiv")
  && !p.anonym && leer(p.austritt) && !p.zugangRuht;
/* S1: Ob ein Zugang ruht, sagt nur der gespeicherte Stand (die Übermittlung trägt das Merkmal nicht). */
const mitRuhe = (liste, gespeichert) => {
  const ruht = new Set(gespeichert.filter((p) => p.zugangRuht).map((p) => String(p.id)));
  return ruht.size ? liste.map((p) => (ruht.has(String(p.id)) ? { ...p, zugangRuht: true } : p)) : liste;
};
function letzteAktiveLeitungFehler(altB, neuB) {
  const alt = new Map(betriebe(altB).map((m) => [m.id, m]));
  for (const m of betriebe(neuB)) {
    const gespeichert = personen(alt.get(m.id));
    const vorher = gespeichert.filter(aktiveLeitung);
    const neu = mitRuhe(personen(m), gespeichert);
    if (!vorher.length || neu.some(aktiveLeitung)) continue;
    const jetzt = new Map(personen(m).map((p) => [String(p.id), p]));
    /* Auch das Entfernen zählt (kein Austritt dort, weil es die Person nicht mehr gibt). Nur das Speichern ruft diese
       Regel; Wiederherstellung und Löschlauf des Datenschutzes laufen nicht darüber. */
    const betroffen = vorher.find((v) => { const p = jetzt.get(String(v.id)); return !p || leer(p.austritt); });
    if (!betroffen) continue;
    const p = jetzt.get(String(betroffen.id));
    const was = !p ? "entfernen" : p.rolle !== "leitung" ? "in eine andere Rolle versetzen" : "stilllegen";
    return { code: LETZTE_LEITUNG, grund: `Die letzte aktive Organisationsleitung lässt sich nicht ${was}. Erst eine Nachfolge bestimmen.` };
  }
  return null;
}

/* Nur Datumsanteil: Ein Altwert aus der freien Eingabe kann beliebigen Text tragen — der kommt nicht ins Protokoll. */
const wertText = (w) => (w === null ? "keiner" : /^\d{4}-\d{2}-\d{2}/.test(String(w)) ? String(w).slice(0, 10) : "ungültig");

/** Betriebsprotokoll-Zeilen je geänderter Person. „Person <Kennung>“ steht am Ende (auskunft.mjs).
    @returns {{mandantId: string, zusatz: string}[]} */
export function austrittProtokollZeilen(altB, neuB) {
  return austrittAenderungen(altB, neuB).map((x) => ({ mandantId: x.mandantId,
    zusatz: `Austritt ${wertText(x.von)} → ${wertText(x.nach)} · Person ${String(x.id).replace(/[^A-Za-z0-9_.@-]/g, "").slice(0, 40)}` }));
}

/** Name und Austritt der im Löschlauf fälligen Personen — nur, wo die Sicht einen Namen hat. */
export function faelligePersonen(liste) {
  return (Array.isArray(liste) ? liste : [])
    .map((p) => ({ name: [p && p.nachname, p && p.vorname].filter(Boolean).join(", "), austritt: String((p && p.austritt) || "").slice(0, 10) }))
    .filter((p) => p.name)
    .sort((a, b) => a.name.localeCompare(b.name, "de"));
}

export const NAMEN_MAX = 40;

/** Absatz für die Rückfrage des Löschlaufs; leer ohne Namen. */
export function faelligeText(liste) {
  const l = Array.isArray(liste) ? liste : [];
  if (!l.length) return "";
  const rest = l.length - NAMEN_MAX;
  return ["Anonymisiert werden:", ...l.slice(0, NAMEN_MAX).map((p) => `• ${p.name} (Austritt ${deutsch(p.austritt)})`),
    ...(rest > 0 ? [`… und ${rest} weitere (Liste unter Datenschutz).`] : [])].join("\n");
}
