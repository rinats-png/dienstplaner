/* ==========================================================================
   INTELLIGENCE — NÄCHTLICHER BATCH-LAUF F4/F11/F12 (WP-I29 Teil 2, dunkel, nicht verdrahtet)

   Verbindet die Bausteine zu EINEM Lauf über alle Betriebe, den später ein Zeitgeber des Servers aufrufen kann:
     leitstandStapel (Rollensicht → Einträge, nur Ereignisse) → erzeugeBatchLauf (Gateway, Kontingent, Idempotenz) → Ablage der Ergebnisse.
   Nichts davon ist verdrahtet (kein Zeitgeber, keine Route, kein process.env); der Aufrufer übergibt Batch, Betriebsliste, Hauptbuch und Ablage.

   EINHEIT: (Tag, Funktion, Betrieb). Jede Einheit ist ein eigener Batch-Auftrag mit stabilem Idempotenzschlüssel
   `n<Tag>-<Funktion>-<Betrieb-Hash>-<Versuch>`; ein zweiter Lauf am selben Tag führt nur nach, was nicht fertig ist (Wiederaufnahme),
   und nie etwas doppelt aus. Das HAUPTBUCH (hauptbuch.lesen/schreiben, vom Aufrufer, dauerhaft) hält je Einheit nur
   { status: "fertig" | "offen" | "aufgegeben", versuche: Zahl } — kein Inhalt, keine Person.

   REGELN (jede durch einen Test belegt)
   N1  Ohne Schalter (gatewayAn) tut der Lauf nichts und liest keine Betriebe.
   N2  Je Betrieb und Funktion entscheidet die Steuerung des Betriebs (Hauptschalter, Funktionsschalter, Pause, Mitbestimmungsfrage,
       Systemsperre; intelligenceEntscheidung) — unlesbar, pausiert oder aus: die Einheit entfällt, kein Aufruf.
   N3  Die Sicht ist die Rollensicht des Betriebs (vom Aufrufer); der Lauf liest keinen Bestand selbst. Kein Ereignis → keine Einheit.
   N4  Wiederaufnahme: "fertig" wird nie wiederholt; "offen" läuft mit neuem Versuchsschlüssel weiter, höchstens `versucheMax` je Tag,
       danach "aufgegeben" (kein Endloskostenlauf).
   N5  Ein Betrieb stört den anderen nicht: Fehler und Abbrüche bleiben bei ihrer Einheit; ein Abbruch durch Kontingent des Betriebs
       beendet nur dessen Einheiten, ein erschöpftes Plattformbudget (KI_LIMIT/KI_AUS) beendet den ganzen Lauf.
   N6  Ergebnisse gehen nur über `ablage.speichern(einheit, daten)`; scheitert das, bleibt die Einheit "offen" (kein Verlust, kein "fertig" ohne Ablage).
   N7  Bericht und Hauptbuch ohne personenbezogene Inhalte: Zähler, Codes, Betrieb als 12-stelliger Hash.
   N8  Der Lauf handelt in der Rolle `leitung` des Betriebs mit der festen Kennung "nachtlauf". Vor JEDER Einheit wird die Steuerung des
       Betriebs frisch gelesen (`neuLesen`, wenn übergeben) und neu entschieden, damit eine Pause oder ein Ausschalten mitten im Lauf wirkt;
       ein nicht lesbarer Stand heißt: Einheit entfällt.
   ========================================================================== */
import { gatewayAn, SCHALTER_AUS } from "../gateway/schalter.mjs";
import { leitstandStapel } from "./leitstand-fakten.mjs";
import { intelligenceEntscheidung } from "../../ki-steuerung.mjs";
import { erzeugeBatchLauf } from "./batch-lauf.mjs";
import { erzeugeGeminiFunktionsDispatcher } from "../transport/gemini-dispatcher.mjs";
import {
  NACHTLAUF_FUNKTIONEN,
  NACHTLAUF_SPEICHER_PRAEFIX,
  NACHTLAUF_SPEICHER_MAX_TTL_MS,
  EINHEIT_MUSTER,
  nachtlaufBetriebKey,
  kalenderTagGueltig,
  erzeugeNachtlaufSpeicher,
} from "./nachtlauf-speicher.mjs";

export {
  NACHTLAUF_FUNKTIONEN,
  NACHTLAUF_SPEICHER_PRAEFIX,
  NACHTLAUF_SPEICHER_MAX_TTL_MS,
  EINHEIT_MUSTER,
  nachtlaufBetriebKey,
  erzeugeNachtlaufSpeicher,
};
export const NACHTLAUF_GRENZEN = Object.freeze({ versucheMax: 3, betriebeMax: 500 });
export const NACHTLAUF_KENNUNG = "nachtlauf";

