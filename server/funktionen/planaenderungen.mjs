import { createHash } from "node:crypto";
import { getStore } from "../lib/ablage.mjs";
import { bremse, kennungPerson, herkunftErlaubt, zuVielAntwort, protokoll } from "../lib/schutz.mjs";
import { bestandLesenStreng, unterRaumsperre, voruebergehend } from "../lib/bestand.mjs";
import { arbeitssitzungLesen } from "../lib/arbeitssitzung.mjs";
import { sitzungsRaumTor } from "../lib/loeschbuch.mjs";
import { wirksameRolle, sitzungsRolleBekannt, eigenerMandant } from "../lib/rechte.mjs";
import { rollenSitzungOhneFaktor } from "../lib/betreiber-zweifaktor.mjs";
import { sitzungBeenden, merkmalAus } from "../lib/sitzungen.mjs";
import { kiBetriebsEntscheidung } from "../lib/ki-steuerung.mjs";
import { kiNotschalterGreift } from "../lib/schalter.mjs";
import { laufenderTag } from "../lib/planfreigabe.mjs";
import { kiBuchungAuswerten } from "../lib/intelligence-buchung.mjs";
import { standLesen, standSchreiben } from "../lib/aenderungsstand.mjs";
import { aenderungsuebersicht, meineAenderungen, aenderungsstandErzeugen } from "../lib/intelligence/funktionen/aenderungsuebersicht.mjs";
import { zuTief, zuTiefRumpf } from "../lib/rumpftiefe.mjs";
import { mitTarifHinweis, tarifWegPruefen, tarifZugriffPruefen } from "../lib/tarif-weg.mjs";
import { geminiKundenCreditStand } from "../lib/intelligence/transport/gemini-status.mjs";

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

