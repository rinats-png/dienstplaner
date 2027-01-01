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
import { kiNotschalterGreift } from "../lib/schalter.mjs";
import { laufenderTag } from "../lib/planfreigabe.mjs";
import { kiBuchungAuswerten } from "../lib/intelligence-buchung.mjs";
import { pilotAktiv } from "../lib/paketstand-basis.mjs";
import { pilotBudgetAktivPruefen } from "../lib/intelligence/monitoring/pilot-budget.mjs";
import { offenePersonenAm } from "../lib/klaerung.mjs";
import { ausfallVorschlag, AUSFALL_GRENZEN } from "../lib/intelligence/funktionen/ausfallvorschlag.mjs";
import { zuTief, zuTiefRumpf } from "../lib/rumpftiefe.mjs";
import { mitTarifHinweis, tarifWegPruefen, tarifZugriffPruefen } from "../lib/tarif-weg.mjs";
import { geminiBetriebsStatus, geminiKundenCreditStand } from "../lib/intelligence/transport/gemini-status.mjs";

/* ==========================================================================
   AUSFALL-VORSCHLAG (WP-I20 Rest, F3) — „Wer kann einspringen, wenn diese Person an diesem Tag ausfällt?“

     GET  /api/ausfallvorschlag/status  was die Oberfläche zeigen darf: { verfuegbar }
     POST /api/ausfallvorschlag         { ausfaelle: [{ personId, von, bis? }] } → Kandidaten je Ausfalltag (nur gerechnet,
                                        nichts eingeteilt, nichts geschrieben, nichts versendet). Mehrere Personen und Tage in EINEM Aufruf
                                        (Grippewelle: bis 30 Ausfälle, 100 Personentage) rechnen auf einem gemeinsamen gedachten Stand:
                                        kein Mensch wird für zwei Ausfälle am selben Tag vorgeschlagen (Kern, Punkt 11).

   Zwei Ebenen: die Konstante AUSFALL_AN (unten, seit 17.12.2026 an; aus = 404 vor jeder Prüfung, `config.aktiv`) und der Betrieb (Vorgabe AUS)
   (Hauptschalter, Pause, Mitbestimmungsfrage und Schalter F3 der Intelligence-Steuerung, ki-steuerung.mjs; nicht freigegeben = 404).
   Danach entscheidet die WIRKSAME Rolle (Person im Betrieb, nicht der Zugangscode): nur Leitung und Planung; alle anderen
   (Beschäftigte, Schichtverantwortung, Betriebsrat, Betreiber, Kunde, Demo-, Sicherungs- und Intelligence-Zugänge, unbekannte Rollen,
   Zugänge ohne Person) 403. Rolle, Person, Raum und Betrieb stammen nur aus der Sitzung; der Rumpf trägt nur die Ausfälle.
   Personen mit offenem Krankmeldungsfall an dem Tag sind nie Kandidat (RB-5): der Weg übergibt dem Kern `ausgeschlossenAm`
   (die Intelligence-Schicht liest selbst keine Fälle). Die Antwort nennt weder Abwesenheitsart noch Grund, Notiz oder Fall.
   Kein Modell, kein Gateway, kein Netz: der erklärende Text ist „nicht verfügbar“.
   ========================================================================== */

/** Schalter des Ausfall-Vorschlags (WP-I20). Harte Konstante im Code nach dem Muster von AENDERUNGEN_AN, ENTWURFSMODELL_AN und PLANER_AN,
    ausdrücklich NICHT über die Umgebung schaltbar. AN seit 17.12.2026 (Betreiberfreigabe zur Aktivierung vom 17.12.2026; lokal gerechnet, kein
    Modell, kein Netz). Je Betrieb bleibt die Funktion F3 der Intelligence-Steuerung (Hauptschalter, Pause, Mitbestimmungsfrage) maßgeblich.
    Die Prüfungen schalten sie über den Parameter `an` von `ausfallvorschlagBehandeln` um. Aus: der Weg ist nicht eingehängt (`config.aktiv`)
    und antwortet auch beim direkten Aufruf 404. */
export const AUSFALL_AN = true;

