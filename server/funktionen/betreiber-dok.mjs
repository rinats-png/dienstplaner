/* ==========================================================================
   BETREIBER-HANDLER: DOKUMENTENVERARBEITUNG (E26 / O-3)

   Routen:
     GET  /api/betreiber/dokumentenverarbeitung
          Globaler Status, getrennte Schalterübersicht, OCR-/ClamAV-
          Erreichbarkeit, Signaturalter & letzte Aktualisierung, effektive
          betriebliche Freischaltungen & Sperrgründe (ohne Kundendokumente,
          Dateinamen, OCR-Text oder PII), offene Quarantäne-Vorgänge,
          überfällige Bereinigungen, technische Fehlerzähler, Notschalter.
     POST /api/betreiber/dokumentenverarbeitung/notschalter
          Setzt den globalen Notschalter (`globalGesperrt`) oder einen
          mandantenspezifischen Notschalter (`mandantId`, `gesperrt`, `grund`)
          — ausschließlich regulärer Betreiber + frische Sitzung + frischer
          2FA-Code + Herkunftsprüfung + Audit.

   Wird automatisch von `funktionenLaden()` in `server.mjs` geladen.
   ========================================================================== */
import { createHash } from "node:crypto";
import { getStore } from "../lib/ablage.mjs";
import { arbeitssitzungLesen } from "../lib/arbeitssitzung.mjs";
import { betreiberFaktorFrisch } from "../lib/betreiber-zweifaktor.mjs";
import { bremse, herkunftErlaubt, kennungPerson, protokoll, zuVielAntwort } from "../lib/schutz.mjs";
import { sitzungBeenden, merkmalAus } from "../lib/sitzungen.mjs";
import { qaBetreiberRaum } from "../lib/qa-raum.mjs";
import { leseSidecarKonfig, pruefeSidecarGesundheit } from "../lib/intelligence/lokal-dokument/sidecar.mjs";
import { HAELT_INHALT } from "../lib/intelligence/quarantaene/zustand.mjs";
import { SCHLUESSEL_PRAEFIX } from "../lib/intelligence/quarantaene/speicher.mjs";
import { UPLOAD_GRENZEN } from "../lib/intelligence/upload/grenzen.mjs";
import {
  MANDANT_HASH_MUSTER,
  mandantHash24,
  bereinigeDokGrund,
  ermittleEffektivenDokStatus,
  leseBetriebEinstellung,
  leseBetriebNotschalter,
  leseFehlerZaehler,
  leseGlobalNotschalter,
  listeBetriebEinstellungen,
  listeBetriebNotschalter,
  pruefeClamAvSignaturFrische,
  schreibeBetriebNotschalter,
  schreibeGlobalNotschalter,
} from "../lib/intelligence/upload/freigabe-steuerung.mjs";
import {
  altplanUploadFreigegeben,
  istAltplanUploadLokalAktiv,
  istDokDsfaFreigabeAktiv,
  istErzwingeDsfaLokalAktiv,
  istFailClosedOhneScannerAktiv,
} from "./altplan-upload.mjs";

const STATUS_PFAD = "/api/betreiber/dokumentenverarbeitung";
const NOTSCHALTER_PFAD = "/api/betreiber/dokumentenverarbeitung/notschalter";
const FRISCH_MS = 20 * 60 * 1000;
const SIDECAR_PROBE_FRIST_MS = 500;
const ERLAUBTE_NOTSCHALTER_FELDER = new Set([
  "globalGesperrt",
  "mandantId",
  "bestand",
  "gesperrt",
  "grund",
  "code",
  "zweifaktor",
]);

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

