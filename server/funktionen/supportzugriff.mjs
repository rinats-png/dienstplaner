/* ==========================================================================
   § 19 — HTTP-ENDPUNKTE FÜR ZEITBEGRENZTEN SUPPORT-LESEZUGRIFF

   Exakte Pfade (vor `/api/*` in server.mjs aufgelöst):
     POST /api/support-freigabe            Kunden-Leitung (frische Sitzung + 2FA): Grant anlegen
     GET  /api/support-freigabe            Kunden-Leitung (2FA): Grants + Audit-Log für Kundentransparenz
     POST /api/support-freigabe/widerrufen Kunden-Leitung (2FA): Grant sofort widerrufen
     GET  /api/support-einsicht            Berechtigter Betreiber (2FA): streng lesende Einsicht
                                           gebunden an (raum, mandantId, grantId)

   `bestandSichtBetreiber` (Abrechnungsgerüst) bleibt vollständig getrennt.
   ========================================================================== */

import { getStore } from "../lib/ablage.mjs";
import { arbeitssitzungLesen } from "../lib/arbeitssitzung.mjs";
import { bestandLesenStreng } from "../lib/bestand.mjs";
import { berichtigungFaktorFrisch } from "../lib/modul-berichtigung-faktor.mjs";
import { sitzungsRaumTor } from "../lib/loeschbuch.mjs";
import { eigenerMandant, sitzungsRolleBekannt, wirksameRolle } from "../lib/rechte.mjs";
import { qaBetreiberRaum } from "../lib/qa-raum.mjs";
import { bremse, herkunftErlaubt, kennungPerson, zuVielAntwort } from "../lib/schutz.mjs";
import { zuTief, zuTiefRumpf } from "../lib/rumpftiefe.mjs";
import {
  MAX_SUPPORT_DAUER_MS,
  STANDARD_SUPPORT_DAUER_MS,
  SUPPORT_UHR_TOLERANZ_MS,
  SupportzugriffFehler,
  supportEinsichtLesen,
  supportEinsichtNochAktiv,
  supportZielkennung,
  supportGrantErstellen,
  supportGrantWiderrufen,
  supportGrantsAuflisten,
} from "../lib/supportzugriff.mjs";

/** Frische Sitzungsdauer für die Erstellung einer neuen Support-Freigabe: 5 Minuten. */
export const SUPPORT_FRISCH_MS = 5 * 60 * 1000;
const MAX_RUMPF_BYTES = 32 * 1024;
const VERBOTENE_SCHLUESSEL = new Set(["__proto__", "constructor", "prototype"]);

const storeLaden = () => getStore({ name: "centric", consistency: "strong" });

const jsonAntwort = (daten, status = 200) =>
  new Response(JSON.stringify(daten), {
    status,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "cache-control": "no-store",
      "x-content-type-options": "nosniff",
    },
  });

const fehlerAntwort = (status, code, fehler, extra = {}) =>
  jsonAntwort({ ok: false, code, fehler, ...extra }, status);

function hatVerbotenenSchluessel(wert) {
  if (!wert || typeof wert !== "object") return false;
  const gesehen = new WeakSet();
  const stapel = [wert];
  while (stapel.length) {
    const x = stapel.pop();
    if (!x || typeof x !== "object" || gesehen.has(x)) continue;
    gesehen.add(x);
    if (Array.isArray(x)) {
      for (const el of x) if (el && typeof el === "object") stapel.push(el);
    } else {
      for (const k of Object.keys(x)) {
        if (VERBOTENE_SCHLUESSEL.has(k)) return true;
        const v = x[k];
        if (v && typeof v === "object") stapel.push(v);
      }
    }
  }
  return false;
}

