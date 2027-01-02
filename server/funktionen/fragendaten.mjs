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
import { offenePersonenAm } from "../lib/klaerung.mjs";
import { frageAnDaten, FRAGEN_KATALOG, FRAGEN_GRENZEN } from "../lib/intelligence/funktionen/fragen-an-daten.mjs";
import { herkunftKennzeichnung, herkunftAusAntwort } from "../lib/intelligence/herkunft.mjs";
import { zuTief, zuTiefRumpf } from "../lib/rumpftiefe.mjs";
import { mitTarifHinweis, tarifWegPruefen, tarifZugriffPruefen } from "../lib/tarif-weg.mjs";
import { geminiBetriebsStatus, geminiKundenCreditStand } from "../lib/intelligence/transport/gemini-status.mjs";

/* ==========================================================================
   FRAGEN AN DATEN (WP-I31 Rest, F6) — „Wie ist die Besetzung am Montag?“ in einem Satz, beantwortet aus einem geschlossenen Katalog

     GET  /api/fragendaten/status  was die Oberfläche zeigen darf: { verfuegbar, katalog }
     POST /api/fragendaten         { frage } → berechnete Antwort (Rechnung über die Rollensicht und die Engine; nichts geschrieben)

   Zwei Ebenen: die Konstante FRAGENDATEN_AN (unten, seit 17.12.2026 an; aus = 404 vor jeder Prüfung, `config.aktiv`) und der Betrieb
   (Vorgabe AUS: Hauptschalter, Pause, Mitbestimmungsfrage und Schalter F6 der Intelligence-Steuerung, ki-steuerung.mjs; nicht freigegeben = 404).
   Danach entscheidet die WIRKSAME Rolle (Person im Betrieb, nicht der Zugangscode): nur Leitung und Planung (Positivliste F6); alle anderen
   (Beschäftigte, Schichtverantwortung, Betriebsrat, Betreiber, Kunde, Demo-, Sicherungs- und Intelligence-Zugänge, unbekannte Rollen,
   Zugänge ohne Person) 403. Rolle, Person, Raum und Betrieb stammen nur aus der Sitzung; der Rumpf trägt nur die Frage.
   Die Frage wird nicht gespeichert, nicht protokolliert und in keiner Antwort wiederholt. Offene Krankmeldungsfälle gehören nicht in die
   Intelligence-Schicht (RB-5): der Weg übergibt `ausgeschlossenAm`. Kein Modell, kein Gateway, kein Netz: der Text des Modells ist „nicht verfügbar“.
   Die Antwort trägt die Herkunftskennzeichnung (herkunft.mjs, V-P18): die Rechnung ist systemgestützt, ein Modelltext wäre KI-unterstützt.
   ========================================================================== */

/** Schalter der Fragen an Daten (WP-I31). Harte Konstante im Code nach dem Muster von AENDERUNGEN_AN, ENTWURFSMODELL_AN und PLANER_AN,
    ausdrücklich NICHT über die Umgebung schaltbar. AN seit 17.12.2026 (Betreiberfreigabe zur Aktivierung vom 17.12.2026; lokal gerechnet
    aus einem geschlossenen Katalog, kein Modell, kein Netz, kein Schreiben). Je Betrieb bleiben Hauptschalter, Pause, Mitbestimmungsfrage
    und der Schalter F6 der Intelligence-Steuerung maßgeblich. Die Prüfungen schalten sie über den Parameter `an` von `fragendatenBehandeln`
    um. Aus: der Weg ist nicht eingehängt (`config.aktiv`) und antwortet auch beim direkten Aufruf 404. */
export const FRAGENDATEN_AN = true;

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
  if (c === "KI_EINGABE") return antwort({ fehler: "Ungültig.", text: `Bitte eine Frage von 3 bis ${FRAGEN_GRENZEN.frage} Zeichen senden.` }, 400);
  /* Bewusst 403, nie 401: ein 401 beendet in der Oberfläche die Sitzung. Die Sitzung ist hier schon geprüft. */
  if (c === "KI_NICHT_ANGEMELDET") return antwort({ fehler: "Keine Berechtigung." }, 403);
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
  try {
    const st = geminiBetriebsStatus();
    if (!st || st.bereit !== true) return null;
  } catch { /* fail closed */ }
  return null;
}

export default (req, kontext) => fragendatenBehandeln(req, FRAGENDATEN_AN, kontext && kontext.dispatcher ? { dispatcher: kontext.dispatcher } : {});