/**
 * @param {{
 *   batch?: ReturnType<typeof import("./batch-lauf.mjs").erzeugeBatchLauf>,
 *   dispatcher?: { status: () => any, ausfuehren: Function },
 *   dispatcherDeps?: any,
 *   limits?: { konfig: () => any, stand: (betrieb: string) => any, gesamtStand: () => any },
 *   funktionenFreigegeben?: Iterable<string>,
 *   kostenMaxJeStufe?: (stufe: number) => number,
 *   sitzungGueltig?: (sitzung: any) => boolean | Promise<boolean>,
 *   hauptbuch?: { lesen: (einheit: string) => any, schreiben: (einheit: string, eintrag: { status: string, versuche: number }) => any },
 *   ablage?: { speichern: (einheit: string, daten: any) => any },
 *   store?: { get: Function, setJSON: Function, delete: Function, list: Function },
 *   jetzt?: () => number,
 *   ttlMs?: number,
 *   sperrlisteFuer?: (einheit: string) => any | Promise<any>,
 *   schalter?: { prozess: () => unknown, laufzeit: () => unknown },
 *   prozessSchalter?: unknown,           // Wert für intelligenceEntscheidung ("an")
 *   neuLesen?: (b: any) => any | Promise<any>,   // frischer Betrieb (Mandant mit einstellungen) vor jeder Einheit
 *   mitEinheitKontext?: (sitzung: any, mandant: any, arbeit: () => Promise<any>) => Promise<any>,
 *   funktionen?: readonly string[],
 *   versucheMax?: number,
 * }} o
 */
