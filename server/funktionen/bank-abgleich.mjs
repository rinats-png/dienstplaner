/* ==========================================================================
   BANK- / SEPA- / ABGLEICH-VERWALTUNG (W11-UI, § 5.6)

   Eigenständige Betreiber-API auf Basis bestehender Sicherungs-, 2FA- und
   Rechnungsbausteine:
     - Liest `zahlung:zustand` ausschließlich lesend (kein paralleles Buchhaltungs-
       oder Rechnungssystem).
     - Speichert Vorschau-Läufe, Import-Metadaten, Abgleichs- und Auditdaten
       Mutex-serialisiert unter `bank:abgleich:zustand`.
     - Injizierbare Abhängigkeiten (`erzeugeBankAbgleichHandler(deps)`) für
       die spätere Anbindung von `server/lib/bank/*` (PR #921).
     - Harte Sperren bleiben strikt geschlossen:
         LIVE_ZAHLUNG_FREIGEGEBEN = false
         SEPA_AUTO_EINZUG_ERLAUBT = false
         BUCHUNG_AKTIV            = false
         SELBSTBUCHUNG_FREIGEGEBEN = false
       Live-Übertragungen und automatische Einzüge werden immer mit 403
       (`LIVE_GESPERRT`) abgewiesen.
     - Manueller XML-Import arbeitet fail-closed: ohne injizierten Parser -> 503
       (`PARSER_NICHT_VERFUEGBAR`), bei XXE/Übergröße/Defekt -> 422/413.
     - Keine Klartext-IBAN, keine BIC, keine Secrets in Zustand, Logs oder Antworten.
   ========================================================================== */

import { createHash, randomBytes } from "node:crypto";
import { getStore } from "../lib/ablage.mjs";
import { arbeitssitzungLesen } from "../lib/arbeitssitzung.mjs";
import { voruebergehend } from "../lib/bestand.mjs";
import { betreiberPflicht, betreiberFaktorFrisch } from "../lib/betreiber-zweifaktor.mjs";
import { sitzungBeenden, merkmalAus } from "../lib/sitzungen.mjs";
import { bremse, kennungPerson, herkunftErlaubt, zuVielAntwort, protokoll } from "../lib/schutz.mjs";
import { zuTief, zuTiefRumpf } from "../lib/rumpftiefe.mjs";
import { LIVE_ZAHLUNG_FREIGEGEBEN, BUCHUNG_AKTIV } from "../lib/zahlungsadapter.mjs";
import { SEPA_AUTO_EINZUG_ERLAUBT } from "../lib/sepa-mandat.mjs";
import { SELBSTBUCHUNG_FREIGEGEBEN } from "../lib/selbstbuchung.mjs";
import { zahlungLesen } from "./zahlungsstatus.mjs";

export const BANK_ABGLEICH_SCHLUESSEL = "bank:abgleich:zustand";
export const BANK_ABGLEICH_VERSION = 1;

export const BANK_ABGLEICH_PFADE = Object.freeze([
  "/api/bank-abgleich/uebersicht",
  "/api/bank-abgleich/lauf-vorbereiten",
  "/api/bank-abgleich/import",
  "/api/bank-abgleich/klaeren",
  "/api/bank-abgleich/status",
]);

export const BANK_FORMATE = Object.freeze([
  "camt.052",
  "camt.053",
  "camt.054",
  "pain.002",
]);

export const BANK_SPERREN = Object.freeze({
  LIVE_ZAHLUNG_FREIGEGEBEN: LIVE_ZAHLUNG_FREIGEGEBEN === true,
  SEPA_AUTO_EINZUG_ERLAUBT: SEPA_AUTO_EINZUG_ERLAUBT === true,
  BUCHUNG_AKTIV: BUCHUNG_AKTIV === true,
  SELBSTBUCHUNG_FREIGEGEBEN: SELBSTBUCHUNG_FREIGEGEBEN === true,
});

export const JSON_MAX_BYTES = 64 * 1024;
export const XML_MAX_BYTES = 512 * 1024;
export const IMPORT_JSON_MAX_BYTES = 768 * 1024;
export const BEGRUENDUNG_MIN = 10;
export const BEGRUENDUNG_MAX = 500;
const LAEUFE_MAX = 200;
const IMPORTE_MAX = 200;
const EINGAENGE_MAX = 500;
const EINZUEGE_MAX = 500;
const UNGEKLAERT_MAX = 500;
const RUECKLAST_MAX = 500;
const AUDIT_MAX = 500;
const LISTE_AUSGABE_MAX = 100;

const PFAD_MENGE = new Set(BANK_ABGLEICH_PFADE);
const FORMAT_MENGE = new Set(BANK_FORMATE);
const VERBOTENE_SCHLUESSEL = new Set(["__proto__", "constructor", "prototype"]);
const ID_RE = /^[A-Za-z0-9._:-]{1,80}$/;
const MONAT_RE = /^(\d{4})-(\d{2})$/;
const TAG_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
const STEUERZEICHEN_RE = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/; // eslint-disable-line no-control-regex
const IBAN_MUSTER_RE = /\b[A-Z]{2}\d{2}(?:[ ]?[A-Z0-9]){11,30}\b/gi;
const XML_VERBOTEN_RE = /<!\s*(?:DOCTYPE|ENTITY)\b|\b(?:SYSTEM|PUBLIC)\s+["']/i;
const XML_START_RE = /^[\uFEFF\s]*<(?:[?]xml\b|[A-Za-z_][A-Za-z0-9_.:-]*[\s>/])/;
const DATEINAME_ERLAUBT_RE = /[^A-Za-z0-9._-]/g;

const istObjekt = (x) => !!x && typeof x === "object" && !Array.isArray(x);
const storeStandard = () => getStore({ name: "centric", consistency: "strong" });
const neueId = (praefix) => `${praefix}_${randomBytes(6).toString("hex")}`;
const jetztIsoStandard = () => new Date().toISOString(); // zeit-ok: Serverzeitstempel für Audit und Abgleich

const runde2 = (n) => (Number.isFinite(Number(n)) ? Math.round(Number(n) * 100) / 100 : 0);

function jsonAntwort(daten, status = 200, extraKopf = null) {
  return new Response(JSON.stringify(daten), {
    status,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "cache-control": "no-store",
      "x-content-type-options": "nosniff",
      ...(extraKopf || {}),
    },
  });
}

