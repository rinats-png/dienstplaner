import { getStore } from "../lib/ablage.mjs";
import { bremse, kennungPerson, herkunftErlaubt, zuVielAntwort, protokoll } from "../lib/schutz.mjs";
import { bestandLesenStreng, voruebergehend } from "../lib/bestand.mjs";
import { arbeitssitzungLesen } from "../lib/arbeitssitzung.mjs";
import { sitzungsRaumTor } from "../lib/loeschbuch.mjs";
import { wirksameRolle, sitzungsRolleBekannt, eigenerMandant, bestandFuerRolle } from "../lib/rechte.mjs";
import { betriebIndexAusSitzung } from "../lib/intelligence/alias.mjs";
import { rollenSitzungOhneFaktor } from "../lib/betreiber-zweifaktor.mjs";
import { sitzungBeenden, merkmalAus } from "../lib/sitzungen.mjs";
import { KI_HINWEIS_CODES, kiFrischFrei, mitKiHinweis, istKiFuerMandantGesperrt, pilotFehlerText } from "../lib/intelligence/transport/ki-route-schutz.mjs";
import { kiBetriebsEntscheidung } from "../lib/ki-steuerung.mjs";
import { kiNotschalterGreift } from "../lib/schalter.mjs";
import { betriebstag, kalendertagEcht, zeitpunktAusWanduhr } from "../lib/betriebszeit.mjs";
import { kiBuchungAuswerten } from "../lib/intelligence-buchung.mjs";
import { zuTief, zuTiefRumpf } from "../lib/rumpftiefe.mjs";
import { TARIF_FEHLERCODES } from "../lib/tarifzugriff.mjs";
import { F8_ROLLEN, f8ImTarif, schichtmodellAnalyseFuer } from "../lib/schichtmodell-analyse.mjs";
import { geminiBetriebsStatus, geminiKundenCreditStand } from "../lib/intelligence/transport/gemini-status.mjs";
import { ausgabeZahlenInMenge } from "../lib/intelligence/funktionen/personalansatz-fakten.mjs";
import { sperrlisteBilden, textPruefen, bekannteAliasPlatzhalterEntfernen } from "../lib/intelligence/leckpruefung.mjs";

/* ==========================================================================
   SCHICHTMODELL-ANALYSE (54-F8) — deterministische HTTP-Route mit optionalem
   KI-Dispatcher

     POST /api/schichtmodell-analyse   { stichtag?: "JJJJ-MM-TT" }

   Der Kern delegiert ausschließlich an `schichtmodellAnalyseFuer` (kein Netz,
   kein Schreiben). Nur bei vollständig offenem BE-02-Live-Gate (EU-Residenz),
   injiziertem `kontext.dispatcher`, nicht erschöpften Credits und freigegebener
   Betriebssteuerung (`F8`, inkl. Pause und Notschalter) wird optional eine
   gekennzeichnete, zahlen- und leckgeprüfte Erklärung ergänzt. Zugriff nur für
   `F8_ROLLEN` (derzeit ausschließlich Leitung) nach der WIRKSAMEN Rolle,
   nie Demo-, Sicherungs-, Intelligence- oder Platzhalterzugänge und nur im
   Tarif >= Enterprise (geprüft am heutigen Betriebstag und am Zielstichtag).
   ========================================================================== */

const PFAD = "/api/schichtmodell-analyse";
const RUMPF_MAX = 1024;
const KI_TEXT_MAX = 4000;
const ZEIT_HHMM = /^(?:[01]\d|2[0-3]):[0-5]\d$/;
const F8_ROLLEN_SET = new Set(F8_ROLLEN);
const FREMD = (s) => s.demo === true || s.nurSicherung === true || s.intelligence === true || s.platzhalter === true || s.support === true;
const minuten = (z) => { const [h, mi] = z.split(":").map(Number); return h * 60 + mi; };

