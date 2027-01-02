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
import { nachrichtenEntwurf, NACHRICHTEN_VORLAGEN, FREITEXT_VORLAGE, NACHRICHTEN_SPRACHEN, F5_STICHWORTE } from "../lib/intelligence/funktionen/nachrichten-werkstatt.mjs";
import { herkunftKennzeichnung, herkunftAusAntwort } from "../lib/intelligence/herkunft.mjs";
import { zuTief, zuTiefRumpf } from "../lib/rumpftiefe.mjs";
import { mitTarifHinweis, tarifWegPruefen, tarifZugriffPruefen } from "../lib/tarif-weg.mjs";
import { geminiBetriebsStatus, geminiKundenCreditStand } from "../lib/intelligence/transport/gemini-status.mjs";

/* ==========================================================================
   NACHRICHTEN-WERKSTATT (WP-I30 Rest, F5) — Entwurf einer Mitteilung an Beschäftigte

     GET  /api/nachrichtenwerkstatt/status  was die Oberfläche zeigen darf: { verfuegbar, vorlagen, sprachen, stichworte }
     POST /api/nachrichtenwerkstatt         { vorlage, … } → Textentwurf und die Liste der Personen, die angesprochen werden dürfen
                                            (nur gerechnet; es wird NICHTS gesendet, gespeichert oder geplant)

   Zwei Ebenen: die Konstante NACHRICHTENWERKSTATT_AN (unten, seit 17.12.2026 an; aus = 404 vor jeder Prüfung, `config.aktiv`) und der Betrieb
   (Vorgabe AUS: Hauptschalter, Pause, Mitbestimmungsfrage und Schalter F5 der Intelligence-Steuerung, ki-steuerung.mjs; nicht freigegeben = 404).
   Danach entscheidet die WIRKSAME Rolle (Person im Betrieb, nicht der Zugangscode): nur Leitung und Planung; alle anderen
   (Beschäftigte, Schichtverantwortung, Betriebsrat, Betreiber, Kunde, Demo-, Sicherungs- und Intelligence-Zugänge, unbekannte Rollen,
   Zugänge ohne Person) 403. Rolle, Person, Raum und Betrieb stammen nur aus der Sitzung; der Rumpf trägt nur die Vorlage und ihre Angaben.
   Kein Modell, kein Gateway, kein Netz: der Entwurf kommt aus dem geschlossenen Katalog (oder dem festen Rahmen für Stichworte).
   Die Antwort trägt die Herkunftskennzeichnung (herkunft.mjs, V-P18); Versand und Veröffentlichung sind Sache von Menschen.
   ========================================================================== */

/** Schalter der Nachrichten-Werkstatt (WP-I30). Harte Konstante im Code nach dem Muster von AUSFALL_AN, ausdrücklich NICHT über die Umgebung
    schaltbar. AN seit 17.12.2026 (Betreiberfreigabe zur Aktivierung vom 17.12.2026; Entwurf aus geschlossenem Katalog, nichts gesendet oder
    gespeichert). Je Betrieb bleiben Hauptschalter, Pause, Mitbestimmungsfrage und Schalter F5 maßgeblich. Nur die Prüfungen schalten sie
    um, über den Parameter `an` von `nachrichtenwerkstattBehandeln`. */
export const NACHRICHTENWERKSTATT_AN = true;

