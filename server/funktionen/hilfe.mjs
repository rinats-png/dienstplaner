import { getStore } from "../lib/ablage.mjs";
import { bremse, kennungPerson, herkunftErlaubt, zuVielAntwort, protokoll } from "../lib/schutz.mjs";
import { bestandLesen, bestandLesenStreng, voruebergehend } from "../lib/bestand.mjs";
import { arbeitssitzungLesen } from "../lib/arbeitssitzung.mjs";
import { sitzungsRaumTor } from "../lib/loeschbuch.mjs";
import { wirksameRolle, sitzungsRolleBekannt, eigenerMandant } from "../lib/rechte.mjs";
import { rollenSitzungOhneFaktor } from "../lib/betreiber-zweifaktor.mjs";
import { sitzungBeenden, merkmalAus } from "../lib/sitzungen.mjs";
import { hilfeModus, kiNotschalterGreift } from "../lib/schalter.mjs";
import { laufenderTag } from "../lib/planfreigabe.mjs";
import { kiBuchungAuswerten } from "../lib/intelligence-buchung.mjs";
import { geminiKundenCreditStand } from "../lib/intelligence/transport/gemini-status.mjs";
import { hilfeGateway, erzeugeProduktivenGeminiDispatcher, laufenderKiDispatcher } from "../lib/intelligence/hilfe/gateway.mjs";
import { hilfeBeantworten, HILFE_ART } from "../lib/intelligence/hilfe/assistent.mjs";
import { funktionEintrag, rolleDarf } from "../lib/intelligence/positivliste.mjs";
import { zuTief, zuTiefRumpf } from "../lib/rumpftiefe.mjs";
import { mitTarifHinweis, tarifZugriffPruefen } from "../lib/tarif-weg.mjs";
import { istKiFuerMandantGesperrt } from "../lib/intelligence/transport/ki-route-schutz.mjs";

/* ==========================================================================
   HILFE-ASSISTENT (WP-I23, F9)

     GET  /api/hilfe/status   was die Oberfläche zeigen darf (aus | suche | an)
     POST /api/hilfe/frage    { frage } → Hilfetexte der Rolle, dazu optional eine
                              vom Gateway formulierte Antwort

   Schalter CENTRIC_HILFE_ASSISTENT, Vorgabe „suche“ (bei nicht gesetzter Variable;
   schalter.mjs). Nur bei ausdrücklich gesetztem „aus“ (oder jedem anderen Wert
   außer „suche“/„an“) antwortet /frage mit 404 und /status mit modus „aus“. Die Hilfetexte kommen aus einem geschlossenen Korpus im
   Repository (lib/intelligence/hilfe/korpus.mjs), gefiltert nach der Rechtetabelle der WIRKSAMEN
   Rolle. Die Frage wird nicht protokolliert, nicht gespeichert und nicht in
   Fehlermeldungen wiederholt; auch das Protokoll nennt nur „Hilfe“, nie den Text.
   Betreiber und Zugänge ohne bekannte Rolle bekommen 403.
   ========================================================================== */

const store = () => getStore({ name: "centric", consistency: "strong" });
const RUMPF_MAX = 4096;
const istFremdSitzung = (s) => s.demo === true || s.nurSicherung === true || s.intelligence === true || s.platzhalter === true || s.support === true;
const f9DarfRolle = (r) => { const e = funktionEintrag("F9"); return !!e && rolleDarf(e, r); };
const nurDeterministisch = (r) => r === "mitarbeiter" || r === "kunde";

