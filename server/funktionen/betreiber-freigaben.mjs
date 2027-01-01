/* ==========================================================================
   BETREIBER-HANDLER: ZENTRALE FREIGABESCHALTER (P0-Sperren, Bereich H)

   Routen:
     GET  /api/betreiber/freigaben   Liefert aktuellen Laufzeitstatus aller
                                     13 Schalter (inkl. Quelle, Voraussetzungen,
                                     Not-Aus, Integrität, Aktivierungszeitpunkt
                                     und hashkettengeprüfte Historie).
     POST /api/betreiber/freigaben   Ändert einen Schalter (`setzen`), nimmt ihn
                                     kontrolliert zurück (`zuruecknehmen`) oder
                                     schaltet den globalen Not-Aus (`notaus`).

   Strikt fail-closed:
   - Nur GET und POST (alle anderen Methoden → 405 mit Allow: GET, POST)
   - Nur regulärer Betreiberzugang (Demo, Sicherung, Intelligence, Platzhalter,
     Support, QA-raumgebundene Sitzung → 403)
   - Unbedingte 2FA-Pflicht (`s.zweifaktor === true`, sonst Sitzung aus + 401)
   - Frische Sitzung (< 20 Min., sonst 401 SITZUNG_NICHT_FRISCH)
   - Für POST zusätzlich frischer Code aus der App (`betreiberFaktorFrisch`)
   - SHA-256-Hashkette in der Ablage (`betreiber-freigaben`)
   - `cache-control: no-store`, `x-content-type-options: nosniff`
   - 0 Secrets, 0 Roh-Umgebungswerte, 0 TOTP-Codes im Protokoll
   ========================================================================== */

import { createHash } from "node:crypto";
import { getStore } from "../lib/ablage.mjs";
import { arbeitssitzungLesen } from "../lib/arbeitssitzung.mjs";
import { betreiberFaktorFrisch } from "../lib/betreiber-zweifaktor.mjs";
import { bremse, kennungPerson, protokoll, zuVielAntwort } from "../lib/schutz.mjs";
import { sitzungBeenden, merkmalAus } from "../lib/sitzungen.mjs";
import { qaBetreiberRaum } from "../lib/qa-raum.mjs";
import {
  FREIGABEN_KATALOG,
  FREIGABEN_NOTAUS_ENV,
  freigabeSetzen,
  freigabenStatus,
  ladeFreigabenSnapshot,
  notAusSetzen,
} from "../lib/betreiber-freigaben.mjs";

const FRISCH_MS = 20 * 60 * 1000;
const HISTORIE_ANZEIGE_MAX = 200;
const ERLAUBTE_AKTIONEN = new Set(["setzen", "zuruecknehmen", "notaus"]);

const SICHERE_KOPFZEILEN = Object.freeze({
  "cache-control": "no-store",
  "x-content-type-options": "nosniff",
});

const antwort = (daten, status = 200, zusatzKopf = {}) => new Response(JSON.stringify(daten), {
  status,
  headers: {
    "content-type": "application/json; charset=utf-8",
    ...SICHERE_KOPFZEILEN,
    ...zusatzKopf,
  },
});

const frisch = (s) => !!(s && s.seit && Date.now() - s.seit < FRISCH_MS);

function akteurKennung(s) {
  const basis = String((s && (s.konto || s.name || s.person)) || "betreiber");
  return `betreiber:${createHash("sha256").update(basis).digest("hex").slice(0, 12)}`;
}

function historieKuerzen(historie) {
  const liste = Array.isArray(historie) ? historie : [];
  const ausschnitt = liste.slice(-HISTORIE_ANZEIGE_MAX).reverse();
  return { historie: ausschnitt, historieGesamt: liste.length };
}

function steuerzeichenDurchLeerzeichen(text) {
  let out = "";
  for (let i = 0; i < text.length; i += 1) {
    const code = text.charCodeAt(i);
    out += (code <= 0x1f || code === 0x7f) ? " " : text[i];
  }
  return out;
}