const RUMPF_MAX = 2048;
const store = () => getStore({ name: "centric", consistency: "strong" });
const antwort = (d, status = 200) => new Response(JSON.stringify(d), {
  status, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", "x-content-type-options": "nosniff" } });

const PLANUNG = new Set(["leitung", "planer"]);
const FREMD = (s) => s.demo === true || s.nurSicherung === true || s.intelligence === true || s.platzhalter === true || s.support === true;

/** Fehlercode des Kerns → Antwort. Nie ein Text aus dem Kern (er könnte Daten nennen). */
function kernFehler(e) {
  const c = e && typeof e.code === "string" ? e.code : "";
  if (c === "KI_AUS" || c === "KI_FUNKTION" || c === "KI_NICHT_GEFUNDEN") return antwort({ fehler: "Gibt es nicht." }, 404);
  if (c === "KI_ROLLE") return antwort({ fehler: "Keine Berechtigung." }, 403);
  if (c === "KI_EINGABE") return antwort({ fehler: "Ungültig.", text: "Bitte eine Vorlage mit den dazugehörigen Angaben senden." }, 400);
  /* Bewusst 403, nie 401: ein 401 beendet in der Oberfläche die Sitzung. Die Sitzung ist hier schon geprüft. */
  if (c === "KI_NICHT_ANGEMELDET") return antwort({ fehler: "Keine Berechtigung." }, 403);
  return null;
}

/** Katalog für die Oberfläche: nur Kennung, Titel und die verlangten Angaben (keine Texte, keine Betriebsdaten). */
const katalog = () => [...NACHRICHTEN_VORLAGEN, FREITEXT_VORLAGE].map((v) => ({ id: v.id, titel: v.titel, parameter: [...v.parameter] }));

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
  try {
    const st = geminiBetriebsStatus();
    if (!st || st.bereit !== true) return null;
  } catch { /* fail closed */ }
  return null;
}

export default (req, kontext) => nachrichtenwerkstattBehandeln(req, NACHRICHTENWERKSTATT_AN, kontext && kontext.dispatcher ? { dispatcher: kontext.dispatcher } : {});

/** @param {Request} req @param {boolean} [an] nur für Prüfungen (Vorgabe NACHRICHTENWERKSTATT_AN) @param {{ dispatcher?: any }} [optionen] */
export async function nachrichtenwerkstattBehandeln(req, an = NACHRICHTENWERKSTATT_AN, optionen = {}) {
  const url = new URL(req.url);
  const pfad = url.pathname;
  const istStatus = pfad === "/api/nachrichtenwerkstatt/status";
  const istEntwurf = pfad === "/api/nachrichtenwerkstatt";
  if (!istStatus && !istEntwurf) return antwort({ fehler: "Unbekannter Pfad." }, 404);
  if ((istStatus && req.method !== "GET") || (istEntwurf && req.method !== "POST")) return antwort({ fehler: "Methode nicht erlaubt." }, 405);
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
    const betriebOk = !!mandant && kiBetriebsEntscheidung(mandant.einstellungen, "F5") === "OK" && !kiNotschalterGreift(s.bestand, mandant.id);
    if (istStatus) {
      if (!betriebOk) return antwort({ verfuegbar: false });
      const tarifStatus = await tarifZugriffPruefen({ store: store(), s: { ...s, rolle: rolleWirksam }, betrieb: mandant, funktionsNr: "R16", pfad, art: "lesen", k: kennungPerson(s) });
      if (tarifStatus.blockiert) return antwort({ verfuegbar: false });
      return mitTarifHinweis(antwort({ verfuegbar: true, vorlagen: katalog(), sprachen: [...NACHRICHTEN_SPRACHEN], stichworte: { ...F5_STICHWORTE } }), tarifStatus);
    }
    if (!betriebOk) return antwort({ fehler: "Gibt es nicht." }, 404);
    const tarifNW = await tarifWegPruefen({
      store: store(), s: { ...s, rolle: rolleWirksam }, betrieb: mandant, funktionsNr: "R16",
      pfad, art: "lesen", k: kennungPerson(s), wer: { rolle: rolleWirksam, weg: pfad, verfahren: req.method },
    });
    if (!tarifNW.ok) return tarifNW.response;

    const bz = await bremse("nachrichtenwerkstatt", kennungPerson(s));
    if (!bz.frei) return zuVielAntwort(bz.wartet);

    const roh = await req.text().catch(() => null);
    if (roh === null) return antwort({ fehler: "Ungültig." }, 400);
    if (Buffer.byteLength(roh, "utf8") > RUMPF_MAX) return antwort({ fehler: "Anfrage zu groß." }, 413);
    let rumpf = null;
    try { rumpf = JSON.parse(roh); } catch { rumpf = null; }
    if (zuTief(rumpf)) return antwort(zuTiefRumpf(), 400);
    if (!rumpf || typeof rumpf !== "object" || Array.isArray(rumpf)) return antwort({ fehler: "Ungültig.", text: "Bitte eine Vorlage mit den dazugehörigen Angaben senden." }, 400);

    /* Nach asynchronen Schritten (Bremse, req.json) Raumtor, Bestand, Pflicht-2FA, Rolle, Notschalter, Betriebssteuerung und Tarif erneut prüfen (fail-closed). */
    const vor = await kiFrischFrei({ store: store(), s, sitzungsToken, rollen: PLANUNG, funktionen: ["F5"], pfad, art: "lesen", tarifPruefen: true, antwort });
    if (!vor.ok) return vor.response;
    const sitzung = { ...s, rolle: vor.rolleWirksam, person: String(s.person) };
    const r = await nachrichtenEntwurf({
      sitzung, anfrage: rumpf, heute: laufenderTag(), ladeBestand: async () => vor.bestand, rohMandant: vor.mandant,
      schalter: { prozess: () => "an", laufzeit: () => "an" },
      funktionenFreigegeben: ["F5"],
      dispatcher: await waehleDispatcher(optionen, s, vor.mandant),
    });
    /* Nach optionalem KI-Aufruf Raumtor, Pflicht-2FA, Rolle, Notschalter, Betriebssteuerung, Tarif und Credits erneut prüfen (fail-closed). */
    if (r && r.modell && r.modell.status === "fertig") {
      const nach = await kiFrischFrei({ store: store(), s, sitzungsToken, rollen: PLANUNG, funktionen: ["F5"], pfad, art: "lesen", tarifPruefen: true, creditsPruefen: null, nachAufruf: true, antwort });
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
    /* Herkunft: nur für ein tatsächlich gezeigtes Ergebnis (nicht bei Ablehnung). */
    return mitTarifHinweis(antwort(r.status === "ok" ? { ...r, herkunft: herkunftKennzeichnung({ herkunft: herkunftAusAntwort(r) }) } : r), tarifNW.erg);
  } catch (e) {
    const k = kernFehler(e);
    if (k) return k;
    if (voruebergehend(e)) return antwort({ fehler: "Gerade nicht verfügbar.", text: "Bitte in einigen Sekunden noch einmal versuchen." }, 503);
    /* Nie der Text der Ausnahme: er könnte Plandaten oder die Stichworte nennen. */
    await protokoll("fehler", kennungPerson(null), "nachrichtenwerkstatt", "Fehler in der Nachrichten-Werkstatt").catch(() => {});
    return antwort({ fehler: "Serverfehler", text: "Das hat nicht geklappt. Versuch es noch einmal." }, 500);
  }
}

export const config = {
  path: ["/api/nachrichtenwerkstatt", "/api/nachrichtenwerkstatt/status"],
  rumpfMax: RUMPF_MAX,
  aktiv: () => NACHRICHTENWERKSTATT_AN === true,
  lesegrenze: true,
  kiDispatcher: true,
};
