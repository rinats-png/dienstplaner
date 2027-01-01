/* ==========================================================================
   W62 — KUNDENGENEHMIGTER EINRICHTUNGSZUGRIFF (16-Schritte-Ablauf)

   Server-seitige Durchsetzung aller 16 Schritte ohne Mockups:
     1. Betreiber beantragt Einrichtung (Mandant, Grund, Umfang)
     2. Kunde (Leitung / org.edit) sieht Anfrage in CENTRIC
     3. Kunde stimmt zu oder lehnt ab (strikte Mandantentrennung)
     4. Nach Zustimmung wird Betreiberzugriff freigeschaltet
     5. Harte Maximaldauer 4 Stunden (gueltigBis = genehmigtAm + 4 * 3600_000),
        bei JEDEM Betreiber-Aufruf serverseitig geprüft (injizierbare Uhr für Tests)
     6. Betreiber lädt Personaldatei (CSV oder JSON, sicher geparst, größenbegrenzt,
        CSV-Formelschutz) hoch
     7. Betreiber lädt Schichtplandatei (CSV oder JSON, sicher geparst, Formelschutz)
     8. Betreiber bereitet Rollenzuordnung als Entwurf vor
     9. Server erkennt Konflikte & Dubletten (Personalnummer, E-Mail, Name,
        ungültige Rolle, fehlendes Schichtmodell, fehlende Zuordnung, Formelwarnung)
    10. Betreiber übergibt Entwurf an Kunden
    11. Übergabe beendet Betreiberzugriff SOFORT atomar (403 bei jedem weiteren
        Schreibaufruf des Betreibers)
    12. Kunde bearbeitet den Entwurf (korrigieren, Dubletten auflösen/ausschließen,
        Rollen anpassen, Schichtmodelle zuordnen)
    13. Exakte Preis- und Tarifauswirkungen über server/lib/preise.mjs
        (inkl. 100/500 MA-Schwellen & Zusatzplaner)
    14. Kunde bestätigt Entwurf → atomare, idempotente Übernahme in den Mandantenbestand
        (zweiter Aufruf → 409 BEREITS_UEBERNOMMEN, 0 Dubletten)
    15. Sofortiger Widerruf durch Kunden jederzeit möglich (atomar → 403)
    16. Unveränderliches Audit-Protokoll (wer, wann, Aktion, Anzahl — ohne Geheimnisse)
        für Kunde und Betreiber einsehbar

   Registrierung: exakte Pfade in `config.path` (server.mjs lädt alle Dateien aus
   server/funktionen/ automatisch und prüft exakte Pfade vor dem Präfix „/api/*“).
   ========================================================================== */

import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { getStore } from "../lib/ablage.mjs";
import { arbeitssitzungLesen } from "../lib/arbeitssitzung.mjs";
import { pruefePersonalzuwachs } from "../lib/personal-kulanz.mjs";
import { bestandLesenStreng, bestandSchreiben, unterRaumsperre } from "../lib/bestand.mjs";
import { sitzungsRaumTor } from "../lib/loeschbuch.mjs";
import { erstleitungMarkeLesen } from "../lib/erstleitung.mjs";
import { loeschwirkungFreigegeben } from "../lib/regelregister.mjs";
import { eigenerMandant, darf, wirksameRolle, sitzungsRolleBekannt } from "../lib/rechte.mjs";
import { herkunftErlaubt, bremse, kennungPerson, zuVielAntwort } from "../lib/schutz.mjs";
import { betreiberPflicht, betreiberFaktorFrisch, rollenSitzungOhneFaktor } from "../lib/betreiber-zweifaktor.mjs";
import { merkmalAus, sitzungBeenden } from "../lib/sitzungen.mjs";
import { zuTief, zuTiefRumpf } from "../lib/rumpftiefe.mjs";
import { qaBetreiberRaum } from "../lib/qa-raum.mjs";
import {
  aktivePreisversionId,
  TARIF_RANG,
  passenderTarif,
  preisversion,
  preisversionImMonat,
  tarifImMonat,
  preisRechnen,
  rabattEingaben,
  inklusivPaketeVon,
  tarifVon,
} from "../lib/preise.mjs";
import { preisCacheAusStoreLaden } from "../lib/preisverwaltung.mjs";
import { PAKET_FREIGABEN, abrechnungsGrund, paketBuchbar, paketGekuendigtZum, pilotImZeitraum } from "../lib/paketstand.mjs";
import { BRANCHENMODULE } from "../lib/branchenmodule.mjs";
import { betriebstag } from "../lib/betriebszeit.mjs";
import { abrechnungsStichtag, personAktivAm, planerEingabenFuerTarif } from "../lib/planer-zaehlung.mjs";

/** Harte Maximaldauer eines kundengenehmigten Einrichtungszugriffs: exakt 4 Stunden. */
export const MAX_DAUER_MS = 4 * 3600_000;
/** Aufbewahrungsfrist für Einrichtungsentwürfe (P12): 30 Tage ohne Kundenaktivität / nach Abschluss. */
export const ENTWURF_FRIST_TAGE = 30;
/** Voraberinnerung für offene Einrichtungsentwürfe (P12): 7 Tage vor Fristablauf (Tag 23 von 30). */
export const ENTWURF_ERINNERUNG_VORHER_TAGE = 7;
/** Offene Entwurfsstatus (30-Tage-Frist ab letzter Kundenaktivität, nie durch Betreiberaktivität verlängert). */
const OFFENE_ENTWURF_STATUS = new Set(["beantragt", "aktiv", "uebergeben"]);
/** Beendete Vorgangsstatus (30-Tage-Frist ab Abschluss/Widerruf/Ablehnung/Ablauf). */
const BEENDETE_VORGANG_STATUS = new Set(["abgelehnt", "widerrufen", "abgelaufen", "uebernommen"]);
/** Maximale Dateigröße für CSV/JSON-Uploads im Einrichtungsentwurf (2 MB). */
export const MAX_UPLOAD_BYTES = 2 * 1024 * 1024;
/** Maximale Zeilenanzahl je Upload. */
export const MAX_ZEILEN = 5000;
/** Maximale Länge einzelner Textfelder. */
const MAX_FELD = 200;
/** Erlaubte Rollen im Rollenentwurf (identisch mit server/lib/rechte.mjs). */
export const ERLAUBTE_ROLLEN = Object.freeze(["leitung", "planer", "subplaner", "mitarbeiter", "betriebsrat"]);
/** Sperr-Schlüssel-Präfix für atomare Vorgangsänderungen. */
const INDEX_KEY = "einrichtungszugriff:index";
const VORGANG_KEY = (id) => `einrichtungszugriff:${id}`;
const AUDIT_KEY = (id) => `einrichtungszugriff:audit:${id}`;
const LOCK_KEY = (id) => `einrichtungszugriff:lock:${id}`;
const VERBOTENE_SCHLUESSEL = new Set(["__proto__", "constructor", "prototype"]);
const ID_MUSTER = /^ez-[a-f0-9]{16,32}$/;
const DATUM_MUSTER = /^\d{4}-\d{2}-\d{2}$/;
const DATUM_DE_MUSTER = /^(\d{2})\.(\d{2})\.(\d{4})$/;
const EMAIL_MUSTER = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/**
 * Validiert ein ISO-Kalenderdatum (`YYYY-MM-DD`) echt kalendarisch (inkl. Schaltjahre).
 * @param {string} s
 * @returns {boolean}
 */
export function istGueltigesDatum(s) {
  if (typeof s !== "string" || !DATUM_MUSTER.test(s)) return false;
  const [y, m, d] = s.split("-").map(Number);
  if (m < 1 || m > 12 || d < 1 || d > 31) return false;
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}

/**
 * Normalisiert `YYYY-MM-DD` oder deutsches `DD.MM.YYYY` auf kanonisches `YYYY-MM-DD`.
 * Liefert `""` bei ungültigem Format oder nicht existierendem Kalenderdatum (z. B. `2025-02-29`).
 * @param {string} roh
 * @returns {string}
 */
export function datumNormalisieren(roh) {
  const s = String(roh || "").trim();
  if (!s) return "";
  if (DATUM_MUSTER.test(s)) return istGueltigesDatum(s) ? s : "";
  const de = DATUM_DE_MUSTER.exec(s);
  if (de) {
    const iso = `${de[3]}-${de[2]}-${de[1]}`;
    return istGueltigesDatum(iso) ? iso : "";
  }
  return "";
}

/* Injizierbare Uhr für deterministische Tests — niemals über HTTP veränderbar. */
let uhrFn = () => Date.now();
export function _uhrSetzen(fn) {
  uhrFn = typeof fn === "function" ? fn : () => Date.now();
}
const jetztMs = () => Number(uhrFn());
const jetztIso = (ms = jetztMs()) => new Date(ms).toISOString();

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

const fehlerAntwort = (status, code, fehler, mehr = {}) =>
  jsonAntwort({ ok: false, code, fehler, ...mehr }, status);

const textBereinigen = (wert, max = MAX_FELD) => {
  if (wert === null || wert === undefined) return "";
  const ohneSteuer = String(wert).replaceAll("\0", "").replaceAll("\r", " ").replaceAll("\n", " ").trim();
  return ohneSteuer.length > max ? ohneSteuer.slice(0, max) : ohneSteuer;
};

const normSchluessel = (s) =>
  String(s || "")
    .toLowerCase()
    .replaceAll("\uFEFF", "")
    .replace(/[^a-z0-9äöüß]+/g, "")
    .trim();

const normWert = (s) =>
  String(s || "").normalize("NFC").replaceAll("\u00A0", " ").trim().toLowerCase().replace(/\s+/g, " ");

/**
 * CSV-/Tabellen-Formelschutz: neutralisiert gefährliche Präfixe (=, +, -, At-Zeichen, Tab, CR, LF)
 * auch nach führenden Leer-/Steuer-/NBSP-Zeichen, damit importierte oder exportierte Zellen
 * in Excel/LibreOffice niemals als Formel ausgeführt werden können.
 * Gibt { wert, neutralisiert } zurück.
 */
export function formelSchuetzen(roh, { negativZahlErlaubt = false } = {}) {
  const s = roh === null || roh === undefined ? "" : String(roh).replaceAll("\0", "");
  if (!s) return { wert: "", neutralisiert: false };
  const trimLinks = s.replace(/^[ \t\r\n\u00A0]+/, "");
  const erstes = trimLinks[0];
  if (!erstes) return { wert: s.trim(), neutralisiert: false };
  if (negativZahlErlaubt && /^-\d+(?:[.,]\d+)?$/.test(trimLinks.trim())) {
    return { wert: trimLinks.trim(), neutralisiert: false };
  }
  if (erstes === "=" || erstes === "+" || erstes === "-" || erstes === "@"
    || s[0] === "\t" || s[0] === "\r" || s[0] === "\n") {
    return { wert: `'${textBereinigen(trimLinks)}`, neutralisiert: true };
  }
  return { wert: textBereinigen(s), neutralisiert: false };
}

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

/** Sicheres Objekt ohne Prototyp-Schlüssel. */
function sauberesObjekt(roh) {
  if (!roh || typeof roh !== "object" || Array.isArray(roh)) return null;
  const aus = {};
  for (const k of Object.keys(roh)) {
    if (VERBOTENE_SCHLUESSEL.has(k)) continue;
    aus[k] = roh[k];
  }
  return aus;
}

/** RFC-4180-konformer Ein-Pass-CSV-Parser mit automatischer Trennzeichenerkennung (;, ,, \t). */
export function csvParsen(rohText) {
  const text = String(rohText || "").replace(/^\uFEFF/, "");

  // Erste nicht-leere Kopfzeile bestimmen, um das Trennzeichen sicher zu erkennen.
  let ersteZeile = "";
  let anfScan = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (ch === "\"") {
      if (anfScan && text[i + 1] === "\"") i++;
      else anfScan = !anfScan;
      ersteZeile += ch;
      continue;
    }
    if ((ch === "\n" || ch === "\r") && !anfScan) {
      if (ch === "\r" && text[i + 1] === "\n") i++;
      if (ersteZeile.trim().length > 0) break;
      ersteZeile = "";
      continue;
    }
    ersteZeile += ch;
  }
  const zaehle = (t) => {
    let n = 0;
    let anf = false;
    for (let i = 0; i < ersteZeile.length; i++) {
      const ch = ersteZeile[i];
      if (ch === "\"") {
        if (anf && ersteZeile[i + 1] === "\"") i++;
        else anf = !anf;
      } else if (ch === t && !anf) n++;
    }
    return n;
  };
  /** @type {[string, number][]} */
  const kandidaten = [
    [";", zaehle(";")],
    [",", zaehle(",")],
    ["\t", zaehle("\t")],
  ];
  kandidaten.sort((a, b) => b[1] - a[1]);
  const trenner = kandidaten[0][1] > 0 ? kandidaten[0][0] : ";";

  // Ein-Pass-Parsing bewahrt zitierte Trennzeichen, Zeilenumbrüche und ""-Escapes verlustfrei.
  const rohZeilen = [];
  let felder = [];
  let feld = "";
  let inAnf = false;
  let feldZitiert = false;

  const zeileAbschliessen = () => {
    felder.push(feld);
    if (felder.some((f) => String(f || "").trim().length > 0)) {
      rohZeilen.push(felder);
    }
    felder = [];
    feld = "";
    feldZitiert = false;
    if (rohZeilen.length > MAX_ZEILEN + 1) {
      throw new Error(`Maximale Zeilenanzahl (${MAX_ZEILEN}) überschritten.`);
    }
  };

  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (ch === "\"") {
      if (inAnf && text[i + 1] === "\"") {
        feld += "\"";
        i++;
      } else {
        inAnf = !inAnf;
        feldZitiert = true;
      }
      continue;
    }
    if (ch === trenner && !inAnf) {
      felder.push(feld);
      feld = "";
      feldZitiert = false;
      continue;
    }
    if ((ch === "\n" || ch === "\r") && !inAnf) {
      if (ch === "\r" && text[i + 1] === "\n") i++;
      zeileAbschliessen();
      continue;
    }
    feld += ch;
  }
  if (inAnf) throw new Error("CSV-Datei enthält ein nicht geschlossenes Anführungszeichen.");
  if (feld.length > 0 || felder.length > 0 || feldZitiert) {
    zeileAbschliessen();
  }
  if (rohZeilen.length < 2) throw new Error("CSV-Datei benötigt eine Kopfzeile und mindestens eine Datenzeile.");

  const kopf = rohZeilen[0].map((k) => normSchluessel(k));
  const daten = [];
  for (let i = 1; i < rohZeilen.length; i++) {
    const zellen = rohZeilen[i];
    const eintrag = {};
    for (let j = 0; j < kopf.length; j++) {
      const k = kopf[j];
      if (!k || VERBOTENE_SCHLUESSEL.has(k)) continue;
      eintrag[k] = zellen[j] ?? "";
    }
    daten.push(eintrag);
  }
  if (!daten.length) throw new Error("CSV-Datei enthält keine Datenzeilen.");
  return daten;
}

/** Wert über mögliche Alias-Spaltennamen lesen. */
function feldAus(obj, aliasse) {
  for (const a of aliasse) {
    if (Object.hasOwn(obj, a) && obj[a] !== undefined && obj[a] !== null) return obj[a];
    const nk = normSchluessel(a);
    for (const k of Object.keys(obj)) {
      if (VERBOTENE_SCHLUESSEL.has(k)) continue;
      if (normSchluessel(k) === nk && obj[k] !== undefined && obj[k] !== null) return obj[k];
    }
  }
  return "";
}

