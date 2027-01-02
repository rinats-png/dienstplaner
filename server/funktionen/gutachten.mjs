import { getStore } from "../lib/ablage.mjs";
import { bremse, kennungPerson, herkunftErlaubt, zuVielAntwort, protokoll } from "../lib/schutz.mjs";
import { bestandLesenStreng, voruebergehend } from "../lib/bestand.mjs";
import { arbeitssitzungLesen } from "../lib/arbeitssitzung.mjs";
import { sitzungsRaumTor } from "../lib/loeschbuch.mjs";
import { wirksameRolle, sitzungsRolleBekannt, eigenerMandant } from "../lib/rechte.mjs";
import { rollenSitzungOhneFaktor } from "../lib/betreiber-zweifaktor.mjs";
import { sitzungBeenden, merkmalAus } from "../lib/sitzungen.mjs";
import { KI_HINWEIS_CODES, kiFrischFrei, mitKiHinweis } from "../lib/ki-route-schutz.mjs";
import { kiBetriebsEntscheidung } from "../lib/ki-steuerung.mjs";
import { kiNotschalterGreift, gutachtenSchalterAn } from "../lib/schalter.mjs";
import { laufenderTag } from "../lib/planfreigabe.mjs";
import { kiBuchungAuswerten } from "../lib/intelligence-buchung.mjs";
import { pilotAktiv } from "../lib/paketstand-basis.mjs";
import { pilotBudgetAktivPruefen } from "../lib/intelligence/monitoring/pilot-budget.mjs";
import { begutachten, verbesserungZaehlen } from "../lib/intelligence/funktionen/gutachten.mjs";
import { verbessernZaehlAuftrag } from "../lib/planer-verbessern-aktion.mjs";
import { zuTief, zuTiefRumpf } from "../lib/rumpftiefe.mjs";
import { mitTarifHinweis, tarifWegPruefen, tarifZugriffPruefen } from "../lib/tarif-weg.mjs";
import { geminiKundenCreditStand } from "../lib/intelligence/transport/gemini-status.mjs";

/* ==========================================================================
   PLAN-GUTACHTEN (WP-I34, F18)

     GET  /api/gutachten/status  { verfuegbar }
     POST /api/gutachten         { ym }  Gutachten zum eigenen Plan des Monats

   Zwei Ebenen: die Vorgabe GUTACHTEN_AN (seit 17.12.2026 an; pausierbar über CENTRIC_GUTACHTEN_AN=aus → 404 vor jeder Prüfung, `config.aktiv`; Betreiberfreigabe
   zur Aktivierung vom 17.12.2026, die externe Einordnung nach der KI-Verordnung, E-17, steht aus) und der Betrieb (Vorgabe AUS:
   Hauptschalter, Pause, Mitbestimmungsfrage, Schalter F18; nicht freigegeben = 404). Nur Leitung und Planung nach der WIRKSAMEN Rolle.
   Der Verbessern-Teil läuft als Planer-Auftrag im Faden (eigene Sperren wie /api/planer-verbessern). Rolle, Person, Raum und Betrieb
   stammen nur aus der Sitzung. Kein Modell, kein Gateway, kein Netz, kein Schreiben.
   ========================================================================== */

/** Vorgabe AN seit 17.12.2026 (Betreiberfreigabe zur Aktivierung vom 17.12.2026; kein Modell, kein Netz, kein Schreiben).
    Über den Umgebungsschalter CENTRIC_GUTACHTEN_AN=aus (gelesen in lib/schalter.mjs: gutachtenSchalterAn) pausierbar (404).
    Je Betrieb bleiben Hauptschalter, Pause, Mitbestimmungsfrage und Schalter F18 maßgeblich. Nur Prüfungen übergeben `an`. */
export const GUTACHTEN_AN = true;

