/* ==========================================================================
   Bundle-W: Integrierte Verifikation der 4 BE-12-Z3-Module
     1. HTTP Speichern -> Neuladen & Stand-/ETag-Fortschritt (inkl. planer -> revierPlan)
     2. Fehlgeschlagene Speichervorgänge (401/403/422, rejectender Callback, 500-Fetch, fehlender Weg)
        ändern den Stand nicht und melden NIEMALS Erfolg
     3. branchenBefunde Positiv-/Negativtests (alle 4 Module, art:"branche", stufe:"hinweis")
     4. modulPlananteil Basis-Hash-Sensitivität (leer = {}, gefüllt im Fenster = enthalten)
     5. ausnahmeweg.js datensatzObjektText (alle 4 Planfelder lesbar)
     6. Tarifzuordnung der 4 Z3-Pakete in preise.mjs / tarifzugriff.mjs
   Ausschließlich synthetische Testdaten, kein Netz, keine Produktionsberührung.
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";

import { branchenBefunde, modulAktivSatz } from "../server/lib/branchenbefunde.mjs";
import { modulPlananteil } from "../server/lib/planer-modulfelder.mjs";
import { datensatzObjektText } from "../src/module/ausnahmeweg.js";
import { funktionErlaubtFuerBetrieb, PREISVERSION_2027 } from "../server/lib/preise.mjs";
import { TARIF_FUNKTIONS_SCHLUESSEL } from "../server/lib/tarifzugriff.mjs";
import { BRANCHENMODULE } from "../server/lib/branchenmodule.mjs";
import { TourenplanAnsicht } from "../src/module/TourenplanAnsicht.jsx";
import { LagerwellenAnsicht } from "../src/module/LagerwellenAnsicht.jsx";
import { RevierkontrolleAnsicht } from "../src/module/RevierkontrolleAnsicht.jsx";
import { WechselschichtAnsicht } from "../src/module/WechselschichtAnsicht.jsx";
import { readFileSync } from "node:fs";

const TAG = "2027-03-10";
const ORI = "https://centric.test";
const DA_NORM = { id: "F", name: "Früh", start: "06:00", ende: "14:00", pause: 0.5 };

const TOUREN = [
  { id: "t-nord", name: "Frühtour Nord", gebiet: "Nord", zeitfenster: { von: "06:30", bis: "10:30" }, fahrzeitpufferMinuten: 20, sollbesetzung: 2, pflichtqualifikationen: ["q-fk"] },
];
const LAGERBEREICHE = [
  { id: "lb-1", name: "Tor Nord", rampen: 1, nachweise: [], wellen: [
    { id: "w-1", name: "Welle 1", von: "07:00", bis: "10:00", soll: 2, qualifikationen: ["q-stapler"], spitzenlast: false },
    { id: "w-2", name: "Welle 2", von: "08:00", bis: "11:00", soll: 1, qualifikationen: [], spitzenlast: true },
  ] },
];
const REVIERE = [
  { id: "rev-1", bezeichnung: "Werk Nord", kontrollintervallMinuten: 60, sollbesetzung: 2, kontrollpunkte: [{ id: "kp-1", bezeichnung: "Tor 1", pflicht: true }], qualifikationen: ["brandschutzhelfer"] },
];
const WECHSELGRUPPEN = [
  { id: "wg-a", name: "Gruppe A", schichtsystem: "4-schicht", rotationsrichtung: "vorwaerts", zyklusfolge: ["F", "F", "S", "S", "N", "N", "FREI", "FREI"], sollGruppenstaerke: 3, maxNachtschichtfolge: 2, zielWochenendquote: null },
];

function basisBetrieb(extra = {}) {
  return {
    id: "m-bw-1",
    name: "Synthetik GmbH",
    branche: "Sicherheit",
    tarif: "pro",
    pakete: ["ambulante_pflege", "logistik", "werk_objektschutz", "komplexe_wechselschicht"],
    einheiten: [{ id: "e1", name: "Stamm" }],
    dienstarten: [DA_NORM],
    qualifikationen: [
      { id: "q-fk", name: "Fachkraft" },
      { id: "q-stapler", name: "Stapler" },
    ],
    personen: [
      { id: "p-lt", vorname: "Lea", nachname: "Leitung", rolle: "leitung", status: "aktiv", einheitId: "e1", zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }], qualifikationen: [] },
      { id: "p-pl", vorname: "Pia", nachname: "Planung", rolle: "planer", status: "aktiv", einheitId: "e1", zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }], qualifikationen: [] },
      { id: "p-ma", vorname: "Max", nachname: "Muster", rolle: "mitarbeiter", status: "aktiv", einheitId: "e1", zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }], qualifikationen: [] },
    ],
    abweichungen: {},
    einstellungen: {
      branchenmodule: {
        tourenplan: { an: true },
        lagerwellen: { an: true },
        revierkontrolle: {
          an: true,
          geaendertAm: "2027-01-01T08:00:00.000Z",
          eingeschaltetAm: "2027-01-01T08:00:00.000Z",
          mitbestimmung: {
            grundlage: "BV Revierkontrolle 2027-01-01",
            bestaetigtAm: "2027-01-01T08:00:00.000Z",
            bestaetigtVon: "p-lt",
          },
        },
        wechselschicht: { an: true },
      },
    },
    ...extra,
  };
}

const anfrage = async (handler, pfad, { methode = "GET", token, rumpf } = {}) => {
  const headers = { origin: ORI };
  if (token) headers.authorization = `Bearer ${token}`;
  if (rumpf !== undefined) headers["content-type"] = "application/json";
  const req = new Request(`${ORI}${pfad}`, {
    method: methode,
    headers,
    body: rumpf !== undefined ? JSON.stringify(rumpf) : undefined,
  });
  const res = await handler(req);
  const text = await res.text();
  let json = null;
  try { json = JSON.parse(text); } catch { json = null; }
  return { status: res.status, json, headers: res.headers };
};

describe("Bundle-W: HTTP Roundtrip & Fail-Closed für alle 4 BE-12-Z3-Module", () => {
  let wurzel, laden, schutz, grenzeLesen, grenzeSchreiben, B, daten;
  let hTouren, hLager, hRevier, hWechsel;
  let kontoSchreiben, ablageSchluessel;
  const T = {};

  async function sitzung(code, rolle, personId, mandantId, raum) {
    await kontoSchreiben(laden(), ablageSchluessel(code), {
      name: `${rolle} ${personId}`,
      bestand: raum,
      rolle,
      person: personId,
      betrieb: 0,
      mandantId,
      angelegt: "2026-01-01T00:00:00.000Z",
    });
    const res = await anfrage(daten, "/api/anmelden", { methode: "POST", rumpf: { zugangscode: code } });
    expect(res.json && res.json.token).toBeTruthy();
    return res.json.token;
  }

  beforeAll(async () => {
    wurzel = await mkdtemp(path.join(tmpdir(), "centric-bundle-w-"));
    process.env.CENTRIC_DATEN = wurzel;
    process.env.CENTRIC_ABLAGE = "dateien";
    process.env.CENTRIC_PFEFFER = "pfeffer-bundle-w-test-0123456789";

    const { getStore } = await import("../server/lib/ablage.mjs");
    laden = () => getStore({ name: "centric", consistency: "strong" });
    schutz = await import("../server/lib/schutz.mjs");
    grenzeLesen = { ...schutz.GRENZEN.lesen };
    grenzeSchreiben = { ...schutz.GRENZEN.schreiben };
    schutz.GRENZEN.lesen = { ...grenzeLesen, versuche: 100000 };
    schutz.GRENZEN.schreiben = { ...grenzeSchreiben, versuche: 100000 };

    daten = (await import("../server/funktionen/daten.mjs")).default;
    hTouren = (await import("../server/funktionen/tourenplan.mjs")).default;
    hLager = (await import("../server/funktionen/lagerwellen.mjs")).default;
    hRevier = (await import("../server/funktionen/revierkontrolle.mjs")).default;
    hWechsel = (await import("../server/funktionen/wechselschicht.mjs")).default;
    ({ kontoSchreiben } = await import("../server/lib/konten.mjs"));
    ({ ablageSchluessel } = await import("../server/lib/codes.mjs"));
    B = await import("../server/lib/bestand.mjs");

    await B.bestandSchreiben(laden(), "bw-raum", { version: 9, mandanten: [basisBetrieb()] }, { durch: "Test" });
    T.lt = await sitzung("BW01-LLLL-0001", "leitung", "p-lt", "m-bw-1", "bw-raum");
    T.pl = await sitzung("BW02-PPPP-0002", "planer", "p-pl", "m-bw-1", "bw-raum");
    T.ma = await sitzung("BW03-MMMM-0003", "mitarbeiter", "p-ma", "m-bw-1", "bw-raum");
  }, 60000);

  afterAll(async () => {
    schutz.GRENZEN.lesen = grenzeLesen;
    schutz.GRENZEN.schreiben = grenzeSchreiben;
    await rm(wurzel, { recursive: true, force: true });
  });

  it("Speichern -> Neuladen + Stand-Fortschritt für alle 4 Module (inkl. planer -> revierPlan)", async () => {
    const stand = async () => (await B.bestandLesen(laden(), "bw-raum")).stand;

    const s0 = await stand();
    const tPost = await anfrage(hTouren, "/api/tourenplan", {
      methode: "POST", token: T.lt, rumpf: { tag: TAG, touren: TOUREN, tourenPlan: { [`p-ma|${TAG}`]: "t-nord" } },
    });
    expect(tPost.status).toBe(200);
    const s1 = await stand();
    expect(s1).toBeTruthy();
    expect(s1).not.toBe(s0);
    const tGet = await anfrage(hTouren, `/api/tourenplan?tag=${TAG}`, { token: T.pl });
    expect(tGet.status).toBe(200);
    expect(tGet.json.touren.map((x) => x.id)).toEqual(["t-nord"]);
    expect(tGet.json.tourenPlan[`p-ma|${TAG}`]).toBe("t-nord");

    const lPost = await anfrage(hLager, "/api/lagerwellen", {
      methode: "POST", token: T.lt, rumpf: { tag: TAG, lagerbereiche: LAGERBEREICHE, wellenPlan: { [`p-ma|${TAG}`]: { bereich: "lb-1", welle: "w-1" } } },
    });
    expect(lPost.status).toBe(200);
    const s2 = await stand();
    expect(s2).not.toBe(s1);
    const lGet = await anfrage(hLager, `/api/lagerwellen?tag=${TAG}`, { token: T.pl });
    expect(lGet.status).toBe(200);
    expect(lGet.json.lagerbereiche.map((x) => x.id)).toEqual(["lb-1"]);
    expect(lGet.json.wellenPlan[`p-ma|${TAG}`]).toEqual({ bereich: "lb-1", welle: "w-1" });

    const rPostLt = await anfrage(hRevier, "/api/revierkontrolle", {
      methode: "POST", token: T.lt, rumpf: { tag: TAG, reviere: REVIERE },
    });
    expect(rPostLt.status).toBe(200);
    const s3 = await stand();
    expect(s3).not.toBe(s2);
    const rPostPl = await anfrage(hRevier, "/api/revierkontrolle", {
      methode: "POST", token: T.pl, rumpf: { tag: TAG, revierPlan: { [`p-ma|${TAG}`]: "rev-1" } },
    });
    expect(rPostPl.status).toBe(200);
    const s4 = await stand();
    expect(s4).not.toBe(s3);
    const rGet = await anfrage(hRevier, `/api/revierkontrolle?tag=${TAG}`, { token: T.pl });
    expect(rGet.status).toBe(200);
    expect(rGet.json.reviere.map((x) => x.id)).toEqual(["rev-1"]);
    expect(rGet.json.revierPlan[`p-ma|${TAG}`]).toBe("rev-1");

    const wPost = await anfrage(hWechsel, "/api/wechselschicht", {
      methode: "POST", token: T.lt, rumpf: { tag: TAG, wechselgruppen: WECHSELGRUPPEN, wechselPlan: { [`p-ma|${TAG}`]: { gruppe: "wg-a", phase: 1 } } },
    });
    expect(wPost.status).toBe(200);
    const s5 = await stand();
    expect(s5).not.toBe(s4);
    const wGet = await anfrage(hWechsel, `/api/wechselschicht?tag=${TAG}`, { token: T.pl });
    expect(wGet.status).toBe(200);
    expect(wGet.json.wechselgruppen.map((x) => x.id)).toEqual(["wg-a"]);
    expect(wGet.json.wechselPlan[`p-ma|${TAG}`]).toEqual({ gruppe: "wg-a", phase: 1 });
  });

  it("Negativ: 401/403/422 verändern den Stand in keinem der 4 Module", async () => {
    const vorher = await B.bestandLesen(laden(), "bw-raum");
    const faelle = [
      [hTouren, "/api/tourenplan", { tag: TAG, touren: TOUREN }],
      [hLager, "/api/lagerwellen", { tag: TAG, lagerbereiche: LAGERBEREICHE }],
      [hRevier, "/api/revierkontrolle", { tag: TAG, reviere: REVIERE }],
      [hWechsel, "/api/wechselschicht", { tag: TAG, wechselgruppen: WECHSELGRUPPEN }],
    ];
    for (const [fn, pfad, body] of faelle) {
      expect((await anfrage(fn, pfad, { methode: "POST", rumpf: body })).status, `${pfad} 401`).toBe(401);
      expect((await anfrage(fn, pfad, { methode: "POST", token: T.ma, rumpf: body })).status, `${pfad} 403`).toBe(403);
      expect((await anfrage(fn, pfad, { methode: "POST", token: T.lt, rumpf: { tag: TAG, unerwartet: true } })).status, `${pfad} 422`).toBe(422);
    }
    const nachher = await B.bestandLesen(laden(), "bw-raum");
    expect(nachher.stand).toBe(vorher.stand);
  });
});

describe("Bundle-W: Ansichten, Fehlerpfade (kein falscher Erfolg), Befunde, Basis-Hash, Ausnahmeweg & Tarif", () => {
  it("alle 4 Ansichten rendern ohne Fehler und weisen Fail-Closed-Speicherpfade im Quelltext auf", () => {
    const m = basisBetrieb({
      touren: TOUREN,
      tourenPlan: { [`p-ma|${TAG}`]: "t-nord" },
      lagerbereiche: LAGERBEREICHE,
      wellenPlan: { [`p-ma|${TAG}`]: { bereich: "lb-1", welle: "w-1" } },
      reviere: REVIERE,
      revierPlan: { [`p-ma|${TAG}`]: "rev-1" },
      wechselgruppen: WECHSELGRUPPEN,
      wechselPlan: { [`p-ma|${TAG}`]: { gruppe: "wg-a", phase: 1 } },
    });
    expect(renderToStaticMarkup(h(TourenplanAnsicht, { tag: TAG, touren: TOUREN, tourenPlan: m.tourenPlan, schreibrecht: { touren: true, tourenPlan: true } }))).toContain("Frühtour Nord");
    expect(renderToStaticMarkup(h(LagerwellenAnsicht, { m, tag: TAG, darfBereiche: true, darfPlan: true }))).toContain("Tor Nord");
    const revHtml = renderToStaticMarkup(h(RevierkontrolleAnsicht, { m, datum: TAG, module: BRANCHENMODULE, kannSchreiben: true, kannPlanSchreiben: true }));
    expect(revHtml).toContain("Revier-Zuordnung am Stichtag");
    expect(revHtml).toContain("Zuordnung speichern");
    const wsHtml = renderToStaticMarkup(h(WechselschichtAnsicht, { m, tag: TAG, kannSchreiben: true, module: BRANCHENMODULE }));
    expect(wsHtml).toContain("Person einer Wechselgruppe zuordnen");
    expect(wsHtml).toContain("Zuordnung speichern");

    for (const datei of [
      "src/module/TourenplanAnsicht.jsx",
      "src/module/LagerwellenAnsicht.jsx",
      "src/module/RevierkontrolleAnsicht.jsx",
      "src/module/WechselschichtAnsicht.jsx",
    ]) {
      const q = readFileSync(path.resolve(datei), "utf8");
      expect(q, `${datei} sitzungsKopf`).toContain("sitzungsKopf()");
      expect(q, `${datei} res.ok`).toContain("if (!res.ok)");
      expect(q, `${datei} catch`).toMatch(/catch\s*(\([^)]*\))?\s*\{/);
      if (!datei.includes("Lagerwellen")) {
        expect(q, `${datei} kein falscher Erfolg ohne fetch`).toContain("Speicherweg ist derzeit nicht verfügbar.");
      }
    }
  });

  it("branchenBefunde: Positiv bei Verletzung (art:branche, stufe:hinweis), Negativ bei Inaktivität", () => {
    const mAktiv = basisBetrieb({
      touren: TOUREN,
      tourenPlan: { [`p-ma|${TAG}`]: "t-nord" },
      lagerbereiche: LAGERBEREICHE,
      wellenPlan: { [`p-ma|${TAG}`]: { bereich: "lb-1", welle: "w-1" } },
      reviere: REVIERE,
      revierPlan: { [`p-ma|${TAG}`]: "rev-1" },
      wechselgruppen: WECHSELGRUPPEN,
      wechselPlan: { [`p-ma|${TAG}`]: { gruppe: "wg-a", phase: 0 } },
    });
    const aktivSatz = modulAktivSatz(mAktiv);
    expect(aktivSatz.tourenAn).toBe(true);
    expect(aktivSatz.lagerAn).toBe(true);
    expect(aktivSatz.revierAn).toBe(true);
    expect(aktivSatz.wechselAn).toBe(true);

    const vorab = {};
    const bef = branchenBefunde(mAktiv, DA_NORM, TAG, {
      personenImDienst: () => mAktiv.personen,
      heute: TAG,
      vorab,
    });
    expect(bef.length).toBeGreaterThan(0);
    for (const b of bef) {
      expect(b.art).toBe("branche");
      expect(b.stufe).toBe("hinweis");
    }
    const moduleMitBefund = new Set(bef.map((b) => b.modul));
    expect(moduleMitBefund.has("tourenplan")).toBe(true);
    expect(moduleMitBefund.has("lagerwellen")).toBe(true);
    expect(moduleMitBefund.has("revierkontrolle")).toBe(true);
    expect(moduleMitBefund.has("wechselschicht")).toBe(true);

    // Negativprobe: Module abgeschaltet -> []
    const mInaktiv = basisBetrieb({ pakete: [], einstellungen: { branchenmodule: {} } });
    expect(branchenBefunde(mInaktiv, DA_NORM, TAG, { personenImDienst: () => mInaktiv.personen, heute: TAG })).toEqual([]);
  });

  it("modulPlananteil: leer = {}, alle 4 Z3-Planfelder sind im Fenster hash-relevant", () => {
    expect(modulPlananteil(basisBetrieb(), () => true)).toEqual({});
    const mGefuellt = basisBetrieb({
      touren: TOUREN,
      tourenPlan: { [`p-ma|${TAG}`]: "t-nord", "p-ma|2099-01-01": "t-nord" },
      lagerbereiche: LAGERBEREICHE,
      wellenPlan: { [`p-ma|${TAG}`]: { bereich: "lb-1", welle: "w-1" } },
      reviere: REVIERE,
      revierPlan: { [`p-ma|${TAG}`]: "rev-1" },
      wechselgruppen: WECHSELGRUPPEN,
      wechselPlan: { [`p-ma|${TAG}`]: { gruppe: "wg-a", phase: 1 } },
    });
    const anteil = modulPlananteil(mGefuellt, (k) => k.endsWith(`|${TAG}`));
    expect(Object.keys(anteil.tourenPlan)).toEqual([`p-ma|${TAG}`]);
    expect(anteil.wellenPlan[`p-ma|${TAG}`]).toEqual({ bereich: "lb-1", welle: "w-1" });
    expect(anteil.revierPlan[`p-ma|${TAG}`]).toBe("rev-1");
    expect(anteil.wechselPlan[`p-ma|${TAG}`]).toEqual({ gruppe: "wg-a", phase: 1 });
  });

  it("ausnahmeweg.js datensatzObjektText liefert lesbare Anzeige für alle 4 Planfelder", () => {
    const m = basisBetrieb({ touren: TOUREN, lagerbereiche: LAGERBEREICHE, reviere: REVIERE, wechselgruppen: WECHSELGRUPPEN });
    const nameVon = (_m, id) => (id === "p-ma" ? "Max Muster" : "");
    const datum = (iso) => `D(${iso})`;
    expect(datensatzObjektText(m, { feld: "tourenPlan", schluessel: `p-ma|${TAG}`, wert: "t-nord" }, nameVon, datum)).toBe(`Max Muster, D(${TAG}): Tour Frühtour Nord`);
    expect(datensatzObjektText(m, { feld: "wellenPlan", schluessel: `p-ma|${TAG}`, wert: { bereich: "lb-1", welle: "w-1" } }, nameVon, datum)).toBe(`Max Muster, D(${TAG}): Welle Tor Nord / Welle 1`);
    expect(datensatzObjektText(m, { feld: "revierPlan", schluessel: `p-ma|${TAG}`, wert: "rev-1" }, nameVon, datum)).toBe(`Max Muster, D(${TAG}): Revier Werk Nord`);
    expect(datensatzObjektText(m, { feld: "wechselPlan", schluessel: `p-ma|${TAG}`, wert: { gruppe: "wg-a", phase: 1 } }, nameVon, datum)).toBe(`Max Muster, D(${TAG}): Wechselgruppe Gruppe A (Phase 1)`);
  });

  it("Tarifzuordnung trennt die 4 Z3-Pakete sauber (ambulante_pflege != K2)", () => {
    expect(TARIF_FUNKTIONS_SCHLUESSEL.K2.aliase).not.toContain("ambulante_pflege");
    expect(TARIF_FUNKTIONS_SCHLUESSEL.tourenplan.mindesttarif).toBe("paket:ambulante_pflege");
    expect(TARIF_FUNKTIONS_SCHLUESSEL.lagerwellen.mindesttarif).toBe("paket:logistik");
    expect(TARIF_FUNKTIONS_SCHLUESSEL.revierkontrolle.mindesttarif).toBe("paket:werk_objektschutz");
    expect(TARIF_FUNKTIONS_SCHLUESSEL.wechselschicht.mindesttarif).toBe("paket:komplexe_wechselschicht");

    const nurAmb = basisBetrieb({ tarif: "basis", pakete: ["ambulante_pflege"] });
    expect(funktionErlaubtFuerBetrieb(PREISVERSION_2027, nurAmb, "tourenplan", { stichtag: TAG })).toBe(true);
    expect(funktionErlaubtFuerBetrieb(PREISVERSION_2027, nurAmb, "lagerwellen", { stichtag: TAG })).toBe(false);
    expect(funktionErlaubtFuerBetrieb(PREISVERSION_2027, nurAmb, "K2", { stichtag: TAG })).toBe(false);
  });
});
