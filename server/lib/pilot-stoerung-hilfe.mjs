import { historieLesen } from "./alarm-historie.mjs";
import { pilotBetriebsKontaktePruefen, pilotStoerungsmeldungBewerten } from "./betriebs-richtlinien.mjs";
import { vertragLesen, vertragSchluessel } from "./vertragsstatus-ablage.mjs";

const absage = (fehler, status = 422) => ({ status, daten: { fehler } });

/* W35 #25–27. Ein Entwurf, kein Versand oder Nachweis. Keine Kontakt- oder
   Vertragsdaten an die globalen Alarmwege oder in deren Historie schreiben. */
export async function pilotEntwurf(store, eingabe, durch) {
  const { raum, mandantId, id, meldungArt, stoerungKlasse } = eingabe;
  try { vertragSchluessel(raum, mandantId); }
  catch { return absage("Bitte die Kennungen von Datenraum und Betrieb prüfen."); }
  if (eingabe.betroffen !== true) return absage("Bitte zuerst die Betroffenheit dieses Betriebs prüfen.");
  const quelle = await vertragLesen(store, raum, mandantId, { mitAnker: true });
  if (quelle.ok !== true) return absage("Vertragsdaten zurzeit nicht prüfbar.", 503);
  const v = quelle.vertrag;
  if (!v || !["testbetrieb", "aktiv"].includes(v.status) || !v.pilotRichtlinie)
    return absage("Für diesen Betrieb fehlt ein gültiger Pilotvertrag mit Kontakten.");
  const p = pilotBetriebsKontaktePruefen(v.pilotRichtlinie);
  if (!p.ok || p.profil.mandantId !== mandantId)
    return absage("Bitte die Pilotkontakte im Vertrag prüfen.");
  const h = await historieLesen(store);
  const e = h.ereignisse.find((x) => x && x.id === id);
  if (!e || typeof id !== "string" || !id || e.anzahl !== eingabe.anzahl || e.stufeSeit !== eingabe.stufeSeit)
    return absage("Die Meldung hat sich geändert. Bitte neu laden.", 409);

  // Die Historie bündelt Wiederholungen. Die Pause zählt nicht zur Dauer.
  const beginn = Date.parse(e.anzahl > 1 ? e.stufeSeit : e.beginn);
  const jetzt = Date.now();
  const ende = e.ende ? Date.parse(e.ende) : jetzt;
  if (!Number.isFinite(beginn) || !Number.isFinite(ende) || ende < beginn || ende > jetzt)
    return absage("Die Störungsdauer lässt sich nicht zuverlässig bestimmen.", 409);
  if (e.ende !== eingabe.ende || Boolean(e.ende) !== (meldungArt === "entwarnung"))
    return absage("Der Ereignisstand passt nicht zur Meldungsart. Bitte neu laden.", 409);
  if (meldungArt !== "erstinformation" && eingabe.erstinfoGesendet !== true)
    return absage("Bitte zuerst die Erstinformation an beide Kontakte prüfen.");

  const { hauptkontakt, vertretung } = p.profil;
  const bewertung = pilotStoerungsmeldungBewerten({
    kontakte: { hauptkontakt, vertretung }, stoerungKlasse, meldungArt,
    dauerMinuten: (ende - beginn) / 60000,
    erstinfoGesendet: eingabe.erstinfoGesendet === true,
    wesentlicheAenderung: eingabe.wesentlicheAenderung === true,
    aenderungsgrund: eingabe.aenderungsgrund,
    behebungGeprueft: eingabe.behebungGeprueft === true,
    geprueftAm: new Date(jetzt).toISOString(), geprueftDurch: durch,
  });
  if (!bewertung.ok) return absage(bewertung.fehler.join(" "));
  const text = meldungArt === "entwarnung"
    ? "Die Störung in CENTRIC ist behoben. Wir haben die betroffene Funktion erneut geprüft."
    : meldungArt === "zwischenmeldung"
      ? "Die Störung in CENTRIC dauert an. " + bewertung.aenderungsgrund
      : stoerungKlasse === "akut_blockade"
        ? "Eine akute Störung blockiert die Nutzung von CENTRIC in Ihrem Betrieb. Wir informieren Sie bei wesentlichen Änderungen."
        : "Die Nutzung von CENTRIC in Ihrem Betrieb ist seit mindestens 30 Minuten eingeschränkt. Wir informieren Sie bei wesentlichen Änderungen.";
  return { status: 200, daten: {
    ok: true, text, stand: new Date(jetzt).toISOString(),
    kanaele: [hauptkontakt.kanal, vertretung.kanal], autoVersand: false,
  } };
}
