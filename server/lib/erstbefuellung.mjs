/* ==========================================================================
   ERSTBEFÜLLUNG UND BINDUNG DER ZUGANGSCODES

   Bis Oktober 2026 entstand ein Raum, indem der erste Client, der mit einem
   Code hineinkam, den ganzen Bestand schrieb — in Demo- und Testräumen den
   Startbestand aus der Oberfläche. Wer als Erster schrieb, bestimmte damit
   Anzahl, Kennungen und Reihenfolge der Betriebe, und Zugangscodes zeigten
   nur über die Position (`betrieb`) auf ihren Betrieb.

   Jetzt:
   - Einen leeren Raum befüllt nur der Betreiber über /api/bestand-anlegen,
     geprüft wie jeder Bestand und — für die Demo — gegen die feste Gestalt
     unten. Normale Rollen bekommen für einen leeren Raum weder einen Code
     (einrichten.mjs) noch einen Schreibweg (rechte.mjs).
   - Ein Zugangscode trägt neben der Position die Kennung seines Betriebs.
     Weichen beide voneinander ab, gilt der Code nicht — dieselbe Prüfung
     wie bei Sitzungen aus einem Konto (arbeitssitzung.mjs).
   ========================================================================== */

import { baueLeerenBetrieb } from "./leerbetrieb.mjs";
import { eigenerMandant } from "./rechte.mjs";
import { betriebeOhneAbrechnungsgrund } from "./paketstand.mjs";
import { bindungEntwertet, spaetester } from "./betriebsfolge.mjs";

/* Die drei Demobetriebe — Kennungen und Reihenfolge sind fest. Den Inhalt
   erzeugt bis auf Weiteres die Oberfläche (startbestand() in src/App.jsx);
   ein rein serverseitiger Demo-Generator ist ein offener Punkt. */
export const DEMO_KENNUNGEN = ["m-nordwacht", "m-lindenhof", "m-steinbach"];

/** Hat ein Bestand genau die Gestalt der Demo? Gibt null oder den Grund zurück. */
export function demoGestaltPruefen(bestand) {
  const liste = bestand && Array.isArray(bestand.mandanten) ? bestand.mandanten : null;
  if (!liste) return "Die Demo hat keine Betriebe.";
  if (liste.length !== DEMO_KENNUNGEN.length)
    return `Die Demo hat genau ${DEMO_KENNUNGEN.length} Betriebe, nicht ${liste.length}.`;
  for (let i = 0; i < DEMO_KENNUNGEN.length; i++) {
    const id = liste[i] && liste[i].id;
    if (id !== DEMO_KENNUNGEN[i])
      return `An Stelle ${i} steht „${id}“, erwartet „${DEMO_KENNUNGEN[i]}“.`;
  }
  return null;
}

/**
 * Review N-D: Die Demo bringt ihre Beispielpakete mit, aber keinen Abrechnungsgrund. Die Regel steht in
 * paketstand.mjs (betriebeOhneAbrechnungsgrund); der Rest des Betriebs bleibt.
 */
export const demoOhneVertrag = betriebeOhneAbrechnungsgrund;

/* Die kleinen Vorlagen erzeugt der Server selbst — ein Betrieb, ohne
   Beispieldaten, mit dem Raumnamen als Kennung (wie /starten). */
export const VORLAGEN = ["leer", "test", "demo"];

/** Bestand für die Vorlage „leer" oder „test".
    @param {string} vorlage
    @param {{raum?: string, name?: string, branche?: string, land?: string}} [angaben] */
export function vorlageBestand(vorlage, { raum, name, branche, land } = {}) {
  if (vorlage === "test")
    return baueLeerenBetrieb({ name: name || "Testbetrieb", branche: branche || "sonstiges",
      land: land || "HE", raum, tarif: "basis" });
  if (vorlage === "leer")
    return baueLeerenBetrieb({ name: name || "Neuer Betrieb", branche: branche || "sonstiges",
      land: land || "HE", raum });
  return null;
}

/** Zeigt die Position eines Codes oder einer Sitzung noch auf den Betrieb
    mit dieser Kennung? Gibt null zurück oder „mandant-fehlt“ /
    „mandant-verschoben“ — dieselbe Zuordnung wie beim Lesen (eigenerMandant). */
export function mandantPruefen(bestand, betrieb, mandantId) {
  const m = eigenerMandant(bestand, { betrieb });
  if (!m) return "mandant-fehlt";
  if (String(m.id) !== String(mandantId)) return "mandant-verschoben";
  return null;
}

