/* W113 — Auslieferung nach E-8 vollständig vorbereitet (nur Doku und Prüfskripte, kein VPS).
   Das Ablaufblatt docs/acc45/ABLAUF-E8-DEPLOY.md, Abschnitt 13, muss:
   1. jeden seit live 5a1dca7b neuen Schalter nennen, mit Klasse laut RELEASE-SCHALTER.json und „aus“;
      die neuen Schalter selbst wirken nur bei genau „true“ bzw. ohne gültigen Listeneintrag gar nicht;
   2. die ohne Schalter wirksamen Änderungen je mit einer Live-Probe (Rolle, Schritt, Erwartung) nennen, nur synthetisch;
   3. den Rückweg auf 5a1dca7b je Änderung mit Lücke bewerten;
   4. die Kandidaten für „live“ bzw. „live geprüft“ in funktionen.json als Liste führen (die Datei ändert sich jetzt nicht).
   Dazu: Schritt 4h prüft alle neuen Namen, AL und LP verweisen auf den Abschnitt, keine Geheimnisse.
   W132: §13.5 trägt nach, was seit W113 ohne Schalter wirkt (Bremse W118, Mindestsperre W125, bedingt Häppchen W128/W131;
   Uhr-Wache W129 nur erwähnt), je mit Probe im Prüfbetrieb W113 und Rückweg; Bremsproben nur eigene Herkunft, kleine Zahlen.
   §13.6: Bestandsgröße des größten Betriebs aus /gesund, nur lesend.
   W154: §13.7 trägt nach, was seit W132 kam: zwei neue Schalter (aus, nicht in der .env, Schritt 4h), ohne Schalter
   Häppchen (nicht mehr bedingt), Stempelmeldung c′, Abschluss-503-Meldung, Löschlauf-Vorschau, Zählung „unlesbar“; je Probe
   im Prüfbetrieb W113 und Rückweg; keine Stempel-Last-Probe live; T4 nur Test; weitere Kandidaten für funktionen.json. */
import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { readFileSync, readdirSync, statSync } from "node:fs";
import path from "node:path";

const WURZEL = path.resolve(import.meta.dirname, "..");
const lies = (...p) => readFileSync(path.join(WURZEL, ...p), "utf8");
const blatt = lies("docs", "acc45", "ABLAUF-E8-DEPLOY.md");
const al = lies("docs", "acc45", "AUSLIEFERUNG-2026-12-04.md");
const lp = lies("docs", "acc45", "LIVE-PRUEFLISTE-NACH-E8.md");
const REGISTER = JSON.parse(lies("docs", "acc45", "RELEASE-SCHALTER.json")).variablen;
/* W179: Schalter, die nach dem E-8-Bündel (Tag `e8-buendel-2026-12-05`) auf acc45/steuerung-archiv dazukamen. Sie gehören
   nicht zu E-8 (ENTSCHEIDUNG-BETREIBER-2026-12-05-0700.md, Zeile 33); §13.7 und §13.8 beschreiben den Stand des Bündels und
   zählen sie deshalb nicht. Jeder Name hier muss im Register stehen (geprüft unten), die Zahl bleibt genau. */
const NACH_E8 = Object.freeze(["CENTRIC_ALARM_ANMELDEBREMSE", "CENTRIC_ALTPLAN_VORSCHAU", "CENTRIC_LOESCHWEG_KONTROLLIERT", "CENTRIC_BR_GELTUNG_SERVER", "CENTRIC_PLAN_NACHTRAG", "CENTRIC_JARBSCHG13_HINWEIS", "CENTRIC_REGELREGISTER_SCHREIBEN", "CENTRIC_VERTRETUNG_AGGREGIERT", "CENTRIC_BR_ZUSTAENDIGKEIT_VORBEREITUNG", "CENTRIC_VERTRETUNG_ART", "CENTRIC_VERTRAGSDATEN", "CENTRIC_IMPORT_PLANMUSTER", "CENTRIC_ZEITMODELL", "CENTRIC_ZEIT_PLAUSIBILITAET", "CENTRIC_VORGABEN_PROBELAUF", "CENTRIC_BERICHT_WUNSCH", "CENTRIC_LEITSTAND_HINWEISE", "CENTRIC_EINSATZ_AUSWERTUNG", "CENTRIC_EINLADUNG_NACHWEIS_OHNE_GESAMT", "CENTRIC_TEILPUT_INKREMENTELL", "CENTRIC_ANTRAG_SEGMENTWEISE", "CENTRIC_DEMO_REGISTRIERUNG", "CENTRIC_EINLADUNG_STAPEL", "CENTRIC_QA_MODUS", "CENTRIC_AUSFALLKETTE_AN", "CENTRIC_BETREIBER_WR4_FREIGABE", "CENTRIC_MITBESTIMMUNG_WORKFLOW", "CENTRIC_KI_ANBIETER_LIVE", "CENTRIC_KI_BQ_NETZ_FREIGABE", "CENTRIC_ALTPLAN_UPLOAD_LOKAL", "CENTRIC_DOK_FAIL_CLOSED_SCANNER", "CENTRIC_DOK_ERZWINGE_DSFA", "CENTRIC_KI_NACHTLAUF_AN", "CENTRIC_PERSONALANSATZ_AN", "CENTRIC_PSP_WEBHOOK_AN", "CENTRIC_SELBSTBUCHUNG_FREIGABE", "CENTRIC_KONTAKT_BESTAETIGUNG_AN",
  "CENTRIC_ALTPLAN_UPLOAD_AN", "CENTRIC_AUTO_MAHNUNG_LIVE", "CENTRIC_AUTO_RECHNUNGSLAUF_LIVE",
  "CENTRIC_AUTO_RECHNUNGSVERSAND_LIVE", "CENTRIC_BUCHUNG_AKTIV", "CENTRIC_LIVE_ZAHLUNG_FREIGABE",
  "CENTRIC_LOESCHWIRKUNG_FREIGABE", "CENTRIC_REGELREGISTER_WIRKSAM", "CENTRIC_SELBSTSTART_BUCHT_PAKET",
  "CENTRIC_SEPA_AUTO_EINZUG", "CENTRIC_SLA_WARTUNGSMAIL", "CENTRIC_VERTRAGSBENACHRICHTIGUNG"]);
