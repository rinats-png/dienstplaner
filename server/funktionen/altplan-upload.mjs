/* ==========================================================================
   ALTPLAN-UPLOAD (F7B, WP-I27 / W-P0A-F7B) — FAIL-CLOSED HTTP-ROUTEN

     GET    /api/altplan-upload/status   Authentifiziert (org.edit / plan.edit.all),
                                         mandantenisoliert; liefert nur Booleans und
                                         feste Statuscodes (keine Pfade, Secrets, Fremddaten).
     POST   /api/altplan-upload/betrieb-einstellung
                                         Nur Rolle `leitung` (kein `planer`/Demo/Support/
                                         Betreiber/BR/MA), CSRF-Schutz, Rate-Limit;
                                         persistiert die dauerhafte betriebliche Entscheidung
                                         nach Variante C (`aktiviert`, optional `grund`).
     POST   /api/altplan-upload          Schalter-Gate (Vorgabe AUS → 404), Rolle,
                                         Herkunft, Rate-Limit, 503 ohne Scanner/DSFA,
                                         strikte Content-Length / Magic-Bytes / PDF-Aktiv-Sperre
                                         über upload/dienst.mjs (0 Ausführung ohne Tore).
     GET    /api/altplan-upload/:id      Nur eigene Mandanten-Quarantäne-ID (sonst 404),
                                         nur Metadaten, niemals Dateibytes.
     DELETE /api/altplan-upload/:id      Sicheres Verwerfen (Bytes sofort null, sonst 404).
     POST   /api/altplan-upload/:id/freigeben
                                         Explizite Freigabe `geprueft` → `freigegeben`
                                         (fail-closed 404/405/403/401/409/503; nur Metadaten).
     POST   /api/altplan-upload/:id/uebernommen
                                         Bestätigte Übernahme `freigegeben` → `verworfen`
                                         (`grund: "uebernommen"`, Bytes sofort null; nur Metadaten).

   Keine Aufhebung externer Tore:
   - ALTPLAN_UPLOAD_AN (`CENTRIC_ALTPLAN_UPLOAD_AN`) wird dynamisch gegen
     `server/lib/betreiber-freigaben.mjs` geprüft (Vorgabe AUS `false`, 404 außer `/status`);
     der Dev-/Test-Opt-in `CENTRIC_ALTPLAN_UPLOAD_LOKAL=true` öffnet weiterhin nur den lokalen
     0-€-Verarbeitungsweg ohne externe Anbieter (vgl. `RECHTEMATRIX.md`).
   - Schadsoftware-Scanner-Adapter ist standardmäßig `nicht_verbunden`.
   - DSFA (E-26) liest `CENTRIC_DOK_DSFA_FREIGABE` (Vorgabe `false`, `freigabepflichtig` in
     `RELEASE-SCHALTER.json`); `ocrAdapter`/`lokalAdapter` bleiben fest `dsfaFreigabe: false`
     (erst gemeinsam mit `ocrFn`/`be02` bzw. `ocrEngine`/`netzwerkIsoliert`/`klarnamenGate` öffnen).
   - OCR-/Vision-Pipeline bleibt `nicht_verbunden` und hart an BE-02 + Klarnamen-Gate gebunden.
   - Kein Test-Adapter und keine Test-Attrappe werden hier importiert oder verdrahtet.
   - Quarantäne-Persistenz läuft über `ablage.mjs` (`f7b:<mandant>:<objekt>`, fail-closed ohne RAM-Rückfall).
   ========================================================================== */
import { AsyncLocalStorage } from "node:async_hooks";
import { createHash } from "node:crypto";
import { getStore } from "../lib/ablage.mjs";
import { bremse, kennungPerson, herkunftErlaubt, zuVielAntwort, protokoll } from "../lib/schutz.mjs";
import { bestandLesen, voruebergehend } from "../lib/bestand.mjs";
import { arbeitssitzungLesen } from "../lib/arbeitssitzung.mjs";
import { sitzungsRaumTor } from "../lib/loeschbuch.mjs";
import { wirksameRolle, sitzungsRolleBekannt, eigenerMandant, darf } from "../lib/rechte.mjs";
import { rollenSitzungOhneFaktor } from "../lib/betreiber-zweifaktor.mjs";
import { sitzungBeenden, merkmalAus } from "../lib/sitzungen.mjs";
import { kiNotschalterGreift } from "../lib/schalter.mjs";
import { istFreigegeben } from "../lib/betreiber-freigaben.mjs";
import { AltplanMappingsFehler, altplanMappingsFuerScope, mappingAufloesen } from "../lib/import/altplan-mappings-store.mjs";
import { schichtUebernehmen } from "../lib/import/schichtuebernahme.mjs";
import { legendeAusTabelle } from "../lib/intelligence/funktionen/altplan-tabelle.mjs";
import { erzeugeUploadDienst, UPLOAD_ROLLEN, UploadFehler } from "../lib/intelligence/upload/dienst.mjs";
import {
  UPLOAD_GRENZEN,
  DATEITYPEN,
  ERWEITERTE_BILDTYPEN,
  DATEIFORMAT_MATRIX,
} from "../lib/intelligence/upload/grenzen.mjs";
import {
  UPLOAD_HINWEIS_VARIANTE_D,
  ermittleEffektivenDokStatus,
  fehlerZaehlen,
  leseBetriebEinstellung,
  leseBetriebNotschalter,
  leseGlobalNotschalter,
  mandantHash24,
  pruefeClamAvSignaturFrische,
  schreibeBetriebEinstellung,
} from "../lib/dok-freigabe.mjs";
import {
  erzeugeStandardMalwareScannerAdapter,
  istMalwareScannerBereit,
  erzeugeOcrPipelineAdapter,
  EXTERN_GATES_F7B,
} from "../lib/intelligence/upload/adapter.mjs";
import {
  erzeugeLokalenVerarbeitungsAdapter,
  erzeugeLokalenMalwarePruefer,
  pruefeLokaleTabelle,
  verarbeiteAltplanDokumentLokal,
  LOKAL_DATEITYPEN,
  PRUEFART_LOKAL_STRUKTUR,
  SIDECAR_KONFIG_ENV,
  SIDECAR_CODES,
  SIDECAR_RUECKFALL_HINWEIS,
  leseSidecarKonfig,
  erzeugeSidecarAdapterHook,
  extrahiereLokalDokument,
  erkenneTabellenStruktur,
  zuordnenDienstplanEntwurf,
  pruefeAltplanPlausibilitaet,
  LokaleVerarbeitungFehler,
} from "../lib/intelligence/lokal-dokument/pipeline.mjs";
import { pruefeSidecarGesundheit } from "../lib/intelligence/lokal-dokument/sidecar.mjs";
import { neutralisiereFormel } from "../lib/intelligence/lokal-dokument/tabellen.mjs";
import { SCHLUESSEL_PRAEFIX } from "../lib/intelligence/quarantaene/speicher.mjs";
import { HAELT_INHALT } from "../lib/intelligence/quarantaene/zustand.mjs";

/** Kanonischer Schlüssel und Umgebungsvariable der Sperre 11 in `betreiber-freigaben.mjs`. */
export const ALTPLAN_UPLOAD_AN_KEY = "ALTPLAN_UPLOAD_AN";
export const ALTPLAN_UPLOAD_AN_ENV = "CENTRIC_ALTPLAN_UPLOAD_AN";
/** Dynamische Laufzeitprüfung für das externe Upload-Tor (`11. ALTPLAN_UPLOAD_AN`). Vorgabe AUS (404), Not-Aus → `false`. */
export const altplanUploadFreigegeben = () => istFreigegeben(ALTPLAN_UPLOAD_AN_KEY) === true;
/** Start-/Default-Abbild für das externe Upload-Tor (fail-closed `false` ohne aktive Freigabe); Laufzeitpfade nutzen `altplanUploadFreigegeben()`. */
export const ALTPLAN_UPLOAD_AN = altplanUploadFreigegeben();

/** Expliziter Laufzeitschalter für die lokale 0-€-Verarbeitung (ohne externen KI-Anbieter). */
export const LOKAL_MODUS_SCHALTER = "CENTRIC_ALTPLAN_UPLOAD_LOKAL";
export const istAltplanUploadLokalAktiv = () => process.env.CENTRIC_ALTPLAN_UPLOAD_LOKAL === "true";

/** Explizite Fail-Closed-Laufzeitschalter für den `dok-lokal`-Betrieb (Vorgabe: false; nur exakt "true"). */
export const DOK_FAIL_CLOSED_SCANNER_SCHALTER = "CENTRIC_DOK_FAIL_CLOSED_SCANNER";
export const DOK_ERZWINGE_DSFA_SCHALTER = "CENTRIC_DOK_ERZWINGE_DSFA";
export const DOK_DSFA_FREIGABE_SCHALTER = "CENTRIC_DOK_DSFA_FREIGABE";
export const istFailClosedOhneScannerAktiv = (env = process.env) =>
  Boolean(env && env.CENTRIC_DOK_FAIL_CLOSED_SCANNER === "true");
export const istErzwingeDsfaLokalAktiv = (env = process.env) =>
  Boolean(env && env.CENTRIC_DOK_ERZWINGE_DSFA === "true");
export const istDokDsfaFreigabeAktiv = (env = process.env) =>
  Boolean(env && env.CENTRIC_DOK_DSFA_FREIGABE === "true");

/** Transparenter Vorbehaltshinweis im lokalen Vorschaumodus ohne technisch hinterlegte DSFA-Freigabe (O-5). */
export const DSFA_LOKAL_VORBEHALT_HINWEIS =
  "Lokaler Vorschaumodus ohne hinterlegte DSFA-Freigabe (E-26): Produktiveinsatz mit Echtdaten erfordert eine unterzeichnete DSFA.";

const BASIS_PFAD = "/api/altplan-upload";
const STATUS_PFAD = "/api/altplan-upload/status";
const BETRIEB_EINSTELLUNG_PFAD = "/api/altplan-upload/betrieb-einstellung";
const OBJEKT_PFAD_MUSTER = /^\/api\/altplan-upload\/([^/]+)$/;
const AKTION_PFAD_MUSTER = /^\/api\/altplan-upload\/([^/]+)\/(freigeben|uebernommen)$/;
const OBJEKT_ID_MUSTER = /^[A-Za-z0-9_-]{16,64}$/;
const ERLAUBTE_BETRIEB_FELDER = new Set(["aktiviert", "grund"]);
const ERLAUBTE_UEBERNAHME_FELDER = new Set(["entwurfSpeichern", "bestaetigung", "vorgang", "momentaufnahme", "planRevision"]);