/** @param {Request} req @param {boolean} [an] nur für Prüfungen (Vorgabe FRAGENDATEN_AN) @param {{ dispatcher?: any, modellZuordnung?: boolean }} [optionen] */
export async function fragendatenBehandeln(req, an = FRAGENDATEN_AN, optionen = {}) {
  const url = new URL(req.url);
  const pfad = url.pathname;
  const istStatus = pfad === "/api/fragendaten/status";
  const istFrage = pfad === "/api/fragendaten";
  if (!istStatus && !istFrage) return antwort({ fehler: "Unbekannter Pfad." }, 404);
  if ((istStatus && req.method !== "GET") || (istFrage && req.method !== "POST")) return antwort({ fehler: "Methode nicht erlaubt." }, 405);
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
    const betriebOk = !!mandant && kiBetriebsEntscheidung(mandant.einstellungen, "F6") === "OK" && !kiNotschalterGreift(s.bestand, mandant.id);
    if (istStatus) {
      if (!betriebOk) return antwort({ verfuegbar: false });
      const tarifStatus = await tarifZugriffPruefen({ store: store(), s: { ...s, rolle: rolleWirksam }, betrieb: mandant, funktionsNr: "R16", pfad, art: "lesen", k: kennungPerson(s) });
      if (tarifStatus.blockiert) return antwort({ verfuegbar: false });
      return mitTarifHinweis(antwort({ verfuegbar: true, katalog: FRAGEN_KATALOG.map((a) => ({ id: a.id, titel: a.titel, beispiel: a.beispiel })), frageMax: FRAGEN_GRENZEN.frage }), tarifStatus);
    }
    if (!betriebOk) return antwort({ fehler: "Gibt es nicht." }, 404);
    const tarifFR = await tarifWegPruefen({
      store: store(), s: { ...s, rolle: rolleWirksam }, betrieb: mandant, funktionsNr: "R16",
      pfad, art: "lesen", k: kennungPerson(s), wer: { rolle: rolleWirksam, weg: pfad, verfahren: req.method },
    });
    if (!tarifFR.ok) return tarifFR.response;

    const roh = await req.text().catch(() => null);
    if (roh === null) return antwort({ fehler: "Ungültig." }, 400);
    if (Buffer.byteLength(roh, "utf8") > RUMPF_MAX) return antwort({ fehler: "Anfrage zu groß." }, 413);
    let rumpf = null;
    try { rumpf = JSON.parse(roh); } catch { rumpf = null; }
    if (zuTief(rumpf)) return antwort(zuTiefRumpf(), 400);
    if (!rumpf || typeof rumpf !== "object" || Array.isArray(rumpf) || Object.keys(rumpf).some((k) => k !== "frage") || typeof rumpf.frage !== "string")
      return antwort({ fehler: "Ungültig.", text: "Bitte nur die Frage senden." }, 400);

    /* Nach asynchronen Schritten (req.json) Raumtor, Bestand, Pflicht-2FA, Rolle, Notschalter, Betriebssteuerung und Tarif erneut prüfen (fail-closed). */
    const vor = await kiFrischFrei({ store: store(), s, sitzungsToken, rollen: PLANUNG, funktionen: ["F6"], pfad, art: "lesen", tarifPruefen: true, antwort });
    if (!vor.ok) return vor.response;
    const sitzung = { ...s, rolle: vor.rolleWirksam, person: String(s.person) };
    /* RB-5: offene Krankmeldungsfälle gehören nicht in die Intelligence-Schicht. Der Weg liefert nur die Kennungen, die an dem Tag nie
       aufgeführt werden — aus der Sicht der Rolle UND aus dem eigenen Betrieb (Vereinigung: im Zweifel wird mehr ausgeschlossen). */
    const ausgeschlossenAm = (sicht, tag) => [...offenePersonenAm(sicht, tag), ...offenePersonenAm(vor.mandant, tag)];
    let wartet = 60;
    const r = await frageAnDaten({
      sitzung, frage: rumpf.frage, heute: laufenderTag(), ladeBestand: async () => vor.bestand, rohMandant: vor.mandant, ausgeschlossenAm,
      /* Die Bremse zählt im Kern nach Rolle, Betrieb und Frageform, vor dem Laden des Bestands. */
      bremse: async () => { const bz = await bremse("fragendaten", kennungPerson(s)); wartet = bz.wartet; return bz; },
      schalter: { prozess: () => "an", laufzeit: () => "an" },
      funktionenFreigegeben: ["F6"],
      dispatcher: await waehleDispatcher(optionen, s, vor.mandant),
      modellZuordnung: optionen && typeof optionen.modellZuordnung === "boolean" ? optionen.modellZuordnung : !!(optionen && optionen.dispatcher),
    }).catch((e) => { if (e && e.code === "KI_LIMIT") return { grenze: wartet }; throw e; });
    if (r.grenze !== undefined) return zuVielAntwort(r.grenze);
    /* Nach optionalem KI-Aufruf Raumtor, Pflicht-2FA, Rolle, Notschalter, Betriebssteuerung, Tarif und Credits erneut prüfen (fail-closed). */
    if (r && (r.zuordnung === "modell" || (r.modell && r.modell.status === "fertig"))) {
      const nach = await kiFrischFrei({ store: store(), s, sitzungsToken, rollen: PLANUNG, funktionen: ["F6"], pfad, art: "lesen", tarifPruefen: true, creditsPruefen: null, nachAufruf: true, antwort });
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
    /* Herkunft: die Rechnung ist systemgestützt; ein Text des Modells wäre KI-unterstützt (getrennt ausgewiesen). */
    return mitTarifHinweis(antwort(r.status === "ok"
      ? { ...r, herkunft: { antwort: herkunftKennzeichnung({ herkunft: "systemgestuetzt" }), modellText: r.modell && r.modell.status === "fertig" ? herkunftKennzeichnung({ herkunft: herkunftAusAntwort(r) }) : null } }
      : r), tarifFR.erg);
  } catch (e) {
    const k = kernFehler(e);
    if (k) return k;
    if (voruebergehend(e)) return antwort({ fehler: "Gerade nicht verfügbar.", text: "Bitte in einigen Sekunden noch einmal versuchen." }, 503);
    /* Nie der Text der Ausnahme: er könnte Plandaten nennen. */
    await protokoll("fehler", kennungPerson(null), "fragendaten", "Fehler bei den Fragen an Daten").catch(() => {});
    return antwort({ fehler: "Serverfehler", text: "Das hat nicht geklappt. Versuch es noch einmal." }, 500);
  }
}

export const config = {
  path: ["/api/fragendaten", "/api/fragendaten/status"],
  rumpfMax: RUMPF_MAX,
  aktiv: () => FRAGENDATEN_AN === true,
  lesegrenze: true,
  kiDispatcher: true,
};