const RUMPF_MAX = 4096;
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
  if (c === "KI_EINGABE") {
    if (e && e.grund === "personen-grenze") {
      return antwort({
        fehler: "Ungültig.",
        code: "KI_EINGABE",
        grund: "personen-grenze",
        text: `Für den Ausfall-Vorschlag gilt derzeit eine Grenze von ${AUSFALL_GRENZEN.personen} Personen je Sicht. Bitte über einen bereichsbegrenzten Zugang oder die Ausfallkette arbeiten.`,
      }, 400);
    }
    return antwort({ fehler: "Ungültig.", text: `Bitte höchstens ${AUSFALL_GRENZEN.ausfaelle} Ausfälle senden, je höchstens ${AUSFALL_GRENZEN.tageJeAusfall} Tage, zusammen höchstens ${AUSFALL_GRENZEN.tageGesamt} Personentage. Bei mehr bitte die Anfrage teilen.` }, 400);
  }
  /* Bewusst 403, nie 401: ein 401 beendet in der Oberfläche die Sitzung. Die Sitzung ist hier schon geprüft. */
  if (c === "KI_NICHT_ANGEMELDET") return antwort({ fehler: "Keine Berechtigung." }, 403);
  return null;
}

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

export function creditsGesperrt(mandant, monat = laufenderTag().slice(0, 7), pilotStatus = null) {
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

export function waehleDispatcher(optionen, mandant, pilotStatus = null) {
  if (creditsGesperrt(mandant, undefined, pilotStatus)) return null;
  const injiziert = optionen && optionen.dispatcher && typeof optionen.dispatcher.ausfuehren === "function"
    && typeof optionen.dispatcher.status === "function"
    ? optionen.dispatcher
    : null;
  if (injiziert) {
    try { return injiziert.status()?.bereit === true ? injiziert : null; } catch { return null; }
  }
  /* Strang C (abnahme-c-schalter D): nur reiner BE-02-Status ohne gateway/*-Import.
     Der kanonische Laufzeit-Dispatcher kommt über server.mjs (hilfe.mjs:kiDispatcherHolen → kontext.dispatcher).
     Ohne injizierten Dispatcher bleibt dieser Weg fail-closed deterministisch. */
  try {
    const st = geminiBetriebsStatus();
    if (!st || st.bereit !== true || (st.euDatenresidenz !== true && st.globalPseudonymisiertFreigegeben !== true)) return null;
  } catch { /* fail closed */ }
  return null;
}

export default (req, kontext) => ausfallvorschlagBehandeln(req, AUSFALL_AN, kontext && kontext.dispatcher ? { dispatcher: kontext.dispatcher } : {});

/** @param {Request} req @param {boolean} [an] nur für Prüfungen (Vorgabe AUSFALL_AN) @param {{ dispatcher?: any, creditsFreigabe?: number }} [optionen] */
export async function ausfallvorschlagBehandeln(req, an = AUSFALL_AN, optionen = {}) {
  const url = new URL(req.url);
  const pfad = url.pathname;
  const istStatus = pfad === "/api/ausfallvorschlag/status";
  const istListe = pfad === "/api/ausfallvorschlag";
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
    const betriebOk = !!mandant && kiBetriebsEntscheidung(mandant.einstellungen, "F3") === "OK" && !kiNotschalterGreift(s.bestand, mandant.id);
    if (istStatus) {
      if (!betriebOk) return antwort({ verfuegbar: false });
      const tarifStatus = await tarifZugriffPruefen({ store: store(), s: { ...s, rolle: rolleWirksam }, betrieb: mandant, funktionsNr: "R16", pfad, art: "lesen", k: kennungPerson(s) });
      if (tarifStatus.blockiert) return antwort({ verfuegbar: false });
      return mitTarifHinweis(antwort({ verfuegbar: true }), tarifStatus);
    }
    if (!betriebOk) return antwort({ fehler: "Gibt es nicht." }, 404);
    const tarifAV = await tarifWegPruefen({
      store: store(), s: { ...s, rolle: rolleWirksam }, betrieb: mandant, funktionsNr: "R16",
      pfad, art: "lesen", k: kennungPerson(s), wer: { rolle: rolleWirksam, weg: pfad, verfahren: req.method },
    });
    if (!tarifAV.ok) return tarifAV.response;

    const bz = await bremse("ausfallvorschlag", kennungPerson(s));
    if (!bz.frei) return zuVielAntwort(bz.wartet);

    const roh = await req.text().catch(() => null);
    if (roh === null) return antwort({ fehler: "Ungültig." }, 400);
    if (Buffer.byteLength(roh, "utf8") > RUMPF_MAX) return antwort({ fehler: "Anfrage zu groß." }, 413);
    let rumpf = null;
    try { rumpf = JSON.parse(roh); } catch { rumpf = null; }
    if (zuTief(rumpf)) return antwort(zuTiefRumpf(), 400);
    if (!rumpf || typeof rumpf !== "object" || Array.isArray(rumpf)
      || Object.getOwnPropertySymbols(rumpf).length > 0
      || Object.keys(rumpf).some((k) => k !== "ausfaelle" && k !== "creditsFreigabe")
      || !Object.hasOwn(rumpf, "ausfaelle")) {
      return antwort({ fehler: "Ungültig.", text: "Bitte nur die Ausfälle senden." }, 400);
    }
    const hatRumpfFreigabe = Object.hasOwn(rumpf, "creditsFreigabe") && rumpf.creditsFreigabe !== undefined;
    if (hatRumpfFreigabe && (!Number.isInteger(rumpf.creditsFreigabe) || rumpf.creditsFreigabe < 0 || rumpf.creditsFreigabe > 40)) {
      return antwort({ fehler: "Ungültig.", text: "Bitte eine gültige Credit-Freigabe (0 bis 40) senden." }, 400);
    }
    const creditsFreigabe = hatRumpfFreigabe
      ? rumpf.creditsFreigabe
      : (Number.isInteger(optionen && optionen.creditsFreigabe) && optionen.creditsFreigabe >= 0 && optionen.creditsFreigabe <= 40
        ? optionen.creditsFreigabe
        : undefined);

    /* Nach asynchronen Schritten (Bremse, req.json) Raumtor, Bestand, Pflicht-2FA, Rolle, Notschalter, Betriebssteuerung und Tarif erneut prüfen (fail-closed). */
    const vor = await kiFrischFrei({ store: store(), s, sitzungsToken, rollen: PLANUNG, funktionen: ["F3"], pfad, art: "lesen", tarifPruefen: true, antwort });
    if (!vor.ok) return vor.response;
    const sitzung = { ...s, rolle: vor.rolleWirksam, person: String(s.person) };
    /* RB-5: offene Krankmeldungsfälle gehören nicht in die Intelligence-Schicht. Der Weg liefert nur die Kennungen, die an dem Tag nie
       Kandidat sind — aus der Sicht der Rolle UND aus dem eigenen Betrieb (Vereinigung: im Zweifel wird mehr ausgeschlossen, nie weniger). */
    const ausgeschlossenAm = (sicht, tag) => [...offenePersonenAm(sicht, tag), ...offenePersonenAm(vor.mandant, tag)];
    const vorPilot = await pilotStatusLaden(s, vor.mandant);
    const r = await ausfallVorschlag({
      sitzung, anfrage: { ausfaelle: rumpf.ausfaelle }, heute: laufenderTag(), ladeBestand: async () => vor.bestand, rohMandant: vor.mandant, ausgeschlossenAm,
      schalter: { prozess: () => "an", laufzeit: () => "an" },
      funktionenFreigegeben: ["F3"],
      dispatcher: waehleDispatcher(optionen, vor.mandant, vorPilot),
      creditsFreigabe,
    });
    /* Nach optionalem KI-Aufruf Raumtor, Pflicht-2FA, Rolle, Notschalter, Betriebssteuerung, Tarif und Credits erneut prüfen (fail-closed). */
    if (r && r.zusammenfassung && r.zusammenfassung.verfuegbar === true) {
      const nach = await kiFrischFrei({ store: store(), s, sitzungsToken, rollen: PLANUNG, funktionen: ["F3"], pfad, art: "lesen", tarifPruefen: true, creditsPruefen: null, nachAufruf: true, antwort });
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
    return mitTarifHinweis(antwort(r), tarifAV.erg);
  } catch (e) {
    const k = kernFehler(e);
    if (k) return k;
    if (voruebergehend(e)) return antwort({ fehler: "Gerade nicht verfügbar.", text: "Bitte in einigen Sekunden noch einmal versuchen." }, 503);
    /* Nie der Text der Ausnahme: er könnte Plandaten nennen. */
    await protokoll("fehler", kennungPerson(null), "ausfallvorschlag", "Fehler im Ausfall-Vorschlag").catch(() => {});
    return antwort({ fehler: "Serverfehler", text: "Das hat nicht geklappt. Versuch es noch einmal." }, 500);
  }
}

export const config = {
  path: ["/api/ausfallvorschlag", "/api/ausfallvorschlag/status"],
  rumpfMax: RUMPF_MAX,   // 30 Ausfälle mit Kennung bis 64 Zeichen und zwei Tagen
  aktiv: () => AUSFALL_AN === true,
  lesegrenze: true,
  kiDispatcher: true,
};
