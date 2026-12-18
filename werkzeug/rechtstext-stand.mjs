#!/usr/bin/env node
/* Vorprüfung für die Freigabe eines Rechtstextstands (nur lesend, ändert nichts, gibt keine Textinhalte aus).
   Zeigt je angezeigtem Pflichttext die offenen Marken, die Prüfsumme der angezeigten Texte und die drei Stellen, die der
   Betreiber nach der rechtlichen Freigabe von Hand setzt (docs/SELBSTSTART-SCHALTER.md). Setzt selbst nichts.
   Aufruf: node werkzeug/rechtstext-stand.mjs */
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { RECHTSTEXTE_ANGEZEIGT } from "../src/rechtstexte-anzeige.js";
import { RECHTSTEXT_REVISION, RECHTSTEXT_PRUEFSUMME, RECHTSTEXT_STAND, RECHTSTEXTE_PFLICHT } from "../src/lib/rechtstext-stand.js";
import { FREIGEGEBENER_STAND } from "../server/lib/einwilligung.mjs";

const DATEI = { impressum: "impressum", datenschutz: "datenschutz", agb: "agb", avv: "auftragsverarbeitung", vvz: "verarbeitungsverzeichnis" };
const REIHENFOLGE = ["impressum", "datenschutz", "agb", "avv", "vvz"];          // wie ALLE_RECHTSTEXTE in src/rechtstexte.jsx
const MARKE = /\[BEISPIEL-|\[ZU_KLAEREN|Status:\s*ENTWURF/gi;                    // wie hatPlatzhalter
const angezeigt = REIHENFOLGE.filter((id) => RECHTSTEXTE_ANGEZEIGT.includes(id));
const text = (id) => readFileSync(new URL(`../rechtliches/${DATEI[id]}.md`, import.meta.url), "utf8");
let offen = 0;
console.log(`FREIGEGEBENER_STAND im Code: ${FREIGEGEBENER_STAND === null ? "null (geschlossen)" : FREIGEGEBENER_STAND}`);
for (const id of RECHTSTEXTE_PFLICHT) {
  const da = angezeigt.includes(id);
  const n = da ? (text(id).match(MARKE) || []).length : null;
  if (!da || n) offen++;
  console.log(`Pflichttext ${id}: ${da ? `angezeigt, ${n} offene Marken` : "NICHT angezeigt (Kennung in src/rechtstexte-anzeige.js eintragen, sonst bleibt das Formular zu)"}`);
}
const h = createHash("sha256");
for (const id of angezeigt) h.update(text(id));
const summe = h.digest("hex").slice(0, 8);
console.log(`Prüfsumme der angezeigten Texte (${angezeigt.join(", ")}): ${summe} — in src/lib/rechtstext-stand.js: ${RECHTSTEXT_PRUEFSUMME}${summe === RECHTSTEXT_PRUEFSUMME ? "" : " (weicht ab: nachziehen)"}`);
console.log(`Stand, den die Oberfläche zustimmen lässt: ${RECHTSTEXT_REVISION}-${summe}  (jetzt eingetragen: ${RECHTSTEXT_STAND})`);
console.log(`Zu setzen nach der Rechtsfreigabe: FREIGEGEBENER_STAND = "${RECHTSTEXT_REVISION}-${summe}" in server/lib/einwilligung.mjs`);
console.log(offen ? `NICHT bereit: ${offen} Pflichttext(e) offen oder nicht angezeigt.` : "Pflichttexte frei von Marken und angezeigt: bereit für den Eintrag des Stands.");
process.exit(offen ? 1 : 0);