const store = () => getStore({ name: "centric", consistency: "strong" });
const antwort = (d, status = 200) => new Response(JSON.stringify(d), {
  status, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" } });

/** Abdruck der Zellen, die die Person gerade gesehen hat: `gesehen` legt nur ab, was die Liste mit genau diesem Abdruck gezeigt hat. */
const abdruck = (zellen) => createHash("sha256").update(JSON.stringify(zellen)).digest("hex").slice(0, 32);
const ABDRUCK = /^[0-9a-f]{32}$/;

const PLANUNG = new Set(["leitung", "planer"]);
const FREMD = (s) => s.demo === true || s.nurSicherung === true || s.intelligence === true || s.platzhalter === true;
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

function creditsGesperrt(mandant, monat = laufenderTag().slice(0, 7)) {
  const b = kiBuchungAuswerten(mandant, monat);
  if (b.quelle === "keine") return false;
  if (b.gesperrt) return true;
  if (b.quelle === "preisgestaltung") return false;
  const stand = geminiKundenCreditStand(b.standEingabe);
  return !stand || stand.gesperrt === true;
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

    const rumpf = await req.json().catch(() => null);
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
        const frischGelesen = await bestandLesenStreng(store(), s.bestand);
        const frischBestand = frischGelesen && frischGelesen.bestand;
        const frischRolle = wirksameRolle(s, frischBestand);
        if (rollenSitzungOhneFaktor(s, frischRolle)) {
          await sitzungBeenden(sitzungsToken);
          return antwort({ fehler: "Für diese Rolle ist ein zweiter Faktor Pflicht. Bitte neu anmelden.", zweifaktor: "neu-anmelden" }, 401);
        }
        if (!ARTEN[frischRolle]) return antwort({ fehler: "Keine Berechtigung." }, 403);
        const frischMandant = eigenerMandant(frischBestand, s);
        const frischOk = !!frischMandant && kiBetriebsEntscheidung(frischMandant.einstellungen, "F15") === "OK" && !kiNotschalterGreift(s.bestand, frischMandant.id);
        if (!frischOk) return antwort({ fehler: "Gibt es nicht." }, 404);
        const e = await aenderungsstandErzeugen({
          ...gemeinsam,
          sitzung: { ...s, rolle: frischRolle, person: String(s.person) },
          ladeBestand: async () => frischBestand,
          schalter: { prozess: () => "an", laufzeit: () => (frischOk ? "an" : "aus") },
        });
        /* Nur ablegen, was die Person gesehen hat: hat sich der Plan seit der Liste geändert, nichts ablegen (409, neu laden). */
        if (abdruck(e.zellen) !== rumpf.stand) return antwort({ fehler: "Der Plan hat sich geändert.", text: "Der Plan hat sich seit der Anzeige geändert. Bitte neu laden." }, 409);
        const ok = await standSchreiben(store(), { raum: s.bestand, person: sitzung.person, betrieb: e.betrieb, art: e.art }, e.zellen);
        if (!ok) return antwort({ fehler: "Nicht abgelegt.", text: "Der Stand ist zu groß, um ihn abzulegen." }, 422);
        return mitTarifHinweis(antwort({ ok: true, art: PLANUNG.has(frischRolle) ? "planung" : "eigene" }), tarifPA.erg);
      });
    }

    /* Nach asynchronen Schritten (Bremse, req.json) Raumtor, Bestand, Pflicht-2FA, Rolle, Pause und Notschalter erneut prüfen. */
    const vorTor = await sitzungsRaumTor(store(), s);
    if (vorTor) return vorTor;
    const vorGelesen = await bestandLesenStreng(store(), s.bestand);
    const vorBestand = vorGelesen && vorGelesen.bestand;
    const vorRolle = wirksameRolle(s, vorBestand);
    if (rollenSitzungOhneFaktor(s, vorRolle)) {
      await sitzungBeenden(sitzungsToken);
      return antwort({ fehler: "Für diese Rolle ist ein zweiter Faktor Pflicht. Bitte neu anmelden.", zweifaktor: "neu-anmelden" }, 401);
    }
    if (!ARTEN[vorRolle]) return antwort({ fehler: "Keine Berechtigung." }, 403);
    const vorMandant = eigenerMandant(vorBestand, s);
    const vorOk = !!vorMandant && kiBetriebsEntscheidung(vorMandant.einstellungen, "F15") === "OK" && !kiNotschalterGreift(s.bestand, vorMandant.id);
    if (!vorOk) return antwort({ fehler: "Gibt es nicht." }, 404);
    const frischGemeinsam = {
      ...gemeinsam,
      sitzung: { ...s, rolle: vorRolle, person: String(s.person) },
      ladeBestand: async () => vorBestand,
      schalter: { prozess: () => "an", laufzeit: () => (vorOk ? "an" : "aus") },
    };
    const ladeStand = (raum, sitz, k) => standLesen(store(), { raum, person: sitz.person, betrieb: k.betrieb, art: k.art });
    const r = PLANUNG.has(vorRolle)
      ? await aenderungsuebersicht({ ...frischGemeinsam, ladeStand, ...(!creditsGesperrt(vorMandant) && opt && opt.dispatcher ? { dispatcher: opt.dispatcher } : {}) })
      : await meineAenderungen({ ...frischGemeinsam, ladeStand });
    /* Nach optionalem KI-Aufruf Raumtor, Pflicht-2FA, Rolle, Notschalter und Betriebssteuerung erneut prüfen (fail-closed). */
    if (r.zusammenfassung && r.zusammenfassung.verfuegbar === true) {
      const nachTor = await sitzungsRaumTor(store(), s);
      if (nachTor) return nachTor;
      const nachGelesen = await bestandLesenStreng(store(), s.bestand);
      const nachBestand = nachGelesen && nachGelesen.bestand;
      const nachRolle = wirksameRolle(s, nachBestand);
      if (rollenSitzungOhneFaktor(s, nachRolle)) {
        await sitzungBeenden(sitzungsToken);
        return antwort({ fehler: "Für diese Rolle ist ein zweiter Faktor Pflicht. Bitte neu anmelden.", zweifaktor: "neu-anmelden" }, 401);
      }
      if (!PLANUNG.has(nachRolle)) return antwort({ fehler: "Keine Berechtigung." }, 403);
      const nachMandant = eigenerMandant(nachBestand, s);
      const nachOk = !!nachMandant && kiBetriebsEntscheidung(nachMandant.einstellungen, "F15") === "OK" && !kiNotschalterGreift(s.bestand, nachMandant.id) && !creditsGesperrt(nachMandant);
      if (!nachOk) return antwort({ fehler: "Gibt es nicht." }, 404);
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
  rumpfMax: 1024,
  aktiv: () => AENDERUNGEN_AN === true,
  lesegrenze: true,
  kiDispatcher: true,
};
