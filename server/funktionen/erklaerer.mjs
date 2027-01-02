import { getStore } from "../lib/ablage.mjs";
import { bremse, kennungPerson, herkunftErlaubt, zuVielAntwort, protokoll } from "../lib/schutz.mjs";
import { bestandLesenStreng, voruebergehend } from "../lib/bestand.mjs";
import { arbeitssitzungLesen } from "../lib/arbeitssitzung.mjs";
import { sitzungsRaumTor } from "../lib/loeschbuch.mjs";
import { wirksameRolle, sitzungsRolleBekannt, eigenerMandant } from "../lib/rechte.mjs";
import { rollenSitzungOhneFaktor } from "../lib/betreiber-zweifaktor.mjs";
import { sitzungBeenden, merkmalAus } from "../lib/sitzungen.mjs";
import { KI_HINWEIS_CODES, istKiFuerMandantGesperrt, kiFrischFrei, mitKiHinweis, pilotFehlerText } from "../lib/intelligence/transport/ki-route-schutz.mjs";
import { kiBetriebsEntscheidung } from "../lib/ki-steuerung.mjs";
import { kiNotschalterGreift } from "../lib/schalter.mjs";
import { laufenderTag } from "../lib/planfreigabe.mjs";
import { kiBuchungAuswerten } from "../lib/intelligence-buchung.mjs";
import { erklaeren } from "../lib/intelligence/funktionen/erklaerer.mjs";
import { zuTief, zuTiefRumpf } from "../lib/rumpftiefe.mjs";
import { mitTarifHinweis, tarifWegPruefen, tarifZugriffPruefen } from "../lib/tarif-weg.mjs";
import { geminiBetriebsStatus, geminiKundenCreditStand } from "../lib/intelligence/transport/gemini-status.mjs";

/* ==========================================================================
   ERKLÄRER (WP-I22, F1 Plan-Erklärer, F2 Regel-Erklärer)

     GET  /api/erklaerer/status  was die Oberfläche zeigen darf: { verfuegbar, funktionen: ["F1","F2"] (nur freigegebene) }
     POST /api/erklaerer         { art: "zelle", personId, datum } (F1) oder { art: "befund", befundId, datum, einheit? } (F2)

   Zwei Ebenen: die Konstante ERKLAERER_AN (unten, seit 17.12.2026 an; aus = 404 vor jeder Prüfung, `config.aktiv`) und der Betrieb
   (Vorgabe AUS: Hauptschalter, Pause, Mitbestimmungsfrage und Schalter F1 bzw. F2 der Intelligence-Steuerung; nicht freigegeben = 404).
   Nur Leitung und Planung nach der WIRKSAMEN Rolle; alle anderen 403. Rolle, Person, Raum und Betrieb stammen nur aus der Sitzung.
   Kein Modell, kein Gateway, kein Netz, kein Schreiben.
   ========================================================================== */

/** Harte Konstante nach dem Muster von AUSFALL_AN, nicht über die Umgebung schaltbar. AN seit 17.12.2026 (Betreiberfreigabe zur
    Aktivierung vom 17.12.2026; lokal gerechnet, kein Modell, kein Netz, kein Schreiben). Je Betrieb bleiben Hauptschalter, Pause,
    Mitbestimmungsfrage und die Schalter F1 und F2 der Intelligence-Steuerung maßgeblich. Nur Prüfungen übergeben `an`. */
export const ERKLAERER_AN = true;