function fehler(status, code, text, extra = {}) {
  return jsonAntwort({ ok: false, code, fehler: text, ...extra }, status);
}

function methodenFehler(erlaubt) {
  return jsonAntwort({ ok: false, code: "METHODE_NICHT_ERLAUBT", fehler: "Methode nicht erlaubt." }, 405, {
    allow: erlaubt,
  });
}

function hatVerbotenenSchluessel(wert) {
  if (!wert || typeof wert !== "object") return false;
  const gesehen = new WeakSet();
  const stapel = [wert];
  while (stapel.length) {
    const x = stapel.pop();
    if (gesehen.has(x)) continue;
    gesehen.add(x);
    if (Array.isArray(x)) {
      for (const item of x) if (item && typeof item === "object") stapel.push(item);
    } else {
      for (const schl of Object.keys(x)) {
        if (VERBOTENE_SCHLUESSEL.has(schl)) return true;
        const v = x[schl];
        if (v && typeof v === "object") stapel.push(v);
      }
    }
  }
  return false;
}

function textBereinigen(wert, max = 300, min = 0) {
  if (typeof wert !== "string") return null;
  const t = wert.trim();
  if (t.length < min || t.length > max || STEUERZEICHEN_RE.test(t)) return null;
  return t.replace(IBAN_MUSTER_RE, "[IBAN-ENTFERNT]");
}

function dateinameBereinigen(wert) {
  if (typeof wert !== "string") return "manuell.xml";
  const basis = wert.split(/[/\\]/).pop() || "";
  const sauber = basis.trim().replace(DATEINAME_ERLAUBT_RE, "_").slice(0, 120);
  return sauber || "manuell.xml";
}

function monatGueltig(s) {
  if (typeof s !== "string") return false;
  const m = MONAT_RE.exec(s);
  if (!m) return false;
  const mo = Number(m[2]);
  return Number(m[1]) >= 2000 && mo >= 1 && mo <= 12;
}

function datumKurz(wert) {
  if (typeof wert !== "string") return "";
  const kopf = wert.slice(0, 10);
  return TAG_RE.test(kopf) ? kopf : "";
}

function betragWert(wert) {
  const n = Number(wert);
  return Number.isFinite(n) && n >= 0 ? runde2(n) : 0;
}

function akteurHash(sitzung) {
  if (sitzung && typeof sitzung.konto === "string" && sitzung.konto) {
    return `konto:${createHash("sha256").update(sitzung.konto).digest("hex").slice(0, 12)}`;
  }
  return "betreiber";
}

/* Harte Sperren können über `deps` niemals geöffnet werden (fail-closed). */
function sperrenStand() {
  return {
    LIVE_ZAHLUNG_FREIGEGEBEN: BANK_SPERREN.LIVE_ZAHLUNG_FREIGEGEBEN === true,
    SEPA_AUTO_EINZUG_ERLAUBT: BANK_SPERREN.SEPA_AUTO_EINZUG_ERLAUBT === true,
    BUCHUNG_AKTIV: BANK_SPERREN.BUCHUNG_AKTIV === true,
    SELBSTBUCHUNG_FREIGEGEBEN: BANK_SPERREN.SELBSTBUCHUNG_FREIGEGEBEN === true,
  };
}

function liveUebertragungErlaubt() {
  const s = sperrenStand();
  return s.LIVE_ZAHLUNG_FREIGEGEBEN
    && s.SEPA_AUTO_EINZUG_ERLAUBT
    && s.BUCHUNG_AKTIV
    && s.SELBSTBUCHUNG_FREIGEGEBEN;
}

function bankanbindungErstellen(deps, depot) {
  const modusEingang = deps.modus === "test" ? "test" : "aus";
  const parserVerfuegbar = typeof deps.xmlParser === "function";
  const extraStatus = typeof deps.statusFn === "function" ? deps.statusFn(depot) : null;
  const verifizierung = extraStatus && typeof extraStatus.verifizierungsstatus === "string"
    && ["unbestaetigt", "test_bereit"].includes(extraStatus.verifizierungsstatus)
    ? extraStatus.verifizierungsstatus
    : "unbestaetigt";
  return {
    bank: "GRENKE Business",
    protokoll: "EBICS 3.0",
    verifizierungsstatus: verifizierung,
    modus: liveUebertragungErlaubt() ? "aus" : modusEingang,
    sperren: sperrenStand(),
    liveUebertragungErlaubt: false,
    parserVerfuegbar,
    hinweis: "Bankanbindung im Fail-Closed-Modus. Es erfolgt keine automatische Live-Übertragung.",
  };
}

function freigabenErstellen(parserVerfuegbar) {
  return {
    technisch: [
      {
        id: "tech-bank-adapter",
        bezeichnung: "Bank-/EBICS-Adapter & Parser (PR #920 / #921)",
        status: parserVerfuegbar ? "test_bereit" : "offen",
      },
      {
        id: "tech-harte-sperren",
        bezeichnung: "Harte Zahlungssperren im Quellcode geschlossen",
        status: liveUebertragungErlaubt() ? "pruefen" : "geschlossen",
      },
    ],
    persoenlich: [
      {
        id: "pers-live-freigabe",
        bezeichnung: "Persönliche Betreiberfreigabe für Live-Zahlungen",
        status: "offen",
      },
      {
        id: "pers-auto-einzug",
        bezeichnung: "Persönliche Freigabe für automatischen SEPA-Einzug",
        status: "offen",
      },
      {
        id: "pers-recht",
        bezeichnung: "Rechts-/Datenschutzfreigabe & Go-Live-Abnahme",
        status: "offen",
      },
    ],
    bankseitig: [
      {
        id: "bank-ebics-vertrag",
        bezeichnung: "GRENKE Business / EBICS 3.0 Zugang (unbestätigt)",
        status: "unbestaetigt",
      },
      {
        id: "bank-schluessel",
        bezeichnung: "INI / HIA / HPB Schlüsselaustausch & Teilnehmerfreischaltung",
        status: "offen",
      },
      {
        id: "bank-glaeubiger",
        bezeichnung: "Aktive Gläubiger-ID & Lastschrift-Mandatsfreigabe",
        status: "offen",
      },
    ],
  };
}

