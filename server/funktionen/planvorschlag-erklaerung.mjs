import { getStore } from "../lib/ablage.mjs";
import { bremse, kennungPerson, herkunftErlaubt, zuVielAntwort, protokoll } from "../lib/schutz.mjs";
import { bestandLesenStreng, voruebergehend } from "../lib/bestand.mjs";
import { arbeitssitzungLesen } from "../lib/arbeitssitzung.mjs";
import { sitzungsRaumTor } from "../lib/loeschbuch.mjs";
import { wirksameRolle, sitzungsRolleBekannt, eigenerMandant } from "../lib/rechte.mjs";
import { rollenSitzungOhneFaktor } from "../lib/betreiber-zweifaktor.mjs";
import { sitzungBeenden, merkmalAus } from "../lib/sitzungen.mjs";
import { kiBetriebsEntscheidung } from "../lib/ki-steuerung.mjs";
import { kiNotschalterGreift } from "../lib/schalter.mjs";
import { laufenderTag } from "../lib/planfreigabe.mjs";
import { kiBuchungAuswerten } from "../lib/intelligence-buchung.mjs";
import { zuTief, zuTiefRumpf } from "../lib/rumpftiefe.mjs";
import { KI_HINWEIS_CODES, mitKiHinweis } from "../lib/ki-route-schutz.mjs";
import { mitTarifHinweis, tarifWegPruefen, tarifZugriffPruefen } from "../lib/tarif-weg.mjs";
import { TARIF_FEHLERCODES } from "../lib/tarifzugriff.mjs";
import { funktionEintrag, rolleDarf } from "../lib/intelligence/positivliste.mjs";
import { geminiKundenCreditStand } from "../lib/intelligence/transport/gemini-status.mjs";
import { PLANERTEXT_AN } from "../lib/planer-erklaerung.mjs";
import { berichtFuerAntwort } from "../lib/planer-aktion.mjs";
import { planvorschlagMitDispatcher } from "../lib/intelligence/funktionen/planvorschlag-fakten.mjs";

/* ==========================================================================
   PLANVORSCHLAG-ERKLÄRUNG (54-F13) — fail-closed HTTP-Verdrahtung

     POST /api/planvorschlag-erklaerung
       { bericht, varianten?, ym?, creditsFreigabe? }

   Strikt fail-closed hinter der harten Konstante `PLANERTEXT_AN` (Vorgabe:
   `true` in `server/lib/planer-erklaerung.mjs` — öffnet das F13-Funktions-/E-17-Gate:
   deterministisch sofort nutzbar; Live-LLM bleibt strikt getrennt hinter
   `CENTRIC_KI_ANBIETER_LIVE=ja` + vollständigen W112-B-Gates + `CENTRIC_KI_MODUS=an`
   + Betriebssteuerung + Credits; Notschalter über `CENTRIC_KI_NOTSCHALTER`):
   - Bei `an !== true`: 404 vor jeder Methoden-, Origin-, Sitzungs- oder
     Rumpfprüfung (0 Dispatcher-Aufrufe).
   - Bei aktivem Gate (`PLANERTEXT_AN === true` bzw. Prüf-Parameter `an === true`):
     - Zugriff nur für `leitung`/`planer` nach der WIRKSAMEN Rolle im Betrieb
       UND Positivliste (`rolleDarf`), nie Demo-, Sicherungs-, Intelligence-,
       Platzhalterzugänge oder Betreiber.
     - Strikte Mandantenbindung aus der Sitzung (`eigenerMandant`); fremde
       Mandanten-/Raumfelder im Rumpf → 403.
     - Betriebssteuerung (`F13`, Hauptschalter, Pause, Mitbestimmungsfrage,
       Notschalter): nicht frei → 404.
     - `bericht` und `varianten[].bericht` werden gegen das geschlossene Schema
       und die Dienstarten/Qualifikationen des eigenen Betriebs geprüft
       (`berichtFuerAntwort`), inkl. Tiefen- und Größenlimit.
     - Dispatcher nur bei gültiger Injektion (`status().bereit === true`) und
       nicht gesperrten Credits; vor und nach dem optionalen KI-Aufruf werden
       Raumtor, Rolle, Betriebssteuerung, Notschalter und Credits erneut geprüft.
   - Kein Schreiben in den Bestand, keine Änderung an `CENTRIC_KI_ANBIETER_LIVE`
     oder `CENTRIC_GEMINI_GLOBAL_FREIGABE`.
   ========================================================================== */

