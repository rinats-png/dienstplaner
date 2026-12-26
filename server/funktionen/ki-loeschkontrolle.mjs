/* ==========================================================================
   BETREIBER-HANDLER: KI-LÖSCHKONTROLLE (auto-geladen über server.mjs)

   `server.mjs` (`funktionenLaden()`) lädt jede Datei in `server/funktionen/*.mjs`
   mit `export default` + `config.path` automatisch. Die 5 Nur-Betreiber-Routen
   sind damit ab Serverstart aktiv und strikt durch unbedingte 2FA-Pflicht
   (`s.zweifaktor === true`), Rollen- und Sonderzugangssperren geschützt:
     GET  /api/betreiber/ki-loeschkontrolle?filter=...
     POST /api/betreiber/ki-loeschkontrolle/anfrage-dokumentieren
     POST /api/betreiber/ki-loeschkontrolle/nachweis-pruefen
     POST /api/betreiber/ki-loeschkontrolle/wiederfreigabe
     GET  /api/betreiber/ki-loeschkontrolle/export?format=json|csv

   Schranken (fail closed):
   - POST nur bei `herkunftErlaubt(req)` (403) und nicht zu tiefem Rumpf (400)
   - Nur regulärer Betreiberzugang (kein Demo, Sicherung, Intelligence, Platzhalter)
   - Unbedingte 2FA-Betreiberpflicht (`s.zweifaktor === true`, sonst Sitzung aus + 401)
   - `cache-control: no-store`, `x-content-type-options: nosniff`
   - Kein Import aus dem externen KI-Gateway; eigener Betreiber-Pfadpräfix
   ========================================================================== */

import { getStore } from "../lib/ablage.mjs";
import { arbeitssitzungLesen } from "../lib/arbeitssitzung.mjs";
import { herkunftErlaubt, bremse, kennungPerson, zuVielAntwort } from "../lib/schutz.mjs";
import { sitzungBeenden, merkmalAus } from "../lib/sitzungen.mjs";
import { zuTief, zuTiefRumpf } from "../lib/rumpftiefe.mjs";
import { unterRaumsperre } from "../lib/raumsperre.mjs";
import { erzeugeKiLoeschkontrolle, LoeschkontrolleFehler } from "../lib/ki-loeschkontrolle.mjs";
import { geminiBetreiberUebersicht } from "../lib/intelligence/transport/gemini-status.mjs";

export const KI_LOESCHKONTROLLE_BASIS = "/api/betreiber/ki-loeschkontrolle";

const SICHERE_KOPFZEILEN = Object.freeze({
  "cache-control": "no-store",
  "x-content-type-options": "nosniff",
});

const jsonAntwort = (daten, status = 200) => new Response(JSON.stringify(daten), {
  status,
  headers: { "content-type": "application/json; charset=utf-8", ...SICHERE_KOPFZEILEN },
});

function fehlerAntwort(e) {
  if (e instanceof LoeschkontrolleFehler) {
    if (e.code === "KI_LK_EINGABE") return jsonAntwort({ fehler: e.message, code: e.code }, 400);
    if (e.code === "KI_LK_NICHT_GEFUNDEN") return jsonAntwort({ fehler: e.message, code: e.code }, 404);
    if (e.code === "KI_LK_KONFLIKT" || e.code === "KI_LK_OFFENE_UEBERFAELLIGE" || e.code === "KI_LK_PAUSIERT") {
      return jsonAntwort({ fehler: e.message, code: e.code }, 409);
    }
    if (e.code === "KI_LK_SPEICHER") return jsonAntwort({ fehler: "Löschkontrollspeicher nicht verfügbar.", code: e.code }, 503);
  }
  return jsonAntwort({ fehler: "Serverfehler." }, 500);
}

const standardStore = () => getStore({ name: "centric-ki-lauf", consistency: "strong" });

function dienstAus(deps) {
  if (deps && deps.dienst) return deps.dienst;
  const store = (deps && deps.store) || standardStore();
  return erzeugeKiLoeschkontrolle({
    store,
    unterSperre: (deps && deps.unterSperre) || unterRaumsperre,
    jetzt: deps && deps.jetzt,
    zufallId: deps && deps.zufallId,
    hashKette: deps && deps.hashKette,
  });
}