function leeresBankDepot() {
  return {
    version: BANK_ABGLEICH_VERSION,
    zahlungslaeufe: [],
    einzuege: [],
    zahlungseingaenge: [],
    ruecklastschriften: [],
    ungeklaerte: [],
    importHistorie: [],
    letzterBankabruf: null,
    audit: [],
  };
}

function depotNormalisieren(roh) {
  if (!istObjekt(roh)) return leeresBankDepot();
  return {
    version: BANK_ABGLEICH_VERSION,
    zahlungslaeufe: Array.isArray(roh.zahlungslaeufe) ? roh.zahlungslaeufe.filter(istObjekt) : [],
    einzuege: Array.isArray(roh.einzuege) ? roh.einzuege.filter(istObjekt) : [],
    zahlungseingaenge: Array.isArray(roh.zahlungseingaenge) ? roh.zahlungseingaenge.filter(istObjekt) : [],
    ruecklastschriften: Array.isArray(roh.ruecklastschriften) ? roh.ruecklastschriften.filter(istObjekt) : [],
    ungeklaerte: Array.isArray(roh.ungeklaerte) ? roh.ungeklaerte.filter(istObjekt) : [],
    importHistorie: Array.isArray(roh.importHistorie) ? roh.importHistorie.filter(istObjekt) : [],
    letzterBankabruf: istObjekt(roh.letzterBankabruf) ? roh.letzterBankabruf : null,
    audit: Array.isArray(roh.audit) ? roh.audit.filter(istObjekt) : [],
  };
}

/* Serialisierte Read-Modify-Write-Kette je Ablage-Wurzel (analog zahlungsstatus.mjs). */
const ketten = new Map();
function mutexFuer() {
  const schluessel = `bank::${process.env.CENTRIC_DATEN || "/data"}`;
  let k = ketten.get(schluessel);
  if (!k) {
    k = { p: Promise.resolve() };
    ketten.set(schluessel, k);
  }
  return k;
}

export async function bankAbgleichLesen(store = storeStandard()) {
  const roh = await store.get(BANK_ABGLEICH_SCHLUESSEL, { type: "json" });
  return depotNormalisieren(roh);
}

export function bankAbgleichAendern(store, fn) {
  const k = mutexFuer();
  const lauf = k.p.then(async () => {
    const depot = await bankAbgleichLesen(store);
    const vorher = JSON.stringify(depot);
    const ergebnis = await fn(depot);
    if (depot.zahlungslaeufe.length > LAEUFE_MAX) depot.zahlungslaeufe = depot.zahlungslaeufe.slice(-LAEUFE_MAX);
    if (depot.einzuege.length > EINZUEGE_MAX) depot.einzuege = depot.einzuege.slice(-EINZUEGE_MAX);
    if (depot.zahlungseingaenge.length > EINGAENGE_MAX) depot.zahlungseingaenge = depot.zahlungseingaenge.slice(-EINGAENGE_MAX);
    if (depot.ruecklastschriften.length > RUECKLAST_MAX) depot.ruecklastschriften = depot.ruecklastschriften.slice(-RUECKLAST_MAX);
    if (depot.ungeklaerte.length > UNGEKLAERT_MAX) depot.ungeklaerte = depot.ungeklaerte.slice(-UNGEKLAERT_MAX);
    if (depot.importHistorie.length > IMPORTE_MAX) depot.importHistorie = depot.importHistorie.slice(-IMPORTE_MAX);
    if (depot.audit.length > AUDIT_MAX) depot.audit = depot.audit.slice(-AUDIT_MAX);
    if (JSON.stringify(depot) !== vorher) {
      await store.setJSON(BANK_ABGLEICH_SCHLUESSEL, depot);
    }
    return ergebnis;
  });
  k.p = lauf.then(() => {}, () => {});
  return lauf;
}

function rechnungKurz(r) {
  return {
    id: String(r.id || ""),
    rechnungsNummer: String(r.rechnungsNummer || r.id || ""),
    mandantName: textBereinigen(String(r.mandantName || r.mandantId || "Unbekannt"), 160) || "Unbekannt",
    abrechnungsMonat: monatGueltig(r.abrechnungsMonat) ? r.abrechnungsMonat : datumKurz(r.datum).slice(0, 7),
    datum: datumKurz(r.datum),
    faelligAm: datumKurz(r.faelligAm),
    status: String(r.status || ""),
    bruttoEuro: betragWert(r.bruttoEuro),
    mahnstatus: String(r.mahnstatus || "keine"),
    istTestrechnung: r.istTestrechnung === true,
    grundcode: istObjekt(r.letzteRuecklastschrift) ? textBereinigen(String(r.letzteRuecklastschrift.grundcode || ""), 20) : null,
  };
}

