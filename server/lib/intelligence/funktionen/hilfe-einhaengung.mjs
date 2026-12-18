/* ==========================================================================
   INTELLIGENCE F9 — BAU DES HILFE-GATEWAYS (WP-I23, dunkel, nicht verdrahtet)

   Baut aus ausdrücklich übergebenen Teilen (Anbieter-Adapter, Schlüsselbund, Registry, Limits, Protokoll, Schalter, Bestandsleser) das
   Gateway, das der Hilfe-Assistent (hilfe/assistent.mjs) über seinen Einhängepunkt (hilfe/gateway.mjs, heute `() => null`) bekommt.
   Es liest keine Umgebung, kennt keinen Anbieter und öffnet kein Netz: der Adapter kommt von außen (Attrappe in Tests; ein Live-Adapter
   trägt sein eigenes Freigabe-Gate, anbieter-live.mjs). Das Einhängen selbst — der Tausch des Rumpfs in hilfe/gateway.mjs — ist ein
   Schritt nach Betreiberentscheidung (Anbieter E-25, Schlüssel, Kontingent) und nicht Teil dieses Moduls.

   ENGER ZUSCHNITT (jede Regel durch einen Test belegt):
   H1  Nur F9. Das zurückgegebene Gateway nimmt keine andere Funktion an (F2, F5, F7A, F7B, Unbekanntes → KI_FUNKTION, kein Anbieteraufruf),
       auch wenn jemand die Einhängung für etwas anderes benutzen will. `funktionenFreigegeben` und `faktenquelle` dürfen nicht übergeben werden.
   H2  Nur Frage und Hilfetexte: eingabe hat genau den Schlüssel `fremdtext` (Liste von Texten); kein Zeitraum, kein Bezug, keine Person.
   H3  Nur Startstufe 1: das Gateway wird mit hoechsteStufe 1 gebaut; die Hilfe eskaliert nie in eine teurere Stufe.
   H4  Rollen und Daten bestimmt das Gateway wie bei jeder Anfrage: Positivliste (Betriebsrat/Betreiber nie), Sperrliste der Namen und
       Kontaktdaten des Betriebs (Leck-Prüfung), Namenspolitik, Notschalter, Pause, Limits, Kontingent, Protokoll ohne Personenbezug.
   H5  Beide Schalter (Prozess und Laufzeit) müssen genau "an" liefern; ohne `schalter` ist alles aus.
   ========================================================================== */
import { erzeugeGateway } from "../gateway/gateway.mjs";
import { SCHALTER_AUS } from "../gateway/schalter.mjs";
import { KiFehler } from "../fehler.mjs";

const istObj = (w) => !!w && typeof w === "object" && !Array.isArray(w);
const funktionVerweigert = () => new KiFehler("KI_FUNKTION", "Diese Funktion gibt es nicht.");

/** Form der Hilfe-Anfrage: exakt { funktion: "F9", eingabe: { fremdtext: string[] } }. */
export function hilfeAnfrageGueltig(anfrage) {
  if (!istObj(anfrage) || Object.keys(anfrage).some((k) => k !== "funktion" && k !== "eingabe")) return false;
  if (anfrage.funktion !== "F9" || !istObj(anfrage.eingabe)) return false;
  const k = Object.keys(anfrage.eingabe);
  return k.length === 1 && k[0] === "fremdtext" && Array.isArray(anfrage.eingabe.fremdtext)
    && anfrage.eingabe.fremdtext.length >= 1 && anfrage.eingabe.fremdtext.every((t) => typeof t === "string");
}

/**
 * @param {Parameters<typeof erzeugeGateway>[0]} deps  wie erzeugeGateway, aber ohne funktionenFreigegeben, faktenquelle, hoechsteStufe
 * @returns {Readonly<{ gateway: { ausfuehren: (sitzung: any, anfrage: any) => Promise<any> }, hilfeGateway: () => { ausfuehren: Function } }>}
 */
export function erzeugeHilfeEinhaengung(deps) {
  if (!istObj(deps)) throw new KiFehler("KI_INTERN", "Hilfe-Gateway ohne Konfiguration.");
  for (const verboten of ["funktionenFreigegeben", "faktenquelle", "hoechsteStufe"])
    if (Object.hasOwn(deps, verboten)) throw new KiFehler("KI_INTERN", "Hilfe-Gateway: Einstellung nicht zulässig.");
  const innen = erzeugeGateway({ ...deps, schalter: deps.schalter || SCHALTER_AUS, funktionenFreigegeben: ["F9"], hoechsteStufe: 1 });
  const gateway = Object.freeze({
    async ausfuehren(sitzung, anfrage) {
      if (!hilfeAnfrageGueltig(anfrage)) throw funktionVerweigert();
      return innen.ausfuehren(sitzung, { funktion: "F9", eingabe: { fremdtext: [...anfrage.eingabe.fremdtext] } });
    },
  });
  return Object.freeze({ gateway, hilfeGateway: () => gateway });
}