const PFAD = "/api/planvorschlag-erklaerung";
const RUMPF_MAX = 64 * 1024;
const YM_RE = /^20\d{2}-(0[1-9]|1[0-2])$/;
const KENNUNG_RE = /^[A-Za-z0-9_.-]{1,64}$/;
const PLANUNG = new Set(["leitung", "planer"]);
const FREMD = (s) => s.demo === true || s.nurSicherung === true || s.intelligence === true || s.platzhalter === true || s.support === true;
const ERLAUBTE_SCHLUESSEL = new Set(["bericht", "varianten", "ym", "creditsFreigabe"]);
const MANDANT_SCHLUESSEL = new Set(["mandantId", "betrieb", "bestand", "raum"]);
const VARIANTEN_SCHLUESSEL = new Set(["wunschnah", "stabil"]);
const VARIANTEN_FELDER = new Set(["schluessel", "bericht", "berichtGrund"]);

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

const istEbeneObjekt = (x) => {
  if (!x || typeof x !== "object" || Array.isArray(x)) return false;
  const proto = Object.getPrototypeOf(x);
  return proto === Object.prototype || proto === null;
};

function creditsGesperrt(mandant, monat = laufenderTag().slice(0, 7)) {
  const b = kiBuchungAuswerten(mandant, monat);
  if (b.quelle === "keine") return false;
  if (b.gesperrt) return true;
  if (b.quelle === "preisgestaltung") return false;
  const stand = geminiKundenCreditStand(b.standEingabe);
  return !stand || stand.gesperrt === true;
}

/** Darf F13 in diesem Betrieb jetzt antworten (Notschalter, Steuerung des Betriebs)? */
const betriebFrei = (s, mandant) => !!mandant && !kiNotschalterGreift(s.bestand, mandant.id) && kiBetriebsEntscheidung(mandant.einstellungen, "F13") === "OK";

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

function waehleDispatcher(opt, mandant) {
  if (creditsGesperrt(mandant)) return null;
  const injiziert = opt && opt.dispatcher
    && typeof opt.dispatcher.status === "function"
    && typeof opt.dispatcher.ausfuehren === "function"
    ? opt.dispatcher
    : null;
  if (!injiziert) return null;
  try {
    return injiziert.status()?.bereit === true ? injiziert : null;
  } catch {
    return null;
  }
}

/** Prüft einen Erfüllungsbericht gegen das geschlossene Schema und die Dienstarten/Qualifikationen des Betriebs. */
function pruefeBericht(mandant, rohBericht) {
  if (!istEbeneObjekt(rohBericht) || rohBericht.ok !== true
    || typeof rohBericht.ym !== "string" || !YM_RE.test(rohBericht.ym)
    || !Array.isArray(rohBericht.kategorien)) {
    return null;
  }
  const { bericht, berichtGrund } = berichtFuerAntwort(mandant, null, () => rohBericht);
  if (!bericht || berichtGrund !== null || bericht.ok !== true
    || typeof bericht.ym !== "string" || !YM_RE.test(bericht.ym)
    || !Array.isArray(bericht.kategorien)) {
    return null;
  }
  return bericht;
}

/** Prüft optionale Variantenliste (höchstens `wunschnah` und `stabil`, ohne Duplikate, mandantengebunden). */
function pruefeVarianten(mandant, rohVarianten) {
  if (rohVarianten === undefined) return [];
  if (!Array.isArray(rohVarianten) || rohVarianten.length > VARIANTEN_SCHLUESSEL.size) return null;
  const gesehen = new Set();
  const aus = [];
  for (const eintrag of rohVarianten) {
    if (!istEbeneObjekt(eintrag) || Object.getOwnPropertySymbols(eintrag).length > 0) return null;
    if (Object.keys(eintrag).some((k) => !VARIANTEN_FELDER.has(k))) return null;
    if (typeof eintrag.schluessel !== "string" || !VARIANTEN_SCHLUESSEL.has(eintrag.schluessel)) return null;
    if (gesehen.has(eintrag.schluessel)) return null;
    gesehen.add(eintrag.schluessel);
    const grund = eintrag.berichtGrund;
    if (grund !== undefined && grund !== null && (typeof grund !== "string" || !KENNUNG_RE.test(grund))) return null;
    let bericht = null;
    if (eintrag.bericht !== undefined && eintrag.bericht !== null) {
      bericht = pruefeBericht(mandant, eintrag.bericht);
      if (!bericht) return null;
    }
    aus.push({
      schluessel: eintrag.schluessel,
      bericht,
      ...(grund !== undefined ? { berichtGrund: grund } : {}),
    });
  }
  return aus;
}

