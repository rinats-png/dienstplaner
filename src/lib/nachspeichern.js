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

/**
 * Wartet nach einem mUpd-Aufruf auf die Server-Bestätigung (wie src/app/aktionen/plan.js).
 * Ohne aktive Serversitzung gilt die Änderung sofort als bestätigt.
 * @param {(bestand: any) => boolean} erkennt
 * @param {{ fehlerText?: string, offenText?: string, unbestaetigtText?: string, onErfolg?: () => void, onFehler?: (msg: string) => void }} [o]
 * @returns {Promise<{ ok: true } | { ok: false, fehler: string }>}
 */
export function warteAufSpeicherAck(erkennt, {
  fehlerText = "Die Änderung ließ sich nicht speichern.",
  offenText = "Die Änderung ist noch nicht gespeichert. Bitte die Meldung oben beachten.",
  unbestaetigtText = "Die Änderung ist noch nicht bestätigt. Bitte prüfen und erneut versuchen.",
  onErfolg,
  onFehler,
} = {}) {
  if (!SP.angemeldet()) {
    if (onErfolg) onErfolg();
    return Promise.resolve({ ok: true });
  }
  return new Promise((resolve) => {
    let fertig = false;
    const abschluss = (wert) => { if (!fertig) { fertig = true; resolve(wert); } };
    const meldeFehler = (nachricht) => {
      const msg = nachricht || fehlerText;
      if (onFehler) onFehler(msg);
      abschluss({ ok: false, fehler: msg });
    };
    SP.bestaetigungErwarten(
      erkennt,
      () => { if (onErfolg) onErfolg(); abschluss({ ok: true }); },
      () => {
        if (fertig) return;
        const lage = SP.ausstehend();
        meldeFehler(lage && (lage.grund || lage.text));
      }
    );
    (async () => {
      /* Der Speicher-Effekt übergibt den Auftrag erst nach dem Zeichnen (wie assistenz.js). */
      for (let i = 0; i < 40 && !SP.schreibenAusstehend() && !SP.ausstehend(); i += 1)
        await new Promise((ok) => setTimeout(ok, 50));
      if (fertig) return;
      await SP.schreibenAbschliessen();
      if (fertig) return;
      if (SP.ausstehend()) {
        const lage = SP.ausstehend();
        meldeFehler(lage && (lage.grund || lage.text));
        return;
      }
      if (SP.schreibenAusstehend()) { meldeFehler(offenText); return; }
      meldeFehler(unbestaetigtText);
    })();
  });
}
