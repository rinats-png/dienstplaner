/* ==========================================================================
   PROD-29 — i18n (ID 82), § 13 JArbSchG (PB-33) & Lohnfreigabe 2027-02 (ID 08.04)

   1. ID 82: Vollständigkeit, Platzhalter-Parität (2026/2027/Schaltjahr 2028),
      HTML/BiDi-Schutz & UI-geprueft: false-Hinweis in en/pl/tr.
   2. PB-33: § 13 JArbSchG verbindliche 12-h-Sperre (E7.2, A-7) unabhängig vom Alt-Schalter.
   3. ID 08.04: Einzelrecht Lohnfreigabe >= 2027-02, Europe/Berlin-Mitternacht
      (2027-01-31T23:30Z = 2027-02-01T00:30+01:00) bei Karenz, Verfall,
      lohnfreigabeAusGespeichert, lohnStandardJetzt und UI-Anzeige sowie
      fail-closed Autorisierung ohne Schalter / für SV-Rolle (subplaner).
   ========================================================================== */
// zeit-ok: alle Daten und Zeitpunkte sind festgesetzt.
import { describe, it, expect, beforeAll, afterAll, afterEach, vi } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { VERSION } from "../src/migration.js";
import {
  NACHRICHTEN_SPRACHEN,
  UEBERSETZUNG_FREIGABE_HINWEIS,
  UEBERSETZUNG_PRUEFSTAND,
  sprachenStrukturPruefen,
} from "../server/lib/intelligence/funktionen/nachrichten-sprachen.mjs";
import { NACHRICHTEN_VORLAGEN } from "../server/lib/intelligence/funktionen/nachrichten-werkstatt.mjs";
import { FREMDSPRACHEN_HINWEISE, WerkstattEntwurf } from "../src/ansichten/intelligence/NachrichtenWerkstatt.jsx";
import { jugendfreizeitAn, JUGEND_FREIZEIT_STUNDEN } from "../server/lib/jarbschg13.mjs";
import { pruefen } from "../server/lib/engine/befunde.mjs";
import { schutzBefunde } from "../server/lib/schutzpruefung.mjs";
import { ruhezeitStufe } from "../server/lib/fachpruefung.mjs";
import { isoKalendertag } from "../server/lib/betriebszeit.mjs";
import {
  isoTag,
  einzelrechtStand,
  lohnfreigabeAusGespeichert,
  widerrufeSetzen,
  KARENZ_TAGE,
  WARTEN_TAGE,
} from "../server/lib/lohnfreigabe-person.mjs";
import { widerrufbuchLaden, buchStand } from "../server/lib/lohnfreigabe-zugang.mjs";
import { einzelrechtAendern } from "../server/lib/lohnfreigabe-vergabe.mjs";
import { wartendVerfallen } from "../server/lib/lohnfreigabe-verfall.mjs";
import { lohnStandardJetzt, lohnStandardFuer, lohnSchalterFuer } from "../server/lib/schalter.mjs";
import { lohnSchalterSetzen } from "../src/lib/lohn-schalter.js";
import { LohnfreigabeRechtEditor } from "../src/komponenten/lohnvorbereitung.jsx";
import { LohnfreigabeFreigaben } from "../src/ansichten/lohnfreigabe-freigaben.jsx";

const WIRT = "127.0.0.1:3000";
const PFEFFER = ["pfeffer", "prod", "29", "nur", "pruefung", "0123456789abcdef"].join("-");
const SCHALTER = [
  "CENTRIC_LOHN_FREIGABE_PERSON",
  "CENTRIC_LOHN_FREIGABE_STANDARD_AB",
  "CENTRIC_LOHN_ZWEITE_FREIGABE",
  "CENTRIC_JARBSCHG13_HINWEIS",
];

let wurzel;
let zustand;
let laden;
let daten;
let B;
let K;
let ZF;
let BZ;
let sitzungAnlegen;
let A;
let nr = 0;