const RUMPF_MAX = 1024;
const store = () => getStore({ name: "centric", consistency: "strong" });
const antwort = (d, status = 200) => new Response(JSON.stringify(d), {
  status, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", "x-content-type-options": "nosniff" } });

const PLANUNG = new Set(["leitung", "planer"]);
const FREMD = (s) => s.demo === true || s.nurSicherung === true || s.intelligence === true || s.platzhalter === true || s.support === true;

/** Fehlercode des Kerns → Antwort. Nie ein Text aus dem Kern (er könnte Daten nennen). */
function kernFehler(e) {
  const c = e && typeof e.code === "string" ? e.code : "";
  if (c === "KI_AUS" || c === "KI_FUNKTION" || c === "KI_NICHT_GEFUNDEN") return antwort({ fehler: "Gibt es nicht." }, 404);
  if (c === "KI_EINGABE") return antwort({ fehler: "Ungültig.", text: "Diese Anfrage kann nicht erklärt werden." }, 400);
  /* Bewusst 403, nie 401: ein 401 beendet in der Oberfläche die Sitzung. */
  if (c === "KI_ROLLE" || c === "KI_NICHT_ANGEMELDET") return antwort({ fehler: "Keine Berechtigung." }, 403);
  return null;
}

export function creditsGesperrt(mandant, monat = laufenderTag().slice(0, 7)) {
  const b = kiBuchungAuswerten(mandant, monat);
  if (b.quelle === "keine") return false;
  if (b.gesperrt) return true;
  if (b.quelle === "preisgestaltung") return false;
  const stand = geminiKundenCreditStand(b.standEingabe);
  return !stand || stand.gesperrt === true;
}

async function waehleDispatcher(optionen, s, mandant) {
  const sp = await istKiFuerMandantGesperrt(store(), s.bestand, mandant, laufenderTag());
  if (sp.gesperrt) return null;
  const injiziert = optionen && optionen.dispatcher && typeof optionen.dispatcher.ausfuehren === "function"
    && typeof optionen.dispatcher.status === "function"
    ? optionen.dispatcher
    : null;
  if (injiziert) {
    try { return injiziert.status()?.bereit === true ? injiziert : null; } catch { return null; }
  }
  /* Strang C (abnahme-c-schalter D): nur reiner BE-02-Status ohne gateway/*-Import.
     Ohne injizierten Dispatcher aus der Server-Kompositionswurzel bleibt der Weg fail-closed deterministisch. */
  try {
    const st = geminiBetriebsStatus();
    if (!st || st.bereit !== true) return null;
  } catch { /* fail closed */ }
  return null;
}

export default (req, kontext) => erklaererBehandeln(req, ERKLAERER_AN, kontext && kontext.dispatcher ? { dispatcher: kontext.dispatcher } : {});

/** @param {Request} req @param {boolean} [an] nur für Prüfungen (Vorgabe ERKLAERER_AN) @param {{ dispatcher?: any }} [optionen] */
export async function erklaererBehandeln(req, an = ERKLAERER_AN, optionen = {}) {
  const url = new URL(req.url);
  const pfad = url.pathname;
  const istStatus = pfad === "/api/erklaerer/status";
  const istListe = pfad === "/api/erklaerer";
  if (!istStatus && !istListe) return antwort({ fehler: "Unbekannter Pfad." }, 404);
  if ((istStatus && req.method !== "GET") || (istListe && req.method !== "POST")) return antwort({ fehler: "Methode nicht erlaubt." }, 405);
  if (!istStatus && !herkunftErlaubt(req)) return antwort({ fehler: "Diese Anfrage kommt nicht von der Anwendung." }, 403);
  /* Erste Ebene (auch hier, falls die Funktion ohne `config.aktiv` gerufen wird): aus = 404, noch vor der Sitzung. */
  if (an !== true) return antwort({ fehler: "Gibt es nicht." }, 404);

  try {
    const sitzungsToken = merkmalAus(req);
    const s = (await arbeitssitzungLesen(req, { store: store() })).sitzung;
    if (!s) return antwort({ fehler: "Nicht angemeldet." }, 401);
    /* BE-E7b: Löschbuch-Freigabe des Raums, bevor der Raum gelesen wird (Schalter aus: kein Lesen, null). */
    const tor = await sitzungsRaumTor(store(), s);
    if (tor) return tor;
    if (s.rolle === "betreiber" || !sitzungsRolleBekannt(s.rolle) || FREMD(s)) return antwort({ fehler: "Keine Berechtigung." }, 403);
    if (typeof s.person !== "string" && typeof s.person !== "number") return antwort({ fehler: "Keine Berechtigung." }, 403);

    const gelesen = await bestandLesenStreng(store(), s.bestand);
    const bestand = gelesen && gelesen.bestand;
    const rolleWirksam = wirksameRolle(s, bestand);
    if (rollenSitzungOhneFaktor(s, rolleWirksam)) {
      await sitzungBeenden(merkmalAus(req));
      return antwort({ fehler: "Für diese Rolle ist ein zweiter Faktor Pflicht. Bitte neu anmelden.", zweifaktor: "neu-anmelden" }, 401);
    }
    if (!PLANUNG.has(rolleWirksam)) return antwort({ fehler: "Keine Berechtigung." }, 403);

    /* Zweite Ebene: der Betrieb. Nicht freigegeben, pausiert oder unlesbar: für die Oberfläche „nicht vorhanden“. */
    const mandant = eigenerMandant(bestand, s);
    const funktionen = ["F1", "F2"].filter((f) => mandant && !kiNotschalterGreift(s.bestand, mandant.id) && kiBetriebsEntscheidung(mandant.einstellungen, f) === "OK");
    if (istStatus) {
      if (!funktionen.length) return antwort({ verfuegbar: false, funktionen });
      const tarifStatus = await tarifZugriffPruefen({ store: store(), s: { ...s, rolle: rolleWirksam }, betrieb: mandant, funktionsNr: "R16", pfad, art: "lesen", k: kennungPerson(s) });
      if (tarifStatus.blockiert) return antwort({ verfuegbar: false, funktionen: [] });
      return mitTarifHinweis(antwort({ verfuegbar: true, funktionen }), tarifStatus);
    }
    if (!funktionen.length) return antwort({ fehler: "Gibt es nicht." }, 404);
    const tarifER = await tarifWegPruefen({
      store: store(), s: { ...s, rolle: rolleWirksam }, betrieb: mandant, funktionsNr: "R16",
      pfad, art: "lesen", k: kennungPerson(s), wer: { rolle: rolleWirksam, weg: pfad, verfahren: req.method },
    });
    if (!tarifER.ok) return tarifER.response;

    const bz = await bremse("erklaerer", kennungPerson(s));
    if (!bz.frei) return zuVielAntwort(bz.wartet);

    const roh = await req.text().catch(() => null);
    if (roh === null) return antwort({ fehler: "Ungültig." }, 400);
    if (Buffer.byteLength(roh, "utf8") > RUMPF_MAX) return antwort({ fehler: "Anfrage zu groß." }, 413);
    let rumpf = null;
    try { rumpf = JSON.parse(roh); } catch { rumpf = null; }
    if (zuTief(rumpf)) return antwort(zuTiefRumpf(), 400);
    /* Nach asynchronen Schritten (Bremse, req.json) Raumtor, Bestand, Pflicht-2FA, Rolle, Notschalter, Betriebssteuerung und Tarif erneut prüfen (fail-closed). */
    const vor = await kiFrischFrei({ store: store(), s, sitzungsToken, rollen: PLANUNG, funktionen: ["F1", "F2"], pfad, art: "lesen", tarifPruefen: true, antwort });
    if (!vor.ok) return vor.response;
    const sitzung = { ...s, rolle: vor.rolleWirksam, person: String(s.person) };
    const r = await erklaeren({
      sitzung, anfrage: rumpf, heute: laufenderTag(), ladeBestand: async () => vor.bestand, rohMandant: vor.mandant,
      schalter: { prozess: () => "an", laufzeit: () => "an" },
      funktionenFreigegeben: vor.erlaubteFunktionen,
      dispatcher: await waehleDispatcher(optionen, s, vor.mandant),
    });
    /* Nach optionalem KI-Aufruf Raumtor, Pflicht-2FA, Rolle, Notschalter, Betriebssteuerung, Tarif und Credits erneut prüfen (fail-closed). */
    if (r && r.zusammenfassung && r.zusammenfassung.verfuegbar === true) {
      const nach = await kiFrischFrei({ store: store(), s, sitzungsToken, rollen: PLANUNG, funktionen: [r.funktion], pfad, art: "lesen", tarifPruefen: true, creditsPruefen: null, nachAufruf: true, antwort });
      if (!nach.ok) return nach.response;
      const nachSperre = await istKiFuerMandantGesperrt(store(), s.bestand, nach.mandant, laufenderTag());
      if (nachSperre.gesperrt) {
        return antwort(mitKiHinweis({
          ok: false,
          code: "KI_KONTINGENT",
          fehler: nachSperre.istPilot ? pilotFehlerText(nachSperre.pilotStatus) : "Das monatliche Credit-Kontingent ist ausgeschöpft.",
        }, KI_HINWEIS_CODES.creditsErschoepft), 402);
      }
    }
    return mitTarifHinweis(antwort(r), tarifER.erg);
  } catch (e) {
    const k = kernFehler(e);
    if (k) return k;
    if (voruebergehend(e)) return antwort({ fehler: "Gerade nicht verfügbar.", text: "Bitte in einigen Sekunden noch einmal versuchen." }, 503);
    /* Nie der Text der Ausnahme: er könnte Plandaten nennen. */
    await protokoll("fehler", kennungPerson(null), "erklaerer", "Fehler im Erklärer").catch(() => {});
    return antwort({ fehler: "Serverfehler", text: "Das hat nicht geklappt. Versuch es noch einmal." }, 500);
  }
}

export const config = {
  path: ["/api/erklaerer", "/api/erklaerer/status"],
  rumpfMax: RUMPF_MAX,
  aktiv: () => ERKLAERER_AN === true,
  lesegrenze: true,
  kiDispatcher: true,
};
