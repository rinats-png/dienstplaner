/* W3 (Befund M-UI-1): Wann und Wer eines Branchenmoduls setzt der Server (server/lib/branchenmodule.mjs: eingeschaltetAm,
   mitbestimmung.bestaetigtAm). Trägt ein gerade gespeicherter Stand ein eingeschaltetes Modul ohne diese Felder, kennt die
   Oberfläche den gespeicherten Stand noch nicht — App.jsx lädt ihn nach dem Speichern nach (serverstandNachladen), statt bis
   zum Neuladen „ohne Bestätigung der Mitbestimmung — wirkt nicht“ zu zeigen. Rein, ohne Ablage. */
import { beiGespeichert } from "../speicher.js";

const istObjekt = (x) => !!x && typeof x === "object" && !Array.isArray(x);

/** Fehlen einem gesendeten Bestand Serverfelder eines eingeschalteten Moduls? @param {any} bestand */
export function modulstandNachladen(bestand) {
  const mandanten = istObjekt(bestand) && Array.isArray(bestand.mandanten) ? bestand.mandanten : [];
  return mandanten.some((m) => {
    const bm = istObjekt(m) && istObjekt(m.einstellungen) && istObjekt(m.einstellungen.branchenmodule) ? m.einstellungen.branchenmodule : {};
    return Object.values(bm).some((e) => istObjekt(e) && (
      (e.an === true && typeof e.eingeschaltetAm !== "string")
      || (istObjekt(e.mitbestimmung) && e.mitbestimmung.bestaetigt === true && typeof e.mitbestimmung.bestaetigtAm !== "string")));
  });
}

/**
 * Nach jedem gelungenen Speichern: fehlen Serverfelder eines eingeschalteten Moduls, den gespeicherten Stand nachladen
 * (App.jsx serverstandNachladen — lädt nur ohne ausstehende Arbeit, sonst bleibt der lokale Stand). Erst nach dem Abschluss
 * des Schreibvorgangs (speicher.js zählt ihn danach ab), daher setTimeout. Aufruf einmal je Aktionsobjekt in App.jsx.
 * @param {(spiegeln: (s: any) => any) => Promise<void>} nachladen
 * @param {(fn: null | ((b: any) => void)) => void} [anmelden]
 */
export function modulstandBeobachten(nachladen, anmelden = beiGespeichert) {
  anmelden((b) => { if (modulstandNachladen(b)) setTimeout(() => { nachladen((s) => s); }, 0); });
}