async function jsonLesen(req) {
  const cl = Number(req.headers.get("content-length") || 0);
  if (cl > MAX_RUMPF_BYTES) {
    return { fehler: fehlerAntwort(413, "ZU_GROSS", "Anfrage überschreitet die erlaubte Größe.") };
  }
  let text;
  try {
    text = await req.text();
  } catch {
    return { fehler: fehlerAntwort(400, "RUMPF_FEHLER", "Anfragerumpf konnte nicht gelesen werden.") };
  }
  if (Buffer.byteLength(text, "utf8") > MAX_RUMPF_BYTES) {
    return { fehler: fehlerAntwort(413, "ZU_GROSS", "Anfrage überschreitet die erlaubte Größe.") };
  }
  let roh;
  try {
    roh = JSON.parse(text || "{}");
  } catch {
    return { fehler: fehlerAntwort(400, "UNGUELTIGES_JSON", "Anfragerumpf ist kein gültiges JSON.") };
  }
  if (!roh || typeof roh !== "object" || Array.isArray(roh)) {
    return { fehler: fehlerAntwort(400, "UNGUELTIGES_JSON", "JSON-Objekt erwartet.") };
  }
  if (hatVerbotenenSchluessel(roh)) {
    return { fehler: fehlerAntwort(400, "SCHLUESSEL_VERBOTEN", "Unzulässiger Objektschlüssel.") };
  }
  if (zuTief(roh)) return { fehler: jsonAntwort(zuTiefRumpf(), 400) };
  return { daten: roh };
}

function sitzungFrisch(sitzung, jetzt = Date.now()) {
  const seit = Number(sitzung && sitzung.seit);
  return Number.isFinite(seit)
    && seit > 0
    && jetzt - seit >= -SUPPORT_UHR_TOLERANZ_MS
    && jetzt - seit <= SUPPORT_FRISCH_MS;
}

async function leitungPruefen(req, store, { frischPflicht = false } = {}) {
  const gelesen = await arbeitssitzungLesen(req, { store });
  const s = gelesen && gelesen.sitzung;
  if (!s) return { ok: false, antwort: fehlerAntwort(401, "NICHT_ANGEMELDET", "Bitte zuerst anmelden.") };
  if (s.demo === true || s.nurSicherung === true || s.intelligence === true || s.platzhalter === true || s.support === true) {
    return { ok: false, antwort: fehlerAntwort(403, "KEIN_ZUGRIFF", "Keine Berechtigung für Support-Freigaben.") };
  }
  if (s.rolle === "betreiber") {
    return { ok: false, antwort: fehlerAntwort(403, "NUR_LEITUNG", "Support-Freigaben verwaltet ausschließlich die Kunden-Leitung.") };
  }
  if (!sitzungsRolleBekannt(s.rolle)) {
    return { ok: false, antwort: fehlerAntwort(403, "KEIN_ZUGRIFF", "Keine Berechtigung für Support-Freigaben.") };
  }
  const tor = await sitzungsRaumTor(store, s);
  if (tor) return { ok: false, antwort: tor };
  let b;
  try {
    b = await bestandLesenStreng(store, s.bestand);
  } catch {
    return { ok: false, antwort: fehlerAntwort(503, "BESTAND_UNLESBAR", "Mandantendaten derzeit nicht prüfbar.") };
  }
  const mandant = b && b.bestand ? eigenerMandant(b.bestand, s) : null;
  if (!mandant) return { ok: false, antwort: fehlerAntwort(403, "KEIN_MANDANT", "Kein gültiger Mandant in dieser Sitzung.") };
  const rolle = wirksameRolle(s, b.bestand);
  if (rolle !== "leitung") {
    return { ok: false, antwort: fehlerAntwort(403, "NUR_LEITUNG", "Nur die aktive Kunden-Leitung darf Support-Freigaben verwalten.") };
  }
  if (s.zweifaktor !== true) {
    return {
      ok: false,
      antwort: fehlerAntwort(403, "ZWEIFAKTOR_PFLICHT", "Für Support-Freigaben ist eine Anmeldung mit zweitem Faktor erforderlich.", { zweifaktor: "neu-anmelden" }),
    };
  }
  if (frischPflicht && !sitzungFrisch(s)) {
    return {
      ok: false,
      antwort: fehlerAntwort(403, "SITZUNG_NICHT_FRISCH", "Bitte für die Anlage einer Support-Freigabe frisch anmelden (max. 5 Minuten).", { frisch: false }),
    };
  }
  return {
    ok: true,
    sitzung: s,
    raum: String(s.bestand),
    mandantId: String(mandant.id),
    freigeber: {
      personId: String(s.person || ""),
      kennung: String((s.herkunft && s.herkunft.accountId) || s.konto || s.person || ""),
      rolle: "leitung",
    },
  };
}

