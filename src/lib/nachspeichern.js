/* M-UI-1 (Pin src/module/kern.jsx, Betreiberentscheidung 2026-11-30): nach dem Speichern den Serverstand übernehmen.
   Hilfsfunktion für die Aktion branchenmoduleSetzen (src/app/aktionen/betrieb.js). Eigene Datei, weil src/app/aktionen/* nur
   Aktionsfabriken exportiert (pruefungen/wp39-app-aufbau.test.js). */
import * as SP from "../speicher.js";

/**
 * M-UI-1: Wartet, bis der Speicher-Effekt den Auftrag übergeben hat (höchstens ~2 s), schließt das Speichern ab und lädt den Serverstand
 * nach. serverstandNachladen (App.jsx) übernimmt ihn nur, wenn nichts mehr aussteht und der lokale Stand der zuletzt gesendete ist —
 * sonst bleibt der lokale Stand (keine Arbeit geht verloren).
 * @param {(spiegeln: (s: any) => any) => Promise<void>} nachladen
 * @param {{ warten?: (ms: number) => Promise<void>, ausstehend?: () => boolean, abschliessen?: () => Promise<void> }} [o]
 */
export async function nachSpeichernNachladen(nachladen, { warten = (ms) => new Promise((r) => setTimeout(r, ms)),
  ausstehend = SP.schreibenAusstehend, abschliessen = SP.schreibenAbschliessen } = {}) {
  for (let i = 0; i < 40 && !ausstehend(); i++) await warten(50);
  await abschliessen();
  await nachladen((s) => s);
}