beforeAll(async () => {
  wurzel = await mkdtemp(path.join(tmpdir(), "centric-prod29-"));
  zustand = await mkdtemp(path.join(tmpdir(), "centric-prod29-zust-"));
  process.env.CENTRIC_DATEN = wurzel;
  process.env.CENTRIC_ZUSTAND = zustand;
  process.env.CENTRIC_ABLAGE = "dateien";
  process.env.CENTRIC_PFEFFER = PFEFFER;
  delete process.env.CENTRIC_LOESCHBUCH;
  const { getStore } = await import("../server/lib/ablage.mjs");
  laden = () => getStore({ name: "centric", consistency: "strong" });
  const schutz = await import("../server/lib/schutz.mjs");
  for (const art of Object.keys(schutz.GRENZEN)) {
    schutz.GRENZEN[art] = { ...schutz.GRENZEN[art], versuche: 100000 };
  }
  daten = (await import("../server/funktionen/daten.mjs")).default;
  B = await import("../server/lib/bestand.mjs");
  K = await import("../server/lib/konten.mjs");
  ZF = await import("../server/lib/zweifaktor.mjs");
  BZ = await import("../server/lib/betreiber-zweifaktor.mjs");
  ({ sitzungAnlegen } = await import("../server/lib/sitzungen.mjs"));
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2027-01-31T23:30:00.000Z"));
  A = await import("../src/App.jsx");
}, 120000);

afterAll(async () => {
  vi.useRealTimers();
  lohnSchalterSetzen({});
  for (const k of SCHALTER) delete process.env[k];
  if (wurzel) await rm(wurzel, { recursive: true, force: true });
  if (zustand) await rm(zustand, { recursive: true, force: true });
});

afterEach(() => {
  lohnSchalterSetzen({});
  for (const k of SCHALTER) delete process.env[k];
  process.env.CENTRIC_PFEFFER = PFEFFER;
  vi.setSystemTime(new Date("2027-01-31T23:30:00.000Z"));
});

async function aufruf(pfad, { methode = "GET", rumpf, token } = {}) {
  nr += 1;
  const headers = {
    host: WIRT,
    origin: `http://${WIRT}`,
    "x-forwarded-for": `10.29.${Math.floor(nr / 250) % 250}.${nr % 250}`,
  };
  if (methode !== "GET") headers["content-type"] = "application/json";
  if (token) headers.authorization = `Bearer ${token}`;
  const req = new Request(`http://${WIRT}${pfad}`, {
    method: methode,
    headers,
    ...(methode === "GET" ? {} : { body: JSON.stringify(rumpf || {}) }),
  });
  const res = await daten(req);
  const text = await res.text();
  let json = {};
  try { json = JSON.parse(text); } catch { /* leer */ }
  return { status: res.status, text, json };
}

async function schreibeRaum(raum, mandant) {
  const erg = await B.bestandSchreiben(
    laden(),
    raum,
    { version: VERSION, mandanten: [mandant] },
    { durch: "TestProd29" },
  );
  expect(erg.ok).toBe(true);
}

async function zugangMitFaktor(raum, mandantId, person, rolle, alterTage = 120) {
  nr += 1;
  const schluessel = `prod29-${raum}-${person}-${rolle}-${nr}`;
  await K.kontoSchreiben(laden(), schluessel, {
    bestand: raum,
    rolle,
    person,
    betrieb: 0,
    mandantId,
    name: `${rolle} ${person}`,
    angelegt: new Date(Date.now() - alterTage * 86400000).toISOString(),
  });
  const fid = BZ.rollenZweifaktorId(schluessel);
  await laden().setJSON(`zweifaktor:${fid}`, {
    stand: "aktiv",
    geheimnis: ZF.verschluesseln(Buffer.from(`g-${schluessel}`), fid),
    generation: 1,
    aktiviert: new Date(Date.now() - alterTage * 86400000).toISOString(),
  });
  return schluessel;
}

