/* ==========================================================================
   P33-W04 — Demo-Abdeckung (25.02, PB-36 & demo-klinik)

   Prüft bruchfrei ohne Änderung an DEMO_KENNUNGEN, startbestand() oder
   demobestand():
     1. demobestand() bleibt unverändert (ohne krankmeldungen; Vertrag aus
        p31-w12-abwesenheit-e16-readiness.test.js bleibt 100 % gewahrt).
     2. demoAnlage() enthält in den Demo-Betrieben eine rein synthetische
        offene Krankmeldung am Stichtag (mit echter Diensteinteilung, ohne
        Notiz/Diagnosedaten, nicht auf § 34a-Testfällen), die in
        KrankmeldungenOffen sichtbar ist und POST /api/bestand-anlegen
        inkl. Klärungsmarkierung überlebt.
     3. POST /api/bestand-anlegen verwirft einstellungen.branchenmodule
        weiterhin strikt für alle Vorlagen (G2/G6, modul-kern-nachtrag.test.js).
     4. demo-klinik trägt eine deterministische offene Krankmeldung am
        Stichtag (pk-bk-01, echter Frühdienst, ohne Notiz/Diagnose) und
        ist über GET /api/demos + POST /api/demo lauffähig, sobald Raum
        und Demo-Konto vorhanden sind — ohne DEMO_KENNUNGEN zu verändern.
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";

import {
  DEMO_KENNUNGEN,
  DEMO_34A_TESTFALL,
  demobestand,
  demoAnlage,
  personTag,
} from "../src/lib/fachlogik.js";
import {
  DEMO_KLINIK_ID,
  DEMO_KLINIK_RAUM,
  DEMO_KLINIK_STICHTAG,
  demoKlinikBestand,
  demoKlinikMandant,
} from "../server/lib/demo-klinik.mjs";
import { DEMO_KENNUNGEN as SERVER_DEMO_KENNUNGEN } from "../server/lib/erstbefuellung.mjs";
import { KRANK_STATUS, diagnoseHinweis, fallOffen } from "../server/lib/krankmeldung.mjs";
import { KLAERUNG_HINWEIS, klaerungsMarker } from "../server/lib/klaerung.mjs";
import { KrankmeldungenOffen } from "../src/ansichten/krankmeldungen-offen.jsx";
import { betriebstag } from "../server/lib/betriebszeit.mjs";

const WIRT = "127.0.0.1:3000";
const AKT = new Proxy({}, { get: () => () => undefined });
const STICHTAG = DEMO_KLINIK_STICHTAG;

describe("P33-W04 (1): demoAnlage() & demobestand() — 25.02 ohne Bruch bestehender Verträge", () => {
  beforeAll(() => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date(`${STICHTAG}T10:00:00.000Z`));
  });
  afterAll(() => { vi.useRealTimers(); });

  it("lässt DEMO_KENNUNGEN und demobestand() unverändert (keine krankmeldungen in demobestand())", () => {
    expect(DEMO_KENNUNGEN).toEqual(["m-nordwacht", "m-lindenhof", "m-steinbach"]);
    expect(SERVER_DEMO_KENNUNGEN).toEqual(DEMO_KENNUNGEN);
    const db = demobestand();
    expect(db.mandanten.map((m) => m.id)).toEqual(DEMO_KENNUNGEN);
    for (const m of db.mandanten) {
      expect(m.krankmeldungen).toBeUndefined();
      expect(m.einstellungen.branchenmodule).toBeUndefined();
    }
  });

  it.each(["2026-12-25", "2026-12-17", "2026-06-17"])(
    "demoAnlage() am %s: synthetische offene Krankmeldung mit echter Schicht, ohne Notiz/Diagnose",
    (tag) => {
      vi.setSystemTime(new Date(`${tag}T10:00:00.000Z`));
      const b = demoAnlage();
      expect(b.mandanten.map((m) => m.id)).toEqual(DEMO_KENNUNGEN);
      let gefunden = 0;
      for (const m of b.mandanten) {
        const faelle = m.krankmeldungen || [];
        if (!faelle.length) continue;
        gefunden += faelle.length;
        expect(faelle).toHaveLength(1);
        const f = faelle[0];
        expect(f.id).toBe(`km-demo-${m.id}`);
        expect(f.status).toBe(KRANK_STATUS.EINGEGANGEN);
        expect(fallOffen(f)).toBe(true);
        expect(f.von).toBe(tag);
        expect(f.bis).toBe(tag);
        expect(f.notiz).toBeUndefined();
        expect(diagnoseHinweis(f.notiz)).toBeNull();
        expect(f.verlauf).toEqual([{
          schritt: "eingegangen",
          von: f.personId,
          rolle: "mitarbeiter",
          zeit: `${tag}T07:00:00.000Z`,
        }]);
        const p = m.personen.find((x) => x.id === f.personId);
        expect(p).toBeTruthy();
        expect(p.rolle).toBe("mitarbeiter");
        expect(p.springer).toBe(false);
        expect(String(p.notiz || "")).not.toContain(DEMO_34A_TESTFALL);
        const pt = personTag(m, p, tag);
        expect(pt.abwesenheit).toBeFalsy();
        expect(pt.dienstId).toBeTruthy();
        /* RB-2: Offene Meldung legt keinen Eintrag in abwesenheiten an. */
        expect((m.abwesenheiten || []).some((a) => a.personId === f.personId && a.von <= tag && a.bis >= tag)).toBe(false);
      }
      expect(gefunden).toBeGreaterThanOrEqual(1);
    },
  );

  it("KrankmeldungenOffen rendert die offene Demo-Krankmeldung für Leitung, Planung, Bereichs-SV und meldende Person", () => {
    vi.setSystemTime(new Date(`${STICHTAG}T10:00:00.000Z`));
    const m = demoAnlage().mandanten.find((x) => Array.isArray(x.krankmeldungen) && x.krankmeldungen.length > 0);
    expect(m).toBeTruthy();
    const fall = m.krankmeldungen[0];
    const betroffene = m.personen.find((p) => p.id === fall.personId);
    const leitung = m.personen.find((p) => p.rolle === "leitung");
    const planer = m.personen.find((p) => p.rolle === "planer");
    const sv = m.personen.find((p) => p.rolle === "subplaner" && p.bereich === betroffene.bereich);
    const mitKlaerung = { ...m, klaerung: klaerungsMarker(m, m.krankmeldungen) };
    expect(mitKlaerung.klaerung.length).toBeGreaterThanOrEqual(1);

    const htmlLeitung = renderToStaticMarkup(h(KrankmeldungenOffen, {
      sitz: { rolle: "leitung", mandant: mitKlaerung, person: leitung }, akt: AKT,
    }));
    expect(htmlLeitung).toContain("Krankmeldungen in Bearbeitung");
    expect(htmlLeitung).toContain(`${betroffene.vorname} ${betroffene.nachname}`);
    expect(htmlLeitung).toContain("Eingegangen");
    expect(htmlLeitung).toContain("Endgültig bestätigen");
    expect(htmlLeitung).toContain("Ablehnen");
    expect(htmlLeitung).toContain(KLAERUNG_HINWEIS);

    const htmlPlaner = renderToStaticMarkup(h(KrankmeldungenOffen, {
      sitz: { rolle: "planer", mandant: mitKlaerung, person: planer }, akt: AKT,
    }));
    expect(htmlPlaner).toContain("Endgültig bestätigen");

    if (sv) {
      const htmlSv = renderToStaticMarkup(h(KrankmeldungenOffen, {
        sitz: { rolle: "subplaner", mandant: mitKlaerung, person: sv }, akt: AKT,
      }));
      expect(htmlSv).toContain("Vorläufig bestätigen");
    }

    const htmlMa = renderToStaticMarkup(h(KrankmeldungenOffen, {
      sitz: { rolle: "mitarbeiter", mandant: m, person: betroffene }, akt: AKT,
    }));
    expect(htmlMa).toContain("Zurückziehen");
    expect(htmlMa).not.toContain("Endgültig bestätigen");
  });
});

