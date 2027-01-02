import { getStore } from "../lib/ablage.mjs";
import { bremse, kennungPerson, herkunftErlaubt, zuVielAntwort, protokoll } from "../lib/schutz.mjs";
import { bestandLesenStreng, voruebergehend } from "../lib/bestand.mjs";
import { arbeitssitzungLesen } from "../lib/arbeitssitzung.mjs";
import { sitzungsRaumTor } from "../lib/loeschbuch.mjs";
import { wirksameRolle, sitzungsRolleBekannt, eigenerMandant, bestandFuerRolle } from "../lib/rechte.mjs";
import { faktenquelleErzeugen } from "../lib/engine/rechenkern.mjs";
import { betriebIndexAusSitzung } from "../lib/intelligence/alias.mjs";
import { rollenSitzungOhneFaktor } from "../lib/betreiber-zweifaktor.mjs";
import { sitzungBeenden, merkmalAus } from "../lib/sitzungen.mjs";
import { KI_HINWEIS_CODES, istKiFuerMandantGesperrt, kiFrischFrei, mitKiHinweis, pilotFehlerText } from "../lib/intelligence/transport/ki-route-schutz.mjs";
import { kiBetriebsEntscheidung } from "../lib/ki-steuerung.mjs";
import { kiNotschalterGreift } from "../lib/schalter.mjs";
import { zuTief, zuTiefRumpf } from "../lib/rumpftiefe.mjs";
import { mitTarifHinweis, tarifWegPruefen, tarifZugriffPruefen } from "../lib/tarif-weg.mjs";
import { TARIF_FEHLERCODES } from "../lib/tarifzugriff.mjs";
import { funktionEintrag, rolleDarf } from "../lib/intelligence/positivliste.mjs";
import { SATZ_MAX, satzUebersetzen } from "../lib/regel-satz.mjs";
import { vorgabenKonflikte, regelKonflikteFakten } from "../lib/vorgaben-konflikte.mjs";
import { betriebstag } from "../lib/betriebszeit.mjs";
import { kiBuchungAuswerten } from "../lib/intelligence-buchung.mjs";
import { geminiBetriebsStatus, geminiKundenCreditStand } from "../lib/intelligence/transport/gemini-status.mjs";
import { ausgabeZahlenInMenge } from "../lib/intelligence/funktionen/personalansatz-fakten.mjs";
import { sperrlisteBilden, textPruefen, bekannteAliasPlatzhalterEntfernen } from "../lib/intelligence/leckpruefung.mjs";

/* ==========================================================================
   REGEL-ERKLÄRER (54-F16, 54-F17) — deterministische HTTP-Route mit optionalem
   KI-Dispatcher

     POST /api/regel-uebersetzen  { satz: string, id?: string }  (F16)
     POST /api/regel-konflikte    {}                             (F17)

   Der Kern delegiert ausschließlich an `satzUebersetzen` (F16) und
   `vorgabenKonflikte` (F17) — kein Schreiben in den Bestand. Nur bei
   vollständig offenem BE-02-Live-Gate (EU-Residenz), injiziertem
   `kontext.dispatcher`, nicht erschöpften Credits und freigegebener
   Betriebssteuerung (`F16` bzw. `F17`, inkl. Pause und Notschalter) wird
   optional eine gekennzeichnete, zahlen- und leckgeprüfte Zusammenfassung
   ergänzt. Abgelehnte F16-Sätze sowie Sätze mit Sperrlisten-Treffern und
   konfliktfreie F17-Läufe rufen den Dispatcher niemals auf. Zugriff nur nach
   der WIRKSAMEN Rolle gemäß `server/lib/intelligence/positivliste.mjs`
   (F16/F17: leitung, planer), nie Demo-, Sicherungs-, Intelligence- oder
   Platzhalterzugänge. Tarifprüfung läuft zentral über `tarif-weg.mjs` (`R16`,
   Standardmodus `protokoll` mit Hinweis-Header, `strikt` liefert 403).
   ========================================================================== */

const PFAD_UEBERSETZEN = "/api/regel-uebersetzen";
const PFAD_KONFLIKTE = "/api/regel-konflikte";
const RUMPF_MAX = 16 * 1024;
const KI_TEXT_MAX = 4000;
const DEFAULT_VORGABEN_ID = "vg-entwurf";
const VORGABEN_ID_MUSTER = /^[a-z0-9][a-z0-9-]{0,29}$/;
const FREMD = (s) => s.demo === true || s.nurSicherung === true || s.intelligence === true || s.platzhalter === true || s.support === true;
const URSACHE_ZAHL_MUSTER = /(?<!\d)\d+(?:[.,]\d+)?/g;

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