/** Frische Prüfung von E-17-Gate, Raumtor, streng gelesenem Bestand, Pflicht-2FA, wirksamer Rolle und Betriebsfreigabe (fail-closed). */
async function frischFrei(s, an, req) {
  if (an !== true) return { ok: false, status: 404, daten: { fehler: "Gibt es nicht." } };
  try {
    const tor = await sitzungsRaumTor(store(), s);
    if (tor) return { ok: false, response: tor };
  } catch {
    return { ok: false, status: 503, daten: { fehler: "Gerade nicht verfügbar.", text: "Bitte in einigen Sekunden noch einmal versuchen." } };
  }
  let neu = null;
  try {
    neu = await bestandLesenStreng(store(), s.bestand);
  } catch (e) {
    if (voruebergehend(e)) return { ok: false, status: 503, daten: { fehler: "Gerade nicht verfügbar.", text: "Bitte in einigen Sekunden noch einmal versuchen." } };
    return { ok: false, status: 500, daten: { fehler: "Serverfehler", text: "Das hat nicht geklappt. Versuch es noch einmal." } };
  }
  if (!neu || !neu.bestand) return { ok: false, status: 404, daten: { fehler: "Gibt es nicht." } };
  const rolleWirksam = wirksameRolle(s, neu.bestand);
  if (rollenSitzungOhneFaktor(s, rolleWirksam)) {
    if (req) await sitzungBeenden(merkmalAus(req));
    return { ok: false, status: 401, daten: { fehler: "Für diese Rolle ist ein zweiter Faktor Pflicht. Bitte neu anmelden.", zweifaktor: "neu-anmelden" } };
  }
  if (!PLANUNG.has(rolleWirksam) || !rolleDarf(funktionEintrag("F13"), rolleWirksam)) {
    return { ok: false, status: 403, daten: { fehler: "Keine Berechtigung." } };
  }
  const mandant = eigenerMandant(neu.bestand, s);
  if (!mandant) return { ok: false, status: 403, daten: { fehler: "Keine Berechtigung." } };
  if (!betriebFrei(s, mandant)) return { ok: false, status: 404, daten: { fehler: "Gibt es nicht." } };
  return { ok: true, bestand: neu.bestand, mandant, rolleWirksam };
}

export default (req, kontext) => planvorschlagErklaerungBehandeln(
  req,
  PLANERTEXT_AN,
  kontext && kontext.dispatcher ? { dispatcher: kontext.dispatcher } : {},
);

/**
 * @param {Request} req
 * @param {boolean} [an] nur für Prüfungen (Vorgabe: harte Konstante PLANERTEXT_AN = true)
 * @param {{ dispatcher?: { status: () => any, ausfuehren: Function } | null, creditsFreigabe?: number }} [opt]
 */
