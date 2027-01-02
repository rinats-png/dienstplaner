/* Crystal-QA: gemeinsame Matrix (reine Funktionen, kein Browser). Lesestand: zuordnung.json.
   Dateiname eines Bildes: <ansicht>__<thema>__<viewport>__<modus>.png */
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";

export const ZUORDNUNG = JSON.parse(readFileSync(new URL("./zuordnung.json", import.meta.url), "utf8"));

export const THEMEN = Object.keys(ZUORDNUNG.themen);
export const VIEWPORTS = Object.keys(ZUORDNUNG.viewports);
export const MODI = Object.keys(ZUORDNUNG.modi);
export const ANSICHTEN = Object.keys(ZUORDNUNG.ansichten);

/** Name des Bildes einer Zelle der Matrix. */
export const bildName = (ansicht, thema, viewport, modus) => `${ansicht}__${thema}__${viewport}__${modus}.png`;

/** Zerlegt einen Bildnamen; null, wenn er nicht zur Matrix passt. */
export function bildZerlegen(datei) {
  const m = /^([a-z0-9-]+)__([a-z0-9]+)__([a-z0-9-]+)__([a-z0-9]+)\.png$/.exec(datei);
  if (!m) return null;
  const [, ansicht, thema, viewport, modus] = m;
  if (!ANSICHTEN.includes(ansicht) || !THEMEN.includes(thema) || !VIEWPORTS.includes(viewport) || !MODI.includes(modus)) return null;
  return { ansicht, thema, viewport, modus };
}

/** Alle Zellen der Matrix, optional gefiltert (Listen von Namen; leer/undefined = alle). Reihenfolge: Thema, Modus, Viewport, Ansicht. */
export function zellen({ ansichten, themen, viewports, modi, nurMitReferenz = false } = {}) {
  const ok = (liste, wert) => !liste || !liste.length || liste.includes(wert);
  const aus = [];
  for (const thema of THEMEN) for (const modus of MODI) for (const viewport of VIEWPORTS) for (const ansicht of ANSICHTEN) {
    if (!ok(ansichten, ansicht) || !ok(themen, thema) || !ok(viewports, viewport) || !ok(modi, modus)) continue;
    if (nurMitReferenz && ZUORDNUNG.modi[modus].referenzVorhanden === false) continue;
    aus.push({ ansicht, thema, viewport, modus });
  }
  return aus;
}

/** Prüft Filterlisten gegen die Matrix; liefert Fehlertexte (leer = in Ordnung). */
export function filterPruefen({ ansichten, themen, viewports, modi } = {}) {
  const f = [];
  const chk = (name, liste, erlaubt) => { for (const x of liste || []) if (!erlaubt.includes(x)) f.push(`${name} „${x}“ unbekannt (erlaubt: ${erlaubt.join(", ")})`); };
  chk("Ansicht", ansichten, ANSICHTEN); chk("Thema", themen, THEMEN); chk("Viewport", viewports, VIEWPORTS); chk("Modus", modi, MODI);
  return f;
}

/** Kommandozeile: --name wert[,wert] und Schalter. Unbekanntes wird als Fehler gemeldet. */
export function argumente(argv, erlaubt) {
  const aus = { _: [], fehler: [] };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (!a.startsWith("--")) { aus._.push(a); continue; }
    const name = a.slice(2);
    const art = erlaubt[name];
    if (!art) { aus.fehler.push(`unbekannte Option ${a}`); continue; }
    if (art === "schalter") { aus[name] = true; continue; }
    const wert = argv[++i];
    if (wert === undefined) { aus.fehler.push(`${a} braucht einen Wert`); continue; }
    aus[name] = art === "liste" ? wert.split(",").map((s) => s.trim()).filter(Boolean) : wert;
  }
  return aus;
}

export const sha256 = (daten) => createHash("sha256").update(daten).digest("hex");

/** Manifest-Eintrag eines Bildes (Puffer, Maße). */
export function manifestEintrag(zelle, puffer, breite, hoehe) {
  return { datei: bildName(zelle.ansicht, zelle.thema, zelle.viewport, zelle.modus), ...zelle, breite, hoehe, bytes: puffer.length, sha256: sha256(puffer) };
}

/** Prüft ein Manifest gegen Dateiinhalte (Funktion liest Bytes zu einem Dateinamen). Liefert Abweichungen. */
export function manifestPruefen(manifest, lesen) {
  const f = [];
  for (const b of manifest.bilder || []) {
    let daten; try { daten = lesen(b.datei); } catch { f.push(`${b.datei}: fehlt`); continue; }
    if (sha256(daten) !== b.sha256) f.push(`${b.datei}: SHA-256 weicht ab`);
  }
  return f;
}
