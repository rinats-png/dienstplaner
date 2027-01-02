import { getStore } from "../lib/ablage.mjs";
import { bremse, kennungPerson, herkunftErlaubt, zuVielAntwort, protokoll } from "../lib/schutz.mjs";
import { bestandLesenStreng, voruebergehend } from "../lib/bestand.mjs";
import { arbeitssitzungLesen } from "../lib/arbeitssitzung.mjs";
import { sitzungsRaumTor } from "../lib/loeschbuch.mjs";
import { wirksameRolle, sitzungsRolleBekannt, eigenerMandant, bestandFuerRolle } from "../lib/rechte.mjs";
import { rollenSitzungOhneFaktor } from "../lib/betreiber-zweifaktor.mjs";
import { sitzungBeenden, merkmalAus } from "../lib/sitzungen.mjs";
import { KI_HINWEIS_CODES, mitKiHinweis } from "../lib/ki-route-schutz.mjs";
import { kiBetriebsEntscheidung } from "../lib/ki-steuerung.mjs";
import { kiNotschalterGreift } from "../lib/schalter.mjs";
import { betriebstag, kalendertagEcht } from "../lib/betriebszeit.mjs";
import { kiBuchungAuswerten } from "../lib/intelligence-buchung.mjs";
import { addDays } from "../lib/regelwerk.mjs";
import { tarifImMonat, TARIF_RANG_VOLL } from "../lib/preise.mjs";
import { zuTief, zuTiefRumpf } from "../lib/rumpftiefe.mjs";
import { TARIF_FEHLERCODES } from "../lib/tarifzugriff.mjs";
import { funktionEintrag, rolleDarf } from "../lib/intelligence/positivliste.mjs";
import { geminiKundenCreditStand } from "../lib/intelligence/transport/gemini-status.mjs";
import { TAGE_GRENZEN, szenarioParameter } from "../lib/personalansatz.mjs";
import { personalansatzMitDispatcher } from "../lib/intelligence/funktionen/personalansatz-fakten.mjs";

/* ==========================================================================
   PERSONALANSATZ (54-F10) & WAS WÄRE, WENN (54-F14) — fail-closed HTTP-Route

     POST /api/personalansatz   { funktion: "F10" | "F14", von?, tage?, parameter? }

   Deterministisch im Standard (ohne bereiten Dispatcher: `zusammenfassung: null`,
   `kiGestuetzt: false`); mit injiziertem `kontext.dispatcher` (und offenen Credits)
   ergänzt die Route optional einen gegengerechneten KI-Entwurfstext (Strang C).
   - Umgebungsschalter `CENTRIC_PERSONALANSATZ_AN` (nur genau "true"): sonst 404
     vor Origin-, Sitzungs- und Rumpfprüfung (`config.aktiv`).
   - Zugriff ausschließlich für `PERSONALANSATZ_ROLLEN` (`leitung`) nach der
     WIRKSAMEN Rolle im Betrieb UND Positivliste (`rolleDarf`), nie Demo-,
     Sicherungs-, Intelligence- oder Platzhalterzugänge, nie Betreiber.
   - Strikte Mandantenbindung aus der Sitzung (`eigenerMandant` +
     `bestandFuerRolle`); fremde Mandantenfelder im Rumpf → 403.
   - Betriebssteuerung (`F10` bzw. `F14`, Hauptschalter, Pause,
     Mitbestimmungsfrage, Notschalter): nicht frei → 404.
   - Enterprise-Tarifprüfung gegen den heutigen Betriebstag (verhindert
     Downgrade-Umgehung über historische Daten): nicht enthalten → 403.
   - Antwort enthält ausschließlich Summen/Kennzahlen ohne Personenbezug,
     ohne Abwesenheitsarten und mit Kleingruppenunterdrückung.
   ========================================================================== */

export const PERSONALANSATZ_SCHALTER_NAME = "CENTRIC_PERSONALANSATZ_AN";
export const PERSONALANSATZ_TARIF = "enterprise";
export const PERSONALANSATZ_ROLLEN = Object.freeze(["leitung"]);