describe("P33-W04 (2): demo-klinik — 25.02 & bestehender /api/demos + /api/demo Vertrag", () => {
  let wurzel, laden, daten, B, kontoSchreiben, ablageSchluessel, betreiber;
  let nr = 0;
  const alt = {};

  const anfrage = async (pfad, { methode = "POST", rumpf, token } = {}) => {
    nr += 1;
    const res = await daten(new Request(`http://${WIRT}${pfad}`, {
      method: methode,
      headers: {
        host: WIRT,
        origin: `http://${WIRT}`,
        "x-forwarded-for": `10.33.4.${nr}`,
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
    wurzel = await mkdtemp(path.join(tmpdir(), "centric-p33-w04-"));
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
    const code = "P33W-AAAA-0004";
    await kontoSchreiben(laden(), ablageSchluessel(code), {
      name: "betr",
      bestand: "p33w04-betreiber",
      rolle: "betreiber",
      person: null,
      betrieb: 0,
      angelegt: `${STICHTAG}T08:00:00.000Z`,
    });
    betreiber = (await anfrage("/api/anmelden", { rumpf: { zugangscode: code } })).token;
    expect(betreiber).toBeTruthy();
  }, 120000);

  afterAll(async () => {
    vi.useRealTimers();
    for (const [k, v] of Object.entries(alt)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
    await rm(wurzel, { recursive: true, force: true });
  });

  it("demo-klinik enthält synthetische offene Krankmeldung (pk-bk-01, Frühdienst F, ohne Notiz) und rendert sichtbar", () => {
    const m = demoKlinikMandant();
    expect(m.krankmeldungen).toHaveLength(1);
    expect(m.krankmeldungen[0]).toEqual({
      id: "km-demo-klinik-01",
      personId: "pk-bk-01",
      von: STICHTAG,
      bis: STICHTAG,
      status: KRANK_STATUS.EINGEGANGEN,
      verlauf: [{
        schritt: "eingegangen",
        von: "pk-bk-01",
        rolle: "mitarbeiter",
        zeit: `${STICHTAG}T08:00:00.000Z`,
      }],
    });
    expect(m.abwesenheiten).toEqual([]);
    expect(m.abweichungen[`pk-bk-01|${STICHTAG}`]).toBe("F");

    const marker = klaerungsMarker(m, m.krankmeldungen);
    expect(marker).toEqual([{
      fallId: "km-demo-klinik-01",
      personId: "pk-bk-01",
      datum: STICHTAG,
      dienstId: "F",
      hinweis: KLAERUNG_HINWEIS,
    }]);
    const mitKlaerung = { ...m, klaerung: marker };
    const lt = m.personen.find((p) => p.id === "pk-lt-01");
    const sv = m.personen.find((p) => p.id === "pk-pf-01");
    expect(renderToStaticMarkup(h(KrankmeldungenOffen, {
      sitz: { rolle: "leitung", mandant: mitKlaerung, person: lt }, akt: AKT,
    }))).toContain("Endgültig bestätigen");
    expect(renderToStaticMarkup(h(KrankmeldungenOffen, {
      sitz: { rolle: "subplaner", mandant: mitKlaerung, person: sv }, akt: AKT,
    }))).toContain("Vorläufig bestätigen");
  });

  it("POST /api/bestand-anlegen bewahrt krankmeldungen in demoAnlage() und verwirft weiterhin branchenmodule (G2/G6)", async () => {
    const anlage = demoAnlage();
    const mitModul = {
      ...anlage,
      mandanten: anlage.mandanten.map((m) => (m.id === "m-lindenhof"
        ? { ...m, einstellungen: { ...m.einstellungen, branchenmodule: { bereichsplan: { an: true } } } }
        : m)),
    };
    const r = await anfrage("/api/bestand-anlegen", {
      rumpf: { bestand: "demo-p33w04", vorlage: "demo", inhalt: mitModul },
      token: betreiber,
    });
    expect(r.status, JSON.stringify(r)).toBe(200);
    const gespeichert = (await B.bestandLesen(laden(), "demo-p33w04")).bestand;
    const lindenhof = gespeichert.mandanten.find((m) => m.id === "m-lindenhof");
    expect(lindenhof.einstellungen.branchenmodule).toBeUndefined();
    const mitKrank = gespeichert.mandanten.filter((m) => Array.isArray(m.krankmeldungen) && m.krankmeldungen.length === 1);
    expect(mitKrank.length).toBeGreaterThanOrEqual(1);
    expect(mitKrank[0].krankmeldungen[0].von).toBe(betriebstag());
  }, 120000);

  it("GET /api/demos und POST /api/demo öffnen einen vorbefüllten demo-klinik-Raum ohne Änderung an DEMO_KENNUNGEN", async () => {
    const bestand = demoKlinikBestand();
    await B.bestandSchreiben(laden(), DEMO_KLINIK_RAUM, bestand, { durch: "Setup" });
    const lt = bestand.mandanten[0].personen.find((p) => p.id === "pk-lt-01");
    await kontoSchreiben(laden(), "p33w04-demo-klinik-konto", {
      id: "demo-klinik-lt",
      demo: true,
      name: "Demo-Klinik Leitung",
      bestand: DEMO_KLINIK_RAUM,
      rolle: "leitung",
      person: lt.id,
      betrieb: 0,
      mandantId: DEMO_KLINIK_ID,
      gruppe: "Klinik",
      hinweis: "Synthetische Demo-Klinik",
      angelegt: `${STICHTAG}T08:00:00.000Z`,
    });

    const liste = await anfrage("/api/demos", { methode: "GET" });
    expect(liste.status).toBe(200);
    expect(liste.demos.some((d) => d.id === "demo-klinik-lt" && d.bestand === DEMO_KLINIK_RAUM)).toBe(true);

    const sitzung = await anfrage("/api/demo", { rumpf: { id: "demo-klinik-lt" } });
    expect(sitzung.status, JSON.stringify(sitzung)).toBe(200);
    expect(sitzung.demo).toBe(true);
    expect(sitzung.token).toBeTruthy();

    const g = await anfrage("/api/bestand", { methode: "GET", token: sitzung.token });
    expect(g.status).toBe(200);
    const m = g.bestand.mandanten[0];
    expect(m.id).toBe(DEMO_KLINIK_ID);
    expect(m.krankmeldungen).toHaveLength(1);
    expect(m.klaerung).toEqual([{
      fallId: "km-demo-klinik-01",
      personId: "pk-bk-01",
      datum: STICHTAG,
      dienstId: "F",
      hinweis: KLAERUNG_HINWEIS,
    }]);
    expect(m.einstellungen.branchenmodule.bereitschaftsdienst.an).toBe(true);
  }, 120000);
});