const ANTWORT_KOEPFE = Object.freeze({
  "content-type": "application/json; charset=utf-8",
  "cache-control": "no-store",
  "x-content-type-options": "nosniff",
});

const antwort = (daten, status = 200, extra = {}) =>
  new Response(JSON.stringify(daten), { status, headers: { ...ANTWORT_KOEPFE, ...extra } });

const NICHT_GEFUNDEN = (code = "UPLOAD_NICHT_GEFUNDEN") =>
  antwort({ fehler: "Gibt es nicht.", code }, 404);

const AUS = () => antwort({ fehler: "Gibt es nicht.", code: "UPLOAD_AUS" }, 404);

const rolleErlaubt = (rolle) =>
  UPLOAD_ROLLEN.includes(rolle) && (darf(rolle, "org.edit") || darf(rolle, "plan.edit.all"));

function mimeAusHeader(req, lokalAktiv = false) {
  const roh = req.headers.get("content-type");
  if (typeof roh !== "string" || !roh.trim()) return "";
  const basisRoh = roh.split(";")[0].trim().toLowerCase();
  const basis = lokalAktiv && basisRoh === "image/heif" ? "image/heic" : basisRoh;
  const erlaubt = lokalAktiv ? LOKAL_DATEITYPEN : DATEITYPEN;
  if (Object.hasOwn(erlaubt, basis)) return basis;
  if (lokalAktiv && Object.hasOwn(ERWEITERTE_BILDTYPEN, basis)) return basis;
  return "";
}

function contentLengthPruefen(req, bytesMax) {
  const roh = req.headers.get("content-length");
  if (roh === null) return { ok: true, erwartet: null };
  const sauber = roh.trim();
  if (!/^[0-9]+$/.test(sauber)) return { ok: false, status: 400, code: "UPLOAD_EINGABE" };
  const wert = Number(sauber);
  if (!Number.isSafeInteger(wert) || wert < 1) return { ok: false, status: 400, code: "UPLOAD_GROESSE" };
  if (wert > bytesMax) return { ok: false, status: 413, code: "UPLOAD_GROESSE" };
  return { ok: true, erwartet: wert };
}

function uploadFehlerAntwort(e, lokalModus = false) {
  const c = e instanceof UploadFehler || (e && typeof e.code === "string") ? e.code : "UPLOAD_INTERN";
  switch (c) {
    case "UPLOAD_AUS": return AUS();
    case "UPLOAD_ROLLE": return antwort({ fehler: "Keine Berechtigung.", code: c }, 403);
    case "UPLOAD_EINGABE": return antwort({ fehler: "Ungültige Eingabe.", code: c }, 400);
    case "UPLOAD_GROESSE": return antwort({ fehler: "Datei ist zu groß oder leer.", code: c }, 413);
    case "UPLOAD_TYP": return antwort({ fehler: "Dateityp wird nicht unterstützt.", code: c }, 415);
    case "UPLOAD_FORMAT_NICHT_DEKODIERBAR":
      return antwort({
        fehler: "Bildformat erkannt, aber lokal nicht dekodierbar. Bitte als PNG, JPEG oder PDF hochladen.",
        code: c,
        formatMatrix: DATEIFORMAT_MATRIX,
      }, 415);
    case "UPLOAD_AKTIV":
      return antwort(
        lokalModus
          ? { fehler: "Aktive PDF-Inhalte sind gesperrt.", code: c, pruefart: PRUEFART_LOKAL_STRUKTUR, clamavAktiv: false }
          : { fehler: "Aktive PDF-Inhalte sind gesperrt.", code: c },
        422,
      );
    case "UPLOAD_SEITEN": return antwort({ fehler: "PDF-Seitengrenze überschritten oder ungültig.", code: c }, 422);
    case "UPLOAD_METADATEN": return antwort({ fehler: "Bild-Metadaten konnten nicht bereinigt werden.", code: c }, 422);
    case "UPLOAD_LIMIT": return antwort({ fehler: "Upload-Limit erreicht.", code: c }, 429);
    case "UPLOAD_NICHT_GEFUNDEN": return NICHT_GEFUNDEN(c);
    case "UPLOAD_ZUSTAND": return antwort({ fehler: "Übergang im aktuellen Zustand nicht erlaubt.", code: c }, 409);
    case "SCANNER_NICHT_KONFIGURIERT":
    case "SCHWAERZUNG_NICHT_KONFIGURIERT":
    case "UPLOAD_AUDIT":
      return antwort({ fehler: "Upload ist derzeit nicht verfügbar.", code: c }, 503);
    default:
      return antwort({ fehler: "Upload nicht möglich.", code: "UPLOAD_INTERN" }, 500);
  }
}

const standardAudit = async (ereignis) => {
  const art = typeof ereignis.art === "string" ? ereignis.art : "f7b.ereignis";
  const zusatz = [ereignis.zustand, ereignis.typ, ereignis.code, ereignis.anlass]
    .filter((x) => typeof x === "string" && x.length > 0)
    .join(" ");
  await protokoll("info", String(ereignis.betrieb || "unbekannt"), art, zusatz || "ok");
};

const standardStore = () => getStore({ name: "centric", consistency: "strong" });

const BYTES_MARKER = "__f7bBytes";
const BASE64_MUSTER = /^[A-Za-z0-9+/]*={0,2}$/;

function kodierenQuarantaene(objekt) {
  if (objekt === null) return null;
  if (!objekt || typeof objekt !== "object" || Array.isArray(objekt)) {
    throw new Error("QUARANTAENE_EINTRAG_UNGUELTIG");
  }
  const kopie = { ...objekt };
  if (kopie.bytes instanceof Uint8Array) {
    kopie.bytes = { [BYTES_MARKER]: "base64", wert: Buffer.from(kopie.bytes).toString("base64") };
  } else if (kopie.bytes === null || kopie.bytes === undefined) {
    kopie.bytes = null;
  } else {
    throw new Error("QUARANTAENE_BYTES_UNGUELTIG");
  }
  return kopie;
}

function dekodierenQuarantaene(objekt) {
  if (objekt === null || objekt === undefined) return null;
  if (typeof objekt !== "object" || Array.isArray(objekt)) return null;
  const kopie = { ...objekt };
  if (kopie.bytes === null || kopie.bytes === undefined) {
    kopie.bytes = null;
  } else if (
    typeof kopie.bytes === "object"
    && !Array.isArray(kopie.bytes)
    && kopie.bytes[BYTES_MARKER] === "base64"
    && typeof kopie.bytes.wert === "string"
    && kopie.bytes.wert.length % 4 === 0
    && BASE64_MUSTER.test(kopie.bytes.wert)
  ) {
    kopie.bytes = Buffer.from(kopie.bytes.wert, "base64");
  } else {
    kopie.bytes = null;
  }
  return kopie;
}

function holeQuarantaeneStore(storeHolen) {
  const st = storeHolen();
  if (!st || typeof st.get !== "function" || typeof st.setJSON !== "function"
    || typeof st.delete !== "function" || typeof st.list !== "function") {
    throw new Error("QUARANTAENE_SPEICHER_NICHT_VERFUEGBAR");
  }
  return st;
}

/** Persistenter Quarantäne-Speicher über `ablage.mjs` (fail-closed, keine RAM-Attrappe). */
function erzeugeAblageQuarantaeneSpeicher(storeHolen) {
  const pruefeSchluessel = (k) => {
    if (typeof k !== "string" || !k.startsWith(SCHLUESSEL_PRAEFIX)) {
      throw new Error("QUARANTAENE_SCHLUESSEL_UNGUELTIG");
    }
  };
  return {
    async lesen(k) {
      pruefeSchluessel(k);
      const st = holeQuarantaeneStore(storeHolen);
      return dekodierenQuarantaene(await st.get(k, { type: "json" }));
    },
    async schreiben(k, o) {
      pruefeSchluessel(k);
      const st = holeQuarantaeneStore(storeHolen);
      await st.setJSON(k, kodierenQuarantaene(o));
    },
    async loeschen(k) {
      pruefeSchluessel(k);
      const st = holeQuarantaeneStore(storeHolen);
      await st.delete(k);
    },
    async schluessel(praefix) {
      if (typeof praefix !== "string" || !praefix.startsWith(SCHLUESSEL_PRAEFIX)) {
        throw new Error("QUARANTAENE_PRAEFIX_UNGUELTIG");
      }
      const st = holeQuarantaeneStore(storeHolen);
      const res = await st.list({ prefix: praefix });
      const blobs = res && Array.isArray(res.blobs) ? res.blobs : [];
      return blobs.map((b) => (b && typeof b.key === "string" ? b.key : ""))
        .filter((k) => k.startsWith(praefix));
    },
  };
}

const SIDECAR_SONDE_FRIST_MS = 500;
const QUARANTAENE_AUFRAEUM_INTERVALL_MS = 15 * 60_000;
const QUARANTAENE_AUFRAEUM_INTERVALL_MAX_MS = 86_400_000;
const OCR_SEITENLIMIT_HINWEIS =
  "PDF überschreitet das lokale OCR-Seitenlimit (20 Seiten) — OCR-Sidecar wurde übersprungen.";
const OCR_METADATEN_HINWEIS =
  "Bild-Metadaten konnten nicht bereinigt werden — OCR-Sidecar wurde aus Sicherheitsgründen übersprungen.";
const ERLAUBTE_SIDECAR_CODES = new Set(Object.values(SIDECAR_CODES));

const sidecarCodeSauber = (code) =>
  (typeof code === "string" && ERLAUBTE_SIDECAR_CODES.has(code) ? code : null);

function revalidiereSidecarKonfig(konfig) {
  if (!konfig || typeof konfig !== "object" || Array.isArray(konfig)) {
    return leseSidecarKonfig({});
  }
  const env = {};
  if (konfig.clamavHost !== null && konfig.clamavHost !== undefined && String(konfig.clamavHost).trim()) {
    env[SIDECAR_KONFIG_ENV.clamavHost] = String(konfig.clamavHost);
  }
  if (konfig.clamavPort !== null && konfig.clamavPort !== undefined && String(konfig.clamavPort).trim()) {
    env[SIDECAR_KONFIG_ENV.clamavPort] = String(konfig.clamavPort);
  }
  if (konfig.ocrUrl !== null && konfig.ocrUrl !== undefined && String(konfig.ocrUrl).trim()) {
    env[SIDECAR_KONFIG_ENV.ocrUrl] = String(konfig.ocrUrl);
  }
  const validiert = leseSidecarKonfig(env);
  const clamavFehler = validiert.clamavFehler || (!validiert.clamavKonfiguriert && konfig.clamavFehler === true);
  const ocrFehler = validiert.ocrFehler || (!validiert.ocrKonfiguriert && konfig.ocrFehler === true);
  if (clamavFehler === validiert.clamavFehler && ocrFehler === validiert.ocrFehler) return validiert;
  return Object.freeze({
    ...validiert,
    clamavFehler,
    ocrFehler,
  });
}

