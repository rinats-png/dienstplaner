/* ==========================================================================
   VERLUSTBUCH — eingelöste Verlustfälle außerhalb der Ablage (O1, W6-Review)

   Problem (docs/acc45/WR-3-NACHWEIS.md §9, „Offen"): Ein eingelöster Verlustfall
   ersetzt den zweiten Faktor eines Zugangscodes (Leitung, Planung, Kunde) durch
   eine neue Einrichtung. Wird danach die Ablage auf einen Stand VOR dem
   Einlösen zurückgespielt, steht dort wieder der alte Faktor — das Geheimnis
   des verlorenen Geräts gilt wieder. Die Ablage selbst weiß davon nichts mehr:
   Der Fall ist mit zurückgespielt.

   Deshalb vermerkt das Einlösen (kontowiederherstellung.mjs, fallEinloesen)
   jeden Fall hier, AUSSERHALB der Ablage, im Zustandsverzeichnis — das nie in
   die Sicherung kommt und nie zurückgespielt wird (schluesselepoche.mjs):

     V  <CENTRIC_ZUSTAND>/verlust-eingeloest.jsonl
        je Zeile { v: 1, am, fall, traeger, ersetzt }
        oder      { v: 1, art: "erledigt", am, fall }   (Befund vom Betrieb bearbeitet)
        traeger = Kennung des Faktors (schon ein Prüfwert, kein Code),
        ersetzt = SHA-256 der Faktorkennung, die der Fall abgelöst hat.
        Kein Geheimnis, kein Code, kein Name.

   Nur hinzufügen (append + fsync). Ist V nicht schreibbar, wird nicht
   eingelöst (fail-closed, Grund „buch").

   Geprüft wird (verlustbuchPruefen): Steht für einen vermerkten Fall in der
   Ablage NICHT „eingeloest" UND trägt der Faktor des Trägers wieder genau die
   abgelöste Kennung, ist der ersetzte Faktor nach einem Rücksprung wieder
   aktiv. Das wird gemeldet — beim Start des Servers und mit
   werkzeug/verlustfaelle-pruefen.mjs — und NIE automatisch zurückgesetzt:
   Der Rückweg (neuer Zugangscode durch die Leitung, der alte wird gesperrt;
   oder ein neuer Verlustfall) ist eine Entscheidung des Betriebs
   (docs/RESTORE-ANLEITUNG.md). Ist er gegangen, vermerkt der Betreiber den
   Fall als erledigt (werkzeug/verlustfaelle-pruefen.mjs --erledigt F-…);
   ein neu eingerichteter Faktor desselben Trägers beendet den Befund ohnehin.

   Vermerkt wird nur, wenn die Schlüsselepoche gebunden ist (Betrieb; nicht in
   Entwicklung und Prüfung ohne Bindung) — derselbe Rahmen, in dem ein
   Rücksprung überhaupt erkannt wird.
   ========================================================================== */

import { createHash } from "node:crypto";
import { mkdir, open, readFile } from "node:fs/promises";
import path from "node:path";

export const VERLUSTBUCH_DATEI = "verlust-eingeloest.jsonl";

/** Fehler beim Schreiben oder Lesen des Buchs. */
export class VerlustbuchFehler extends Error {
  /** @param {string} m */
  constructor(m) { super(m); this.name = "VerlustbuchFehler"; }
}

/** Prüfwert einer Faktorkennung (die Kennung selbst nennt Generation und Zeitpunkt; sie muss hier nicht stehen). */
export const kennungPruefwert = (kennung) =>
  createHash("sha256").update(`verlustbuch:${String(kennung)}`).digest("hex");

async function verzeichnis(verz) {
  if (verz) return verz;
  const { zustandsVerzeichnis } = await import("./schluesselepoche.mjs");
  return zustandsVerzeichnis();
}

/**
 * Einen eingelösten Fall vermerken. Wirft VerlustbuchFehler, wenn das nicht dauerhaft gelingt.
 * @param {{traeger: string, fall: string, ersetzt: string, am?: string, verz?: string}} a
 */
export async function verlustVermerken({ traeger, fall, ersetzt, am = new Date().toISOString(), verz = undefined }) {
  if (typeof traeger !== "string" || !traeger || typeof fall !== "string" || !fall
    || typeof ersetzt !== "string" || !ersetzt) throw new VerlustbuchFehler("Verlustbuch: unvollständiger Eintrag.");
  const zeile = JSON.stringify({ v: 1, am, fall, traeger, ersetzt: kennungPruefwert(ersetzt) }) + "\n";
  try {
    const d = await verzeichnis(verz);
    await mkdir(d, { recursive: true, mode: 0o700 });
    const fh = await open(path.join(d, VERLUSTBUCH_DATEI), "a", 0o600);
    try { await fh.writeFile(zeile); await fh.sync(); } finally { await fh.close(); }
  } catch (e) {
    throw new VerlustbuchFehler(`Verlustbuch nicht schreibbar (${/** @type {any} */ (e).code || /** @type {any} */ (e).message || e}).`);
  }
}