function uebersichtAuswerten(rechnungen, bankDepot, heuteTag) {
  const offen = [];
  const bezahlt = [];
  const ueberfaellig = [];
  const ruecklastRechnungen = [];
  const naechsteFaelligkeiten = [];
  const monatsMap = new Map();

  const monatEintrag = (monat) => {
    const schl = monatGueltig(monat) ? monat : "unbekannt";
    let e = monatsMap.get(schl);
    if (!e) {
      e = {
        monat: schl,
        rechnungenAnzahl: 0,
        offenEuro: 0,
        bezahltEuro: 0,
        ruecklastschriftEuro: 0,
        eingaengeEuro: 0,
        gesamtEuro: 0,
      };
      monatsMap.set(schl, e);
    }
    return e;
  };

  for (const roh of rechnungen) {
    if (!istObjekt(roh) || !roh.id) continue;
    const r = rechnungKurz(roh);
    const m = monatEintrag(r.abrechnungsMonat);
    if (r.status !== "storniert") {
      m.rechnungenAnzahl += 1;
      m.gesamtEuro = runde2(m.gesamtEuro + r.bruttoEuro);
    }
    if (r.status === "offen") {
      offen.push(r);
      m.offenEuro = runde2(m.offenEuro + r.bruttoEuro);
      if (r.faelligAm) {
        naechsteFaelligkeiten.push({
          rechnungId: r.id,
          rechnungsNummer: r.rechnungsNummer,
          mandantName: r.mandantName,
          faelligAm: r.faelligAm,
          bruttoEuro: r.bruttoEuro,
          status: r.status,
          istUeberfaellig: Boolean(heuteTag && r.faelligAm < heuteTag),
        });
      }
    } else if (r.status === "ueberfaellig") {
      ueberfaellig.push(r);
      offen.push(r);
      m.offenEuro = runde2(m.offenEuro + r.bruttoEuro);
      if (r.faelligAm) {
        naechsteFaelligkeiten.push({
          rechnungId: r.id,
          rechnungsNummer: r.rechnungsNummer,
          mandantName: r.mandantName,
          faelligAm: r.faelligAm,
          bruttoEuro: r.bruttoEuro,
          status: r.status,
          istUeberfaellig: true,
        });
      }
    } else if (r.status === "bezahlt") {
      bezahlt.push(r);
      m.bezahltEuro = runde2(m.bezahltEuro + r.bruttoEuro);
    } else if (r.status === "ruecklastschrift") {
      offen.push(r);
      m.offenEuro = runde2(m.offenEuro + r.bruttoEuro);
      m.ruecklastschriftEuro = runde2(m.ruecklastschriftEuro + r.bruttoEuro);
      ruecklastRechnungen.push({
        id: `rl_re_${r.id}`,
        rechnungId: r.id,
        rechnungsNummer: r.rechnungsNummer,
        mandantName: r.mandantName,
        datum: (istObjekt(roh.letzteRuecklastschrift) && datumKurz(roh.letzteRuecklastschrift.datum)) || r.datum,
        grundcode: (istObjekt(roh.letzteRuecklastschrift) && textBereinigen(String(roh.letzteRuecklastschrift.grundcode || ""), 20)) || "unbekannt",
        betragEuro: r.bruttoEuro,
        mahnstatus: r.mahnstatus,
        hinweis: (istObjekt(roh.letzteRuecklastschrift) && textBereinigen(String(roh.letzteRuecklastschrift.hinweis || ""), 240)) || "",
        quelle: "zahlung:zustand",
      });
      if (r.faelligAm) {
        naechsteFaelligkeiten.push({
          rechnungId: r.id,
          rechnungsNummer: r.rechnungsNummer,
          mandantName: r.mandantName,
          faelligAm: r.faelligAm,
          bruttoEuro: r.bruttoEuro,
          status: r.status,
          istUeberfaellig: Boolean(heuteTag && r.faelligAm < heuteTag),
        });
      }
    }
  }

  for (const eing of bankDepot.zahlungseingaenge) {
    const mon = datumKurz(eing.datum).slice(0, 7);
    if (mon) {
      const m = monatEintrag(mon);
      m.eingaengeEuro = runde2(m.eingaengeEuro + betragWert(eing.betragEuro));
    }
  }

  const rlSchluessel = new Set(ruecklastRechnungen.map((x) => `${x.rechnungId}:${x.datum}:${x.grundcode}`));
  const ruecklastschriften = [...ruecklastRechnungen];
  for (const rl of bankDepot.ruecklastschriften) {
    const k = `${String(rl.rechnungId || "")}:${datumKurz(rl.datum)}:${String(rl.grundcode || "")}`;
    if (!rlSchluessel.has(k)) {
      rlSchluessel.add(k);
      ruecklastschriften.push(rl);
    }
  }

  naechsteFaelligkeiten.sort((a, b) => a.faelligAm.localeCompare(b.faelligAm));
  const monatlicheSummen = [...monatsMap.values()]
    .sort((a, b) => b.monat.localeCompare(a.monat))
    .slice(0, 24);

  const summe = (liste) => runde2(liste.reduce((s, x) => s + betragWert(x.bruttoEuro), 0));
  const eingereicht = bankDepot.einzuege.filter((e) => e.status === "eingereicht");
  const ausstehend = bankDepot.einzuege.filter((e) => e.status === "ausstehend" || e.status === "vorgemerkt");

  const zuordnungsZiele = rechnungen
    .filter((r) => istObjekt(r) && r.id && r.status !== "storniert")
    .slice(0, LISTE_AUSGABE_MAX)
    .map((r) => ({
      id: String(r.id),
      rechnungsNummer: String(r.rechnungsNummer || r.id),
      mandantName: textBereinigen(String(r.mandantName || r.mandantId || ""), 120) || "Unbekannt",
      bruttoEuro: betragWert(r.bruttoEuro),
      status: String(r.status || ""),
    }));

  return {
    rechnungen: {
      offen: offen.slice(0, LISTE_AUSGABE_MAX),
      bezahlt: bezahlt.slice(0, LISTE_AUSGABE_MAX),
      ueberfaellig: ueberfaellig.slice(0, LISTE_AUSGABE_MAX),
      ruecklastschrift: ruecklastRechnungen.slice(0, LISTE_AUSGABE_MAX),
      zusammenfassung: {
        anzahlGesamt: rechnungen.filter(istObjekt).length,
        anzahlOffen: offen.length,
        anzahlBezahlt: bezahlt.length,
        anzahlUeberfaellig: ueberfaellig.length,
        anzahlRuecklastschrift: ruecklastRechnungen.length,
        offenEuro: summe(offen),
        bezahltEuro: summe(bezahlt),
        ueberfaelligEuro: summe(ueberfaellig),
        ruecklastschriftEuro: summe(ruecklastRechnungen.map((x) => ({ bruttoEuro: x.betragEuro }))),
      },
    },
    zahlungslaeufe: [...bankDepot.zahlungslaeufe].reverse().slice(0, LISTE_AUSGABE_MAX),
    einzuege: {
      eingereicht: eingereicht.slice(0, LISTE_AUSGABE_MAX),
      ausstehend: ausstehend.slice(0, LISTE_AUSGABE_MAX),
      gesamtEuro: runde2([...eingereicht, ...ausstehend].reduce((s, e) => s + betragWert(e.betragEuro), 0)),
    },
    zahlungseingaenge: [...bankDepot.zahlungseingaenge].reverse().slice(0, LISTE_AUSGABE_MAX),
    ruecklastschriften: ruecklastschriften.slice(0, LISTE_AUSGABE_MAX),
    ungeklaerte: [...bankDepot.ungeklaerte].reverse().slice(0, LISTE_AUSGABE_MAX),
    zuordnungsZiele,
    naechsteFaelligkeiten: naechsteFaelligkeiten.slice(0, 20),
    monatlicheSummen,
    letzterBankabruf: bankDepot.letzterBankabruf,
    importHistorie: [...bankDepot.importHistorie].reverse().slice(0, 50),
  };
}

