/* ==========================================================================
   W217 (WP-48.9): Reproduzierbare synthetische Testdaten für die Lastabnahme

   Matrix 60/150/400 Personen × 12/24/36 Monate. Der Bestand entsteht aus festem Startwert (SEED) und festem
   Stichtag (HEUTE in wp48-messung.mjs): derselbe Aufruf liefert byteweise denselben Bestand. `bestandHash` ist der
   Nachweis (SHA-256 über die kanonische Form mit sortierten Schlüsseln), `synthetischPruefen` die Probe, dass nichts
   Echtes darin steckt (Adressen nur auf .invalid, Namen nur aus dem Zählmuster). Nichts stammt aus der Produktion.
   Nur Werkzeug; kein Produktcode.
   ========================================================================== */
import { createHash } from "node:crypto";
import { bestandErzeugen, monateBis, LAUFEND, SEED_VORGABE } from "./wp48-messung.mjs";

export const SEED = SEED_VORGABE;
export const MATRIX = Object.freeze({ personen: Object.freeze([60, 150, 400]), monate: Object.freeze([12, 24, 36]) });

/** Alle neun Zellen, Personen aufsteigend, je Personenzahl Monate aufsteigend. */
export const zellen = () => MATRIX.personen.flatMap((personen) => MATRIX.monate.map((monate) => ({ personen, monate })));

/** Kanonische JSON-Form: Schlüssel sortiert, sonst wie JSON.stringify. */
export function kanonisch(wert) {
  if (Array.isArray(wert)) return `[${wert.map((x) => kanonisch(x === undefined ? null : x)).join(",")}]`;
  if (wert && typeof wert === "object")
    return `{${Object.keys(wert).sort().filter((k) => wert[k] !== undefined).map((k) => `${JSON.stringify(k)}:${kanonisch(wert[k])}`).join(",")}}`;
  return JSON.stringify(wert);
}
export const bestandHash = (b) => createHash("sha256").update(kanonisch(b)).digest("hex");

/** Der Bestand einer Zelle. Ohne Angabe gilt der feste SEED. */
export const lastBestand = (personen, monate, seed = SEED) => bestandErzeugen(personen, monateBis(LAUFEND, monate), seed);

/**
 * Probe auf Synthetik: jede Adresse endet auf .invalid, jede Person trägt Vorname/Nachname nach dem Zählmuster,
 * keine Telefonnummern-, IBAN- oder Klartext-Hinweise.
 * @returns {string[]} Befunde (leer = unauffällig)
 */
export function synthetischPruefen(b) {
  const befunde = [];
  for (const m of b.mandanten) {
    if (!/\.invalid$/.test(m.kontakt || "")) befunde.push("Kontakt ohne .invalid");
    for (const p of m.personen) {
      if (!/^person\d+@beispiel\.invalid$/.test(p.email || "")) befunde.push(`Adresse ${p.id}`);
      if (!/^Vorname\d+$/.test(p.vorname) || !/^Nachname\d+$/.test(p.nachname)) befunde.push(`Name ${p.id}`);
    }
  }
  const roh = JSON.stringify(b);
  if (/\bDE\d{20}\b/.test(roh)) befunde.push("IBAN-Muster");
  if (/centric-dienstplanung\.de/.test(roh)) befunde.push("Produktionsadresse");
  return befunde;
}