/** W225: Die Stelle des Betriebs mit dieser Kennung — nur wenn sie im Raum genau einmal vorkommt, sonst null. */
export function stelleDerKennung(bestand, mandantId) {
  const liste = bestand && Array.isArray(bestand.mandanten) ? bestand.mandanten : [];
  if (typeof mandantId !== "string" || !mandantId) return null;
  const treffer = [];
  liste.forEach((m, i) => { if (m && typeof m === "object" && m.id === mandantId) treffer.push(i); });
  return treffer.length === 1 ? treffer[0] : null;
}

/**
 * Die Bindung eines Zugangscodes beim Anmelden.
 *
 * - Betreiber: kein Betrieb, keine Bindung.
 * - Raum ohne Bestand: nichts zu binden (der Raum ist nicht eingerichtet).
 * - Code mit Kennung: maßgeblich ist allein die Kennung (W225, Betreibervorgabe 07.12.). Steht sie genau einmal im
 *   Raum, gilt ihre JETZIGE Stelle (`betrieb`) — auch nach Löschen oder Umsortieren davor; die gespeicherte Stelle ist
 *   nur noch ein Hinweis. Fehlt sie, steht sie doppelt, oder wurde der Betrieb nach der Bindung des Codes entfernt
 *   (betriebsfolge.mjs, auch wenn er wieder eingefügt ist): kein Zugang.
 * - Code ohne Kennung in einem Raum mit genau einem Betrieb an Position 0, gebunden nach der letzten Änderung der
 *   Betriebsliste: eindeutig — die Kennung wird ergänzt (migrieren: true).
 * - Code ohne Kennung sonst (mehrere Betriebe, eine andere Stelle als 0, Liste seither geändert): nicht raten, kein
 *   Zugang (W225, fail-closed). Bis W225 galt er weiter über die Position — im Demoraum öffneten so zwei Zugänge den
 *   jeweils anderen Betrieb. Binden lässt er sich nur nach Prüfung durch einen Menschen (/einrichten/bindung).
 *
 * @returns {{ ok: boolean, mandantId: (string|null), betrieb?: number, migrieren?: boolean, grund?: string }}
 */
export function codeBindung(bestand, eintrag) {
  if (!eintrag || eintrag.rolle === "betreiber") return { ok: true, mandantId: null, betrieb: eintrag ? eintrag.betrieb ?? 0 : 0 };
  const liste = bestand && Array.isArray(bestand.mandanten) ? bestand.mandanten : [];
  if (!liste.length) return { ok: true, mandantId: null, betrieb: eintrag.betrieb ?? 0 };
  const betrieb = eintrag.betrieb ?? 0;
  const seit = spaetester(eintrag.angelegt, eintrag.gebunden);
  if (eintrag.mandantId) {
    const stelle = stelleDerKennung(bestand, eintrag.mandantId);
    if (stelle === null)
      return { ok: false, mandantId: null, grund: liste.some((m) => m && m.id === eintrag.mandantId) ? "mandant-doppelt" : "mandant-fehlt" };
    const ent = bindungEntwertet(bestand, eintrag.mandantId, seit);
    if (ent) return { ok: false, mandantId: null, grund: ent };
    return { ok: true, mandantId: eintrag.mandantId, betrieb: stelle };
  }
  if (!ohneKennungEindeutig(bestand, betrieb)) return { ok: false, mandantId: null, grund: "ohne-kennung-mehrdeutig" };
  const ent = bindungEntwertet(bestand, null, seit);
  if (ent) return { ok: false, mandantId: null, grund: ent };
  const id = liste[0] && liste[0].id;
  if (typeof id === "string" && id) return { ok: true, mandantId: id, betrieb: 0, migrieren: true };
  /* Der einzige Betrieb hat (noch) keine Kennung: eindeutig, aber nichts zu binden — wie bisher. */
  return { ok: true, mandantId: null, betrieb: 0 };
}

/** W225: Zeigt ein Zugang oder eine Sitzung OHNE Kennung eindeutig auf einen Betrieb? Eindeutig heißt: genau ein
    Betrieb im Raum und die Stelle ist 0 (oder fehlt). Alles andere wäre geraten. */
export function ohneKennungEindeutig(bestand, betrieb) {
  const liste = bestand && Array.isArray(bestand.mandanten) ? bestand.mandanten : [];
  const i = betrieb === undefined || betrieb === null ? 0 : Number(betrieb);
  return liste.length === 1 && i === 0 && !!liste[0] && typeof liste[0] === "object";
}