/* W247: Konfigurationsnamen (keine Schalter), die nach dem E-8-Bündel dazukamen. */
const NACH_E8_KONFIGURATION = Object.freeze(["CENTRIC_LAUSCHADRESSE", "CENTRIC_ZEITMODELL_SEIT",
  "CENTRIC_PLANER_AUTO_DEBOUNCE_MS", "CENTRIC_PLANER_AUTO_TAKT_MS", "CENTRIC_PLANER_AUTO_SWEEP_MS",
  "CENTRIC_AUSFALLKETTE_TAKT_MS", "CENTRIC_INDIVIDUAL_STAFFELN_DATEI", "CENTRIC_TARIFDURCHSETZUNG",
  "CENTRIC_GEMINI_ENDPUNKT", "CENTRIC_GEMINI_BASIS_URL", "CENTRIC_GEMINI_PROJEKT", "CENTRIC_GEMINI_REGION",
  "CENTRIC_GEMINI_GLOBAL_FREIGABE", "CENTRIC_GEMINI_PROFIL",
  "CENTRIC_KI_AVV_DATUM", "CENTRIC_KI_MONATSBUDGET_GESAMT", "CENTRIC_KI_EUR_JE_USD",
  "CENTRIC_KI_VERFUEGBARES_GUTHABEN_EURO", "CENTRIC_KI_ENTWICKLUNG_RESERVE_EURO", "CENTRIC_KI_TAGESBUDGET_GESAMT",
  "CENTRIC_KI_PROJEKT_OBERGRENZE_EURO", "CENTRIC_KI_FENSTER_BUDGET_EURO",
  "CENTRIC_KI_ANBIETER_SCHLUESSEL", "CENTRIC_KI_ALIAS_SCHLUESSEL", "CENTRIC_KI_MAC_SCHLUESSEL", "CENTRIC_KI_MAC_SCHLUESSEL_VORHER",
  "CENTRIC_KI_BQ_DATASET", "CENTRIC_KI_BQ_MAX_BYTES_BILLED", "CENTRIC_KI_BQ_PROJEKT_ID",
  "CENTRIC_KI_BQ_REGION", "CENTRIC_KI_BQ_SA_JSON", "CENTRIC_KI_BQ_TABELLE",
  "CENTRIC_ALTPLAN_CLAMAV_HOST", "CENTRIC_ALTPLAN_CLAMAV_PORT", "CENTRIC_ALTPLAN_OCR_URL",
  "CENTRIC_CLAMAV_DB_DIR",
  "CENTRIC_DOK_SCANNER_TIMEOUT_MS", "CENTRIC_DOK_OCR_TIMEOUT_MS", "CENTRIC_KI_MODUS", "CENTRIC_PSP_WEBHOOK_GEHEIMNIS",
  "CENTRIC_PSP_ANBIETER_ID", "CENTRIC_PSP_BASIS_URL", "CENTRIC_PSP_API_SCHLUESSEL", "CENTRIC_PSP_AUTH_KOPF",
  "CENTRIC_BANK_MODUS", "CENTRIC_BANK_PROFIL", "CENTRIC_BANK_PROTOKOLL",
  "CENTRIC_BANK_HOST_URL", "CENTRIC_BANK_HOST_ID", "CENTRIC_BANK_PARTNER_ID", "CENTRIC_BANK_USER_ID",
  "CENTRIC_BANK_GLAEUBIGER_ID", "CENTRIC_BANK_IBAN",
  "CENTRIC_BANK_FINTS_URL", "CENTRIC_BANK_FINTS_BLZ", "CENTRIC_BANK_FINTS_BENUTZER", "CENTRIC_BANK_FINTS_PRODUKT_ID",
  "CENTRIC_BANK_MAX_TX_JE_DATEI", "CENTRIC_BANK_MAX_BETRAG_CENT_JE_DATEI", "CENTRIC_BANK_VEU_PFLICHT",
  "CENTRIC_BANK_SIDECAR_URL", "CENTRIC_BANK_SIDECAR_ALLOWLIST", "CENTRIC_BANK_SIDECAR_TOKEN", "CENTRIC_BANK_SIDECAR_TIMEOUT_MS",
  "CENTRIC_WEBSITE_URL", "CENTRIC_KONTAKT_MAIL", "CENTRIC_DATENSCHUTZ_URL", "CENTRIC_IMPRESSUM_URL",
  "CENTRIC_KONTAKT_URL", "CENTRIC_EMAIL_BETREIBER_ANGABE", "CENTRIC_EMAIL_PFLICHTANGABEN",
  "CENTRIC_ALARM_EMPFAENGER", "CENTRIC_ALARM_MAIL", "CENTRIC_BETREIBER_MAIL",
  "CENTRIC_FREIGEGEBENE_UNTERLAGEN", "CENTRIC_FREIGEGEBENER_STAND",
  "CENTRIC_OP09_HOECHSTSTAND", "CENTRIC_OP09_RELEASE", "CENTRIC_PFEFFER_ALT", "CENTRIC_PFEFFER_NEU", "CENTRIC_RESTIC_STAFFEL"]);