function statusAntwortBauen(stand, zusatz = {}) {
  const status = freigabenStatus();
  const { historie, historieGesamt } = historieKuerzen(stand && stand.historie);
  return {
    ok: stand ? stand.ok === true : status.integritaetOk,
    notAusEnvName: FREIGABEN_NOTAUS_ENV,
    ...status,
    historie,
    historieGesamt,
    zweifaktorPflichtFuerSchreiben: true,
    ...zusatz,
  };
}

async function betreiberPruefen(req, store, kFn) {
  const s = (await arbeitssitzungLesen(req, { store })).sitzung;
  if (!s) return { fehler: antwort({ fehler: "Nicht angemeldet." }, 401) };
  if (s.rolle !== "betreiber") return { fehler: antwort({ fehler: "Nur für den Betreiber." }, 403) };
  if (s.demo === true || s.nurSicherung === true || s.intelligence === true || s.platzhalter === true || s.support === true) {
    return { fehler: antwort({ fehler: "Keine Berechtigung." }, 403) };
  }
  if (qaBetreiberRaum(s)) {
    return {
      fehler: antwort(
        { fehler: "Globale Freigabeschalter sind für raumgebundene QA-Betreibersitzungen gesperrt.", code: "QA_RAUM_VERWEIGERT" },
        403,
      ),
    };
  }
  if (s.zweifaktor !== true) {
    try {
      await sitzungBeenden(merkmalAus(req));
    } catch {
      return { fehler: antwort({ fehler: "Sitzung konnte nicht beendet werden. Bitte erneut anmelden." }, 503) };
    }
    return {
      fehler: antwort(
        { fehler: "Für Betreiber ist ein zweiter Faktor Pflicht. Bitte neu anmelden.", zweifaktor: "neu-anmelden" },
        401,
      ),
    };
  }
  if (!frisch(s)) {
    return {
      fehler: antwort(
        { fehler: "Diese Aktion erfordert eine frische Anmeldung (< 20 Minuten).", code: "SITZUNG_NICHT_FRISCH", neuAnmelden: true },
        401,
      ),
    };
  }
  const k = typeof kFn === "function" ? kFn(s) : kennungPerson(s);
  return { sitzung: s, k };
}

/**
 * Kern-Handler (exportiert für deterministische Prüfungen mit injiziertem Store/Faktorprüfer).
 * @param {Request} req
 * @param {{ store?: any, faktorPruefFn?: Function, jetztIso?: string }} [optionen]
 */
