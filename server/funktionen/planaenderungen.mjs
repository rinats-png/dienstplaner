import { createHash } from "node:crypto";
import { getStore } from "../lib/ablage.mjs";
import { bremse, kennungPerson, herkunftErlaubt, zuVielAntwort, protokoll } from "../lib/schutz.mjs";
import { bestandLesenStreng, unterRaumsperre, voruebergehend } from "../lib/bestand.mjs";
import { arbeitssitzungLesen } from "../lib/arbeitssitzung.mjs";
import { sitzungsRaumTor } from "../lib/loeschbuch.mjs";
import { wirksameRolle, sitzungsRolleBekannt, eigenerMandant } from "../lib/rechte.mjs";
import { rollenSitzungOhneFaktor } from "../lib/betreiber-zweifaktor.mjs";
import { sitzungBeenden, merkmalAus } from "../lib/sitzungen.mjs";
import { KI_HINWEIS_CODES, istKiFuerMandantGesperrt, kiFrischFrei, mitKiHinweis, pilotFehlerText } from "../lib/intelligence/transport/ki-route-schutz.mjs";
import { kiBetriebsEntscheidung } from "../lib/ki-steuerung.mjs";
import { kiNotschalterGreift } from "../lib/schalter.mjs";
import { laufenderTag } from "../lib/planfreigabe.mjs";
import { standLesen, standSchreiben } from "../lib/aenderungsstand.mjs";
import { aenderungsuebersicht, meineAenderungen, aenderungsstandErzeugen } from "../lib/intelligence/funktionen/aenderungsuebersicht.mjs";
import { zuTief, zuTiefRumpf } from "../lib/rumpftiefe.mjs";
import { mitTarifHinweis, tarifWegPruefen, tarifZugriffPruefen } from "../lib/tarif-weg.mjs";

/* ==========================================================================
   ÄNDERUNGSÜBERSICHT (WP-I24, F15) — „Was hat sich im Plan geändert, seit ich zuletzt nachgesehen habe?“

     GET  /api/planaenderungen/status   was die Oberfläche zeigen darf: { verfuegbar, art: "planung" | "eigene" }
     POST /api/planaenderungen          { zeitraum: { von, bis } } → die berechnete Liste (Planung/Leitung: der Plan ihrer
                                        Sicht; Beschäftigte: NUR die eigenen Änderungen an veröffentlichten Tagen)
     POST /api/planaenderungen/gesehen  { zeitraum: { von, bis } } → legt den heutigen Stand als „gesehen“ ab (eine Ablage je
                                        Person und Raum, 60 Tage, server/lib/aenderungsstand.mjs)

   Zwei Ebenen: die Konstante AENDERUNGEN_AN (unten, seit 17.12.2026 an; aus = 404 vor jedem Rumpf, `config.aktiv`)
   und der Betrieb (Hauptschalter, Pause, Mitbestimmungsfrage und Schalter F15 der Intelligence-Steuerung, ki-steuerung.mjs;
   nicht freigegeben = 404). Danach entscheidet die WIRKSAME Rolle (Person im Betrieb, nicht der Zugangscode): Leitung und Planung
   bekommen die Planungsübersicht, Beschäftigte die eigene; alle anderen (Schichtverantwortung, Betriebsrat, Betreiber, Kunde,
   Demo-, Sicherungs- und Intelligence-Zugänge, unbekannte Rollen) 403. Rolle, Person, Raum und Betrieb stammen nur aus der Sitzung.
   Kein Modell, kein Gateway, kein Netz: die Zusammenfassung ist „nicht verfügbar“. Der Rumpf trägt nur den Zeitraum (bei `gesehen` dazu den Abdruck `stand` der gezeigten Liste; weicht er ab: 409).
   ========================================================================== */

/** Schalter der Änderungsübersicht (WP-I24). Harte Konstante im Code nach dem Muster von ENTWURFSMODELL_AN und PLANER_AN, ausdrücklich
    NICHT über die Umgebung schaltbar. AN seit 17.12.2026 (Betreiberfreigabe zur Aktivierung vom 17.12.2026; lokal gerechnet, kein Modell,
    kein Netz). Je Betrieb bleibt die Funktion F15 der Intelligence-Steuerung (Hauptschalter, Pause, Mitbestimmungsfrage) maßgeblich.
    Die Prüfungen schalten sie über den Parameter `an` von `planaenderungenBehandeln` um. Aus: der Weg ist nicht eingehängt (`config.aktiv`) und antwortet auch beim direkten Aufruf 404. */
