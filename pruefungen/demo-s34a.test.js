/* § 34a GewO in der Demo (Betreiberentscheidung 12.12.2026, Abschnitt 7): Die Demo prüft wie jeder neue Betrieb, mit
   erfundenen Nachweisen und zwei erklärten Testfällen. Es gibt keine Ausnahme, die auf einen echten Betrieb übergehen
   könnte — weder über die Vorlage „demo" noch über übernommenen Inhalt oder das Betreiber-Speichern. Wegwerfablage. */
import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import path from "node:path";
import { demoAnlage, DEMO_34A_TESTFALL } from "../src/lib/fachlogik.js";
import { zusammenfuehren } from "../server/lib/rechte.mjs";
import { betriebWiederherstellen } from "../server/lib/sicherungen.mjs";
import { Bewachung34a } from "../src/ansichten/s34a.jsx";
import { s34aBestand } from "../server/lib/s34a-bestand.mjs";
import { betriebstag } from "../server/lib/betriebszeit.mjs";
import { addDays } from "../server/lib/regelwerk.mjs";

const WIRT = "127.0.0.1:3000";
const kopie = (x) => JSON.parse(JSON.stringify(x));
const testfaelle = (m) => m.personen.filter((p) => String(p.notiz).startsWith(DEMO_34A_TESTFALL));
/** Demoinhalt ohne jede § 34a-Angabe (wie vor der Entscheidung) oder mit gefälschter Ausschaltung. */
const ohneAngabe = (s34a) => {
  const b = kopie(demoAnlage());
  const { s34a: _weg, ...e } = b.mandanten[0].einstellungen;
  b.mandanten[0].einstellungen = s34a ? { ...e, s34a } : e;
  return b;
};
/* Feste Uhr (nur Date), damit Wochen- und Monatsgrenzen das Ergebnis nicht kippen. */
beforeAll(() => { vi.useFakeTimers({ toFake: ["Date"] }); vi.setSystemTime(new Date("2026-12-09T10:00:00Z")); });
afterAll(() => { vi.useRealTimers(); });

const aktiv = (m) => expect(m.einstellungen.s34a).toEqual({ aktiv: true, seit: betriebstag(), von: "anlage" });

describe("Demobestand", () => {
  it("prüft verbindlich; alle haben Nachweise bis auf die erklärten Testfälle", () => {
    const m = demoAnlage().mandanten[0];
    expect(m.einstellungen.s34a.aktiv).toBe(true);
    const [ohne, nurUnterrichtung] = testfaelle(m);
    expect(testfaelle(m)).toHaveLength(2);
    const b = s34aBestand(m, betriebstag());
    expect(b.offeneDienstarten).toEqual([]);
    expect(b.personen.map((p) => p.personId)).toEqual([ohne.id]);
    expect(nurUnterrichtung.notiz).toContain("nur Unterrichtung");
    expect(m.dienstarten.map((d) => d.s34a)).toEqual(expect.arrayContaining(["keine", "bewachung", "sachkunde"]));
  });
  it("die Karte „§ 34a“ erklärt die Testfälle mit Namen", () => {
    const m = demoAnlage().mandanten[0];
    const person = m.personen.find((p) => p.rolle === "leitung");
    const html = renderToStaticMarkup(createElement(Bewachung34a, { sitz: { mandant: m, person, rolle: "leitung" }, akt: {} }));
    expect(html).toContain("verbindliche Prüfung aktiv");
    expect(html).toContain("Zum Ausprobieren (erfundene Testdaten)");
    for (const p of testfaelle(m)) expect(html).toContain(`${p.vorname} ${p.nachname}`);
  });
});