const PFAD = "/api/personalansatz";
const RUMPF_MAX = 4 * 1024;
const DIENSTART_ID_MAX = 80;
const ERLAUBTE_FUNKTIONEN = new Set(["F10", "F14"]);
const ERLAUBTE_SCHLUESSEL = new Set(["funktion", "von", "tage", "parameter"]);
const MANDANT_SCHLUESSEL = new Set(["mandantId", "betrieb", "bestand", "raum"]);
const ROLLEN_SET = new Set(PERSONALANSATZ_ROLLEN);
const FREMD = (s) => s.demo === true || s.nurSicherung === true || s.intelligence === true || s.platzhalter === true || s.support === true;
const HINWEIS = "Rein deterministische Berechnung ohne Modell und ohne Empfehlung zu Personalmaßnahmen.";
const HINWEIS_KI = "Deterministische Berechnung mit gegengerechnetem KI-Entwurf (keine Empfehlung zu Personalmaßnahmen).";

function creditsGesperrt(mandant, monat = betriebstag(new Date()).slice(0, 7)) {
  const b = kiBuchungAuswerten(mandant, monat);
  if (b.quelle === "keine") return false;
  if (b.gesperrt) return true;
  if (b.quelle === "preisgestaltung") return false;
  const stand = geminiKundenCreditStand(b.standEingabe);
  return !stand || stand.gesperrt === true;
}

function waehleDispatcher(optionen, mandant) {
  if (creditsGesperrt(mandant)) return null;
  const injiziert = optionen && optionen.dispatcher && typeof optionen.dispatcher.ausfuehren === "function"
    && typeof optionen.dispatcher.status === "function"
    ? optionen.dispatcher
    : null;
  if (!injiziert) return null;
  try { return injiziert.status()?.bereit === true ? injiziert : null; } catch { return null; }
}

/** Nur genau "true" aktiviert die Route; alles andere bleibt fail-closed aus (404). */
export const personalansatzSchalterAn = (env = process.env) => !!env && typeof env === "object"
  && Object.hasOwn(env, PERSONALANSATZ_SCHALTER_NAME)
  && env.CENTRIC_PERSONALANSATZ_AN === "true";

/** Tarifprüfung >= enterprise am übergebenen Betriebstag (fail-closed). @param {any} m @param {string} tag */
export function personalansatzImTarif(m, tag) {
  try {
    const t = tarifImMonat(m, String(tag).slice(0, 7));
    const ist = TARIF_RANG_VOLL.indexOf(t);
    const soll = TARIF_RANG_VOLL.indexOf(PERSONALANSATZ_TARIF);
    return ist >= 0 && soll >= 0 && ist >= soll;
  } catch {
    return false;
  }
}

const store = () => getStore({ name: "centric", consistency: "strong" });
/** @param {any} d @param {number} [status] @param {Record<string, string>} [extraKopf] */
const antwort = (d, status = 200, extraKopf = {}) => new Response(JSON.stringify(d), {
  status,
  headers: {
    "content-type": "application/json; charset=utf-8",
    "cache-control": "no-store",
    "x-content-type-options": "nosniff",
    ...extraKopf,
  },
});

const tarifAbweisung = () => antwort({
  ok: false,
  code: TARIF_FEHLERCODES.NICHT_ENTHALTEN,
  fehler: "Diese Funktion ist im aktuellen Tarif nicht enthalten.",
}, 403);

const istEbeneObjekt = (x) => {
  if (!x || typeof x !== "object" || Array.isArray(x)) return false;
  const proto = Object.getPrototypeOf(x);
  return proto === Object.prototype || proto === null;
};

/** Prüft, ob ein im Rumpf mitgeschickter Mandanten-/Raumschlüssel von der Sitzung abweicht. */
function fremderMandantenVerweis(rumpf, s, mandant) {
  for (const k of MANDANT_SCHLUESSEL) {
    if (!Object.prototype.hasOwnProperty.call(rumpf, k)) continue;
    const wert = rumpf[k];
    if (k === "mandantId" && String(wert ?? "") !== String(mandant.id)) return true;
    if (k === "betrieb" && String(wert ?? "") !== String(s.betrieb ?? 0)) return true;
    if ((k === "bestand" || k === "raum") && String(wert ?? "") !== String(s.bestand)) return true;
  }
  return false;
}

export default (req, kontext) => personalansatzBehandeln(
  req,
  personalansatzSchalterAn(),
  kontext && kontext.dispatcher ? { dispatcher: kontext.dispatcher } : {},
);