async function tokenErstellen(raum, mandantId, { rolle, person, konto }) {
  return (await sitzungAnlegen({
    bestand: raum,
    name: `${rolle}-${person}`,
    rolle,
    person,
    betrieb: 0,
    mandantId,
    einheit: rolle === "subplaner" ? "e1" : null,
    konto,
    zweifaktor: true,
  }, 24 * 3600 * 1000)).token;
}

function testMandant(id, standardAb = "2027-02") {
  const m = A.leererMandant("PROD-29 Testbetrieb", "pflege");
  m.id = id;
  m.tarif = "enterprise";
  m.tarifVerlauf = [{ ab: "2026-01", tarif: "enterprise" }];
  m.einheiten = [{ id: "e1", name: "Station A", versatzTage: 0 }];
  m.dienstarten = [
    { id: "F", name: "Früh", kurz: "F", start: "06:00", ende: "14:00", pause: 30 },
    { id: "S", name: "Spät", kurz: "S", start: "14:00", ende: "22:00", pause: 30 },
  ];
  m.personen = [
    { id: "p-lt1", vorname: "Lea", nachname: "Leit1", rolle: "leitung", bereich: "ALLE", personalnummer: "LT-1", eintritt: "2020-01-01", status: "aktiv", angelegtAm: "2020-01-01T00:00:00.000Z", zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }] },
    { id: "p-lt2", vorname: "Lukas", nachname: "Leit2", rolle: "leitung", bereich: "ALLE", personalnummer: "LT-2", eintritt: "2020-01-01", status: "aktiv", angelegtAm: "2020-01-01T00:00:00.000Z", zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }] },
    { id: "p-pl", vorname: "Petra", nachname: "Plan", rolle: "planer", bereich: "ALLE", personalnummer: "PL-1", eintritt: "2020-01-01", status: "aktiv", angelegtAm: "2020-01-01T00:00:00.000Z", zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }] },
    { id: "p-sv", vorname: "Sven", nachname: "Schicht", rolle: "subplaner", bereich: "e1", personalnummer: "SV-1", eintritt: "2020-01-01", status: "aktiv", angelegtAm: "2020-01-01T00:00:00.000Z", zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }] },
  ];
  m.einstellungen = {
    ...m.einstellungen,
    ...(standardAb ? { lohnFreigabeStandard: { ab: standardAb, eingefuehrtAm: "2026-12-15T09:00:00.000Z", von: "betreiber" } } : {}),
  };
  return m;
}