export const AENDERUNGEN_AN = true;

const RUMPF_MAX = 1024;
const store = () => getStore({ name: "centric", consistency: "strong" });
const antwort = (d, status = 200) => new Response(JSON.stringify(d), {
  status, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", "x-content-type-options": "nosniff" } });

/** Abdruck der Zellen, die die Person gerade gesehen hat: `gesehen` legt nur ab, was die Liste mit genau diesem Abdruck gezeigt hat. */
const abdruck = (zellen) => createHash("sha256").update(JSON.stringify(zellen)).digest("hex").slice(0, 32);
const ABDRUCK = /^[0-9a-f]{32}$/;

const PLANUNG = new Set(["leitung", "planer"]);
const ALLE_ROLLEN = new Set(["leitung", "planer", "mitarbeiter"]);
const FREMD = (s) => s.demo === true || s.nurSicherung === true || s.intelligence === true || s.platzhalter === true || s.support === true;
const ARTEN = { leitung: "planung", planer: "planung", mitarbeiter: "eigene" };

/** Fehlercode des Kerns → Antwort. Nie ein Text aus dem Kern (er könnte Daten nennen). */
function kernFehler(e) {
  const c = e && typeof e.code === "string" ? e.code : "";
  if (c === "KI_AUS" || c === "KI_FUNKTION" || c === "KI_NICHT_GEFUNDEN") return antwort({ fehler: "Gibt es nicht." }, 404);
  if (c === "KI_ROLLE") return antwort({ fehler: "Keine Berechtigung." }, 403);
  if (c === "KI_EINGABE") return antwort({ fehler: "Ungültig.", text: "Bitte nur einen Zeitraum von höchstens 62 Tagen senden." }, 400);
  /* Bewusst 403, nie 401: ein 401 beendet in der Oberfläche die Sitzung. Die Sitzung ist hier schon geprüft. */
  if (c === "KI_NICHT_ANGEMELDET") return antwort({ fehler: "Keine Berechtigung." }, 403);
  return null;
}

export default (req, kontext) => planaenderungenBehandeln(req, AENDERUNGEN_AN, kontext && kontext.dispatcher ? { dispatcher: kontext.dispatcher } : {});

async function waehleDispatcher(opt, s, mandant) {
  const sp = await istKiFuerMandantGesperrt(store(), s.bestand, mandant, laufenderTag());
  if (sp.gesperrt) return null;
  const d = opt && opt.dispatcher && typeof opt.dispatcher.ausfuehren === "function"
    && typeof opt.dispatcher.status === "function"
    ? opt.dispatcher
    : null;
  if (!d) return null;
  try { return d.status()?.bereit === true ? d : null; } catch { return null; }
}

/** @param {Request} req @param {boolean} [an] nur für Prüfungen (Vorgabe AENDERUNGEN_AN) @param {{ dispatcher?: { status: () => any, ausfuehren: Function } | null }} [opt] */
export async function planaenderungenBehandeln(req, an = AENDERUNGEN_AN, opt = {}) {
  const url = new URL(req.url);
  const pfad = url.pathname;
  const istStatus = pfad === "/api/planaenderungen/status";
  const istGesehen = pfad === "/api/planaenderungen/gesehen";
  const istListe = pfad === "/api/planaenderungen";
  if (!istStatus && !istGesehen && !istListe) return antwort({ fehler: "Unbekannter Pfad." }, 404);
  if ((istStatus && req.method !== "GET") || ((istGesehen || istListe) && req.method !== "POST"))
    return antwort({ fehler: "Methode nicht erlaubt." }, 405);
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
    /* Ohne Person gibt es keinen „eigenen“ Stand und keine Zuordnung zur Rolle im Betrieb. */
    if (typeof s.person !== "string" && typeof s.person !== "number") return antwort({ fehler: "Keine Berechtigung." }, 403);

    const gelesen = await bestandLesenStreng(store(), s.bestand);
    const bestand = gelesen && gelesen.bestand;
    const rolleWirksam = wirksameRolle(s, bestand);
    if (rollenSitzungOhneFaktor(s, rolleWirksam)) {
      await sitzungBeenden(sitzungsToken);
      return antwort({ fehler: "Für diese Rolle ist ein zweiter Faktor Pflicht. Bitte neu anmelden.", zweifaktor: "neu-anmelden" }, 401);
    }
    const art = ARTEN[rolleWirksam];
    if (!art) return antwort({ fehler: "Keine Berechtigung." }, 403);

    /* Zweite Ebene: der Betrieb. Nicht freigegeben, pausiert oder unlesbar: für die Oberfläche „nicht vorhanden“. */
    const mandant = eigenerMandant(bestand, s);
    const betriebOk = !!mandant && kiBetriebsEntscheidung(mandant.einstellungen, "F15") === "OK" && !kiNotschalterGreift(s.bestand, mandant.id);
    if (istStatus) {
      if (!betriebOk) return antwort({ verfuegbar: false, art: null });
      const tarifStatus = await tarifZugriffPruefen({ store: store(), s: { ...s, rolle: rolleWirksam }, betrieb: mandant, funktionsNr: "R16", pfad, art: "lesen", k: kennungPerson(s) });
      if (tarifStatus.blockiert) return antwort({ verfuegbar: false, art: null });
      return mitTarifHinweis(antwort({ verfuegbar: true, art }), tarifStatus);
    }
    if (!betriebOk) return antwort({ fehler: "Gibt es nicht." }, 404);
    const tarifPA = await tarifWegPruefen({
      store: store(), s: { ...s, rolle: rolleWirksam }, betrieb: mandant, funktionsNr: "R16",
      pfad, art: istGesehen ? "schreiben" : "lesen", k: kennungPerson(s), wer: { rolle: rolleWirksam, weg: pfad, verfahren: req.method },
    });
    if (!tarifPA.ok) return tarifPA.response;

    const bz = await bremse("planaenderungen", kennungPerson(s));
    if (!bz.frei) return zuVielAntwort(bz.wartet);

    const roh = await req.text().catch(() => null);
    if (roh === null) return antwort({ fehler: "Ungültig." }, 400);
    if (Buffer.byteLength(roh, "utf8") > RUMPF_MAX) return antwort({ fehler: "Anfrage zu groß." }, 413);
    let rumpf = null;
    try { rumpf = JSON.parse(roh); } catch { rumpf = null; }
    if (zuTief(rumpf)) return antwort(zuTiefRumpf(), 400);
    if (!rumpf || typeof rumpf !== "object" || Array.isArray(rumpf) || Object.keys(rumpf).some((k) => k !== "zeitraum" && !(istGesehen && k === "stand")))
      return antwort({ fehler: "Ungültig.", text: "Bitte nur einen Zeitraum senden." }, 400);
    if (istGesehen && !(typeof rumpf.stand === "string" && ABDRUCK.test(rumpf.stand)))
      return antwort({ fehler: "Ungültig.", text: "Bitte den Stand der gezeigten Liste mitsenden." }, 400);

    const sitzung = { ...s, rolle: rolleWirksam, person: String(s.person) };
    const gemeinsam = {
      sitzung, anfrage: { zeitraum: rumpf.zeitraum }, heute: laufenderTag(),
      ladeBestand: async () => bestand,
      schalter: { prozess: () => "an", laufzeit: () => (betriebOk ? "an" : "aus") },
      funktionenFreigegeben: ["F15"],
    };

    if (istGesehen) {
      return await unterRaumsperre(s.bestand, async () => {
        const frisch = await kiFrischFrei({ store: store(), s, sitzungsToken, rollen: ALLE_ROLLEN, funktionen: ["F15"], pfad, art: "schreiben", tarifPruefen: true, antwort });
        if (!frisch.ok) return frisch.response;
        const frischRolle = frisch.rolleWirksam;
        const frischBestand = frisch.bestand;
        const e = await aenderungsstandErzeugen({
          ...gemeinsam,
          sitzung: { ...s, rolle: frischRolle, person: String(s.person) },
          ladeBestand: async () => frischBestand,
          schalter: { prozess: () => "an", laufzeit: () => "an" },
        });
        /* Nur ablegen, was die Person gesehen hat: hat sich der Plan seit der Liste geändert, nichts ablegen (409, neu laden). */
        if (abdruck(e.zellen) !== rumpf.stand) return antwort({ fehler: "Der Plan hat sich geändert.", text: "Der Plan hat sich seit der Anzeige geändert. Bitte neu laden." }, 409);
        const ok = await standSchreiben(store(), { raum: s.bestand, person: sitzung.person, betrieb: e.betrieb, art: e.art }, e.zellen);
        if (!ok) return antwort({ fehler: "Nicht abgelegt.", text: "Der Stand ist zu groß, um ihn abzulegen." }, 422);
        return mitTarifHinweis(antwort({ ok: true, art: PLANUNG.has(frischRolle) ? "planung" : "eigene" }), tarifPA.erg);
      });
    }

    /* Nach asynchronen Schritten (Bremse, req.json) Raumtor, Bestand, Pflicht-2FA, Rolle, Pause, Notschalter und Tarif erneut prüfen. */
    const vor = await kiFrischFrei({ store: store(), s, sitzungsToken, rollen: ALLE_ROLLEN, funktionen: ["F15"], pfad, art: "lesen", tarifPruefen: true, antwort });
    if (!vor.ok) return vor.response;
    const vorBestand = vor.bestand;
    const vorRolle = vor.rolleWirksam;
    const vorMandant = vor.mandant;
    const frischGemeinsam = {
      ...gemeinsam,
      sitzung: { ...s, rolle: vorRolle, person: String(s.person) },
      ladeBestand: async () => vorBestand,
      schalter: { prozess: () => "an", laufzeit: () => "an" },
    };
    const ladeStand = (raum, sitz, k) => standLesen(store(), { raum, person: sitz.person, betrieb: k.betrieb, art: k.art });
    const dispatcherAktiv = PLANUNG.has(vorRolle) ? await waehleDispatcher(opt, s, vorMandant) : null;
    const r = PLANUNG.has(vorRolle)
      ? await aenderungsuebersicht({ ...frischGemeinsam, ladeStand, ...(dispatcherAktiv ? { dispatcher: dispatcherAktiv } : {}) })
      : await meineAenderungen({ ...frischGemeinsam, ladeStand });
    /* Nach optionalem KI-Aufruf Raumtor, Pflicht-2FA, Rolle, Notschalter, Betriebssteuerung, Tarif und Credits erneut prüfen (fail-closed). */
    if (r.zusammenfassung && r.zusammenfassung.verfuegbar === true) {
      const nach = await kiFrischFrei({ store: store(), s, sitzungsToken, rollen: PLANUNG, funktionen: ["F15"], pfad, art: "lesen", tarifPruefen: true, creditsPruefen: null, nachAufruf: true, antwort });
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
    /* Abdruck des Plans, auf dem diese Liste beruht (für „gesehen“). */
    const jetzt = await aenderungsstandErzeugen(frischGemeinsam);
    return mitTarifHinweis(antwort({ ...r, stand: abdruck(jetzt.zellen) }), tarifPA.erg);
  } catch (e) {
    const k = kernFehler(e);
    if (k) return k;
    if (voruebergehend(e)) return antwort({ fehler: "Gerade nicht verfügbar.", text: "Bitte in einigen Sekunden noch einmal versuchen." }, 503);
    /* Nie der Text der Ausnahme: er könnte Plandaten nennen. */
    await protokoll("fehler", kennungPerson(null), "planaenderungen", "Fehler in der Änderungsübersicht").catch(() => {});
    return antwort({ fehler: "Serverfehler", text: "Das hat nicht geklappt. Versuch es noch einmal." }, 500);
  }
}

export const config = {
  path: ["/api/planaenderungen", "/api/planaenderungen/status", "/api/planaenderungen/gesehen"],
  rumpfMax: RUMPF_MAX,
  aktiv: () => AENDERUNGEN_AN === true,
  lesegrenze: true,
  kiDispatcher: true,
};