async function waehleDispatcher(optionen, s, mandant) {
  const sp = await istKiFuerMandantGesperrt(store(), s.bestand, mandant, betriebstag(new Date()));
  if (sp.gesperrt || !liveGateOffen()) return null;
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

/** @param {any} wert @param {Set<number>} ziel @param {number} [tiefe] */
function zahlenSammeln(wert, ziel, tiefe = 0) {
  if (tiefe > 8 || wert === null || wert === undefined) return;
  if (typeof wert === "number") {
    if (Number.isFinite(wert)) ziel.add(Object.is(wert, -0) ? 0 : wert);
    return;
  }
  if (Array.isArray(wert)) {
    for (const item of wert) zahlenSammeln(item, ziel, tiefe + 1);
    return;
  }
  if (typeof wert === "object") {
    for (const v of Object.values(wert)) zahlenSammeln(v, ziel, tiefe + 1);
  }
}

/** @param {any[]} konflikte */
function konfliktZahlenMenge(konflikte) {
  /** @type {Set<number>} */
  const werte = new Set();
  if (!Array.isArray(konflikte)) return werte;
  werte.add(konflikte.length);
  for (const k of konflikte) {
    if (!k || typeof k.ursache !== "string") continue;
    for (const m of k.ursache.matchAll(URSACHE_ZAHL_MUSTER)) {
      const n = Number(m[0].replace(",", "."));
      if (Number.isFinite(n)) werte.add(Object.is(n, -0) ? 0 : n);
    }
  }
  return werte;
}

/** @param {any} mandant */
function dienstartZeitenSammeln(mandant) {
  /** @type {string[]} */
  const zeiten = [];
  const zeitRe = /^([01]?\d|2[0-3]):([0-5]\d)$/;
  const dazu = (z) => { if (typeof z === "string" && zeitRe.test(z) && !zeiten.includes(z)) zeiten.push(z); };
  if (mandant && Array.isArray(mandant.dienstarten)) {
    for (const da of mandant.dienstarten) {
      if (!da || typeof da !== "object") continue;
      dazu(da.start);
      dazu(da.ende);
      if (da.zweiterAbschnitt && typeof da.zweiterAbschnitt === "object") {
        dazu(da.zweiterAbschnitt.start);
        dazu(da.zweiterAbschnitt.ende);
      }
    }
  }
  return zeiten;
}

async function regelZusammenfassungHolen(dispatcher, funktion, sitzung, sperrliste, eingabe, erlaubteWerte, erlaubteDaten, opt = {}) {
  if (!dispatcher) return null;
  try {
    const erg = await dispatcher.ausfuehren({
      funktion,
      sitzung,
      anfrage: { funktion, eingabe },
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
    const pruefText = opt.platzhalterSicht ? bekannteAliasPlatzhalterEntfernen(text, opt.platzhalterSicht) : text;
    if (/[{}]/.test(pruefText)) return null;
    const ausgabeOpt = {
      erlaubteDaten,
      ...(Array.isArray(opt.erlaubteZeiten) && opt.erlaubteZeiten.length > 0 ? { erlaubteZeiten: opt.erlaubteZeiten } : {}),
      ...(Array.isArray(opt.erlaubteRefs) && opt.erlaubteRefs.length > 0 ? { erlaubteRefs: opt.erlaubteRefs } : {}),
      ...(Array.isArray(opt.erlaubteMonate) && opt.erlaubteMonate.length > 0 ? { erlaubteMonate: opt.erlaubteMonate } : {}),
    };
    if (!ausgabeZahlenInMenge({ text: pruefText }, erlaubteWerte, ausgabeOpt)) return null;
    if (!textPruefen(pruefText, sperrliste).ok) return null;
    return {
      verfuegbar: true,
      quelle: "gemini",
      text,
      kennzeichnung: { kiGestuetzt: true, entwurf: true, veroeffentlicht: false, geprueft: k.geprueft === true },
    };
  } catch {
    /* Nie der Text der Ausnahme: er könnte Plandaten oder Geheimnisse nennen. */
    return null;
  }
}

async function nachPruefungRegel(s, funktion, req, pfad) {
  const nachTor = await sitzungsRaumTor(store(), s);
  if (nachTor) return nachTor;
  const nachGelesen = await bestandLesenStreng(store(), s.bestand);
  const nachBestand = nachGelesen && nachGelesen.bestand;
  const nachRolle = wirksameRolle(s, nachBestand);
  if (rollenSitzungOhneFaktor(s, nachRolle)) {
    if (req) await sitzungBeenden(merkmalAus(req));
    return antwort({ fehler: "Für diese Rolle ist ein zweiter Faktor Pflicht. Bitte neu anmelden.", zweifaktor: "neu-anmelden" }, 401);
  }
  if (!rolleDarf(funktionEintrag(funktion), nachRolle)) return antwort({ fehler: "Keine Berechtigung." }, 403);
  const nachMandant = eigenerMandant(nachBestand, s);
  if (!nachMandant) return antwort({ fehler: "Keine Berechtigung." }, 403);
  if (kiNotschalterGreift(s.bestand, nachMandant.id)
    || kiBetriebsEntscheidung(nachMandant.einstellungen, funktion) !== "OK"
    || !liveGateOffen()) {
    return antwort({ fehler: "Gibt es nicht." }, 404);
  }
  const nachTarif = await tarifZugriffPruefen({
    store: store(),
    s: { ...s, rolle: nachRolle },
    betrieb: nachMandant,
    funktionsNr: "R16",
    pfad,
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
  const nachSperre = await istKiFuerMandantGesperrt(store(), s.bestand, nachMandant, betriebstag(new Date()));
  if (nachSperre.gesperrt) {
    return antwort(mitKiHinweis({
      ok: false,
      code: "KI_KONTINGENT",
      fehler: nachSperre.istPilot ? pilotFehlerText(nachSperre.pilotStatus) : "Das monatliche Credit-Kontingent ist ausgeschöpft.",
    }, KI_HINWEIS_CODES.creditsErschoepft), 402);
  }
  return null;
}

export default (req, kontext) => regelErklaererBehandeln(req, kontext && kontext.dispatcher ? { dispatcher: kontext.dispatcher } : {});

/** @param {Request} req @param {{ dispatcher?: any }} [optionen] */
export async function regelErklaererBehandeln(req, optionen = {}) {
  const url = new URL(req.url);
  const pfad = url.pathname;
  const funktion = pfad === PFAD_UEBERSETZEN ? "F16" : pfad === PFAD_KONFLIKTE ? "F17" : null;
  if (!funktion) return antwort({ fehler: "Unbekannter Pfad." }, 404);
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
    if (!rolleDarf(funktionEintrag(funktion), rolleWirksam)) return antwort({ fehler: "Keine Berechtigung." }, 403);

    /* Betriebssteuerung (Hauptschalter, Pause, Mitbestimmungsfrage, Notschalter, F16/F17): nicht frei = 404 wie gutachten/erklaerer. */
    const mandant = eigenerMandant(bestand, s);
    const betriebFrei = !!mandant && !kiNotschalterGreift(s.bestand, mandant.id) && kiBetriebsEntscheidung(mandant.einstellungen, funktion) === "OK";
    if (!betriebFrei) return antwort({ fehler: "Gibt es nicht." }, 404);

    /* Zentrale Tarifprüfung über tarif-weg.mjs (`R16`, Default `protokoll` mit Hinweis-Header; `strikt` blockiert mit 403). */
    const tarifErg = await tarifWegPruefen({
      store: store(),
      s: { ...s, rolle: rolleWirksam },
      betrieb: mandant,
      funktionsNr: "R16",
      pfad,
      art: "lesen",
      k: kennungPerson(s),
      wer: { rolle: rolleWirksam, weg: pfad, verfahren: req.method },
    });
    if (!tarifErg.ok) return tarifErg.response;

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
    } else if (funktion === "F16") {
      return antwort({ fehler: "Ungültiges JSON." }, 400);
    }

    if (!rumpf || typeof rumpf !== "object" || Array.isArray(rumpf)) {
      return antwort({ fehler: "Ungültige Eingabedaten." }, 400);
    }
    if (zuTief(rumpf)) return antwort(zuTiefRumpf(), 400);

    /* Nach asynchronen Schritten (Tarif, Bremse, req.text) Raumtor, Bestand, Pflicht-2FA, Rolle, Notschalter und Betriebssteuerung erneut prüfen (fail-closed). */
    const vor = await kiFrischFrei({
      store: store(),
      s,
      sitzungsToken,
      rollen: new Set(funktionEintrag(funktion).rollen),
      funktionen: [funktion],
      pfad,
      art: "lesen",
      tarifPruefen: false,
      antwort,
    });
    if (!vor.ok) return vor.response;
    const vorBestand = vor.bestand;
    const vorMandant = vor.mandant;
    const vorRolle = vor.rolleWirksam;

    if (funktion === "F16") {
      if (Object.keys(rumpf).some((k) => k !== "satz" && k !== "id")) {
        return antwort({ fehler: "Ungültig.", text: "Bitte nur satz und optional id senden." }, 400);
      }
      if (!Object.prototype.hasOwnProperty.call(rumpf, "satz") || typeof rumpf.satz !== "string") {
        return antwort({ fehler: "Ungültig.", text: "Bitte einen Satz als Text senden." }, 400);
      }
      if (rumpf.satz.length > SATZ_MAX) {
        return antwort({ fehler: "Ungültig.", text: `Bitte höchstens ${SATZ_MAX} Zeichen senden.` }, 400);
      }
      const hatId = Object.prototype.hasOwnProperty.call(rumpf, "id") && rumpf.id !== undefined;
      if (hatId && (typeof rumpf.id !== "string" || !VORGABEN_ID_MUSTER.test(rumpf.id))) {
        return antwort({ fehler: "Ungültig.", text: "Bitte eine gültige Kennung senden." }, 400);
      }
      const id = hatId ? rumpf.id : DEFAULT_VORGABEN_ID;
      const ergebnis = satzUebersetzen(rumpf.satz, vorMandant, id);
      const dispatcher = await waehleDispatcher(optionen, s, vorMandant);
      const satzBereinigt = rumpf.satz.trim();
      let zusammenfassung = null;
      if (dispatcher && ergebnis.status !== "abgelehnt" && satzBereinigt.length > 0) {
        const sperrliste = sperrlisteBilden(vorMandant, { raum: s.bestand });
        if (textPruefen(satzBereinigt, sperrliste).ok) {
          /** @type {Set<number>} */
          const erlaubteWerte = new Set();
          if (ergebnis.status === "vorschlag" && ergebnis.vorgabe) {
            zahlenSammeln(ergebnis.vorgabe.parameter, erlaubteWerte);
          }
          for (const m of satzBereinigt.matchAll(URSACHE_ZAHL_MUSTER)) {
            const n = Number(m[0].replace(",", "."));
            if (Number.isFinite(n)) erlaubteWerte.add(Object.is(n, -0) ? 0 : n);
          }
          const heuteTag = betriebstag(new Date());
          const erlaubteDatenF16 = [heuteTag, ...(satzBereinigt.match(/\b\d{4}-\d{2}-\d{2}\b/g) || [])];
          for (const m of satzBereinigt.matchAll(/(?<!\d|\d\.)(0?[1-9]|[12]\d|3[01])\.(0?[1-9]|1[0-2])\.(\d{4})(?!\d|\.\d)/g)) {
            const iso = `${m[3]}-${m[2].padStart(2, "0")}-${m[1].padStart(2, "0")}`;
            const ts = Date.parse(`${iso}T00:00:00Z`);
            if (!Number.isNaN(ts) && new Date(ts).toISOString().slice(0, 10) === iso && !erlaubteDatenF16.includes(iso)) {
              erlaubteDatenF16.push(iso);
            }
          }
          const sitzung = { ...s, rolle: vorRolle, person: String(s.person) };
          let sichtF16 = null;
          try {
            const idxF16 = betriebIndexAusSitzung(sitzung, vorBestand);
            if (idxF16 !== null) {
              const sbF16 = bestandFuerRolle(vorBestand, { ...sitzung, betrieb: idxF16 });
              const cand = sbF16 && Array.isArray(sbF16.mandanten) ? sbF16.mandanten[0] : null;
              if (cand && typeof cand === "object" && !Array.isArray(cand)) sichtF16 = cand;
            }
          } catch {
            sichtF16 = null;
          }
          const erlaubteZeitenF16 = sichtF16 ? dienstartZeitenSammeln(sichtF16) : [];
          for (const z of satzBereinigt.match(/\b\d{1,2}:\d{2}\b/g) || []) {
            if (!erlaubteZeitenF16.includes(z)) erlaubteZeitenF16.push(z);
          }
          zusammenfassung = await regelZusammenfassungHolen(
            dispatcher,
            "F16",
            sitzung,
            sperrliste,
            { zeitraum: { von: heuteTag, bis: heuteTag }, fremdtext: [satzBereinigt] },
            erlaubteWerte,
            erlaubteDatenF16,
            {
              erlaubteZeiten: erlaubteZeitenF16,
              erlaubteMonate: [heuteTag.slice(0, 7)],
              ...(sichtF16 ? { platzhalterSicht: { dienstarten: sichtF16.dienstarten } } : {}),
            },
          );
          if (zusammenfassung) {
            const sperre = await nachPruefungRegel(s, "F16", req, pfad);
            if (sperre) return sperre;
          }
        }
      }
      const nutzlast = zusammenfassung
        ? { ok: true, funktion: "F16", ...ergebnis, zusammenfassung }
        : { ok: true, funktion: "F16", ...ergebnis };
      return mitTarifHinweis(antwort(nutzlast, 200), tarifErg.erg);
    }

    if (Object.keys(rumpf).length > 0) {
      return antwort({ fehler: "Ungültig.", text: "Bitte keine Felder senden." }, 400);
    }
    const konflikte = vorgabenKonflikte(vorMandant);
    const dispatcher = await waehleDispatcher(optionen, s, vorMandant);
    let zusammenfassung = null;
    if (dispatcher && konflikte.length > 0) {
      const sperrliste = sperrlisteBilden(vorMandant, { raum: s.bestand });
      const heuteTag = betriebstag(new Date());
      const sitzung = { ...s, rolle: vorRolle, person: String(s.person) };
      let kernFaktenF17 = [];
      try {
        const idxF17 = betriebIndexAusSitzung(sitzung, vorBestand);
        if (idxF17 !== null) {
          const sbF17 = bestandFuerRolle(vorBestand, { ...sitzung, betrieb: idxF17 });
          const sichtF17 = sbF17 && Array.isArray(sbF17.mandanten) ? sbF17.mandanten[0] : null;
          if (sichtF17 && typeof sichtF17 === "object" && !Array.isArray(sichtF17)) {
            kernFaktenF17 = faktenquelleErzeugen({ heute: () => heuteTag })({
              funktion: "F17",
              sicht: sichtF17,
              zeitraum: { von: heuteTag, bis: heuteTag },
            }).filter((f) => f && typeof f === "object" && f.feld === "kennzahl.wert"
              && typeof f.wert === "number" && Number.isFinite(f.wert));
          }
        }
      } catch {
        kernFaktenF17 = [];
      }
      const f17Fakten = [...kernFaktenF17, ...regelKonflikteFakten(vorMandant, { von: heuteTag, bis: heuteTag })];
      const erlaubteWerteF17 = konfliktZahlenMenge(konflikte);
      /** @type {string[]} */
      const erlaubteRefsF17 = [];
      for (const f of f17Fakten) {
        if (!f || typeof f !== "object") continue;
        if (typeof f.ref === "string" && f.ref && !erlaubteRefsF17.includes(f.ref)) erlaubteRefsF17.push(f.ref);
        if (typeof f.wert === "number" && Number.isFinite(f.wert)) {
          erlaubteWerteF17.add(Object.is(f.wert, -0) ? 0 : f.wert);
        }
      }
      zusammenfassung = await regelZusammenfassungHolen(
        dispatcher,
        "F17",
        sitzung,
        sperrliste,
        { zeitraum: { von: heuteTag, bis: heuteTag } },
        erlaubteWerteF17,
        [heuteTag],
        {
          erlaubteRefs: erlaubteRefsF17,
          erlaubteMonate: [heuteTag.slice(0, 7)],
        },
      );
      if (zusammenfassung) {
        const sperre = await nachPruefungRegel(s, "F17", req, pfad);
        if (sperre) return sperre;
      }
    }
    const nutzlast = zusammenfassung
      ? { ok: true, funktion: "F17", konflikte, zusammenfassung }
      : { ok: true, funktion: "F17", konflikte };
    return mitTarifHinweis(antwort(nutzlast, 200), tarifErg.erg);
  } catch (e) {
    if (voruebergehend(e)) return antwort({ fehler: "Gerade nicht verfügbar.", text: "Bitte in einigen Sekunden noch einmal versuchen." }, 503);
    /* Nie der Text der Ausnahme: er könnte Plandaten oder Geheimnisse nennen. */
    await protokoll("fehler", kennungPerson(null), "regel-erklaerer", "Fehler im Regel-Erklärer").catch(() => {});
    return antwort({ fehler: "Serverfehler", text: "Das hat nicht geklappt. Versuch es noch einmal." }, 500);
  }
}

export const config = {
  path: [PFAD_UEBERSETZEN, PFAD_KONFLIKTE],
  rumpfMax: RUMPF_MAX,
  lesegrenze: true,
  kiDispatcher: true,
};
