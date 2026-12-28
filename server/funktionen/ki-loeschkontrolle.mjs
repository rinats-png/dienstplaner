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
import { betreiberFaktorFrisch } from "../lib/betreiber-zweifaktor.mjs";
import { herkunftErlaubt, bremse, kennungPerson, zuVielAntwort, protokoll } from "../lib/schutz.mjs";
import { sitzungBeenden, merkmalAus } from "../lib/sitzungen.mjs";
import { zuTief, zuTiefRumpf } from "../lib/rumpftiefe.mjs";
import { unterRaumsperre } from "../lib/raumsperre.mjs";
import { betriebstag } from "../lib/betriebszeit.mjs";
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
  if (deps && deps.bremsePruefen === false) return { sitzung: s, sitzungStore: store };
  const bz = await ((deps && deps.bremseFn) || bremse)("auskunft", kennungPerson(s));
  if (!bz.frei) return { antwort: zuVielAntwort(bz.wartet) };
  return { sitzung: s, sitzungStore: store };
}

const FRISCH_MS = 20 * 60 * 1000;
const frisch = (s) => !!(s && s.seit && Date.now() - s.seit < FRISCH_MS);
const neuAnmelden = () => jsonAntwort(
  { fehler: "Bitte neu anmelden.", code: "SITZUNG_NICHT_FRISCH", neuAnmelden: true },
  401,
);