describe("PROD-29 ID 82: en/pl/tr Katalog-Parität (inkl. 2027 & Schaltjahr 2028) und Option-A / ungeprueft UI-Hinweis", () => {
  it("sprachenStrukturPruefen bestätigt 0 Schlüssel-/Platzhalter-/HTML-/IBAN-Fehler über 2026, 2027 und 2028 bei Option-A-Prüfstand", () => {
    expect(UEBERSETZUNG_PRUEFSTAND.geprueft).toBe(true);
    expect(UEBERSETZUNG_PRUEFSTAND.muttersprachlichFreigegeben).toBe(false);
    expect(UEBERSETZUNG_PRUEFSTAND.hinweis).toBe(UEBERSETZUNG_FREIGABE_HINWEIS);
    for (const jahr of [2026, 2027, 2028]) {
      const r = sprachenStrukturPruefen(NACHRICHTEN_VORLAGEN, { jahr });
      expect(r.ok, String(jahr)).toBe(true);
      expect(r.fehler, String(jahr)).toEqual([]);
      expect(r.geprueft, String(jahr)).toBe(false);
      expect(r.muttersprachlichFreigegeben, String(jahr)).toBe(false);
    }
  });

  it("WerkstattEntwurf zeigt Option-A-Freigabehinweis für vorformuliert (geprueft: true) und fail-closed ungeprueft für modell/geprueft: false/fehlend", () => {
    for (const sprache of NACHRICHTEN_SPRACHEN.filter((s) => s !== "de")) {
      const ui = FREMDSPRACHEN_HINWEISE[sprache];
      expect(Object.keys(ui).sort()).toEqual(["entwurfLabel", "hinweis", "label", "modellHinweis"]);
      const htmlOptionA = renderToStaticMarkup(h(WerkstattEntwurf, {
        rolle: "leitung",
        ergebnis: {
          status: "ok",
          sprache,
          vorlage: { id: "planaenderung", titel: "Planänderung" },
          entwurf: { betreff: "Betreff", text: "Text." },
          empfaenger: [],
          uebersetzung: { status: "vorformuliert", geprueft: true, muttersprachlichFreigegeben: false, hinweis: UEBERSETZUNG_FREIGABE_HINWEIS },
        },
      }));
      expect(htmlOptionA).toContain('data-uebersetzung-geprueft="true"');
      expect(htmlOptionA).toContain('data-muttersprachlich-freigegeben="false"');
      expect(htmlOptionA).not.toContain(ui.entwurfLabel);
      expect(htmlOptionA).toContain(UEBERSETZUNG_FREIGABE_HINWEIS);
      for (const variante of [
        { uebersetzung: { status: "vorformuliert", geprueft: false, hinweis: "Vorformuliert" }, erwarteterHinweis: ui.hinweis },
        {
          vorlage: { id: "freitext", titel: "Hinweis der Planung" },
          modell: { status: "fertig", kennzeichnung: { kiGestuetzt: true, entwurf: true, geprueft: false } },
          uebersetzung: { status: "modell", geprueft: false, hinweis: "Modell" },
          erwarteterHinweis: ui.modellHinweis,
        },
        { uebersetzung: undefined, erwarteterHinweis: ui.hinweis },
      ]) {
        const html = renderToStaticMarkup(h(WerkstattEntwurf, {
          rolle: "leitung",
          ergebnis: {
            status: "ok",
            sprache,
            vorlage: variante.vorlage || { id: "planaenderung", titel: "Planänderung" },
            entwurf: { betreff: "Betreff", text: "Text." },
            empfaenger: [],
            ...(variante.modell ? { modell: variante.modell } : {}),
            ...(variante.uebersetzung ? { uebersetzung: variante.uebersetzung } : {}),
          },
        }));
        expect(html).toContain('data-uebersetzung-geprueft="false"');
        expect(html).toContain('data-muttersprachlich-freigegeben="false"');
        expect(html).toContain(ui.entwurfLabel);
        expect(html).toContain(variante.erwarteterHinweis);
      }
    }
  });
});

