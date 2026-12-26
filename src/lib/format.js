/* Zahlenformate und Kennungen der Oberfläche (aus src/App.jsx herausgelöst, WP-39; unverändert). */
import { stundenText } from "../istdaten.js";
import { uhrzeitText } from "./datum.js";

/* Zahlenformate fallen bei fehlendem Wert auf „–" zurück statt mit einem
   TypeError die ganze Ansicht abzureißen (Browserprobe: „Anliegen" in der
   Mobilansicht). Zahlen als Text werden gewandelt; null/undefined/NaN bleiben leer. */
import { zahlOder, n1 } from "../../server/lib/engine/textformat.mjs";
export { zahlOder, n1 };
const ZWEI_STELLEN = new Intl.NumberFormat("de-DE", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const EUR_FORMAT = new Intl.NumberFormat("de-DE", { style: "currency", currency: "EUR", minimumFractionDigits: 2 });
const EUR0_FORMAT = new Intl.NumberFormat("de-DE", { style: "currency", currency: "EUR", maximumFractionDigits: 0 });
const ZAHL_FORMAT = new Intl.NumberFormat("de-DE");
export const n2 = (v) => zahlOder(v, (x) => ZWEI_STELLEN.format((Math.round(x * 100) / 100) || 0));
export const sgn = (v) => (Number.isFinite(Number(v)) && v !== null && v !== "" ? (v >= 0 || !/[1-9]/.test(n1(Math.abs(v))) ? "+" : "−") + n1(Math.abs(v)) : "–");   // nie „−0,0“
/* Ist-Stunden, Stundenkonto und Nachtstunden dürfen aus Datenschutzgründen
   fehlen (E1, src/istdaten.js): null wird „–", nie 0 und nie ein Absturz. */
export const n1Ist = (v) => stundenText(v, n1);
export const sgnIst = (v) => stundenText(v, sgn);
export const eur = (v) => zahlOder(v, (x) => EUR_FORMAT.format((Math.round(x * 100) / 100) || 0));
export const eur0 = (v) => zahlOder(v, (x) => EUR0_FORMAT.format(x));
export const zahl = (v) => zahlOder(v, (x) => ZAHL_FORMAT.format(x));
/** Lage eines Dienstes zum Lesen: „06:00–10:00“, mit gespeichertem zweiten Abschnitt „06:00–10:00 · 15:00–19:00“ —
    immer, auch ohne wirkendes Modul „Geteilte Dienste“ (E-6, W13 M-1: der Abschnitt zählt weiter und darf nicht unsichtbar sein). */
export const dienstZeiten = (da) => `${da.start}–${da.ende}${zweiterZeiten(da)}`;
/** Dienstart ohne Beginn oder Ende (der Server erlaubt das): Für die Anzeige gibt es keine Lage im Tag. Nur Darstellung,
    die Rechenregeln bleiben bei schutzpruefung.mjs. */
export const ohneUhrzeit = (da) => !da.start || !da.ende;
export const zeitText = (da) => (ohneUhrzeit(da) ? "ohne Uhrzeit" : dienstZeiten(da));
/** Nur der Zusatz für den zweiten Abschnitt (Dienstart oder Ist-Zeit): „ · 15:00–19:00“, sonst leer — die Anzeige eines
    Dienstes ohne zweiten Abschnitt bleibt damit unverändert. `strich`: wie beim ersten Abschnitt. */
export const zweiterZeiten = (x, strich = "–") => {
  const z = x && x.zweiterAbschnitt && typeof x.zweiterAbschnitt === "object" ? x.zweiterAbschnitt : null;
  return z && z.start && z.ende ? ` · ${uhrzeitText(z.start)}${strich}${uhrzeitText(z.ende)}` : "";
};
/** Person, die nur einen Zugang trägt und noch keinen Namen hat („Zugang 2“, „Planung (bitte umbenennen)“). Nur für die
    Anzeige des Einrichtungsstands — Rechte und Schutzregeln hängen am Zugang, nie am Namen. */
export const istPlatzhalterName = (p) => !String(p.vorname || "").trim()
  && /^Zugang \d+$|\(bitte umbenennen\)$/.test(String(p.nachname || ""));
export const uid = (p) => `${p}_${Math.random().toString(36).slice(2, 9)}`;
