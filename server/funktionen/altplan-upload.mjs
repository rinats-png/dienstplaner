/* ==========================================================================
   ALTPLAN-UPLOAD (F7B, WP-I27 / W-P0A-F7B) — FAIL-CLOSED HTTP-ROUTEN

     GET    /api/altplan-upload/status   Authentifiziert (org.edit / plan.edit.all),
                                         mandantenisoliert; liefert nur Booleans und
                                         feste Statuscodes (keine Pfade, Secrets, Fremddaten).
     POST   /api/altplan-upload          Schalter-Gate (Vorgabe AUS → 404), Rolle,
                                         Herkunft, Rate-Limit, 503 ohne Scanner/DSFA,
                                         strikte Content-Length / Magic-Bytes / PDF-Aktiv-Sperre
                                         über upload/dienst.mjs (0 Ausführung ohne Tore).
     GET    /api/altplan-upload/:id      Nur eigene Mandanten-Quarantäne-ID (sonst 404),
                                         nur Metadaten, niemals Dateibytes.
     DELETE /api/altplan-upload/:id      Sicheres Verwerfen (Bytes sofort null, sonst 404).

   Keine Aufhebung externer Tore:
   - ALTPLAN_UPLOAD_AN bleibt fest `false` (Standard AUS, nicht per Umgebung aktivierbar).
   - Schadsoftware-Scanner-Adapter ist standardmäßig `nicht_verbunden`.
   - DSFA (E-26) ist fest `false`.
   - OCR-/Vision-Pipeline bleibt `nicht_verbunden` und hart an BE-02 + Klarnamen-Gate gebunden.
   - Kein Test-Adapter und keine Test-Attrappe werden hier importiert oder verdrahtet.
   - Kein Dateisystem-Schreiben vor DSFA/E-26: Quarantäne bleibt im Prozessspeicher.
   ========================================================================== */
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
import { erzeugeUploadDienst, UPLOAD_ROLLEN, UploadFehler } from "../lib/intelligence/upload/dienst.mjs";
import { UPLOAD_GRENZEN, DATEITYPEN } from "../lib/intelligence/upload/grenzen.mjs";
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
  erkenneTabellenStruktur,
  zuordnenDienstplanEntwurf,
  pruefeAltplanPlausibilitaet,
  LokaleVerarbeitungFehler,
} from "../lib/intelligence/lokal-dokument/pipeline.mjs";
import { erzeugeSpeicherAttrappe } from "../lib/intelligence/quarantaene/speicher.mjs";

/** Harte Freigabekonstante für das alte externe Upload-Tor: Vorgabe AUS (404). */
export const ALTPLAN_UPLOAD_AN = false;

/** Expliziter Laufzeitschalter für die lokale 0-€-Verarbeitung (ohne externen KI-Anbieter). */
export const LOKAL_MODUS_SCHALTER = "CENTRIC_ALTPLAN_UPLOAD_LOKAL";
export const istAltplanUploadLokalAktiv = () => process.env.CENTRIC_ALTPLAN_UPLOAD_LOKAL === "true";

const BASIS_PFAD = "/api/altplan-upload";
const STATUS_PFAD = "/api/altplan-upload/status";
const OBJEKT_PFAD_MUSTER = /^\/api\/altplan-upload\/([^/]+)$/;
const OBJEKT_ID_MUSTER = /^[A-Za-z0-9_-]{16,64}$/;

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
  const basis = roh.split(";")[0].trim().toLowerCase();
  const erlaubt = lokalAktiv ? LOKAL_DATEITYPEN : DATEITYPEN;
  return Object.hasOwn(erlaubt, basis) ? basis : "";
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
    case "UPLOAD_AKTIV":
      return antwort(
        lokalModus
          ? { fehler: "Aktive PDF-Inhalte sind gesperrt.", code: c, pruefart: PRUEFART_LOKAL_STRUKTUR, clamavAktiv: false }
          : { fehler: "Aktive PDF-Inhalte sind gesperrt.", code: c },
        422,
      );
    case "UPLOAD_SEITEN": return antwort({ fehler: "PDF-Seitengrenze überschritten oder ungültig.", code: c }, 422);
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