async function betreiberSchreibFaktorPruefen(auth, deps, code, aktion) {
  const s = auth.sitzung;
  const k = kennungPerson(s);
  if (s.zweifaktor !== true) {
    await protokoll("zweifaktor", k, "abgewiesen", `${aktion}: Sitzung ohne zweiten Faktor`).catch(() => {});
    return jsonAntwort({
      fehler: "Diese Aktion erfordert eine Anmeldung mit zweitem Faktor und einen frischen Code aus der App.",
      zweifaktor: "einrichten",
    }, 403);
  }
  if (!frisch(s)) {
    await protokoll("zweifaktor", k, "abgewiesen", `${aktion}: Sitzung nicht frisch`).catch(() => {});
    return neuAnmelden();
  }
  const pruefer = (deps && typeof deps.betreiberFaktorFrischFn === "function")
    ? deps.betreiberFaktorFrischFn
    : betreiberFaktorFrisch;
  const faktor = await pruefer({ store: auth.sitzungStore, k, sitzung: s, code });
  if (faktor && faktor.antwort) return faktor.antwort;
  if (!faktor || faktor.aktiv !== true) {
    await protokoll("zweifaktor", k, "abgewiesen", `${aktion}: kein zweiter Faktor eingerichtet`).catch(() => {});
    return jsonAntwort({
      fehler: "Diese Aktion erfordert einen eingerichteten zweiten Faktor und einen frischen Code aus der App.",
      zweifaktor: "einrichten",
    }, 403);
  }
  return null;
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

const ROLLUP_BETRIEB_RE = /^[0-9a-f]{16}$/;
const MONAT_RE = /^\d{4}-(0[1-9]|1[0-2])$/;

export async function zaehlerStandAusStore(store, aktuellerMonat, aktuellerTag = null) {
  if (!store || typeof store.get !== "function") {
    return { stand: null, zaehlerStatus: { status: "fehler", monat: aktuellerMonat, uebersprungen: 0, fehler: "ZAEHLER_STORE_FEHLT" } };
  }
  try {
    const roh = await store.get("ki:zaehler:roll", { type: "json" });
    if (roh === null || roh === undefined) {
      return { stand: { betriebe: Object.create(null) }, zaehlerStatus: { status: "ok", monat: aktuellerMonat, uebersprungen: 0 } };
    }
    if (!roh || typeof roh !== "object" || Array.isArray(roh) || !roh.betriebe || typeof roh.betriebe !== "object" || Array.isArray(roh.betriebe)) {
      return { stand: null, zaehlerStatus: { status: "fehler", monat: aktuellerMonat, uebersprungen: 0, fehler: "ZAEHLER_UNGUELTIG" } };
    }
    const betriebe = Object.create(null);
    let uebersprungen = 0;
    for (const [k, wert] of Object.entries(roh.betriebe)) {
      if (!ROLLUP_BETRIEB_RE.test(k) || !wert || typeof wert !== "object" || Array.isArray(wert)) {
        uebersprungen += 1;
        continue;
      }
      if (typeof wert.monat !== "string" || !MONAT_RE.test(wert.monat)) {
        uebersprungen += 1;
        continue;
      }
      if (wert.monat !== aktuellerMonat) continue;
      let credits;
      if (Number.isFinite(wert.credits)) {
        credits = wert.credits;
      } else if (Number.isFinite(wert.crMonat)) {
        credits = wert.crMonat;
      } else {
        uebersprungen += 1;
        continue;
      }
      const aufrufe = Number.isFinite(wert.aufrufe) ? wert.aufrufe : 0;
      const kostenMonatMikroEuro = Number.isFinite(wert.kMonat)
        ? Math.max(0, Math.round(wert.kMonat))
        : (Number.isFinite(wert.kostenMonatMikroEuro)
          ? Math.max(0, Math.round(wert.kostenMonatMikroEuro))
          : (Number.isFinite(wert.kostenMonat) ? Math.max(0, Math.round(wert.kostenMonat)) : 0));
      const tagAbgelaufen = typeof aktuellerTag === "string"
        && /^\d{4}-\d{2}-\d{2}$/.test(aktuellerTag)
        && typeof wert.tag === "string"
        && /^\d{4}-\d{2}-\d{2}$/.test(wert.tag)
        && wert.tag !== aktuellerTag;
      const creditsTagRoh = Number.isFinite(wert.crTag)
        ? wert.crTag
        : (Number.isFinite(wert.creditsTag) ? wert.creditsTag : 0);
      const creditsTag = tagAbgelaufen ? 0 : Math.max(0, Math.round(creditsTagRoh));
      betriebe[k] = { credits, aufrufe, kostenMonatMikroEuro, creditsTag };
    }
    const zaehlerStatus = uebersprungen > 0
      ? { status: "degradiert", monat: aktuellerMonat, uebersprungen, fehler: "ZAEHLER_EINTRAG_UNGUELTIG" }
      : { status: "ok", monat: aktuellerMonat, uebersprungen: 0 };
    return { stand: { betriebe }, zaehlerStatus };
  } catch {
    return { stand: null, zaehlerStatus: { status: "fehler", monat: aktuellerMonat, uebersprungen: 0, fehler: "ZAEHLER_LESEFEHLER" } };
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
    const jetztMs = deps && typeof deps.jetzt === "function" ? deps.jetzt() : Date.now();
    const heuteTag = betriebstag(new Date(jetztMs));
    const aktuellerMonat = heuteTag.slice(0, 7);
    const gelesenZaehler = deps && deps.zaehlerStand
      ? { stand: deps.zaehlerStand, zaehlerStatus: { status: "ok", monat: aktuellerMonat, uebersprungen: 0 } }
      : await zaehlerStandAusStore((deps && deps.store) || standardStore(), aktuellerMonat, heuteTag);
    const geminiLaufzeit = {
      ...geminiBetreiberUebersicht({
        env: (deps && deps.env) || process.env,
        zaehlerStand: gelesenZaehler.stand,
        mandanten: deps && Array.isArray(deps.mandanten) ? deps.mandanten : [],
      }),
      zaehlerStatus: gelesenZaehler.zaehlerStatus,
    };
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
  const rest = { ...rumpf };
  delete rest.zweifaktor;
  return { ...rest, rolle: "betreiber" };
}

/** Handler 2: POST /api/betreiber/ki-loeschkontrolle/anfrage-dokumentieren */
export async function anfrageDokumentierenHandler(req, deps = {}) {
  if (req.method !== "POST") return jsonAntwort({ fehler: "Methode nicht erlaubt." }, 405);
  if (!herkunftErlaubt(req)) return jsonAntwort({ fehler: "Diese Anfrage kommt nicht von der Anwendung." }, 403);
  const auth = await betreiberPruefen(req, deps);
  if (auth.antwort) return auth.antwort;
  if (!frisch(auth.sitzung)) return neuAnmelden();
  const body = await jsonRumpfPruefen(req);
  if (body.antwort) return body.antwort;
  const faktorFehler = await betreiberSchreibFaktorPruefen(
    auth, deps, body.rumpf && body.rumpf.zweifaktor, "KI-Löschkontrolle Anfrage",
  );
  if (faktorFehler) return faktorFehler;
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
  if (!frisch(auth.sitzung)) return neuAnmelden();
  const body = await jsonRumpfPruefen(req);
  if (body.antwort) return body.antwort;
  const faktorFehler = await betreiberSchreibFaktorPruefen(
    auth, deps, body.rumpf && body.rumpf.zweifaktor, "KI-Löschkontrolle Nachweis",
  );
  if (faktorFehler) return faktorFehler;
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
  if (!frisch(auth.sitzung)) return neuAnmelden();
  const body = await jsonRumpfPruefen(req);
  if (body.antwort) return body.antwort;
  const faktorFehler = await betreiberSchreibFaktorPruefen(
    auth, deps, body.rumpf && body.rumpf.zweifaktor, "KI-Löschkontrolle Wiederfreigabe",
  );
  if (faktorFehler) return faktorFehler;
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