async function betreiberPruefen(req, store) {
  const gelesen = await arbeitssitzungLesen(req, { store });
  const s = gelesen && gelesen.sitzung;
  if (!s) return { ok: false, antwort: fehlerAntwort(401, "NICHT_ANGEMELDET", "Bitte zuerst anmelden.") };
  if (s.demo === true || s.nurSicherung === true || s.intelligence === true || s.platzhalter === true || s.support === true) {
    return { ok: false, antwort: fehlerAntwort(403, "KEIN_ZUGRIFF", "Keine Berechtigung für die Support-Einsicht.") };
  }
  if (s.rolle !== "betreiber") {
    return { ok: false, antwort: fehlerAntwort(403, "NUR_BETREIBER", "Die Support-Einsicht steht ausschließlich berechtigten Betreibern offen.") };
  }
  if (s.zweifaktor !== true) {
    return {
      ok: false,
      antwort: fehlerAntwort(403, "ZWEIFAKTOR_PFLICHT", "Für die Support-Einsicht ist ein zweiter Faktor Pflicht.", { zweifaktor: "neu-anmelden" }),
    };
  }
  return { ok: true, sitzung: s };
}

function fehlerAus(e) {
  if (e instanceof SupportzugriffFehler) {
    return fehlerAntwort(e.status, e.code, e.message);
  }
  return fehlerAntwort(503, "SUPPORT_FEHLER", "Support-Zugriff derzeit nicht prüfbar.");
}