function dienstartZeitenUndDauern(dienstarten, zielZahlen) {
  /** @type {string[]} */
  const zeiten = [];
  if (!Array.isArray(dienstarten)) return zeiten;
  for (const da of dienstarten) {
    if (!da || typeof da !== "object") continue;
    const s = typeof da.start === "string" && ZEIT_HHMM.test(da.start) ? da.start : null;
    const e = typeof da.ende === "string" && ZEIT_HHMM.test(da.ende) ? da.ende : null;
    if (s && !zeiten.includes(s)) zeiten.push(s);
    if (e && !zeiten.includes(e)) zeiten.push(e);
    if (s && e) {
      let d = minuten(e) - minuten(s);
      if (d <= 0) d += 1440;
      if (Number.isFinite(d)) zielZahlen.add(d);
    }
  }
  return zeiten;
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

export function creditsGesperrt(mandant, monat = betriebstag(new Date()).slice(0, 7)) {
  const b = kiBuchungAuswerten(mandant, monat);
  if (b.quelle === "keine") return false;
  if (b.gesperrt) return true;
  if (b.quelle === "preisgestaltung") return false;
  const stand = geminiKundenCreditStand(b.standEingabe);
  return !stand || stand.gesperrt === true;
}

function liveGateOffen() {
  try {
    const st = geminiBetriebsStatus();
    return !!st && st.bereit === true && (st.euDatenresidenz === true || st.globalPseudonymisiertFreigegeben === true);
  } catch {
    return false;
  }
}

function waehleDispatcher(optionen, mandant) {
  if (creditsGesperrt(mandant) || !liveGateOffen()) return null;
  const injiziert = optionen && optionen.dispatcher
    && typeof optionen.dispatcher.ausfuehren === "function"
    && typeof optionen.dispatcher.status === "function"
    ? optionen.dispatcher
    : null;
  if (!injiziert) return null;
  try {
    return injiziert.status()?.bereit === true ? injiziert : null;
  } catch {
    return null;
  }
}

/** @param {any} ebenen */
function ebenenZahlenMenge(ebenen) {
  /** @type {Set<number>} */
  const werte = new Set();
  if (!ebenen || typeof ebenen !== "object") return werte;
  for (const ebene of Object.values(ebenen)) {
    if (!ebene || typeof ebene !== "object" || Array.isArray(ebene)) continue;
    for (const v of Object.values(ebene)) {
      if (typeof v === "number" && Number.isFinite(v)) werte.add(Object.is(v, -0) ? 0 : v);
    }
  }
  return werte;
}

async function f8ErklaerungHolen(dispatcher, sitzung, bestand, mandant, raum, ergebnis) {
  if (!dispatcher) return null;
  try {
    const erg = await dispatcher.ausfuehren({
      funktion: "F8",
      sitzung,
      anfrage: {
        funktion: "F8",
        eingabe: { zeitraum: { von: ergebnis.stichtag, bis: ergebnis.stichtag } },
      },
      deterministischerRueckfall: () => null,
    });
    if (!erg || erg.ok !== true || erg.modus !== "gemini_gateway" || !erg.ergebnis || typeof erg.ergebnis !== "object") {
      return null;
    }
    const g = erg.ergebnis;
    const text = g.status === "fertig" && g.ergebnis && typeof g.ergebnis.text === "string" ? g.ergebnis.text.trim() : "";
    const k = g.kennzeichnung;
    if (!text || [...text].length > KI_TEXT_MAX || !k || k.kiGestuetzt !== true || k.entwurf !== true || k.veroeffentlicht !== false) {
      return null;
    }
    let sichtBasis = null;
    try {
      const idx = betriebIndexAusSitzung(sitzung, bestand);
      if (idx !== null) {
        const sb = bestandFuerRolle(bestand, { ...sitzung, betrieb: idx });
        const cand = sb && Array.isArray(sb.mandanten) ? sb.mandanten[0] : null;
        if (cand && typeof cand === "object" && !Array.isArray(cand)) sichtBasis = cand;
      }
    } catch {
      sichtBasis = null;
    }
    const erlaubteZahlen = ebenenZahlenMenge(ergebnis.ebenen);
    const erlaubteZeiten = sichtBasis ? dienstartZeitenUndDauern(sichtBasis.dienstarten, erlaubteZahlen) : [];
    const pruefText = sichtBasis
      ? bekannteAliasPlatzhalterEntfernen(text, { dienstarten: sichtBasis.dienstarten, einheiten: sichtBasis.einheiten })
      : text;
    if (/[{}]/.test(pruefText)) return null;
    if (!ausgabeZahlenInMenge({ text: pruefText }, erlaubteZahlen, { erlaubteDaten: [ergebnis.stichtag], erlaubteZeiten })) {
      return null;
    }
    if (!textPruefen(text, sperrlisteBilden(mandant, { raum })).ok) return null;
    return {
      verfuegbar: true,
      quelle: "gemini",
      text,
      kennzeichnung: { kiGestuetzt: true, entwurf: true, veroeffentlicht: false, geprueft: k.geprueft === true },
      saetze: ergebnis.bewertung,
    };
  } catch {
    /* Nie der Text der Ausnahme: er könnte Plandaten oder Geheimnisse nennen. */
    return null;
  }
}

export default (req, kontext) => schichtmodellAnalyseBehandeln(req, kontext && kontext.dispatcher ? { dispatcher: kontext.dispatcher } : {});

/** @param {Request} req @param {{ dispatcher?: any }} [optionen] */
export async function schichtmodellAnalyseBehandeln(req, optionen = {}) {
  const url = new URL(req.url);
  if (url.pathname !== PFAD) return antwort({ fehler: "Unbekannter Pfad." }, 404);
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
      await sitzungBeenden(merkmalAus(req));
      return antwort({ fehler: "Für diese Rolle ist ein zweiter Faktor Pflicht. Bitte neu anmelden.", zweifaktor: "neu-anmelden" }, 401);
    }
    if (!F8_ROLLEN_SET.has(rolleWirksam)) return antwort({ fehler: "Keine Berechtigung." }, 403);

    /* Betriebssteuerung (Hauptschalter, Pause, Mitbestimmungsfrage, Notschalter, F8): nicht frei = 404 wie gutachten/erklaerer. */
    const mandant = eigenerMandant(bestand, s);
    const betriebFrei = !!mandant && !kiNotschalterGreift(s.bestand, mandant.id) && kiBetriebsEntscheidung(mandant.einstellungen, "F8") === "OK";
    if (!betriebFrei) return antwort({ fehler: "Gibt es nicht." }, 404);

    /* Nutzt die bestehende Grenze „gutachten“ (20/min je Person) ohne Eingriff in server/lib/schutz.mjs. */
    const bz = await bremse("gutachten", kennungPerson(s));
    if (!bz.frei) return zuVielAntwort(bz.wartet);

    const laenge = Number(req.headers.get("content-length") || 0);
    if (Number.isFinite(laenge) && laenge > RUMPF_MAX) return antwort({ fehler: "Anfrage zu groß." }, 413);
    const roh = await req.text().catch(() => null);
    if (roh === null) return antwort({ fehler: "Ungültig." }, 400);
    if (Buffer.byteLength(roh, "utf8") > RUMPF_MAX) return antwort({ fehler: "Anfrage zu groß." }, 413);
    /** @type {any} */
    let rumpf = {};
    if (roh.trim().length > 0) {
      try {
        rumpf = JSON.parse(roh);
      } catch {
        return antwort({ fehler: "Ungültiges JSON." }, 400);
      }
    }
    if (!rumpf || typeof rumpf !== "object" || Array.isArray(rumpf)) {
      return antwort({ fehler: "Ungültige Eingabedaten." }, 400);
    }
    if (zuTief(rumpf)) return antwort(zuTiefRumpf(), 400);
    if (Object.keys(rumpf).some((k) => k !== "stichtag")) {
      return antwort({ fehler: "Ungültig.", text: "Bitte höchstens einen Stichtag (JJJJ-MM-TT) senden." }, 400);
    }
    const hatStichtag = Object.prototype.hasOwnProperty.call(rumpf, "stichtag") && rumpf.stichtag !== undefined;
    if (hatStichtag && (typeof rumpf.stichtag !== "string" || !kalendertagEcht(rumpf.stichtag))) {
      return antwort({ fehler: "Ungültig.", text: "Bitte einen gültigen Stichtag (JJJJ-MM-TT) senden." }, 400);
    }

    /* Tarifprüfung auch gegen den heutigen Betriebstag: verhindert Umgehung nach einem Downgrade über einen historischen Stichtag. */
    const heute = new Date();
    if (hatStichtag) {
      const jahr = Number(rumpf.stichtag.slice(0, 4));
      const heuteJahr = heute.getUTCFullYear();
      if (!Number.isInteger(jahr) || jahr < heuteJahr - 5 || jahr > heuteJahr + 5) {
        return antwort({ fehler: "Ungültig.", text: "Bitte einen Stichtag innerhalb von ±5 Jahren senden." }, 400);
      }
    }
    /* Nach asynchronen Schritten (Bremse, req.text) Raumtor, Bestand, Pflicht-2FA, Rolle, Notschalter, Betriebssteuerung und Tarif erneut prüfen (fail-closed). */
    const vor = await kiFrischFrei({
      store: store(),
      s,
      sitzungsToken,
      rollen: F8_ROLLEN_SET,
      funktionen: ["F8"],
      pfad: PFAD,
      art: "lesen",
      tarifPruefen: false,
      antwort,
    });
    if (!vor.ok) return vor.response;
    const vorBestand = vor.bestand;
    const vorMandant = vor.mandant;
    const vorRolle = vor.rolleWirksam;
    if (!f8ImTarif(vorMandant, betriebstag(heute))) return tarifAbweisung();

    const jetzt = hatStichtag ? new Date(zeitpunktAusWanduhr(rumpf.stichtag, 12 * 60)) : heute;
    if (!Number.isFinite(jetzt.getTime())) {
      return antwort({ fehler: "Ungültig.", text: "Bitte einen gültigen Stichtag (JJJJ-MM-TT) senden." }, 400);
    }
    const sitzung = { ...s, rolle: vorRolle, person: String(s.person) };
    const ergebnis = schichtmodellAnalyseFuer({ m: vorMandant, sitzung, jetzt });
    if (!ergebnis || ergebnis.ok !== true) {
      const grund = ergebnis && ergebnis.grund;
      if (grund === "keine-berechtigung") return antwort({ fehler: "Keine Berechtigung." }, 403);
      if (grund === "tarif") return tarifAbweisung();
      if (grund === "kein-zyklus") {
        return antwort({ fehler: "Es ist keine prüfbare Schichtfolge hinterlegt.", code: "KEIN_ZYKLUS" }, 422);
      }
      return antwort({ fehler: "Die Schichtmodell-Analyse konnte nicht berechnet werden." }, 400);
    }
    const vorSperre = await istKiFuerMandantGesperrt(store(), s.bestand, vorMandant, betriebstag(heute));
    const dispatcher = vorSperre.gesperrt ? null : waehleDispatcher(optionen, vorMandant);
    const erklaerung = await f8ErklaerungHolen(dispatcher, sitzung, vorBestand, vorMandant, s.bestand, ergebnis);
    if (erklaerung) {
      const nachTor = await sitzungsRaumTor(store(), s);
      if (nachTor) return nachTor;
      const nachGelesen = await bestandLesenStreng(store(), s.bestand);
      const nachBestand = nachGelesen && nachGelesen.bestand;
      const nachRolle = wirksameRolle(s, nachBestand);
      if (rollenSitzungOhneFaktor(s, nachRolle)) {
        await sitzungBeenden(merkmalAus(req));
        return antwort({ fehler: "Für diese Rolle ist ein zweiter Faktor Pflicht. Bitte neu anmelden.", zweifaktor: "neu-anmelden" }, 401);
      }
      if (!F8_ROLLEN_SET.has(nachRolle)) return antwort({ fehler: "Keine Berechtigung." }, 403);
      const nachMandant = eigenerMandant(nachBestand, s);
      if (!nachMandant) return antwort({ fehler: "Keine Berechtigung." }, 403);
      if (kiNotschalterGreift(s.bestand, nachMandant.id)
        || kiBetriebsEntscheidung(nachMandant.einstellungen, "F8") !== "OK"
        || !liveGateOffen()) {
        return antwort({ fehler: "Gibt es nicht." }, 404);
      }
      if (!f8ImTarif(nachMandant, betriebstag(heute)) || !f8ImTarif(nachMandant, ergebnis.stichtag)) {
        return tarifAbweisung();
      }
      const nachSperre = await istKiFuerMandantGesperrt(store(), s.bestand, nachMandant, betriebstag(heute));
      if (nachSperre.gesperrt) {
        return antwort(mitKiHinweis({
          ok: false,
          code: "KI_KONTINGENT",
          fehler: nachSperre.istPilot
            ? pilotFehlerText(nachSperre.pilotStatus)
            : "Das monatliche Credit-Kontingent ist ausgeschöpft.",
        }, KI_HINWEIS_CODES.creditsErschoepft), 402);
      }
      return antwort({ ...ergebnis, erklaerung }, 200);
    }
    return antwort(ergebnis, 200);
  } catch (e) {
    if (voruebergehend(e)) return antwort({ fehler: "Gerade nicht verfügbar.", text: "Bitte in einigen Sekunden noch einmal versuchen." }, 503);
    /* Nie der Text der Ausnahme: er könnte Plandaten oder Geheimnisse nennen. */
    await protokoll("fehler", kennungPerson(null), "schichtmodellanalyse", "Fehler in der Schichtmodell-Analyse").catch(() => {});
    return antwort({ fehler: "Serverfehler", text: "Das hat nicht geklappt. Versuch es noch einmal." }, 500);
  }
}

export const config = {
  path: PFAD,
  rumpfMax: RUMPF_MAX,
  lesegrenze: true,
  kiDispatcher: true,
};