/* WP-I16 (Betreiberfreigabe 13.12.2026): KI-Notschalter, nur Sperre (frei bei leer/false), Klasse sicher-aktiv. */
/* P0-Sperren Bereich H: globaler Not-Aus für alle 13 zentralen Betreiber-Freigabeschalter, nur Sperre, Klasse sicher-aktiv. */
const NACH_E8_SPERRE = Object.freeze(["CENTRIC_KI_NOTSCHALTER", "CENTRIC_BETREIBER_FREIGABEN_NOTAUS"]);
/* PUSH-1 (11.12.2026): Notschalter mit Vorgabe „nicht gesperrt“, nur von Hand in der .env (Klasse standard-an, in Vorlagen nur false). */
/* I.10 (Betreiberentscheidung 12.12.2026): die zweite Leitung beim neuen Zugang ist verbindlich, nur „aus“ schaltet ab. */
/* 19.12.2026: CENTRIC_KORREKTUR_KLAERUNGSFRIST, CENTRIC_KLAERUNGSBERICHT (§ 6.6) und CENTRIC_BESTAND_FENSTER (§ 7.1) Vorgabe an, nur „aus“ schaltet ab. */
const NACH_E8_STANDARD_AN = Object.freeze(["CENTRIC_PUSH_ANMELDUNG_SPERRE", "CENTRIC_PUSH_ZUSTELLUNG_SPERRE",
  "CENTRIC_ZUGANG_ZWEITE_LEITUNG", "CENTRIC_KORREKTUR_KLAERUNGSFRIST", "CENTRIC_KLAERUNGSBERICHT", "CENTRIC_BESTAND_FENSTER",
  "CENTRIC_PLANER_AUTO_SCHEDULER", "CENTRIC_GUTACHTEN_AN"]);
const NACH_E8_FREIGABEPFLICHTIG = Object.freeze(["CENTRIC_DOK_DSFA_FREIGABE"]);
const E8_REGISTERZAHL = Object.keys(REGISTER).filter((n) => !NACH_E8.includes(n) && !NACH_E8_KONFIGURATION.includes(n) && !NACH_E8_STANDARD_AN.includes(n) && !NACH_E8_SPERRE.includes(n) && !NACH_E8_FREIGABEPFLICHTIG.includes(n)).length;
const FUNKTIONEN = JSON.parse(lies("docs", "kennzahlen", "funktionen.json")).funktionen;

/** Seit live 5a1dca7b neu im Code (git grep CENTRIC_ in server/, server.mjs, src/ beider Stände, 04.12.2026). */
const NEU_SEIT_LIVE = Object.freeze([
  "CENTRIC_LOHN_FREIGABE_PERSON", "CENTRIC_KONTOWIEDERHERSTELLUNG_VERTRETUNG", "CENTRIC_SCHICHTMODELL_WIRKUNG_BETRIEBE",
  "CENTRIC_KALENDER_UMSTELLUNG", "CENTRIC_KALENDER_UMSTELLUNG_BETRIEBE", "CENTRIC_BERICHTIGUNG_NACHTRAG",
  "CENTRIC_TARIFWECHSEL_ZUSTIMMUNG"]);

/** Ohne Schalter wirksame Änderungen, die eine Live-Probe brauchen (Kennung in der Spalte „Nr“ des Probenblocks). */
const OHNE_SCHALTER = Object.freeze(["F4", "F1", "F13", "F15", "F16", "F7", "A-6", "F14e", "W103", "W110"]);
const ROLLEN = new Set(["BE", "KO", "VW", "OL", "PL", "MA", "Host", "öffentlich"]);

