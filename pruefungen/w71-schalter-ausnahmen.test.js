/* W71: Ausnahmen von „Schalter gelten nur bei genau `true`“ — gepinnt.
   Die Liste NICHT_BOOLESCHE_SCHALTER (server/lib/schalter.mjs), das Feld „werteform“ in
   docs/acc45/RELEASE-SCHALTER.json und die Tabelle im Betriebshandbuch müssen übereinstimmen.
   Ein Schalter im Server-Code, der nicht mit === "true" gelesen wird, muss in der Liste stehen. */
import { describe, it, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { NICHT_BOOLESCHE_SCHALTER } from "../server/lib/schalter.mjs";

const WURZEL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const lies = (rel) => fs.readFileSync(path.join(WURZEL, rel), "utf8");

const GEPINNT = [
  "CENTRIC_ALTPLAN_UPLOAD_AN",                // P0 Bereich H: dynamisch über betreiber-freigaben.mjs, Not-Aus sperrt sofort
  "CENTRIC_AUFRAEUMEN",
  "CENTRIC_AUTO_MAHNUNG_LIVE",                // P0 Bereich H: dynamisch über betreiber-freigaben.mjs, Not-Aus sperrt sofort
  "CENTRIC_AUTO_RECHNUNGSLAUF_LIVE",          // P0 Bereich H: dynamisch über betreiber-freigaben.mjs, Not-Aus sperrt sofort
  "CENTRIC_AUTO_RECHNUNGSVERSAND_LIVE",       // P0 Bereich H: dynamisch über betreiber-freigaben.mjs, Not-Aus sperrt sofort
  "CENTRIC_BESTAND_FENSTER",                 // § 7.1 (Entscheidung 19.12.2026): Vorgabe an, nur aus schaltet ab
  "CENTRIC_BETREIBER_WR4_FREIGABE",          // § 20 (W13): WR-4-Zweitfreigabe nur bei genau 1 (getrimmt)
  "CENTRIC_BETREIBER_ZWEIFAKTOR_PFLICHT",
  "CENTRIC_BUCHUNG_AKTIV",                    // P0 Bereich H: dynamisch über betreiber-freigaben.mjs, Not-Aus sperrt sofort
  "CENTRIC_DATENSCHUTZLAUF",
  "CENTRIC_GUTACHTEN_AN",
  "CENTRIC_HILFE_ASSISTENT",
  "CENTRIC_KALENDER_UMSTELLUNG",             // § 7.4 (Entscheidung 19.12.2026): Vorgabe an, nur aus schaltet ab
  "CENTRIC_KALENDER_UMSTELLUNG_BETRIEBE",   // W80 F6 (Entscheidung 04.12.2026 15:00): Stichtag der Altfeed-Sperre je Betrieb
  "CENTRIC_KETTE_AUS",
  "CENTRIC_KI_ANBIETER_LIVE",                 // BE-02 (Entscheidung 24.12.2026): Live-KI-Anbieter nur bei genau ja (Vorgabe aus)
  "CENTRIC_KI_BQ_NETZ_FREIGABE",              // W-KIM-03: explizites Netz-Opt-in für BigQuery-Abruf nur bei genau 1 (sonst aus)
  "CENTRIC_KI_BR_PAUSE",                    // § 6.5 (Entscheidung 19.12.2026): Vorgabe an, nur aus schaltet ab
  "CENTRIC_KI_NACHTLAUF_AN",                // Wave-25H: optionaler KI-Batch-Nachtlauf-Takt nur bei genau 1 (sonst aus)
  "CENTRIC_KI_NOTSCHALTER",                 // WP-I16: Betreiber-Notschalter, sperrt nur
  "CENTRIC_KLAERUNGSBERICHT",               // § 6.6 (Entscheidung 19.12.2026): Vorgabe an, nur aus schaltet ab
  "CENTRIC_KONTOWIEDERHERSTELLUNG",
  "CENTRIC_KORREKTUR_KLAERUNGSFRIST",       // § 6.6 (Entscheidung 19.12.2026): Vorgabe an, nur aus schaltet ab
  "CENTRIC_LIVE_ZAHLUNG_FREIGABE",            // P0 Bereich H: dynamisch über betreiber-freigaben.mjs, Not-Aus sperrt sofort
  "CENTRIC_LOESCHWIRKUNG_FREIGABE",           // P0 Bereich H: dynamisch über betreiber-freigaben.mjs, Not-Aus sperrt sofort
  "CENTRIC_MAILBESTAETIGUNG",
  "CENTRIC_PLANER_AUTO_SCHEDULER",          // P0-A: Hintergrund-Scheduler der autonomen Planung (Vorgabe an; nur aus schaltet ab)
  "CENTRIC_PROBECONTAINER",
  "CENTRIC_PRUEFLINK",
  "CENTRIC_PSP_WEBHOOK_AN",                 // Wave-25H: fail-closed PSP-Webhook-Endpunkt nur bei genau 1 (sonst aus)
  "CENTRIC_PUSH_ANMELDUNG_SPERRE",   // PUSH-1 (11.12.2026): Notschalter, jede Angabe außer unbelegt/leer/false sperrt
  "CENTRIC_PUSH_ZUSTELLUNG_SPERRE",
  "CENTRIC_QA_MODUS",
  "CENTRIC_REGELREGISTER_WIRKSAM",            // P0 Bereich H: dynamisch über betreiber-freigaben.mjs, Not-Aus sperrt sofort
  "CENTRIC_ROLLEN_ZWEIFAKTOR_PFLICHT",
  "CENTRIC_SCHICHTMODELL_WIRKUNG",           // § 7.3 (Entscheidung 19.12.2026): Vorgabe an, nur aus schaltet ab
  "CENTRIC_SCHICHTMODELL_WIRKUNG_BETRIEBE",
  "CENTRIC_SELBSTBUCHUNG_FREIGABE",           // P0 Bereich H: dynamisch über betreiber-freigaben.mjs, Not-Aus sperrt sofort
  "CENTRIC_SELBSTSTART_BUCHT_PAKET",          // P0 Bereich H: dynamisch über betreiber-freigaben.mjs, Not-Aus sperrt sofort
  "CENTRIC_SEPA_AUTO_EINZUG",                 // P0 Bereich H: dynamisch über betreiber-freigaben.mjs, Not-Aus sperrt sofort
  "CENTRIC_TESTRAUM_MAIL",
  "CENTRIC_UEBERWACHUNG",
  "CENTRIC_ZEITMODELL",                     // ZEIT-B Stufe 1: Zeitmodell 2 nur bei genau 2
  "CENTRIC_ZUGANG_ZWEITE_LEITUNG",          // I.10 (Entscheidung 12.12.2026): verbindlich, nur aus schaltet ab
  "CENTRIC_ZUSTELL_SPERREN_AUFHEBEN",
  "CENTRIC_ZUSTELL_TAKT",
  "CENTRIC_ZWEIFAKTOR_PFLICHT",
];

function serverQuellen() {
  const out = [lies("server.mjs")];
  const geh = (d) => {
    for (const e of fs.readdirSync(path.join(WURZEL, d), { withFileTypes: true })) {
      const rel = `${d}/${e.name}`;
      if (e.isDirectory()) geh(rel);
      else if (e.name.endsWith(".mjs")) out.push(lies(rel));
    }
  };
  geh("server");
  return out.join("\n");
}

const register = JSON.parse(lies("docs/acc45/RELEASE-SCHALTER.json")).variablen;

describe("W71: nicht-boolesche Schalter", () => {
  it("die Liste in schalter.mjs ist genau die gepinnte (neu: CENTRIC_SCHICHTMODELL_WIRKUNG_BETRIEBE)", () => {
    expect(Object.keys(NICHT_BOOLESCHE_SCHALTER).sort()).toEqual(GEPINNT);
    expect(Object.isFrozen(NICHT_BOOLESCHE_SCHALTER)).toBe(true);
    for (const n of GEPINNT) expect(NICHT_BOOLESCHE_SCHALTER[n].trim().length).toBeGreaterThan(0);
  });

  it("RELEASE-SCHALTER.json: werteform genau bei diesen Namen und mit demselben Text", () => {
    const mitForm = Object.keys(register).filter((n) => "werteform" in register[n]).sort();
    expect(mitForm).toEqual(GEPINNT);
    for (const n of GEPINNT) {
      expect(register[n].werteform).toBe(NICHT_BOOLESCHE_SCHALTER[n]);
      expect(register[n].klasse).not.toBe("konfiguration");
    }
  });

  it("Betriebshandbuch: Abschnitt „Schalter mit anderer Werteform“ nennt jeden Namen mit seiner Form", () => {
    const hb = lies("docs/BETRIEBSHANDBUCH.md");
    const start = hb.indexOf("### Schalter mit anderer Werteform");
    expect(start).toBeGreaterThan(-1);
    const ende = hb.indexOf("\n### ", start + 5);
    const abschnitt = hb.slice(start, ende);
    const zeilen = abschnitt.split("\n").filter((z) => z.startsWith("| `CENTRIC_"));
    expect(zeilen.length).toBe(GEPINNT.length);
    for (const n of GEPINNT) expect(abschnitt).toContain(`| \`${n}\` | ${NICHT_BOOLESCHE_SCHALTER[n]} |`);
  });

  it("Server-Code: jeder Schalter, der nicht genau \"true\" liest, steht in der Liste — und umgekehrt", () => {
    const src = serverQuellen();
    const liestTrue = (n) => new RegExp(`${n}\\s*===\\s*"true"`).test(src);
    const schalter = Object.keys(register).filter((n) => register[n].klasse !== "konfiguration");
    const ohneTrue = schalter.filter((n) => !liestTrue(n)).sort();
    expect(ohneTrue).toEqual(GEPINNT);
    for (const n of GEPINNT) expect(src).toContain(n);
  });

  it("fail-closed bleibt: CENTRIC_SCHICHTMODELL_WIRKUNG_BETRIEBE mit \"true\" gibt keinen Betrieb frei", async () => {
    const { schichtmodellWirkungBetriebe } = await import("../server/lib/schalter.mjs");
    const alt = process.env.CENTRIC_SCHICHTMODELL_WIRKUNG_BETRIEBE;
    try {
      for (const w of ["true", "1", "an", "ja"]) {
        process.env.CENTRIC_SCHICHTMODELL_WIRKUNG_BETRIEBE = w;
        expect(schichtmodellWirkungBetriebe().eintraege.size).toBe(0);
      }
    } finally {
      if (alt === undefined) delete process.env.CENTRIC_SCHICHTMODELL_WIRKUNG_BETRIEBE;
      else process.env.CENTRIC_SCHICHTMODELL_WIRKUNG_BETRIEBE = alt;
    }
  });
});