export function erzeugeBatchNachtlauf(o) {
  const funktionen = (o && o.funktionen ? o.funktionen : NACHTLAUF_FUNKTIONEN).filter((f) => NACHTLAUF_FUNKTIONEN.includes(f));
  let batch = o && o.batch;
  if (!batch && o && (o.dispatcher || o.dispatcherDeps)) {
    const dispatcher = o.dispatcher || erzeugeGeminiFunktionsDispatcher(o.dispatcherDeps);
    batch = erzeugeBatchLauf({
      dispatcher,
      limits: o.limits,
      schalter: o.schalter,
      funktionenFreigegeben: o.funktionenFreigegeben || funktionen,
      kostenMaxJeStufe: o.kostenMaxJeStufe,
      sitzungGueltig: o.sitzungGueltig,
      jetzt: o.jetzt,
    });
  }
  if (!batch || typeof batch.starten !== "function" || typeof batch.warten !== "function") throw new Error("Nachtlauf ohne Batch.");
  let hauptbuch = o.hauptbuch;
  let ablage = o.ablage;
  if (o.store !== undefined) {
    if (hauptbuch !== undefined || ablage !== undefined) throw new Error("Nachtlauf: entweder store oder hauptbuch/ablage übergeben.");
    const speicher = erzeugeNachtlaufSpeicher({ store: o.store, jetzt: o.jetzt, ttlMs: o.ttlMs, sperrlisteFuer: o.sperrlisteFuer });
    hauptbuch = speicher.hauptbuch;
    ablage = speicher.ablage;
  }
  if (!hauptbuch || typeof hauptbuch.lesen !== "function" || typeof hauptbuch.schreiben !== "function") throw new Error("Nachtlauf ohne Hauptbuch.");
  if (!ablage || typeof ablage.speichern !== "function") throw new Error("Nachtlauf ohne Ablage.");
  const schalter = o.schalter || SCHALTER_AUS;
  const versucheMax = Number.isInteger(o.versucheMax) && o.versucheMax >= 1 && o.versucheMax <= 10 ? o.versucheMax : NACHTLAUF_GRENZEN.versucheMax;

  /**
   * @param {{ heute: string, betriebe: () => Iterable<{ bestand: string, betrieb: string | number, mandant: any, sicht: any }> | Promise<Iterable<any>> }} a
   */
  async function laufen(a) {
    const bericht = { eingeplant: 0, uebersprungen: 0, fertig: 0, offen: 0, aufgegeben: 0, entfallen: 0, abbruch: /** @type {string | null} */ (null) };
    if (!gatewayAn(schalter)) return Object.freeze({ ...bericht, abbruch: "KI_AUS" });
    if (!a || !kalenderTagGueltig(a.heute) || typeof a.betriebe !== "function") return Object.freeze({ ...bericht, abbruch: "KI_EINGABE" });
    let liste;
    try { liste = [...(await a.betriebe())]; } catch { return Object.freeze({ ...bericht, abbruch: "KI_INTERN" }); }
    if (liste.length > NACHTLAUF_GRENZEN.betriebeMax) liste = liste.slice(0, NACHTLAUF_GRENZEN.betriebeMax);

    for (const b of liste) {
      if (!b || typeof b.bestand !== "string" || !b.bestand || !b.mandant || typeof b.mandant !== "object") { bericht.entfallen += 1; continue; }
      const betriebKey = nachtlaufBetriebKey(b.bestand, b.betrieb);
      const sitzung = Object.freeze({ rolle: "leitung", person: NACHTLAUF_KENNUNG, bestand: b.bestand, betrieb: b.betrieb });
      const erlaubt = (f) => intelligenceEntscheidung(b.mandant, f, "leitung", { prozess: o.prozessSchalter }).erlaubt === true;
      const frei = funktionen.filter(erlaubt);
      bericht.entfallen += funktionen.length - frei.length;
      let stapel = [];
      try { stapel = frei.length ? leitstandStapel(b.sicht, a.heute, frei) : []; } catch { stapel = []; bericht.entfallen += frei.length; }
      bericht.entfallen += frei.length - stapel.length;

      for (const eintrag of stapel) {
        const einheit = `n${a.heute}-${eintrag.funktion}-${betriebKey}`;
        let frisch = b.mandant;
        if (typeof o.neuLesen === "function") { try { frisch = await o.neuLesen(b); } catch { frisch = null; } }
        if (!frisch || intelligenceEntscheidung(frisch, eintrag.funktion, "leitung", { prozess: o.prozessSchalter }).erlaubt !== true) { bericht.entfallen += 1; continue; }
        let stand;
        try { stand = await hauptbuch.lesen(einheit); } catch { bericht.offen += 1; continue; }     // Hauptbuch unlesbar: nichts blind wiederholen
        const alt = stand && typeof stand === "object" ? stand : { status: "offen", versuche: 0 };
        if (alt.status === "fertig" || alt.status === "aufgegeben") { bericht.uebersprungen += 1; continue; }
        const versuche = Number.isInteger(alt.versuche) && alt.versuche >= 0 ? alt.versuche : versucheMax;
        if (versuche >= versucheMax) { await schreibenSicher(einheit, "aufgegeben", versuche); bericht.aufgegeben += 1; continue; }
        bericht.eingeplant += 1;
        /* Der Versuch wird VOR dem Start gebucht: stürzt der Prozess mitten im Lauf ab, zählt er trotzdem (keine Endlosschleife). */
        if (!(await schreibenSicher(einheit, "offen", versuche + 1))) { bericht.offen += 1; continue; }
        const ausgang = await einheitAusfuehren(sitzung, frisch, b, eintrag, `${einheit}-${versuche + 1}`, einheit);
        if (ausgang.status === "fertig" && (await schreibenSicher(einheit, "fertig", versuche + 1))) { bericht.fertig += 1; }
        else { bericht.offen += 1; }
        if (ausgang.ende) { bericht.abbruch = ausgang.ende; return Object.freeze(bericht); }
        if (ausgang.betriebAbbruch) break;
      }
    }
    return Object.freeze(bericht);
  }

  async function schreibenSicher(einheit, status, versuche) {
    try { await hauptbuch.schreiben(einheit, { status, versuche }); return true; } catch { return false; }
  }

  async function einheitAusfuehren(sitzung, frisch, b, eintrag, schluessel, einheit) {
    const ausfuehren = async () => {
      const start = await batch.starten(sitzung, { schluessel, eintraege: [eintrag], maxCredits: 5, fristMs: 60_000, parallel: 1 });
      if (start.status === "kontingent_zu_knapp") return { status: "offen", ende: null, betriebAbbruch: true };
      const ende = await batch.warten(sitzung, start.id);
      const erg = batch.ergebnis(sitzung, start.id);
      const e0 = erg.eintraege[0];
      const grundEnde = ende.grund === "KI_LIMIT" || ende.grund === "KI_AUS" || ende.grund === "KI_PAUSIERT" ? ende.grund : null;
      const betriebAbbruch = ende.status === "kontingent_erreicht";
      let status = "offen";
      if (ende.status === "fertig" && e0 && e0.status === "fertig") {
        try { await ablage.speichern(einheit, { funktion: eintrag.funktion, antwort: e0.antwort, kennzeichnung: e0.kennzeichnung }); status = "fertig"; } catch { status = "offen"; }
      }
      try { batch.verwerfen(sitzung, start.id); } catch { /* schon weg */ }
      return { status, ende: grundEnde, betriebAbbruch };
    };
    try {
      return typeof o.mitEinheitKontext === "function"
        ? await o.mitEinheitKontext(sitzung, frisch, ausfuehren)
        : await ausfuehren();
    } catch (e) {
      const c = e && typeof e.code === "string" ? e.code : "KI_INTERN";
      return { status: "offen", ende: c === "KI_AUS" || c === "KI_LIMIT" || c === "KI_PAUSIERT" ? c : null, betriebAbbruch: c === "KI_KONTINGENT" };
    }
  }

  return Object.freeze({ laufen });
}