/**
 * Einen Befund als vom Betrieb bearbeitet vermerken (nur hinzufügen). Nur für einen Fall, der im Buch steht.
 * @param {{fall: string, am?: string, verz?: string}} a
 * @returns {Promise<{ok: boolean, grund?: string}>}
 */
export async function verlustErledigt({ fall, am = new Date().toISOString(), verz = undefined }) {
  const { eintraege, erledigt } = await verlustbuchLesen({ verz });
  if (!eintraege.some((e) => e.fall === fall)) return { ok: false, grund: "unbekannt" };
  if (erledigt.has(fall)) return { ok: true, grund: "schon" };
  const d = await verzeichnis(verz);
  const fh = await open(path.join(d, VERLUSTBUCH_DATEI), "a", 0o600);
  try { await fh.writeFile(JSON.stringify({ v: 1, art: "erledigt", am, fall }) + "\n"); await fh.sync(); }
  finally { await fh.close(); }
  return { ok: true };
}

/**
 * Alle Einträge. Fehlt die Datei: leer. Unlesbare Zeilen werden gezählt, nicht verschwiegen.
 * @param {{verz?: string}} [o]
 * @returns {Promise<{eintraege: {v: number, am: string, fall: string, traeger: string, ersetzt: string}[],
 *   erledigt: Set<string>, kaputt: number}>}
 */
export async function verlustbuchLesen({ verz = undefined } = {}) {
  let roh;
  try { roh = await readFile(path.join(await verzeichnis(verz), VERLUSTBUCH_DATEI), "utf8"); }
  catch (e) {
    if (/** @type {any} */ (e).code === "ENOENT") return { eintraege: [], erledigt: new Set(), kaputt: 0 };
    throw new VerlustbuchFehler(`Verlustbuch nicht lesbar (${/** @type {any} */ (e).code || e}).`);
  }
  const eintraege = [];
  const erledigt = new Set();
  let kaputt = 0;
  for (const z of roh.split("\n")) {
    if (!z.trim()) continue;
    try {
      const e = JSON.parse(z);
      if (e && e.v === 1 && e.art === "erledigt" && typeof e.fall === "string") erledigt.add(e.fall);
      else if (e && e.v === 1 && typeof e.fall === "string" && typeof e.traeger === "string" && typeof e.ersetzt === "string")
        eintraege.push(e);
      else kaputt++;
    } catch { kaputt++; }
  }
  return { eintraege, erledigt, kaputt };
}

/**
 * Nach einer Wiederherstellung: Welche vermerkten Fälle hat die Ablage „vergessen", und gilt dabei der ersetzte
 * Faktor wieder? Liest nur; ändert nichts.
 * @param {any} store  Ablage „centric"
 * @param {{verz?: string}} [o]
 * @returns {Promise<{geprueft: number, kaputt: number, befunde: {fall: string, traeger: string, am: string,
 *   fallStand: string}[]}>}
 */
export async function verlustbuchPruefen(store, { verz = undefined } = {}) {
  const { zweifaktorStand } = await import("./zweifaktor.mjs");
  const { eintraege, erledigt, kaputt } = await verlustbuchLesen({ verz });
  const befunde = [];
  for (const e of eintraege) {
    if (erledigt.has(e.fall)) continue;                    // vom Betrieb bearbeitet
    const f = await store.get(`verlustfall:${e.fall}`, { type: "json" });
    const fallStand = f && typeof f.stand === "string" ? f.stand : "fehlt";
    if (fallStand === "eingeloest") continue;               // Die Ablage kennt den Fall: kein Rücksprung davor.
    const st = await zweifaktorStand(store, e.traeger);
    if (st.faktorKennung && kennungPruefwert(st.faktorKennung) === e.ersetzt)
      befunde.push({ fall: e.fall, traeger: e.traeger, am: e.am, fallStand });
  }
  return { geprueft: eintraege.length, kaputt, befunde };
}

/** Eine Zeile je Befund für Protokoll und Werkzeug — Fall und gekürzte Trägerkennung, kein Geheimnis. */
export const befundText = (b) =>
  `Verlustfall ${b.fall} (eingelöst ${b.am}) fehlt nach einer Wiederherstellung in der Ablage (${b.fallStand}); `
  + `der damals ersetzte zweite Faktor (Träger ${b.traeger.slice(0, 12)}…) gilt wieder. `
  + "Nicht automatisch zurückgesetzt — siehe docs/RESTORE-ANLEITUNG.md.";