describe("PROD-29 PB-33: § 13 JArbSchG harte 12-h-Sperre (E7.2) unabhängig vom Alt-Schalter", () => {
  it("erzwingt 12 h als harte Sperre für Jugendliche (< 18) unabhängig von CENTRIC_JARBSCHG13_HINWEIS; Erwachsene bleiben bei 11 h", () => {
    expect(JUGEND_FREIZEIT_STUNDEN).toBe(12);
    expect(jugendfreizeitAn({})).toBe(false);

    const m = testMandant("m-pb33", null);
    m.einstellungen = { ...m.einstellungen, ruhezeit: 11 };
    m.personen.push({
      id: "p-jug",
      vorname: "Jule",
      nachname: "Jugend",
      rolle: "mitarbeiter",
      bereich: "e1",
      geburtsdatum: "2010-05-01",
      eintritt: "2026-01-01",
      status: "aktiv",
      zugehoerigkeit: [{ ab: "2026-01-01", einheitId: "e1" }],
    });
    m.dienstarten = [
      { id: "S1", name: "Spät", kurz: "S1", start: "10:00", ende: "18:30", pause: 30 },
      { id: "F1", name: "Früh", kurz: "F1", start: "06:00", ende: "14:00", pause: 30 },
    ];
    m.abweichungen = { "p-jug|2027-02-02": "S1", "p-jug|2027-02-03": "F1" }; // 11.5 h Freizeit

    delete process.env.CENTRIC_JARBSCHG13_HINWEIS;
    const h13Aus = pruefen(structuredClone(m), "2027-02-01", "2027-02-07").filter((b) => String(b.ref || "").includes("jarbschg13"));
    expect(h13Aus).toHaveLength(1);
    expect(h13Aus[0]).toMatchObject({ art: "ruhezeit", schwere: "danger", ref: "p-jug|jarbschg13" });

    process.env.CENTRIC_JARBSCHG13_HINWEIS = "true";
    expect(jugendfreizeitAn()).toBe(true);
    const alleBefunde = pruefen(structuredClone(m), "2027-02-01", "2027-02-07");
    const h13 = alleBefunde.filter((b) => String(b.ref || "").includes("jarbschg13"));
    expect(h13, JSON.stringify(alleBefunde.filter((b) => b.personId === "p-jug"))).toHaveLength(1);
    expect(h13[0]).toMatchObject({ art: "ruhezeit", schwere: "danger", ref: "p-jug|jarbschg13" });
    expect(ruhezeitStufe(11.5, 11)).toBeNull();
    expect(schutzBefunde(m.personen.at(-1), m.dienstarten[1], "2027-02-03", m.einstellungen).some((b) => String(b.regel).includes("13"))).toBe(false);
  });
});