export async function betreiberFreigabenBehandeln(req, optionen = {}) {
  if (req.method !== "GET" && req.method !== "POST") {
    return antwort({ fehler: "Methode nicht erlaubt." }, 405, { allow: "GET, POST" });
  }

  const store = optionen.store || getStore({ name: "centric", consistency: "strong" });
  const auth = await betreiberPruefen(req, store);
  if (auth.fehler) return auth.fehler;
  const { sitzung: s, k } = auth;

  if (req.method === "GET") {
    const bz = await bremse("lesen", k);
    if (!bz.frei) return zuVielAntwort(bz.wartet);
    const stand = await ladeFreigabenSnapshot(store);
    if (!stand.ok) {
      return antwort(
        statusAntwortBauen(stand, {
          ok: false,
          code: stand.fehler || "HASHKETTE_UNGUELTIG",
          fehler: stand.notAusGrund || "Freigabenstand konnte nicht verifiziert werden (fail-closed).",
        }),
        503,
      );
    }
    return antwort(statusAntwortBauen(stand), 200);
  }

  const bz = await bremse("schreiben", k);
  if (!bz.frei) return zuVielAntwort(bz.wartet);

  let rumpf;
  try {
    rumpf = await req.json();
  } catch {
    return antwort({ fehler: "Ungültiges JSON im Anfragekörper." }, 400);
  }
  if (!rumpf || typeof rumpf !== "object" || Array.isArray(rumpf)) {
    return antwort({ fehler: "Anfragekörper muss ein JSON-Objekt sein." }, 400);
  }

  const aktion = typeof rumpf.aktion === "string" ? rumpf.aktion.trim() : "";
  if (!ERLAUBTE_AKTIONEN.has(aktion)) {
    return antwort({ fehler: "Unbekannte Aktion. Erlaubt: setzen, zuruecknehmen, notaus." }, 400);
  }

  const begruendung = typeof rumpf.begruendung === "string" ? steuerzeichenDurchLeerzeichen(rumpf.begruendung).trim() : "";
  const referenz = typeof rumpf.referenz === "string" ? steuerzeichenDurchLeerzeichen(rumpf.referenz).trim().slice(0, 120) : null;

  if (aktion === "notaus") {
    if (typeof rumpf.aktiv !== "boolean") {
      return antwort({ fehler: "Für notaus ist aktiv (true oder false) Pflicht." }, 422);
    }
    const minGrund = rumpf.aktiv ? 3 : 10;
    if (begruendung.length < minGrund || begruendung.length > 500) {
      return antwort(
        { fehler: `Begründung muss zwischen ${minGrund} und 500 Zeichen lang sein.` },
        422,
      );
    }
  } else {
    const schalterName = typeof rumpf.schalter === "string" ? rumpf.schalter.trim() : "";
    if (!Object.hasOwn(FREIGABEN_KATALOG, schalterName)) {
      return antwort({ fehler: "Unbekannter Freigabeschalter.", code: "UNBEKANNTER_SCHALTER" }, 400);
    }
    if (begruendung.length < 10 || begruendung.length > 500) {
      return antwort(
        { fehler: "Begründung muss zwischen 10 und 500 Zeichen lang sein." },
        422,
      );
    }
    if (aktion === "setzen" && !Object.hasOwn(rumpf, "wert")) {
      return antwort({ fehler: "Feld wert fehlt." }, 422);
    }
  }

  const pruefer = typeof optionen.faktorPruefFn === "function" ? optionen.faktorPruefFn : betreiberFaktorFrisch;
  const faktor = await pruefer({ store, k, sitzung: s, code: rumpf.code });
  if (faktor && faktor.antwort) {
    await protokoll("zweifaktor", k, "abgewiesen", `freigaben:${aktion}`).catch(() => {});
    return faktor.antwort;
  }
  if (!faktor || faktor.aktiv !== true) {
    await protokoll("zweifaktor", k, "abgewiesen", `freigaben:${aktion}:kein-faktor`).catch(() => {});
    return antwort(
      {
        fehler: "Diese Aktion erfordert einen eingerichteten zweiten Faktor und einen frischen Code aus der App.",
        zweifaktor: "einrichten",
      },
      403,
    );
  }

  const meta = {
    akteur: akteurKennung(s),
    begruendung,
    referenz: referenz || null,
    ...(optionen.jetztIso ? { jetztIso: optionen.jetztIso } : {}),
  };

  if (aktion === "notaus") {
    const erg = await notAusSetzen(store, rumpf.aktiv, meta);
    if (!erg.ok) {
      await protokoll("schreiben", k, "fehler", `freigaben:notaus:${erg.code || "fehler"}`).catch(() => {});
      return antwort({ ok: false, code: erg.code, fehler: erg.fehler }, erg.status || 503);
    }
    await protokoll("schreiben", k, "ok", `freigaben:notaus:${erg.notAus ? "ein" : "aus"}`).catch(() => {});
    return antwort(statusAntwortBauen(erg.stand, { aktion, eintrag: erg.eintrag }), 200);
  }

  const schalterName = rumpf.schalter.trim();
  const zielWert = aktion === "zuruecknehmen" ? FREIGABEN_KATALOG[schalterName].default : rumpf.wert;
  const erg = await freigabeSetzen(store, schalterName, zielWert, meta);
  if (!erg.ok) {
    await protokoll("schreiben", k, "fehler", `freigaben:${schalterName}:${erg.code || "fehler"}`).catch(() => {});
    return antwort({ ok: false, code: erg.code, fehler: erg.fehler }, erg.status || 503);
  }
  await protokoll("schreiben", k, "ok", `freigaben:${schalterName}:${erg.aktiv ? "an" : "aus"}`).catch(() => {});
  return antwort(statusAntwortBauen(erg.stand, { aktion, schalterName, eintrag: erg.eintrag }), 200);
}

export default async (req) => betreiberFreigabenBehandeln(req);

export const config = {
  path: "/api/betreiber/freigaben",
  lesegrenze: true,
  rumpfMax: 32 * 1024,
};