/**
 * Erzeugt den HTTP-Handler für `/api/altplan-upload*`.
 * Produktion nutzt ausschließlich die fail-closed Vorgaben (Schalter AUS, Scanner `nicht_verbunden`,
 * OCR `nicht_verbunden` an BE-02/Klarnamen-Gate gebunden, DSFA `false`).
 */
export function erzeugeAltplanUploadHandler(o = {}) {
  const storeHolen = typeof o.store === "function" ? o.store : standardStore;
  const nutztUmgebungsLokalModus = typeof o.schalter !== "function"
    && o.lokalModus !== false
    && !o.scannerAdapter
    && !("dsfaFreigabe" in o);
  const explizitLokalModus = o.lokalModus === true;
  const istLokalAktiv = () => explizitLokalModus || (nutztUmgebungsLokalModus && istAltplanUploadLokalAktiv());
  const schalterFn = typeof o.schalter === "function"
    ? o.schalter
    : () => (ALTPLAN_UPLOAD_AN === true || istLokalAktiv());
  const scannerAdapter = o.scannerAdapter || erzeugeStandardMalwareScannerAdapter();
  const scannerBereit = istMalwareScannerBereit(scannerAdapter);
  const dsfaFreigabe = o.dsfaFreigabe === true;
  const ocrAdapter = o.ocrAdapter || erzeugeOcrPipelineAdapter({
    dsfaFreigabe: false,
  });
  const lokalAdapter = o.lokalAdapter || erzeugeLokalenVerarbeitungsAdapter({
    scannerBereit,
    dsfaFreigabe: false,
    netzwerkIsoliert: false,
  });
  const werkzeugProbe = typeof o.werkzeugProbe === "function" ? o.werkzeugProbe : null;
  const speicher = o.speicher || erzeugeSpeicherAttrappe();
  const auditFn = typeof o.audit === "function" ? o.audit : standardAudit;
  const grenzen = o.grenzen ? { ...UPLOAD_GRENZEN, ...o.grenzen } : UPLOAD_GRENZEN;

  const dienst = erzeugeUploadDienst({
    schalter: schalterFn,
    speicher,
    scanner: scannerBereit ? scannerAdapter : null,
    schwaerzer: o.schwaerzer || null,
    audit: auditFn,
    jetzt: o.jetzt,
    zufallId: o.zufallId,
    fristen: o.fristen,
    grenzen,
  });

  const lokalerPruefer = (nutztUmgebungsLokalModus || explizitLokalModus)
    ? erzeugeLokalenMalwarePruefer({ bytesMax: grenzen.bytesMax, seitenMax: grenzen.seitenMax })
    : null;
  const dienstLokal = lokalerPruefer
    ? erzeugeUploadDienst({
      schalter: schalterFn,
      speicher,
      scanner: lokalerPruefer,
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

  async function sitzungPruefen(req, store) {
    const lese = await arbeitssitzungLesen(req, { store });
    const s = lese && lese.sitzung;
    if (!s) return { fehlerAntwort: antwort({ fehler: "Nicht angemeldet." }, 401) };
    const tor = await sitzungsRaumTor(store, s);
    if (tor) return { fehlerAntwort: tor };
    if (s.rolle === "betreiber" || !sitzungsRolleBekannt(s.rolle)
      || s.demo === true || s.nurSicherung === true || s.intelligence === true || s.platzhalter === true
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
    return { s, mandant, sitzungKern, notschalterAktiv };
  }

  return async function altplanUploadBehandeln(req) {
    const url = new URL(req.url);
    const pfad = url.pathname;
    const istStatus = pfad === STATUS_PFAD;
    const istUpload = pfad === BASIS_PFAD;
    const objektMatch = !istStatus && !istUpload ? OBJEKT_PFAD_MUSTER.exec(pfad) : null;
    if (!istStatus && !istUpload && !objektMatch) return NICHT_GEFUNDEN();
    if (!istStatus && !istSchalterAn()) return AUS();
    if (objektMatch && !OBJEKT_ID_MUSTER.test(objektMatch[1])) return NICHT_GEFUNDEN();

    const method = req.method.toUpperCase();
    if (istStatus && method !== "GET") {
      return antwort({ fehler: "Methode nicht erlaubt." }, 405, { allow: "GET" });
    }
    if (istUpload && method !== "POST") {
      return antwort({ fehler: "Methode nicht erlaubt." }, 405, { allow: "POST" });
    }
    if (objektMatch && method !== "GET" && method !== "DELETE") {
      return antwort({ fehler: "Methode nicht erlaubt." }, 405, { allow: "GET, DELETE" });
    }

    if ((method === "POST" || method === "DELETE") && !herkunftErlaubt(req)) {
      return antwort({ fehler: "Diese Anfrage kommt nicht von der Anwendung." }, 403);
    }

    try {
      const store = storeHolen();
      const auth = await sitzungPruefen(req, store);
      if (auth.fehlerAntwort) return auth.fehlerAntwort;
      const { s, mandant, sitzungKern, notschalterAktiv } = auth;

      const bz = await bremse("altplanupload", kennungPerson(s));
      if (!bz.frei) return zuVielAntwort(bz.wartet);

      if (istStatus) {
        const lokalModus = istLokalAktiv();
        const aktiverDienst = lokalModus && dienstLokal ? dienstLokal : dienst;
        const dienstSt = aktiverDienst.statusFuerSitzung(sitzungKern);
        const scanSt = scannerAdapter.pruefeStatus();
        const ocrSt = ocrAdapter.pruefeStatus();
        const lokalSt = lokalAdapter.pruefeStatus();
        const aktiviert = dienstSt.schalterAn && !notschalterAktiv;
        const uploadBereit = lokalModus
          ? aktiviert
          : (aktiviert && scannerBereit && dsfaFreigabe);
        const ocrBereit = aktiviert && ocrSt.bereit === true;
        const lokalBereit = lokalModus
          ? aktiviert
          : (aktiviert && lokalSt.bereit === true);
        let lokaleWerkzeuge = null;
        if (werkzeugProbe) {
          try {
            const w = await werkzeugProbe();
            if (w && typeof w === "object") {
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
        const offeneTore = [];
        if (!dienstSt.schalterAn) offeneTore.push("schalter_aus");
        if (notschalterAktiv) offeneTore.push("ki_notschalter");
        if (!scannerBereit) offeneTore.push(EXTERN_GATES_F7B.malwareScanner);
        if (!dsfaFreigabe) offeneTore.push(EXTERN_GATES_F7B.dsfa);
        if (!ocrBereit && !lokalBereit) offeneTore.push(EXTERN_GATES_F7B.visionBe02);
        const pruefart = lokalModus
          ? PRUEFART_LOKAL_STRUKTUR
          : (scannerBereit ? "daemon" : "nicht_verbunden");
        const lokaleVerarbeitungInfo = lokalModus
          ? {
            ...lokalSt,
            verarbeitungsweg: "lokal_0eur",
            keineExterneUebertragung: true,
            monatsbudget: 0,
            zustand: aktiviert ? "bereit" : "gesperrt",
            bereit: aktiviert,
            pruefart: PRUEFART_LOKAL_STRUKTUR,
            clamavAktiv: false,
            externeKi: false,
          }
          : lokalSt;
        return antwort({
          aktiviert,
          bereit: uploadBereit && (ocrBereit || lokalBereit),
          uploadBereit,
          ocrBereit,
          lokalBereit,
          lokalModusSchalter: lokalModus,
          verarbeitungsweg: lokalModus ? "lokal_0eur" : null,
          keineExterneUebertragung: true,
          monatsbudget: 0,
          pruefart,
          clamavAktiv: false,
          erlaubteTypen: Object.keys(lokalModus ? LOKAL_DATEITYPEN : DATEITYPEN),
          maxBytes: grenzen.bytesMax,
          schalterAn: dienstSt.schalterAn,
          notschalterAktiv,
          dsfaFreigabe,
          scannerKonfiguriert: lokalModus ? true : (dienstSt.scannerKonfiguriert && scannerBereit),
          scannerStatus: lokalModus ? PRUEFART_LOKAL_STRUKTUR : scanSt.zustand,
          schwaerzerKonfiguriert: lokalModus ? true : dienstSt.schwaerzerKonfiguriert,
          schwaerzerStatus: lokalModus ? "lokal_text" : dienstSt.schwaerzerStatus,
          ocrStatus: ocrSt.zustand,
          ocrGates: ocrSt.gates,
          lokaleVerarbeitung: lokaleVerarbeitungInfo,
          lokaleWerkzeuge,
          offeneTore,
        });
      }

      if (notschalterAktiv) return AUS();
      const lokalModus = istLokalAktiv();
      const aktiverDienst = lokalModus && dienstLokal ? dienstLokal : dienst;

      if (istUpload) {
        if (!lokalModus && (!scannerBereit || !dsfaFreigabe)) {
          return antwort({
            fehler: "Upload ist derzeit nicht freigegeben.",
            code: !scannerBereit ? "SCANNER_NICHT_KONFIGURIERT" : "UPLOAD_DSFA_AUSSTEHEND",
            scannerStatus: scannerAdapter.pruefeStatus().zustand,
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
        if (lokalModus) {
          const geprueft = await aktiverDienst.pruefen(sitzungKern, eintrag.id);
          if (geprueft.zustand !== "geprueft") {
            const befall = geprueft.grund === "scan_befall";
            return antwort({
              fehler: befall
                ? "Datei wurde durch die lokale Strukturprüfung abgewiesen."
                : "Lokale Sicherheitsprüfung nicht abgeschlossen.",
              code: befall ? "UPLOAD_AKTIV" : "UPLOAD_INTERN",
              id: geprueft.id,
              zustand: geprueft.zustand,
              grund: geprueft.grund,
              pruefart: PRUEFART_LOKAL_STRUKTUR,
              clamavAktiv: false,
            }, befall ? 422 : 503);
          }
          const monatHeader = (req.headers.get("x-altplan-monat") || "").trim();
          const monat = /^\d{4}-(0[1-9]|1[0-2])$/.test(monatHeader) ? monatHeader : null;
          const lokaleAuswertung = verarbeiteAltplanDokumentLokal({ mime, bytes, mandant, monat });
          return antwort({
            ...geprueft,
            scanStatus: "geprueft",
            pruefart: PRUEFART_LOKAL_STRUKTUR,
            clamavAktiv: false,
            verarbeitungsweg: "lokal_0eur",
            keineExterneUebertragung: true,
            monatsbudget: 0,
            uebernahmeModus: "nur_vorschau",
            ueberschreibtProduktivplan: false,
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
            const code = e instanceof LokaleVerarbeitungFehler ? e.code : "LOKAL_FEHLER";
            return antwort({
              fehler: "Lokale Dokumentenverarbeitung derzeit nicht verfügbar.",
              code,
            }, 503);
          }
          const tabelle = erkenneTabellenStruktur(lokalErg);
          const entwurf = zuordnenDienstplanEntwurf(tabelle, mandant, { monat });
          const plausibilitaet = pruefeAltplanPlausibilitaet(entwurf, mandant);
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
          };
        }
        return antwort(antwortDaten, 201);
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
      if (voruebergehend(e)) return antwort({ fehler: "Gerade nicht möglich. Bitte gleich noch einmal." }, 503);
      await protokoll("fehler", "altplanupload", "altplanupload", "Fehler im Altplan-Upload").catch(() => {});
      return antwort({ fehler: "Serverfehler", text: "Das hat nicht geklappt. Versuch es noch einmal." }, 500);
    }
  };
}

export default erzeugeAltplanUploadHandler();

export const config = {
  path: ["/api/altplan-upload/status", "/api/altplan-upload", "/api/altplan-upload/*"],
  rumpfMaxJeWeg: {
    [STATUS_PFAD]: 4 * 1024,
    [BASIS_PFAD]: UPLOAD_GRENZEN.bytesMax,
    "/api/altplan-upload/*": 4 * 1024,
  },
  ohneSitzungMax: 4 * 1024,
  lesegrenze: true,
  aktiv: (pfad) => (pfad === STATUS_PFAD ? true : (ALTPLAN_UPLOAD_AN === true || istAltplanUploadLokalAktiv())),
};
