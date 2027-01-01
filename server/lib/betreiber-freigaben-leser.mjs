/* ==========================================================================
   ZENTRALE BETREIBER-FREIGABEN — REINER LESER (P0-Sperren, Bereich H)

   Browser- und Worker-sicherer Teil ohne `node:*`-Importe (kein `node:crypto`,
   kein Dateisystem, kein Store-Zugriff). Stellt Katalog, Validierung und die
   dynamische Laufzeit-Auswertung für exakt 13 kommerzielle, zahlungsbezogene
   und rechtliche Freigabeschalter bereit.

   Auswertungsrangfolge (immer dynamisch zur Laufzeit, NIE beim Import eingefroren):
     1. Not-Aus (`snapshot.notAus === true` ODER
        `process.env.CENTRIC_BETREIBER_FREIGABEN_NOTAUS === "true"` ODER
        beschädigte Hashkette / `snapshot.integritaetOk === false`)
        → immer `false` (boolesch) bzw. `null` (JSON/String).
     2. Snapshot `globalThis.__CENTRIC_BETREIBER_FREIGABEN__`
        (wenn vorhanden und eigener Schlüssel für den Schalter enthalten;
        unterstützt sowohl `snapshot.schalter` als auch `snapshot.eintraege`).
     3. `process.env[envName]`
        (boolesche Schalter nur bei genau `"true"`; JSON/String-Schalter nur
        bei echter SHA-256-Fassung ohne Platzhalter).
     4. Fail-Closed-Default (`false` bzw. `null`).
   ========================================================================== */

export const FREIGABEN_STORE_SCHLUESSEL = "betreiber-freigaben";
export const FREIGABEN_NOTAUS_ENV = "CENTRIC_BETREIBER_FREIGABEN_NOTAUS";
export const FREIGABEN_SNAPSHOT_GLOBAL = "__CENTRIC_BETREIBER_FREIGABEN__";

