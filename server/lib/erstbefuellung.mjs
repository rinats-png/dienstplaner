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
import { alleKontenStreng } from "./konten.mjs";
import { mitgliedschaftenDesRaumsStreng } from "./accounts.mjs";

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
      land: land || "HE", raum });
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

/**
 * Die Bindung eines Zugangscodes beim Anmelden.
 *
 * - Betreiber: kein Betrieb, keine Bindung.
 * - Raum ohne Bestand: nichts zu binden (der Raum ist nicht eingerichtet).
 * - Code mit Kennung: sie muss zur Position passen, sonst kein Zugang.
 * - Code ohne Kennung in einem Raum mit genau einem Betrieb an Position 0:
 *   eindeutig — die Kennung wird ergänzt (migrieren: true).
 * - Code ohne Kennung sonst (mehrere Betriebe, eine andere Stelle als 0,
 *   ein Betrieb ohne Kennung): nicht raten, kein Zugang (W225, fail-closed).
 *   Bis W225 galt er weiter über die Position — im Demoraum öffneten so
 *   zwei Zugänge den jeweils anderen Betrieb, und nach dem Löschen oder
 *   Umsortieren von Betrieben hätte ein solcher Code einen anderen Betrieb
 *   desselben Raums geöffnet. Binden lässt er sich nur nach Prüfung durch
 *   einen Menschen (/einrichten/bindung).
 *
 * @returns {{ ok: boolean, mandantId: (string|null), migrieren?: boolean, grund?: string }}
 */
export function codeBindung(bestand, eintrag) {
  if (!eintrag || eintrag.rolle === "betreiber") return { ok: true, mandantId: null };
  const liste = bestand && Array.isArray(bestand.mandanten) ? bestand.mandanten : [];
  if (!liste.length) return { ok: true, mandantId: null };
  const betrieb = eintrag.betrieb ?? 0;
  if (eintrag.mandantId) {
    const grund = mandantPruefen(bestand, betrieb, eintrag.mandantId);
    return grund ? { ok: false, mandantId: null, grund } : { ok: true, mandantId: eintrag.mandantId };
  }
  if (!ohneKennungEindeutig(bestand, betrieb)) return { ok: false, mandantId: null, grund: "ohne-kennung-mehrdeutig" };
  const id = liste[0] && liste[0].id;
  if (typeof id === "string" && id) return { ok: true, mandantId: id, migrieren: true };
  /* Der einzige Betrieb hat (noch) keine Kennung: eindeutig, aber nichts zu binden — wie bisher. */
  return { ok: true, mandantId: null };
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
 * Bleibt die Folge der Kennungen gleich, gibt es nichts zu prüfen. Sonst:
 * 1. Jeder Betrieb braucht eine nicht leere, im Raum eindeutige Kennung.
 * 2. Gibt es im Raum einen nutzbaren Zugang OHNE Kennung (nicht gesperrt, nicht abgelaufen, kein Betreiber), wird nichts
 *    geändert: Er findet seinen Betrieb nur über die Stelle. Erst binden (/einrichten/bindung).
 * 3. Verschiebt die Änderung die Stelle eines BLEIBENDEN Betriebs (Löschen davor, Umsortieren, Voranstellen), wird nur
 *    geändert, wenn auf diesen Betrieb kein nutzbarer Zugang und keine aktive Mitgliedschaft zeigt. Beide prüfen bei
 *    Anmeldung und je Anfrage Stelle UND Kennung (mandantPruefen, betriebsauswahl) — sie wären sonst ausgesperrt
 *    (Opus-Review W225, Auflage 1: a, b, c gebunden, a gelöscht). Bis zur Bindung allein über die Kennung (offen).
 *    Frei bleiben: Anhängen am Ende, Löschen am Ende (KIPP-4), Löschen in einem Raum ohne Kundenzugänge
 *    (Betreiberkonsole: Mandant löschen nach der Raumlöschung).
 * Ein gelöschter Betrieb nimmt seine Zugänge mit: Sie finden ihn nicht mehr (mandant-fehlt, fail-closed).
 *
 * @param {any} alt  gespeicherter Bestand (oder null)
 * @param {any} neu  der zu schreibende Bestand
 * @param {Record<string, any>|null} konten  alle Zugänge (Schlüssel → Eintrag); null nur bei gleicher Folge
 * @param {string} raum
 * @param {number} [jetztMs]
 * @param {any[]} [mitglieder]  Mitgliedschaften des Raums (alle Status)
 */
export function betriebslisteAenderung(alt, neu, konten, raum, jetztMs = Date.now(), mitglieder = []) {
  const ids = (b) => (b && Array.isArray(b.mandanten) ? b.mandanten : []).map((m) => (m && typeof m === "object" ? m.id : undefined));
  const neuIds = ids(neu);
  const altIds = alt ? ids(alt) : [];
  /* Bleibt die Folge gleich, ändert sich keine Zuordnung — auch ein alter Raum mit einem Betrieb ohne Kennung bleibt
     bearbeitbar. */
  if (alt && JSON.stringify(altIds) === JSON.stringify(neuIds)) return null;
  if (neuIds.some((id) => typeof id !== "string" || !id))
    return "Jeder Betrieb braucht eine Kennung.";
  if (new Set(neuIds).size !== neuIds.length) return "Eine Betriebskennung kommt im Raum doppelt vor.";
  if (!alt) return null;
  const nutzbar = Object.values(konten || {}).filter((k) => k && typeof k === "object" && k.bestand === raum
    && k.rolle !== "betreiber" && !k.gesperrt && !(k.laeuftAb && !(new Date(k.laeuftAb).getTime() >= jetztMs)));
  const offen = nutzbar.filter((k) => !k.mandantId).length;
  if (offen)
    return `In diesem Raum gibt es ${offen} Zugang/Zugänge ohne Betriebskennung. Erst binden (/einrichten/bindung), dann Betriebe ändern.`;
  const verschoben = new Set(altIds.filter((id, i) => neuIds.includes(id) && neuIds.indexOf(id) !== i));
  if (!verschoben.size) return null;
  const betroffen = nutzbar.filter((k) => verschoben.has(k.mandantId)).length
    + (Array.isArray(mitglieder) ? mitglieder : []).filter((m) => m && m.status === "aktiv" && verschoben.has(m.mandantId)).length;
  return betroffen
    ? `Die Änderung verschiebt die Stelle von ${verschoben.size} Betrieb(en) mit ${betroffen} Zugang/Zugängen bzw. Mitgliedschaften. Löschen nur am Ende oder in Räumen ohne Kundenzugänge; Umsortieren erst mit der Bindung allein über die Kennung.`
    : null;
}

/** W225: betriebslisteAenderung mit den Zugängen und Mitgliedschaften des Raums aus der Ablage. Ein Lesefehler wird
    weitergereicht (→ 5xx, nichts geschrieben), nie als „keine Zugänge“ gewertet. */
export async function betriebslisteAendernPruefen(store, alt, neu, raum) {
  return betriebslisteAenderung(alt, neu, await alleKontenStreng(store), raum, Date.now(),
    await mitgliedschaftenDesRaumsStreng(store, raum));
}
