#!/usr/bin/env node
/* Vorprüfung für die Freigabe eines Rechtstextstands (nur lesend, ändert nichts, gibt keine Textinhalte aus).
   Zeigt je angezeigtem Pflichttext die offenen Marken, die Prüfsumme der angezeigten Texte und die drei Stellen, die der
   Betreiber nach der rechtlichen Freigabe von Hand setzt (docs/SELBSTSTART-SCHALTER.md). Setzt selbst nichts.
   Aufruf: node werkzeug/rechtstext-stand.mjs */
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { RECHTSTEXTE_ANGEZEIGT } from "../src/rechtstexte-anzeige.js";
import { RECHTSTEXT_REVISION, RECHTSTEXT_PRUEFSUMME, RECHTSTEXT_STAND, RECHTSTEXTE_PFLICHT } from "../src/lib/rechtstext-stand.js";
import { FREIGEGEBENER_STAND, istDemoStand } from "../server/lib/einwilligung.mjs";

const DATEI = { impressum: "impressum", datenschutz: "datenschutz", agb: "agb", avv: "auftragsverarbeitung", vvz: "verarbeitungsverzeichnis" };
const REIHENFOLGE = ["impressum", "datenschutz", "agb", "avv", "vvz"];          // wie ALLE_RECHTSTEXTE in src/rechtstexte.jsx
const MARKE = /\[BEISPIEL-|\[ZU_KLAEREN|Status:\s*ENTWURF/gi;                    // wie hatPlatzhalter
const markenAufschluesselung = (inhalt) => {
  const muster = [
    ["BEISPIEL", /\[BEISPIEL-/gi],
    ["ZU_KLAEREN", /\[ZU_KLAEREN/gi],
    ["Status: ENTWURF", /Status:\s*ENTWURF/gi],
  ];
  return muster.map(([name, re]) => `${name}: ${(inhalt.match(re) || []).length}`).join(", ");
};
const angezeigt = REIHENFOLGE.filter((id) => RECHTSTEXTE_ANGEZEIGT.includes(id));
const text = (id) => readFileSync(new URL(`../rechtliches/${DATEI[id]}.md`, import.meta.url), "utf8");
let offen = 0;
console.log(`FREIGEGEBENER_STAND im Code: ${FREIGEGEBENER_STAND === null ? "null (geschlossen)" : FREIGEGEBENER_STAND}`);
if (!RECHTSTEXTE_PFLICHT.length) {
  offen++;
  console.log("Pflichttextliste leer (fail-closed).");
}
for (const id of RECHTSTEXTE_PFLICHT) {
  const da = angezeigt.includes(id) && Object.hasOwn(DATEI, id);
  const inhalt = da ? text(id) : "";
  const n = da ? (inhalt.match(MARKE) || []).length : null;
  if (!da || n) offen++;
  console.log(`Pflichttext ${id}: ${da ? `angezeigt, ${n} offene Marken (${markenAufschluesselung(inhalt)})` : "NICHT angezeigt (Kennung in src/rechtstexte-anzeige.js eintragen, sonst bleibt das Formular zu)"}`);
}
const h = createHash("sha256");
for (const id of angezeigt) h.update(text(id));
const summe = h.digest("hex").slice(0, 8);
const sollStand = `${RECHTSTEXT_REVISION}-${summe}`;
if (summe !== RECHTSTEXT_PRUEFSUMME) offen++;
if (FREIGEGEBENER_STAND !== null && (istDemoStand(FREIGEGEBENER_STAND) || FREIGEGEBENER_STAND !== sollStand)) offen++;
console.log(`Prüfsumme der angezeigten Texte (${angezeigt.join(", ")}): ${summe} — in src/lib/rechtstext-stand.js: ${RECHTSTEXT_PRUEFSUMME}${summe === RECHTSTEXT_PRUEFSUMME ? "" : " (weicht ab: nachziehen)"}`);
console.log(`Stand, den die Oberfläche zustimmen lässt: ${sollStand}  (jetzt eingetragen: ${RECHTSTEXT_STAND})`);
if (FREIGEGEBENER_STAND !== null && istDemoStand(FREIGEGEBENER_STAND)) {
  console.log("FREIGEGEBENER_STAND ist ein DEMO-Stand (unzulässig als Rechtsfreigabe).");
} else if (FREIGEGEBENER_STAND !== null && FREIGEGEBENER_STAND !== sollStand) {
  console.log(`FREIGEGEBENER_STAND weicht vom aktuellen Stand ${sollStand} ab.`);
}
console.log(`Zu setzen nach der Rechtsfreigabe: FREIGEGEBENER_STAND = "${sollStand}" in server/lib/einwilligung.mjs`);
console.log(offen ? `NICHT bereit: ${offen} Prüfung(en) offen, abweichend oder nicht angezeigt.` : "Pflichttexte frei von Marken, Prüfsumme und Stand konsistent: bereit für den Eintrag des Stands.");
process.exit(offen ? 1 : 0);