async function rumpfLesen(req, maxBytes) {
  const cl = Number(req.headers.get("content-length"));
  if (Number.isFinite(cl) && cl > maxBytes) {
    return { fehlerAntwort: fehler(413, "ZU_GROSS", "Die Anfrage ist zu groß.") };
  }
  const roh = await req.text().catch(() => null);
  if (roh === null) return { fehlerAntwort: fehler(400, "RUMPF_UNGUELTIG", "Die Anfrage konnte nicht gelesen werden.") };
  if (Buffer.byteLength(roh, "utf8") > maxBytes) {
    return { fehlerAntwort: fehler(413, "ZU_GROSS", "Die Anfrage ist zu groß.") };
  }
  let daten;
  try {
    daten = JSON.parse(roh);
  } catch {
    return { fehlerAntwort: fehler(400, "RUMPF_UNGUELTIG", "Ungültiges JSON-Objekt.") };
  }
  if (zuTief(daten)) return { fehlerAntwort: jsonAntwort(zuTiefRumpf(), 400) };
  if (!istObjekt(daten)) return { fehlerAntwort: fehler(400, "RUMPF_UNGUELTIG", "JSON-Objekt erwartet.") };
  if (hatVerbotenenSchluessel(daten)) {
    return { fehlerAntwort: fehler(400, "SCHLUESSEL_VERBOTEN", "Unzulässiger Objektschlüssel.") };
  }
  return { daten };
}

function parserErgebnisNormalisieren(erg, format, jetzt, importId) {
  if (!istObjekt(erg) || erg.ok === false) return null;
  const eingaenge = [];
  const ruecklastschriften = [];
  const ungeklaerte = [];
  const einzuege = [];

  if (Array.isArray(erg.zahlungseingaenge)) {
    for (const x of erg.zahlungseingaenge.slice(0, 200)) {
      if (!istObjekt(x)) continue;
      const betragEuro = betragWert(x.betragEuro);
      if (betragEuro <= 0) continue;
      eingaenge.push({
        id: ID_RE.test(String(x.id || "")) ? String(x.id) : neueId("ze"),
        datum: datumKurz(x.datum) || jetzt.slice(0, 10),
        betragEuro,
        referenz: textBereinigen(String(x.referenz || ""), 140) || "",
        rechnungId: ID_RE.test(String(x.rechnungId || "")) ? String(x.rechnungId) : null,
        quelle: format,
        importId,
        gebuchtAm: jetzt,
      });
    }
  }

  if (Array.isArray(erg.ruecklastschriften)) {
    for (const x of erg.ruecklastschriften.slice(0, 200)) {
      if (!istObjekt(x)) continue;
      ruecklastschriften.push({
        id: ID_RE.test(String(x.id || "")) ? String(x.id) : neueId("rl"),
        datum: datumKurz(x.datum) || jetzt.slice(0, 10),
        betragEuro: betragWert(x.betragEuro),
        grundcode: textBereinigen(String(x.grundcode || x.rCode || "sonstige"), 20) || "sonstige",
        rechnungId: ID_RE.test(String(x.rechnungId || "")) ? String(x.rechnungId) : null,
        rechnungsNummer: textBereinigen(String(x.rechnungsNummer || ""), 80) || "",
        hinweis: textBereinigen(String(x.hinweis || ""), 240) || "",
        quelle: format,
        importId,
      });
    }
  }

  if (Array.isArray(erg.ungeklaerte)) {
    for (const x of erg.ungeklaerte.slice(0, 200)) {
      if (!istObjekt(x)) continue;
      ungeklaerte.push({
        id: ID_RE.test(String(x.id || "")) ? String(x.id) : neueId("uk"),
        datum: datumKurz(x.datum) || jetzt.slice(0, 10),
        betragEuro: betragWert(x.betragEuro),
        referenz: textBereinigen(String(x.referenz || ""), 140) || "",
        grund: textBereinigen(String(x.grund || "Keine eindeutige Rechnungszuordnung"), 200) || "Ungeklärt",
        quelle: format,
        importId,
        status: "offen",
        zuordnung: null,
      });
    }
  }

  if (Array.isArray(erg.einzuege)) {
    for (const x of erg.einzuege.slice(0, 200)) {
      if (!istObjekt(x)) continue;
      const status = ["eingereicht", "ausstehend", "vorgemerkt"].includes(x.status) ? x.status : "ausstehend";
      einzuege.push({
        id: ID_RE.test(String(x.id || "")) ? String(x.id) : neueId("ez"),
        datum: datumKurz(x.datum) || jetzt.slice(0, 10),
        betragEuro: betragWert(x.betragEuro),
        status,
        referenz: textBereinigen(String(x.referenz || ""), 140) || "",
        quelle: format,
        importId,
      });
    }
  }

  return { eingaenge, ruecklastschriften, ungeklaerte, einzuege };
}

function zeitAusDeps(deps) {
  if (typeof deps.jetztIso === "string" && deps.jetztIso) return deps.jetztIso;
  if (typeof deps.jetzt === "function") return String(deps.jetzt());
  if (typeof deps.jetzt === "string" && deps.jetzt) return deps.jetzt;
  return jetztIsoStandard();
}

