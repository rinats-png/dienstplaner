/* ==========================================================================
   P36-W01 — Read-only Live-Demo 25.02 (demoKrankmeldungAngleichen)

   Prüft, dass ältere persistierte Demo-Räume ohne `krankmeldungen` bei
   `GET /api/bestand` rein lesend (ohne Mutation von `mit.bestand` und ohne
   Schreiben in den Speicher) genau einen deterministischen, offenen
   synthetischen Fall (25.02) ohne Anmerkung/Diagnose erhalten:
     1. Unit-Prüfungen für `demoKrankmeldungAngleichen`:
        - Ungültige Eingaben bleiben unverändert.
        - `demobestand()` liefert je Betrieb deterministisch 1 `eingegangen`-
          Fall mit geplanter Schicht, gültiger Person (kein Springer, kein
          §-34a-Testfall), ohne `notiz`, ohne Mutation der Quelle.
        - Vorhandene `krankmeldungen` (z. B. `demo-klinik`) bleiben unangetastet.
        - Tages-Scan (`offset 1..6`) greift, wenn Tag 0 keine Schicht hat;
          ohne Schicht in 7 Tagen bleibt der Betrieb unverändert.
     2. HTTP-Integration über `GET /api/bestand` (`server/funktionen/daten.mjs`):
        - Nicht-Demo-Sitzung (`demo: false`) im Raum `demo-schau` erhält NIE
          synthetische `krankmeldungen` oder `klaerung`.
        - Sitzung mit `demo: true` auf Raum außerhalb `demo-*` erhält NIE
          synthetische `krankmeldungen` oder `klaerung` (`POST /api/demo` 403,
          `GET /api/bestand` unverändert).
        - Persistierter `demo-schau` liefert für `leitung` und `planer` genau
          1 offenen Fall + nicht-leere `klaerung`, für `mitarbeiter` und
          `betriebsrat` keine `klaerung`; die gespeicherte JSON-Datei auf Platte
          bleibt nach allen `GET /api/bestand`-Aufrufen byte-identisch.
        - `demo-klinik` mit bestehendem Fall bleibt unverändert.
        - `KrankmeldungenOffen` rendert mit der `GET /api/bestand`-Antwort
          sichtbar („Krankmeldungen in Bearbeitung“, „Besetzung klärungsbedürftig“,
          „Ersatz vorbereiten“).
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import { mkdtemp, readdir, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";

import { demobestand, personTag } from "../src/lib/fachlogik.js";
import { addDays } from "../server/lib/regelwerk.mjs";
import { KRANK_STATUS, diagnoseHinweis, fallOffen } from "../server/lib/krankmeldung.mjs";
import {
  DEMO_34A_TESTFALL_PRAEFIX,
  KLAERUNG_HINWEIS,
  demoKrankmeldungAngleichen,
} from "../server/lib/klaerung.mjs";
import {
  DEMO_KLINIK_ID,
  DEMO_KLINIK_RAUM,
  DEMO_KLINIK_STICHTAG,
  demoKlinikBestand,
} from "../server/lib/demo-klinik.mjs";
import { KrankmeldungenOffen } from "../src/ansichten/krankmeldungen-offen.jsx";

const WIRT = "127.0.0.1:3000";
const AKT = new Proxy({}, { get: () => () => undefined });
const STICHTAG = DEMO_KLINIK_STICHTAG;

async function demoSchauDateien(wurzel) {
  const aus = new Map();
  const lauf = async (dir) => {
    for (const eintrag of await readdir(dir, { withFileTypes: true })) {
      const voll = path.join(dir, eintrag.name);
      if (eintrag.isDirectory()) {
        await lauf(voll);
      } else if (voll.includes("demo-schau")) {
        aus.set(path.relative(wurzel, voll), await readFile(voll, "utf8"));
      }
    }
  };
  await lauf(wurzel);
  return aus;
}

describe("P36-W01 (1): demoKrankmeldungAngleichen — rein & deterministisch", () => {
  beforeAll(() => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date(`${STICHTAG}T10:00:00.000Z`));
  });
  afterAll(() => {
    vi.useRealTimers();
  });

  it("lässt ungültige Eingaben und ungültige Stichtage unverändert", () => {
    const basis = demobestand();
    expect(demoKrankmeldungAngleichen(null, STICHTAG)).toBeNull();
    expect(demoKrankmeldungAngleichen({}, STICHTAG)).toEqual({});
    expect(demoKrankmeldungAngleichen(basis, "2026-02-30")).toBe(basis);
    expect(demoKrankmeldungAngleichen(basis, "kein-datum")).toBe(basis);
  });

  it("ergänzt in demobestand() ohne Mutation je Betrieb genau 1 offenen Fall ohne Notiz", () => {
    const roh = demobestand();
    const vorher = JSON.stringify(roh);
    const ist34a = (x) => String(x.notiz || "").startsWith(DEMO_34A_TESTFALL_PRAEFIX);
    const out1 = demoKrankmeldungAngleichen(roh, STICHTAG, ist34a);
    const out2 = demoKrankmeldungAngleichen(roh, STICHTAG, ist34a);

    expect(JSON.stringify(roh)).toBe(vorher);
    expect(out1).toEqual(out2);
    expect(out1).not.toBe(roh);

    for (const m of out1.mandanten) {
      expect(m.krankmeldungen).toHaveLength(1);
      const fall = m.krankmeldungen[0];
      expect(Object.keys(fall).sort()).toEqual(["bis", "id", "personId", "status", "verlauf", "von"]);
      expect(fall.id).toBe(`km-demo-${m.id}`);
      expect(fall.status).toBe(KRANK_STATUS.EINGEGANGEN);
      expect(fallOffen(fall)).toBe(true);
      expect(fall.notiz).toBeUndefined();
      expect(diagnoseHinweis(fall.notiz)).toBeNull();
      expect(fall.verlauf).toEqual([{
        schritt: "eingegangen",
        von: fall.personId,
        rolle: "mitarbeiter",
        zeit: `${fall.von}T07:00:00.000Z`,
      }]);
      const p = m.personen.find((x) => x.id === fall.personId);
      expect(p).toBeTruthy();
      expect(p.rolle).toBe("mitarbeiter");
      expect(p.springer).toBeFalsy();
      expect(p.imSchichtdienst).not.toBe(false);
      expect(String(p.notiz || "").startsWith(DEMO_34A_TESTFALL_PRAEFIX)).toBe(false);
      const pt = personTag(m, p, fall.von);
      expect(pt.abwesenheit).toBeFalsy();
      expect(pt.dienstId).toBeTruthy();
    }
  });

  it("lässt Betriebe mit vorhandenen krankmeldungen (z. B. demo-klinik) unverändert", () => {
    const klinik = demoKlinikBestand();
    const vorher = JSON.stringify(klinik);
    const ergebnis = demoKrankmeldungAngleichen(klinik, STICHTAG);
    expect(ergebnis).toBe(klinik);
    expect(JSON.stringify(ergebnis)).toBe(vorher);
    expect(ergebnis.mandanten[0].krankmeldungen[0].id).toBe("km-demo-klinik-01");
  });

  it("nutzt Tages-Scan (offset 1..6), wenn Tag 0 keine Schicht hat, und gibt unverändert zurück ohne Schicht", () => {
    const tag2 = addDays(STICHTAG, 2);
    const mFallback = {
      id: "m-fallback",
      anker: STICHTAG,
      zyklus: { wochen: 1, tage: ["-", "-", "-", "-", "-", "-", "-"], vorlage: null },
      dienstarten: [{ id: "F", name: "Früh", kurz: "F", start: "06:00", ende: "14:00", pause: 30 }],
      personen: [
        { id: "p-34a", rolle: "mitarbeiter", springer: false, imSchichtdienst: true, notiz: `${DEMO_34A_TESTFALL_PRAEFIX} Test` },
        { id: "p-sp", rolle: "mitarbeiter", springer: true, imSchichtdienst: true, notiz: "" },
        { id: "p-ok", rolle: "mitarbeiter", springer: false, imSchichtdienst: true, notiz: "" },
      ],
      abwesenheiten: [{ id: "a0", personId: "p-ok", art: "urlaub", von: STICHTAG, bis: STICHTAG }],
      abweichungen: {
        [`p-34a|${STICHTAG}`]: "F",
        [`p-sp|${STICHTAG}`]: "F",
        [`p-ok|${STICHTAG}`]: "F",
        [`p-ok|${tag2}`]: "F",
      },
    };
    const mitFallback = demoKrankmeldungAngleichen({ mandanten: [mFallback] }, STICHTAG, (x) => String(x.notiz || "").startsWith(DEMO_34A_TESTFALL_PRAEFIX));
    expect(mitFallback.mandanten[0].krankmeldungen).toEqual([{
      id: "km-demo-m-fallback",
      personId: "p-ok",
      von: tag2,
      bis: tag2,
      status: "eingegangen",
      verlauf: [{ schritt: "eingegangen", von: "p-ok", rolle: "mitarbeiter", zeit: `${tag2}T07:00:00.000Z` }],
    }]);

    const ohneSchicht = {
      mandanten: [{
        ...mFallback,
        id: "m-leer",
        abweichungen: {},
      }],
    };
    expect(demoKrankmeldungAngleichen(ohneSchicht, STICHTAG)).toBe(ohneSchicht);
  });
});

describe("P36-W01 (2): GET /api/bestand — Read-only-Gating, Rollen und KrankmeldungenOffen", () => {
  let wurzel, laden, daten, B, kontoSchreiben, ablageSchluessel;
  let demoSchauBasis, erwarteterFall;
  let nr = 0;
  const alt = {};

  const anfrage = async (pfad, { methode = "POST", rumpf, token } = {}) => {
    nr += 1;
    const res = await daten(new Request(`http://${WIRT}${pfad}`, {
      method: methode,
      headers: {
        host: WIRT,
        origin: `http://${WIRT}`,
        "x-forwarded-for": `10.36.1.${nr}`,
        "content-type": "application/json",
        ...(token ? { authorization: `Bearer ${token}` } : {}),
      },
      ...(methode === "GET" || !rumpf ? {} : { body: JSON.stringify(rumpf) }),
    }), {});
    return { status: res.status, ...(await res.json().catch(() => ({}))) };
  };

  beforeAll(async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date(`${STICHTAG}T10:00:00.000Z`));
    wurzel = await mkdtemp(path.join(tmpdir(), "centric-p36-w01-"));
    for (const k of ["CENTRIC_DATEN", "CENTRIC_ABLAGE", "CENTRIC_PFEFFER", "CENTRIC_DEMO"]) alt[k] = process.env[k];
    Object.assign(process.env, {
      CENTRIC_DATEN: wurzel,
      CENTRIC_ABLAGE: "dateien",
      CENTRIC_PFEFFER: "pfeffer-nur-zum-pruefen-0123456789",
      CENTRIC_DEMO: "true",
    });

    const { getStore } = await import("../server/lib/ablage.mjs");
    laden = () => getStore({ name: "centric", consistency: "strong" });
    daten = (await import("../server/funktionen/daten.mjs")).default;
    B = await import("../server/lib/bestand.mjs");
    ({ kontoSchreiben } = await import("../server/lib/konten.mjs"));
    ({ ablageSchluessel } = await import("../server/lib/codes.mjs"));

    demoSchauBasis = demobestand();
    expect(demoSchauBasis.mandanten[0].krankmeldungen).toBeUndefined();
    erwarteterFall = demoKrankmeldungAngleichen(demoSchauBasis, STICHTAG, (x) => String(x.notiz || "").startsWith(DEMO_34A_TESTFALL_PRAEFIX)).mandanten[0].krankmeldungen[0];
    expect(erwarteterFall).toBeTruthy();

    await B.bestandSchreiben(laden(), "demo-schau", demoSchauBasis, { durch: "Setup" });
    await B.bestandSchreiben(laden(), "echt-raum", demoSchauBasis, { durch: "Setup" });
    await B.bestandSchreiben(laden(), DEMO_KLINIK_RAUM, demoKlinikBestand(), { durch: "Setup" });

    const m0 = demoSchauBasis.mandanten[0];
    const lt = m0.personen.find((p) => p.rolle === "leitung");
    const pl = m0.personen.find((p) => p.rolle === "planer");
    const br = m0.personen.find((p) => p.rolle === "betriebsrat");
    const maId = erwarteterFall.personId;

    await kontoSchreiben(laden(), "p36w01-demo-lt", {
      id: "demo-schau-lt", demo: true, name: "Demo Leitung", bestand: "demo-schau",
      rolle: "leitung", person: lt.id, betrieb: 0, mandantId: m0.id,
      angelegt: `${STICHTAG}T08:00:00.000Z`,
    });
    await kontoSchreiben(laden(), "p36w01-demo-pl", {
      id: "demo-schau-pl", demo: true, name: "Demo Planung", bestand: "demo-schau",
      rolle: "planer", person: pl.id, betrieb: 0, mandantId: m0.id,
      angelegt: `${STICHTAG}T08:00:00.000Z`,
    });
    await kontoSchreiben(laden(), "p36w01-demo-ma", {
      id: "demo-schau-ma", demo: true, name: "Demo Mitarbeit", bestand: "demo-schau",
      rolle: "mitarbeiter", person: maId, betrieb: 0, mandantId: m0.id,
      angelegt: `${STICHTAG}T08:00:00.000Z`,
    });
    await kontoSchreiben(laden(), "p36w01-demo-br", {
      id: "demo-schau-br", demo: true, name: "Demo Betriebsrat", bestand: "demo-schau",
      rolle: "betriebsrat", person: br.id, betrieb: 0, mandantId: m0.id,
      angelegt: `${STICHTAG}T08:00:00.000Z`,
    });
    await kontoSchreiben(laden(), ablageSchluessel("P36W-NOND-0001"), {
      name: "Normal Leitung", bestand: "demo-schau", demo: false,
      rolle: "leitung", person: lt.id, betrieb: 0, mandantId: m0.id,
      angelegt: `${STICHTAG}T08:00:00.000Z`,
    });
    await kontoSchreiben(laden(), ablageSchluessel("P36W-ECHT-0002"), {
      id: "demo-echt-verboten", demo: true, name: "Demo Auf Echt", bestand: "echt-raum",
      rolle: "leitung", person: lt.id, betrieb: 0, mandantId: m0.id,
      angelegt: `${STICHTAG}T08:00:00.000Z`,
    });

    const klinikLt = demoKlinikBestand().mandanten[0].personen.find((p) => p.id === "pk-lt-01");
    await kontoSchreiben(laden(), "p36w01-klinik-lt", {
      id: "demo-klinik-lt", demo: true, name: "Demo Klinik Leitung", bestand: DEMO_KLINIK_RAUM,
      rolle: "leitung", person: klinikLt.id, betrieb: 0, mandantId: DEMO_KLINIK_ID,
      angelegt: `${STICHTAG}T08:00:00.000Z`,
    });
  }, 120000);

  afterAll(async () => {
    vi.useRealTimers();
    for (const [k, v] of Object.entries(alt)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
    await rm(wurzel, { recursive: true, force: true });
  });

  it("Nicht-Demo-Sitzung und Raum außerhalb demo-* erhalten NIE synthetische Fälle", async () => {
    const nondemoLogin = await anfrage("/api/anmelden", { rumpf: { zugangscode: "P36W-NOND-0001" } });
    expect(nondemoLogin.status).toBe(200);
    const nondemoRes = await anfrage("/api/bestand", { methode: "GET", token: nondemoLogin.token });
    expect(nondemoRes.status).toBe(200);
    expect(nondemoRes.demo).toBe(false);
    expect(nondemoRes.bestand.mandanten[0].krankmeldungen).toBeUndefined();
    expect(nondemoRes.bestand.mandanten[0].klaerung).toEqual([]);

    const demoAufEcht = await anfrage("/api/demo", { rumpf: { id: "demo-echt-verboten" } });
    expect(demoAufEcht.status).toBe(403);

    const echtLogin = await anfrage("/api/anmelden", { rumpf: { zugangscode: "P36W-ECHT-0002" } });
    expect(echtLogin.status).toBe(200);
    const echtRes = await anfrage("/api/bestand", { methode: "GET", token: echtLogin.token });
    expect(echtRes.status).toBe(200);
    expect(echtRes.demo).toBe(true);
    expect(echtRes.bestand.mandanten[0].krankmeldungen).toBeUndefined();
    expect(echtRes.bestand.mandanten[0].klaerung).toEqual([]);
  }, 120000);

  it("demo-schau: rollengerechte Antwort, byte-identischer Speicher und sichtbares KrankmeldungenOffen", async () => {
    const dateienVorher = await demoSchauDateien(wurzel);
    expect(dateienVorher.size).toBeGreaterThanOrEqual(1);
    const storeVorher = JSON.stringify((await B.bestandLesen(laden(), "demo-schau")).bestand);

    const ltSitz = await anfrage("/api/demo", { rumpf: { id: "demo-schau-lt" } });
    const plSitz = await anfrage("/api/demo", { rumpf: { id: "demo-schau-pl" } });
    const maSitz = await anfrage("/api/demo", { rumpf: { id: "demo-schau-ma" } });
    const brSitz = await anfrage("/api/demo", { rumpf: { id: "demo-schau-br" } });

    const ltRes = await anfrage("/api/bestand", { methode: "GET", token: ltSitz.token });
    const plRes = await anfrage("/api/bestand", { methode: "GET", token: plSitz.token });
    const maRes = await anfrage("/api/bestand", { methode: "GET", token: maSitz.token });
    const brRes = await anfrage("/api/bestand", { methode: "GET", token: brSitz.token });

    expect(ltRes.status).toBe(200);
    expect(plRes.status).toBe(200);
    expect(maRes.status).toBe(200);
    expect(brRes.status).toBe(200);

    for (const res of [ltRes, plRes]) {
      const m = res.bestand.mandanten[0];
      expect(m.krankmeldungen).toEqual([erwarteterFall]);
      expect(m.krankmeldungen[0].notiz).toBeUndefined();
      expect(Array.isArray(m.klaerung)).toBe(true);
      expect(m.klaerung.length).toBeGreaterThanOrEqual(1);
      expect(m.klaerung[0].fallId).toBe(erwarteterFall.id);
      expect(m.klaerung[0].personId).toBe(erwarteterFall.personId);
      expect(m.klaerung[0].hinweis).toBe(KLAERUNG_HINWEIS);
    }

    expect(maRes.bestand.mandanten[0].klaerung).toBeUndefined();
    expect(brRes.bestand.mandanten[0].klaerung).toBeUndefined();

    const dateienNachher = await demoSchauDateien(wurzel);
    expect([...dateienNachher.entries()]).toEqual([...dateienVorher.entries()]);
    const storeNachher = JSON.stringify((await B.bestandLesen(laden(), "demo-schau")).bestand);
    expect(storeNachher).toBe(storeVorher);
    expect(JSON.parse(storeNachher).mandanten[0].krankmeldungen).toBeUndefined();

    const mLt = ltRes.bestand.mandanten[0];
    const ltPerson = mLt.personen.find((p) => p.rolle === "leitung");
    const html = renderToStaticMarkup(h(KrankmeldungenOffen, {
      sitz: { rolle: "leitung", mandant: mLt, person: ltPerson },
      akt: AKT,
    }));
    expect(html).toContain("Krankmeldungen in Bearbeitung");
    expect(html).toContain(KLAERUNG_HINWEIS);
    expect(html).toContain("Ersatz vorbereiten");
  }, 120000);

  it("demo-klinik: bereits vorhandener Fall bleibt unverändert", async () => {
    const sitz = await anfrage("/api/demo", { rumpf: { id: "demo-klinik-lt" } });
    expect(sitz.status).toBe(200);
    const res = await anfrage("/api/bestand", { methode: "GET", token: sitz.token });
    expect(res.status).toBe(200);
    const m = res.bestand.mandanten[0];
    expect(m.krankmeldungen).toHaveLength(1);
    expect(m.krankmeldungen[0].id).toBe("km-demo-klinik-01");
    expect(m.krankmeldungen[0].personId).toBe("pk-bk-01");
    expect(m.klaerung).toEqual([{
      fallId: "km-demo-klinik-01",
      personId: "pk-bk-01",
      datum: STICHTAG,
      dienstId: "F",
      hinweis: KLAERUNG_HINWEIS,
    }]);
  }, 120000);
});