describe("Demo auf dem Server", () => {
  let wurzel, laden, daten, B, betreiber;
  let nr = 0;
  const anfrage = async (pfad, { methode = "POST", rumpf, token } = {}) => {
    nr += 1;
    const a = await daten(new Request(`http://${WIRT}${pfad}`, { method: methode, headers: { host: WIRT, origin: `http://${WIRT}`,
      "x-forwarded-for": `10.35.0.${nr}`, "content-type": "application/json", ...(token ? { authorization: `Bearer ${token}` } : {}) },
    ...(rumpf ? { body: JSON.stringify(rumpf) } : {}) }), {});
    return { status: a.status, ...(await a.json().catch(() => ({}))) };
  };
  const anlegen = async (rumpf) => {
    const a = await anfrage("/api/bestand-anlegen", { rumpf, token: betreiber });
    expect(a.status, JSON.stringify(a)).toBe(200);
    return (await B.bestandLesen(laden(), rumpf.bestand)).bestand.mandanten;
  };
  const alt = {};
  beforeAll(async () => {
    wurzel = await mkdtemp(path.join(tmpdir(), "centric-demo34-"));
    for (const k of ["CENTRIC_DATEN", "CENTRIC_ABLAGE", "CENTRIC_PFEFFER", "CENTRIC_DEMO"]) alt[k] = process.env[k];
    Object.assign(process.env, { CENTRIC_DATEN: wurzel, CENTRIC_ABLAGE: "dateien",
      CENTRIC_PFEFFER: "pfeffer-nur-zum-pruefen-0123456789", CENTRIC_DEMO: "true" });
    const { getStore } = await import("../server/lib/ablage.mjs");
    laden = () => getStore({ name: "centric", consistency: "strong" });
    daten = (await import("../server/funktionen/daten.mjs")).default;
    B = await import("../server/lib/bestand.mjs");
    const { kontoSchreiben } = await import("../server/lib/konten.mjs");
    const { ablageSchluessel } = await import("../server/lib/codes.mjs");
    const code = "DEM3-AAAA-0001";
    await kontoSchreiben(laden(), ablageSchluessel(code), { name: "betr", bestand: "dem34-betreiber", rolle: "betreiber",
      person: null, betrieb: 0, angelegt: "2026-01-01T00:00:00.000Z" });
    betreiber = (await anfrage("/api/anmelden", { rumpf: { zugangscode: code } })).token;
    expect(betreiber).toBeTruthy();
  }, 120000);
  afterAll(async () => {
    for (const [k, v] of Object.entries(alt)) if (v === undefined) delete process.env[k]; else process.env[k] = v;
    await rm(wurzel, { recursive: true, force: true });
  });

  it("Demozugang: Umsehen und Verwaltungsdienst frei, Bewachung ohne Nachweis abgewiesen", async () => {
    const liste = await anlegen({ bestand: "demo-s34a", vorlage: "demo", inhalt: demoAnlage() });
    aktiv(liste[0]);
    const m = liste[0];
    const [ohne, nurUnterrichtung] = testfaelle(m);
    const { kontoSchreiben } = await import("../server/lib/konten.mjs");
    await kontoSchreiben(laden(), "demo34-konto", { id: "demo34-lt", demo: true, name: "Demo", bestand: "demo-s34a", rolle: "leitung",
      person: m.personen.find((p) => p.rolle === "leitung").id, betrieb: 0, mandantId: m.id, angelegt: new Date().toISOString() });
    const { token } = await anfrage("/api/demo", { rumpf: { id: "demo34-lt" } });
    expect(token).toBeTruthy();
    const tag = addDays(betriebstag(), 40);
    const speichern = async (pid, dienst) => {
      const g = await anfrage("/api/bestand", { methode: "GET", token });
      const b = kopie(g.bestand);
      const i = b.mandanten.findIndex((x) => x.id === m.id);
      Object.assign(b.mandanten[i].abweichungen, { [`${pid}|${addDays(tag, -1)}`]: "-", [`${pid}|${tag}`]: dienst,
        [`${pid}|${addDays(tag, 1)}`]: "-" });
      const a = await anfrage("/api/bestand", { methode: "PUT", token, rumpf: { bestand: b, etag: g.etag, durch: "Demo" } });
      const nachher = (await B.bestandLesen(laden(), "demo-s34a")).bestand.mandanten[0].abweichungen[`${pid}|${tag}`];
      return { ...a, gespeichert: nachher === dienst };
    };
    for (const [pid, dienst, erlaubt] of [[ohne.id, "VW", true], [ohne.id, "F", false], [nurUnterrichtung.id, "F", true],
      [nurUnterrichtung.id, "CS", false]]) {
      const a = await speichern(pid, dienst);
      expect([a.gespeichert, a.status === 200], `${dienst} ${JSON.stringify(a).slice(0, 400)}`).toEqual([erlaubt, erlaubt]);
      if (!erlaubt) expect(JSON.stringify(a)).toContain("34a");
    }
  }, 120000);

  it("Umwandlung: Demoinhalt wird als echter Betrieb verbindlich geprüft — auch ohne oder mit gefälschter Angabe", async () => {
    aktiv((await anlegen({ bestand: "echt-vorlage", vorlage: "demo", inhalt: ohneAngabe() }))[0]);
    aktiv((await anlegen({ bestand: "echt-inhalt", inhalt: ohneAngabe({ aktiv: false, seit: "2099-01-01" }) }))[0]);
    aktiv((await anlegen({ bestand: "demo-ohne-angabe", vorlage: "demo", inhalt: ohneAngabe() }))[0]);
  }, 120000);

  it("Rücksicherung: eine Demosicherung schaltet die Prüfung eines echten Betriebs nicht ab", () => {
    const echt = { ...ohneAngabe({ aktiv: true, seit: "2026-12-01", von: "anlage" }).mandanten[0], id: "m-echt" };
    const sicherung = { ...kopie(echt), einstellungen: { ...echt.einstellungen, s34a: { aktiv: false } } };
    const person = echt.personen.find((p) => p.rolle === "leitung").id;
    const w = betriebWiederherstellen({ version: 9, stand: 1, mandanten: [echt] },
      { centric: "sicherung", fassung: 2, umfang: "betrieb", mandantId: "m-echt", mandant: sicherung },
      { rolle: "leitung", person, betrieb: 0, mandantId: "m-echt" }, { marke: "2026-10-01-08-00-00", datenschutz: "melden" });
    expect(w.verweigert, w.verweigert).toBeFalsy();
    expect(w.bestand.mandanten[0].einstellungen.s34a).toEqual(echt.einstellungen.s34a);
  });

  it("Kopie durch den Betreiber: ein aus der Demo übernommener Betrieb prüft verbindlich", () => {
    const kopiert = { ...ohneAngabe({ aktiv: false }).mandanten[0], id: "m-echt" };
    const r = zusammenfuehren({ version: 9, mandanten: [] }, { version: 9, mandanten: [kopiert] }, { rolle: "betreiber", person: null });
    expect(r.verweigert).toBeUndefined();
    aktiv(r.mandanten[0]);
  });
});