/**
 * Erzeugt eine rein lesende Standard-Statussonde für die konfigurierten Sidecars.
 * Nutzt `pruefeSidecarGesundheit` aus `sidecar.mjs` als einzige Implementierung.
 * Liefert ausschließlich Booleans, feste Codes (`SIDECAR_CODES`) und den festen
 * Rückfallhinweis — keine Host-Pfade, keine Binärversionen, keine Secrets.
 */
function erzeugeSidecarStatusProbe(konfig, fristMs = SIDECAR_SONDE_FRIST_MS) {
  const k = konfig || leseSidecarKonfig({});
  return async function sidecarStatusSonde() {
    const gesund = await pruefeSidecarGesundheit({ konfig: k, fristMs });
    const clamCode = gesund.clamav.code;
    const ocrCode = k.ocrKonfiguriert && !k.ocrHealthUrl
      ? SIDECAR_CODES.UNGUELTIGES_ZIEL
      : gesund.ocr.code;
    const fehlend = [...new Set([clamCode, ocrCode].filter(Boolean))];
    return Object.freeze({
      uploadBereit: gesund.uploadBereit,
      auswertungBereit: gesund.auswertungBereit,
      fehlend: Object.freeze(fehlend),
      meldungen: Object.freeze(fehlend.length > 0 ? [SIDECAR_RUECKFALL_HINWEIS] : []),
      clamavErreichbar: gesund.clamav.erreichbar,
      ocrErreichbar: gesund.ocr.erreichbar,
      clamavCode: clamCode,
      ocrCode,
    });
  };
}

function sidecarStatusSicherLesen(sidecarAdapter) {
  if (!sidecarAdapter || typeof sidecarAdapter.pruefeStatus !== "function") return null;
  try {
    const st = sidecarAdapter.pruefeStatus();
    return st && typeof st === "object" && !Array.isArray(st) ? st : null;
  } catch {
    return null;
  }
}

/** Passt `sidecarAdapter.pruefeDokument()` strikt an den `scan.mjs`-Vertrag an. */
function erzeugeSidecarScannerAdapter(sidecarAdapter, scanKontext) {
  const statusLesen = () => sidecarStatusSicherLesen(sidecarAdapter) || Object.freeze({
    zustand: "bereit",
    pruefart: PRUEFART_LOKAL_STRUKTUR,
    clamavAktiv: false,
    hinweis: SIDECAR_RUECKFALL_HINWEIS,
  });

  async function pruefe(bytes, opts = {}) {
    if (!(bytes instanceof Uint8Array) || bytes.length < 1) {
      throw new Error("SCAN_EINGABE_UNGUELTIG");
    }
    const kontext = scanKontext.getStore();
    const mime = kontext && typeof kontext.mime === "string" ? kontext.mime : "";
    if (!mime) throw new Error("SCAN_EINGABE_UNGUELTIG");
    const sollHash = createHash("sha256").update(bytes).digest("hex");
    let res;
    try {
      res = await sidecarAdapter.pruefeDokument({
        mime,
        bytes,
        signal: opts && typeof opts === "object" ? opts.signal : undefined,
      });
    } catch {
      if (kontext) kontext.ergebnis = null;
      throw new Error("SCAN_FEHLER");
    }
    if (!res || typeof res !== "object" || (res.urteil !== "sauber" && res.urteil !== "befall")) {
      if (kontext) {
        kontext.ergebnis = (res && typeof res === "object" && res.urteil === "fehler")
          ? {
            pruefart: PRUEFART_LOKAL_STRUKTUR,
            clamavAktiv: false,
            sidecarVerwendet: false,
            rueckfall: res.rueckfall !== false,
            sidecarCode: sidecarCodeSauber(res.sidecarCode) || SIDECAR_CODES.FEHLER,
            hinweis: res.hinweis === SIDECAR_RUECKFALL_HINWEIS ? SIDECAR_RUECKFALL_HINWEIS : null,
          }
          : null;
      }
      throw new Error("SCAN_FEHLER");
    }
    if (typeof res.sha256 !== "string" || res.sha256 !== sollHash) {
      if (kontext) kontext.ergebnis = null;
      throw new Error("SCAN_HASH_ABWEICHUNG");
    }
    if (kontext) kontext.ergebnis = res;
    const pruefart = typeof res.pruefart === "string" ? res.pruefart : PRUEFART_LOKAL_STRUKTUR;
    const clamavAktiv = res.clamavAktiv === true;
    const befundCodes = Array.isArray(res.befundCodes)
      ? res.befundCodes.filter((c) => typeof c === "string")
      : undefined;
    /* scan.mjs erlaubt nur `<name>Aktiv: false`; `clamavAktiv: true` bleibt in kontext.ergebnis. */
    return Object.freeze({
      urteil: res.urteil,
      sha256: sollHash,
      pruefart,
      ...(befundCodes ? { befundCodes: Object.freeze(befundCodes) } : {}),
      ...(clamavAktiv ? {} : { clamavAktiv: false }),
    });
  }

  return Object.freeze({
    art: "malwareScanner",
    name: "sidecar-hook",
    pruefart: PRUEFART_LOKAL_STRUKTUR,
    clamavAktiv: false,
    zustand: "bereit",
    verbunden: true,
    grund: null,
    pruefe,
    status: statusLesen,
    pruefeStatus: statusLesen,
  });
}

function sidecarMetadatenAusErgebnis(erg) {
  if (!erg || typeof erg !== "object") {
    return Object.freeze({
      pruefart: PRUEFART_LOKAL_STRUKTUR,
      clamavAktiv: false,
      sidecarVerwendet: false,
      sidecarRueckfall: true,
      sidecarCode: SIDECAR_CODES.FEHLER,
      sidecarHinweis: SIDECAR_RUECKFALL_HINWEIS,
    });
  }
  const clamavAktiv = erg.clamavAktiv === true;
  const sidecarVerwendet = erg.sidecarVerwendet === true;
  const sidecarRueckfall = erg.rueckfall !== false;
  const pruefart = erg.pruefart === "clamav_sidecar" && clamavAktiv
    ? "clamav_sidecar"
    : PRUEFART_LOKAL_STRUKTUR;
  const sidecarCode = sidecarCodeSauber(erg.sidecarCode);
  const sidecarHinweis = sidecarRueckfall || typeof erg.hinweis === "string"
    ? (erg.hinweis === SIDECAR_RUECKFALL_HINWEIS || sidecarRueckfall ? SIDECAR_RUECKFALL_HINWEIS : null)
    : null;
  return Object.freeze({
    pruefart,
    clamavAktiv,
    sidecarVerwendet,
    sidecarRueckfall,
    sidecarCode,
    sidecarHinweis,
  });
}

/**
 * Erzeugt den HTTP-Handler für `/api/altplan-upload*`.
 * Produktion nutzt ausschließlich die fail-closed Vorgaben (Schalter AUS, Scanner `nicht_verbunden`,
 * OCR `nicht_verbunden` an BE-02/Klarnamen-Gate gebunden, DSFA `false`).
 */