describe("PROD-29 ID 08.04: 2027-02 Stichtag, UTC vs Europe/Berlin (2027-01-31T23:30Z) & Fail-Closed Autorisierung", () => {
  it("2027-01-31T23:30Z (= 2027-02-01T00:30+01:00) zählt einheitlich als 2027-02-01 in isoTag, Karenz, Verfall, Austritt, UI & lohnStandardJetzt", () => {
    const mitternacht = new Date("2027-01-31T23:30:00.000Z");
    const berlinTag = "2027-02-01";

    expect(isoKalendertag("2027-01-31T23:30:00.000Z")).toBe(berlinTag);
    expect(isoTag("2027-01-31T23:30:00.000Z")).toBe(berlinTag);
    expect(isoTag("2026-02-30T10:00:00.000Z")).toBeNull();

    // 1. lohnStandardJetzt: 2027-01-31T23:30Z ist in Berlin bereits 2027-02
    const mStd = testMandant("m-tz-std", "2027-02");
    expect(lohnStandardJetzt(mStd)).toBe(false); // ohne CENTRIC_LOHN_FREIGABE_STANDARD_AB fail-closed
    process.env.CENTRIC_LOHN_FREIGABE_STANDARD_AB = "2027-02";
    expect(lohnStandardJetzt(mStd)).toBe(true);
    expect(lohnStandardFuer(mStd, "2027-01")).toBe(false);
    expect(lohnStandardFuer(mStd, "2027-02")).toBe(true);
    expect(lohnStandardJetzt(testMandant("m-tz-maerz", "2027-03"))).toBe(false);

    // 2. Karenz (14 Tage ab 2027-02-01 Berlin -> 2027-02-15, NICHT 2027-02-14 UTC)
    widerrufeSetzen(new Set(), "gen-tz-1");
    const m2Leit = testMandant("m-tz-2l", "2027-02");
    const ert2 = einzelrechtAendern(m2Leit, { personId: "p-pl", erteilen: true }, { personId: "p-lt1" }, mitternacht, berlinTag);
    expect(ert2.mandant.personen.find((p) => p.id === "p-pl").lohnfreigabe.am).toBe("2027-01-31T23:30:00.000Z");
    expect(einzelrechtStand(ert2.mandant, "p-pl", "2027-02-14")).toBe("karenz");
    expect(einzelrechtStand(ert2.mandant, "p-pl", "2027-02-15")).toBe("ok");

    // 3. Warte-Verfall (30 Tage ab 2027-02-01 Berlin -> 2027-03-03, NICHT 2027-03-02 UTC)
    const m1Leit = testMandant("m-tz-1l", "2027-02");
    m1Leit.personen = m1Leit.personen.filter((p) => p.id !== "p-lt2");
    const ert1 = einzelrechtAendern(m1Leit, { personId: "p-pl", erteilen: true }, { personId: "p-lt1" }, mitternacht, berlinTag);
    const pWart = ert1.mandant.personen.find((p) => p.id === "p-pl");
    expect(einzelrechtStand(ert1.mandant, "p-pl", "2027-03-02")).toBe("wartet");
    expect(wartendVerfallen(pWart, "2027-03-02")).toBe(false);
    expect(einzelrechtStand(ert1.mandant, "p-pl", "2027-03-03")).toBe("verfallen");
    expect(wartendVerfallen(pWart, "2027-03-03")).toBe(true);

    // 4. lohnfreigabeAusGespeichert: Austritt 2027-01-31 geleert am 2027-01-31T23:30Z (= 2027-02-01 Berlin) -> Recht entfällt
    const altMitAustritt = structuredClone(ert2.mandant);
    altMitAustritt.personen.find((p) => p.id === "p-pl").austritt = "2027-01-31";
    const neuOhneAustritt = structuredClone(altMitAustritt);
    delete neuOhneAustritt.personen.find((p) => p.id === "p-pl").austritt;
    const gesp = lohnfreigabeAusGespeichert(altMitAustritt, neuOhneAustritt, { am: "2027-01-31T23:30:00.000Z" });
    expect(gesp.personen.find((p) => p.id === "p-pl").lohnfreigabe).toBeUndefined();
    expect(gesp.lohnfreigabeVerlauf.at(-1)).toMatchObject({ aktion: "entfallen", grund: "austritt" });

    // 5. UI-Anzeige für Karenzende & seit-Datum nutzt ebenfalls Europe/Berlin
    process.env.CENTRIC_LOHN_FREIGABE_PERSON = "true";
    lohnSchalterSetzen({ freigabePerson: true });
    const htmlEditor = renderToStaticMarkup(h(LohnfreigabeRechtEditor, {
      m: ert2.mandant,
      sitz: { person: { id: "p-lt1", rolle: "leitung" } },
      akt: { lohnfreigabeRechtSetzen: async () => ({ ok: true }) },
      darf: true,
    }));
    expect(htmlEditor).toContain("wirksam ab 15.02.2027");
    expect(htmlEditor).not.toContain("14.02.2027");

    const htmlFreigaben = renderToStaticMarkup(h(LohnfreigabeFreigaben, {
      vorgabe: {
        vergaben: [{
          mandantId: "m-tz-1l",
          betrieb: "Test",
          kennung: pWart.lohnfreigabe.kennung,
          seit: pWart.lohnfreigabe.betreiberFreigabe.seit,
          stand: "wartet",
        }],
      },
    }));
    expect(htmlFreigaben).toContain("seit 2027-02-01");
    expect(htmlFreigaben).not.toContain("seit 2027-01-31");
  });

  it("verhindert jeden Bypass bei fehlendem Schalter oder SV-Rolle (subplaner) über HTTP und Kernlogik", async () => {
    const raum = "prod29-rbac";
    const m = testMandant("m-p29-rbac", "2027-02");
    // Injiziere manipulierte lohnfreigabe direkt im Bestand für Planer UND SV (subplaner)
    await widerrufbuchLaden();
    const gen = buchStand().generation;
    m.personen.find((p) => p.id === "p-pl").lohnfreigabe = {
      am: "2026-12-01T10:00:00.000Z",
      von: "p-lt1",
      rolle: "planer",
      kennung: `lf-${"a".repeat(24)}`,
      buch: gen,
    };
    m.personen.find((p) => p.id === "p-sv").lohnfreigabe = {
      am: "2026-12-01T10:00:00.000Z",
      von: "p-lt1",
      rolle: "subplaner",
      kennung: `lf-${"b".repeat(24)}`,
      buch: gen,
    };
    await schreibeRaum(raum, m);

    const kLeit = await zugangMitFaktor(raum, m.id, "p-lt1", "leitung");
    const tLeit = await tokenErstellen(raum, m.id, { rolle: "leitung", person: "p-lt1", konto: kLeit });
    const kPlan = await zugangMitFaktor(raum, m.id, "p-pl", "planer");
    const tPlan = await tokenErstellen(raum, m.id, { rolle: "planer", person: "p-pl", konto: kPlan });
    const kSv = await zugangMitFaktor(raum, m.id, "p-sv", "subplaner");
    const tSv = await tokenErstellen(raum, m.id, { rolle: "subplaner", person: "p-sv", konto: kSv });

    // Ohne CENTRIC_LOHN_FREIGABE_PERSON (missing flag): alle Wege 404/403, selbst mit DB-Eintrag
    process.env.CENTRIC_LOHN_FREIGABE_STANDARD_AB = "2027-02";
    expect((await aufruf("/api/lohnfreigabe-recht", { methode: "POST", token: tLeit, rumpf: { personId: "p-pl", erteilen: false } })).status).toBe(404);
    expect((await aufruf("/api/lohnfreigabe-wartend", { token: tLeit })).status).toBe(404);
    expect((await aufruf("/api/monatsabschluss", { methode: "POST", token: tPlan, rumpf: { aktion: "lohnexport-freigeben", monat: "2027-02" } })).status).toBe(403);
    expect((await aufruf("/api/monatsabschluss", { methode: "POST", token: tPlan, rumpf: { aktion: "korrektur-freigeben", monat: "2027-02" } })).status).toBe(403);

    // Mit CENTRIC_LOHN_FREIGABE_PERSON = "true": SV-Rolle bleibt vollständig gesperrt & Stichtag 2027-01 vs 2027-02 gilt strikt
    process.env.CENTRIC_LOHN_FREIGABE_PERSON = "true";
    expect(lohnSchalterFuer("subplaner", m)).toBeNull();
    expect(einzelrechtStand(m, "p-sv", "2027-02-01")).toBe("fehlt");
    expect(einzelrechtAendern(m, { personId: "p-sv", erteilen: true }, { personId: "p-lt1" }, new Date("2027-01-31T23:30:00.000Z"), "2027-02-01").code).toBe("EINZELRECHT_ZIEL");
    expect((await aufruf("/api/lohnfreigabe-recht", { methode: "POST", token: tSv, rumpf: { personId: "p-pl", erteilen: true } })).status).toBe(403);
    expect((await aufruf("/api/monatsabschluss", { methode: "POST", token: tSv, rumpf: { aktion: "lohnexport-freigeben", monat: "2027-02" } })).status).toBe(403);
    expect((await aufruf("/api/monatsabschluss", { methode: "POST", token: tSv, rumpf: { aktion: "korrektur-freigeben", monat: "2027-02" } })).status).toBe(403);
    expect((await aufruf("/api/monatsabschluss", { methode: "POST", token: tSv, rumpf: { aktion: "lohnexport", monat: "2027-02" } })).status).toBe(403);

    // Vor Stichtag 2027-02 (Monat 2027-01): zweite Freigabe ist dort nicht eingeführt -> 400
    const vorStichtag = await aufruf("/api/monatsabschluss", {
      methode: "POST",
      token: tPlan,
      rumpf: { aktion: "lohnexport-freigeben", monat: "2027-01" },
    });
    expect(vorStichtag.status).toBe(400);
  });
});