export async function planvorschlagErklaerungBehandeln(req, an = PLANERTEXT_AN, opt = {}) {
  const url = new URL(req.url);
  if (url.pathname !== PFAD) return antwort({ fehler: "Unbekannter Pfad." }, 404);
  if (an !== true) return antwort({ fehler: "Gibt es nicht." }, 404);
  if (req.method !== "POST") return antwort({ fehler: "Methode nicht erlaubt." }, 405, { allow: "POST" });
  if (!herkunftErlaubt(req)) return antwort({ fehler: "Diese Anfrage kommt nicht von der Anwendung." }, 403);

  try {
    const s = (await arbeitssitzungLesen(req, { store: store() })).sitzung;
    if (!s) return antwort({ fehler: "Nicht angemeldet." }, 401);
    const tor = await sitzungsRaumTor(store(), s);
    if (tor) return tor;
    if (s.rolle === "betreiber" || !sitzungsRolleBekannt(s.rolle) || FREMD(s)) {
      return antwort({ fehler: "Keine Berechtigung." }, 403);
    }
    if (typeof s.person !== "string" && typeof s.person !== "number") {
      return antwort({ fehler: "Keine Berechtigung." }, 403);
    }

    const gelesen = await bestandLesenStreng(store(), s.bestand);
    const bestand = gelesen && gelesen.bestand;
    const rolleWirksam = wirksameRolle(s, bestand);
    if (rollenSitzungOhneFaktor(s, rolleWirksam)) {
      await sitzungBeenden(merkmalAus(req));
      return antwort({ fehler: "Für diese Rolle ist ein zweiter Faktor Pflicht. Bitte neu anmelden.", zweifaktor: "neu-anmelden" }, 401);
    }
    if (!PLANUNG.has(rolleWirksam) || !rolleDarf(funktionEintrag("F13"), rolleWirksam)) {
      return antwort({ fehler: "Keine Berechtigung." }, 403);
    }

    const mandant = eigenerMandant(bestand, s);
    if (!mandant) return antwort({ fehler: "Keine Berechtigung." }, 403);
    if (!betriebFrei(s, mandant)) return antwort({ fehler: "Gibt es nicht." }, 404);

    const tarifPE = await tarifWegPruefen({
      store: store(),
      s: { ...s, rolle: rolleWirksam },
      betrieb: mandant,
      funktionsNr: "R16",
      pfad: PFAD,
      art: "lesen",
      k: kennungPerson(s),
      wer: { rolle: rolleWirksam, weg: PFAD, verfahren: req.method },
    });
    if (!tarifPE.ok) return tarifPE.response;

    const bz = await bremse("gutachten", kennungPerson(s));
    if (!bz.frei) return zuVielAntwort(bz.wartet);

    const laenge = Number(req.headers.get("content-length") || 0);
    if (Number.isFinite(laenge) && laenge > RUMPF_MAX) return antwort({ fehler: "Anfrage zu groß." }, 413);
    const roh = await req.text();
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
    if (Object.getOwnPropertySymbols(rumpf).length > 0
      || Object.keys(rumpf).some((k) => !ERLAUBTE_SCHLUESSEL.has(k))
      || !Object.hasOwn(rumpf, "bericht")) {
      return antwort({ fehler: "Ungültig.", text: "Bitte nur bericht sowie optional varianten, ym und creditsFreigabe senden." }, 400);
    }

    const hatYm = Object.prototype.hasOwnProperty.call(rumpf, "ym") && rumpf.ym !== undefined;
    if (hatYm && (typeof rumpf.ym !== "string" || !YM_RE.test(rumpf.ym))) {
      return antwort({ fehler: "Ungültig.", text: "Bitte einen gültigen Monat (JJJJ-MM) senden." }, 400);
    }
    const hatRumpfFreigabe = Object.prototype.hasOwnProperty.call(rumpf, "creditsFreigabe") && rumpf.creditsFreigabe !== undefined;
    if (hatRumpfFreigabe && (!Number.isInteger(rumpf.creditsFreigabe) || rumpf.creditsFreigabe < 0 || rumpf.creditsFreigabe > 40)) {
      return antwort({ fehler: "Ungültig.", text: "Bitte eine gültige Credit-Freigabe (0 bis 40) senden." }, 400);
    }
    const optFreigabe = Number.isInteger(opt && opt.creditsFreigabe) && opt.creditsFreigabe >= 0 && opt.creditsFreigabe <= 40
      ? opt.creditsFreigabe
      : undefined;
    const creditsFreigabe = hatRumpfFreigabe ? rumpf.creditsFreigabe : optFreigabe;

    /* Nach asynchronen Schritten (Tarifprüfung, Bremse, req.text) Gate, Raumtor, Bestand, Pflicht-2FA, Rolle und Betrieb erneut prüfen. */
    const frisch = await frischFrei(s, an, req);
    if (!frisch.ok) return frisch.response || antwort(frisch.daten, frisch.status);

    const bericht = pruefeBericht(frisch.mandant, rumpf.bericht);
    if (!bericht) return antwort({ ok: false, fehler: "bericht_ungueltig" }, 400);
    if (hatYm && bericht.ym !== rumpf.ym) return antwort({ ok: false, fehler: "anderer_monat" }, 400);
    const varianten = pruefeVarianten(frisch.mandant, rumpf.varianten);
    if (varianten === null) return antwort({ ok: false, fehler: "varianten_ungueltig" }, 400);

    const sitzung = { ...s, rolle: frisch.rolleWirksam, person: String(s.person) };
    const dispatcher = waehleDispatcher(opt, frisch.mandant);
    const ergebnis = await planvorschlagMitDispatcher({
      sitzung,
      bericht,
      varianten,
      ...(hatYm ? { ym: rumpf.ym } : {}),
      freigegeben: true,
      planertextFreigegeben: an === true,
      kiSteuerung: frisch.mandant.einstellungen && typeof frisch.mandant.einstellungen === "object"
        ? frisch.mandant.einstellungen.kiSteuerung
        : undefined,
      notschalter: kiNotschalterGreift(s.bestand, frisch.mandant.id),
      dispatcher,
      rohMandant: frisch.mandant,
      heute: laufenderTag(),
      ...(creditsFreigabe !== undefined ? { creditsFreigabe } : {}),
    });
    if (!ergebnis || ergebnis.ok !== true) {
      const grund = ergebnis && typeof ergebnis.grund === "string" && KENNUNG_RE.test(ergebnis.grund)
        ? ergebnis.grund
        : "bericht_ungueltig";
      return antwort({ ok: false, fehler: grund }, 400);
    }

    /* Nach optionalem KI-Aufruf Gate, Raumtor, Pflicht-2FA, Rolle, Betrieb, Notschalter, Tarif und Credits erneut prüfen (fail-closed). */
    if (ergebnis.zusammenfassung && ergebnis.zusammenfassung.verfuegbar === true) {
      const nach = await frischFrei(s, an, req);
      if (!nach.ok) return nach.response || antwort(nach.daten, nach.status);
      const nachTarif = await tarifZugriffPruefen({
        store: store(),
        s: { ...s, rolle: nach.rolleWirksam },
        betrieb: nach.mandant,
        funktionsNr: "R16",
        pfad: PFAD,
        art: "lesen",
        k: kennungPerson(s),
      });
      if (nachTarif.blockiert) {
        if (nachTarif.status === 503) {
          return antwort({ fehler: "Gerade nicht verfügbar.", text: "Bitte in einigen Sekunden noch einmal versuchen." }, 503);
        }
        return antwort({
          ok: false,
          code: TARIF_FEHLERCODES.NICHT_ENTHALTEN,
          fehler: "Diese Funktion ist im aktuellen Tarif nicht enthalten.",
        }, 403);
      }
      if (creditsGesperrt(nach.mandant)) {
        return antwort(mitKiHinweis({
          ok: false,
          code: "KI_KONTINGENT",
          fehler: "Das monatliche Credit-Kontingent ist ausgeschöpft.",
        }, KI_HINWEIS_CODES.creditsErschoepft), 402);
      }
    }

    return mitTarifHinweis(antwort(ergebnis, 200), tarifPE.erg);
  } catch (e) {
    if (voruebergehend(e)) return antwort({ fehler: "Gerade nicht verfügbar.", text: "Bitte in einigen Sekunden noch einmal versuchen." }, 503);
    /* Nie der Text der Ausnahme: er könnte Plandaten oder Geheimnisse nennen. */
    await protokoll("fehler", kennungPerson(null), "planvorschlag-erklaerung", "Fehler in der Planvorschlag-Erklärung").catch(() => {});
    return antwort({ fehler: "Serverfehler", text: "Das hat nicht geklappt. Versuch es noch einmal." }, 500);
  }
}

export const config = {
  path: "/api/planvorschlag-erklaerung",
  rumpfMax: RUMPF_MAX,
  aktiv: () => PLANERTEXT_AN === true,
  lesegrenze: true,
  kiDispatcher: true,
};