export function erzeugeAltplanUploadHandler(o = {}) {
  const storeHolen = typeof o.store === "function" ? o.store : standardStore;
  const erzwingeDsfaLokal = "erzwingeDsfaLokal" in o
    ? o.erzwingeDsfaLokal === true
    : istErzwingeDsfaLokalAktiv(process.env);
  const failClosedOhneScanner = "failClosedOhneScanner" in o
    ? o.failClosedOhneScanner === true
    : istFailClosedOhneScannerAktiv(process.env);
  const nutztUmgebungsLokalModus = typeof o.schalter !== "function"
    && o.lokalModus !== false
    && !o.scannerAdapter
    && (erzwingeDsfaLokal || !("dsfaFreigabe" in o));
  const explizitLokalModus = o.lokalModus === true;
  const istLokalAktiv = () => explizitLokalModus || (nutztUmgebungsLokalModus && istAltplanUploadLokalAktiv());
  const schalterFn = typeof o.schalter === "function"
    ? o.schalter
    : () => (altplanUploadFreigegeben() || istLokalAktiv());
  const scannerAdapter = o.scannerAdapter || erzeugeStandardMalwareScannerAdapter();
  const scannerBereit = istMalwareScannerBereit(scannerAdapter);
  const dsfaFreigabe = "dsfaFreigabe" in o
    ? o.dsfaFreigabe === true
    : istDokDsfaFreigabeAktiv(process.env);
  /* Sicherheitsinvariante (W22-06/W32-T5/W33-F7B-58/PROD-37): ocrAdapter und lokalAdapter bleiben
     bewusst fail-closed auf dsfaFreigabe: false, solange keine echte ocrFn/be02 bzw. ocrEngine/
     netzwerkIsoliert/klarnamenGate verdrahtet sind; CENTRIC_DOK_DSFA_FREIGABE steuert nur den
     lokalen Vorschaumodus (lokal_0eur). */
  const ocrAdapter = o.ocrAdapter || erzeugeOcrPipelineAdapter({
    dsfaFreigabe: false,
  });
  const lokalAdapter = o.lokalAdapter || erzeugeLokalenVerarbeitungsAdapter({
    scannerBereit,
    dsfaFreigabe: false,
    netzwerkIsoliert: false,
  });
  const speicher = o.speicher || erzeugeAblageQuarantaeneSpeicher(storeHolen);
  const auditFn = typeof o.audit === "function" ? o.audit : standardAudit;
  const grenzen = o.grenzen ? { ...UPLOAD_GRENZEN, ...o.grenzen } : UPLOAD_GRENZEN;
  const lokalerPruefer = (nutztUmgebungsLokalModus || explizitLokalModus)
    ? erzeugeLokalenMalwarePruefer({ bytesMax: grenzen.bytesMax, seitenMax: grenzen.seitenMax })
    : null;
  const hatInjiziertenSidecar = Boolean(
    o.sidecarAdapter && typeof o.sidecarAdapter === "object" && typeof o.sidecarAdapter.pruefeDokument === "function",
  );
  const sidecarAdapter = hatInjiziertenSidecar
    ? o.sidecarAdapter
    : erzeugeSidecarAdapterHook({
      env: process.env,
      bytesMax: grenzen.bytesMax,
      rueckfallPruefer: lokalerPruefer || undefined,
      failClosedOhneScanner,
      ...(o.sidecarFristMs !== undefined ? { fristMs: o.sidecarFristMs } : {}),
      ...(o.scannerFristMs !== undefined ? { scannerFristMs: o.scannerFristMs } : {}),
      ...(o.ocrFristMs !== undefined ? { ocrFristMs: o.ocrFristMs } : {}),
    });
  const sidecarKonfigFuerProbe = hatInjiziertenSidecar
    ? (sidecarAdapter.konfig ? revalidiereSidecarKonfig(sidecarAdapter.konfig) : null)
    : leseSidecarKonfig(process.env);
  const standardWerkzeugProbe = sidecarKonfigFuerProbe
    ? erzeugeSidecarStatusProbe(sidecarKonfigFuerProbe)
    : async () => {
      const st = sidecarStatusSicherLesen(sidecarAdapter);
      const clamCode = st && st.clamavFehler ? SIDECAR_CODES.UNGUELTIGES_ZIEL : SIDECAR_CODES.NICHT_KONFIGURIERT;
      const ocrCode = st && st.ocrFehler ? SIDECAR_CODES.UNGUELTIGES_ZIEL : SIDECAR_CODES.NICHT_KONFIGURIERT;
      const fehlend = [...new Set([clamCode, ocrCode])];
      return Object.freeze({
        uploadBereit: false,
        auswertungBereit: false,
        fehlend: Object.freeze(fehlend),
        meldungen: Object.freeze([SIDECAR_RUECKFALL_HINWEIS]),
        clamavErreichbar: false,
        ocrErreichbar: false,
        clamavCode: clamCode,
        ocrCode,
      });
    };
  const werkzeugProbe = o.werkzeugProbe === null
    ? null
    : (typeof o.werkzeugProbe === "function" ? o.werkzeugProbe : standardWerkzeugProbe);
  const scanKontext = new AsyncLocalStorage();
  const sperrMap = new Map();

  const dienst = erzeugeUploadDienst({
    schalter: schalterFn,
    speicher,
    sperrMap,
    scanner: scannerBereit ? scannerAdapter : null,
    schwaerzer: o.schwaerzer || null,
    audit: auditFn,
    jetzt: o.jetzt,
    zufallId: o.zufallId,
    fristen: o.fristen,
    grenzen,
  });

  const dienstLokal = lokalerPruefer
    ? erzeugeUploadDienst({
      schalter: schalterFn,
      speicher,
      sperrMap,
      scanner: erzeugeSidecarScannerAdapter(sidecarAdapter, scanKontext),
      schwaerzer: o.schwaerzer || null,
      erlaubeLokalTabellen: true,
      tabellenPruefer: pruefeLokaleTabelle,
      audit: auditFn,
      jetzt: o.jetzt,
      zufallId: o.zufallId,
      fristen: o.fristen,
      grenzen,
    })
    : null;

  const istSchalterAn = () => {
    try { return schalterFn() === true; } catch { return false; }
  };

  let aufraeumLauf = false;
  const fuehreAufraeumenAus = async () => {
    if (aufraeumLauf) return 0;
    aufraeumLauf = true;
    try {
      return await dienst.aufraeumenAlle();
    } catch {
      return 0;
    } finally {
      aufraeumLauf = false;
    }
  };
  const aufraeumIntervallRoh = o.aufraeumIntervallMs;
  const aufraeumIntervallMs = aufraeumIntervallRoh === 0 || aufraeumIntervallRoh === false
    ? 0
    : (Number.isInteger(aufraeumIntervallRoh) && aufraeumIntervallRoh > 0
      ? Math.min(aufraeumIntervallRoh, QUARANTAENE_AUFRAEUM_INTERVALL_MAX_MS)
      : QUARANTAENE_AUFRAEUM_INTERVALL_MS);
  let aufraeumTimer = null;
  const aufraeumTimerStarten = () => {
    if (aufraeumTimer || aufraeumIntervallMs <= 0) return;
    aufraeumTimer = setInterval(() => { void fuehreAufraeumenAus(); }, aufraeumIntervallMs);
    if (typeof aufraeumTimer.unref === "function") aufraeumTimer.unref();
  };
  if (aufraeumIntervallMs > 0 && istSchalterAn()) {
    aufraeumTimerStarten();
  }
  const aufraeumenStoppen = () => {
    if (aufraeumTimer) {
      clearInterval(aufraeumTimer);
      aufraeumTimer = null;
    }
  };

  async function sitzungPruefen(req, store) {
    const lese = await arbeitssitzungLesen(req, { store });
    const s = lese && lese.sitzung;
    if (!s) return { fehlerAntwort: antwort({ fehler: "Nicht angemeldet." }, 401) };
    const tor = await sitzungsRaumTor(store, s);
    if (tor) return { fehlerAntwort: tor };
    if (s.rolle === "betreiber" || !sitzungsRolleBekannt(s.rolle)
      || s.demo === true || s.nurSicherung === true || s.intelligence === true || s.platzhalter === true || s.support === true
      || (typeof s.person !== "string" && typeof s.person !== "number")) {
      return { fehlerAntwort: antwort({ fehler: "Keine Berechtigung.", code: "UPLOAD_ROLLE" }, 403) };
    }
    const gelesen = await bestandLesen(store, s.bestand);
    const bestand = gelesen && gelesen.bestand;
    const rolleWirksam = wirksameRolle(s, bestand);
    if (rollenSitzungOhneFaktor(s, rolleWirksam)) {
      await sitzungBeenden(merkmalAus(req));
      return {
        fehlerAntwort: antwort(
          { fehler: "Für diese Rolle ist ein zweiter Faktor Pflicht. Bitte neu anmelden.", zweifaktor: "neu-anmelden" },
          401,
        ),
      };
    }
    if (!rolleErlaubt(rolleWirksam)) {
      return { fehlerAntwort: antwort({ fehler: "Keine Berechtigung.", code: "UPLOAD_ROLLE" }, 403) };
    }
    const mandant = eigenerMandant(bestand, s);
    if (!mandant) return { fehlerAntwort: NICHT_GEFUNDEN() };
    const notschalterAktiv = kiNotschalterGreift(s.bestand, mandant.id);
    const sitzungKern = {
      bestand: String(s.bestand),
      betrieb: mandant.id,
      person: String(s.person),
      rolle: rolleWirksam,
    };
    return { s, mandant, sitzungKern, notschalterAktiv, rolleWirksam };
  }

  const SCOPE_ID_MUSTER = /^[A-Za-z0-9._-]{1,64}$/;
  const neutralisiereTabelleZellen = (tab) => {
    if (!tab || !Array.isArray(tab.kopfzeile)) return tab;
    const kopfzeile = tab.kopfzeile.map((z) => neutralisiereFormel(z).wert);
    const zeilen = Array.isArray(tab.zeilen)
      ? tab.zeilen.map((r) => (Array.isArray(r) ? r.map((z) => neutralisiereFormel(z).wert) : r))
      : [];
    return { ...tab, kopfzeile, zeilen };
  };

  async function gespeicherteZuordnungenAufloesen(req, { storeHolen: sh, sitzungKern, mandant, aktiverDienst, eintragId, tabelleErstellen }) {
    const standortHeader = (req.headers.get("x-altplan-standort") || "").trim();
    const vorlageHeader = (req.headers.get("x-altplan-vorlage") || "").trim();
    if (!standortHeader || !vorlageHeader) {
      return { gespeicherteZuordnungen: null };
    }
    if (!SCOPE_ID_MUSTER.test(standortHeader) || !SCOPE_ID_MUSTER.test(vorlageHeader)
      || standortHeader.includes("..") || vorlageHeader.includes("..")) {
      try {
        await aktiverDienst.verwerfen(sitzungKern, eintragId, { anlass: "abbruch" });
      } catch {
        /* Best-Effort: verhindert verwaiste Quarantäne-Einträge nach 400 */
      }
      return { fehlerAntwort: antwort({ fehler: "Ungültiger Standort- oder Vorlagen-Header.", code: "SCOPE_UNGUELTIG" }, 400) };
    }
    let mappings;
    let tabelle;
    let entwurf;
    try {
      mappings = await altplanMappingsFuerScope({
        storeHolen: sh,
        raum: sitzungKern.bestand,
        mandantId: mandant.id,
        standortId: standortHeader,
        vorlageId: vorlageHeader,
        nurAktiv: true,
      });
      ({ tabelle, entwurf } = tabelleErstellen());
    } catch (e) {
      try {
        await aktiverDienst.verwerfen(sitzungKern, eintragId, { anlass: "abbruch" });
      } catch {
        /* Best-Effort: verhindert verwaiste Quarantäne-Einträge nach Fehler/503 */
      }
      if (e instanceof AltplanMappingsFehler) {
        return { fehlerAntwort: antwort({ fehler: "Zuordnungsspeicher derzeit nicht verfügbar.", code: e.code }, 503) };
      }
      throw e;
    }
    const aktLegendeHash = legendeAusTabelle(tabelle && Array.isArray(tabelle.zeilen) ? tabelle.zeilen : []).legendeHash;
    let aktiv = 0;
    let neuBestaetigen = 0;
    const unbekanntListe = entwurf && Array.isArray(entwurf.unbekannteDienste) ? entwurf.unbekannteDienste : [];
    for (const u of unbekanntListe) {
      const code = typeof u === "string" ? u : (u && typeof u.kuerzel === "string" ? u.kuerzel : (u && typeof u.rohCode === "string" ? u.rohCode : ""));
      if (!code) continue;
      const mr = mappingAufloesen(mappings, {
        mandantId: mandant.id,
        standortId: standortHeader,
        vorlageId: vorlageHeader,
        typ: "kuerzel",
        rohCode: code,
        aktLegendeHash,
      });
      if (mr.status === "treffer") aktiv++;
      else if (mr.status === "neu_bestaetigen") neuBestaetigen++;
    }
    return {
      gespeicherteZuordnungen: {
        aktiv,
        neuBestaetigen,
        vorhanden: mappings.eintraege.length,
        legendeHash: aktLegendeHash,
      },
    };
  }

  async function altplanUploadBehandeln(req) {
    const url = new URL(req.url);
    const pfad = url.pathname;
    const istStatus = pfad === STATUS_PFAD;
    const istBetriebEinstellung = pfad === BETRIEB_EINSTELLUNG_PFAD;
    const istUpload = pfad === BASIS_PFAD;
    const objektMatch = !istStatus && !istBetriebEinstellung && !istUpload ? OBJEKT_PFAD_MUSTER.exec(pfad) : null;
    const aktionMatch = !istStatus && !istBetriebEinstellung && !istUpload && !objektMatch ? AKTION_PFAD_MUSTER.exec(pfad) : null;
    if (!istStatus && !istBetriebEinstellung && !istUpload && !objektMatch && !aktionMatch) return NICHT_GEFUNDEN();
    if (!istStatus && !istBetriebEinstellung && !istSchalterAn()) return AUS();
    if (objektMatch && !OBJEKT_ID_MUSTER.test(objektMatch[1])) return NICHT_GEFUNDEN();
    if (aktionMatch && !OBJEKT_ID_MUSTER.test(aktionMatch[1])) return NICHT_GEFUNDEN();

    const method = req.method.toUpperCase();
    if (istStatus && method !== "GET") {
      return antwort({ fehler: "Methode nicht erlaubt." }, 405, { allow: "GET" });
    }
    if (istBetriebEinstellung && method !== "POST") {
      return antwort({ fehler: "Methode nicht erlaubt." }, 405, { allow: "POST" });
    }
    if (istUpload && method !== "POST") {
      return antwort({ fehler: "Methode nicht erlaubt." }, 405, { allow: "POST" });
    }
    if (objektMatch && method !== "GET" && method !== "DELETE") {
      return antwort({ fehler: "Methode nicht erlaubt." }, 405, { allow: "GET, DELETE" });
    }
    if (aktionMatch && method !== "POST") {
      return antwort({ fehler: "Methode nicht erlaubt." }, 405, { allow: "POST" });
    }

    if ((method === "POST" || method === "DELETE") && !herkunftErlaubt(req)) {
      return antwort({ fehler: "Diese Anfrage kommt nicht von der Anwendung." }, 403);
    }

    try {
      const store = storeHolen();
      const auth = await sitzungPruefen(req, store);
      if (auth.fehlerAntwort) return auth.fehlerAntwort;
      const { s, mandant, sitzungKern, notschalterAktiv, rolleWirksam } = auth;
      const mHash = mandantHash24(sitzungKern.bestand, sitzungKern.betrieb);

      const bz = await bremse("altplanupload", kennungPerson(s));
      if (!bz.frei) return zuVielAntwort(bz.wartet);

      if (istBetriebEinstellung) {
        if (rolleWirksam !== "leitung") {
          return antwort({ fehler: "Nur die Betriebsleitung darf diese Einstellung ändern.", code: "UPLOAD_ROLLE" }, 403);
        }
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
          || Object.getOwnPropertyNames(rumpf).some((k) => !ERLAUBTE_BETRIEB_FELDER.has(k))
          || typeof rumpf.aktiviert !== "boolean") {
          return antwort({ fehler: "Ungültige Eingabe.", code: "UPLOAD_EINGABE" }, 400);
        }
        if (Object.hasOwn(rumpf, "grund") && rumpf.grund !== null && rumpf.grund !== undefined
          && (typeof rumpf.grund !== "string" || rumpf.grund.length > 300)) {
          return antwort({ fehler: "grund muss ein Text mit höchstens 300 Zeichen sein.", code: "UPLOAD_EINGABE" }, 400);
        }
        const akteurHash = createHash("sha256")
          .update(JSON.stringify([sitzungKern.bestand, String(sitzungKern.betrieb), sitzungKern.person]))
          .digest("hex")
          .slice(0, 12);
        const jetztMs = typeof o.jetzt === "function" ? o.jetzt() : Date.now();
        const geschrieben = await schreibeBetriebEinstellung(store, mHash, {
          aktiviert: rumpf.aktiviert,
          geaendertDurch: `leitung:${akteurHash}`,
          grund: rumpf.grund ?? null,
          jetztIso: new Date(jetztMs).toISOString(),
        });
        await protokoll(
          "info",
          mHash.slice(0, 12),
          "dok.betrieb_einstellung",
          geschrieben.aktiviert ? "aktiviert" : "deaktiviert",
        ).catch(() => {});
        const [globalNot, betriebNot, signatur] = await Promise.all([
          leseGlobalNotschalter(store),
          leseBetriebNotschalter(store, mHash),
          pruefeClamAvSignaturFrische({ dbDir: o.clamavDbDir, jetztMs }),
        ]);
        const lokalModus = istLokalAktiv();
        const schalterAn = istSchalterAn();
        const eff = ermittleEffektivenDokStatus({
          betriebAktiviert: geschrieben.aktiviert,
          globalNotschalter: globalNot.gesperrt,
          betriebNotschalter: betriebNot.gesperrt,
          kiNotschalter: notschalterAktiv,
          schalterAn,
          lokalModus,
          dsfaFreigabe,
          erzwingeDsfaLokal,
          failClosedOhneScanner,
          clamavAktiv: false,
          signaturStatus: signatur.signaturStatus,
        });
        return antwort({
          varianteC: true,
          betriebAktiviert: geschrieben.aktiviert,
          automatisch: false,
          globalNotschalter: globalNot.gesperrt,
          betriebNotschalter: betriebNot.gesperrt,
          aktiviert: schalterAn && !notschalterAktiv && !globalNot.gesperrt && !betriebNot.gesperrt && geschrieben.aktiviert,
          sperrgruende: eff.sperrgruende,
          signaturStatus: signatur.signaturStatus,
          geaendertAm: geschrieben.geaendertAm,
          revision: geschrieben.revision,
        });
      }

      if (istStatus) {
        const lokalModus = istLokalAktiv();
        const aktiverDienst = lokalModus && dienstLokal ? dienstLokal : dienst;
        const dienstSt = aktiverDienst.statusFuerSitzung(sitzungKern);
        const scanSt = scannerAdapter.pruefeStatus();
        const ocrSt = ocrAdapter.pruefeStatus();
        const lokalSt = lokalAdapter.pruefeStatus();
        const jetztMs = typeof o.jetzt === "function" ? o.jetzt() : Date.now();
        const [betriebEinst, globalNot, betriebNot, signatur] = await Promise.all([
          leseBetriebEinstellung(store, mHash),
          leseGlobalNotschalter(store),
          leseBetriebNotschalter(store, mHash),
          pruefeClamAvSignaturFrische({ dbDir: o.clamavDbDir, jetztMs }),
        ]);
        const aktiviert = dienstSt.schalterAn
          && !notschalterAktiv
          && !globalNot.gesperrt
          && !betriebNot.gesperrt
          && betriebEinst.aktiviert;
        const signaturGesperrt = failClosedOhneScanner && signatur.signaturStatus === "abgelaufen";
        const dsfaLokalErlaubt = !erzwingeDsfaLokal || dsfaFreigabe;
        const dsfaLokalVorbehalt = Boolean(lokalModus && !dsfaFreigabe && !erzwingeDsfaLokal);
        const dsfaHinweis = (!dsfaFreigabe && lokalModus) ? DSFA_LOKAL_VORBEHALT_HINWEIS : null;
        const ocrBereit = aktiviert && ocrSt.bereit === true;
        let lokaleWerkzeuge = null;
        let rohProbe = null;
        if (werkzeugProbe) {
          try {
            const w = await werkzeugProbe();
            if (w && typeof w === "object") {
              rohProbe = w;
              lokaleWerkzeuge = {
                uploadBereit: w.uploadBereit === true,
                auswertungBereit: w.auswertungBereit === true,
                fehlend: Array.isArray(w.fehlend) ? w.fehlend.filter((c) => typeof c === "string") : [],
                meldungen: Array.isArray(w.meldungen) ? w.meldungen.filter((m) => typeof m === "string") : [],
              };
            }
          } catch {
            lokaleWerkzeuge = { uploadBereit: false, auswertungBereit: false, fehlend: ["SONDE_FEHLER"], meldungen: [] };
          }
        }
        const sidecarSt = sidecarStatusSicherLesen(sidecarAdapter);
        const sidecarKonfiguriert = Boolean(sidecarSt && sidecarSt.konfiguriert === true);
        const clamavKonfiguriert = Boolean(sidecarSt && sidecarSt.clamavKonfiguriert === true);
        const ocrKonfiguriert = Boolean(sidecarSt && sidecarSt.ocrKonfiguriert === true);
        const clamavFehler = Boolean(sidecarSt && sidecarSt.clamavFehler === true);
        const ocrFehler = Boolean(sidecarSt && sidecarSt.ocrFehler === true);
        const clamavErreichbar = Boolean(rohProbe && rohProbe.clamavErreichbar === true);
        const ocrErreichbar = Boolean(rohProbe && rohProbe.ocrErreichbar === true);
        const clamavCode = rohProbe && Object.hasOwn(rohProbe, "clamavCode")
          ? sidecarCodeSauber(rohProbe.clamavCode)
          : (clamavFehler ? SIDECAR_CODES.UNGUELTIGES_ZIEL : (clamavKonfiguriert ? null : SIDECAR_CODES.NICHT_KONFIGURIERT));
        const ocrCode = rohProbe && Object.hasOwn(rohProbe, "ocrCode")
          ? sidecarCodeSauber(rohProbe.ocrCode)
          : (ocrFehler ? SIDECAR_CODES.UNGUELTIGES_ZIEL : (ocrKonfiguriert ? null : SIDECAR_CODES.NICHT_KONFIGURIERT));
        const lokalClamavAktiv = Boolean(
          lokalModus
          && aktiviert
          && clamavKonfiguriert
          && !clamavFehler
          && clamavErreichbar,
        );
        const uploadBereit = lokalModus
          ? (aktiviert && dsfaLokalErlaubt && (!failClosedOhneScanner || lokalClamavAktiv) && !signaturGesperrt)
          : (aktiviert && scannerBereit && dsfaFreigabe && !signaturGesperrt);
        const lokalBereit = lokalModus
          ? (aktiviert && dsfaLokalErlaubt && (!failClosedOhneScanner || lokalClamavAktiv) && !signaturGesperrt)
          : (aktiviert && lokalSt.bereit === true);
        const lokalPruefart = lokalClamavAktiv ? "clamav_sidecar" : PRUEFART_LOKAL_STRUKTUR;
        const effektiv = ermittleEffektivenDokStatus({
          betriebAktiviert: betriebEinst.aktiviert,
          globalNotschalter: globalNot.gesperrt,
          betriebNotschalter: betriebNot.gesperrt,
          kiNotschalter: notschalterAktiv,
          schalterAn: dienstSt.schalterAn,
          lokalModus,
          dsfaFreigabe,
          erzwingeDsfaLokal,
          failClosedOhneScanner,
          clamavAktiv: lokalClamavAktiv,
          signaturStatus: signatur.signaturStatus,
        });
        const sidecar = {
          konfiguriert: sidecarKonfiguriert,
          clamavKonfiguriert,
          ocrKonfiguriert,
          clamavFehler,
          ocrFehler,
          rueckfallPruefart: PRUEFART_LOKAL_STRUKTUR,
          clamavAktiv: lokalClamavAktiv,
          clamavErreichbar,
          ocrErreichbar,
          clamavCode,
          ocrCode,
          hinweis: (sidecarKonfiguriert && clamavErreichbar && ocrErreichbar) ? null : SIDECAR_RUECKFALL_HINWEIS,
        };
        const offeneTore = [];
        if (!dienstSt.schalterAn) offeneTore.push("schalter_aus");
        if (notschalterAktiv) offeneTore.push("ki_notschalter");
        if (globalNot.gesperrt) offeneTore.push("global_notschalter");
        if (betriebNot.gesperrt) offeneTore.push("betrieb_notschalter");
        if (!betriebEinst.aktiviert) offeneTore.push("betrieb_deaktiviert");
        if (signaturGesperrt) offeneTore.push("scanner_signatur_veraltet");
        if (!scannerBereit && !lokalClamavAktiv) offeneTore.push(EXTERN_GATES_F7B.malwareScanner);
        if (!dsfaFreigabe) offeneTore.push(EXTERN_GATES_F7B.dsfa);
        if (!ocrBereit && !lokalBereit) offeneTore.push(EXTERN_GATES_F7B.visionBe02);
        const pruefart = lokalModus
          ? lokalPruefart
          : (scannerBereit ? "daemon" : "nicht_verbunden");
        const lokaleVerarbeitungInfo = lokalModus
          ? {
            ...lokalSt,
            verarbeitungsweg: "lokal_0eur",
            keineExterneUebertragung: true,
            monatsbudget: 0,
            zustand: lokalBereit ? "bereit" : "gesperrt",
            bereit: lokalBereit,
            pruefart: lokalPruefart,
            clamavAktiv: lokalClamavAktiv,
            externeKi: false,
          }
          : lokalSt;
        const erlaubteTypen = lokalModus
          ? [...new Set([...Object.keys(LOKAL_DATEITYPEN), ...Object.keys(ERWEITERTE_BILDTYPEN)])]
          : Object.keys(DATEITYPEN);
        return antwort({
          aktiviert,
          bereit: uploadBereit && (ocrBereit || lokalBereit),
          uploadBereit,
          ocrBereit,
          lokalBereit,
          varianteC: true,
          betriebAktiviert: betriebEinst.aktiviert,
          globalNotschalter: globalNot.gesperrt,
          betriebNotschalter: betriebNot.gesperrt,
          sperrgruende: effektiv.sperrgruende,
          signaturStatus: signatur.signaturStatus,
          signaturAlterTage: signatur.signaturAlterTage,
          signaturAlterStunden: signatur.signaturAlterStunden,
          letzteSignaturAktualisierung: signatur.letzteSignaturAktualisierung,
          uploadHinweisVarianteD: UPLOAD_HINWEIS_VARIANTE_D,
          lokalModusSchalter: lokalModus,
          verarbeitungsweg: lokalModus ? "lokal_0eur" : null,
          keineExterneUebertragung: true,
          monatsbudget: 0,
          pruefart,
          clamavAktiv: lokalClamavAktiv,
          erlaubteTypen,
          formatMatrix: DATEIFORMAT_MATRIX,
          maxBytes: grenzen.bytesMax,
          schalterAn: dienstSt.schalterAn,
          notschalterAktiv,
          dsfaFreigabe,
          dsfaPflichtLokal: erzwingeDsfaLokal,
          dsfaLokalVorbehalt,
          dsfaHinweis,
          scannerKonfiguriert: lokalModus
            ? (!failClosedOhneScanner || (clamavKonfiguriert && !clamavFehler))
            : (dienstSt.scannerKonfiguriert && scannerBereit),
          scannerStatus: lokalModus ? lokalPruefart : scanSt.zustand,
          schwaerzerKonfiguriert: lokalModus ? true : dienstSt.schwaerzerKonfiguriert,
          schwaerzerStatus: lokalModus ? "lokal_text" : dienstSt.schwaerzerStatus,
          ocrStatus: ocrSt.zustand,
          ocrGates: ocrSt.gates,
          lokaleVerarbeitung: lokaleVerarbeitungInfo,
          lokaleWerkzeuge,
          sidecar,
          offeneTore,
        });
      }

      if (notschalterAktiv) return AUS();
      const lokalModus = istLokalAktiv();
      const aktiverDienst = lokalModus && dienstLokal ? dienstLokal : dienst;

      if (istUpload) {
        const [betriebEinst, globalNot, betriebNot] = await Promise.all([
          leseBetriebEinstellung(store, mHash),
          leseGlobalNotschalter(store),
          leseBetriebNotschalter(store, mHash),
        ]);
        if (globalNot.gesperrt) {
          return antwort({
            fehler: "Dokumentenverarbeitung ist durch den Betreiber vorübergehend gesperrt.",
            code: "DOK_GLOBAL_NOTSCHALTER",
          }, 503);
        }
        if (betriebNot.gesperrt) {
          return antwort({
            fehler: "Dokumentenverarbeitung ist für diesen Betrieb vorübergehend gesperrt.",
            code: "DOK_BETRIEB_NOTSCHALTER",
          }, 503);
        }
        if (!betriebEinst.aktiviert) {
          return antwort({
            fehler: "Dokumentenverarbeitung ist für diesen Betrieb deaktiviert.",
            code: "DOK_BETRIEB_DEAKTIVIERT",
          }, 403);
        }
        if (failClosedOhneScanner) {
          const jetztMs = typeof o.jetzt === "function" ? o.jetzt() : Date.now();
          const signatur = await pruefeClamAvSignaturFrische({ dbDir: o.clamavDbDir, jetztMs });
          if (signatur.signaturStatus === "abgelaufen") {
            await fehlerZaehlen(store, "scanner_signatur_veraltet", new Date(jetztMs).toISOString());
            return antwort({
              fehler: "Die Virensignaturen sind veraltet. Uploads sind vorübergehend gesperrt.",
              code: "SCANNER_SIGNATUR_VERALTET",
              signaturStatus: signatur.signaturStatus,
              signaturAlterTage: signatur.signaturAlterTage,
              letzteSignaturAktualisierung: signatur.letzteSignaturAktualisierung,
            }, 503);
          }
        }
        if (!lokalModus && (!scannerBereit || !dsfaFreigabe)) {
          return antwort({
            fehler: "Upload ist derzeit nicht freigegeben.",
            code: !scannerBereit ? "SCANNER_NICHT_KONFIGURIERT" : "UPLOAD_DSFA_AUSSTEHEND",
            scannerStatus: scannerAdapter.pruefeStatus().zustand,
            dsfaFreigabe,
          }, 503);
        }
        if (lokalModus && erzwingeDsfaLokal && !dsfaFreigabe) {
          return antwort({
            fehler: "Upload ist derzeit nicht freigegeben.",
            code: "UPLOAD_DSFA_AUSSTEHEND",
            dsfaFreigabe,
          }, 503);
        }
        const mime = mimeAusHeader(req, lokalModus);
        if (!mime) return antwort({ fehler: "Dateityp wird nicht unterstützt.", code: "UPLOAD_TYP" }, 415);
        const laenge = contentLengthPruefen(req, grenzen.bytesMax);
        if (!laenge.ok) {
          return antwort({ fehler: laenge.status === 413 ? "Datei ist zu groß." : "Ungültige Inhaltslänge.", code: laenge.code }, laenge.status);
        }
        let ab;
        try { ab = await req.arrayBuffer(); } catch { return antwort({ fehler: "Upload nicht lesbar.", code: "UPLOAD_EINGABE" }, 400); }
        if (ab.byteLength < 1) return antwort({ fehler: "Leere Datei.", code: "UPLOAD_GROESSE" }, 400);
        if (ab.byteLength > grenzen.bytesMax) return antwort({ fehler: "Datei ist zu groß.", code: "UPLOAD_GROESSE" }, 413);
        if (laenge.erwartet !== null && ab.byteLength !== laenge.erwartet) {
          return antwort({ fehler: "Ungültige Inhaltslänge.", code: "UPLOAD_EINGABE" }, 400);
        }
        const bytes = Buffer.from(ab);
        const eintrag = await aktiverDienst.hochladen(sitzungKern, { mime, bytes });
        aufraeumTimerStarten();
        if (lokalModus) {
          const kontext = { mime, ergebnis: null };
          let geprueft;
          try {
            geprueft = await scanKontext.run(kontext, () => aktiverDienst.pruefen(sitzungKern, eintrag.id));
          } catch (err) {
            try {
              await aktiverDienst.verwerfen(sitzungKern, eintrag.id, { anlass: "abbruch" });
            } catch {
              /* Best-Effort: verhindert offene Quarantäne-Einträge bei Scan-Ausnahme */
            }
            throw err;
          }
          const sidecarMeta = sidecarMetadatenAusErgebnis(kontext.ergebnis);
          if (geprueft.zustand !== "geprueft") {
            const befall = geprueft.grund === "scan_befall";
            let endStand = geprueft;
            if (!befall && geprueft.zustand !== "verworfen") {
              try {
                const anlassVerwurf = geprueft.zustand === "neu" ? "scan_unmoeglich" : "abbruch";
                endStand = await aktiverDienst.verwerfen(sitzungKern, eintrag.id, { anlass: anlassVerwurf });
              } catch {
                /* Best-Effort: verhindert offene Quarantäne-Leichen nach 503 */
              }
            }
            if (!befall) {
              await fehlerZaehlen(store, "scanner_fehler");
              const scannerFehlt = sidecarMeta.sidecarCode === SIDECAR_CODES.NICHT_KONFIGURIERT
                || sidecarMeta.sidecarCode === SIDECAR_CODES.UNGUELTIGES_ZIEL;
              const betrieb12 = createHash("sha256")
                .update(JSON.stringify([sitzungKern.bestand, String(sitzungKern.betrieb)]))
                .digest("hex")
                .slice(0, 12);
              try {
                await auditFn(Object.freeze({
                  art: "f7b.abgelehnt",
                  rolle: sitzungKern.rolle,
                  betrieb: betrieb12,
                  objekt: endStand.id,
                  zustand: endStand.zustand,
                  typ: endStand.typ,
                  groesse: endStand.groesse,
                  anlass: scannerFehlt ? "scanner_fehlt" : "scan_unmoeglich",
                  code: scannerFehlt ? "SCANNER_NICHT_KONFIGURIERT" : "UPLOAD_INTERN",
                }));
              } catch {
                /* Ein Ausfall der Audit-Senke darf die 503-Abweisung nie verdecken */
              }
            }
            return antwort({
              fehler: befall
                ? (sidecarMeta.clamavAktiv
                  ? "Datei wurde durch die Sicherheitsprüfung abgewiesen."
                  : "Datei wurde durch die lokale Strukturprüfung abgewiesen.")
                : "Lokale Sicherheitsprüfung nicht abgeschlossen.",
              code: befall ? "UPLOAD_AKTIV" : "UPLOAD_INTERN",
              id: endStand.id,
              zustand: endStand.zustand,
              grund: endStand.grund,
              ...sidecarMeta,
            }, befall ? 422 : 503);
          }
          const monatHeader = (req.headers.get("x-altplan-monat") || "").trim();
          const monat = /^\d{4}-(0[1-9]|1[0-2])$/.test(monatHeader) ? monatHeader : null;
          let ocrSidecarMeta = null;
          const ocrSidecarAktiv = Boolean(
            sidecarAdapter
            && typeof sidecarAdapter.extrahiereDokument === "function"
            && sidecarAdapter.konfig
            && sidecarAdapter.konfig.ocrKonfiguriert === true,
          );
          const sidecarStatusFuerOcr = sidecarStatusSicherLesen(sidecarAdapter);
          const ocrSidecarFehler = Boolean(
            (sidecarAdapter && sidecarAdapter.konfig && sidecarAdapter.konfig.ocrFehler === true)
            || (sidecarStatusFuerOcr && sidecarStatusFuerOcr.ocrFehler === true),
          );
          const istBild = mime === "image/png" || mime === "image/jpeg" || Object.hasOwn(ERWEITERTE_BILDTYPEN, mime);
          const ocrSidecarAusfuehren = async () => {
            try {
              const ocrErg = await sidecarAdapter.extrahiereDokument({ mime, bytes });
              if (ocrErg && ocrErg.verwendet === true && ocrErg.ergebnis) {
                return {
                  ocrErgebnis: ocrErg.ergebnis,
                  meta: {
                    ocrSidecarVerwendet: true,
                    ocrSidecarRueckfall: false,
                    ocrSidecarCode: null,
                  },
                };
              }
              const istMetadatenFehler = Boolean(ocrErg && ocrErg.code === "UPLOAD_METADATEN");
              await fehlerZaehlen(store, "ocr_fehler");
              return {
                ocrErgebnis: null,
                meta: {
                  ocrSidecarVerwendet: false,
                  ocrSidecarRueckfall: true,
                  ocrSidecarCode: sidecarCodeSauber(ocrErg && ocrErg.sidecarCode) || SIDECAR_CODES.FEHLER,
                  ...(istMetadatenFehler ? { ocrMetadatenBereinigt: false, ocrFehlerCode: "UPLOAD_METADATEN" } : {}),
                },
              };
            } catch {
              await fehlerZaehlen(store, "ocr_fehler");
              return {
                ocrErgebnis: null,
                meta: {
                  ocrSidecarVerwendet: false,
                  ocrSidecarRueckfall: true,
                  ocrSidecarCode: SIDECAR_CODES.FEHLER,
                },
              };
            }
          };
          let lokaleAuswertung;
          let verwendetesOcrErgebnis = null;
          if (istBild) {
            let ocrErgebnis = null;
            if (ocrSidecarAktiv) {
              const ocrRun = await ocrSidecarAusfuehren();
              ocrErgebnis = ocrRun.ocrErgebnis;
              ocrSidecarMeta = ocrRun.meta;
            } else if (ocrSidecarFehler) {
              ocrSidecarMeta = {
                ocrSidecarVerwendet: false,
                ocrSidecarRueckfall: true,
                ocrSidecarCode: SIDECAR_CODES.UNGUELTIGES_ZIEL,
              };
            }
            verwendetesOcrErgebnis = ocrErgebnis;
            lokaleAuswertung = verarbeiteAltplanDokumentLokal({
              mime,
              bytes,
              mandant,
              monat,
              ...(ocrErgebnis ? { ocrErgebnis } : {}),
            });
          } else {
            lokaleAuswertung = verarbeiteAltplanDokumentLokal({ mime, bytes, mandant, monat });
            const brauchtPdfOcr = mime === "application/pdf"
              && lokaleAuswertung.hatTextlayer === false
              && lokaleAuswertung.quelle !== "pdf_ungueltig";
            if (brauchtPdfOcr && ocrSidecarAktiv) {
              const ocrRun = await ocrSidecarAusfuehren();
              ocrSidecarMeta = ocrRun.meta;
              if (ocrRun.ocrErgebnis) {
                verwendetesOcrErgebnis = ocrRun.ocrErgebnis;
                lokaleAuswertung = verarbeiteAltplanDokumentLokal({
                  mime,
                  bytes,
                  mandant,
                  monat,
                  ocrErgebnis: ocrRun.ocrErgebnis,
                });
              }
            } else if (brauchtPdfOcr && ocrSidecarFehler) {
              ocrSidecarMeta = {
                ocrSidecarVerwendet: false,
                ocrSidecarRueckfall: true,
                ocrSidecarCode: SIDECAR_CODES.UNGUELTIGES_ZIEL,
              };
            }
          }
          const mappingErg = await gespeicherteZuordnungenAufloesen(req, {
            storeHolen,
            sitzungKern,
            mandant,
            aktiverDienst,
            eintragId: eintrag.id,
            tabelleErstellen: () => {
              const extr = extrahiereLokalDokument({ mime, bytes });
              const erg = extr && extr.ergebnis ? extr.ergebnis : {};
              const ocrOk = verwendetesOcrErgebnis
                && typeof verwendetesOcrErgebnis === "object"
                && !Array.isArray(verwendetesOcrErgebnis)
                && (verwendetesOcrErgebnis.format === "tsv" || verwendetesOcrErgebnis.format === "text")
                && typeof verwendetesOcrErgebnis.inhalt === "string"
                && !verwendetesOcrErgebnis.inhalt.includes("\0")
                && verwendetesOcrErgebnis.inhalt.trim().length > 0;
              let tab = null;
              if (extr.art === "tabelle") {
                tab = erg;
              } else if (extr.art === "text") {
                const textInhalt = typeof erg.inhalt === "string" ? erg.inhalt : "";
                if (erg.hatTextlayer && textInhalt.trim().length > 0) {
                  tab = neutralisiereTabelleZellen(erkenneTabellenStruktur({ format: "text", inhalt: textInhalt, monat }));
                } else if (!erg.hatTextlayer && erg.quelle !== "pdf_ungueltig" && ocrOk) {
                  tab = neutralisiereTabelleZellen(erkenneTabellenStruktur({ format: verwendetesOcrErgebnis.format, inhalt: verwendetesOcrErgebnis.inhalt, monat }));
                }
              } else if (extr.art === "bild" && ocrOk) {
                tab = neutralisiereTabelleZellen(erkenneTabellenStruktur({ format: verwendetesOcrErgebnis.format, inhalt: verwendetesOcrErgebnis.inhalt, monat }));
              }
              const ent = tab && Array.isArray(tab.kopfzeile) && tab.kopfzeile.length > 0
                ? zuordnenDienstplanEntwurf(tab, mandant, { monat })
                : null;
              return { tabelle: tab, entwurf: ent };
            },
          });
          if (mappingErg.fehlerAntwort) return mappingErg.fehlerAntwort;
          lokaleAuswertung = Object.freeze({
            ...lokaleAuswertung,
            pruefart: sidecarMeta.pruefart,
            clamavAktiv: sidecarMeta.clamavAktiv,
            ...(mappingErg.gespeicherteZuordnungen ? { gespeicherteZuordnungen: mappingErg.gespeicherteZuordnungen } : {}),
          });
          const gesamtHinweis = sidecarMeta.sidecarHinweis
            || (ocrSidecarMeta && ocrSidecarMeta.ocrFehlerCode === "UPLOAD_METADATEN"
              ? OCR_METADATEN_HINWEIS
              : (ocrSidecarMeta && ocrSidecarMeta.ocrSidecarCode === SIDECAR_CODES.SEITENLIMIT
                ? OCR_SEITENLIMIT_HINWEIS
                : (ocrSidecarMeta && ocrSidecarMeta.ocrSidecarRueckfall ? SIDECAR_RUECKFALL_HINWEIS : null)));
          return antwort({
            ...geprueft,
            scanStatus: "geprueft",
            ...sidecarMeta,
            ...(ocrSidecarMeta || {}),
            sidecarHinweis: gesamtHinweis,
            verarbeitungsweg: "lokal_0eur",
            keineExterneUebertragung: true,
            monatsbudget: 0,
            uebernahmeModus: "nur_vorschau",
            ueberschreibtProduktivplan: false,
            dsfaLokalVorbehalt: !dsfaFreigabe,
            dsfaHinweis: dsfaFreigabe ? null : DSFA_LOKAL_VORBEHALT_HINWEIS,
            lokaleAuswertung,
          }, 201);
        }
        const antwortDaten = { ...eintrag, scanStatus: "ausstehend" };
        if (lokalAdapter && lokalAdapter.bereit === true) {
          const lokalMandant = /^[0-9a-f]{12,64}$/.test(sitzungKern.betrieb)
            ? sitzungKern.betrieb
            : createHash("sha256").update(String(sitzungKern.betrieb)).digest("hex").slice(0, 24);
          const monatHeader = (req.headers.get("x-altplan-monat") || "").trim();
          const monat = /^\d{4}-(0[1-9]|1[0-2])$/.test(monatHeader) ? monatHeader : null;
          let lokalErg;
          try {
            lokalErg = await lokalAdapter.auswerten({ mime, bytes, mandant: lokalMandant });
          } catch (e) {
            try {
              await aktiverDienst.verwerfen(sitzungKern, eintrag.id, { anlass: "abbruch" });
            } catch {
              /* Best-Effort: verhindert verwaiste Quarantäne-Einträge nach 503 */
            }
            const code = e instanceof LokaleVerarbeitungFehler ? e.code : "LOKAL_FEHLER";
            return antwort({
              fehler: "Lokale Dokumentenverarbeitung derzeit nicht verfügbar.",
              code,
            }, 503);
          }
          const tabelle = erkenneTabellenStruktur(lokalErg);
          const entwurf = zuordnenDienstplanEntwurf(tabelle, mandant, { monat });
          const plausibilitaet = pruefeAltplanPlausibilitaet(entwurf, mandant);
          const mappingErg = await gespeicherteZuordnungenAufloesen(req, {
            storeHolen,
            sitzungKern,
            mandant,
            aktiverDienst,
            eintragId: eintrag.id,
            tabelleErstellen: () => ({ tabelle, entwurf }),
          });
          if (mappingErg.fehlerAntwort) return mappingErg.fehlerAntwort;
          const gespeicherteZuordnungen = mappingErg.gespeicherteZuordnungen;
          antwortDaten.lokaleAuswertung = {
            verarbeitungsweg: "lokal_0eur",
            quelle: lokalErg && typeof lokalErg.quelle === "string" ? lokalErg.quelle : null,
            format: tabelle.format,
            spaltenAnzahl: tabelle.spaltenAnzahl,
            vorschauHash: entwurf.vorschauHash,
            zuordnungenAnzahl: entwurf.zuordnungen.length,
            unbekanntePersonenAnzahl: entwurf.unbekanntePersonen.length,
            unbekannteDiensteAnzahl: entwurf.unbekannteDienste.length,
            plausibel: plausibilitaet.plausibel,
            fehlerAnzahl: plausibilitaet.fehler.length,
            warnungenAnzahl: plausibilitaet.warnungen.length,
            ...(gespeicherteZuordnungen ? { gespeicherteZuordnungen } : {}),
          };
        }
        return antwort(antwortDaten, 201);
      }

      if (aktionMatch) {
        const id = aktionMatch[1];
        const aktion = aktionMatch[2];
        const [globalNot, betriebNot, betriebEinst] = await Promise.all([
          leseGlobalNotschalter(store),
          leseBetriebNotschalter(store, mHash),
          leseBetriebEinstellung(store, mHash),
        ]);
        if (globalNot.gesperrt) {
          return antwort({
            fehler: "Dokumentenverarbeitung ist durch den Betreiber vorübergehend gesperrt.",
            code: "DOK_GLOBAL_NOTSCHALTER",
          }, 503);
        }
        if (betriebNot.gesperrt) {
          return antwort({
            fehler: "Dokumentenverarbeitung ist für diesen Betrieb vorübergehend gesperrt.",
            code: "DOK_BETRIEB_NOTSCHALTER",
          }, 503);
        }
        if (aktion === "freigeben") {
          if (!betriebEinst.aktiviert) {
            return antwort({
              fehler: "Dokumentenverarbeitung ist für diesen Betrieb deaktiviert.",
              code: "DOK_BETRIEB_DEAKTIVIERT",
            }, 403);
          }
          if (lokalModus && erzwingeDsfaLokal && !dsfaFreigabe) {
            return antwort({
              fehler: "Upload ist derzeit nicht freigegeben.",
              code: "UPLOAD_DSFA_AUSSTEHEND",
              dsfaFreigabe,
            }, 503);
          }
          const ergebnis = await aktiverDienst.freigeben(sitzungKern, id);
          return antwort({
            id: ergebnis.id,
            zustand: ergebnis.zustand,
            typ: ergebnis.typ,
            groesse: ergebnis.groesse,
            grund: ergebnis.grund,
            ablauf: ergebnis.ablauf,
          });
        }

        /* POST /api/altplan-upload/:id/uebernommen:
           - Ohne Rumpf: bestehender F7B-Vertrag (`bytes: null`, exakt 6 Metadatenfelder).
           - Mit JSON-Rumpf (`vorgang`, `bestaetigung`, `momentaufnahme`): E26-D/E26-E
             bestätigte Übernahme als Entwurf über `schichtUebernehmen` (`nurBestaetigt: true`,
             keine Auto-Veröffentlichung, keine Änderung abgeschlossener Pläne, keine
             Auto-Konten/Einladungen). `bytes: null` wird NUR nach erfolgreicher Speicherung gesetzt! */
        let rohText = "";
        try { rohText = (await req.text()).trim(); } catch { return antwort({ fehler: "Anfrage nicht lesbar.", code: "UPLOAD_EINGABE" }, 400); }
        if (rohText.length > 0) {
          let rumpf;
          try { rumpf = JSON.parse(rohText); } catch { return antwort({ fehler: "Ungültiges JSON im Anfragekörper.", code: "UPLOAD_EINGABE" }, 400); }
          if (!rumpf || typeof rumpf !== "object" || Array.isArray(rumpf)) {
            return antwort({ fehler: "Anfragekörper muss ein JSON-Objekt sein.", code: "UPLOAD_EINGABE" }, 400);
          }
          const proto = Object.getPrototypeOf(rumpf);
          if ((proto !== Object.prototype && proto !== null)
            || Object.getOwnPropertyNames(rumpf).some((k) => !ERLAUBTE_UEBERNAHME_FELDER.has(k))) {
            return antwort({ fehler: "Unzulässige Felder im Anfragekörper.", code: "UPLOAD_EINGABE" }, 400);
          }
          if (!rumpf.vorgang || typeof rumpf.vorgang !== "object" || !rumpf.momentaufnahme || typeof rumpf.bestaetigung !== "string") {
            return antwort({ fehler: "Unvollständige Übernahmeangaben.", code: "UPLOAD_EINGABE" }, 400);
          }
          const besitz = rumpf.vorgang.besitz;
          if (!besitz || typeof besitz !== "object"
            || String(besitz.raum) !== String(s.bestand)
            || String(besitz.mandantId) !== String(mandant.id)) {
            return antwort({ fehler: "Ungültiger Mandantenbezug für die Übernahme.", code: "UPLOAD_ROLLE" }, 403);
          }
          /* Prüft vor der Entwurfsspeicherung Zustand, Frist und Hash-Integrität, ohne Bytes zu löschen. */
          await aktiverDienst.freigegebenenInhalt(sitzungKern, id);
          const uebErg = await schichtUebernehmen({
            store,
            sitzung: s,
            vorgang: rumpf.vorgang,
            bestaetigung: rumpf.bestaetigung,
            momentaufnahme: rumpf.momentaufnahme,
            planRevision: rumpf.planRevision ?? null,
            nurBestaetigt: true,
            protokolliere: (art, zusatz) => protokoll(art, mHash.slice(0, 12), "dok.uebernahme", zusatz).catch(() => {}),
          });
          if (!uebErg || uebErg.ok !== true) {
            return antwort({
              fehler: (uebErg && uebErg.nachricht) || "Entwurf konnte nicht gespeichert werden.",
              code: (uebErg && uebErg.code) || "UPLOAD_INTERN",
            }, (uebErg && uebErg.status) || 409);
          }
          let ergebnis;
          try {
            ergebnis = await aktiverDienst.uebernommen(sitzungKern, id);
          } catch {
            return antwort({
              fehler: "Entwurf gespeichert, Originalbereinigung jedoch fehlgeschlagen.",
              code: "UPLOAD_INTERN",
              entwurfGespeichert: true,
            }, 500);
          }
          return antwort({
            id: ergebnis.id,
            zustand: ergebnis.zustand,
            typ: ergebnis.typ,
            groesse: ergebnis.groesse,
            grund: ergebnis.grund,
            ablauf: ergebnis.ablauf,
            entwurf: true,
            veroeffentlicht: false,
            planStatus: "entwurf",
            stand: uebErg.stand ?? null,
          });
        }
        const ergebnis = await aktiverDienst.uebernommen(sitzungKern, id);
        return antwort({
          id: ergebnis.id,
          zustand: ergebnis.zustand,
          typ: ergebnis.typ,
          groesse: ergebnis.groesse,
          grund: ergebnis.grund,
          ablauf: ergebnis.ablauf,
        });
      }

      const id = objektMatch[1];
      if (method === "GET") {
        const eintrag = await aktiverDienst.lesen(sitzungKern, id);
        return antwort(eintrag);
      }
      const verworfen = await aktiverDienst.verwerfen(sitzungKern, id);
      return antwort(verworfen);
    } catch (e) {
      if (e instanceof UploadFehler) return uploadFehlerAntwort(e, istLokalAktiv());
      try { await fehlerZaehlen(storeHolen(), "upload_fehler"); } catch { /* Best-Effort */ }
      if (voruebergehend(e)) return antwort({ fehler: "Gerade nicht möglich. Bitte gleich noch einmal." }, 503);
      await protokoll("fehler", "altplanupload", "altplanupload", "Fehler im Altplan-Upload").catch(() => {});
      return antwort({ fehler: "Serverfehler", text: "Das hat nicht geklappt. Versuch es noch einmal." }, 500);
    }
  }
  return Object.freeze(Object.assign(altplanUploadBehandeln, {
    aufraeumen: fuehreAufraeumenAus,
    aufraeumenStoppen,
    aufraeumIntervallMs: () => aufraeumIntervallMs,
  }));
}

export async function zaehleQuarantaeneVorgaenge(store, jetztMs) {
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

// Liest die DOK-Schalter (inkl. CENTRIC_DOK_DSFA_FREIGABE) einmalig beim Prozessstart (kein dsfaFreigabe in o → nutztUmgebungsLokalModus intakt).
export default erzeugeAltplanUploadHandler();

export const config = {
  path: ["/api/altplan-upload/status", "/api/altplan-upload/betrieb-einstellung", "/api/altplan-upload", "/api/altplan-upload/*"],
  rumpfMaxJeWeg: {
    [STATUS_PFAD]: 4 * 1024,
    [BETRIEB_EINSTELLUNG_PFAD]: 4 * 1024,
    [BASIS_PFAD]: UPLOAD_GRENZEN.bytesMax,
    "/api/altplan-upload/*": 4 * 1024,
  },
  ohneSitzungMax: 4 * 1024,
  lesegrenze: true,
  aktiv: (pfad) => (
    pfad === STATUS_PFAD || pfad === BETRIEB_EINSTELLUNG_PFAD
      ? true
      : (altplanUploadFreigegeben() || istAltplanUploadLokalAktiv())
  ),
};