async function betreiberPruefen(req, deps) {
  const store = (deps && deps.sitzungStore) || (deps && deps.store) || getStore({ name: "centric", consistency: "strong" });
  const lesen = (deps && deps.sitzungPruefen) || ((r) => arbeitssitzungLesen(r, { store }));
  const beenden = (deps && deps.sitzungBeendenFn) || sitzungBeenden;
  const ergebnis = await lesen(req);
  const s = ergebnis && ergebnis.sitzung;
  if (!s) return { antwort: jsonAntwort({ fehler: "Nicht angemeldet." }, 401) };
  if (s.rolle !== "betreiber") return { antwort: jsonAntwort({ fehler: "Nur für den Betreiber." }, 403) };
  if (s.demo === true || s.nurSicherung === true || s.intelligence === true || s.platzhalter === true) {
    return { antwort: jsonAntwort({ fehler: "Keine Berechtigung." }, 403) };
  }
  if (s.zweifaktor !== true) {
    try {
      await beenden(merkmalAus(req));
    } catch {
      return {
        antwort: jsonAntwort(
          { fehler: "Sitzung konnte nicht beendet werden. Bitte erneut anmelden." },
          503,
        ),
      };
    }
    return {
      antwort: jsonAntwort(
        { fehler: "Für Betreiber ist ein zweiter Faktor Pflicht. Bitte neu anmelden.", zweifaktor: "neu-anmelden" },
        401,
      ),
    };
  }
  if (deps && deps.bremsePruefen === false) return { sitzung: s };
  const bz = await ((deps && deps.bremseFn) || bremse)("auskunft", kennungPerson(s));
  if (!bz.frei) return { antwort: zuVielAntwort(bz.wartet) };
  return { sitzung: s };
}

async function jsonRumpfPruefen(req) {
  let rumpf = null;
  try {
    rumpf = await req.json();
  } catch {
    return { antwort: jsonAntwort({ fehler: "Ungültiger JSON-Rumpf." }, 400) };
  }
  if (zuTief(rumpf)) return { antwort: jsonAntwort(zuTiefRumpf(), 400) };
  return { rumpf };
}

async function zaehlerStandAusStore(store) {
  if (!store || typeof store.get !== "function") return null;
  try {
    const roh = await store.get("ki:zaehler:roll", { type: "json" });
    if (!roh || typeof roh !== "object" || !roh.betriebe || typeof roh.betriebe !== "object" || Array.isArray(roh.betriebe)) {
      return null;
    }
    const betriebe = {};
    for (const [k, wert] of Object.entries(roh.betriebe)) {
      if (!wert || typeof wert !== "object" || Array.isArray(wert)) continue;
      const credits = Number.isFinite(wert.credits) ? wert.credits : (Number.isFinite(wert.crMonat) ? wert.crMonat : 0);
      const aufrufe = Number.isFinite(wert.aufrufe) ? wert.aufrufe : 0;
      betriebe[k] = { credits, aufrufe };
    }
    return { betriebe };
  } catch {
    return null;
  }
}

/** Handler 1: GET /api/betreiber/ki-loeschkontrolle */
export async function uebersichtHandler(req, deps = {}) {
  if (req.method !== "GET") return jsonAntwort({ fehler: "Methode nicht erlaubt." }, 405);
  const auth = await betreiberPruefen(req, deps);
  if (auth.antwort) return auth.antwort;
  try {
    const url = new URL(req.url);
    const eingabe = {};
    const filter = url.searchParams.get("filter");
    if (filter !== null) eingabe.filter = filter;
    const raumRef = url.searchParams.get("raumRef");
    const betriebHash = url.searchParams.get("betriebHash");
    if (raumRef !== null) eingabe.raumRef = raumRef;
    if (betriebHash !== null) eingabe.betriebHash = betriebHash;
    const r = await dienstAus(deps).uebersicht(eingabe);
    const zaehlerStand = deps && deps.zaehlerStand
      ? deps.zaehlerStand
      : await zaehlerStandAusStore((deps && deps.store) || standardStore());
    const geminiLaufzeit = geminiBetreiberUebersicht({
      env: (deps && deps.env) || process.env,
      zaehlerStand,
      mandanten: deps && Array.isArray(deps.mandanten) ? deps.mandanten : [],
    });
    return jsonAntwort({ ...r, geminiLaufzeit }, 200);
  } catch (e) {
    return fehlerAntwort(e);
  }
}

function betreiberRumpfMitRolle(rumpf) {
  if (!rumpf || typeof rumpf !== "object" || Array.isArray(rumpf)) return { rolle: "betreiber" };
  if (Object.hasOwn(rumpf, "rolle") && rumpf.rolle !== "betreiber") {
    throw new LoeschkontrolleFehler("KI_LK_EINGABE", "Unzulässige Rolle im Anfragerumpf.");
  }
  return { ...rumpf, rolle: "betreiber" };
}

/** Handler 2: POST /api/betreiber/ki-loeschkontrolle/anfrage-dokumentieren */
export async function anfrageDokumentierenHandler(req, deps = {}) {
  if (req.method !== "POST") return jsonAntwort({ fehler: "Methode nicht erlaubt." }, 405);
  if (!herkunftErlaubt(req)) return jsonAntwort({ fehler: "Diese Anfrage kommt nicht von der Anwendung." }, 403);
  const auth = await betreiberPruefen(req, deps);
  if (auth.antwort) return auth.antwort;
  const body = await jsonRumpfPruefen(req);
  if (body.antwort) return body.antwort;
  try {
    const r = await dienstAus(deps).anfrageDokumentieren(betreiberRumpfMitRolle(body.rumpf));
    return jsonAntwort(r, 200);
  } catch (e) {
    return fehlerAntwort(e);
  }
}