export const NULL_HASH = "0".repeat(64);
export const HEX64_RE = /^[0-9a-f]{64}$/;
const FASSUNG_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,79}$/;
const STAND_FORM_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,39}$/;
const PRAEFIX_SHA256_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,19}-([0-9a-f]{64})$/;
const ISO_RE = /^\d{4}-\d{2}-\d{2}T(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d(?:\.\d{1,9})?(?:Z|[+-](?:[01]\d|2[0-3]):[0-5]\d)$/;

const PLATZHALTER_MUSTER = /(?:^|[^a-z0-9])(?:placeholder|platzhalter|muster|todo|tbd|changeme|beispiel|example|dummy|fake|xxx+|unbekannt)(?:$|[^a-z0-9])/i;
const TRIVIALE_HEX_MUSTER = [
  /^(.)\1+$/,
  /^(..)\1+$/,
  /^(....)\1+$/,
  /^(?:0123456789abcdef)+$/,
  /^(?:fedcba9876543210)+$/,
];

const eintragDefinieren = (def) => Object.freeze({
  name: def.name,
  env: def.env,
  envName: def.env,
  typ: def.typ,
  default: def.default,
  bereich: def.bereich,
  titel: def.titel,
  beschreibung: def.beschreibung,
  voraussetzungen: Object.freeze([...def.voraussetzungen]),
  quellen: Object.freeze([...def.quellen]),
});

export const FREIGABEN_KATALOG = Object.freeze({
  AUTO_RECHNUNGSLAUF_LIVE_FREIGEGEBEN: eintragDefinieren({
    name: "AUTO_RECHNUNGSLAUF_LIVE_FREIGEGEBEN",
    env: "CENTRIC_AUTO_RECHNUNGSLAUF_LIVE",
    typ: "boolean",
    default: false,
    bereich: "Abrechnung (Track B)",
    titel: "Automatischer Rechnungslauf (Live)",
    beschreibung: "Erlaubt dem Rechnungslauf-Scheduler, echte Live-Rechnungen für Vorgänge ab dem Aktivierungszeitpunkt zu erstellen.",
    voraussetzungen: [
      "Steuerliche Pflichtangaben und fortlaufende Nummernkreise geprüft",
      "GoBD-Archivierung und Probelauf gegen Excel-Referenz erfolgreich",
      "Schriftliche Betreiberfreigabe und aktive 2FA-Sitzung",
    ],
    quellen: [
      "server/funktionen/abrechnung.mjs",
      "server/lib/abrechnung/abrechnung-modell.mjs",
      "server/lib/abrechnung/rechnung-erstellung.mjs",
      "server/lib/abrechnung/rechnungslauf-planer.mjs",
    ],
  }),
  AUTO_RECHNUNGSVERSAND_LIVE_FREIGEGEBEN: eintragDefinieren({
    name: "AUTO_RECHNUNGSVERSAND_LIVE_FREIGEGEBEN",
    env: "CENTRIC_AUTO_RECHNUNGSVERSAND_LIVE",
    typ: "boolean",
    default: false,
    bereich: "Abrechnung (Track B)",
    titel: "Automatischer Rechnungsversand (Live)",
    beschreibung: "Erlaubt den automatischen Versand von Live-Rechnungen per E-Mail ab dem Aktivierungszeitpunkt.",
    voraussetzungen: [
      "SMTP-Zustellung (SPF/DKIM/DMARC) und Empfängerprüfung verifiziert",
      "Idempotenter Versandkern und Bounce-Behandlung abgenommen",
      "Keine rückwirkende Nachsendung älterer Entwürfe",
    ],
    quellen: [
      "server/funktionen/abrechnung.mjs",
      "server/lib/abrechnung/abrechnung-modell.mjs",
      "server/lib/abrechnung/rechnung-versand-archiv.mjs",
    ],
  }),
  AUTO_MAHNUNG_LIVE_FREIGEGEBEN: eintragDefinieren({
    name: "AUTO_MAHNUNG_LIVE_FREIGEGEBEN",
    env: "CENTRIC_AUTO_MAHNUNG_LIVE",
    typ: "boolean",
    default: false,
    bereich: "Abrechnung (Track B)",
    titel: "Automatisches Mahnwesen (Live)",
    beschreibung: "Erlaubt den automatischen Versand von Zahlungserinnerungen und Mahnungen ab dem Aktivierungszeitpunkt.",
    voraussetzungen: [
      "Mahnstufen, Fristen und Kulanzregeln fachlich/rechtlich freigegeben",
      "Zahlungsabgleich aktiv, damit bezahlte Rechnungen nicht angemahnt werden",
      "Kein rückwirkender Mahnversand für Altbestände vor Aktivierung",
    ],
    quellen: [
      "server/funktionen/abrechnung.mjs",
      "server/lib/abrechnung/abrechnung-modell.mjs",
      "server/lib/abrechnung/korrektur-mahnwesen.mjs",
    ],
  }),
  LIVE_ZAHLUNG_FREIGEGEBEN: eintragDefinieren({
    name: "LIVE_ZAHLUNG_FREIGEGEBEN",
    env: "CENTRIC_LIVE_ZAHLUNG_FREIGABE",
    typ: "boolean",
    default: false,
    bereich: "Zahlung / SEPA",
    titel: "Live-Zahlungsabwicklung",
    beschreibung: "Öffnet den produktiven Zahlungsadapter für echte Zahlungstransaktionen über den angebundenen PSP.",
    voraussetzungen: [
      "PSP-Produktivkonto, Webhook-Signaturprüfung und AVV abgeschlossen",
      "Abnahme von liveZahlungVoraussetzungenPruefen() ohne Befund",
      "Haftungs-, Storno- und Erstattungsprozess dokumentiert",
    ],
    quellen: ["server/lib/zahlungsadapter.mjs"],
  }),
  SEPA_AUTO_EINZUG_ERLAUBT: eintragDefinieren({
    name: "SEPA_AUTO_EINZUG_ERLAUBT",
    env: "CENTRIC_SEPA_AUTO_EINZUG",
    typ: "boolean",
    default: false,
    bereich: "Zahlung / SEPA",
    titel: "Automatischer SEPA-Lastschrifteinzug",
    beschreibung: "Erlaubt die automatische Auslösung von SEPA-Basislastschriften bei gültigem, verifiziertem Mandat.",
    voraussetzungen: [
      "Gläubiger-ID, Pre-Notification-Fristen und Rücklastschrift-Handling geprüft",
      "Rechtskonforme SEPA-Mandatstexte und Protokollierung aktiv",
      "Live-Zahlungsabwicklung separat freigegeben",
    ],
    quellen: ["server/lib/sepa-mandat.mjs"],
  }),
  BUCHUNG_AKTIV: eintragDefinieren({
    name: "BUCHUNG_AKTIV",
    env: "CENTRIC_BUCHUNG_AKTIV",
    typ: "boolean",
    default: false,
    bereich: "Zahlung / SEPA",
    titel: "Kostenpflichtige Buchungen aktiv",
    beschreibung: "Aktiviert produktive Buchungsvorgänge für Tarife, Pakete und Erweiterungen im Zahlungsadapter.",
    voraussetzungen: [
      "Preisverzeichnis, Vertragsunterlagen (AGB/AVV) und Steuerlogik freigegeben",
      "Widerrufs- und Kündigungsablauf verifiziert",
      "Rechnungs- und Buchungsbelege konsistent",
    ],
    quellen: ["server/lib/zahlungsadapter.mjs"],
  }),
  SELBSTBUCHUNG_FREIGEGEBEN: eintragDefinieren({
    name: "SELBSTBUCHUNG_FREIGEGEBEN",
    env: "CENTRIC_SELBSTBUCHUNG_FREIGABE",
    typ: "boolean",
    default: false,
    bereich: "Selbstbuchung",
    titel: "Selbstbuchung durch Kundenleitung",
    beschreibung: "Öffnet den Selbstbuchungsweg für berechtigte Leitungen (zusätzlich zu CENTRIC_VERTRAGSDATEN).",
    voraussetzungen: [
      "CENTRIC_VERTRAGSDATEN=true und freigegebene AGB/AVV-Fassung",
      "Preis- und KI-Datenschutz-Zustimmung in der Hashkette verifiziert",
      "Bestätigung der Kostenpflicht nach aktuellem Vertragsrecht",
    ],
    quellen: ["server/lib/selbstbuchung.mjs"],
  }),
  SELBSTSTART_BUCHT_PAKET: eintragDefinieren({
    name: "SELBSTSTART_BUCHT_PAKET",
    env: "CENTRIC_SELBSTSTART_BUCHT_PAKET",
    typ: "boolean",
    default: false,
    bereich: "Selbststart / Pakete",
    titel: "Automatische Paketbuchung beim Selbststart",
    beschreibung: "Erlaubt dem Selbststart, direkt ein Paket zu buchen statt nur einen kostenfreien Test-/Startstatus anzulegen.",
    voraussetzungen: [
      "FREIGEGEBENER_STAND und FREIGEGEBENE_UNTERLAGEN gültig gesetzt",
      "BUCHUNG_AKTIV und Preis-/Vertragstexte rechtlich freigegeben",
      "Eindeutige Kostenkennzeichnung vor Abschluss",
    ],
    quellen: ["server/lib/paketstand.mjs"],
  }),
  LOESCHWIRKUNG_FREIGEGEBEN: eintragDefinieren({
    name: "LOESCHWIRKUNG_FREIGEGEBEN",
    env: "CENTRIC_LOESCHWIRKUNG_FREIGABE",
    typ: "boolean",
    default: false,
    bereich: "Aufbewahrung / Löschung",
    titel: "Produktive Löschwirkung",
    beschreibung: "Aktiviert die tatsächliche Löschwirkung bestätigter Aufbewahrungsregeln im Löschlauf.",
    voraussetzungen: [
      "Rechtliche Freigabe aller Aufbewahrungsfristen (HGB/AO/DSGVO)",
      "Getesteter Sicherungs- und Wiederherstellungslauf mit Sperrmengen-Schutz",
      "Nur für zukünftige Läufe nach Aktivierung, keine ungeprüfte Sofortlöschung",
    ],
    quellen: ["server/lib/regelregister.mjs"],
  }),
  REGELREGISTER_WIRKSAM: eintragDefinieren({
    name: "REGELREGISTER_WIRKSAM",
    env: "CENTRIC_REGELREGISTER_WIRKSAM",
    typ: "boolean",
    default: false,
    bereich: "Aufbewahrung / Regelregister",
    titel: "Wirksamkeit des Regelregisters",
    beschreibung: "Lässt bestätigte Fassungen des Aufbewahrungs-Regelregisters als maßgebliche Grundlage für Regelauswertungen wirken.",
    voraussetzungen: [
      "Alle aktiven Registereinträge fachlich und rechtlich bestätigt",
      "Karenzzeit (30 Tage) und hashkettengeprüfte Änderungshistorie aktiv",
      "Auswirkungsvorschau ohne unlesbare Räume",
    ],
    quellen: ["server/lib/regelregister.mjs"],
  }),
  ALTPLAN_UPLOAD_AN: eintragDefinieren({
    name: "ALTPLAN_UPLOAD_AN",
    env: "CENTRIC_ALTPLAN_UPLOAD_AN",
    typ: "boolean",
    default: false,
    bereich: "Altplan-Upload",
    titel: "Erweiterter Altplan-Upload",
    beschreibung: "Öffnet den produktiven Altplan-Upload-Weg über die lokale 0-€-Vorschau hinaus.",
    voraussetzungen: [
      "DSFA-Freigabe und AVV für jede aktive Verarbeitungsstufe abgeschlossen",
      "Fail-Closed-Dateiscanner (Quarantäne/ClamAV) betriebsbereit",
      "Löschfristen für hochgeladene Quelldateien dokumentiert",
    ],
    quellen: ["server/funktionen/altplan-upload.mjs"],
  }),
  FREIGEGEBENE_UNTERLAGEN: eintragDefinieren({
    name: "FREIGEGEBENE_UNTERLAGEN",
    env: "CENTRIC_FREIGEGEBENE_UNTERLAGEN",
    typ: "json",
    default: null,
    bereich: "Vertragsunterlagen (AGB/AVV)",
    titel: "Freigegebene Vertragsunterlagen (AGB/AVV)",
    beschreibung: "Legt die rechtlich freigegebene Fassung von AGB und AVV samt echten SHA-256-Prüfsummen (64 Hexzeichen) fest.",
    voraussetzungen: [
      "Finale AGB und AVV rechtlich geprüft (ohne Platzhalter oder DEMO-Kennung)",
      "Echte 64-stellige SHA-256-Prüfsummen je Dokument (`agb`, `avv`)",
      "Übereinstimmung mit den ausgespielten Dokumenten",
    ],
    quellen: ["server/lib/vertragsannahme.mjs"],
  }),
  FREIGEGEBENER_STAND: eintragDefinieren({
    name: "FREIGEGEBENER_STAND",
    env: "CENTRIC_FREIGEGEBENER_STAND",
    typ: "json",
    default: null,
    bereich: "Rechtstexte / Registrierung",
    titel: "Freigegebener Rechtstextstand",
    beschreibung: "Legt den rechtlich freigegebenen Stand für Registrierung und Selbststart samt echter SHA-256-Prüfsumme (64 Hexzeichen) fest.",
    voraussetzungen: [
      "Rechtstexte rechtlich geprüft (keine DEMO- oder Platzhalterfassungen)",
      "JSON-Fassung mit `stand` + `sha256`/`dokumente` oder SHA-256-String",
      "Übereinstimmung mit dem Stand der ausgelieferten Oberfläche",
    ],
    quellen: ["server/lib/einwilligung.mjs"],
  }),
});

export const FREIGABEN_NAMEN = Object.freeze(Object.keys(FREIGABEN_KATALOG));
const DOKUMENT_IDS_UNTERLAGEN = Object.freeze(["agb", "avv"]);

function kanonischWert(wert) {
  if (wert === null || typeof wert !== "object") return wert;
  if (Array.isArray(wert)) return wert.map(kanonischWert);
  const out = {};
  for (const k of Object.keys(wert).sort()) out[k] = kanonischWert(wert[k]);
  return out;
}

export function kanonischJson(wert) {
  return JSON.stringify(kanonischWert(wert));
}

export function klonWert(wert) {
  if (wert === null || typeof wert !== "object") return wert;
  if (Array.isArray(wert)) return wert.map(klonWert);
  const out = {};
  for (const k of Object.keys(wert)) out[k] = klonWert(wert[k]);
  return out;
}

function tiefEinfrieren(wert) {
  if (wert === null || typeof wert !== "object") return wert;
  if (Array.isArray(wert)) {
    for (const item of wert) tiefEinfrieren(item);
    return Object.freeze(wert);
  }
  for (const k of Object.keys(wert)) tiefEinfrieren(wert[k]);
  return Object.freeze(wert);
}

function istEchterSha256(wert) {
  if (typeof wert !== "string") return false;
  const s = wert.trim();
  if (!HEX64_RE.test(s)) return false;
  for (const muster of TRIVIALE_HEX_MUSTER) {
    if (muster.test(s)) return false;
  }
  return new Set(s).size >= 8;
}

function istPlatzhalterOderDemo(text) {
  if (typeof text !== "string") return true;
  const t = text.trim();
  if (!t) return true;
  if (/^demo[-_.:]/i.test(t) || /^demo$/i.test(t)) return true;
  return PLATZHALTER_MUSTER.test(t);
}

export function bereinigeText(wert, maxLaenge) {
  if (typeof wert !== "string") return "";
  let out = "";
  for (let i = 0; i < wert.length; i += 1) {
    const code = wert.charCodeAt(i);
    out += (code <= 0x1f || code === 0x7f) ? " " : wert[i];
  }
  return out.trim().slice(0, maxLaenge);
}

export function isoGueltig(wert) {
  return typeof wert === "string" && ISO_RE.test(wert) && !Number.isNaN(Date.parse(wert));
}

function normalizeUnterlagen(roh) {
  if (roh === null || roh === undefined) return { ok: true, wert: null };
  let obj = roh;
  if (typeof roh === "string") {
    const t = roh.trim();
    if (!t) return { ok: true, wert: null };
    try { obj = JSON.parse(t); } catch { return { ok: false, fehler: "FREIGEGEBENE_UNTERLAGEN muss gültiges JSON oder null sein." }; }
  }
  if (!obj || typeof obj !== "object" || Array.isArray(obj)) {
    return { ok: false, fehler: "FREIGEGEBENE_UNTERLAGEN muss ein Objekt mit fassung und dokumente sein." };
  }
  const fassung = typeof obj.fassung === "string" ? obj.fassung.trim() : "";
  if (!FASSUNG_RE.test(fassung) || istPlatzhalterOderDemo(fassung)) {
    return { ok: false, fehler: "Ungültige oder vorläufige Fassung für FREIGEGEBENE_UNTERLAGEN." };
  }
  if (!Array.isArray(obj.dokumente) || obj.dokumente.length !== DOKUMENT_IDS_UNTERLAGEN.length) {
    return { ok: false, fehler: "FREIGEGEBENE_UNTERLAGEN benötigt genau die Dokumente agb und avv." };
  }
  const dokumente = [];
  for (let i = 0; i < DOKUMENT_IDS_UNTERLAGEN.length; i += 1) {
    const d = obj.dokumente[i];
    if (!d || typeof d !== "object" || Array.isArray(d) || d.id !== DOKUMENT_IDS_UNTERLAGEN[i]) {
      return { ok: false, fehler: "FREIGEGEBENE_UNTERLAGEN erwartet Dokumente in der Reihenfolge agb, avv." };
    }
    if (!istEchterSha256(d.sha256)) {
      return { ok: false, fehler: `Dokument ${DOKUMENT_IDS_UNTERLAGEN[i]} benötigt eine echte 64-stellige SHA-256-Prüfsumme (keine Platzhalter).` };
    }
    dokumente.push({ id: d.id, sha256: d.sha256.trim() });
  }
  return { ok: true, wert: { fassung, dokumente } };
}

function normalizeStand(roh) {
  if (roh === null || roh === undefined) return { ok: true, wert: null };
  if (typeof roh === "string") {
    const t = roh.trim();
    if (!t) return { ok: true, wert: null };
    if (t.startsWith("{")) {
      let parsed;
      try { parsed = JSON.parse(t); } catch { return { ok: false, fehler: "FREIGEGEBENER_STAND enthält ungültiges JSON." }; }
      return normalizeStandObjekt(parsed);
    }
    if (istPlatzhalterOderDemo(t)) {
      return { ok: false, fehler: "Platzhalter- oder DEMO-Stand ist für FREIGEGEBENER_STAND unzulässig." };
    }
    if (istEchterSha256(t)) return { ok: true, wert: t };
    const m = PRAEFIX_SHA256_RE.exec(t);
    if (m && istEchterSha256(m[1])) return { ok: true, wert: t };
    return { ok: false, fehler: "FREIGEGEBENER_STAND benötigt eine echte 64-stellige SHA-256-Prüfsumme (String oder JSON-Objekt)." };
  }
  return normalizeStandObjekt(roh);
}

function normalizeStandObjekt(obj) {
  if (!obj || typeof obj !== "object" || Array.isArray(obj)) {
    return { ok: false, fehler: "FREIGEGEBENER_STAND muss ein JSON-Objekt, ein SHA-256-String oder null sein." };
  }
  const standRoh = typeof obj.stand === "string" ? obj.stand : (typeof obj.fassung === "string" ? obj.fassung : "");
  const stand = standRoh.trim();
  if (!STAND_FORM_RE.test(stand) || istPlatzhalterOderDemo(stand)) {
    return { ok: false, fehler: "Ungültiger oder vorläufiger Stand-Bezeichner für FREIGEGEBENER_STAND." };
  }
  const hatSha = obj.sha256 !== undefined;
  const hatDoks = obj.dokumente !== undefined;
  if (!hatSha && !hatDoks) {
    return { ok: false, fehler: "FREIGEGEBENER_STAND benötigt sha256 oder dokumente mit echten SHA-256-Prüfsummen." };
  }
  const ergebnis = { stand };
  if (hatSha) {
    if (!istEchterSha256(obj.sha256)) {
      return { ok: false, fehler: "FREIGEGEBENER_STAND.sha256 ist keine echte 64-stellige SHA-256-Prüfsumme." };
    }
    ergebnis.sha256 = obj.sha256.trim();
  }
  if (hatDoks) {
    if (!Array.isArray(obj.dokumente) || obj.dokumente.length === 0 || obj.dokumente.length > 20) {
      return { ok: false, fehler: "FREIGEGEBENER_STAND.dokumente muss eine nicht-leere Liste sein." };
    }
    const geseheneIds = new Set();
    const dokumente = [];
    for (const d of obj.dokumente) {
      if (!d || typeof d !== "object" || Array.isArray(d)) {
        return { ok: false, fehler: "Ungültiger Dokumenteintrag in FREIGEGEBENER_STAND." };
      }
      const id = typeof d.id === "string" ? d.id.trim() : "";
      if (!STAND_FORM_RE.test(id) || istPlatzhalterOderDemo(id) || geseheneIds.has(id)) {
        return { ok: false, fehler: "Ungültige oder doppelte Dokument-ID in FREIGEGEBENER_STAND." };
      }
      if (!istEchterSha256(d.sha256)) {
        return { ok: false, fehler: `Dokument ${id} in FREIGEGEBENER_STAND benötigt eine echte 64-stellige SHA-256-Prüfsumme.` };
      }
      geseheneIds.add(id);
      dokumente.push({ id, sha256: d.sha256.trim() });
    }
    ergebnis.dokumente = dokumente;
  }
  return { ok: true, wert: ergebnis };
}

export function wertValidieren(name, roh) {
  const def = Object.hasOwn(FREIGABEN_KATALOG, name) ? FREIGABEN_KATALOG[name] : null;
  if (!def) return { ok: false, fehler: `Unbekannter Schalter: ${name}` };
  if (def.typ === "boolean") {
    if (typeof roh !== "boolean") return { ok: false, fehler: `${name} erwartet einen booleschen Wert (true oder false).` };
    return { ok: true, wert: roh };
  }
  if (name === "FREIGEGEBENE_UNTERLAGEN") return normalizeUnterlagen(roh);
  if (name === "FREIGEGEBENER_STAND") return normalizeStand(roh);
  return { ok: false, fehler: `Nicht unterstützter Schaltertyp für ${name}.` };
}

function wertAusEnv(name) {
  const def = FREIGABEN_KATALOG[name];
  const envObj = typeof process !== "undefined" && process && process.env ? process.env : null;
  if (!envObj || !Object.hasOwn(envObj, def.env) || envObj[def.env] === undefined) {
    return { gesetzt: false, wert: def.default };
  }
  const roh = String(envObj[def.env]);
  if (roh.trim() === "") {
    return { gesetzt: false, wert: def.default };
  }
  if (def.typ === "boolean") {
    return { gesetzt: true, wert: roh === "true" };
  }
  const geprüft = wertValidieren(name, roh);
  return { gesetzt: true, wert: geprüft.ok ? geprüft.wert : null };
}

export function werteGleich(a, b) {
  return kanonischJson(a) === kanonischJson(b);
}

export function envNotAusAktiv() {
  return typeof process !== "undefined" && !!process && !!process.env && process.env[FREIGABEN_NOTAUS_ENV] === "true";
}

function globalSnapshotLesen() {
  const snap = globalThis[FREIGABEN_SNAPSHOT_GLOBAL];
  return snap && typeof snap === "object" && !Array.isArray(snap) ? snap : null;
}

function snapshotEintragLesen(snap, name) {
  if (!snap) return { vorhanden: false, eintrag: null };
  if (snap.eintraege && typeof snap.eintraege === "object" && !Array.isArray(snap.eintraege) && Object.hasOwn(snap.eintraege, name)) {
    return { vorhanden: true, eintrag: snap.eintraege[name] };
  }
  if (snap.schalter && typeof snap.schalter === "object" && !Array.isArray(snap.schalter) && Object.hasOwn(snap.schalter, name)) {
    return { vorhanden: true, eintrag: snap.schalter[name] };
  }
  return { vorhanden: false, eintrag: null };
}

function snapshotEintragAuswerten(name, eintrag) {
  const def = FREIGABEN_KATALOG[name];
  const istObjekt = eintrag !== null && typeof eintrag === "object" && !Array.isArray(eintrag) && Object.hasOwn(eintrag, "wert");
  const roh = istObjekt ? eintrag.wert : eintrag;
  const geprueft = wertValidieren(name, roh);
  const wert = geprueft.ok ? klonWert(geprueft.wert) : def.default;
  const aktiv = def.typ === "boolean" ? wert === true : wert !== null;
  const aktiviertAm = aktiv && istObjekt && isoGueltig(eintrag.aktiviertAm) ? eintrag.aktiviertAm : null;
  const geaendertAm = istObjekt && isoGueltig(eintrag.geaendertAm) ? eintrag.geaendertAm : null;
  const geaendertVon = istObjekt && typeof eintrag.geaendertVon === "string" && eintrag.geaendertVon ? eintrag.geaendertVon : null;
  const begruendung = istObjekt && typeof eintrag.begruendung === "string" ? eintrag.begruendung : null;
  const referenz = istObjekt && typeof eintrag.referenz === "string" && eintrag.referenz ? eintrag.referenz : null;
  return { wert, aktiv, aktiviertAm, geaendertAm, geaendertVon, begruendung, referenz };
}

export function snapshotGlobalSetzen(stand) {
  const schalterKopie = {};
  for (const [k, v] of Object.entries(stand.schalter || {})) {
    if (!Object.hasOwn(FREIGABEN_KATALOG, k)) continue;
    schalterKopie[k] = {
      wert: klonWert(v.wert),
      aktiviertAm: v.aktiviertAm || null,
      geaendertAm: v.geaendertAm || null,
      geaendertVon: v.geaendertVon || null,
      begruendung: v.begruendung || null,
      referenz: v.referenz || null,
    };
  }
  const gefroreneSchalter = tiefEinfrieren(schalterKopie);
  const snapshot = Object.freeze({
    fassung: 1,
    gueltig: stand.integritaetOk === true,
    integritaetOk: stand.integritaetOk === true,
    notAus: stand.notAus === true,
    notAusGrund: stand.notAusGrund || null,
    notAusAm: stand.notAusAm || null,
    notAusVon: stand.notAusVon || null,
    schalter: gefroreneSchalter,
    eintraege: gefroreneSchalter,
    letzterHash: stand.letzterHash || NULL_HASH,
    historieAnzahl: Array.isArray(stand.historie) ? stand.historie.length : 0,
    geladenAm: new Date().toISOString(),
  });
  globalThis[FREIGABEN_SNAPSHOT_GLOBAL] = snapshot;
  return snapshot;
}

/**
 * Dynamische Einzelabfrage mit vollständiger Herkunftsinformation.
 * @param {string} name
 */
export function freigabeMeta(name) {
  const def = Object.hasOwn(FREIGABEN_KATALOG, name) ? FREIGABEN_KATALOG[name] : null;
  if (!def) {
    return {
      name: String(name ?? ""),
      env: "",
      envName: "",
      typ: "unknown",
      wert: null,
      aktiv: false,
      quelle: "default",
      aktiviertAm: null,
      notAus: false,
    };
  }
  const snap = globalSnapshotLesen();
  const notAusEnv = envNotAusAktiv();
  const integritaetFehler = Boolean(snap && snap.integritaetOk === false);
  const notAusSnap = Boolean(snap && snap.notAus === true);
  if (notAusEnv || notAusSnap || integritaetFehler) {
    return {
      name: def.name,
      env: def.env,
      envName: def.env,
      typ: def.typ,
      wert: def.default,
      aktiv: false,
      quelle: "notaus",
      aktiviertAm: null,
      notAus: true,
    };
  }
  const snapEintrag = snapshotEintragLesen(snap, def.name);
  if (snapEintrag.vorhanden) {
    const ausgewertet = snapshotEintragAuswerten(def.name, snapEintrag.eintrag);
    return {
      name: def.name,
      env: def.env,
      envName: def.env,
      typ: def.typ,
      wert: ausgewertet.wert,
      aktiv: ausgewertet.aktiv,
      quelle: "snapshot",
      aktiviertAm: ausgewertet.aktiviertAm,
      notAus: false,
    };
  }
  const envWert = wertAusEnv(def.name);
  if (envWert.gesetzt) {
    const aktiv = def.typ === "boolean" ? envWert.wert === true : envWert.wert !== null;
    return {
      name: def.name,
      env: def.env,
      envName: def.env,
      typ: def.typ,
      wert: klonWert(envWert.wert),
      aktiv,
      quelle: "env",
      aktiviertAm: null,
      notAus: false,
    };
  }
  return {
    name: def.name,
    env: def.env,
    envName: def.env,
    typ: def.typ,
    wert: def.default,
    aktiv: false,
    quelle: "default",
    aktiviertAm: null,
    notAus: false,
  };
}

/** @param {string} name */
export function freigabeWert(name) {
  return freigabeMeta(name).wert;
}

/** @param {string} name */
export function istFreigegeben(name) {
  return freigabeMeta(name).aktiv === true;
}

/** @param {string} name */
export function freigabeAktiviertAm(name) {
  return freigabeMeta(name).aktiviertAm;
}

/**
 * Vollständiger dynamischer Laufzeitstatus aller 13 Freigabeschalter.
 */
export function freigabenStatus() {
  const snap = globalSnapshotLesen();
  const notAusEnv = envNotAusAktiv();
  const integritaetOk = !(snap && snap.integritaetOk === false);
  const notAusSnapshot = Boolean(snap && snap.notAus === true);
  const notAus = notAusEnv || notAusSnapshot || !integritaetOk;
  const notAusQuelle = notAusEnv
    ? "env"
    : !integritaetOk
      ? "integritaet"
      : notAusSnapshot
        ? "snapshot"
        : null;

  const schalter = {};
  for (const name of FREIGABEN_NAMEN) {
    const def = FREIGABEN_KATALOG[name];
    const meta = freigabeMeta(name);
    const snapEintrag = snapshotEintragLesen(snap, name);
    const snapInfo = snapEintrag.vorhanden ? snapshotEintragAuswerten(name, snapEintrag.eintrag) : null;
    const envInfo = wertAusEnv(name);
    const konfiguriertWert = snapInfo
      ? snapInfo.wert
      : envInfo.gesetzt
        ? klonWert(envInfo.wert)
        : def.default;

    schalter[name] = {
      name: def.name,
      env: def.env,
      envName: def.env,
      typ: def.typ,
      bereich: def.bereich,
      titel: def.titel,
      beschreibung: def.beschreibung,
      voraussetzungen: [...def.voraussetzungen],
      quellen: [...def.quellen],
      wert: meta.wert,
      aktiv: meta.aktiv,
      freigegeben: meta.aktiv,
      konfiguriertWert,
      quelle: meta.quelle,
      aktiviertAm: meta.aktiviertAm,
      konfiguriertAktiviertAm: snapInfo ? snapInfo.aktiviertAm : null,
      geaendertAm: snapInfo ? snapInfo.geaendertAm : null,
      geaendertVon: snapInfo ? snapInfo.geaendertVon : null,
      begruendung: snapInfo ? snapInfo.begruendung : null,
      referenz: snapInfo ? snapInfo.referenz : null,
    };
  }

  return {
    notAus,
    notAusQuelle,
    notAusEnv,
    notAusSnapshot,
    notAusGrund: snap && typeof snap.notAusGrund === "string" ? snap.notAusGrund : null,
    notAusAm: snap && isoGueltig(snap.notAusAm) ? snap.notAusAm : null,
    notAusVon: snap && typeof snap.notAusVon === "string" ? snap.notAusVon : null,
    snapshotGeladen: snap !== null,
    integritaetOk,
    letzterHash: snap && typeof snap.letzterHash === "string" ? snap.letzterHash : NULL_HASH,
    historieAnzahl: snap && Number.isInteger(snap.historieAnzahl) ? snap.historieAnzahl : 0,
    schalter,
  };
}