export default async function handler(req) {
  let url;
  try {
    url = new URL(req.url);
  } catch {
    return fehlerAntwort(400, "UNGUELTIGE_URL", "Anfrageadresse ist ungültig.");
  }
  const pfad = url.pathname;
  const store = storeLaden();

  if (req.method === "POST" && !herkunftErlaubt(req)) {
    return fehlerAntwort(403, "HERKUNFT_ABGEWIESEN", "Anfrage stammt nicht von der Anwendung.");
  }

  /* --- GET / POST /api/support-freigabe --- */
  if (pfad === "/api/support-freigabe") {
    if (req.method === "GET") {
      const auth = await leitungPruefen(req, store, { frischPflicht: false });
      if (!auth.ok) return auth.antwort;
      const b = await bremse("lesen", kennungPerson(auth.sitzung));
      if (!b.frei) return zuVielAntwort(b.wartet);
      try {
        const erg = await supportGrantsAuflisten({
          store,
          raum: auth.raum,
          mandantId: auth.mandantId,
        });
        return jsonAntwort({ ok: true, ...erg });
      } catch (e) {
        return fehlerAus(e);
      }
    }

    if (req.method === "POST") {
      const auth = await leitungPruefen(req, store, { frischPflicht: true });
      if (!auth.ok) return auth.antwort;
      const b = await bremse("schreiben", kennungPerson(auth.sitzung));
      if (!b.frei) return zuVielAntwort(b.wartet);
      const parsed = await jsonLesen(req);
      if (parsed.fehler) return parsed.fehler;
      const d = parsed.daten;

      /* Frischer 6-stelliger TOTP-Code als Pflichtbestätigung (keine Abkürzung). */
      const fCheck = await berichtigungFaktorFrisch({
        store,
        k: kennungPerson(auth.sitzung),
        sitzung: auth.sitzung,
        code: d.zweifaktor ?? d.totpCode,
      });
      if (!fCheck.ok) {
        return fehlerAntwort(fCheck.status, "ZWEIFAKTOR_UNGUELTIG", fCheck.fehler, {
          ...(fCheck.zweifaktor ? { zweifaktor: fCheck.zweifaktor } : {}),
        });
      }

      const maxMin = Math.round(MAX_SUPPORT_DAUER_MS / 60_000);
      const dauerMin = d.dauerMinuten !== undefined ? d.dauerMinuten : Math.round(STANDARD_SUPPORT_DAUER_MS / 60_000);
      if (typeof dauerMin !== "number" || !Number.isInteger(dauerMin) || dauerMin < 1 || dauerMin > maxMin) {
        return fehlerAntwort(422, "DAUER_UNGUELTIG", "Die Dauer muss eine ganze Zahl zwischen 1 und 1440 Minuten (max. 24 Stunden) sein.");
      }
      const dauerMs = dauerMin * 60_000;

      try {
        const grant = await supportGrantErstellen({
          store,
          raum: auth.raum,
          mandantId: auth.mandantId,
          freigeber: auth.freigeber,
          supportfallId: d.supportfallId,
          berechtigung: d.berechtigung,
          zweck: d.zweck,
          umfang: d.umfang,
          dauerMs,
        });
        return jsonAntwort({ ok: true, grant }, 201);
      } catch (e) {
        return fehlerAus(e);
      }
    }

    return fehlerAntwort(405, "METHODE", "Nur GET oder POST erlaubt.");
  }

  /* --- POST /api/support-freigabe/widerrufen --- */
  if (pfad === "/api/support-freigabe/widerrufen") {
    if (req.method !== "POST") return fehlerAntwort(405, "METHODE", "Nur POST erlaubt.");
    const auth = await leitungPruefen(req, store, { frischPflicht: false });
    if (!auth.ok) return auth.antwort;
    const b = await bremse("schreiben", kennungPerson(auth.sitzung));
    if (!b.frei) return zuVielAntwort(b.wartet);
    const parsed = await jsonLesen(req);
    if (parsed.fehler) return parsed.fehler;
    const grantId = String(parsed.daten.grantId || parsed.daten.id || "").trim();
    try {
      const grant = await supportGrantWiderrufen({
        store,
        raum: auth.raum,
        mandantId: auth.mandantId,
        grantId,
        akteur: auth.freigeber,
      });
      return jsonAntwort({ ok: true, grant });
    } catch (e) {
      return fehlerAus(e);
    }
  }

  /* --- GET /api/support-einsicht (streng lesend, 0 Schreibwege) --- */
  if (pfad === "/api/support-einsicht") {
    if (req.method !== "GET") return fehlerAntwort(405, "METHODE", "Support-Einsicht ist ausschließlich lesend (GET).");
    const auth = await betreiberPruefen(req, store);
    if (!auth.ok) return auth.antwort;
    const b = await bremse("lesen", kennungPerson(auth.sitzung));
    if (!b.frei) return zuVielAntwort(b.wartet);
    const ansicht = url.searchParams.get("ansicht");
    if (ansicht === "kennung") {
      const kennung = supportZielkennung(auth.sitzung);
      return kennung ? jsonAntwort({ ok: true, kennung })
        : fehlerAntwort(403, "KEINE_KENNUNG", "Für diese Sitzung ist keine Support-Kennung verfügbar.");
    }
    const raum = url.searchParams.get("raum") || "";
    const qaRaum = qaBetreiberRaum(auth.sitzung);
    if (qaRaum && raum.trim() !== qaRaum) {
      return fehlerAntwort(403, "QA_RAUM_VERWEIGERT", "Support-Einsicht außerhalb des gebundenen QA-Datenraums ist gesperrt.");
    }
    const mandantId = url.searchParams.get("mandantId") || "";
    const grantId = url.searchParams.get("grantId") || "";
    try {
      if (ansicht === "status") {
        const aktiv = await supportEinsichtNochAktiv({ store, raum, mandantId, grantId, betreiberSitzung: auth.sitzung });
        return jsonAntwort({ ok: true, aktiv });
      }
      const erg = await supportEinsichtLesen({
        store,
        raum,
        mandantId,
        grantId,
        betreiberSitzung: auth.sitzung,
      });
      return jsonAntwort({ ok: true, ...erg });
    } catch (e) {
      return fehlerAus(e);
    }
  }

  return fehlerAntwort(404, "NICHT_GEFUNDEN", "Unbekannter Pfad.");
}

export const config = {
  path: [
    "/api/support-freigabe",
    "/api/support-freigabe/widerrufen",
    "/api/support-einsicht",
  ],
  lesegrenze: true,
};