export function erzeugeBankAbgleichHandler(deps = {}) {
  const sitzungLesenFn = typeof deps.sitzungLesenFn === "function" ? deps.sitzungLesenFn : arbeitssitzungLesen;
  const sitzungBeendenFn = typeof deps.sitzungBeendenFn === "function" ? deps.sitzungBeendenFn : sitzungBeenden;
  const merkmalAusFn = typeof deps.merkmalAusFn === "function" ? deps.merkmalAusFn : merkmalAus;
  const betreiberPflichtFn = typeof deps.betreiberPflichtFn === "function" ? deps.betreiberPflichtFn : betreiberPflicht;
  const faktorPruefFn = typeof deps.faktorPruefFn === "function" ? deps.faktorPruefFn : betreiberFaktorFrisch;
  const bremseFn = typeof deps.bremseFn === "function" ? deps.bremseFn : bremse;
  const herkunftFn = typeof deps.herkunftFn === "function" ? deps.herkunftFn : herkunftErlaubt;
  const protokollFn = typeof deps.protokollFn === "function" ? deps.protokollFn : protokoll;
  const rechnungenLesenFn = typeof deps.rechnungenLesenFn === "function"
    ? deps.rechnungenLesenFn
    : async (store) => (await zahlungLesen(store)).rechnungen;

  async function frischerFaktor({ store, k, sitzung, code }) {
    const faktor = await faktorPruefFn({ store, k, sitzung, code });
    if (faktor && faktor.antwort) return { antwort: faktor.antwort };
    if (!faktor || faktor.aktiv !== true) {
      return {
        antwort: fehler(
          403,
          "ZWEIFAKTOR_EINRICHTEN",
          "Diese Aktion erfordert einen eingerichteten zweiten Faktor und einen frischen Code aus der App.",
          { zweifaktor: "einrichten" },
        ),
      };
    }
    return { ok: true };
  }

  return async function bankAbgleichAnfrage(req) {
    const url = new URL(req.url);
    const pfad = url.pathname.replace(/\/+$/, "");
    const methode = (req.method || "GET").toUpperCase();

    if (!PFAD_MENGE.has(pfad)) return fehler(404, "NICHT_GEFUNDEN", "Gibt es nicht.");

    const istGetRoute = pfad === "/api/bank-abgleich/uebersicht" || pfad === "/api/bank-abgleich/status";
    if (istGetRoute && methode !== "GET") return methodenFehler("GET");
    if (!istGetRoute && methode !== "POST") return methodenFehler("POST");

    if (methode === "POST" && !herkunftFn(req)) {
      return fehler(403, "HERKUNFT", "Diese Anfrage kommt nicht von der Anwendung.");
    }

    try {
      const store = deps.store || storeStandard();
      const sitzungErg = await sitzungLesenFn(req, { store });
      const s = sitzungErg && sitzungErg.sitzung;
      if (!s) return fehler(401, "NICHT_ANGEMELDET", "Nicht angemeldet.");
      if (s.demo === true || s.nurSicherung === true || s.intelligence === true || s.platzhalter === true) {
        return fehler(403, "KEINE_BERECHTIGUNG", "Keine Berechtigung.");
      }
      if (s.rolle !== "betreiber") {
        return fehler(403, "KEINE_BERECHTIGUNG", "Nur für den Betreiber.");
      }
      if (betreiberPflichtFn() && s.zweifaktor !== true) {
        await sitzungBeendenFn(merkmalAusFn(req));
        return fehler(401, "ZWEIFAKTOR_PFLICHT", "Für Betreiber ist ein zweiter Faktor Pflicht. Bitte neu anmelden.", {
          zweifaktor: "neu-anmelden",
        });
      }

      const k = kennungPerson(s);
      const b = await bremseFn(methode === "GET" ? "lesen" : "schreiben", k);
      if (!b || !b.frei) return zuVielAntwort(b ? b.wartet : 60);

      const jetzt = zeitAusDeps(deps);
      const heuteTag = datumKurz(jetzt);
      const akteur = akteurHash(s);

      if (pfad === "/api/bank-abgleich/status") {
        const depot = await bankAbgleichLesen(store);
        const bankanbindung = bankanbindungErstellen(deps, depot);
        return jsonAntwort({
          ok: true,
          stand: jetzt,
          bankanbindung,
          sperren: bankanbindung.sperren,
          letzterBankabruf: depot.letzterBankabruf,
          freigaben: freigabenErstellen(bankanbindung.parserVerfuegbar),
          unterstuetzteFormate: BANK_FORMATE,
          maxXmlBytes: XML_MAX_BYTES,
        });
      }

      if (pfad === "/api/bank-abgleich/uebersicht") {
        const [rechnungen, depot] = await Promise.all([
          rechnungenLesenFn(store),
          bankAbgleichLesen(store),
        ]);
        const sichereRechnungen = Array.isArray(rechnungen) ? rechnungen : [];
        const bankanbindung = bankanbindungErstellen(deps, depot);
        const daten = uebersichtAuswerten(sichereRechnungen, depot, heuteTag);
        return jsonAntwort({
          ok: true,
          stand: jetzt,
          ...daten,
          bankanbindung,
          sperren: bankanbindung.sperren,
          freigaben: freigabenErstellen(bankanbindung.parserVerfuegbar),
          unterstuetzteFormate: BANK_FORMATE,
          maxXmlBytes: XML_MAX_BYTES,
        });
      }

      const maxBytes = pfad === "/api/bank-abgleich/import" ? IMPORT_JSON_MAX_BYTES : JSON_MAX_BYTES;
      const rumpf = await rumpfLesen(req, maxBytes);
      if (rumpf.fehlerAntwort) return rumpf.fehlerAntwort;
      const daten = rumpf.daten;

      const faktorErg = await frischerFaktor({
        store,
        k,
        sitzung: s,
        code: daten.zweifaktorCode !== undefined ? daten.zweifaktorCode : daten.zweifaktor,
      });
      if (faktorErg.antwort) return faktorErg.antwort;

      if (pfad === "/api/bank-abgleich/lauf-vorbereiten") {
        if (daten.modus === "live" || daten.einreichen === true || daten.uebertragen === true || daten.autoEinzug === true) {
          await protokollFn("bank-abgleich", k, "gesperrt", "Live-Zahlungslauf durch harte Sperre abgewiesen").catch(() => {});
          return fehler(
            403,
            "LIVE_GESPERRT",
            "Live-Zahlungsläufe und automatischer SEPA-Einzug sind durch harte Sperren geschlossen.",
            { sperren: sperrenStand(), liveUebertragungErlaubt: false },
          );
        }

        const modusWahl = daten.modus === "aus" ? "aus" : "test";
        let monatFilter = null;
        if (daten.monat !== undefined && daten.monat !== null && daten.monat !== "") {
          if (!monatGueltig(daten.monat)) return fehler(400, "MONAT_UNGUELTIG", "Ungültiger Monat (JJJJ-MM erwartet).");
          monatFilter = daten.monat;
        }
        let zielIds = null;
        if (daten.rechnungIds !== undefined) {
          if (!Array.isArray(daten.rechnungIds) || daten.rechnungIds.length > 200
            || daten.rechnungIds.some((id) => typeof id !== "string" || !ID_RE.test(id))) {
            return fehler(400, "RECHNUNG_IDS_UNGUELTIG", "Ungültige Rechnungsliste.");
          }
          zielIds = new Set(daten.rechnungIds);
        }

        const alleRechnungen = await rechnungenLesenFn(store);
        const liste = Array.isArray(alleRechnungen) ? alleRechnungen.filter(istObjekt) : [];
        const geeignet = liste.filter((r) => {
          if (!["offen", "ueberfaellig"].includes(r.status)) return false;
          if (monatFilter && r.abrechnungsMonat !== monatFilter) return false;
          if (zielIds && !zielIds.has(String(r.id))) return false;
          return true;
        });

        if (zielIds && geeignet.length !== zielIds.size) {
          return fehler(400, "RECHNUNG_NICHT_OFFEN", "Mindestens eine ausgewählte Rechnung fehlt oder ist nicht offen.");
        }
        if (geeignet.length === 0) {
          return fehler(409, "KEINE_OFFENEN_RECHNUNGEN", "Keine offenen Rechnungen für einen Vorschau-Lauf gefunden.");
        }

        const lauf = {
          id: neueId("lauf"),
          erstelltAm: jetzt,
          erstelltVon: akteur,
          monat: monatFilter || (heuteTag ? heuteTag.slice(0, 7) : ""),
          anzahl: geeignet.length,
          summeEuro: runde2(geeignet.reduce((s0, r) => s0 + betragWert(r.bruttoEuro), 0)),
          rechnungIds: geeignet.map((r) => String(r.id)),
          modus: modusWahl,
          nurVorschau: true,
          gesperrt: true,
          status: "vorschau_gesperrt",
          hinweis: "Nur Vorschau. Keine Bankübertragung und kein automatischer SEPA-Einzug.",
        };

        await bankAbgleichAendern(store, (depot) => {
          depot.zahlungslaeufe.push(lauf);
          depot.audit.push({
            id: neueId("ba"),
            zeit: jetzt,
            aktion: "lauf_vorbereitet",
            laufId: lauf.id,
            urheber: akteur,
            details: { anzahl: lauf.anzahl, summeEuro: lauf.summeEuro, modus: modusWahl, nurVorschau: true },
          });
        });

        await protokollFn("bank-abgleich", k, "vorschau", `Vorschau-Lauf ${lauf.id} (${lauf.anzahl} Rechnungen)`).catch(() => {});
        return jsonAntwort({
          ok: true,
          lauf,
          sperren: sperrenStand(),
          liveUebertragungErlaubt: false,
        }, 201);
      }

      if (pfad === "/api/bank-abgleich/import") {
        const format = typeof daten.format === "string" ? daten.format.trim().toLowerCase() : "";
        if (!FORMAT_MENGE.has(format)) {
          return fehler(400, "FORMAT_UNGUELTIG", "Unterstützte Formate: camt.052, camt.053, camt.054, pain.002.");
        }
        if (typeof daten.xml !== "string" || !daten.xml.trim()) {
          return fehler(400, "XML_FEHLT", "Bitte eine XML-Datei oder XML-Inhalt angeben.");
        }
        const byteLaenge = Buffer.byteLength(daten.xml, "utf8");
        if (byteLaenge > XML_MAX_BYTES) {
          return fehler(413, "XML_ZU_GROSS", "Die XML-Datei überschreitet die zulässige Größe von 512 KB.");
        }
        const xmlTrim = daten.xml.trim();
        if (XML_VERBOTEN_RE.test(xmlTrim)) {
          return fehler(422, "XML_UNZULAESSIG", "XML mit externen Entitäten oder DOCTYPE wird abgelehnt.");
        }
        if (!XML_START_RE.test(xmlTrim) || !xmlTrim.endsWith(">")) {
          return fehler(422, "XML_UNGUELTIG", "Die übergebene Datei ist kein wohlgeformtes XML-Dokument.");
        }

        const dateiname = dateinameBereinigen(daten.dateiname);
        const sha256 = createHash("sha256").update(daten.xml, "utf8").digest("hex");

        if (typeof deps.xmlParser !== "function") {
          await protokollFn("bank-abgleich", k, "import-gesperrt", `XML-Parser fehlt (${format})`).catch(() => {});
          return fehler(
            503,
            "PARSER_NICHT_VERFUEGBAR",
            "Der XML-Parser ist in diesem Stand noch nicht eingebunden. Die Datei wurde sicher abgewiesen.",
            { format, sha256, dateiname, groesseBytes: byteLaenge },
          );
        }

        let geparst;
        try {
          geparst = await deps.xmlParser({ xml: xmlTrim, format, dateiname, sha256 });
        } catch {
          return fehler(422, "XML_UNGUELTIG", "Die XML-Datei konnte nicht sicher verarbeitet werden.", { format, sha256 });
        }

        const importId = neueId("imp");
        const norm = parserErgebnisNormalisieren(geparst, format, jetzt, importId);
        if (!norm) {
          return fehler(422, "XML_UNGUELTIG", "Die XML-Datei entspricht nicht dem erwarteten Format.", { format, sha256 });
        }

        const importEintrag = {
          id: importId,
          format,
          dateiname,
          groesseBytes: byteLaenge,
          sha256,
          ergebnis: "ok",
          buchungenAnzahl: norm.eingaenge.length,
          ruecklastschriftenAnzahl: norm.ruecklastschriften.length,
          ungeklaertAnzahl: norm.ungeklaerte.length,
          einzuegeAnzahl: norm.einzuege.length,
          importiertAm: jetzt,
          importiertVon: akteur,
        };

        await bankAbgleichAendern(store, (depot) => {
          const bekanntZe = new Set(depot.zahlungseingaenge.map((x) => x.id));
          const bekanntRl = new Set(depot.ruecklastschriften.map((x) => x.id));
          const bekanntUk = new Set(depot.ungeklaerte.map((x) => x.id));
          const bekanntEz = new Set(depot.einzuege.map((x) => x.id));
          for (const e of norm.eingaenge) if (!bekanntZe.has(e.id)) { bekanntZe.add(e.id); depot.zahlungseingaenge.push(e); }
          for (const r of norm.ruecklastschriften) if (!bekanntRl.has(r.id)) { bekanntRl.add(r.id); depot.ruecklastschriften.push(r); }
          for (const u of norm.ungeklaerte) if (!bekanntUk.has(u.id)) { bekanntUk.add(u.id); depot.ungeklaerte.push(u); }
          for (const z of norm.einzuege) if (!bekanntEz.has(z.id)) { bekanntEz.add(z.id); depot.einzuege.push(z); }
          depot.importHistorie.push(importEintrag);
          depot.letzterBankabruf = {
            zeitpunkt: jetzt,
            quelle: `manuell_xml:${format}`,
            status: "ok",
            hinweis: `Manueller Import (${dateiname})`,
          };
          depot.audit.push({
            id: neueId("ba"),
            zeit: jetzt,
            aktion: "xml_import",
            importId,
            urheber: akteur,
            details: {
              format,
              groesseBytes: byteLaenge,
              sha256,
              buchungenAnzahl: norm.eingaenge.length,
              ruecklastschriftenAnzahl: norm.ruecklastschriften.length,
              ungeklaertAnzahl: norm.ungeklaerte.length,
            },
          });
        });

        await protokollFn("bank-abgleich", k, "import", `XML-Import ${format} (${importId})`).catch(() => {});
        return jsonAntwort({ ok: true, import: importEintrag });
      }

      if (pfad === "/api/bank-abgleich/klaeren") {
        const vorgangId = typeof daten.vorgangId === "string" ? daten.vorgangId.trim() : "";
        const rechnungId = typeof daten.rechnungId === "string" ? daten.rechnungId.trim() : "";
        const begruendung = textBereinigen(daten.begruendung, BEGRUENDUNG_MAX, BEGRUENDUNG_MIN);
        if (!ID_RE.test(vorgangId)) return fehler(400, "VORGANG_UNGUELTIG", "Ungültige Vorgangs-ID.");
        if (!ID_RE.test(rechnungId)) return fehler(400, "RECHNUNG_UNGUELTIG", "Ungültige Rechnungs-ID.");
        if (!begruendung) {
          return fehler(
            400,
            "BEGRUENDUNG_UNGUELTIG",
            `Bitte eine dokumentierte Begründung angeben (${BEGRUENDUNG_MIN}–${BEGRUENDUNG_MAX} Zeichen).`,
          );
        }

        const alleRechnungen = await rechnungenLesenFn(store);
        const zielRechnung = (Array.isArray(alleRechnungen) ? alleRechnungen : [])
          .find((r) => istObjekt(r) && String(r.id) === rechnungId);
        if (!zielRechnung) {
          return fehler(404, "RECHNUNG_NICHT_GEFUNDEN", "Die ausgewählte Rechnung wurde nicht gefunden.");
        }

        const auditId = neueId("ba");
        const erg = await bankAbgleichAendern(store, (depot) => {
          const vorgang = depot.ungeklaerte.find((v) => String(v.id) === vorgangId);
          if (!vorgang) return { status: 404, code: "VORGANG_NICHT_GEFUNDEN", fehler: "Ungeklärter Vorgang nicht gefunden." };
          if (vorgang.status === "zugeordnet") {
            return { status: 409, code: "BEREITS_ZUGEORDNET", fehler: "Dieser Vorgang ist bereits zugeordnet." };
          }
          vorgang.status = "zugeordnet";
          vorgang.zuordnung = {
            rechnungId: String(zielRechnung.id),
            rechnungsNummer: String(zielRechnung.rechnungsNummer || zielRechnung.id),
            begruendung,
            zugeordnetAm: jetzt,
            zugeordnetVon: akteur,
            auditId,
          };
          depot.audit.push({
            id: auditId,
            zeit: jetzt,
            aktion: "manuellZuordnen",
            vorgangId,
            rechnungId: String(zielRechnung.id),
            urheber: akteur,
            details: {
              rechnungsNummer: vorgang.zuordnung.rechnungsNummer,
              betragEuro: betragWert(vorgang.betragEuro),
              begruendung,
            },
          });
          return { status: 200, ok: true, vorgang, auditId };
        });

        if (erg.status !== 200) return fehler(erg.status, erg.code, erg.fehler);
        await protokollFn("bank-abgleich", k, "klaeren", `Manuelle Zuordnung ${vorgangId} -> ${rechnungId}`).catch(() => {});
        return jsonAntwort({ ok: true, vorgang: erg.vorgang, auditId: erg.auditId });
      }

      return fehler(404, "NICHT_GEFUNDEN", "Gibt es nicht.");
    } catch (e) {
      if (voruebergehend(e)) {
        return fehler(503, "NICHT_VERFUEGBAR", "Gerade nicht verfügbar. Bitte in einigen Sekunden noch einmal versuchen.");
      }
      await protokollFn("fehler", kennungPerson(null), "bank-abgleich", "Fehler im Bankabgleich").catch(() => {});
      return fehler(500, "SERVERFEHLER", "Das hat nicht geklappt. Bitte noch einmal versuchen.");
    }
  };
}

export function bankAbgleichBehandeln(req, deps = {}) {
  return erzeugeBankAbgleichHandler(deps)(req);
}

export default (req) => bankAbgleichBehandeln(req);

export const config = {
  path: [...BANK_ABGLEICH_PFADE],
  lesegrenze: true,
};