/** @param {Request} req @param {boolean} [an] nur für Prüfungen (Vorgabe: personalansatzSchalterAn()) @param {{ dispatcher?: any }} [optionen] */
export async function personalansatzBehandeln(req, an = personalansatzSchalterAn(), optionen = {}) {
  const url = new URL(req.url);
  if (url.pathname !== PFAD) return antwort({ fehler: "Unbekannter Pfad." }, 404);
  if (an !== true) return antwort({ fehler: "Gibt es nicht." }, 404);
  if (req.method !== "POST") return antwort({ fehler: "Methode nicht erlaubt." }, 405, { allow: "POST" });
  if (!herkunftErlaubt(req)) return antwort({ fehler: "Diese Anfrage kommt nicht von der Anwendung." }, 403);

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
      await sitzungBeenden(sitzungsToken);
      return antwort({ fehler: "Für diese Rolle ist ein zweiter Faktor Pflicht. Bitte neu anmelden.", zweifaktor: "neu-anmelden" }, 401);
    }
    if (!ROLLEN_SET.has(rolleWirksam)) return antwort({ fehler: "Keine Berechtigung." }, 403);

    /* Mandantenbindung strikt aus der Sitzung (cross-tenant / inkonsistente Sitzung → 403). */
    const mandant = eigenerMandant(bestand, s);
    if (!mandant) return antwort({ fehler: "Keine Berechtigung." }, 403);

    /* Nutzt die bestehende Grenze „gutachten“ (20/min je Person) ohne Eingriff in server/lib/schutz.mjs. */
    const bz = await bremse("gutachten", kennungPerson(s));
    if (!bz.frei) return zuVielAntwort(bz.wartet);

    const laenge = Number(req.headers.get("content-length") || 0);
    if (Number.isFinite(laenge) && laenge > RUMPF_MAX) return antwort({ fehler: "Anfrage zu groß." }, 413);
    const roh = await req.text().catch(() => null);
    if (roh === null) return antwort({ fehler: "Ungültig." }, 400);
    if (Buffer.byteLength(roh, "utf8") > RUMPF_MAX) return antwort({ fehler: "Anfrage zu groß." }, 413);
    if (roh.trim().length === 0) return antwort({ fehler: "Ungültiges JSON." }, 400);

    /** @type {any} */
    let rumpf;
    try {
      rumpf = JSON.parse(roh);
    } catch {
      return antwort({ fehler: "Ungültiges JSON." }, 400);
    }
    if (!istEbeneObjekt(rumpf)) return antwort({ fehler: "Ungültige Eingabedaten." }, 400);
    if (zuTief(rumpf)) return antwort(zuTiefRumpf(), 400);
    if (fremderMandantenVerweis(rumpf, s, mandant)) return antwort({ fehler: "Keine Berechtigung." }, 403);
    if (Object.getOwnPropertySymbols(rumpf).length > 0 || Object.keys(rumpf).some((k) => !ERLAUBTE_SCHLUESSEL.has(k))) {
      return antwort({ fehler: "Ungültig.", text: "Bitte nur funktion, optional von, tage und (für F14) parameter senden." }, 400);
    }

    const funktion = rumpf.funktion;
    if (typeof funktion !== "string" || !ERLAUBTE_FUNKTIONEN.has(funktion)) {
      return antwort({ fehler: "Ungültig.", text: "Bitte als funktion genau F10 oder F14 senden." }, 400);
    }
    if (!rolleDarf(funktionEintrag(funktion), rolleWirksam)) return antwort({ fehler: "Keine Berechtigung." }, 403);

    /* Betriebssteuerung (Hauptschalter, Pause, Mitbestimmungsfrage, Notschalter, F10/F14): nicht frei = 404. */
    const betriebFrei = !kiNotschalterGreift(s.bestand, mandant.id) && kiBetriebsEntscheidung(mandant.einstellungen, funktion) === "OK";
    if (!betriebFrei) return antwort({ fehler: "Gibt es nicht." }, 404);

    /* Tarifprüfung immer gegen den heutigen Betriebstag (verhindert Downgrade-Umgehung über vergangenes `von`). */
    const heuteTag = betriebstag(new Date());
    if (!personalansatzImTarif(mandant, heuteTag)) return tarifAbweisung();

    const hatVon = Object.prototype.hasOwnProperty.call(rumpf, "von") && rumpf.von !== undefined;
    if (hatVon && (typeof rumpf.von !== "string" || !kalendertagEcht(rumpf.von))) {
      return antwort({ fehler: "Ungültig.", text: "Bitte ein gültiges Startdatum (JJJJ-MM-TT) senden." }, 400);
    }
    if (hatVon) {
      const jahr = Number(rumpf.von.slice(0, 4));
      const heuteJahr = Number(heuteTag.slice(0, 4));
      if (!Number.isInteger(jahr) || jahr < heuteJahr - 5 || jahr > heuteJahr + 5) {
        return antwort({ fehler: "Ungültig.", text: "Bitte ein Startdatum innerhalb von ±5 Jahren senden." }, 400);
      }
    }
    const von = hatVon ? rumpf.von : heuteTag;

    const hatTage = Object.prototype.hasOwnProperty.call(rumpf, "tage") && rumpf.tage !== undefined;
    if (hatTage && (!Number.isInteger(rumpf.tage) || rumpf.tage < TAGE_GRENZEN.min || rumpf.tage > TAGE_GRENZEN.max)) {
      return antwort({ fehler: "Ungültig.", text: `Bitte tage als ganze Zahl zwischen ${TAGE_GRENZEN.min} und ${TAGE_GRENZEN.max} senden.` }, 400);
    }
    const tage = hatTage ? rumpf.tage : TAGE_GRENZEN.vorgabe;

    const hatParameter = Object.prototype.hasOwnProperty.call(rumpf, "parameter") && rumpf.parameter !== undefined;
    let parameter;
    if (funktion === "F10") {
      if (hatParameter) return antwort({ fehler: "Ungültig.", text: "F10 akzeptiert keine Szenario-Parameter." }, 400);
    } else {
      if (!hatParameter || !istEbeneObjekt(rumpf.parameter) || Object.getOwnPropertySymbols(rumpf.parameter).length > 0) {
        return antwort({ fehler: "Ungültig.", text: "F14 benötigt ein gültiges parameter-Objekt." }, 400);
      }
      if (Object.prototype.hasOwnProperty.call(rumpf.parameter, "dienstartId")) {
        const daId = rumpf.parameter.dienstartId;
        if (daId !== null && (typeof daId !== "string" || daId.length > DIENSTART_ID_MAX)) {
          return antwort({ fehler: "Ungültig.", text: "Ungültige dienstartId." }, 400);
        }
      }
      parameter = szenarioParameter(rumpf.parameter);
      if (!parameter) return antwort({ fehler: "Ungültig.", text: "Die Szenario-Parameter liegen außerhalb der zulässigen Grenzen." }, 400);
    }

    /* Nach asynchronen Schritten (Bremse, req.text, Parsing) Raumtor, Bestand, Pflicht-2FA, Rolle, Notschalter, Betriebssteuerung und Tarif erneut prüfen (fail-closed). */
    const vorTor = await sitzungsRaumTor(store(), s);
    if (vorTor) return vorTor;
    const vorGelesen = await bestandLesenStreng(store(), s.bestand);
    const vorBestand = vorGelesen && vorGelesen.bestand;
    const vorRolle = wirksameRolle(s, vorBestand);
    if (rollenSitzungOhneFaktor(s, vorRolle)) {
      await sitzungBeenden(sitzungsToken);
      return antwort({ fehler: "Für diese Rolle ist ein zweiter Faktor Pflicht. Bitte neu anmelden.", zweifaktor: "neu-anmelden" }, 401);
    }
    if (!ROLLEN_SET.has(vorRolle) || !rolleDarf(funktionEintrag(funktion), vorRolle)) return antwort({ fehler: "Keine Berechtigung." }, 403);
    const vorMandant = eigenerMandant(vorBestand, s);
    if (!vorMandant) return antwort({ fehler: "Keine Berechtigung." }, 403);
    if (kiNotschalterGreift(s.bestand, vorMandant.id) || kiBetriebsEntscheidung(vorMandant.einstellungen, funktion) !== "OK") {
      return antwort({ fehler: "Gibt es nicht." }, 404);
    }
    const vorHeuteTag = betriebstag(new Date());
    if (!personalansatzImTarif(vorMandant, vorHeuteTag)) return tarifAbweisung();

    const sitzung = { ...s, rolle: vorRolle, person: String(s.person) };
    const sichtBestand = bestandFuerRolle(vorBestand, sitzung);
    if (!sichtBestand || !Array.isArray(sichtBestand.mandanten) || sichtBestand.mandanten.length !== 1
      || String(sichtBestand.mandanten[0]?.id) !== String(vorMandant.id)) {
      return antwort({ fehler: "Keine Berechtigung." }, 403);
    }
    const sicht = sichtBestand.mandanten[0];
    const zeitraum = { von, bis: addDays(von, tage - 1) };

    const dispatcher = waehleDispatcher(optionen, vorMandant);
    const ergebnis = await personalansatzMitDispatcher({
      dispatcher,
      sitzung,
      funktion: /** @type {"F10" | "F14"} */ (funktion),
      sicht,
      rohMandant: vorMandant,
      zeitraum,
      heute: vorHeuteTag,
      ...(funktion === "F14" ? { parameter } : {}),
      imTarif: true,
    });
    if (!ergebnis || ergebnis.ok !== true) {
      if (ergebnis && ergebnis.grund === "nicht-bildbar") {
        return antwort({ ok: false, fehler: "Diese Variante ist mit dem aktuellen Betrieb nicht bildbar.", code: "NICHT_BILDBAR" }, 422);
      }
      return antwort({ ok: false, fehler: "Ungültige Eingabedaten." }, 400);
    }
    const kiGestuetzt = Boolean(ergebnis.zusammenfassung && ergebnis.zusammenfassung.verfuegbar === true);
    /* Nach optionalem KI-Aufruf Raumtor, Pflicht-2FA, Rolle, Notschalter, Betriebssteuerung, Tarif und Credits erneut prüfen (fail-closed). */
    if (kiGestuetzt) {
      const nachTor = await sitzungsRaumTor(store(), s);
      if (nachTor) return nachTor;
      const nachGelesen = await bestandLesenStreng(store(), s.bestand);
      const nachBestand = nachGelesen && nachGelesen.bestand;
      const nachRolle = wirksameRolle(s, nachBestand);
      if (rollenSitzungOhneFaktor(s, nachRolle)) {
        await sitzungBeenden(sitzungsToken);
        return antwort({ fehler: "Für diese Rolle ist ein zweiter Faktor Pflicht. Bitte neu anmelden.", zweifaktor: "neu-anmelden" }, 401);
      }
      if (!ROLLEN_SET.has(nachRolle) || !rolleDarf(funktionEintrag(funktion), nachRolle)) {
        return antwort({ fehler: "Keine Berechtigung." }, 403);
      }
      const nachMandant = eigenerMandant(nachBestand, s);
      if (!nachMandant) return antwort({ fehler: "Keine Berechtigung." }, 403);
      if (kiNotschalterGreift(s.bestand, nachMandant.id)
        || kiBetriebsEntscheidung(nachMandant.einstellungen, funktion) !== "OK") {
        return antwort({ fehler: "Gibt es nicht." }, 404);
      }
      if (!personalansatzImTarif(nachMandant, betriebstag(new Date()))) {
        return tarifAbweisung();
      }
      if (creditsGesperrt(nachMandant)) {
        return antwort(mitKiHinweis({
          ok: false,
          code: "KI_KONTINGENT",
          fehler: "Das monatliche Credit-Kontingent ist ausgeschöpft.",
        }, KI_HINWEIS_CODES.creditsErschoepft), 402);
      }
    }
    return antwort({ ...ergebnis, funktion, kiGestuetzt, hinweis: kiGestuetzt ? HINWEIS_KI : HINWEIS }, 200);
  } catch (e) {
    if (voruebergehend(e)) return antwort({ fehler: "Gerade nicht verfügbar.", text: "Bitte in einigen Sekunden noch einmal versuchen." }, 503);
    /* Nie der Text der Ausnahme: er könnte Plandaten oder Geheimnisse nennen. */
    await protokoll("fehler", kennungPerson(null), "personalansatz", "Fehler in der Personalansatz-Route").catch(() => {});
    return antwort({ fehler: "Serverfehler", text: "Das hat nicht geklappt. Versuch es noch einmal." }, 500);
  }
}

export const config = {
  path: "/api/personalansatz",
  rumpfMax: RUMPF_MAX,
  aktiv: () => personalansatzSchalterAn(),
  lesegrenze: true,
  kiDispatcher: true,
};