const abschnitt = (text, titel) => {
  const i = text.indexOf(titel);
  expect(i, titel).toBeGreaterThanOrEqual(0);
  const rest = text.slice(i + titel.length);
  const j = rest.search(/^#{2,3} /m);
  return j < 0 ? rest : rest.slice(0, j);
};
/** Zeilen einer Markdown-Tabelle als Zellenlisten (ohne Kopf und Trennlinie). */
const tabelle = (text) => text.split("\n").filter((z) => /^\|/.test(z)).slice(2)
  .map((z) => z.replace(/^\||\|$/g, "").split("|").map((c) => c.trim()));

function dateien(ordner, aus = []) {
  for (const n of readdirSync(ordner)) {
    const p = path.join(ordner, n);
    if (statSync(p).isDirectory()) dateien(p, aus);
    else if (/\.(mjs|js|jsx)$/.test(n)) aus.push(p);
  }
  return aus;
}
const NAMEN_IM_CODE = new Set();
for (const d of [...dateien(path.join(WURZEL, "server")), path.join(WURZEL, "server.mjs"), ...dateien(path.join(WURZEL, "src"))])
  for (const m of readFileSync(d, "utf8").matchAll(/CENTRIC_[A-Z0-9_]+/g)) NAMEN_IM_CODE.add(m[0]);

let gesichert = {};
beforeEach(() => {
  gesichert = {};
  for (const k of Object.keys(process.env)) if (k.startsWith("CENTRIC_")) { gesichert[k] = process.env[k]; delete process.env[k]; }
});
afterEach(() => {
  for (const k of Object.keys(process.env)) if (k.startsWith("CENTRIC_")) delete process.env[k];
  Object.assign(process.env, gesichert);
});

describe("W113 (1) neue Schalter seit live", () => {
  it("stehen im Code und haben die erwartete Klasse (Kalender-Umstellung seit 19.12.2026 standard-an)", () => {
    for (const n of NEU_SEIT_LIVE) {
      expect(NAMEN_IM_CODE.has(n), n).toBe(true);
      const erwartet = n === "CENTRIC_KALENDER_UMSTELLUNG" ? "standard-an" : "schalter-aus";
      expect(REGISTER[n] && REGISTER[n].klasse, n).toBe(erwartet);
    }
  });

  it("Berichtigung und Tarifwechsel wirken nur bei genau „true“; Kalender-Umstellung (§ 7.4) ist Vorgabe an, nur „aus“ schaltet ab", async () => {
    const S = await import("../server/lib/schalter.mjs");
    const faelle = [["CENTRIC_BERICHTIGUNG_NACHTRAG", S.modulBerichtigungAn], ["CENTRIC_TARIFWECHSEL_ZUSTIMMUNG", S.tarifwechselAn]];
    for (const [n, an] of faelle) {
      delete process.env[n];
      expect(an(), n).toBe(false);
      for (const w of ["", "1", "TRUE", "True", " true", "true ", "ja", "an", "yes", "on"]) {
        process.env[n] = w;
        expect(an(), `${n}=${JSON.stringify(w)}`).toBe(false);
      }
      process.env[n] = "true";
      expect(an(), n).toBe(true);
    }
    delete process.env.CENTRIC_KALENDER_UMSTELLUNG;
    expect(S.kalenderUmstellungAn(), "CENTRIC_KALENDER_UMSTELLUNG default").toBe(true);
    for (const w of ["", "1", "TRUE", "true", "an", "false", "aus "]) {
      process.env.CENTRIC_KALENDER_UMSTELLUNG = w;
      expect(S.kalenderUmstellungAn(), `CENTRIC_KALENDER_UMSTELLUNG=${JSON.stringify(w)}`).toBe(true);
    }
    process.env.CENTRIC_KALENDER_UMSTELLUNG = "aus";
    expect(S.kalenderUmstellungAn(), "CENTRIC_KALENDER_UMSTELLUNG=aus").toBe(false);
  });

  it("CENTRIC_KALENDER_UMSTELLUNG_BETRIEBE: leer, ungültig oder vor dem 25.12.2026 heißt kein Stichtag (NEU-3B)", async () => {
    const S = await import("../server/lib/schalter.mjs");
    for (const w of [undefined, "", " ", "true", "raum-a/b1", "raum-a/b1=2026-12-24", "raum-a/b1=2027-02-30", "raum-a/*=2027-02-01",
      "raum-a/b1=2027-02-01,raum-a/b1=2027-03-01"]) {
      if (w === undefined) delete process.env.CENTRIC_KALENDER_UMSTELLUNG_BETRIEBE; else process.env.CENTRIC_KALENDER_UMSTELLUNG_BETRIEBE = w;
      expect(S.kalenderUmstellungBetriebe().eintraege.size, String(w)).toBe(0);
    }
    process.env.CENTRIC_KALENDER_UMSTELLUNG_BETRIEBE = "raum-a/b1=2027-02-01";
    expect(S.kalenderUmstellungBetriebe().eintraege.get("raum-a/b1")).toBe("2027-02-01");
  });

  it("Blatt §13.1 nennt jeden neuen Namen mit seiner Klasse und „aus“", () => {
    const s = abschnitt(blatt, "### 13.1");
    const zeilen = tabelle(s);
    for (const n of NEU_SEIT_LIVE) {
      const z = zeilen.find((c) => c[0] === `\`${n}\``);
      expect(z, n).toBeTruthy();
      const standDamals = n === "CENTRIC_KALENDER_UMSTELLUNG" ? "schalter-aus" : REGISTER[n].klasse;
      expect(z.join(" | "), n).toContain(`\`${standDamals}\``);
      expect(z.join(" | "), n).toMatch(/\*\*aus\*\*/);
    }
    expect(zeilen.length).toBe(NEU_SEIT_LIVE.length);
  });

  it("Schritt 4h prüft alle neuen Namen über §13.1, nicht mehr nur „die beiden“", () => {
    const s4 = abschnitt(blatt, "## 4. Gebündeltes Deploy (KO)");
    const h = s4.split("\n").find((z) => z.startsWith("| 4h "));
    expect(h).toBeTruthy();
    expect(h).toMatch(/§13\.1/);
    expect(h).toMatch(/sieben/);
    expect(h).not.toMatch(/die beiden neuen Namen/);
  });
});

describe("W113 (2) Live-Proben der ohne Schalter wirksamen Änderungen", () => {
  const zeilen = () => tabelle(abschnitt(blatt, "### 13.2"));

  it("jede Änderung hat eine Probe mit Rolle, Schritt und Erwartung", () => {
    const z = zeilen();
    for (const nr of OHNE_SCHALTER) expect(z.some((c) => c[0] === nr), nr).toBe(true);
    for (const c of z) {
      expect(c.length, c[0]).toBe(5);
      const [nr, aenderung, rolle, schritt, erwartung] = c;
      expect(nr, "Nr").not.toBe("");
      expect(aenderung, nr).not.toBe("");
      for (const r of rolle.split(/,\s*|\s*\+\s*/)) expect(ROLLEN.has(r), `${nr}: Rolle ${r}`).toBe(true);
      expect(schritt, nr).not.toBe("");
      expect(erwartung, nr).not.toBe("");
    }
  });

  it("nur synthetische Prüfbetriebe: jede Probe einer Betriebsrolle nennt einen Prüfbetrieb", () => {
    for (const [nr, , rolle, schritt] of zeilen()) {
      if (/\b(OL|PL|MA)\b/.test(rolle)) expect(schritt, nr).toMatch(/Prüfbetrieb/);
    }
    expect(abschnitt(blatt, "### 13.2")).toMatch(/keine echten Kundendaten/);
  });

  it("die erwarteten Codes stehen in der Probe und im Server", () => {
    const s = abschnitt(blatt, "### 13.2");
    const server = [lies("server", "lib", "stempelintegritaet.mjs"), lies("server", "lib", "platzhalter.mjs"),
      lies("server", "lib", "schichtzuordnung.mjs"), lies("server", "funktionen", "daten.mjs"), lies("server", "lib", "kleingruppe.mjs")].join("\n");
    for (const code of ["SELBSTKORREKTUR", "ABSCHLUSS_PERSON_FEHLT", "ENTSCHEIDENDE_NEU", "WIEDERHERSTELLEN_BETRIEBSFOLGE", "KLEINGRUPPE_UNGUELTIG"]) {
      expect(s, code).toContain(code);
      expect(server, code).toContain(code);
    }
  });
});

describe("W113 (3) Rückweg auf 5a1dca7b je Änderung", () => {
  it("Tabelle mit Datenfolge und Lücke je Änderung, W68-Werkzeug genannt", () => {
    const s = abschnitt(blatt, "### 13.3");
    expect(s).toContain("5a1dca7b");
    expect(s).toContain("werkzeug/datenvertraeglichkeit.mjs");
    const z = tabelle(s);
    expect(z.length).toBeGreaterThanOrEqual(OHNE_SCHALTER.length);
    for (const c of z) {
      expect(c.length, c[0]).toBe(4);
      expect(c[2], `${c[0]}: Daten`).not.toBe("");
      expect(c[3], `${c[0]}: Lücke`).not.toBe("");
    }
    for (const nr of OHNE_SCHALTER) expect(z.some((c) => c[0].split(/,\s*/).includes(nr)), nr).toBe(true);
    for (const n of NEU_SEIT_LIVE) expect(s, n).toContain(n);
  });
});

describe("W113 (4) Kandidaten für funktionen.json", () => {
  it("jede genannte Nr steht in funktionen.json; Zielspalte live oder geprueft; ausdrücklich jetzt nicht geändert", () => {
    const s = abschnitt(blatt, "### 13.4");
    expect(s).toMatch(/jetzt nicht geändert/);
    const z = tabelle(s);
    expect(z.length).toBeGreaterThan(5);
    const nrs = new Set(FUNKTIONEN.map((f) => f.nr));
    for (const c of z) {
      expect(nrs.has(c[0]), c[0]).toBe(true);
      expect(c[2], c[0]).toMatch(/^(`live`|`geprueft`)/);
      expect(c[3], `${c[0]}: Probe`).not.toBe("");
    }
  });
});

describe("W132 Nachtrag seit W113 (§13.5, §13.6)", () => {
  const s = () => abschnitt(blatt, "### 13.5");
  const zeilen = () => tabelle(s());
  const zeile = (nr) => zeilen().find((c) => c[0] === nr);

  it("Bremse (W118), Mindestsperre (W125) und Häppchen (W131) je mit Probe und Rückweg auf 5a1dca7b", () => {
    expect(s()).toMatch(/Rückweg auf `5a1dca7b`/);
    for (const nr of ["W118", "W125", "W131"]) {
      const c = zeile(nr);
      expect(c, nr).toBeTruthy();
      expect(c.length, nr).toBe(6);
      const [, aenderung, rolle, schritt, erwartung, rueckweg] = c;
      for (const x of [aenderung, schritt, erwartung, rueckweg]) expect(x, nr).not.toBe("");
      for (const r of rolle.split(/,\s*|\s*\+\s*/)) expect(ROLLEN.has(r), `${nr}: Rolle ${r}`).toBe(true);
      if (/\b(OL|PL|MA)\b/.test(rolle)) expect(schritt, nr).toMatch(/Prüfbetrieb W113/);
      expect(rueckweg, nr).toMatch(/Neustart genügt/);
      expect(rueckweg, nr).toMatch(/Lücke/);
    }
  });

  it("Bremsproben sperren keine Kunden aus: eigene Herkunft, kleine Zahlen, Gesamtgrenze nicht gefüllt", () => {
    const t = s();
    expect(t).toMatch(/eigenen Herkunft/);
    expect(t).toMatch(/Gesamtgrenze[^.]*\*\*nicht\*\* gefüllt/);
    expect(t).toMatch(/höchstens 9 Fehlversuche/);
    for (const nr of ["W118", "W125"]) {
      const schritt = zeile(nr)[3];
      /* Höchstens 8 Fehlversuche frei plus einer: nie genug, um eine Sperre zu verlängern oder die Gesamtgrenze zu berühren. */
      for (const m of schritt.matchAll(/(\d+) erfundene/g)) expect(Number(m[1]), nr).toBeLessThanOrEqual(8);
    }
    expect(zeile("W125")[3]).toMatch(/ohne Füllen der Gesamtgrenze/);
  });

  it("die Grundlagen stehen im Code: genaues Fenster, Mindestsperre, Grenzen wie im Blatt", async () => {
    const schutz = lies("server", "lib", "schutz.mjs");
    expect(schutz).toMatch(/function imFenster\(/);
    expect(schutz).toMatch(/ohneEigeneSperre/);
    expect(lies("server", "funktionen", "daten.mjs")).toMatch(/ohneEigeneSperre/);
    const S = await import("../server/lib/schutz.mjs");
    expect(S.GRENZEN.anmelden.versuche).toBe(8);
    expect(S.GRENZEN.anmelden.sperre).toBe(300);
    expect(S.WEITERE.anmelden.gesamt.versuche).toBe(400);
  });

  it("Häppchen ist als bedingter Eintrag vorbehaltlich Opus gekennzeichnet; Uhr-Wache nur erwähnt", () => {
    expect(zeile("W131")[1]).toMatch(/\*\*Bedingt, vorbehaltlich Opus:\*\*/);
    expect(zeile("W131")[1]).toMatch(/sonst entfällt sie/);
    expect(s()).toMatch(/Uhr-Wache \(W129\):\*\* Sie wirkt nur in Tests/);
    expect(zeilen().some((c) => /W129/.test(c[0]))).toBe(false);
  });

  it("§13.6: /gesund bestandgroesse des größten Betriebs, nur lesend, ohne Raumnamen", async () => {
    const t = abschnitt(blatt, "### 13.6");
    expect(t).toMatch(/nur lesend/);
    expect(t).toMatch(/gesund\?detail=1/);
    expect(t).toMatch(/pruefungen\.bestandgroesse/);
    expect(t).toMatch(/`maxProzent` ist der \*\*größte Betrieb\*\*/);
    expect(t).not.toMatch(/docker compose[^\n]*(up|down|restart|rm)\b/);
    const G = await import("../server/lib/bestandgroesse.mjs");
    G.groesseLeeren();
    G.groesseVermerken("raum-x", G.BESTAND_GRENZE_BYTES / 2);
    G.groesseVermerken("raum-y", G.FRUEHWARNUNG_BYTES);
    expect(G.raeumeUeberSchwelle()).toEqual({ raeume: 1, maxProzent: Math.round((G.FRUEHWARNUNG_BYTES / G.BESTAND_GRENZE_BYTES) * 100) });
    G.groesseLeeren();
    expect(lies("server", "lib", "gesund.mjs")).toMatch(/bestandgroesse: bestandGroessePruefen\(\)/);
  });
});

describe("W113 Verweise und keine Geheimnisse", () => {
  it("AL und LP verweisen auf Abschnitt 13 des Ablaufblatts", () => {
    for (const t of [al, lp]) {
      expect(t).toMatch(/Nachtrag W113/);
      expect(t).toMatch(/ABLAUF-E8-DEPLOY\.md\)? §13/);
    }
    expect(al).toMatch(/sieben/);
  });

  it("Abschnitt 13 enthält weder Codes noch Schlüssel noch einen weiteren Compose-Aufruf", () => {
    const s = blatt.slice(blatt.indexOf("## 13."));
    expect(s.length).toBeGreaterThan(1000);
    expect(s).not.toMatch(/\b[A-Z0-9]{4}-[A-Z0-9]{4}-[A-Z0-9]{4}\b/);
    expect(s).not.toMatch(/CENTRIC_[A-Z_]+=\S/);
    expect(s).not.toMatch(/docker compose[^\n]*up -d/);
    expect(s).not.toMatch(/https?:\/\/\S*(token|secret|schluessel)=/i);
  });
});

describe("W154 Nachtrag seit W132 (§13.7)", () => {
  const NEU_SEIT_W132 = Object.freeze(["CENTRIC_STEMPEL_SEGMENTWEISE", "CENTRIC_BESTAND_STROM"]);
  const OHNE_SCHALTER_W154 = Object.freeze(["W139", "c′", "W152", "W149", "W142"]);
  const s = () => abschnitt(blatt, "### 13.7");
  /** Die Tabellen des Abschnitts getrennt (Leerzeile trennt). */
  const tabellen = () => s().split(/\n\s*\n/).filter((b) => /^\|/.test(b.trim())).map((b) => tabelle(b.trim()));
  const schalterTabelle = () => tabellen().find((t) => t.some((c) => c[0] === `\`${NEU_SEIT_W132[0]}\``));
  const probenTabelle = () => tabellen().find((t) => t.some((c) => c[0] === "W139"));

  it("die neuen Schalter: im Code, schalter-aus im Register, im Blatt mit Klasse und „aus“, wirken nur bei genau „true“", async () => {
    const z = schalterTabelle();
    expect(z).toBeTruthy();
    expect(z.length).toBe(NEU_SEIT_W132.length);
    for (const n of NEU_SEIT_W132) {
      expect(NAMEN_IM_CODE.has(n), n).toBe(true);
      expect(REGISTER[n] && REGISTER[n].klasse, n).toBe("schalter-aus");
      const c = z.find((x) => x[0] === `\`${n}\``);
      expect(c, n).toBeTruthy();
      expect(c.join(" | "), n).toContain("`schalter-aus`");
      expect(c.join(" | "), n).toMatch(/\*\*aus\*\*/);
      expect(NEU_SEIT_LIVE).not.toContain(n);
    }
    for (const n of NACH_E8) expect(REGISTER[n] && REGISTER[n].klasse, n).toBe("schalter-aus");
    for (const n of NACH_E8_KONFIGURATION) expect(REGISTER[n] && REGISTER[n].klasse, n).toBe("konfiguration");
    for (const n of NACH_E8_STANDARD_AN) expect(REGISTER[n] && REGISTER[n].klasse, n).toBe("standard-an");
    for (const n of NACH_E8_FREIGABEPFLICHTIG) expect(REGISTER[n] && REGISTER[n].klasse, n).toBe("freigabepflichtig");
    expect(s()).toMatch(new RegExp(`${E8_REGISTERZAHL} Einträge`));
    const S = await import("../server/lib/schalter.mjs");
    for (const [n, an] of [["CENTRIC_STEMPEL_SEGMENTWEISE", S.stempelSegmentweiseAn], ["CENTRIC_BESTAND_STROM", S.bestandStromAn]]) {
      delete process.env[n];
      expect(an(), n).toBe(false);
      for (const w of ["", "1", "TRUE", " true", "true ", "ja", "an", "on", "false"]) {
        process.env[n] = w;
        expect(an(), `${n}=${JSON.stringify(w)}`).toBe(false);
      }
      process.env[n] = "true";
      expect(an(), n).toBe(true);
    }
  });

  it("Schritt 4h verlangt, dass beide Namen in der .env fehlen; die Härtungs-Sollliste kennt sie", () => {
    const h = abschnitt(blatt, "## 4. Gebündeltes Deploy (KO)").split("\n").find((z) => z.startsWith("| 4h "));
    for (const n of NEU_SEIT_W132) expect(h, n).toContain(n);
    expect(h).toMatch(/§13\.7/);
    expect(s()).toMatch(/nicht in der `\.env` stehen, auch nicht mit `false`/);
    const soll = lies("deploy", "haertung-soll.json");
    for (const n of NEU_SEIT_W132) expect(soll, n).toContain(n);
  });

  it("jede ohne Schalter wirksame Änderung hat Probe (Rolle, Prüfbetrieb W113 bzw. nur lesend) und Rückweg mit Lücke", () => {
    const z = probenTabelle();
    expect(z).toBeTruthy();
    for (const nr of OHNE_SCHALTER_W154) expect(z.some((c) => c[0] === nr), nr).toBe(true);
    for (const c of z) {
      expect(c.length, c[0]).toBe(6);
      const [nr, aenderung, rolle, schritt, erwartung, rueckweg] = c;
      for (const x of [aenderung, schritt, erwartung, rueckweg]) expect(x, nr).not.toBe("");
      for (const r of rolle.split(/,\s*|\s*\+\s*/)) expect(ROLLEN.has(r), `${nr}: Rolle ${r}`).toBe(true);
      if (/\b(OL|PL|MA)\b/.test(rolle)) expect(schritt, nr).toMatch(/Prüfbetrieb W113/);
      else expect(schritt, nr).toMatch(/nur lesend/i);
      expect(rueckweg, nr).toMatch(/Lücke/);
      /* Was live nicht geprüft werden darf, nennt die Zeile mit seinem lokalen Beleg. */
      expect(erwartung, nr).toMatch(/nur lokal/);
    }
    expect(s()).toMatch(/Rückweg je Zeile auf `5a1dca7b`/);
    expect(s()).toMatch(/keine echten Kundendaten/);
  });

  it("keine Stempel-Last-Probe live; Häppchen nicht mehr bedingt; T4 nur Test", () => {
    const t = s();
    expect(t).toMatch(/\*\*Keine Stempel-Last-Probe live:\*\*/);
    for (const c of probenTabelle()) expect(c[3], c[0]).not.toMatch(/\b(\d{2,}) (parallele|gleichzeitige) Stempel/);
    expect(probenTabelle().find((c) => c[0] === "c′")[4]).toMatch(/live \*\*nicht\*\* provozieren/);
    expect(probenTabelle().find((c) => c[0] === "W139")[1]).toMatch(/nicht mehr bedingt/);
    expect(t).toMatch(/Zeile W131 in §13\.5 ohne Vorbehalt/);
    expect(t).toMatch(/\*\*Kalendertagsprüfung T4 \(W148\):\*\* Nur ein neuer Test/);
    expect(probenTabelle().some((c) => /T4/.test(c[0]))).toBe(false);
  });

  it("die Belege der Zeilen gibt es, und die gemeldeten Texte stehen im Code", () => {
    for (const d of ["w139-abschluss-haeppchen", "w136-stempel-last-client", "w152-abschluss-503", "w149-loeschlauf-vorschau",
      "wp48-5-loeschlauf-knopf", "lesefehler", "w142-lesefehler-schalter-an"]) {
      expect(s(), d).toContain(`\`${d}\``);
      expect(readdirSync(path.join(WURZEL, "pruefungen")), d).toContain(`${d}.test.js`);
    }
    expect(readdirSync(path.join(WURZEL, "e2e"))).toContain("w153-loeschlauf-axe.spec.mjs");
    expect(lies("src", "app", "aktionen", "plan.js")).toContain("Der Monat ist nicht abgeschlossen");
    expect(lies("server", "lib", "bestand.mjs")).toMatch(/ereignis\("unlesbar"\)/);
    expect(lies("docs", "INCIDENT-RUNBOOK.md")).toMatch(/\*\*Dauerwarnung:\*\*/);
  });

  it("weitere Kandidaten für funktionen.json: bekannte Nr, Zielspalte, Probe; die Datei wird jetzt nicht geändert", () => {
    const t = tabellen().find((x) => x.some((c) => c[0] === "B1"));
    expect(t).toBeTruthy();
    expect(s()).toMatch(/jetzt nicht geändert/);
    const nrs = new Set(FUNKTIONEN.map((f) => f.nr));
    for (const c of t) {
      expect(nrs.has(c[0]), c[0]).toBe(true);
      expect(c[2], c[0]).toMatch(/^(`live`|`geprueft`)/);
      expect(c[3], c[0]).toMatch(/§13\.7/);
    }
  });
});

describe("W163 Nachtrag seit W154 (§13.8)", () => {
  const ZEILEN_W163 = Object.freeze(["D24", "D35", "D15", "B2", "W162", "W164", "V"]);   // W164 nachgetragen (W165)
  const s = () => abschnitt(blatt, "### 13.8");
  const proben = () => tabelle(s().split(/\n\s*\n/).find((b) => /^\| Nr \| Änderung/.test(b.trim())).trim());

  it("Abschnitt 13 verweist auf §13.8; kein neuer Schalter, Registerzahl stimmt", () => {
    expect(abschnitt(blatt, "## 13. Nachtrag W113")).toMatch(/steht in §13\.8/);
    expect(s()).toMatch(new RegExp(`bleibt bei ${E8_REGISTERZAHL} Einträgen`));
    expect(s()).not.toMatch(/`CENTRIC_[A-Z0-9_]+`/);
  });

  it("je Punkt eine Probe (Rolle, Prüfbetrieb W113 bzw. nur lesend), lokaler Beleg und Rückweg mit Lücke", () => {
    const z = proben();
    expect(z.map((c) => c[0])).toEqual([...ZEILEN_W163]);
    for (const c of z) {
      expect(c.length, c[0]).toBe(6);
      const [nr, aenderung, rolle, schritt, erwartung, rueckweg] = c;
      for (const x of [aenderung, schritt, erwartung, rueckweg]) expect(x, nr).not.toBe("");
      for (const r of rolle.split(/,\s*|\s*\+\s*/)) expect(ROLLEN.has(r), `${nr}: Rolle ${r}`).toBe(true);
      if (/\b(OL|PL|MA)\b/.test(rolle)) expect(schritt, nr).toMatch(/Prüfbetrieb W113/);
      else expect(schritt, nr).toMatch(/nur lesend/i);
      expect(erwartung, nr).toMatch(/nur lokal/);
      expect(rueckweg, nr).toMatch(/Lücke/);
      expect(rueckweg, nr).toMatch(/Keine Daten\./);
      /* Jede Zeile nennt ihre Commits; es gibt sie. */
      const commits = [...aenderung.matchAll(/`([0-9a-f]{8})`/g)].map((m) => m[1]);
      expect(commits.length, nr).toBeGreaterThan(0);
    }
    expect(s()).toMatch(/Rückweg je Zeile auf `5a1dca7b`/);
    expect(s()).toMatch(/keine echten Kundendaten/);
  });

  it("die Belege der Zeilen gibt es als Testdateien", () => {
    const vorhanden = readdirSync(path.join(WURZEL, "pruefungen"));
    for (const d of ["w155-design-nachweise", "w156-design-leistungsnachweis", "w157-design-notrufe", "w160-befund-telefon-entwurf",
      "w161-befund-telefon-monat", "w162-nur-frei", "w164-mobil-texte", "w158-vergleich-quelltext", "w160-vergleich-aufbau"]) {
      expect(s(), d).toContain(`\`${d}\``);
      expect(vorhanden, d).toContain(`${d}.test.js`);
    }
  });

  it("W162: in ALT nachgewiesen, Behebung mit E-8; der Fix steht im Code", () => {
    const w = proben().find((c) => c[0] === "W162");
    expect(w[1]).toMatch(/in ALT `5a1dca7b` nachgewiesen; die Behebung kommt mit E-8/);
    expect(w[3]).toMatch(/„Nur frei“, danach „Wochenende“/);
    const mobil = lies("src", "ansichten", "mobil.jsx");
    /* W164 ergänzt die Zeile um quelle "extern"; der W162-Teil (Entwurf nur mit Abwesenheit) bleibt wörtlich. */
    const filter = mobil.split("\n").find((z) => z.includes("if (schnell === \"frei\") return"));
    expect(filter).toMatch(/^\s*if \(schnell === "frei"\) return !x\.t\.dienstId && /);
    expect(filter).toContain("(x.t.quelle !== \"entwurf\" || x.t.abwesenheit);");
    expect(w[4]).toMatch(/nur der Urlaub, mit seinem Label/);
    expect(mobil).toContain(": t.abwesenheit ? `bis ${fDatum(t.abwesenheit.bis)}` : \"\"}");
    expect(s()).toMatch(/\*\*Einschätzung ALT `5a1dca7b` \(ohne Zugriff auf die Produktion\)\.\*\*/);
  });

  it("W164 (W165): Probe mit Austritt, Texte im Code, leere Liste nur lokal", () => {
    const w = proben().find((c) => c[0] === "W164");
    expect(w[3]).toMatch(/Austritt am 15\. des nächsten Monats/);
    expect(w[4]).toMatch(/„nicht beschäftigt“/);
    expect(w[4]).toMatch(/leeren Liste[^|]*nur lokal belegt/);
    const mobil = lies("src", "ansichten", "mobil.jsx");
    expect(mobil).toContain("x.t.quelle !== \"extern\" && (x.t.quelle !== \"entwurf\" || x.t.abwesenheit);");
    expect(mobil.split("t.quelle === \"extern\" ? \"nicht beschäftigt\"").length).toBe(3);
    expect(mobil).toContain("\"Plan für diesen Zeitraum noch nicht veröffentlicht\"");
  });

  it("Vergleichsskript: nur Werkzeug, nicht im Bild, live nicht ausführen", () => {
    const v = proben().find((c) => c[0] === "V");
    expect(v[1]).toMatch(/nur Werkzeug/);
    expect(v[4]).toMatch(/live \*\*nicht\*\* ausführen/);
    const docker = lies("Dockerfile");
    expect(docker).not.toMatch(/^COPY\s+(\S+\s+)*pruefungen\b/m);
    expect(lies("package.json")).toContain("\"pruefung:vergleich\": \"node pruefungen/vergleich.mjs\"");
  });
});

describe("W172 Schalteraktivierung F20 nach E-8 (§14)", () => {
  const PUNKTE = Object.freeze(["P1", "P2", "P3", "P4", "P5", "P6"]);
  const s = () => abschnitt(blatt, "## 14. Schalteraktivierung F20 nach E-8");
  const zeilen = () => tabelle(s().split(/\n\s*\n/).find((b) => /^\| Nr \| Prüfpunkt/.test(b.trim())).trim());
  const entscheidung = lies("docs", "acc45", "ENTSCHEIDUNG-BETREIBER-2026-12-05-0700.md");

  it("eigener Abschnitt, getrennt vom Deploy; Bündel = Tag e8-buendel-2026-12-05 mit dem Commit der Entscheidung", () => {
    expect(s()).toMatch(/Deployment und\s+Schalteraktivierung werden nie im selben Schritt/);
    expect(s()).toMatch(/\*\*nicht\*\* zu E-8/);
    const commit = entscheidung.match(/Tag `e8-buendel-2026-12-05` = `([0-9a-f]{8})`/)[1];
    expect(s()).toContain(`Tag \`e8-buendel-2026-12-05\` (Commit \`${commit}\`)`);
    expect(blatt.slice(0, blatt.indexOf("**Quellen:**"))).toMatch(/Bündel ist der Tag `e8-buendel-2026-12-05`/);
    expect(s()).toMatch(/`CENTRIC_STEMPEL_SEGMENTWEISE` \*\*aus\*\*/);
  });
  it("live nur synthetischer Prüfbetrieb, keine Last gegen Kundenbetriebe", () => {
    expect(s()).toMatch(/nur im synthetischen Prüfbetrieb/);
    expect(s()).toMatch(/\*\*keine Last gegen Kundenbetriebe\*\*/);
  });
  it("Prüfliste: genau die sechs Punkte aus F20, je mit vorhandenem lokalem Beleg, der den Schalter an hat", () => {
    const z = zeilen();
    expect(z.map((r) => r[0])).toEqual([...PUNKTE]);
    expect(z.map((r) => r[1])).toEqual(["gleichzeitige Stempel", "gleichzeitige Abschlüsse", "keine verlorenen bzw. doppelten Ereignisse",
      "Abbruchintegrität", "Wiederholbarkeit", "Rückweg bei Schalter aus"]);
    for (const r of z) {
      const belege = [...r[2].matchAll(/`(pruefungen\/[\w.-]+\.test\.js)`/g)].map((m) => m[1]);
      expect(belege.length, r[0]).toBeGreaterThan(0);
      for (const b of belege) {
        const text = lies(b);
        expect(text.includes("CENTRIC_STEMPEL_SEGMENTWEISE") || text.includes("CENTRIC_ABSCHLUSS_SEGMENTWEISE"), `${r[0]} ${b}`).toBe(true);
      }
      expect(["keine", "geschlossen mit W172"], r[0]).toContain(r[3]);
    }
  });
  it("die mit W172 geschlossenen Lücken stehen als Test in w172-f20-schalteraktivierung", () => {
    const t = lies("pruefungen", "w172-f20-schalteraktivierung.test.js");
    for (const r of zeilen().filter((x) => x[3] === "geschlossen mit W172")) {
      expect(r[2], r[0]).toContain("pruefungen/w172-f20-schalteraktivierung.test.js");
      expect(t, r[0]).toMatch(new RegExp(`describe\\("[^"]*${r[0]}\\b`));
    }
  });
  it("Rückweg ohne Zurückspielen von Daten, belegt durch P6", () => {
    expect(s()).toMatch(/\*\*Rückweg:\*\*[^]*keine Daten zurückgespielt[^]*P6/);
  });
});