export function creditsGesperrt(mandant, monat = laufenderTag().slice(0, 7)) {
  const b = kiBuchungAuswerten(mandant, monat);
  if (b.quelle === "keine") return false;
  if (b.gesperrt) return true;
  if (b.quelle === "preisgestaltung") return false;
  const stand = geminiKundenCreditStand(b.standEingabe);
  return !stand || stand.gesperrt === true;
}
const antwort = (d, status = 200) => new Response(JSON.stringify(d), {
  status, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", "x-content-type-options": "nosniff" } });

export default async (req) => {
  const url = new URL(req.url);
  const pfad = url.pathname;
  const istStatus = pfad === "/api/hilfe/status";
  const istFrage = pfad === "/api/hilfe/frage";
  if (!istStatus && !istFrage) return antwort({ fehler: "Unbekannter Pfad." }, 404);
  if ((istStatus && req.method !== "GET") || (istFrage && req.method !== "POST"))
    return antwort({ fehler: "Methode nicht erlaubt." }, 405);
  if (istFrage && !herkunftErlaubt(req))
    return antwort({ fehler: "Diese Anfrage kommt nicht von der Anwendung." }, 403);

  try {
    const s = (await arbeitssitzungLesen(req, { store: store() })).sitzung;
    if (!s) return antwort({ fehler: "Nicht angemeldet." }, 401);
    /* BE-E7b: Löschbuch-Freigabe des Raums, bevor der Raum gelesen wird (Schalter aus: kein Lesen, null). */
    const tor = await sitzungsRaumTor(store(), s);
    if (tor) return tor;
    if (s.rolle === "betreiber" || !sitzungsRolleBekannt(s.rolle)) return antwort({ fehler: "Keine Berechtigung." }, 403);

    const modus = hilfeModus();
    /* WP-I16: der Betreiber-Notschalter nimmt nur das Modell weg (Gateway null); die deterministische Suche in den Hilfetexten bleibt.
       Ohne lesbaren Betrieb greift er wie für einen unbekannten Betrieb (nur eine Angabe für alle trifft dann). */
    const notschalter = (b) => { const m = b ? eigenerMandant(b, s) : null; return kiNotschalterGreift(s.bestand, m ? m.id : ""); };
    if (istStatus) {
      const g = modus === "an" && !istFremdSitzung(s) ? hilfeGateway() : null;
      if (!g) return antwort({ modus, modell: false, art: HILFE_ART });
      const gl = await bestandLesen(store(), s.bestand);
      const bSt = gl && gl.bestand;
      const mSt = bSt ? eigenerMandant(bSt, s) : null;
      const modellFrei = !notschalter(bSt);
      if (!modellFrei || !mSt) return antwort({ modus, modell: false, art: HILFE_ART });
      const rolleStatus = wirksameRolle(s, bSt);
      if (!f9DarfRolle(rolleStatus)) return antwort({ modus, modell: false, art: HILFE_ART });
      const tarifStatus = await tarifZugriffPruefen({ store: store(), s: { ...s, rolle: rolleStatus }, betrieb: mSt, funktionsNr: "R16", pfad, art: "lesen", k: kennungPerson(s) });
      const statusSperre = await istKiFuerMandantGesperrt(store(), s.bestand, mSt, laufenderTag());
      if (tarifStatus.blockiert || statusSperre.gesperrt) return antwort({ modus, modell: false, art: HILFE_ART });
      return mitTarifHinweis(antwort({ modus, modell: true, art: HILFE_ART }), tarifStatus);
    }
    if (modus === "aus") return antwort({ fehler: "Gibt es nicht." }, 404);

    /* Die Rolle, die tatsächlich gilt (Person im Betrieb), nicht die des Zugangscodes — wie in zustellung.mjs. */
    const gelesen = await bestandLesen(store(), s.bestand);
    const bestand = gelesen && gelesen.bestand;
    const rolleWirksam = wirksameRolle(s, bestand);
    if (rollenSitzungOhneFaktor(s, rolleWirksam)) {
      await sitzungBeenden(merkmalAus(req));
      return antwort({ fehler: "Für diese Rolle ist ein zweiter Faktor Pflicht. Bitte neu anmelden.", zweifaktor: "neu-anmelden" }, 401);
    }
    if (!sitzungsRolleBekannt(rolleWirksam) || rolleWirksam === "betreiber") return antwort({ fehler: "Keine Berechtigung." }, 403);

    const bz = await bremse("hilfe", kennungPerson(s));
    if (!bz.frei) return zuVielAntwort(bz.wartet);

    const roh = await req.text().catch(() => null);
    if (roh === null) return antwort({ fehler: "Ungültig.", text: "Bitte nur eine Frage senden." }, 400);
    if (Buffer.byteLength(roh, "utf8") > RUMPF_MAX) return antwort({ fehler: "Anfrage zu groß." }, 413);
    let rumpf = null;
    try { rumpf = JSON.parse(roh); } catch { rumpf = null; }
    if (zuTief(rumpf)) return antwort(zuTiefRumpf(), 400);   /* WP-19.5 Nachtrag (Review #505 A1): Tiefendeckel vor jeder Verwendung des Rumpfs. */
    if (!rumpf || typeof rumpf !== "object" || Array.isArray(rumpf) || Object.keys(rumpf).some((k) => k !== "frage"))
      return antwort({ fehler: "Ungültig.", text: "Bitte nur eine Frage senden." }, 400);

    const fremdSitzung = istFremdSitzung(s);
    const darfF9 = !fremdSitzung && f9DarfRolle(rolleWirksam);
    const reinSuche = fremdSitzung || nurDeterministisch(rolleWirksam);
    const mandantH = bestand ? eigenerMandant(bestand, s) : null;
    let tarifH = null;
    if (modus === "an" && darfF9 && !notschalter(bestand) && hilfeGateway() && mandantH) {
      tarifH = await tarifZugriffPruefen({ store: store(), s: { ...s, rolle: rolleWirksam }, betrieb: mandantH, funktionsNr: "R16", pfad, art: "lesen", k: kennungPerson(s) });
    }
    const vorSperre = modus === "an" && darfF9 && !notschalter(bestand) && hilfeGateway() && mandantH
      ? await istKiFuerMandantGesperrt(store(), s.bestand, mandantH, laufenderTag())
      : null;
    const hilfeSitzung = { ...s, rolle: rolleWirksam, ...(typeof s.person === "number" ? { person: String(s.person) } : {}) };
    const r = !darfF9 || (tarifH && tarifH.blockiert) || (vorSperre && vorSperre.gesperrt)
      ? await hilfeBeantworten({ rolle: rolleWirksam, frage: rumpf.frage, modus: reinSuche ? "suche" : modus, gateway: null, sitzung: hilfeSitzung })
      : await hilfeBeantworten({ rolle: rolleWirksam, frage: rumpf.frage, modus,
        gateway: notschalter(bestand) ? null : hilfeGateway(), sitzung: hilfeSitzung });
    if (!r.ok) return mitTarifHinweis(antwort({ fehler: "Ungültig.", code: r.code, text: r.text }, 400), tarifH);
    if (r.modell && r.modell.status === "fertig") {
      const nachTor = await sitzungsRaumTor(store(), s);
      if (nachTor) return nachTor;
      const nachGelesen = await bestandLesenStreng(store(), s.bestand);
      const nachBestand = nachGelesen && nachGelesen.bestand;
      const nachRolle = wirksameRolle(s, nachBestand);
      if (rollenSitzungOhneFaktor(s, nachRolle)) {
        await sitzungBeenden(merkmalAus(req));
        return antwort({ fehler: "Für diese Rolle ist ein zweiter Faktor Pflicht. Bitte neu anmelden.", zweifaktor: "neu-anmelden" }, 401);
      }
      if (!sitzungsRolleBekannt(nachRolle) || nachRolle === "betreiber") return antwort({ fehler: "Keine Berechtigung." }, 403);
      const nachMandant = nachBestand ? eigenerMandant(nachBestand, s) : null;
      if (!f9DarfRolle(nachRolle)) {
        r.modell = nurDeterministisch(nachRolle) ? { status: "aus" } : { status: "nicht_verfuegbar", text: "nicht verfügbar" };
      } else {
        const nachTarif = nachMandant
          ? await tarifZugriffPruefen({ store: store(), s: { ...s, rolle: nachRolle }, betrieb: nachMandant, funktionsNr: "R16", pfad, art: "lesen", k: kennungPerson(s) })
          : null;
        if (nachTarif) tarifH = nachTarif;
        const nachSperre = nachMandant ? await istKiFuerMandantGesperrt(store(), s.bestand, nachMandant, laufenderTag()) : { gesperrt: true };
        if (notschalter(nachBestand) || hilfeModus() !== "an" || !nachMandant || (nachTarif && nachTarif.blockiert) || nachSperre.gesperrt) {
          r.modell = { status: "nicht_verfuegbar", text: "nicht verfügbar" };
        }
      }
    }
    return mitTarifHinweis(antwort(r), tarifH);
  } catch (e) {
    if (voruebergehend(e)) return antwort({ fehler: "Gerade nicht verfügbar.", text: "Bitte in einigen Sekunden noch einmal versuchen." }, 503);
    /* Nie der Text der Ausnahme: er könnte die Frage enthalten. */
    await protokoll("fehler", kennungPerson(null), "hilfe", "Fehler im Hilfe-Assistenten").catch(() => {});
    return antwort({ fehler: "Serverfehler", text: "Das hat nicht geklappt. Versuch es noch einmal." }, 500);
  }
};

/**
 * Fail-closed Dispatcher-Quelle für die Server-Kompositionswurzel (`server.mjs`, Strang C).
 * Ohne offenes BE-02-Gate + EU-Datenresidenz (oder Pflichtabhängigkeiten) strikt `null`
 * (0 Netzaufrufe, kein statischer Cache zwischen wechselnden Umgebungen).
 * @param {any} [optionen]
 */
export function kiDispatcherHolen(optionen) {
  if (optionen === undefined) return laufenderKiDispatcher();
  return erzeugeProduktivenGeminiDispatcher(optionen);
}

export const config = { path: ["/api/hilfe/status", "/api/hilfe/frage"], rumpfMax: RUMPF_MAX, lesegrenze: true };