/** Den Betrieb für einen neuen Code bestimmen: Position gültig, Kennung
    eindeutig. Gibt { betrieb, mandantId } oder { grund } zurück. */
export function betriebFuerNeuenCode(bestand, betrieb) {
  const liste = bestand && Array.isArray(bestand.mandanten) ? bestand.mandanten : [];
  if (!liste.length) return { grund: "Raum ist noch nicht eingerichtet." };
  const i = betrieb === undefined || betrieb === null ? 0 : Number(betrieb);
  if (!Number.isInteger(i) || i < 0 || i >= liste.length)
    return { grund: `Einen Betrieb an Stelle ${betrieb} gibt es in diesem Raum nicht.` };
  const id = liste[i] && liste[i].id;
  if (typeof id !== "string" || !id || liste.filter((m) => m && m.id === id).length !== 1)
    return { grund: "Der Betrieb an dieser Stelle hat keine eindeutige Kennung." };
  return { betrieb: i, mandantId: id };
}

/** Trockenlauf für die Bindung alter Codes: was wäre die Zuordnung? */
export function bindungsVorschau(bestand, zugaenge) {
  const liste = bestand && Array.isArray(bestand.mandanten) ? bestand.mandanten : [];
  return zugaenge.map((z) => {
    const i = Number(z.betrieb ?? 0);
    const m = Number.isInteger(i) && i >= 0 && i < liste.length ? liste[i] : null;
    return { kennung: z.kennung, name: z.name || null, rolle: z.rolle || null,
      betrieb: z.betrieb ?? 0, mandantId: z.mandantId || null, gesperrt: !!z.gesperrt,
      aktuell: m ? { id: m.id || null, name: m.name || null } : null,
      passt: z.mandantId ? !!m && m.id === z.mandantId : null };
  });
}

/**
 * W225: Darf der Betreiber die Betriebsliste eines Raums so ändern? Gibt null oder den Grund der Absage zurück.
 *
 * Anlegen, Löschen (auch in der Mitte), Wiedereinfügen und Umsortieren bleiben erlaubt (Betreibervorgabe 07.12.).
 * Abgewiesen wird nur, was keine eindeutige Zuordnung mehr zuließe: Bei geänderter Folge braucht jeder Betrieb eine
 * nicht leere, im Raum eindeutige Kennung. Was die Änderung für bestehende Bindungen heißt, regelt nicht diese Prüfung:
 * - Zugänge, Sitzungen und Mitgliedschaften MIT Kennung folgen ihrer Kennung, nie der Stelle (codeBindung,
 *   betriebsauswahl); eine Sitzung mit veralteter Stelle endet (mandantPruefen) und entsteht beim nächsten Anmelden
 *   mit der richtigen Stelle neu.
 * - Ein entfernter Betrieb nimmt seine Bindungen mit, auch wenn er wieder eingefügt wird (betriebsfolge.mjs).
 * - Bindungen OHNE Kennung gelten nach jeder Änderung der Folge nicht mehr (betriebsfolge.mjs).
 * Den Verlauf schreibt bestandSchreiben unter der Raumsperre fort — auch für gleichzeitige Schreibvorgänge.
 *
 * @param {any} alt  gespeicherter Bestand (oder null)
 * @param {any} neu  der zu schreibende Bestand
 */
export function betriebslisteAenderung(alt, neu) {
  const ids = (b) => (b && Array.isArray(b.mandanten) ? b.mandanten : []).map((m) => (m && typeof m === "object" ? m.id : undefined));
  const neuIds = ids(neu);
  /* Bleibt die Folge gleich, ändert sich keine Zuordnung — auch ein alter Raum mit einem Betrieb ohne Kennung bleibt
     bearbeitbar. */
  if (alt && JSON.stringify(ids(alt)) === JSON.stringify(neuIds)) return null;
  if (neuIds.some((id) => typeof id !== "string" || !id))
    return "Jeder Betrieb braucht eine Kennung.";
  if (new Set(neuIds).size !== neuIds.length) return "Eine Betriebskennung kommt im Raum doppelt vor.";
  return null;
}

/** W225: betriebslisteAenderung für den Schreibweg der Betreiberkonsole (asynchron wie bisher). */
export async function betriebslisteAendernPruefen(_store, alt, neu, _raum) {
  return betriebslisteAenderung(alt, neu);
}
