#!/usr/bin/env node
/* ==========================================================================
   BEREITSCHAFT ROLLEN-ZWEIFAKTORPFLICHT (E-16) — nur lesend

   Vor dem Einschalten von CENTRIC_ROLLEN_ZWEIFAKTOR_PFLICHT=1 (setzt nur der
   Betreiber): Wird jemand dauerhaft ausgesperrt? Logik in
   server/lib/zweifaktor-bereitschaft.mjs; Eingabe, Live-Schutz und
   Abdruck wie werkzeug/erkennung-gestrandete-betriebe.mjs (gleiche Regeln:
   nur Sicherung oder Kopie, nie die laufende Ablage, nichts wird
   geschrieben, kein Pfeffer nötig).

     node werkzeug/zweifaktor-bereitschaft.mjs --sicherung <Ordner>
     node werkzeug/zweifaktor-bereitschaft.mjs --daten <Ordner> --kopie [--json]

   Ausgabe: nur Zahlen je Rolle. Ausgang 0 = einschaltbar (kein Konto ohne
   Einrichtungsweg), 2 = nicht einschaltbar, 1 = Lese-/Prüffehler, 3 = abgelehnt.
   Nachweis: docs/acc45/E16-ZWEIFAKTOR-BEREITSCHAFT.md
   ========================================================================== */

import path from "node:path";
import { pathToFileURL, fileURLToPath } from "node:url";
import { lesendeAblage, eingabeBestimmen, abdruck, ErkennungsFehler, AUSGANG } from "./erkennung-gestrandete-betriebe.mjs";
import { zweifaktorBereitschaft } from "../server/lib/zweifaktor-bereitschaft.mjs";

const HILFE = "node werkzeug/zweifaktor-bereitschaft.mjs (--sicherung <Ordner> | --daten <Ordner> --kopie) [--json]";

function argumente(argv) {
  /** @type {Record<string, string|boolean>} */ const o = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--hilfe" || a === "-h") o.hilfe = true;
    else if (a === "--json" || a === "--kopie") o[a.slice(2)] = true;
    else if (a === "--sicherung" || a === "--daten") o[a.slice(2)] = String(argv[++i] || "");
    else throw new ErkennungsFehler("Unbekannte Angabe. " + HILFE, AUSGANG.ABGELEHNT);
  }
  return o;
}

export function alsText(e) {
  const z = (o) => Object.entries(o).map(([r, n]) => `${r} ${n}`).join(", ");
  return [
    `Pflicht einschaltbar: ${e.einschaltbar ? "JA" : "NEIN"}`,
    `Zugangscodes mit Faktor: ${z(e.zugangscodes.mitFaktor)}`,
    `Zugangscodes ohne Faktor (richten beim nächsten Anmelden mit dem Code ein): ${z(e.zugangscodes.ohneFaktor)}`,
    `Konten mit Faktor: ${z(e.konten.mitFaktor)}`,
    `Konten ohne Faktor: ${z(e.konten.ohneFaktor)}`,
    `  davon mit offenem Ersteinrichtungscode: ${e.konten.wegOffenerCode}`,
    `  davon Code durch die Leitung möglich: ${e.konten.wegDurchLeitung}`,
    `  OHNE Weg — Leitung ohne Code (Betreiber: werkzeug/ersteinrichtungscode-neu.mjs): ${e.konten.ohneWeg.leitungOhneCode}`,
    `  OHNE Weg — Betrieb ohne Leitung mit Faktor: ${e.konten.ohneWeg.ohneLeitungMitFaktor}`,
    `  OHNE Weg — Mitgliedschaftsrolle weicht von Personalrolle ab: ${e.konten.ohneWeg.rolleAbweichend}`,
    ...(e.konten.ohneWeg.ruecksprungSperre
      ? [`  OHNE Weg — Rücksprungsperre (Betreiber: werkzeug/kontofaktor-uebergeben.mjs): ${e.konten.ohneWeg.ruecksprungSperre}`]
      : []),
    `Nicht auswertbar: ${e.unklar}`,
  ].join("\n") + "\n";
}

export async function main(argv, { aus = (s) => process.stdout.write(s), fehler = (s) => process.stderr.write(s + "\n"), env = process.env } = {}) {
  try {
    const o = argumente(argv);
    if (o.hilfe) { aus(HILFE + "\n"); return 0; }
    const ein = await eingabeBestimmen({ sicherung: typeof o.sicherung === "string" ? o.sicherung : undefined,
      daten: typeof o.daten === "string" ? o.daten : undefined, kopie: o.kopie === true, env });
    const vorher = await abdruck(ein.eingabe);
    const erg = await zweifaktorBereitschaft(lesendeAblage(path.join(ein.wurzel, "centric")));
    if ((await abdruck(ein.eingabe)) !== vorher)
      throw new ErkennungsFehler("Die Eingabe hat sich während des Laufs verändert. Ergebnis verworfen.", AUSGANG.FEHLER_ODER_UNKLAR);
    aus(o.json ? JSON.stringify(erg, null, 2) + "\n" : alsText(erg));
    return erg.unklar ? AUSGANG.FEHLER_ODER_UNKLAR : erg.einschaltbar ? 0 : 2;
  } catch (e) {
    if (e instanceof ErkennungsFehler) { fehler(`FEHLER: ${e.message}`); return e.code; }
    fehler(`FEHLER: unerwarteter Fehler (${/** @type {any} */ (e)?.name || "Error"}). Nichts geschrieben.`);
    return AUSGANG.FEHLER_ODER_UNKLAR;
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href
  && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  process.exitCode = await main(process.argv.slice(2));
}