/** Roh-Upload (CSV oder JSON) sicher parsen und als Roh-Objektliste liefern. */
export function uploadParsen(body) {
  const formatRaw = textBereinigen(body.format || "", 16).toLowerCase();
  const inhalt = body.inhalt;
  const dateiname = formelSchuetzen(textBereinigen(body.dateiname || "upload", 120)).wert;
  let daten = [];
  let format = formatRaw;
  let rohBytes = "";

  if (Array.isArray(inhalt)) {
    format = "json";
    rohBytes = JSON.stringify(inhalt);
    if (Buffer.byteLength(rohBytes, "utf8") > MAX_UPLOAD_BYTES) {
      throw new Error(`Dateigröße überschreitet das Limit von ${MAX_UPLOAD_BYTES} Bytes.`);
    }
    if (inhalt.length > MAX_ZEILEN) {
      throw new Error(`Maximale Zeilenanzahl (${MAX_ZEILEN}) überschritten.`);
    }
    daten = inhalt.map((x) => {
      const o = sauberesObjekt(x);
      if (!o) throw new Error("JSON-Zeilen müssen Objekte sein.");
      return o;
    });
  } else if (typeof inhalt === "string") {
    rohBytes = inhalt;
    if (Buffer.byteLength(rohBytes, "utf8") > MAX_UPLOAD_BYTES) {
      throw new Error(`Dateigröße überschreitet das Limit von ${MAX_UPLOAD_BYTES} Bytes.`);
    }
    const trim = inhalt.replace(/^\uFEFF/, "").trim();
    if (!format) format = trim.startsWith("[") || trim.startsWith("{") ? "json" : "csv";
    if (format === "json") {
      let parsed;
      try {
        parsed = JSON.parse(trim);
      } catch {
        throw new Error("Ungültiges JSON-Format.");
      }
      if (zuTief(parsed)) throw new Error("JSON ist zu tief verschachtelt.");
      if (hatVerbotenenSchluessel(parsed)) throw new Error("Unzulässiger Objektschlüssel.");
      const liste = Array.isArray(parsed)
        ? parsed
        : parsed && typeof parsed === "object" && Array.isArray(parsed.daten)
          ? parsed.daten
          : parsed && typeof parsed === "object" && Array.isArray(parsed.zeilen)
            ? parsed.zeilen
            : parsed && typeof parsed === "object" && Array.isArray(parsed.datensaetze)
              ? parsed.datensaetze
              : parsed && typeof parsed === "object" && Array.isArray(parsed.eintraege)
                ? parsed.eintraege
                : null;
      if (!liste) throw new Error("JSON muss ein Array von Datensätzen sein (oder { daten|zeilen|datensaetze|eintraege: [...] }).");
      if (liste.length > MAX_ZEILEN) throw new Error(`Maximale Zeilenanzahl (${MAX_ZEILEN}) überschritten.`);
      daten = liste.map((x) => {
        const o = sauberesObjekt(x);
        if (!o) throw new Error("JSON-Zeilen müssen Objekte sein.");
        return o;
      });
    } else if (format === "csv") {
      daten = csvParsen(inhalt);
    } else {
      throw new Error("Nur CSV und JSON werden unterstützt.");
    }
  } else {
    throw new Error("Fehlender Dateiinhalt (CSV-Text oder JSON-Array).");
  }

  if (!daten.length) throw new Error("Die Datei enthält keine Datensätze.");
  const sha256 = createHash("sha256").update(rohBytes).digest("hex");
  return { format, dateiname, daten, sha256 };
}

/** Personalzeilen normalisieren & gegen Formel-Injection schützen. */
function personalNormalisieren(daten) {
  let formelNeutralisiert = 0;
  const zeilen = daten.map((raw, idx) => {
    let warnung = false;
    const s = (aliasse, opt) => {
      const r = formelSchuetzen(feldAus(raw, aliasse), opt);
      if (r.neutralisiert) {
        formelNeutralisiert++;
        warnung = true;
      }
      return r.wert;
    };
    const pnr = s(["personalnummer", "pnr", "persnr", "mitarbeiternummer", "nr"]);
    const vorname = s(["vorname", "firstname", "givenname"]);
    const nachname = s(["nachname", "lastname", "surname", "name"]);
    const emailRoh = s(["email", "mail", "e-mail", "emailadresse"]);
    const einheit = s(["einheit", "abteilung", "team", "bereich", "unit"]);
    const standort = s(["standort", "ort", "site", "filiale"]);
    const funktion = s(["funktion", "position", "taetigkeit", "job"]);
    const rolleRoh = s(["rolle", "role", "berechtigung"]).toLowerCase();
    const schichtmodell = s(["schichtmodell", "modell", "schichtzyklus", "zyklus"]);
    const stundenRoh = String(feldAus(raw, ["wochenstunden", "stunden", "sollstunden"]) || "").replace(",", ".");
    const wochenstunden = Number.isFinite(Number(stundenRoh)) && Number(stundenRoh) > 0 && Number(stundenRoh) <= 80
      ? Number(stundenRoh)
      : 40;
    const eintrittRoh = s(["eintritt", "eintrittsdatum", "start"]);
    const eintritt = datumNormalisieren(eintrittRoh);

    return {
      key: `p${idx + 1}`,
      personalnummer: pnr,
      vorname,
      nachname,
      email: emailRoh,
      einheit,
      standort,
      funktion,
      rolle: rolleRoh || "mitarbeiter",
      schichtmodell,
      wochenstunden,
      eintritt,
      ...(eintrittRoh && !eintritt ? { eintrittUngueltig: eintrittRoh } : {}),
      ausgeschlossen: false,
      formelWarnung: warnung,
      korrigiert: false,
    };
  });
  return { zeilen, formelNeutralisiert };
}

/** Schichtplanzeilen normalisieren & gegen Formel-Injection schützen. */
function schichtplanNormalisieren(daten) {
  let formelNeutralisiert = 0;
  const zeilen = daten.map((raw, idx) => {
    let warnung = false;
    const s = (aliasse) => {
      const r = formelSchuetzen(feldAus(raw, aliasse));
      if (r.neutralisiert) {
        formelNeutralisiert++;
        warnung = true;
      }
      return r.wert;
    };
    const pnr = s(["personalnummer", "pnr", "persnr", "mitarbeiternummer", "nr"]);
    const email = s(["email", "mail", "e-mail"]);
    const name = s(["name", "mitarbeiter", "person", "nachname"]);
    const datumRoh = s(["datum", "tag", "date"]);
    const datum = datumNormalisieren(datumRoh) || datumRoh;
    const dienst = s(["dienst", "schicht", "schichtcode", "code", "typ"]);
    const schichtmodell = s(["schichtmodell", "modell", "zyklus"]);
    const einheit = s(["einheit", "abteilung", "team", "bereich"]);

    return {
      key: `s${idx + 1}`,
      personalnummer: pnr,
      email,
      name,
      datum,
      dienst,
      schichtmodell,
      einheit,
      ausgeschlossen: false,
      formelWarnung: warnung,
      korrigiert: false,
    };
  });
  return { zeilen, formelNeutralisiert };
}

/**
 * Konflikt- und Dublettenerkennung (Schritt 9).
 * Prüft: doppelte Personalnummer, doppelte E-Mail, doppelter Name,
 * ungültige Rolle, fehlendes Schichtmodell, fehlende Zuordnung, neutralisierte Formeln.
 */