/** Handler 3: POST /api/betreiber/ki-loeschkontrolle/nachweis-pruefen */
export async function nachweisPruefenHandler(req, deps = {}) {
  if (req.method !== "POST") return jsonAntwort({ fehler: "Methode nicht erlaubt." }, 405);
  if (!herkunftErlaubt(req)) return jsonAntwort({ fehler: "Diese Anfrage kommt nicht von der Anwendung." }, 403);
  const auth = await betreiberPruefen(req, deps);
  if (auth.antwort) return auth.antwort;
  const body = await jsonRumpfPruefen(req);
  if (body.antwort) return body.antwort;
  try {
    const r = await dienstAus(deps).nachweisPruefen(betreiberRumpfMitRolle(body.rumpf));
    return jsonAntwort(r, 200);
  } catch (e) {
    return fehlerAntwort(e);
  }
}

/** Handler 4: POST /api/betreiber/ki-loeschkontrolle/wiederfreigabe */
export async function wiederfreigabeHandler(req, deps = {}) {
  if (req.method !== "POST") return jsonAntwort({ fehler: "Methode nicht erlaubt." }, 405);
  if (!herkunftErlaubt(req)) return jsonAntwort({ fehler: "Diese Anfrage kommt nicht von der Anwendung." }, 403);
  const auth = await betreiberPruefen(req, deps);
  if (auth.antwort) return auth.antwort;
  const body = await jsonRumpfPruefen(req);
  if (body.antwort) return body.antwort;
  try {
    const r = await dienstAus(deps).wiederfreigabe(betreiberRumpfMitRolle(body.rumpf));
    return jsonAntwort(r, 200);
  } catch (e) {
    return fehlerAntwort(e);
  }
}

function sichererExportDateiname(roh, ersatz) {
  const s = String(roh || "")
    .replace(/[\r\n\0"/\\]+/g, "-")
    .replace(/[^A-Za-z0-9._-]+/g, "-")
    .replace(/\.{2,}/g, "_")
    .replace(/^[._-]+|[._-]+$/g, "");
  return s || ersatz;
}

/** Handler 5: GET /api/betreiber/ki-loeschkontrolle/export?format=json|csv */
export async function exportHandler(req, deps = {}) {
  if (req.method !== "GET") return jsonAntwort({ fehler: "Methode nicht erlaubt." }, 405);
  const auth = await betreiberPruefen(req, deps);
  if (auth.antwort) return auth.antwort;
  try {
    const url = new URL(req.url);
    const formatParam = url.searchParams.get("format");
    const eingabe = { format: formatParam === null ? "json" : formatParam };
    const raumRef = url.searchParams.get("raumRef");
    const betriebHash = url.searchParams.get("betriebHash");
    if (raumRef !== null) eingabe.raumRef = raumRef;
    if (betriebHash !== null) eingabe.betriebHash = betriebHash;
    const exp = await dienstAus(deps).exportiereProtokoll(eingabe);
    const ersatzName = eingabe.format === "csv" ? "ki-loeschkontrolle-protokoll.csv" : "ki-loeschkontrolle-protokoll.json";
    const dateiname = sichererExportDateiname(exp.dateiname, ersatzName);
    return new Response(exp.daten, {
      status: 200,
      headers: {
        "content-type": exp.contentType,
        "content-disposition": `attachment; filename="${dateiname}"`,
        "x-centric-kette-ok": exp.ketteOk ? "true" : "false",
        ...SICHERE_KOPFZEILEN,
      },
    });
  } catch (e) {
    return fehlerAntwort(e);
  }
}

/** Zentraler Verteiler für alle 5 Routen der KI-Löschkontrolle. */
export async function kiLoeschkontrolleBehandeln(req, deps = {}) {
  const pfad = new URL(req.url).pathname;
  if (pfad === KI_LOESCHKONTROLLE_BASIS) return uebersichtHandler(req, deps);
  if (pfad === `${KI_LOESCHKONTROLLE_BASIS}/anfrage-dokumentieren`) return anfrageDokumentierenHandler(req, deps);
  if (pfad === `${KI_LOESCHKONTROLLE_BASIS}/nachweis-pruefen`) return nachweisPruefenHandler(req, deps);
  if (pfad === `${KI_LOESCHKONTROLLE_BASIS}/wiederfreigabe`) return wiederfreigabeHandler(req, deps);
  if (pfad === `${KI_LOESCHKONTROLLE_BASIS}/export`) return exportHandler(req, deps);
  return jsonAntwort({ fehler: "Unbekannter Pfad." }, 404);
}

export default (req) => kiLoeschkontrolleBehandeln(req);

export const config = {
  path: [
    KI_LOESCHKONTROLLE_BASIS,
    `${KI_LOESCHKONTROLLE_BASIS}/anfrage-dokumentieren`,
    `${KI_LOESCHKONTROLLE_BASIS}/nachweis-pruefen`,
    `${KI_LOESCHKONTROLLE_BASIS}/wiederfreigabe`,
    `${KI_LOESCHKONTROLLE_BASIS}/export`,
  ],
  rumpfMax: 4096,
  lesegrenze: true,
};
