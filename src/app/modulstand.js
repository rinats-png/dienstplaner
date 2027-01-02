/* W3 (Befund M-UI-1): Wann und Wer eines Branchenmoduls setzt der Server (server/lib/branchenmodule.mjs: eingeschaltetAm,
   mitbestimmung.bestaetigtAm). Trägt ein gerade gespeicherter Stand ein eingeschaltetes Modul ohne diese Felder, kennt die
   Oberfläche den gespeicherten Stand noch nicht — App.jsx lädt ihn nach dem Speichern nach (serverstandNachladen), statt bis
   zum Neuladen „ohne Bestätigung der Mitbestimmung — wirkt nicht“ zu zeigen. Rein, ohne Ablage. */
import { beiGespeichert, beiSpeicherhinweis } from "../speicher.js";

const istObjekt = (x) => !!x && typeof x === "object" && !Array.isArray(x);

/** Fehlen einem gesendeten Bestand Serverfelder eines eingeschalteten Moduls? @param {any} bestand */
export function modulstandNachladen(bestand) {
  const mandanten = istObjekt(bestand) && Array.isArray(bestand.mandanten) ? bestand.mandanten : [];
  return mandanten.some((m) => {
    /* § 5 Abs. 2 ArbZG: ohne „am“ vom Server gilt die Ausnahme in der Planung der Oberfläche noch nicht (sie bliebe gesperrt). */
    const abs2 = istObjekt(m) && istObjekt(m.einstellungen) ? m.einstellungen.ruhezeitAusnahmeAbs2 : null;
    if (istObjekt(abs2) && typeof abs2.am !== "string") return true;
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
export function modulstandBeobachten(nachladen, anmelden = beiGespeichert, melde = null, hinweisAnmelden = beiSpeicherhinweis) {
  anmelden((b) => { if (modulstandNachladen(b)) setTimeout(() => { nachladen((s) => s); }, 0); });
  /* W188 X1: Plandaten jenseits der Frist hat der Server nicht übernommen — Meldung, dann den gespeicherten Stand nachladen, damit die
     verworfene Zeile nicht lokal als gespeichert stehen bleibt (nachladen übernimmt nur ohne ausstehende Arbeit; sonst beim nächsten Mal). */
  if (typeof melde === "function") hinweisAnmelden((h) => {
    if (!h) return;
    /* E-K1: Anträge, bei denen der Stand des Servers gilt — die Sätze nennen es, der gespeicherte Stand wird nachgeladen. */
    if (Array.isArray(h.saetze) && h.saetze.length) {
      try { melde(h.saetze.join(" ")); } catch { /* Anzeige */ }
      setTimeout(() => { nachladen((s) => s); }, 0);
    }
    if (!(h.fristVerworfen > 0)) return;
    try { melde(speicherhinweisText(h)); } catch { /* Anzeige */ }
    setTimeout(() => { nachladen((s) => s); }, 0);
  });
}

/** W188 X1: verständlicher Text zum Hinweis des Servers. @param {{ fristVerworfen: number }} h */
export function speicherhinweisText(h) {
  const n = h.fristVerworfen;
  return `${n} ${n === 1 ? "Eintrag lag" : "Einträge lagen"} vor dem Beginn der Aufbewahrungsfrist und ${n === 1 ? "war" : "waren"} schon gelöscht — `
    + `${n === 1 ? "er wurde" : "sie wurden"} nicht gespeichert. Der gespeicherte Stand wird geladen, sobald keine ungespeicherte Arbeit aussteht; sonst erst nach dem nächsten Speichern.`;
}