export function konflikteErkennen(vorgang, mandant) {
  const konflikte = [];
  const personal = (vorgang.personal || []).filter((p) => !p.ausgeschlossen);
  const schichtplan = (vorgang.schichtplan || []).filter((s) => !s.ausgeschlossen);
  const bestehende = mandant && Array.isArray(mandant.personen) ? mandant.personen.filter(Boolean) : [];

  const bestandPnr = new Set(bestehende.map((p) => normWert(p.personalnummer)).filter(Boolean));
  const bestandMail = new Set(bestehende.map((p) => normWert(p.email)).filter(Boolean));
  const bestandName = new Set(
    bestehende
      .map((p) => normWert(`${p.vorname || ""} ${p.nachname || ""}`))
      .filter((n) => n.length > 1)
  );

  const pnrMap = new Map();
  const mailMap = new Map();
  const nameMap = new Map();

  for (const p of personal) {
    const pnr = normWert(p.personalnummer);
    const mail = normWert(p.email);
    const vollname = normWert(`${p.vorname || ""} ${p.nachname || ""}`);

    if (p.formelWarnung) {
      konflikte.push({
        typ: "formel_neutralisiert",
        schwere: "warnung",
        quelle: "personal",
        key: p.key,
        nachricht: `Zeile ${p.key}: Mögliche Tabellenformel wurde entschärft.`,
      });
    }

    if (pnr) {
      if (pnrMap.has(pnr)) {
        konflikte.push({
          typ: "doppelte_personalnummer",
          schwere: "fehler",
          quelle: "personal",
          key: p.key,
          bezug: pnrMap.get(pnr),
          nachricht: `Doppelte Personalnummer „${p.personalnummer}“ (Konflikt mit ${pnrMap.get(pnr)}).`,
        });
      } else {
        pnrMap.set(pnr, p.key);
      }
      if (bestandPnr.has(pnr)) {
        konflikte.push({
          typ: "doppelte_personalnummer",
          schwere: "fehler",
          quelle: "personal",
          key: p.key,
          nachricht: `Personalnummer „${p.personalnummer}“ existiert bereits im Betrieb.`,
        });
      }
    }

    if (mail) {
      if (!EMAIL_MUSTER.test(p.email.replace(/^'/, ""))) {
        konflikte.push({
          typ: "fehlende_zuordnung",
          schwere: "warnung",
          quelle: "personal",
          key: p.key,
          nachricht: `Zeile ${p.key}: E-Mail-Adresse hat ein ungewöhnliches Format.`,
        });
      }
      if (mailMap.has(mail)) {
        konflikte.push({
          typ: "doppelte_email",
          schwere: "fehler",
          quelle: "personal",
          key: p.key,
          bezug: mailMap.get(mail),
          nachricht: `Doppelte E-Mail-Adresse „${p.email}“ (Konflikt mit ${mailMap.get(mail)}).`,
        });
      } else {
        mailMap.set(mail, p.key);
      }
      if (bestandMail.has(mail)) {
        konflikte.push({
          typ: "doppelte_email",
          schwere: "fehler",
          quelle: "personal",
          key: p.key,
          nachricht: `E-Mail-Adresse „${p.email}“ existiert bereits im Betrieb.`,
        });
      }
    }

    if (!normWert(p.vorname) || !normWert(p.nachname)) {
      konflikte.push({
        typ: "fehlende_zuordnung",
        schwere: "fehler",
        quelle: "personal",
        key: p.key,
        nachricht: `Zeile ${p.key}: Vor- oder Nachname fehlt.`,
      });
    }
    if (vollname) {
      if (nameMap.has(vollname)) {
        konflikte.push({
          typ: "doppelter_name",
          schwere: "fehler",
          quelle: "personal",
          key: p.key,
          bezug: nameMap.get(vollname),
          nachricht: `Doppelter Name „${p.vorname} ${p.nachname}“ (Konflikt mit ${nameMap.get(vollname)}).`,
        });
      } else {
        nameMap.set(vollname, p.key);
      }
      if (bestandName.has(vollname)) {
        konflikte.push({
          typ: "doppelter_name",
          schwere: "warnung",
          quelle: "personal",
          key: p.key,
          nachricht: `Name „${p.vorname} ${p.nachname}“ existiert bereits im Betrieb.`,
        });
      }
    }

    if (p.eintrittUngueltig) {
      konflikte.push({
        typ: "ungueltiges_datum",
        schwere: "warnung",
        quelle: "personal",
        key: p.key,
        nachricht: `Zeile ${p.key}: Ungültiges Eintrittsdatum „${p.eintrittUngueltig}“ (erwartet JJJJ-MM-TT oder TT.MM.JJJJ).`,
      });
    }

    const rolle = (vorgang.rollenEntwurf && Object.hasOwn(vorgang.rollenEntwurf, p.key))
      ? vorgang.rollenEntwurf[p.key]
      : p.rolle;
    if (!ERLAUBTE_ROLLEN.includes(rolle)) {
      konflikte.push({
        typ: "ungueltige_rolle",
        schwere: "fehler",
        quelle: "personal",
        key: p.key,
        nachricht: `Zeile ${p.key}: Ungültige Rolle „${rolle || "leer"}“. Erlaubt: ${ERLAUBTE_ROLLEN.join(", ")}.`,
      });
    }

    if (!normWert(p.schichtmodell)) {
      konflikte.push({
        typ: "fehlendes_schichtmodell",
        schwere: "warnung",
        quelle: "personal",
        key: p.key,
        nachricht: `Zeile ${p.key}: Kein Schichtmodell zugeordnet.`,
      });
    }

    if (!normWert(p.einheit)) {
      konflikte.push({
        typ: "fehlende_zuordnung",
        schwere: "fehler",
        quelle: "personal",
        key: p.key,
        nachricht: `Zeile ${p.key}: Keine Einheit/Abteilung zugeordnet.`,
      });
    }
  }

  for (const s of schichtplan) {
    if (s.formelWarnung) {
      konflikte.push({
        typ: "formel_neutralisiert",
        schwere: "warnung",
        quelle: "schichtplan",
        key: s.key,
        nachricht: `Schichtzeile ${s.key}: Mögliche Tabellenformel wurde entschärft.`,
      });
    }
    const pnr = normWert(s.personalnummer);
    const mail = normWert(s.email);
    const name = normWert(s.name);
    const zugeordnet = (pnr && (pnrMap.has(pnr) || bestandPnr.has(pnr)))
      || (mail && (mailMap.has(mail) || bestandMail.has(mail)))
      || (name && (nameMap.has(name) || bestandName.has(name)));
    if (!zugeordnet) {
      konflikte.push({
        typ: "fehlende_zuordnung",
        schwere: "fehler",
        quelle: "schichtplan",
        key: s.key,
        nachricht: `Schichtzeile ${s.key}: Keine passende Person im Entwurf oder Bestand gefunden.`,
      });
    }
    if (!normWert(s.schichtmodell)) {
      konflikte.push({
        typ: "fehlendes_schichtmodell",
        schwere: "warnung",
        quelle: "schichtplan",
        key: s.key,
        nachricht: `Schichtzeile ${s.key}: Schichtmodell fehlt.`,
      });
    }
    if (!istGueltigesDatum(s.datum)) {
      konflikte.push({
        typ: "fehlende_zuordnung",
        schwere: "fehler",
        quelle: "schichtplan",
        key: s.key,
        nachricht: `Schichtzeile ${s.key}: Ungültiges oder fehlendes Datum „${s.datum || "leer"}“ (erwartet JJJJ-MM-TT oder TT.MM.JJJJ).`,
      });
    }
  }

  return konflikte;
}

/**
 * Exakte Preis- und Tarifauswirkung über server/lib/preise.mjs (Schritt 13).
 * Berücksichtigt aktuelle vs. projizierte Mitarbeiterzahl, Planer-Sitze (zusatzPlaner),
 * Standorte sowie Schwellenwerte 100 / 500 MA.
 */
export function preisAuswirkungBerechnen(vorgang, mandant, ms = jetztMs()) {
  const heute = betriebstag(ms);
  const monat = heute.slice(0, 7);
  const stichtag = `${monat}-01`;
  const personenStichtag = abrechnungsStichtag(monat, heute);
  const m = mandant && typeof mandant === "object" ? mandant : { tarif: "basis", personen: [], einheiten: [], standorte: [] };
  const aktivVersionId = aktivePreisversionId();
  let versionId = aktivVersionId;
  try {
    versionId = preisversionImMonat(m, monat);
  } catch {
    versionId = aktivVersionId;
  }
  const v = preisversion(versionId);
  let tarifAktuell = "basis";
  try {
    const t = tarifImMonat(m, monat);
    tarifAktuell = tarifVon(v, t) ? t : "basis";
  } catch {
    tarifAktuell = tarifVon(v, m.tarif) ? m.tarif : "basis";
  }
  const tarifObj = tarifVon(v, tarifAktuell);

  const bestehende = Array.isArray(m.personen) ? m.personen.filter((p) => personAktivAm(p, personenStichtag)) : [];
  const aktiveEntwurf = (vorgang.personal || []).filter((p) => !p.ausgeschlossen);
  const entwurfRolle = (p) =>
    vorgang.rollenEntwurf && Object.hasOwn(vorgang.rollenEntwurf, p.key) ? vorgang.rollenEntwurf[p.key] : p.rolle;

  const entwurfPersonen = aktiveEntwurf.map((p, i) => ({
    ...p,
    id: p.id || `__entwurf_${i}`,
    rolle: entwurfRolle(p),
    status: p.status ?? "aktiv",
    ...((p.eintritt === "" || p.eintritt === null) && !p.eintrittUngueltig ? { eintritt: undefined } : {}),
  }));
  const aktiveEntwurfPersonen = entwurfPersonen.filter((p) => personAktivAm(p, personenStichtag));
  const nichtAktiveEntwurfCount = entwurfPersonen.length - aktiveEntwurfPersonen.length;
  const mNachher = {
    ...m,
    personen: [...(Array.isArray(m.personen) ? m.personen : []), ...aktiveEntwurfPersonen],
  };

  const planerEingabeVorher = planerEingabenFuerTarif(m, tarifObj, personenStichtag);
  const planerEingabeNachher = planerEingabenFuerTarif(mNachher, tarifObj, personenStichtag);
  const planerVorher = planerEingabeVorher.gezaehltePlaner;
  const planerNachher = planerEingabeNachher.gezaehltePlaner;
  const planerNeu = Math.max(0, planerNachher - planerVorher);

  const maVorher = bestehende.length;
  const maNeu = aktiveEntwurfPersonen.length;
  const maNachher = maVorher + maNeu;

  const bestehendeStandorte = Array.isArray(m.standorte) && m.standorte.length ? m.standorte : [{ id: "s1", name: "Hauptsitz" }];
  const einheiten = Array.isArray(m.einheiten) ? m.einheiten : [];
  const standortZaehlerVorher = new Map(bestehendeStandorte.map((s) => [s.id, 0]));
  const standortZaehlerNachher = new Map(bestehendeStandorte.map((s) => [normWert(s.name || s.id), 0]));
  const standortKeyNachAlias = new Map();
  for (const s of bestehendeStandorte) {
    const k = normWert(s.name || s.id);
    if (s.name) standortKeyNachAlias.set(normWert(s.name), k);
    if (s.id) standortKeyNachAlias.set(normWert(s.id), k);
  }
  const hauptId = bestehendeStandorte[0].id;
  const hauptName = bestehendeStandorte[0].name || hauptId;
  const hauptKey = normWert(hauptName);
  const einheitZuStandort = new Map(einheiten.filter(Boolean).map((e) => [e.id, e.standortId || hauptId]));
  for (const p of bestehende) {
    const eid = p.einheitId || (Array.isArray(p.zugehoerigkeit) && p.zugehoerigkeit[0] && p.zugehoerigkeit[0].einheitId);
    const sid = (eid && einheitZuStandort.get(eid)) || hauptId;
    standortZaehlerVorher.set(sid, (standortZaehlerVorher.get(sid) || 0) + 1);
    const stObj = bestehendeStandorte.find((s) => s.id === sid) || bestehendeStandorte[0];
    const k = normWert(stObj.name || stObj.id);
    standortZaehlerNachher.set(k, (standortZaehlerNachher.get(k) || 0) + 1);
  }
  let ohneStandortAnzahl = 0;
  let unbekannteStandortAnzahl = 0;
  const unbekannteStandorte = new Set();
  for (const p of aktiveEntwurfPersonen) {
    const st = normWert(p.standort);
    if (!st) {
      ohneStandortAnzahl += 1;
      standortZaehlerNachher.set(hauptKey, (standortZaehlerNachher.get(hauptKey) || 0) + 1);
    } else if (standortKeyNachAlias.has(st)) {
      const zielKey = standortKeyNachAlias.get(st);
      standortZaehlerNachher.set(zielKey, (standortZaehlerNachher.get(zielKey) || 0) + 1);
    } else {
      unbekannteStandortAnzahl += 1;
      unbekannteStandorte.add(textBereinigen(p.standort, 60));
      standortZaehlerNachher.set(st, (standortZaehlerNachher.get(st) || 0) + 1);
    }
  }
  const zuordnungsTeile = [];
  if (ohneStandortAnzahl > 0) {
    zuordnungsTeile.push(
      `${ohneStandortAnzahl} aktive Entwurfsperson(en) ohne Standortangabe wurden dem Hauptsitz („${hauptName}“) zugeordnet — bitte Zuordnung vor der Übernahme prüfen.`
    );
  }
  if (unbekannteStandortAnzahl > 0) {
    zuordnungsTeile.push(
      `${unbekannteStandortAnzahl} aktive Entwurfsperson(en) verweisen auf noch nicht angelegte Standorte (${[...unbekannteStandorte].join(", ")}) — bitte Zuordnung vor der Übernahme prüfen.`
    );
  }
  const zuordnungsHinweis = zuordnungsTeile.length ? zuordnungsTeile.join(" ") : null;
  const standortPersonenVorher = [...standortZaehlerVorher.values()].sort((a, b) => b - a);
  if (!standortPersonenVorher.length) standortPersonenVorher.push(0);
  const standortPersonenNachher = [...standortZaehlerNachher.values()].sort((a, b) => b - a);
  if (!standortPersonenNachher.length) standortPersonenNachher.push(0);

  const pilot = pilotImZeitraum(m, stichtag);
  const pakete = Array.isArray(m.pakete)
    ? m.pakete.filter((id) => typeof id === "string" && id !== "kern" && Object.hasOwn(v.pakete, id) && !paketGekuendigtZum(m, id, stichtag))
    : [];
  const berechenbar = (id) => !pilot && paketBuchbar(id, BRANCHENMODULE, PAKET_FREIGABEN) && abrechnungsGrund(m, id, stichtag, v.pakete[id]) !== null;
  const inklusivPakete = inklusivPaketeVon(m);
  const rabatte = rabattEingaben(versionId, m, monat);

  const vorher = preisRechnen(versionId, {
    tarif: tarifAktuell,
    planer: planerEingabeVorher.planer,
    betriebsleiter: planerEingabeVorher.betriebsleiter,
    standortPersonen: standortPersonenVorher,
    pakete,
    berechenbar,
    ...(inklusivPakete !== null ? { inklusivPakete } : {}),
    ...rabatte,
  });

  const nachher = preisRechnen(versionId, {
    tarif: tarifAktuell,
    planer: planerEingabeNachher.planer,
    betriebsleiter: planerEingabeNachher.betriebsleiter,
    standortPersonen: standortPersonenNachher,
    pakete,
    berechenbar,
    ...(inklusivPakete !== null ? { inklusivPakete } : {}),
    ...rabatte,
  });

  const passend = passenderTarif(versionId, {
    standortPersonen: standortPersonenNachher,
    planer: planerEingabeNachher.planer,
    betriebsleiter: planerEingabeNachher.betriebsleiter,
  });
  const schwellenHinweise = [];
  let tarifEmpfehlung = tarifAktuell;
  const rangAktuell = TARIF_RANG.indexOf(tarifAktuell);
  const rangPassend = TARIF_RANG.indexOf(passend.tarif);
  const basisMaxMA = tarifVon(v, "basis")?.maxMitarbeiter;
  const proMaxMA = tarifVon(v, "pro")?.maxMitarbeiter;
  const entMaxMA = tarifVon(v, "enterprise")?.maxMitarbeiter;
  if (passend.tarif === "individuell") {
    tarifEmpfehlung = "individuell";
    const schwelle = typeof entMaxMA === "number" && maNachher > entMaxMA ? entMaxMA : "individuell";
    schwellenHinweise.push({
      schwelle,
      text: `Grenze für Standardtarife überschritten (${maVorher} → ${maNachher} aktive MA, ${standortPersonenNachher.length} Standorte): individuelles Angebot erforderlich.`,
    });
  } else if (rangPassend > rangAktuell) {
    tarifEmpfehlung = passend.tarif;
    const empfTarifObj = tarifVon(v, tarifEmpfehlung);
    const schwelle = passend.tarif === "pro" && typeof basisMaxMA === "number"
      ? basisMaxMA
      : passend.tarif === "enterprise" && typeof proMaxMA === "number"
        ? proMaxMA
        : "tarifwechsel";
    schwellenHinweise.push({
      schwelle,
      text: `Tarifgrenze von ${tarifObj ? tarifObj.name : tarifAktuell} überschritten (${maVorher} → ${maNachher} aktive MA, ${standortPersonenNachher.length} Standorte): Tarif ${empfTarifObj ? empfTarifObj.name : tarifEmpfehlung} empfohlen.`,
    });
  }
  const zusatzPlanerVorher = vorher.posten.find((p) => p.art === "planer")?.menge || 0;
  const zusatzPlanerNachher = nachher.posten.find((p) => p.art === "planer")?.menge || 0;
  if (zusatzPlanerNachher > zusatzPlanerVorher) {
    const diff = zusatzPlanerNachher - zusatzPlanerVorher;
    schwellenHinweise.push({
      schwelle: "zusatzplaner",
      text: `${diff} zusätzliche(r) Planer-Sitz(e) à ${v.zusatzPlaner} €/Monat.`,
    });
  }
  if (nachher.individuellesAngebot && !schwellenHinweise.some((h) => h.text.includes("individuell"))) {
    const teile = [`Planer ≥ ${v.individuellAb.planer}`];
    if (v.individuellAb.standorte !== undefined) teile.push(`Standorte ≥ ${v.individuellAb.standorte}`);
    else if (v.individuellAb.zuschlagspflichtigeStandorte !== undefined) teile.push(`Zusatzstandorte ≥ ${v.individuellAb.zuschlagspflichtigeStandorte}`);
    if (v.individuellAb.aktiveMitarbeiter !== undefined) teile.push(`aktive MA ≥ ${v.individuellAb.aktiveMitarbeiter}`);
    schwellenHinweise.push({
      schwelle: "individuell",
      text: `Grenze für individuelles Angebot erreicht (${teile.join(" oder ")}).`,
    });
  }
  if (nichtAktiveEntwurfCount > 0) {
    schwellenHinweise.push({
      schwelle: "zukunft_eintritt",
      text: `${nichtAktiveEntwurfCount} Entwurfsperson(en) sind zum Stichtag ${personenStichtag} noch nicht aktiv (z. B. künftiger Eintritt) und werden erst ab Eintritt gezählt.`,
    });
  }
  if (zuordnungsHinweis) {
    schwellenHinweise.push({
      schwelle: "standortzuordnung",
      text: zuordnungsHinweis,
    });
  }

  const empfehlungTarifObj = tarifEmpfehlung !== tarifAktuell ? tarifVon(v, tarifEmpfehlung) : null;
  const empfehlungEingabe = empfehlungTarifObj
    ? planerEingabenFuerTarif(mNachher, empfehlungTarifObj, personenStichtag)
    : null;
  const empfehlungRechnung = empfehlungEingabe
    ? preisRechnen(versionId, {
        tarif: tarifEmpfehlung,
        planer: empfehlungEingabe.planer,
        betriebsleiter: empfehlungEingabe.betriebsleiter,
        standortPersonen: standortPersonenNachher,
        pakete,
        berechenbar,
        ...(inklusivPakete !== null ? { inklusivPakete } : {}),
        ...rabatte,
      })
    : null;

  const runde = (x) => Math.round(x * 100) / 100;
  return {
    version: versionId,
    monat,
    tarifAktuell,
    tarifEmpfehlung,
    passenderTarif: passend.tarif,
    mitarbeiter: { vorher: maVorher, neu: maNeu, nachher: maNachher },
    planer: { vorher: planerVorher, neu: planerNeu, nachher: planerNachher, zusatzVorher: zusatzPlanerVorher, zusatzNachher: zusatzPlanerNachher },
    standorte: { vorher: bestehendeStandorte.length, nachher: standortPersonenNachher.length },
    vorher: { gesamt: vorher.gesamt, zwischensumme: vorher.zwischensumme, rabatt: vorher.rabatt, posten: vorher.posten },
    nachher: { gesamt: nachher.gesamt, zwischensumme: nachher.zwischensumme, rabatt: nachher.rabatt, posten: nachher.posten, individuellesAngebot: nachher.individuellesAngebot },
    differenzMonatlich: runde(nachher.gesamt - vorher.gesamt),
    empfehlungRechnung: empfehlungRechnung ? { tarif: tarifEmpfehlung, gesamt: empfehlungRechnung.gesamt, posten: empfehlungRechnung.posten } : null,
    zuordnungsHinweis,
    schwellenHinweise,
  };
}

/* =========================== PERSISTENZ & AUDIT =========================== */

async function indexLesen(store) {
  const roh = await store.get(INDEX_KEY, { type: "json" });
  return Array.isArray(roh) ? roh.filter((x) => typeof x === "string" && ID_MUSTER.test(x)) : [];
}

async function indexEintragen(store, id) {
  return unterRaumsperre(INDEX_KEY, async () => {
    const liste = await indexLesen(store);
    if (!liste.includes(id)) {
      liste.unshift(id);
      await store.setJSON(INDEX_KEY, liste);
    }
  });
}

async function vorgangLesen(store, id) {
  if (!id || !ID_MUSTER.test(id)) return null;
  const v = await store.get(VORGANG_KEY(id), { type: "json" });
  return v && typeof v === "object" ? v : null;
}

async function vorgangSpeichern(store, vorgang) {
  vorgang.aktualisiertAm = jetztIso();
  await store.setJSON(VORGANG_KEY(vorgang.id), vorgang);
}

/**
 * Unveränderliches Audit-Protokoll (Schritt 16).
 * Speichert ausschließlich wer, wann, aktion, anzahl und nicht-sensible Metadaten.
 * Passwörter, Token, Codes oder Geheimnisse werden niemals protokolliert.
 */
async function auditAnhaengen(store, id, eintrag) {
  const alt = (await store.get(AUDIT_KEY(id), { type: "json" })) || [];
  const liste = Array.isArray(alt) ? alt : [];
  const neu = {
    nr: liste.length + 1,
    zeitpunkt: jetztIso(),
    wer: {
      art: eintrag.wer && eintrag.wer.art === "betreiber" ? "betreiber" : "kunde",
      name: textBereinigen((eintrag.wer && eintrag.wer.name) || "unbekannt", 80),
      rolle: textBereinigen((eintrag.wer && eintrag.wer.rolle) || "", 40),
    },
    aktion: textBereinigen(eintrag.aktion, 60),
    anzahl: Number.isFinite(Number(eintrag.anzahl)) ? Math.max(0, Math.round(Number(eintrag.anzahl))) : 0,
    hinweis: textBereinigen(eintrag.hinweis || "", 200),
    ...(eintrag.pruefsummen && typeof eintrag.pruefsummen === "object" ? { pruefsummen: eintrag.pruefsummen } : {}),
  };
  liste.push(neu);
  await store.setJSON(AUDIT_KEY(id), liste);
  return liste;
}

async function auditLesen(store, id) {
  const roh = await store.get(AUDIT_KEY(id), { type: "json" });
  return Array.isArray(roh) ? roh : [];
}

/**
 * Prüft und erzwingt die harte 4-Stunden-Ablaufgrenze (Schritt 5).
 * Ist der Zugriff aktiv und `jetzt >= gueltigBis`, wird er SOFORT atomar beendet.
 */
async function ablaufPruefen(store, vorgang) {
  if (!vorgang || !vorgang.zugriffAktiv) return vorgang;
  const jetzt = jetztMs();
  if (typeof vorgang.gueltigBis !== "number" || jetzt < vorgang.gueltigBis) return vorgang;
  return unterRaumsperre(LOCK_KEY(vorgang.id), async () => {
    const aktuell = await vorgangLesen(store, vorgang.id);
    if (!aktuell || !aktuell.zugriffAktiv) return aktuell || vorgang;
    const jetztImLock = jetztMs();
    if (typeof aktuell.gueltigBis !== "number" || jetztImLock < aktuell.gueltigBis) return aktuell;
    aktuell.zugriffAktiv = false;
    aktuell.status = "abgelaufen";
    aktuell.beendetAm = jetztIso(jetztImLock);
    aktuell.beendetGrund = "abgelaufen";
    await vorgangSpeichern(store, aktuell);
    const audit = await auditLesen(store, aktuell.id);
    if (!audit.some((e) => e && e.aktion === "zugriff_abgelaufen")) {
      await auditAnhaengen(store, aktuell.id, {
        wer: { art: "kunde", name: "System", rolle: "automatisch" },
        aktion: "zugriff_abgelaufen",
        anzahl: 0,
        hinweis: "Maximale Zugriffsdauer von 4 Stunden erreicht — Betreiberzugriff beendet.",
      });
    }
    return aktuell;
  });
}

/** Mandant aus dem Bestand eines Raums holen. */
async function mandantAusRaum(store, raum, mandantId) {
  const g = await bestandLesenStreng(store, raum);
  if (!g || !g.bestand || !Array.isArray(g.bestand.mandanten)) return { gelesen: null, mandant: null };
  const mandant = g.bestand.mandanten.find((m) => m && String(m.id) === String(mandantId)) || null;
  return { gelesen: g, mandant };
}

/** Deterministische kanonische JSON-Serialisierung für stabile SHA-256-Hashes. */
function kanonischJson(wert) {
  if (wert === null || wert === undefined) return "null";
  if (typeof wert === "number") return Number.isFinite(wert) ? JSON.stringify(wert) : "null";
  if (typeof wert !== "object") return JSON.stringify(wert);
  if (Array.isArray(wert)) return `[${wert.map((x) => kanonischJson(x)).join(",")}]`;
  const keys = Object.keys(wert).filter((k) => !VERBOTENE_SCHLUESSEL.has(k) && wert[k] !== undefined).sort();
  return `{${keys.map((k) => `${JSON.stringify(k)}:${kanonischJson(wert[k])}`).join(",")}}`;
}

/** Deterministischer SHA-256 über den vollständigen Einrichtungsentwurf. */
export function entwurfsHashBerechnen(vorgang) {
  return createHash("sha256")
    .update(kanonischJson({
      personal: Array.isArray(vorgang && vorgang.personal) ? vorgang.personal : [],
      schichtplan: Array.isArray(vorgang && vorgang.schichtplan) ? vorgang.schichtplan : [],
      rollenEntwurf: vorgang && vorgang.rollenEntwurf && typeof vorgang.rollenEntwurf === "object" ? vorgang.rollenEntwurf : {},
    }))
    .digest("hex");
}

/** Deterministischer SHA-256 über die Preis- und Tarifvorschau. */
export function vorschauHashBerechnen(preisVorschau) {
  return createHash("sha256").update(kanonischJson(preisVorschau || null)).digest("hex");
}

function hashGleich(a, b) {
  if (typeof a !== "string" || typeof b !== "string") return false;
  const ha = a.trim().toLowerCase();
  const hb = b.trim().toLowerCase();
  if (!/^[a-f0-9]{64}$/.test(ha) || !/^[a-f0-9]{64}$/.test(hb)) return false;
  return timingSafeEqual(Buffer.from(ha, "hex"), Buffer.from(hb, "hex"));
}

/** Vermerkt Kundenaktivität (setzt die 30-Tage-Frist und eine frühere 7d-Erinnerung zurück). Betreiberaktionen rufen dies NIE auf. */
function kundenAktivitaetVermerken(vorgang, ms) {
  vorgang.letzteKundenAktivitaetAm = jetztIso(ms);
  vorgang.erinnerung7dAm = null;
  vorgang.erinnerung7dFristBis = null;
}

/** Maßgeblicher Fristanker eines offenen Entwurfs (P12: Betreiberaktivität wie aktualisiertAm/uebergebenAm verlängert die Frist NICHT). */
function entwurfReferenzMs(vorgang) {
  const roh = vorgang.letzteKundenAktivitaetAm || vorgang.entschiedenAm || vorgang.genehmigtAmIso || vorgang.beantragtAm || "";
  const ms = Date.parse(roh);
  return Number.isFinite(ms) ? ms : NaN;
}

const uploadNachweisVon = (q) => (q && typeof q === "object"
  ? {
      format: q.format || null,
      zeilen: Number.isInteger(q.zeilen) ? q.zeilen : 0,
      formelNeutralisiert: Number.isInteger(q.formelNeutralisiert) ? q.formelNeutralisiert : 0,
      hochgeladenAm: q.hochgeladenAm || null,
      sha256: typeof q.sha256 === "string" ? q.sha256 : null,
    }
  : null);

/**
 * Entfernt aktive Upload-Nutzdaten und Quell-Metadaten (inkl. Dateiname) nach bestätigter Übernahme (P12-a).
 * Erhält ausschließlich personenfreie Prüfsummen/Zahlen in `uploadNachweis` und das unveränderliche Audit-Protokoll.
 */
function originaluploadsEntfernen(vorgang, ms) {
  const personalEntfernt = Array.isArray(vorgang.personal) ? vorgang.personal.length : 0;
  const schichtplanEntfernt = Array.isArray(vorgang.schichtplan) ? vorgang.schichtplan.length : 0;
  const hatteUploads = personalEntfernt > 0 || schichtplanEntfernt > 0
    || vorgang.personalQuelle != null || vorgang.schichtplanQuelle != null;
  if (hatteUploads && !vorgang.uploadNachweis) {
    vorgang.uploadNachweis = {
      personal: uploadNachweisVon(vorgang.personalQuelle),
      schichtplan: uploadNachweisVon(vorgang.schichtplanQuelle),
    };
  }
  vorgang.personal = [];
  vorgang.schichtplan = [];
  vorgang.rollenEntwurf = {};
  vorgang.konflikte = [];
  vorgang.personalQuelle = null;
  vorgang.schichtplanQuelle = null;
  if (hatteUploads) {
    vorgang.uploadsEntferntAm = vorgang.uploadsEntferntAm || jetztIso(ms);
  }
  const pruefsummen = {};
  if (vorgang.uploadNachweis?.personal?.sha256) pruefsummen.personal = vorgang.uploadNachweis.personal.sha256;
  if (vorgang.uploadNachweis?.schichtplan?.sha256) pruefsummen.schichtplan = vorgang.uploadNachweis.schichtplan.sha256;
  return {
    hatteUploads,
    entferntGesamt: personalEntfernt + schichtplanEntfernt,
    pruefsummen: Object.keys(pruefsummen).length ? pruefsummen : null,
  };
}

/**
 * Entfernt sämtliche personenbezogenen Entwurfsdaten (Personal, Schichtplan, Rollenentwurf,
 * Konfliktmeldungen, Dateiquellen, Freitext-Ablehnungsgrund, Preisvorschau, Akteurnamen)
 * aus einem abgelaufenen/beendeten Vorgang; das unveränderliche Audit-Protokoll bleibt erhalten.
 */
async function vorgangPiiBereinigen(store, vorgang, ms, fristTage, hinweis = null) {
  const personalEntfernt = Array.isArray(vorgang.personal) ? vorgang.personal.length : 0;
  const schichtplanEntfernt = Array.isArray(vorgang.schichtplan) ? vorgang.schichtplan.length : 0;
  vorgang.personal = [];
  vorgang.schichtplan = [];
  vorgang.rollenEntwurf = {};
  vorgang.konflikte = [];
  vorgang.personalQuelle = null;
  vorgang.schichtplanQuelle = null;
  vorgang.uploadNachweis = null;
  vorgang.ablehnungGrund = null;
  vorgang.preisVorschau = null;
  vorgang.beantragtVon = null;
  vorgang.entschiedenVon = null;
  vorgang.piiBereinigtAm = jetztIso(ms);
  await vorgangSpeichern(store, vorgang);
  await auditAnhaengen(store, vorgang.id, {
    wer: { art: "kunde", name: "System", rolle: "automatisch" },
    aktion: "aufbewahrung_bereinigt",
    anzahl: personalEntfernt + schichtplanEntfernt,
    hinweis: hinweis || `Aufbewahrungsfrist (${fristTage} Tage) erreicht — Entwurfsdaten unwiderruflich bereinigt.`,
  });
}

/**
 * 30-Tage-Aufbewahrungsprüfung für beendete Einrichtungsvorgänge UND offene Einrichtungsentwürfe (P12).
 * - Offene Entwürfe: Frist läuft ab letzter Kundenaktivität (Betreiberaktivität verlängert NICHT!).
 * - Erinnerung 7 Tage vor Ablauf (Tag 23 von 30): deterministischer/idempotenter Marker `erinnerung7dAm`
 *   + Audit-Vermerk (0 E-Mails an Dritte, keine Löschwirkung).
 * - Solange loeschwirkungFreigegeben() false ist, erfolgt keinerlei irreversible Löschung (nur Zählvorschau).
 */
export async function einrichtungsAufbewahrungPruefen(
  store,
  { ms = jetztMs(), fristTage = ENTWURF_FRIST_TAGE, erinnerungVorherTage = ENTWURF_ERINNERUNG_VORHER_TAGE } = {},
) {
  const loeschFrei = loeschwirkungFreigegeben();
  const rohTage = Number(fristTage);
  const tage = Number.isFinite(rohTage) && rohTage >= 1 ? rohTage : ENTWURF_FRIST_TAGE;
  const rohErinn = erinnerungVorherTage !== null && erinnerungVorherTage !== undefined
    ? Number(erinnerungVorherTage)
    : NaN;
  const erinnTage = Number.isFinite(rohErinn) && rohErinn >= 0
    ? Math.min(rohErinn, Math.max(0, tage - 1))
    : Math.min(ENTWURF_ERINNERUNG_VORHER_TAGE, Math.max(0, tage - 1));
  const fristMs = tage * 86400_000;
  const erinnMs = erinnTage * 86400_000;
  const erinnAbMs = (tage - erinnTage) * 86400_000;
  if (!Number.isFinite(ms)) {
    return {
      modus: loeschFrei ? "aktiv" : "vorschau",
      loeschwirkungFreigegeben: loeschFrei,
      fristTage: tage,
      erinnerungVorherTage: erinnTage,
      geprueft: 0,
      kandidaten: [],
      offeneKandidaten: [],
      erinnerungen: [],
      geloescht: 0,
    };
  }
  const ids = await indexLesen(store);
  const kandidaten = [];
  const offeneKandidaten = [];
  const erinnerungen = [];
  let geloescht = 0;
  for (const id of ids) {
    const v = await vorgangLesen(store, id);
    if (!v || v.piiBereinigtAm) continue;

    /* P12-b / P12-c: Offene Einrichtungsentwürfe (Betreiberaktivität verlängert die Frist NICHT) */
    if (OFFENE_ENTWURF_STATUS.has(v.status)) {
      if (v.zugriffAktiv && (typeof v.gueltigBis !== "number" || ms < v.gueltigBis)) continue;
      const refMs = entwurfReferenzMs(v);
      if (!Number.isFinite(refMs)) continue;
      const alterMs = ms - refMs;
      const fristBisIso = new Date(refMs + fristMs).toISOString();

      if (alterMs > fristMs) {
        if (!loeschFrei || !loeschwirkungFreigegeben()) {
          kandidaten.push(v.id);
          offeneKandidaten.push(v.id);
          continue;
        }
        const aktion = await unterRaumsperre(LOCK_KEY(id), async () => {
          if (!loeschwirkungFreigegeben()) return "skip";
          const aktuell = await vorgangLesen(store, id);
          if (!aktuell || aktuell.piiBereinigtAm || !OFFENE_ENTWURF_STATUS.has(aktuell.status)) return "skip";
          if (aktuell.zugriffAktiv && (typeof aktuell.gueltigBis !== "number" || ms < aktuell.gueltigBis)) return "skip";
          const refAktuell = entwurfReferenzMs(aktuell);
          if (!Number.isFinite(refAktuell) || ms - refAktuell <= fristMs) return "skip";
          const fristBisAktuell = new Date(refAktuell + fristMs).toISOString();
          /* P12-c (P2.1): Bei erinnTage > 0 offene Entwürfe erst löschen, wenn die Erinnerung für diese
             Frist gesetzt wurde und mindestens erinnTage zurückliegt; sonst erst Erinnerung vormerken. */
          if (erinnTage > 0) {
            const erinnZeit = aktuell.erinnerung7dFristBis === fristBisAktuell
              ? Date.parse(aktuell.erinnerung7dAm || "")
              : NaN;
            if (!Number.isFinite(erinnZeit)) {
              aktuell.erinnerung7dAm = jetztIso(ms);
              aktuell.erinnerung7dFristBis = fristBisAktuell;
              await store.setJSON(VORGANG_KEY(aktuell.id), aktuell);
              await auditAnhaengen(store, id, {
                wer: { art: "kunde", name: "System", rolle: "automatisch" },
                aktion: "aufbewahrung_erinnerung_7d",
                anzahl: 1,
                hinweis: `Erinnerung vorgemerkt (Fristablauf am ${fristBisAktuell.slice(0, 10)}, Vorgang ${id}): Bereinigung erst nach ${erinnTage} Tagen Nachfrist.`,
              });
              return "erinnert";
            }
            if (ms - erinnZeit < erinnMs) {
              return "nachfrist";
            }
          }
          aktuell.zugriffAktiv = false;
          aktuell.status = "abgelaufen";
          aktuell.beendetAm = jetztIso(ms);
          aktuell.beendetGrund = "inaktivitaet_30d";
          await vorgangPiiBereinigen(
            store,
            aktuell,
            ms,
            tage,
            `Offener Einrichtungsentwurf: ${tage} Tage ohne Kundenaktivität — Entwurfsdaten unwiderruflich bereinigt.`,
          );
          return "bereinigt";
        });
        if (aktion === "bereinigt") {
          kandidaten.push(id);
          offeneKandidaten.push(id);
          geloescht++;
        } else if (aktion === "erinnert") {
          erinnerungen.push(id);
        }
        continue;
      }

      if (erinnTage > 0 && alterMs >= erinnAbMs && (!v.erinnerung7dAm || v.erinnerung7dFristBis !== fristBisIso)) {
        const erinnert = await unterRaumsperre(LOCK_KEY(id), async () => {
          const aktuell = await vorgangLesen(store, id);
          if (!aktuell || aktuell.piiBereinigtAm || !OFFENE_ENTWURF_STATUS.has(aktuell.status)) return false;
          if (aktuell.zugriffAktiv && (typeof aktuell.gueltigBis !== "number" || ms < aktuell.gueltigBis)) return false;
          const refAktuell = entwurfReferenzMs(aktuell);
          if (!Number.isFinite(refAktuell)) return false;
          const alterAktuell = ms - refAktuell;
          const fristBisAktuell = new Date(refAktuell + fristMs).toISOString();
          if (alterAktuell < erinnAbMs || alterAktuell > fristMs) return false;
          if (aktuell.erinnerung7dAm && aktuell.erinnerung7dFristBis === fristBisAktuell) return false;
          aktuell.erinnerung7dAm = jetztIso(ms);
          aktuell.erinnerung7dFristBis = fristBisAktuell;
          /* aktualisiertAm bewusst unverändert halten: Systemerinnerung verändert keine Aktivitätszeit. */
          await store.setJSON(VORGANG_KEY(aktuell.id), aktuell);
          await auditAnhaengen(store, id, {
            wer: { art: "kunde", name: "System", rolle: "automatisch" },
            aktion: "aufbewahrung_erinnerung_7d",
            anzahl: 1,
            hinweis: `Erinnerung vorgemerkt: ${erinnTage} Tage vor Fristablauf am ${fristBisAktuell.slice(0, 10)} ohne Kundenaktivität (Vorgang ${id}).`,
          });
          return true;
        });
        if (erinnert) erinnerungen.push(id);
      }
      continue;
    }

    /* Beendete Einrichtungsvorgänge (bestehende 30-Tage-Logik) */
    if (v.zugriffAktiv || !BEENDETE_VORGANG_STATUS.has(v.status)) continue;
    const zeit = Date.parse(v.beendetAm || v.uebernommenAm || v.aktualisiertAm || "");
    if (!Number.isFinite(zeit) || ms - zeit <= fristMs) continue;
    if (!loeschFrei || !loeschwirkungFreigegeben()) {
      kandidaten.push(v.id);
      continue;
    }
    const bereinigt = await unterRaumsperre(LOCK_KEY(id), async () => {
      if (!loeschwirkungFreigegeben()) return false;
      const aktuell = await vorgangLesen(store, id);
      if (!aktuell || aktuell.zugriffAktiv || aktuell.piiBereinigtAm) return false;
      if (!BEENDETE_VORGANG_STATUS.has(aktuell.status)) return false;
      const zeitAktuell = Date.parse(aktuell.beendetAm || aktuell.uebernommenAm || aktuell.aktualisiertAm || "");
      if (!Number.isFinite(zeitAktuell) || ms - zeitAktuell <= fristMs) return false;
      await vorgangPiiBereinigen(store, aktuell, ms, tage);
      return true;
    });
    if (bereinigt) {
      kandidaten.push(id);
      geloescht++;
    }
  }
  const aktivAmEnde = loeschFrei && loeschwirkungFreigegeben();
  return {
    modus: aktivAmEnde ? "aktiv" : "vorschau",
    loeschwirkungFreigegeben: aktivAmEnde,
    fristTage: tage,
    erinnerungVorherTage: erinnTage,
    geprueft: ids.length,
    kandidaten,
    offeneKandidaten,
    erinnerungen,
    geloescht,
  };
}

/** Zusammenfassung ohne sensible Zeileninhalte (für Listenansicht & abgelaufenen Betreiberzugriff). */
function vorgangZusammenfassung(v) {
  const fehler = (v.konflikte || []).filter((k) => k.schwere === "fehler").length;
  const warnungen = (v.konflikte || []).filter((k) => k.schwere === "warnung").length;
  const restMs = v.zugriffAktiv && typeof v.gueltigBis === "number" ? Math.max(0, v.gueltigBis - jetztMs()) : 0;
  return {
    id: v.id,
    raum: v.raum,
    mandantId: v.mandantId,
    mandantName: v.mandantName,
    grund: v.grund,
    umfang: v.umfang,
    status: v.status,
    zugriffAktiv: !!v.zugriffAktiv,
    beantragtAm: v.beantragtAm,
    entschiedenAm: v.entschiedenAm,
    ablehnungGrund: v.ablehnungGrund,
    genehmigtAmIso: v.genehmigtAmIso,
    gueltigBisIso: v.gueltigBisIso,
    restMs,
    beendetAm: v.beendetAm,
    beendetGrund: v.beendetGrund,
    uebergebenAm: v.uebergebenAm,
    uebernommenAm: v.uebernommenAm,
    uebernahmeErgebnis: v.uebernahmeErgebnis,
    entwurfsHash: entwurfsHashBerechnen(v),
    vorschauHash: vorschauHashBerechnen(v.preisVorschau),
    anzahlPersonal: (v.personal || []).length,
    anzahlPersonalAktiv: (v.personal || []).filter((p) => !p.ausgeschlossen).length,
    anzahlSchichtplan: (v.schichtplan || []).length,
    anzahlKonflikteFehler: fehler,
    anzahlKonflikteWarnung: warnungen,
    personalQuelle: v.personalQuelle,
    schichtplanQuelle: v.schichtplanQuelle,
    uploadNachweis: v.uploadNachweis || null,
    uploadsEntferntAm: v.uploadsEntferntAm || null,
    letzteKundenAktivitaetAm: v.letzteKundenAktivitaetAm || null,
    entwurfAblaufAm: OFFENE_ENTWURF_STATUS.has(v.status) && !v.piiBereinigtAm && Number.isFinite(entwurfReferenzMs(v))
      ? new Date(entwurfReferenzMs(v) + ENTWURF_FRIST_TAGE * 86400_000).toISOString()
      : null,
    erinnerung7dAm: v.erinnerung7dAm || null,
    erinnerung7dFristBis: v.erinnerung7dFristBis || null,
    piiBereinigtAm: v.piiBereinigtAm || null,
    aktualisiertAm: v.aktualisiertAm,
  };
}

/** Vollständige Ansicht (für Kunden immer; für Betreiber nur bei aktivem Zugriff ohne Passwörter). */
function vorgangDetailFuer(v, { istBetreiber, audit }) {
  const basis = vorgangZusammenfassung(v);
  const rohdatenErlaubt = !istBetreiber || !!v.zugriffAktiv;
  return {
    ...basis,
    personal: rohdatenErlaubt ? (v.personal || []) : [],
    schichtplan: rohdatenErlaubt ? (v.schichtplan || []) : [],
    rollenEntwurf: rohdatenErlaubt ? (v.rollenEntwurf || {}) : {},
    konflikte: rohdatenErlaubt ? (v.konflikte || []) : [],
    preisVorschau: rohdatenErlaubt ? (v.preisVorschau || null) : null,
    rohdatenVerborgen: !rohdatenErlaubt,
    audit: audit || [],
  };
}

/**
 * Prüft verifizierte Inhaberschaft (`m.inhaberId` oder `erstleitung-marke`) oder eine
 * ausdrückliche serverseitig hinterlegte `einrichtungsvollmacht: true`.
 * Nicht-Inhaber mit bloßem `org.edit` ohne Vollmacht werden fail-closed mit 403 VOLLMACHT_ERFORDERLICH abgewiesen.
 */
async function vollmachtPruefen(store, auth, mandantOverride = null) {
  if (auth.istBetreiber) {
    return { ok: false, antwort: fehlerAntwort(403, "NUR_KUNDE", "Nur der Kunde darf diese Aktion ausführen.") };
  }
  const mandant = mandantOverride || auth.mandant;
  if (!mandant || typeof mandant !== "object") {
    return { ok: false, antwort: fehlerAntwort(403, "VOLLMACHT_ERFORDERLICH", "Mandant für die Vollmachtprüfung nicht verfügbar.") };
  }
  const s = auth.sitzung || {};
  const personId = s.person !== null && s.person !== undefined && s.person !== "" ? String(s.person) : null;
  const personen = Array.isArray(mandant.personen) ? mandant.personen : [];
  const personObj = personId ? personen.find((p) => p && String(p.id) === personId) || null : null;
  if (s.einrichtungsvollmacht === true || (personObj && personObj.einrichtungsvollmacht === true)) {
    return { ok: true, art: "vollmacht" };
  }

  const inhaberId = typeof mandant.inhaberId === "string" && mandant.inhaberId.trim() !== ""
    ? mandant.inhaberId.trim()
    : null;
  if (inhaberId) {
    if (personId && personId === inhaberId && auth.wer.rolle === "leitung") {
      return { ok: true, art: "inhaber" };
    }
    return {
      ok: false,
      antwort: fehlerAntwort(403, "VOLLMACHT_ERFORDERLICH", "Für diese Einrichtungsfreigabe ist die verifizierte Inhaberschaft oder eine ausdrückliche Einrichtungsvollmacht erforderlich."),
    };
  }

  let erstMarke = null;
  try {
    erstMarke = await erstleitungMarkeLesen(store, auth.raum, auth.mandantId);
  } catch {
    return {
      ok: false,
      antwort: fehlerAntwort(403, "VOLLMACHT_ERFORDERLICH", "Inhaberschaftsstatus konnte nicht sicher geprüft werden."),
    };
  }
  if (erstMarke && typeof erstMarke.personId === "string" && erstMarke.personId.trim() !== "") {
    if (personId && personId === erstMarke.personId.trim() && auth.wer.rolle === "leitung") {
      return { ok: true, art: "erstleitung" };
    }
    return {
      ok: false,
      antwort: fehlerAntwort(403, "VOLLMACHT_ERFORDERLICH", "Für diese Einrichtungsfreigabe ist die verifizierte Erstleitung oder eine ausdrückliche Einrichtungsvollmacht erforderlich."),
    };
  }

  if (auth.wer.rolle === "leitung" && personObj && personObj.rolle === "leitung") {
    return { ok: true, art: "leitung" };
  }
  return {
    ok: false,
    antwort: fehlerAntwort(403, "VOLLMACHT_ERFORDERLICH", "Für diese Einrichtungsfreigabe ist eine verifizierte Leitungs-Inhaberschaft oder eine ausdrückliche Einrichtungsvollmacht erforderlich."),
  };
}

/** Sitzungsprüfung für Betreiber oder berechtigte Kundenleitung (org.edit). */
async function sitzungPruefen(req, store) {
  const gelesen = await arbeitssitzungLesen(req, { store });
  const s = gelesen && gelesen.sitzung;
  if (!s) return { ok: false, antwort: fehlerAntwort(401, "NICHT_ANGEMELDET", "Bitte zuerst anmelden.") };
  if (s.demo === true || s.nurSicherung === true || s.intelligence === true || s.platzhalter === true || s.support === true) {
    return { ok: false, antwort: fehlerAntwort(403, "KEIN_ZUGRIFF", "Keine Berechtigung für den Einrichtungszugriff.") };
  }
  if (s.rolle === "betreiber") {
    if (betreiberPflicht() && s.zweifaktor !== true) {
      await sitzungBeenden(merkmalAus(req));
      return {
        ok: false,
        antwort: fehlerAntwort(401, "ZWEITER_FAKTOR", "Für Betreiber ist ein zweiter Faktor Pflicht. Bitte neu anmelden.", { zweifaktor: "neu-anmelden" }),
      };
    }
    return {
      ok: true,
      sitzung: s,
      istBetreiber: true,
      raum: qaBetreiberRaum(s),
      wer: { art: "betreiber", name: textBereinigen(s.name || "Betreiber", 80), rolle: "betreiber" },
    };
  }
  if (!sitzungsRolleBekannt(s.rolle)) {
    return { ok: false, antwort: fehlerAntwort(403, "KEIN_ZUGRIFF", "Keine Berechtigung für den Einrichtungszugriff.") };
  }
  const tor = await sitzungsRaumTor(store, s);
  if (tor) return { ok: false, antwort: tor };
  const g = await bestandLesenStreng(store, s.bestand);
  const m = g && g.bestand ? eigenerMandant(g.bestand, s) : null;
  if (!m) return { ok: false, antwort: fehlerAntwort(403, "KEIN_MANDANT", "Kein gültiger Mandant in dieser Sitzung.") };
  const rolle = wirksameRolle(s, g.bestand);
  if (rollenSitzungOhneFaktor(s, rolle)) {
    await sitzungBeenden(merkmalAus(req));
    return {
      ok: false,
      antwort: fehlerAntwort(401, "ZWEITER_FAKTOR", "Für diese Rolle ist ein zweiter Faktor Pflicht. Bitte neu anmelden.", { zweifaktor: "neu-anmelden" }),
    };
  }
  const hatRecht = sitzungsRolleBekannt(rolle) && (rolle === "leitung" || darf(rolle, "org.edit"));
  if (!hatRecht) {
    return {
      ok: false,
      antwort: fehlerAntwort(403, "KEIN_ZUGRIFF", "Der Einrichtungszugriff darf nur von der Leitung verwaltet werden."),
    };
  }
  return {
    ok: true,
    sitzung: s,
    istBetreiber: false,
    mandant: m,
    raum: s.bestand,
    mandantId: String(m.id),
    wer: { art: "kunde", name: textBereinigen(s.name || "Leitung", 80), rolle },
  };
}

/** Strikte Mandantentrennung: Kunde sieht/ändert ausschließlich Anfragen des eigenen Mandanten. */
function darfVorgangSehen(auth, vorgang) {
  if (auth.istBetreiber) {
    return !auth.raum || String(vorgang.raum) === String(auth.raum);
  }
  return String(vorgang.raum) === String(auth.raum) && String(vorgang.mandantId) === String(auth.mandantId);
}

/** Rumpf sicher als JSON lesen (inkl. Tiefen- und Größenschutz). */
async function jsonLesen(req, maxBytes = 2 * 1024 * 1024) {
  const cl = Number(req.headers.get("content-length") || 0);
  if (cl > maxBytes) return { fehler: fehlerAntwort(413, "ZU_GROSS", "Anfrage überschreitet die erlaubte Größe.") };
  let text;
  try {
    text = await req.text();
  } catch {
    return { fehler: fehlerAntwort(400, "RUMPF_FEHLER", "Anfragerumpf konnte nicht gelesen werden.") };
  }
  if (Buffer.byteLength(text, "utf8") > maxBytes) {
    return { fehler: fehlerAntwort(413, "ZU_GROSS", "Anfrage überschreitet die erlaubte Größe.") };
  }
  let daten;
  try {
    daten = JSON.parse(text || "{}");
  } catch {
    return { fehler: fehlerAntwort(400, "UNGUELTIGES_JSON", "Anfragerumpf ist kein gültiges JSON.") };
  }
  if (!daten || typeof daten !== "object" || Array.isArray(daten)) {
    return { fehler: fehlerAntwort(400, "UNGUELTIGES_JSON", "JSON-Objekt erwartet.") };
  }
  if (hatVerbotenenSchluessel(daten)) {
    return { fehler: fehlerAntwort(400, "SCHLUESSEL_VERBOTEN", "Unzulässiger Objektschlüssel.") };
  }
  const obj = sauberesObjekt(daten);
  if (!obj) return { fehler: fehlerAntwort(400, "UNGUELTIGES_JSON", "JSON-Objekt erwartet.") };
  if (zuTief(obj)) return { fehler: jsonAntwort(zuTiefRumpf(), 400) };
  return { daten: obj };
}

/** Prüft, ob der Betreiber aktuell noch schreibend auf den Vorgang zugreifen darf (Schritte 4, 5, 11, 15). */
function betreiberZugriffPruefen(vorgang) {
  if (!vorgang.zugriffAktiv || vorgang.status !== "aktiv") {
    const grund = vorgang.beendetGrund || vorgang.status;
    const code = grund === "abgelaufen" ? "ZUGRIFF_ABGELAUFEN" : grund === "widerrufen" ? "ZUGRIFF_WIDERRUFEN" : "ZUGRIFF_BEENDET";
    return fehlerAntwort(403, code, `Betreiberzugriff ist nicht aktiv (Grund: ${grund}).`, { beendetGrund: grund, status: vorgang.status });
  }
  if (typeof vorgang.gueltigBis === "number" && jetztMs() >= vorgang.gueltigBis) {
    return fehlerAntwort(403, "ZUGRIFF_ABGELAUFEN", "Die maximale Zugriffsdauer von 4 Stunden ist abgelaufen.", { beendetGrund: "abgelaufen", status: "abgelaufen" });
  }
  return null;
}

async function betreiberSchreibFaktorPruefen(auth, store, code, aktionHinweis) {
  if (!auth.istBetreiber) return null;
  const faktor = await betreiberFaktorFrisch({ store, k: kennungPerson(auth.sitzung), sitzung: auth.sitzung, code });
  if (faktor && faktor.antwort) return faktor.antwort;
  if (betreiberPflicht() && (!faktor || faktor.aktiv !== true)) {
    return fehlerAntwort(
      403,
      "ZWEITER_FAKTOR",
      `${aktionHinweis} braucht einen eingerichteten zweiten Faktor und einen frischen Code aus der App.`,
      { zweifaktor: "einrichten" }
    );
  }
  return null;
}

/* =============================== HANDLER ================================ */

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

  const auth = await sitzungPruefen(req, store);
  if (!auth.ok) return auth.antwort;

  if (pfad !== "/api/einrichtungszugriff/personal" && pfad !== "/api/einrichtungszugriff/schichtplan") {
    const b = await bremse(req.method === "GET" ? "lesen" : "schreiben", kennungPerson(auth.sitzung));
    if (b.fehler) return fehlerAntwort(503, "BREMSE_NICHT_VERFUEGBAR", "Die Anfrageprüfung ist gerade nicht verfügbar. Bitte später erneut versuchen.");
    if (!b.frei) return zuVielAntwort(b.wartet);
  }

  /* --- 1. Betreiber beantragt Einrichtung --- */
  if (pfad === "/api/einrichtungszugriff/anfragen") {
    if (req.method !== "POST") return fehlerAntwort(405, "METHODE", "Nur POST erlaubt.");
    if (!auth.istBetreiber) return fehlerAntwort(403, "NUR_BETREIBER", "Nur der Betreiber darf Einrichtungszugriff beantragen.");
    const parsed = await jsonLesen(req, 64 * 1024);
    if (parsed.fehler) return parsed.fehler;
    const { raum, mandantId, grund, umfang } = parsed.daten;
    const zielRaum = textBereinigen(raum, 120);
    const zielMandantId = textBereinigen(mandantId, 80);
    const grundSauber = textBereinigen(grund, 400);
    const umfangSauber = textBereinigen(umfang || "Personal, Schichtplan, Rollenentwurf", 300);
    if (!zielRaum || !zielMandantId || grundSauber.length < 3) {
      return fehlerAntwort(422, "ANGABEN_FEHLEN", "Bitte Mandant, Raum und einen Grund (mind. 3 Zeichen) angeben.");
    }
    if (auth.istBetreiber && auth.raum && zielRaum !== auth.raum) {
      return fehlerAntwort(403, "RAUM_GESPERRT", "Dieser Betreiberzugang ist auf seinen eigenen Datenraum begrenzt.");
    }
    const faktorFehler = await betreiberSchreibFaktorPruefen(auth, store, parsed.daten.zweifaktor, "Die Einrichtungsanfrage");
    if (faktorFehler) return faktorFehler;
    const { mandant } = await mandantAusRaum(store, zielRaum, zielMandantId);
    if (!mandant) return fehlerAntwort(404, "MANDANT_NICHT_GEFUNDEN", "Mandant wurde in diesem Datenraum nicht gefunden.");

    const id = `ez-${randomBytes(12).toString("hex")}`;
    const vorgang = {
      id,
      version: 1,
      raum: zielRaum,
      mandantId: zielMandantId,
      mandantName: textBereinigen(mandant.name || zielMandantId, 120),
      grund: grundSauber,
      umfang: umfangSauber,
      status: "beantragt",
      beantragtVon: auth.wer,
      beantragtAm: jetztIso(),
      entschiedenVon: null,
      entschiedenAm: null,
      ablehnungGrund: null,
      genehmigtAm: null,
      genehmigtAmIso: null,
      gueltigBis: null,
      gueltigBisIso: null,
      zugriffAktiv: false,
      beendetAm: null,
      beendetGrund: null,
      uebergebenAm: null,
      uebernommenAm: null,
      uebernahmeErgebnis: null,
      personal: [],
      personalQuelle: null,
      schichtplan: [],
      schichtplanQuelle: null,
      uploadNachweis: null,
      uploadsEntferntAm: null,
      letzteKundenAktivitaetAm: null,
      erinnerung7dAm: null,
      erinnerung7dFristBis: null,
      rollenEntwurf: {},
      konflikte: [],
      preisVorschau: (await preisCacheAusStoreLaden(store), preisAuswirkungBerechnen({ personal: [], rollenEntwurf: {} }, mandant)),
      aktualisiertAm: jetztIso(),
    };
    await vorgangSpeichern(store, vorgang);
    await indexEintragen(store, id);
    const audit = await auditAnhaengen(store, id, {
      wer: auth.wer,
      aktion: "anfrage_erstellt",
      anzahl: 1,
      hinweis: `Einrichtung beantragt (${umfangSauber}).`,
    });
    return jsonAntwort({ ok: true, vorgang: vorgangDetailFuer(vorgang, { istBetreiber: true, audit }) }, 201);
  }

  /* --- 2. Übersicht (mandantenspezifisch für Kunden, alle für Betreiber) --- */
  if (pfad === "/api/einrichtungszugriff/liste") {
    if (req.method !== "GET") return fehlerAntwort(405, "METHODE", "Nur GET erlaubt.");
    const ids = await indexLesen(store);
    const liste = [];
    for (const id of ids) {
      let v = await vorgangLesen(store, id);
      if (!v) continue;
      if (!darfVorgangSehen(auth, v)) continue;
      v = await ablaufPruefen(store, v);
      liste.push(vorgangZusammenfassung(v));
    }
    return jsonAntwort({ ok: true, vorgaenge: liste });
  }

  /* --- Detail (GET ?id=...) --- */
  if (pfad === "/api/einrichtungszugriff/detail") {
    if (req.method !== "GET") return fehlerAntwort(405, "METHODE", "Nur GET erlaubt.");
    const id = url.searchParams.get("id") || "";
    if (!ID_MUSTER.test(id)) return fehlerAntwort(404, "NICHT_GEFUNDEN", "Einrichtungsvorgang nicht gefunden.");
    return unterRaumsperre(LOCK_KEY(id), async () => {
      let v = await vorgangLesen(store, id);
      if (!v || !darfVorgangSehen(auth, v)) return fehlerAntwort(404, "NICHT_GEFUNDEN", "Einrichtungsvorgang nicht gefunden.");
      v = await ablaufPruefen(store, v);
      const { mandant } = await mandantAusRaum(store, v.raum, v.mandantId);
      if (mandant && v.status !== "uebernommen" && !v.piiBereinigtAm) {
        await preisCacheAusStoreLaden(store);
        v.konflikte = konflikteErkennen(v, mandant);
        v.preisVorschau = preisAuswirkungBerechnen(v, mandant);
      }
      const audit = await auditLesen(store, id);
      return jsonAntwort({ ok: true, vorgang: vorgangDetailFuer(v, { istBetreiber: auth.istBetreiber, audit }) });
    });
  }

  /* --- 13. Preis- und Tarifauswirkung --- */
  if (pfad === "/api/einrichtungszugriff/preise") {
    if (req.method !== "GET") return fehlerAntwort(405, "METHODE", "Nur GET erlaubt.");
    const id = url.searchParams.get("id") || "";
    if (!ID_MUSTER.test(id)) return fehlerAntwort(404, "NICHT_GEFUNDEN", "Einrichtungsvorgang nicht gefunden.");
    return unterRaumsperre(LOCK_KEY(id), async () => {
      let v = await vorgangLesen(store, id);
      if (!v || !darfVorgangSehen(auth, v)) return fehlerAntwort(404, "NICHT_GEFUNDEN", "Einrichtungsvorgang nicht gefunden.");
      v = await ablaufPruefen(store, v);
      if (auth.istBetreiber) {
        const sperre = betreiberZugriffPruefen(v);
        if (sperre) return sperre;
      }
      const { mandant } = await mandantAusRaum(store, v.raum, v.mandantId);
      if (!mandant) return fehlerAntwort(404, "MANDANT_NICHT_GEFUNDEN", "Mandant nicht gefunden.");
      const preisVorschau = v.piiBereinigtAm
        ? null
        : v.status === "uebernommen" && v.preisVorschau
          ? v.preisVorschau
          : (await preisCacheAusStoreLaden(store), preisAuswirkungBerechnen(v, mandant));
      return jsonAntwort({
        ok: true,
        preisVorschau,
        entwurfsHash: entwurfsHashBerechnen(v),
        vorschauHash: vorschauHashBerechnen(preisVorschau),
        zugriffAktiv: !!v.zugriffAktiv,
        status: v.status,
      });
    });
  }

  /* --- 16. Audit-Protokoll (Kunde und Betreiber, unveränderlich) --- */
  if (pfad === "/api/einrichtungszugriff/audit") {
    if (req.method !== "GET") return fehlerAntwort(405, "METHODE", "Nur GET erlaubt.");
    const id = url.searchParams.get("id") || "";
    const v = await vorgangLesen(store, id);
    if (!v || !darfVorgangSehen(auth, v)) return fehlerAntwort(404, "NICHT_GEFUNDEN", "Einrichtungsvorgang nicht gefunden.");
    const audit = await auditLesen(store, id);
    return jsonAntwort({ ok: true, id: v.id, status: v.status, audit });
  }

  /* --- 3/4/5. Kunde stimmt zu oder lehnt ab --- */
  if (pfad === "/api/einrichtungszugriff/entscheiden") {
    if (req.method !== "POST") return fehlerAntwort(405, "METHODE", "Nur POST erlaubt.");
    if (auth.istBetreiber) return fehlerAntwort(403, "NUR_KUNDE", "Nur der Kunde darf über den Einrichtungszugriff entscheiden.");
    const parsed = await jsonLesen(req, 64 * 1024);
    if (parsed.fehler) return parsed.fehler;
    const id = textBereinigen(parsed.daten.id, 40);
    if (typeof parsed.daten.zustimmen !== "boolean") {
      return fehlerAntwort(422, "ANGABEN_FEHLEN", "Bitte ausdrücklich zustimmen oder ablehnen.");
    }
    if (!ID_MUSTER.test(id)) return fehlerAntwort(404, "NICHT_GEFUNDEN", "Einrichtungsvorgang nicht gefunden.");
    return unterRaumsperre(LOCK_KEY(id), async () => {
      const v = await vorgangLesen(store, id);
      if (!v || !darfVorgangSehen(auth, v)) return fehlerAntwort(404, "NICHT_GEFUNDEN", "Einrichtungsvorgang nicht gefunden.");
      const { mandant } = await mandantAusRaum(store, v.raum, v.mandantId);
      const vollmacht = await vollmachtPruefen(store, auth, mandant);
      if (!vollmacht.ok) return vollmacht.antwort;
      if (v.status !== "beantragt") {
        return fehlerAntwort(409, "STATUS_UNGUELTIG", `Anfrage wurde bereits bearbeitet (Status: ${v.status}).`);
      }
      const ms = jetztMs();
      kundenAktivitaetVermerken(v, ms);
      v.entschiedenVon = { name: auth.wer.name, rolle: auth.wer.rolle, vollmachtArt: vollmacht.art };
      v.entschiedenAm = jetztIso(ms);
      if (parsed.daten.zustimmen) {
        v.status = "aktiv";
        v.genehmigtAm = ms;
        v.genehmigtAmIso = jetztIso(ms);
        v.gueltigBis = ms + MAX_DAUER_MS;
        v.gueltigBisIso = jetztIso(ms + MAX_DAUER_MS);
        v.zugriffAktiv = true;
        v.beendetGrund = null;
        v.beendetAm = null;
        await vorgangSpeichern(store, v);
        const audit = await auditAnhaengen(store, id, {
          wer: auth.wer,
          aktion: "zugriff_genehmigt",
          anzahl: 1,
          hinweis: `Einrichtungszugriff freigeschaltet bis ${v.gueltigBisIso} (max. 4 Std.).`,
        });
        return jsonAntwort({ ok: true, vorgang: vorgangDetailFuer(v, { istBetreiber: false, audit }) });
      }
      const begruendung = textBereinigen(parsed.daten.begruendung || "", 300);
      v.status = "abgelehnt";
      v.zugriffAktiv = false;
      v.ablehnungGrund = begruendung || null;
      v.beendetAm = jetztIso(ms);
      v.beendetGrund = "abgelehnt";
      await vorgangSpeichern(store, v);
      const audit = await auditAnhaengen(store, id, {
        wer: auth.wer,
        aktion: "zugriff_abgelehnt",
        anzahl: 1,
        hinweis: begruendung ? `Abgelehnt: ${begruendung}` : "Anfrage vom Kunden abgelehnt.",
      });
      return jsonAntwort({ ok: true, vorgang: vorgangDetailFuer(v, { istBetreiber: false, audit }) });
    });
  }

  /* --- 6. Betreiber lädt Personaldatei (CSV/JSON) hoch --- */
  if (pfad === "/api/einrichtungszugriff/personal") {
    if (req.method !== "POST") return fehlerAntwort(405, "METHODE", "Nur POST erlaubt.");
    if (!auth.istBetreiber) return fehlerAntwort(403, "NUR_BETREIBER", "Nur der Betreiber darf die Personaldatei hochladen.");
    const bu = await bremse("einrichtungszugriff-upload", kennungPerson(auth.sitzung));
    if (bu.fehler) return fehlerAntwort(503, "BREMSE_NICHT_VERFUEGBAR", "Die Anfrageprüfung ist gerade nicht verfügbar. Bitte später erneut versuchen.");
    if (!bu.frei) return zuVielAntwort(bu.wartet);
    const parsed = await jsonLesen(req, MAX_UPLOAD_BYTES + 64 * 1024);
    if (parsed.fehler) return parsed.fehler;
    const id = textBereinigen(parsed.daten.id, 40);
    if (!ID_MUSTER.test(id)) return fehlerAntwort(404, "NICHT_GEFUNDEN", "Einrichtungsvorgang nicht gefunden.");
    return unterRaumsperre(LOCK_KEY(id), async () => {
      let v = await vorgangLesen(store, id);
      if (!v) return fehlerAntwort(404, "NICHT_GEFUNDEN", "Einrichtungsvorgang nicht gefunden.");
      if (auth.raum && String(v.raum) !== auth.raum) {
        return fehlerAntwort(403, "RAUM_GESPERRT", "Dieser Betreiberzugang ist auf seinen eigenen Datenraum begrenzt.");
      }
      v = await ablaufPruefen(store, v);
      const sperre = betreiberZugriffPruefen(v);
      if (sperre) return sperre;

      let upload;
      try {
        upload = uploadParsen(parsed.daten);
      } catch (e) {
        return fehlerAntwort(422, "UPLOAD_UNGUELTIG", e.message || "Personaldatei ungültig.");
      }
      const faktorFehler = await betreiberSchreibFaktorPruefen(auth, store, parsed.daten.zweifaktor, "Der Personal-Upload");
      if (faktorFehler) return faktorFehler;
      const { zeilen, formelNeutralisiert } = personalNormalisieren(upload.daten);
      v.personal = zeilen;
      v.personalQuelle = {
        format: upload.format,
        dateiname: upload.dateiname,
        zeilen: zeilen.length,
        formelNeutralisiert,
        hochgeladenAm: jetztIso(),
        sha256: upload.sha256,
      };
      // Rollenentwurf mit Default-Rollen vorbelegen, ohne bestehende manuelle Werte zu verlieren
      const rollen = { ...(v.rollenEntwurf || {}) };
      for (const z of zeilen) if (!Object.hasOwn(rollen, z.key)) rollen[z.key] = z.rolle;
      v.rollenEntwurf = rollen;

      const { mandant } = await mandantAusRaum(store, v.raum, v.mandantId);
      await preisCacheAusStoreLaden(store);
      v.konflikte = konflikteErkennen(v, mandant);
      v.preisVorschau = preisAuswirkungBerechnen(v, mandant);
      await vorgangSpeichern(store, v);
      const audit = await auditAnhaengen(store, id, {
        wer: auth.wer,
        aktion: "personal_hochgeladen",
        anzahl: zeilen.length,
        hinweis: `Format ${upload.format.toUpperCase()}, ${zeilen.length} Zeilen${formelNeutralisiert ? `, ${formelNeutralisiert} Formel(n) entschärft` : ""}.`,
      });
      return jsonAntwort({ ok: true, vorgang: vorgangDetailFuer(v, { istBetreiber: true, audit }) });
    });
  }

  /* --- 7. Betreiber lädt Schichtplandatei (CSV/JSON) hoch --- */
  if (pfad === "/api/einrichtungszugriff/schichtplan") {
    if (req.method !== "POST") return fehlerAntwort(405, "METHODE", "Nur POST erlaubt.");
    if (!auth.istBetreiber) return fehlerAntwort(403, "NUR_BETREIBER", "Nur der Betreiber darf den Schichtplan hochladen.");
    const bu = await bremse("einrichtungszugriff-upload", kennungPerson(auth.sitzung));
    if (bu.fehler) return fehlerAntwort(503, "BREMSE_NICHT_VERFUEGBAR", "Die Anfrageprüfung ist gerade nicht verfügbar. Bitte später erneut versuchen.");
    if (!bu.frei) return zuVielAntwort(bu.wartet);
    const parsed = await jsonLesen(req, MAX_UPLOAD_BYTES + 64 * 1024);
    if (parsed.fehler) return parsed.fehler;
    const id = textBereinigen(parsed.daten.id, 40);
    if (!ID_MUSTER.test(id)) return fehlerAntwort(404, "NICHT_GEFUNDEN", "Einrichtungsvorgang nicht gefunden.");
    return unterRaumsperre(LOCK_KEY(id), async () => {
      let v = await vorgangLesen(store, id);
      if (!v) return fehlerAntwort(404, "NICHT_GEFUNDEN", "Einrichtungsvorgang nicht gefunden.");
      if (auth.raum && String(v.raum) !== auth.raum) {
        return fehlerAntwort(403, "RAUM_GESPERRT", "Dieser Betreiberzugang ist auf seinen eigenen Datenraum begrenzt.");
      }
      v = await ablaufPruefen(store, v);
      const sperre = betreiberZugriffPruefen(v);
      if (sperre) return sperre;

      let upload;
      try {
        upload = uploadParsen(parsed.daten);
      } catch (e) {
        return fehlerAntwort(422, "UPLOAD_UNGUELTIG", e.message || "Schichtplandatei ungültig.");
      }
      const faktorFehler = await betreiberSchreibFaktorPruefen(auth, store, parsed.daten.zweifaktor, "Der Schichtplan-Upload");
      if (faktorFehler) return faktorFehler;
      const { zeilen, formelNeutralisiert } = schichtplanNormalisieren(upload.daten);
      v.schichtplan = zeilen;
      v.schichtplanQuelle = {
        format: upload.format,
        dateiname: upload.dateiname,
        zeilen: zeilen.length,
        formelNeutralisiert,
        hochgeladenAm: jetztIso(),
        sha256: upload.sha256,
      };
      const { mandant } = await mandantAusRaum(store, v.raum, v.mandantId);
      await preisCacheAusStoreLaden(store);
      v.konflikte = konflikteErkennen(v, mandant);
      v.preisVorschau = preisAuswirkungBerechnen(v, mandant);
      await vorgangSpeichern(store, v);
      const audit = await auditAnhaengen(store, id, {
        wer: auth.wer,
        aktion: "schichtplan_hochgeladen",
        anzahl: zeilen.length,
        hinweis: `Format ${upload.format.toUpperCase()}, ${zeilen.length} Zeilen${formelNeutralisiert ? `, ${formelNeutralisiert} Formel(n) entschärft` : ""}.`,
      });
      return jsonAntwort({ ok: true, vorgang: vorgangDetailFuer(v, { istBetreiber: true, audit }) });
    });
  }

  /* --- 8/9. Betreiber bearbeitet Rollenentwurf --- */
  if (pfad === "/api/einrichtungszugriff/rollen") {
    if (req.method !== "POST") return fehlerAntwort(405, "METHODE", "Nur POST erlaubt.");
    if (!auth.istBetreiber) return fehlerAntwort(403, "NUR_BETREIBER", "Nur der Betreiber darf den Rollenentwurf vorbereiten.");
    const parsed = await jsonLesen(req, 512 * 1024);
    if (parsed.fehler) return parsed.fehler;
    const id = textBereinigen(parsed.daten.id, 40);
    const rollenEingabe = sauberesObjekt(parsed.daten.rollen);
    if (!rollenEingabe) return fehlerAntwort(422, "ANGABEN_FEHLEN", "Rollenzuordnung als Objekt erwartet.");
    if (!ID_MUSTER.test(id)) return fehlerAntwort(404, "NICHT_GEFUNDEN", "Einrichtungsvorgang nicht gefunden.");
    return unterRaumsperre(LOCK_KEY(id), async () => {
      let v = await vorgangLesen(store, id);
      if (!v) return fehlerAntwort(404, "NICHT_GEFUNDEN", "Einrichtungsvorgang nicht gefunden.");
      if (auth.raum && String(v.raum) !== auth.raum) {
        return fehlerAntwort(403, "RAUM_GESPERRT", "Dieser Betreiberzugang ist auf seinen eigenen Datenraum begrenzt.");
      }
      v = await ablaufPruefen(store, v);
      const sperre = betreiberZugriffPruefen(v);
      if (sperre) return sperre;

      const faktorFehler = await betreiberSchreibFaktorPruefen(auth, store, parsed.daten.zweifaktor, "Die Rollenentwurf-Änderung");
      if (faktorFehler) return faktorFehler;

      const neu = { ...(v.rollenEntwurf || {}) };
      const gueltigeKeys = new Set((v.personal || []).map((p) => p.key));
      let geaendert = 0;
      for (const [k, rolleVal] of Object.entries(rollenEingabe)) {
        if (!gueltigeKeys.has(k)) continue;
        const r = textBereinigen(rolleVal, 40).toLowerCase();
        neu[k] = r;
        const p = v.personal.find((x) => x.key === k);
        if (p) p.rolle = r;
        geaendert++;
      }
      v.rollenEntwurf = neu;
      const { mandant } = await mandantAusRaum(store, v.raum, v.mandantId);
      await preisCacheAusStoreLaden(store);
      v.konflikte = konflikteErkennen(v, mandant);
      v.preisVorschau = preisAuswirkungBerechnen(v, mandant);
      await vorgangSpeichern(store, v);
      const audit = await auditAnhaengen(store, id, {
        wer: auth.wer,
        aktion: "rollenentwurf_aktualisiert",
        anzahl: geaendert,
        hinweis: `${geaendert} Rollenzuordnung(en) im Entwurf aktualisiert.`,
      });
      return jsonAntwort({ ok: true, vorgang: vorgangDetailFuer(v, { istBetreiber: true, audit }) });
    });
  }

  /* --- 10/11. Betreiber übergibt Entwurf → SOFORTIGER ATOMARER ZUGRIFFSSTOPP --- */
  if (pfad === "/api/einrichtungszugriff/uebergeben") {
    if (req.method !== "POST") return fehlerAntwort(405, "METHODE", "Nur POST erlaubt.");
    if (!auth.istBetreiber) return fehlerAntwort(403, "NUR_BETREIBER", "Nur der Betreiber darf den Entwurf übergeben.");
    const parsed = await jsonLesen(req, 64 * 1024);
    if (parsed.fehler) return parsed.fehler;
    const id = textBereinigen(parsed.daten.id, 40);
    if (!ID_MUSTER.test(id)) return fehlerAntwort(404, "NICHT_GEFUNDEN", "Einrichtungsvorgang nicht gefunden.");
    return unterRaumsperre(LOCK_KEY(id), async () => {
      let v = await vorgangLesen(store, id);
      if (!v) return fehlerAntwort(404, "NICHT_GEFUNDEN", "Einrichtungsvorgang nicht gefunden.");
      if (auth.raum && String(v.raum) !== auth.raum) {
        return fehlerAntwort(403, "RAUM_GESPERRT", "Dieser Betreiberzugang ist auf seinen eigenen Datenraum begrenzt.");
      }
      v = await ablaufPruefen(store, v);
      const sperre = betreiberZugriffPruefen(v);
      if (sperre) return sperre;

      const faktorFehler = await betreiberSchreibFaktorPruefen(auth, store, parsed.daten.zweifaktor, "Die Entwurfsübergabe");
      if (faktorFehler) return faktorFehler;

      const ms = jetztMs();
      const { mandant } = await mandantAusRaum(store, v.raum, v.mandantId);
      await preisCacheAusStoreLaden(store);
      v.konflikte = konflikteErkennen(v, mandant);
      v.preisVorschau = preisAuswirkungBerechnen(v, mandant);
      /* Atomarer Zugriffsstopp bei Übergabe */
      v.status = "uebergeben";
      v.zugriffAktiv = false;
      v.uebergebenAm = jetztIso(ms);
      v.beendetAm = jetztIso(ms);
      v.beendetGrund = "uebergeben";
      await vorgangSpeichern(store, v);
      const audit = await auditAnhaengen(store, id, {
        wer: auth.wer,
        aktion: "entwurf_uebergeben",
        anzahl: (v.personal || []).length + (v.schichtplan || []).length,
        hinweis: "Entwurf an Kunden übergeben — Betreiberzugriff sofort atomar beendet.",
      });
      return jsonAntwort({ ok: true, vorgang: vorgangDetailFuer(v, { istBetreiber: true, audit }) });
    });
  }

  /* --- 12. Kunde bearbeitet Entwurf --- */
  if (pfad === "/api/einrichtungszugriff/bearbeiten") {
    if (req.method !== "POST") return fehlerAntwort(405, "METHODE", "Nur POST erlaubt.");
    if (auth.istBetreiber) return fehlerAntwort(403, "NUR_KUNDE", "Nur der Kunde darf den übergebenen Entwurf bearbeiten.");
    const parsed = await jsonLesen(req, 512 * 1024);
    if (parsed.fehler) return parsed.fehler;
    const id = textBereinigen(parsed.daten.id, 40);
    if (!ID_MUSTER.test(id)) return fehlerAntwort(404, "NICHT_GEFUNDEN", "Einrichtungsvorgang nicht gefunden.");
    return unterRaumsperre(LOCK_KEY(id), async () => {
      const v = await vorgangLesen(store, id);
      if (!v || !darfVorgangSehen(auth, v)) return fehlerAntwort(404, "NICHT_GEFUNDEN", "Einrichtungsvorgang nicht gefunden.");
      const { mandant } = await mandantAusRaum(store, v.raum, v.mandantId);
      const vollmacht = await vollmachtPruefen(store, auth, mandant);
      if (!vollmacht.ok) return vollmacht.antwort;
      if (v.status === "uebernommen") {
        return fehlerAntwort(409, "BEREITS_UEBERNOMMEN", "Dieser Entwurf wurde bereits übernommen.");
      }
      if (v.piiBereinigtAm) {
        return fehlerAntwort(409, "ENTWURF_BEREINIGT", "Die Entwurfsdaten wurden nach Ablauf der Aufbewahrungsfrist bereits bereinigt.");
      }
      if (!["uebergeben", "aktiv", "widerrufen", "abgelaufen"].includes(v.status)) {
        return fehlerAntwort(409, "STATUS_UNGUELTIG", `Entwurf kann im Status „${v.status}“ nicht bearbeitet werden.`);
      }

      let anzahl = 0;
      if (Array.isArray(parsed.daten.personalAenderungen)) {
        const rollen = { ...(v.rollenEntwurf || {}) };
        for (const aRoh of parsed.daten.personalAenderungen) {
          const a = sauberesObjekt(aRoh);
          if (!a) continue;
          const p = (v.personal || []).find((x) => x.key === textBereinigen(a.key, 32));
          if (!p) continue;
          if (typeof a.ausgeschlossen === "boolean") p.ausgeschlossen = a.ausgeschlossen;
          if (typeof a.personalnummer === "string") p.personalnummer = formelSchuetzen(a.personalnummer).wert;
          if (typeof a.vorname === "string") p.vorname = formelSchuetzen(a.vorname).wert;
          if (typeof a.nachname === "string") p.nachname = formelSchuetzen(a.nachname).wert;
          if (typeof a.email === "string") p.email = formelSchuetzen(a.email).wert;
          if (typeof a.einheit === "string") p.einheit = formelSchuetzen(a.einheit).wert;
          if (typeof a.standort === "string") p.standort = formelSchuetzen(a.standort).wert;
          if (typeof a.schichtmodell === "string") p.schichtmodell = formelSchuetzen(a.schichtmodell).wert;
          if (typeof a.rolle === "string") {
            const r = textBereinigen(a.rolle, 40).toLowerCase();
            p.rolle = r;
            rollen[p.key] = r;
          }
          p.korrigiert = true;
          anzahl++;
        }
        v.rollenEntwurf = rollen;
      }

      if (Array.isArray(parsed.daten.schichtplanAenderungen)) {
        for (const aRoh of parsed.daten.schichtplanAenderungen) {
          const a = sauberesObjekt(aRoh);
          if (!a) continue;
          const s = (v.schichtplan || []).find((x) => x.key === textBereinigen(a.key, 32));
          if (!s) continue;
          if (typeof a.ausgeschlossen === "boolean") s.ausgeschlossen = a.ausgeschlossen;
          if (typeof a.personalnummer === "string") s.personalnummer = formelSchuetzen(a.personalnummer).wert;
          if (typeof a.email === "string") s.email = formelSchuetzen(a.email).wert;
          if (typeof a.name === "string") s.name = formelSchuetzen(a.name).wert;
          if (typeof a.datum === "string") s.datum = formelSchuetzen(a.datum).wert;
          if (typeof a.dienst === "string") s.dienst = formelSchuetzen(a.dienst).wert;
          if (typeof a.schichtmodell === "string") s.schichtmodell = formelSchuetzen(a.schichtmodell).wert;
          s.korrigiert = true;
          anzahl++;
        }
      }

      kundenAktivitaetVermerken(v, jetztMs());
      await preisCacheAusStoreLaden(store);
      v.konflikte = konflikteErkennen(v, mandant);
      v.preisVorschau = preisAuswirkungBerechnen(v, mandant);
      await vorgangSpeichern(store, v);
      const audit = await auditAnhaengen(store, id, {
        wer: auth.wer,
        aktion: "entwurf_bearbeitet",
        anzahl,
        hinweis: `${anzahl} Datensatz/Datensätze durch Kunden korrigiert.`,
      });
      return jsonAntwort({ ok: true, vorgang: vorgangDetailFuer(v, { istBetreiber: false, audit }) });
    });
  }

  /* --- 14. Atomare, idempotente Übernahme in den Mandantenbestand --- */
  if (pfad === "/api/einrichtungszugriff/uebernehmen") {
    if (req.method !== "POST") return fehlerAntwort(405, "METHODE", "Nur POST erlaubt.");
    if (auth.istBetreiber) return fehlerAntwort(403, "NUR_KUNDE", "Nur der Kunde darf den Entwurf bestätigen und übernehmen.");
    const parsed = await jsonLesen(req, 64 * 1024);
    if (parsed.fehler) return parsed.fehler;
    const id = textBereinigen(parsed.daten.id, 40);
    if (!ID_MUSTER.test(id)) return fehlerAntwort(404, "NICHT_GEFUNDEN", "Einrichtungsvorgang nicht gefunden.");

    return unterRaumsperre(LOCK_KEY(id), async () => {
      const v = await vorgangLesen(store, id);
      if (!v || !darfVorgangSehen(auth, v)) return fehlerAntwort(404, "NICHT_GEFUNDEN", "Einrichtungsvorgang nicht gefunden.");

      /* Atomare Transaktion unter der Raumsperre */
      return unterRaumsperre(v.raum, async () => {
        const g = await bestandLesenStreng(store, v.raum, { merken: false });
        if (!g || !g.bestand || !Array.isArray(g.bestand.mandanten)) {
          return fehlerAntwort(503, "BESTAND_NICHT_VERFUEGBAR", "Mandantenbestand ist derzeit nicht lesbar.");
        }
        const mIdx = g.bestand.mandanten.findIndex((m) => m && String(m.id) === String(v.mandantId));
        if (mIdx < 0) return fehlerAntwort(404, "MANDANT_NICHT_GEFUNDEN", "Mandant nicht gefunden.");
        const mandant = g.bestand.mandanten[mIdx];

        const vollmacht = await vollmachtPruefen(store, auth, mandant);
        if (!vollmacht.ok) return vollmacht.antwort;

        if (v.status === "uebernommen") {
          return fehlerAntwort(409, "BEREITS_UEBERNOMMEN", "Dieser Entwurf wurde bereits vollständig übernommen.", {
            bereitsUebernommen: true,
            uebernahmeErgebnis: v.uebernahmeErgebnis,
          });
        }
        if (v.piiBereinigtAm) {
          return fehlerAntwort(409, "ENTWURF_BEREINIGT", "Die Entwurfsdaten wurden nach Ablauf der Aufbewahrungsfrist bereits bereinigt.");
        }
        if (v.status === "beantragt" || v.status === "abgelehnt") {
          return fehlerAntwort(409, "STATUS_UNGUELTIG", `Übernahme im Status „${v.status}“ nicht möglich.`);
        }

        /* Absturzsichere Idempotenz: wurde der Bestand schon verbucht (z. B. Abbruch vor vorgangSpeichern),
           wird ausschließlich der Vorgangsstatus finalisiert — niemals eine Person/Schicht doppelt angelegt. */
        const uebernahmen = Array.isArray(mandant.einrichtungsUebernahmen) ? mandant.einrichtungsUebernahmen : [];
        const bereitsEintrag = uebernahmen.find((u) => u && String(u.vorgangId) === String(v.id));
        if (bereitsEintrag) {
          const msRec = jetztMs();
          v.status = "uebernommen";
          v.zugriffAktiv = false;
          v.uebernommenAm = bereitsEintrag.zeit || v.uebernommenAm || jetztIso(msRec);
          v.beendetAm = v.beendetAm || v.uebernommenAm;
          v.beendetGrund = v.beendetGrund || "uebernommen";
          v.uebernahmeErgebnis = v.uebernahmeErgebnis || {
            ...(bereitsEintrag.ergebnis && typeof bereitsEintrag.ergebnis === "object"
              ? bereitsEintrag.ergebnis
              : { personenAngelegt: 0, personenAktualisiert: 0, schichtplaeneAngelegt: 0, einheitenAngelegt: 0, uebersprungen: 0 }),
            zeitpunkt: v.uebernommenAm,
            wiederhergestellt: true,
          };
          kundenAktivitaetVermerken(v, msRec);
          const entferntRec = originaluploadsEntfernen(v, msRec);
          await vorgangSpeichern(store, v);
          await auditAnhaengen(store, id, {
            wer: auth.wer,
            aktion: "entwurf_uebernahme_finalisiert",
            anzahl: 0,
            hinweis: "Bereits verbuchte Übernahme nach Unterbrechung ohne Dubletten finalisiert.",
          });
          const audit = entferntRec.hatteUploads
            ? await auditAnhaengen(store, id, {
                wer: { art: "kunde", name: "System", rolle: "automatisch" },
                aktion: "originaluploads_entfernt",
                anzahl: entferntRec.entferntGesamt,
                hinweis: "Originaluploads entfernt; personenfreier Prüfnachweis (SHA-256) in uploadNachweis bis Fristende.",
                ...(entferntRec.pruefsummen ? { pruefsummen: entferntRec.pruefsummen } : {}),
              })
            : await auditLesen(store, id);
          return jsonAntwort({ ok: true, wiederhergestellt: true, vorgang: vorgangDetailFuer(v, { istBetreiber: false, audit }) });
        }

        /* Hash-Bindung: fehlende oder veraltete Entwurfs-/Vorschau-Hashes fail-closed abweisen */
        const msPruef = jetztMs();
        await preisCacheAusStoreLaden(store);
        const aktuellerEntwurfsHash = entwurfsHashBerechnen(v);
        const aktuelleVorschau = preisAuswirkungBerechnen(v, mandant, msPruef);
        const aktuellerVorschauHash = vorschauHashBerechnen(aktuelleVorschau);
        if (!hashGleich(parsed.daten.entwurfsHash, aktuellerEntwurfsHash)
          || !hashGleich(parsed.daten.vorschauHash, aktuellerVorschauHash)) {
          return fehlerAntwort(
            409,
            "ENTWURF_VERALTET",
            "Der Entwurf oder die Preisvorschau wurde zwischenzeitlich geändert. Bitte aktualisieren und erneut prüfen.",
            { entwurfsHash: aktuellerEntwurfsHash, vorschauHash: aktuellerVorschauHash }
          );
        }

        const konflikte = konflikteErkennen(v, mandant);
        v.konflikte = konflikte;
        const offeneFehler = konflikte.filter((k) => k.schwere === "fehler");
        if (offeneFehler.length > 0) {
          return fehlerAntwort(
            409,
            "KONFLIKTE_OFFEN",
            `Bitte erst ${offeneFehler.length} Konflikt(e) auflösen oder ausschließen.`,
            { konflikte: offeneFehler }
          );
        }

        const aktivePersonal = (v.personal || []).filter((p) => !p.ausgeschlossen);
        const aktiveSchichten = (v.schichtplan || []).filter((s) => !s.ausgeschlossen);
        const kopieBestand = JSON.parse(JSON.stringify(g.bestand));
        const ziel = kopieBestand.mandanten[mIdx];
        if (!Array.isArray(ziel.einheiten)) ziel.einheiten = [];
        if (!Array.isArray(ziel.personen)) ziel.personen = [];
        if (!ziel.abweichungen || typeof ziel.abweichungen !== "object" || Array.isArray(ziel.abweichungen)) ziel.abweichungen = {};

        const einheitNachName = new Map(ziel.einheiten.filter(Boolean).map((e) => [normWert(e.name), e]));
        let einheitenAngelegt = 0;
        const einheitSichern = (name) => {
          const k = normWert(name);
          if (einheitNachName.has(k)) return einheitNachName.get(k);
          const neu = { id: `e-${randomBytes(4).toString("hex")}`, name: name || "Standard", versatzTage: 0 };
          ziel.einheiten.push(neu);
          einheitNachName.set(k, neu);
          einheitenAngelegt++;
          return neu;
        };

        const ms = msPruef;
        const heuteTag = betriebstag(new Date(ms));
        const personIdNachPnr = new Map();
        const personIdNachMail = new Map();
        const personIdNachName = new Map();
        for (const p of ziel.personen) {
          if (!p) continue;
          if (p.personalnummer) personIdNachPnr.set(normWert(p.personalnummer), p.id);
          if (p.email) personIdNachMail.set(normWert(p.email), p.id);
          const nm = normWert(`${p.vorname || ""} ${p.nachname || ""}`);
          if (nm) personIdNachName.set(nm, p.id);
        }

        let personenAngelegt = 0;
        for (const p of aktivePersonal) {
          const einheit = einheitSichern(p.einheit);
          const rolle = (v.rollenEntwurf && Object.hasOwn(v.rollenEntwurf, p.key)) ? v.rollenEntwurf[p.key] : p.rolle;
          const pid = `p-${randomBytes(6).toString("hex")}`;
          const eintritt = DATUM_MUSTER.test(p.eintritt) ? p.eintritt : heuteTag;
          ziel.personen.push({
            id: pid,
            personalnummer: p.personalnummer || "",
            vorname: p.vorname,
            nachname: p.nachname,
            email: p.email || "",
            rolle: ERLAUBTE_ROLLEN.includes(rolle) ? rolle : "mitarbeiter",
            funktion: p.funktion || "",
            schichtmodell: p.schichtmodell || "",
            wochenstunden: p.wochenstunden || 40,
            eintritt,
            einheitId: einheit.id,
            zugehoerigkeit: [{ ab: eintritt, einheitId: einheit.id }],
            angelegtAm: jetztIso(ms),
            herkunft: "einrichtungszugriff",
          });
          if (p.personalnummer) personIdNachPnr.set(normWert(p.personalnummer), pid);
          if (p.email) personIdNachMail.set(normWert(p.email), pid);
          const nm = normWert(`${p.vorname || ""} ${p.nachname || ""}`);
          if (nm) personIdNachName.set(nm, pid);
          personenAngelegt++;
        }

        let schichtplaeneAngelegt = 0;
        if (!ziel.abweichungen || typeof ziel.abweichungen !== "object" || Array.isArray(ziel.abweichungen)) ziel.abweichungen = {};
        for (const s of aktiveSchichten) {
          const pid = (s.personalnummer && personIdNachPnr.get(normWert(s.personalnummer)))
            || (s.email && personIdNachMail.get(normWert(s.email)))
            || (s.name && personIdNachName.get(normWert(s.name)))
            || null;
          if (!pid) continue;
          const schluessel = `${pid}|${s.datum}`;
          ziel.abweichungen[schluessel] = s.dienst || "F";
          schichtplaeneAngelegt++;
        }

        const ergebnis = {
          personenAngelegt,
          personenAktualisiert: 0,
          schichtplaeneAngelegt,
          einheitenAngelegt,
          uebersprungen: ((v.personal || []).length - aktivePersonal.length) + ((v.schichtplan || []).length - aktiveSchichten.length),
          zeitpunkt: jetztIso(ms),
        };
        if (!Array.isArray(ziel.einrichtungsUebernahmen)) ziel.einrichtungsUebernahmen = [];
        ziel.einrichtungsUebernahmen.push({
          vorgangId: v.id,
          entwurfsHash: aktuellerEntwurfsHash,
          vorschauHash: aktuellerVorschauHash,
          zeit: jetztIso(ms),
          ergebnis,
        });

        const kulanz = await pruefePersonalzuwachs(store, v.raum, g.bestand, kopieBestand, heuteTag)
          .catch(() => ({ ok: false, code: "KULANZ_UNLESBAR", fehler: "Mitarbeitergrenze nicht prüfbar." }));
        if (!kulanz.ok) return fehlerAntwort(kulanz.code === "PERSONAL_GRENZE" ? 422 : 503, kulanz.code, kulanz.fehler);
        let nachfuehren = false;
        const schreibErg = await bestandSchreiben(store, v.raum, kopieBestand, { durch: `Einrichtungsübernahme (${auth.wer.name})`, erwarteterStand: g.stand });
        if (!schreibErg || schreibErg.ok !== true) {
          if (schreibErg && schreibErg.grund === "konflikt") {
            return fehlerAntwort(409, "BESTAND_KONFLIKT", "Der Mandantenbestand wurde zwischenzeitlich geändert. Bitte erneut bestätigen.");
          }
          return fehlerAntwort(503, "SPEICHER_FEHLER", "Der Mandantenbestand konnte gerade nicht gespeichert werden. Bitte erneut versuchen.");
        }

        if ("nachSpeichern" in kulanz && kulanz.nachSpeichern) {
          await kulanz.nachSpeichern().catch(() => { nachfuehren = true; });
        }
        v.preisVorschau = aktuelleVorschau;
        v.status = "uebernommen";
        v.zugriffAktiv = false;
        v.uebernommenAm = jetztIso(ms);
        v.beendetAm = v.beendetAm || jetztIso(ms);
        v.beendetGrund = v.beendetGrund || "uebernommen";
        v.uebernahmeErgebnis = ergebnis;
        kundenAktivitaetVermerken(v, ms);
        const entfernt = originaluploadsEntfernen(v, ms);
        await vorgangSpeichern(store, v);
        let audit = await auditAnhaengen(store, id, {
          wer: auth.wer,
          aktion: "entwurf_uebernommen",
          anzahl: personenAngelegt + schichtplaeneAngelegt,
          hinweis: `${personenAngelegt} Person(en), ${schichtplaeneAngelegt} Schicht(en), ${einheitenAngelegt} Einheit(en) atomar übernommen.` +
            (nachfuehren ? " Wachstumsschutz im Tageslauf nachführen." : ""),
        });
        if (entfernt.hatteUploads) {
          audit = await auditAnhaengen(store, id, {
            wer: { art: "kunde", name: "System", rolle: "automatisch" },
            aktion: "originaluploads_entfernt",
            anzahl: entfernt.entferntGesamt,
            hinweis: "Originaluploads entfernt; personenfreier Prüfnachweis (SHA-256) in uploadNachweis bis Fristende.",
            ...(entfernt.pruefsummen ? { pruefsummen: entfernt.pruefsummen } : {}),
          });
        }
        return jsonAntwort({ ok: true, vorgang: vorgangDetailFuer(v, { istBetreiber: false, audit }) });
      });
    });
  }

  /* --- 15. Kunde widerruft Betreiberzugriff jederzeit sofort atomar --- */
  if (pfad === "/api/einrichtungszugriff/widerrufen") {
    if (req.method !== "POST") return fehlerAntwort(405, "METHODE", "Nur POST erlaubt.");
    if (auth.istBetreiber) return fehlerAntwort(403, "NUR_KUNDE", "Nur der Kunde darf den Zugriff widerrufen.");
    const parsed = await jsonLesen(req, 64 * 1024);
    if (parsed.fehler) return parsed.fehler;
    const id = textBereinigen(parsed.daten.id, 40);
    const grund = textBereinigen(parsed.daten.grund || "Widerruf durch Kunden", 300);
    if (!ID_MUSTER.test(id)) return fehlerAntwort(404, "NICHT_GEFUNDEN", "Einrichtungsvorgang nicht gefunden.");

    return unterRaumsperre(LOCK_KEY(id), async () => {
      const v = await vorgangLesen(store, id);
      if (!v || !darfVorgangSehen(auth, v)) return fehlerAntwort(404, "NICHT_GEFUNDEN", "Einrichtungsvorgang nicht gefunden.");
      const { mandant } = await mandantAusRaum(store, v.raum, v.mandantId);
      const vollmacht = await vollmachtPruefen(store, auth, mandant);
      if (!vollmacht.ok) return vollmacht.antwort;
      if (v.status === "uebernommen") {
        return fehlerAntwort(409, "BEREITS_UEBERNOMMEN", "Dieser Vorgang ist bereits abgeschlossen.");
      }
      const ms = jetztMs();
      kundenAktivitaetVermerken(v, ms);
      v.zugriffAktiv = false;
      v.status = "widerrufen";
      v.beendetAm = jetztIso(ms);
      v.beendetGrund = "widerrufen";
      await vorgangSpeichern(store, v);
      const audit = await auditAnhaengen(store, id, {
        wer: auth.wer,
        aktion: "zugriff_widerrufen",
        anzahl: 1,
        hinweis: `${grund} — Betreiberzugriff sofort atomar beendet.`,
      });
      return jsonAntwort({ ok: true, vorgang: vorgangDetailFuer(v, { istBetreiber: false, audit }) });
    });
  }

  return fehlerAntwort(404, "UNBEKANNTER_WEG", "Unbekannter Einrichtungszugriff-Endpunkt.");
}

export const config = {
  path: [
    "/api/einrichtungszugriff/anfragen",
    "/api/einrichtungszugriff/liste",
    "/api/einrichtungszugriff/detail",
    "/api/einrichtungszugriff/entscheiden",
    "/api/einrichtungszugriff/personal",
    "/api/einrichtungszugriff/schichtplan",
    "/api/einrichtungszugriff/rollen",
    "/api/einrichtungszugriff/uebergeben",
    "/api/einrichtungszugriff/bearbeiten",
    "/api/einrichtungszugriff/preise",
    "/api/einrichtungszugriff/uebernehmen",
    "/api/einrichtungszugriff/widerrufen",
    "/api/einrichtungszugriff/audit",
  ],
  rumpfMax: MAX_UPLOAD_BYTES + 128 * 1024,
  ohneSitzungMax: 64 * 1024,
  lesegrenze: true,
};