const RUMPF_MAX = 1024;
const store = () => getStore({ name: "centric", consistency: "strong" });
const antwort = (d, status = 200) => new Response(JSON.stringify(d), {
  status, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", "x-content-type-options": "nosniff" } });

const PLANUNG = new Set(["leitung", "planer"]);
const FREMD = (s) => s.demo === true || s.nurSicherung === true || s.intelligence === true || s.platzhalter === true || s.support === true;

const PILOT_INTERN_LECK_RE = /(€|\bEUR\b|\beuro\b|mikroeuro|marge|finanzierung|global(?:es|en|er|e)?\s*(?:monats|betriebs|kosten)?limit|gesamt(?:betriebs)?limit|api-?budget)/i;

function pilotFehlerText(pilotStatus) {
  if (pilotStatus?.abgelaufen) {
    return "Ihr 60-tägiger Pilotzeitraum ist beendet. Regelbasierte Funktionen bleiben weiterhin vollständig nutzbar.";
  }
  if (pilotStatus?.pausiert) {
    return "Ihr KI-Pilotkontingent ist derzeit pausiert. Regelbasierte Funktionen bleiben weiterhin vollständig nutzbar.";
  }
  const hinweis = pilotStatus?.kundenStand?.erschoepfungsGrundKunde;
  if (typeof hinweis === "string" && hinweis.trim() && !PILOT_INTERN_LECK_RE.test(hinweis)) {
    return hinweis.trim();
  }
  return "Ihr verfügbares KI-Pilotkontingent ist ausgeschöpft. Regelbasierte Funktionen bleiben weiterhin vollständig nutzbar.";
}

async function pilotStatusLaden(s, mandant) {
  if (!s || !mandant || s.demo === true) return null;
  const raum = typeof s.bestand === "string" ? s.bestand : "";
  const mandantId = mandant.id !== undefined && mandant.id !== null ? String(mandant.id) : "";
  if (!raum || !mandantId || raum.startsWith("demo-") || raum.startsWith("pt-") || mandantId.startsWith("pt-")) {
    return null;
  }
  try {
    return await pilotBudgetAktivPruefen(store(), { raum, mandantId });
  } catch {
    return pilotAktiv(mandant)
      ? { istPilot: true, aktiv: false, abgelaufen: false, pausiert: false, kundenStand: null }
      : null;
  }
}

function creditsGesperrt(mandant, monat = laufenderTag().slice(0, 7), pilotStatus = null) {
  if (pilotStatus && pilotStatus.istPilot === true) {
    return pilotStatus.aktiv !== true;
  }
  const b = kiBuchungAuswerten(mandant, monat);
  if (b.quelle === "keine") return false;
  if (b.gesperrt) return true;
  if (b.quelle === "preisgestaltung") return false;
  const stand = geminiKundenCreditStand(b.standEingabe);
  return !stand || stand.gesperrt === true;
}

/** Darf F18 in diesem Betrieb jetzt antworten (Notschalter, Steuerung des Betriebs)? */
const betriebFrei = (s, mandant) => !!mandant && !kiNotschalterGreift(s.bestand, mandant.id) && kiBetriebsEntscheidung(mandant.einstellungen, "F18") === "OK";

/** Fehlercode des Kerns → Antwort. Nie ein Text aus dem Kern (er könnte Daten nennen). */
function kernFehler(e) {
  const c = e && typeof e.code === "string" ? e.code : "";
  if (c === "KI_AUS" || c === "KI_FUNKTION" || c === "KI_NICHT_GEFUNDEN") return antwort({ fehler: "Gibt es nicht." }, 404);
  if (c === "KI_EINGABE") return antwort({ fehler: "Ungültig.", text: "Für diese Anfrage gibt es kein Gutachten." }, 400);
  /* Bewusst 403, nie 401: ein 401 beendet in der Oberfläche die Sitzung. */
  if (c === "KI_ROLLE" || c === "KI_NICHT_ANGEMELDET") return antwort({ fehler: "Keine Berechtigung." }, 403);
  return null;
}

export default (req, kontext) => gutachtenBehandeln(req, GUTACHTEN_AN, kontext && kontext.dispatcher ? { dispatcher: kontext.dispatcher } : {});

/** @param {Request} req @param {boolean} [an] nur für Prüfungen (Vorgabe GUTACHTEN_AN) @param {{ dispatcher?: { status: () => any, ausfuehren: Function } | null, creditsFreigabe?: number }} [opt] */
export async function gutachtenBehandeln(req, an = GUTACHTEN_AN, opt = {}) {
  const url = new URL(req.url);
  const pfad = url.pathname;
  const istStatus = pfad === "/api/gutachten/status";
  const istListe = pfad === "/api/gutachten";
  if (!istStatus && !istListe) return antwort({ fehler: "Unbekannter Pfad." }, 404);
  if ((istStatus && req.method !== "GET") || (istListe && req.method !== "POST")) return antwort({ fehler: "Methode nicht erlaubt." }, 405);
  if (!istStatus && !herkunftErlaubt(req)) return antwort({ fehler: "Diese Anfrage kommt nicht von der Anwendung." }, 403);
  /* Erste Ebene (auch hier, falls die Funktion ohne `config.aktiv` gerufen wird): aus = 404, noch vor der Sitzung. */
  if (an !== true || !gutachtenSchalterAn()) return antwort({ fehler: "Gibt es nicht." }, 404);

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
    if (!PLANUNG.has(rolleWirksam)) return antwort({ fehler: "Keine Berechtigung." }, 403);

    /* Zweite Ebene: der Betrieb. Nicht freigegeben, pausiert oder unlesbar: für die Oberfläche „nicht vorhanden“. */
    const mandant = eigenerMandant(bestand, s);
    const frei = betriebFrei(s, mandant);
    if (istStatus) {
      if (!frei) return antwort({ verfuegbar: false });
      const tarifStatus = await tarifZugriffPruefen({ store: store(), s: { ...s, rolle: rolleWirksam }, betrieb: mandant, funktionsNr: "R16", pfad, art: "lesen", k: kennungPerson(s) });
      if (tarifStatus.blockiert) return antwort({ verfuegbar: false });
      return mitTarifHinweis(antwort({ verfuegbar: true }), tarifStatus);
    }
    if (!frei) return antwort({ fehler: "Gibt es nicht." }, 404);
    const tarifGU = await tarifWegPruefen({
      store: store(), s: { ...s, rolle: rolleWirksam }, betrieb: mandant, funktionsNr: "R16",
      pfad, art: "lesen", k: kennungPerson(s), wer: { rolle: rolleWirksam, weg: pfad, verfahren: req.method },
    });
    if (!tarifGU.ok) return tarifGU.response;

    const bz = await bremse("gutachten", kennungPerson(s));
    if (!bz.frei) return zuVielAntwort(bz.wartet);

    const roh = await req.text().catch(() => null);
    if (roh === null) return antwort({ fehler: "Ungültig." }, 400);
    if (Buffer.byteLength(roh, "utf8") > RUMPF_MAX) return antwort({ fehler: "Anfrage zu groß." }, 413);
    let rumpf = null;
    try { rumpf = JSON.parse(roh); } catch { rumpf = null; }
    if (zuTief(rumpf)) return antwort(zuTiefRumpf(), 400);
    /* Nach asynchronen Schritten (Bremse, req.json) Killswitch, Raumtor, Bestand, Pflicht-2FA, Rolle, Betrieb und Tarif erneut prüfen. */
    const frisch = await frischFrei(s, an, sitzungsToken, pfad, "lesen");
    if (!frisch.ok) return frisch.response;
    const sitzung = { ...s, rolle: frisch.rolleWirksam, person: String(s.person) };
    const frischMandant = frisch.mandant;
    const frischPilot = await pilotStatusLaden(s, frischMandant);
    const injiziert = !creditsGesperrt(frischMandant, undefined, frischPilot) && opt && opt.dispatcher
      && typeof opt.dispatcher.status === "function" && typeof opt.dispatcher.ausfuehren === "function"
      ? opt.dispatcher
      : null;
    const dispatcher = injiziert && (() => { try { return injiziert.status()?.bereit === true ? injiziert : null; } catch { return null; } })();
    const hatRumpfFreigabe = !!rumpf && typeof rumpf === "object" && !Array.isArray(rumpf)
      && Object.hasOwn(rumpf, "creditsFreigabe") && rumpf.creditsFreigabe !== undefined;
    const optFreigabe = Number.isInteger(opt && opt.creditsFreigabe) && opt.creditsFreigabe >= 0 && opt.creditsFreigabe <= 40
      ? opt.creditsFreigabe
      : undefined;
    const r = await begutachten({
      sitzung,
      anfrage: rumpf,
      heute: laufenderTag(),
      ladeBestand: async () => frisch.bestand,
      freigegeben: true,
      ...(dispatcher ? { dispatcher, rohMandant: frischMandant } : {}),
      ...(!hatRumpfFreigabe && optFreigabe !== undefined ? { creditsFreigabe: optFreigabe } : {}),
    });
    /* Nach optionalem KI-Aufruf Notschalter, Pause, Raumtor, Pflicht-2FA, Rolle, Betrieb, Tarif und Credit-Sperre erneut prüfen (fail-closed). */
    if (r.zusammenfassung && r.zusammenfassung.verfuegbar === true) {
      const nach = await frischFrei(s, an, sitzungsToken, pfad, "lesen", null, true);
      if (!nach.ok) return nach.response;
      const nachPilot = await pilotStatusLaden(s, nach.mandant);
      if (creditsGesperrt(nach.mandant, undefined, nachPilot)) {
        return antwort(mitKiHinweis({
          ok: false,
          code: "KI_KONTINGENT",
          fehler: nachPilot?.istPilot === true
            ? pilotFehlerText(nachPilot)
            : "Das monatliche Credit-Kontingent ist ausgeschöpft.",
        }, KI_HINWEIS_CODES.creditsErschoepft), 402);
      }
    }
    /* Verbessern-Modus (Plan 7.5): gerechnet im Planer-Faden, die Zahlen holt die Oberfläche über den Planer-Auftrag. Ohne Recht,
       Freigabe oder bei voller Warteschlange bleibt das Gutachten ohne diesen Teil. */
    let auftragId = null;
    if (!r.leer) {
      try {
        auftragId = await verbessernZaehlAuftrag({ store: store(), sitzung, ym: r.ym, jetzt: new Date(), auswerten: async (ergebnis) => {
          /* Killswitch, Raumtor, Pflicht-2FA, Rolle, Betriebssperre oder Tarif, während der Auftrag wartete oder rechnete: keine Zahlen. */
          const aktuell = await frischFrei(s, an, sitzungsToken, pfad, "lesen");
          if (!aktuell.ok) return null;
          return verbesserungZaehlen({ sitzung: { ...s, rolle: aktuell.rolleWirksam, person: String(s.person) }, bestand: aktuell.bestand, ym: r.ym, heute: laufenderTag(), ergebnis });
        } });
      } catch { auftragId = null; }
    }
    return mitTarifHinweis(antwort({ ...r, verbesserung: auftragId ? { auftragId } : null }), tarifGU.erg);
  } catch (e) {
    const k = kernFehler(e);
    if (k) return k;
    if (voruebergehend(e)) return antwort({ fehler: "Gerade nicht verfügbar.", text: "Bitte in einigen Sekunden noch einmal versuchen." }, 503);
    /* Nie der Text der Ausnahme: er könnte Plandaten nennen. */
    await protokoll("fehler", kennungPerson(null), "gutachten", "Fehler im Plan-Gutachten").catch(() => {});
    return antwort({ fehler: "Serverfehler", text: "Das hat nicht geklappt. Versuch es noch einmal." }, 500);
  }
}

export const config = {
  path: ["/api/gutachten", "/api/gutachten/status"],
  rumpfMax: RUMPF_MAX,
  aktiv: () => GUTACHTEN_AN === true && gutachtenSchalterAn(),
  lesegrenze: true,
  kiDispatcher: true,
};

/** Frische Prüfung von Killswitch, Raumtor, streng gelesenem Bestand, Pflicht-2FA, wirksamer Rolle, Betriebsfreigabe, Tarif und optional Credits (fail-closed). */
async function frischFrei(s, an, sitzungsToken, pfad = "/api/gutachten", art = "lesen", creditsPruefen = null, nachAufruf = typeof creditsPruefen === "function") {
  if (an !== true || !gutachtenSchalterAn()) return { ok: false, response: antwort({ fehler: "Gibt es nicht." }, 404) };
  return kiFrischFrei({ store: store(), s, sitzungsToken, rollen: PLANUNG, funktionen: ["F18"], pfad, art, tarifPruefen: true, creditsPruefen, nachAufruf, antwort });
}