async function betreiberPruefen(req, store, { frischPflicht = false } = {}) {
  const s = (await arbeitssitzungLesen(req, { store })).sitzung;
  if (!s) return { fehler: antwort({ fehler: "Nicht angemeldet." }, 401) };
  if (s.rolle !== "betreiber") return { fehler: antwort({ fehler: "Nur für den Betreiber." }, 403) };
  if (s.demo === true || s.nurSicherung === true || s.intelligence === true || s.platzhalter === true || s.support === true) {
    return { fehler: antwort({ fehler: "Keine Berechtigung." }, 403) };
  }
  if (qaBetreiberRaum(s)) {
    return {
      fehler: antwort(
        { fehler: "Dokumentenverarbeitung-Steuerung ist für raumgebundene QA-Betreibersitzungen gesperrt.", code: "QA_RAUM_VERWEIGERT" },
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
  if (frischPflicht && !frisch(s)) {
    return {
      fehler: antwort(
        { fehler: "Diese Aktion erfordert eine frische Anmeldung (< 20 Minuten).", code: "SITZUNG_NICHT_FRISCH", neuAnmelden: true },
        401,
      ),
    };
  }
  return { sitzung: s, k: kennungPerson(s) };
}

async function zaehleQuarantaeneVorgaenge(store, jetztMs) {
  let offeneVorgaenge = 0;
  let ueberfaelligeBereinigungen = 0;
  let inhaltsleereNachweise = 0;
  const res = await store.list({ prefix: SCHLUESSEL_PRAEFIX });
  const blobs = res && Array.isArray(res.blobs) ? res.blobs : [];
  for (const b of blobs) {
    if (!b || typeof b.key !== "string" || !b.key.startsWith(SCHLUESSEL_PRAEFIX)) continue;
    const r = await store.get(b.key, { type: "json" });
    if (!r || typeof r !== "object" || Array.isArray(r)) continue;
    const hatBytes = r.bytes !== null && r.bytes !== undefined;
    if (HAELT_INHALT.includes(r.zustand)) {
      offeneVorgaenge += 1;
      const ablauf = typeof r.ablauf === "number" && Number.isFinite(r.ablauf) ? r.ablauf : NaN;
      const effektivAblauf = (typeof r.angelegt === "number" && Number.isFinite(r.angelegt) && Number.isFinite(ablauf))
        ? Math.min(ablauf, r.angelegt + UPLOAD_GRENZEN.originalFristMaxMs)
        : ablauf;
      if (hatBytes && (!Number.isFinite(effektivAblauf) || jetztMs > effektivAblauf)) {
        ueberfaelligeBereinigungen += 1;
      }
    } else if (r.zustand === "verworfen") {
      if (hatBytes) ueberfaelligeBereinigungen += 1;
      else inhaltsleereNachweise += 1;
    }
  }
  return Object.freeze({
    offeneVorgaenge,
    ueberfaelligeBereinigungen,
    inhaltsleereNachweise,
  });
}

function aufloesenMandantHash(rumpf) {
  if (typeof rumpf.mandantId !== "string" || !rumpf.mandantId.trim()) return null;
  const mId = rumpf.mandantId.trim();
  if (rumpf.bestand === undefined || rumpf.bestand === null) {
    return MANDANT_HASH_MUSTER.test(mId) ? mId : null;
  }
  if (typeof rumpf.bestand !== "string" || !rumpf.bestand.trim()) return null;
  return mandantHash24(rumpf.bestand.trim(), mId);
}

/**
 * Kern-Handler (exportiert für deterministische Prüfungen mit injizierten Abhängigkeiten).
 * @param {Request} req
 * @param {{
 *   store?: any,
 *   faktorPruefFn?: Function,
 *   sidecarGesundFn?: Function,
 *   clamavDbDir?: string,
 *   jetztMs?: number,
 * }} [optionen]
 */
export async function betreiberDokBehandeln(req, optionen = {}) {
  const url = new URL(req.url);
  const pfad = url.pathname;
  const istStatus = pfad === STATUS_PFAD;
  const istNotschalter = pfad === NOTSCHALTER_PFAD;
  if (!istStatus && !istNotschalter) return antwort({ fehler: "Gibt es nicht." }, 404);

  if (istStatus && req.method !== "GET") {
    return antwort({ fehler: "Methode nicht erlaubt." }, 405, { allow: "GET" });
  }
  if (istNotschalter && req.method !== "POST") {
    return antwort({ fehler: "Methode nicht erlaubt." }, 405, { allow: "POST" });
  }
  if (istNotschalter && !herkunftErlaubt(req)) {
    return antwort({ fehler: "Diese Anfrage kommt nicht von der Anwendung." }, 403);
  }

  const store = optionen.store || getStore({ name: "centric", consistency: "strong" });
  const auth = await betreiberPruefen(req, store, { frischPflicht: istNotschalter });
  if (auth.fehler) return auth.fehler;
  const { sitzung: s, k } = auth;

  if (istStatus) {
    const bz = await bremse("lesen", k);
    if (!bz.frei) return zuVielAntwort(bz.wartet);
    const jetztMs = Number.isFinite(optionen.jetztMs) ? optionen.jetztMs : Date.now();
    const env = process.env;
    const schalter = {
      CENTRIC_ALTPLAN_UPLOAD_LOKAL: istAltplanUploadLokalAktiv(),
      CENTRIC_DOK_FAIL_CLOSED_SCANNER: istFailClosedOhneScannerAktiv(env),
      CENTRIC_DOK_ERZWINGE_DSFA: istErzwingeDsfaLokalAktiv(env),
      CENTRIC_DOK_DSFA_FREIGABE: istDokDsfaFreigabeAktiv(env),
      ALTPLAN_UPLOAD_AN: altplanUploadFreigegeben(),
    };
    const konfig = leseSidecarKonfig(env);
    let sidecars;
    try {
      const probeFn = typeof optionen.sidecarGesundFn === "function"
        ? optionen.sidecarGesundFn
        : () => pruefeSidecarGesundheit({ konfig, fristMs: SIDECAR_PROBE_FRIST_MS });
      const gesund = await probeFn();
      sidecars = {
        ocrKonfiguriert: konfig.ocrKonfiguriert === true,
        clamavKonfiguriert: konfig.clamavKonfiguriert === true,
        ocrErreichbar: Boolean(gesund && gesund.ocr && gesund.ocr.erreichbar === true),
        clamavErreichbar: Boolean(gesund && gesund.clamav && gesund.clamav.erreichbar === true),
        ocrCode: gesund && gesund.ocr && typeof gesund.ocr.code === "string" ? gesund.ocr.code : null,
        clamavCode: gesund && gesund.clamav && typeof gesund.clamav.code === "string" ? gesund.clamav.code : null,
        uploadBereit: Boolean(gesund && gesund.uploadBereit === true),
        auswertungBereit: Boolean(gesund && gesund.auswertungBereit === true),
      };
    } catch {
      sidecars = {
        ocrKonfiguriert: konfig.ocrKonfiguriert === true,
        clamavKonfiguriert: konfig.clamavKonfiguriert === true,
        ocrErreichbar: false,
        clamavErreichbar: false,
        ocrCode: "SIDECAR_FEHLER",
        clamavCode: "SIDECAR_FEHLER",
        uploadBereit: false,
        auswertungBereit: false,
      };
    }

    const signatur = await pruefeClamAvSignaturFrische({
      dbDir: optionen.clamavDbDir,
      jetztMs,
    });

    let globalNot;
    let betriebListe;
    let betriebNotListe;
    let quarantaene;
    let fehlerZaehler;
    try {
      [globalNot, betriebListe, betriebNotListe, quarantaene, fehlerZaehler] = await Promise.all([
        leseGlobalNotschalter(store),
        listeBetriebEinstellungen(store),
        listeBetriebNotschalter(store),
        zaehleQuarantaeneVorgaenge(store, jetztMs),
        leseFehlerZaehler(store),
      ]);
    } catch {
      return antwort({ ok: false, fehler: "Dokumentenverarbeitungs-Status derzeit nicht verfügbar.", code: "SPEICHER_FEHLER" }, 503);
    }

    const schalterAn = schalter.ALTPLAN_UPLOAD_AN || schalter.CENTRIC_ALTPLAN_UPLOAD_LOKAL;
    const lokalModus = schalter.CENTRIC_ALTPLAN_UPLOAD_LOKAL;
    const bekanntMandanten = new Set([
      ...betriebListe.map((x) => x.mandantHash),
      ...betriebNotListe.map((x) => x.mandantHash),
    ]);
    const betriebMap = new Map(betriebListe.map((x) => [x.mandantHash, x]));
    const notMap = new Map(betriebNotListe.map((x) => [x.mandantHash, x]));
    const betriebe = [...bekanntMandanten].sort().map((mHash) => {
      const einst = betriebMap.get(mHash) || {
        aktiviert: true,
        automatisch: true,
        geaendertAm: null,
        revision: 0,
      };
      const not = notMap.get(mHash) || { gesperrt: false, geaendertAm: null, grund: null };
      const eff = ermittleEffektivenDokStatus({
        betriebAktiviert: einst.aktiviert,
        globalNotschalter: globalNot.gesperrt,
        betriebNotschalter: not.gesperrt,
        kiNotschalter: false,
        schalterAn,
        lokalModus,
        dsfaFreigabe: schalter.CENTRIC_DOK_DSFA_FREIGABE,
        erzwingeDsfaLokal: schalter.CENTRIC_DOK_ERZWINGE_DSFA,
        failClosedOhneScanner: schalter.CENTRIC_DOK_FAIL_CLOSED_SCANNER,
        clamavAktiv: sidecars.clamavErreichbar,
        signaturStatus: signatur.signaturStatus,
      });
      return {
        mandantHash: mHash,
        betriebAktiviert: einst.aktiviert,
        automatisch: einst.automatisch,
        betriebNotschalter: not.gesperrt,
        effektivAktiv: eff.effektivAktiv,
        sperrgruende: eff.sperrgruende,
        geaendertAm: einst.geaendertAm,
        revision: einst.revision,
      };
    });

    const globalEff = ermittleEffektivenDokStatus({
      betriebAktiviert: true,
      globalNotschalter: globalNot.gesperrt,
      betriebNotschalter: false,
      kiNotschalter: false,
      schalterAn,
      lokalModus,
      dsfaFreigabe: schalter.CENTRIC_DOK_DSFA_FREIGABE,
      erzwingeDsfaLokal: schalter.CENTRIC_DOK_ERZWINGE_DSFA,
      failClosedOhneScanner: schalter.CENTRIC_DOK_FAIL_CLOSED_SCANNER,
      clamavAktiv: sidecars.clamavErreichbar,
      signaturStatus: signatur.signaturStatus,
    });
    const globalerStatus = !schalterAn
      ? "inaktiv"
      : (globalNot.gesperrt || (schalter.CENTRIC_DOK_FAIL_CLOSED_SCANNER && signatur.signaturStatus === "abgelaufen")
        ? "gesperrt"
        : (globalEff.effektivAktiv && sidecars.clamavErreichbar && sidecars.ocrErreichbar ? "bereit" : "degradiert"));

    return antwort({
      ok: true,
      globalerStatus,
      varianteC: true,
      schalter,
      sidecars,
      signatur,
      sperrgruende: globalEff.sperrgruende,
      notschalter: {
        global: globalNot,
        betriebe: betriebNotListe.map((x) => ({
          mandantHash: x.mandantHash,
          gesperrt: x.gesperrt,
          geaendertAm: x.geaendertAm,
          grund: x.grund,
        })),
      },
      betriebe,
      quarantaene,
      fehlerZaehler: fehlerZaehler.zaehler,
      fehlerAktualisiertAm: fehlerZaehler.aktualisiertAm,
    });
  }

  /* POST /api/betreiber/dokumentenverarbeitung/notschalter */
  const bz = await bremse("schreiben", k);
  if (!bz.frei) return zuVielAntwort(bz.wartet);

  let rumpf;
  try {
    rumpf = await req.json();
  } catch {
    return antwort({ fehler: "Ungültiges JSON im Anfragekörper.", code: "UPLOAD_EINGABE" }, 400);
  }
  if (!rumpf || typeof rumpf !== "object" || Array.isArray(rumpf)) {
    return antwort({ fehler: "Anfragekörper muss ein JSON-Objekt sein.", code: "UPLOAD_EINGABE" }, 400);
  }
  const proto = Object.getPrototypeOf(rumpf);
  if ((proto !== Object.prototype && proto !== null)
    || Object.getOwnPropertyNames(rumpf).some((feld) => !ERLAUBTE_NOTSCHALTER_FELDER.has(feld))) {
    return antwort({ fehler: "Unzulässige Felder im Anfragekörper.", code: "UPLOAD_EINGABE" }, 400);
  }

  const hatGlobal = Object.hasOwn(rumpf, "globalGesperrt");
  const hatMandant = Object.hasOwn(rumpf, "mandantId");
  if (hatGlobal === hatMandant) {
    return antwort(
      { fehler: "Entweder globalGesperrt oder mandantId mit gesperrt angeben.", code: "UPLOAD_EINGABE" },
      400,
    );
  }
  if (hatGlobal && typeof rumpf.globalGesperrt !== "boolean") {
    return antwort({ fehler: "globalGesperrt muss boolean sein.", code: "UPLOAD_EINGABE" }, 400);
  }
  if (hatMandant && typeof rumpf.gesperrt !== "boolean") {
    return antwort({ fehler: "gesperrt muss boolean sein.", code: "UPLOAD_EINGABE" }, 400);
  }
  if (Object.hasOwn(rumpf, "grund") && rumpf.grund !== null && rumpf.grund !== undefined
    && (typeof rumpf.grund !== "string" || rumpf.grund.length > 300)) {
    return antwort({ fehler: "grund muss ein Text mit höchstens 300 Zeichen sein.", code: "UPLOAD_EINGABE" }, 400);
  }

  let zielMandantHash = null;
  if (hatMandant) {
    zielMandantHash = aufloesenMandantHash(rumpf);
    if (!zielMandantHash) {
      return antwort({ fehler: "Ungültige mandantId (erwartet 24-Hex-Hash oder mandantId + bestand).", code: "UPLOAD_EINGABE" }, 400);
    }
  }

  const pruefer = typeof optionen.faktorPruefFn === "function" ? optionen.faktorPruefFn : betreiberFaktorFrisch;
  const faktor = await pruefer({ store, k, sitzung: s, code: rumpf.code ?? rumpf.zweifaktor });
  if (faktor && faktor.antwort) {
    await protokoll("zweifaktor", k, "abgewiesen", "dok:notschalter").catch(() => {});
    return faktor.antwort;
  }
  if (!faktor || faktor.aktiv !== true) {
    await protokoll("zweifaktor", k, "abgewiesen", "dok:notschalter:kein-faktor").catch(() => {});
    return antwort(
      {
        fehler: "Diese Aktion erfordert einen eingerichteten zweiten Faktor und einen frischen Code aus der App.",
        zweifaktor: "einrichten",
      },
      403,
    );
  }

  const grund = bereinigeDokGrund(rumpf.grund);
  const akteur = akteurKennung(s);
  const jetztIso = Number.isFinite(optionen.jetztMs)
    ? new Date(optionen.jetztMs).toISOString()
    : new Date().toISOString();

  try {
    if (hatGlobal) {
      const ergebnis = await schreibeGlobalNotschalter(store, {
        gesperrt: rumpf.globalGesperrt,
        geaendertDurch: akteur,
        grund,
        jetztIso,
      });
      await protokoll("schreiben", k, "ok", `dok:notschalter:global:${ergebnis.gesperrt ? "gesperrt" : "frei"}`).catch(() => {});
      return antwort({ ok: true, bereich: "global", ...ergebnis });
    }
    const ergebnis = await schreibeBetriebNotschalter(store, zielMandantHash, {
      gesperrt: rumpf.gesperrt,
      geaendertDurch: akteur,
      grund,
      jetztIso,
    });
    const einst = await leseBetriebEinstellung(store, zielMandantHash);
    await protokoll("schreiben", k, "ok", `dok:notschalter:betrieb:${ergebnis.gesperrt ? "gesperrt" : "frei"}`).catch(() => {});
    return antwort({
      ok: true,
      bereich: "betrieb",
      ...ergebnis,
      betriebAktiviert: einst.aktiviert,
    });
  } catch {
    return antwort({ ok: false, fehler: "Notschalter konnte nicht gespeichert werden.", code: "SPEICHER_FEHLER" }, 503);
  }
}

export default async (req) => betreiberDokBehandeln(req);

export const config = {
  path: ["/api/betreiber/dokumentenverarbeitung", "/api/betreiber/dokumentenverarbeitung/notschalter"],
  lesegrenze: true,
  rumpfMax: 16 * 1024,
};
