/* Wave 13B — Regressionstests für alle 7 PL-Audit-Befunde (3×P1 + 4×P2).
   Ausschließlich synthetische Testdaten und Wegwerfablage im Temp-Verzeichnis. */
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { FESTE_RECHTE, NICHT_ESKALIERBARE_RECHTE, MATRIX_STD, rechteDerRolle } from "../src/lib/rollen.js";
import { darf as darfClient } from "../src/lib/berechtigung.js";
import { bewerteKandidat, vergleicheKandidaten, STANDARD_GEWICHTE } from "../server/lib/engine/dienstmodell-bewertung.mjs";
import { pruefen } from "../server/lib/engine/befunde.mjs";
import { SelbstplanRunde } from "../src/komponenten/uebersichten.jsx";
import { PlanungsreifeKarte } from "../src/ansichten/automatisierung/PlanungsreifeKarte.jsx";
import { orgFelderGeaendert, orgFelderAusGespeichert } from "../server/lib/rechte.mjs";

const WIRT = "127.0.0.1:3000";
const RAUM = "w13-pl-fixes-raum";
const kopie = (x) => JSON.parse(JSON.stringify(x));

const person = (id, rolle = "mitarbeiter", extra = {}) => ({
  id, vorname: `V${id}`, nachname: `N${id}`, rolle, bereich: "e1", status: "aktiv",
  imSchichtdienst: true, wochenstunden: 38,
  zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }],
  ...extra,
});

const betrieb = (extra = {}) => ({
  id: "m1",
  name: "Synthetik Sicherheits GmbH",
  branche: "sicherheitsdienst",
  bundesland: "HE",
  einheitLabel: "Schichtgruppe",
  einheiten: [{ id: "e1", name: "Schichtgruppe 1", versatz: 0 }],
  dienstarten: [{ id: "F", name: "Frühdienst", kurz: "F", start: "06:00", ende: "14:00", pause: 30, farbe: "#1f4e99", mindest: 1 }],
  personen: [person("l1", "leitung", { bereich: "ALLE" }), person("p1", "planer", { bereich: "ALLE" }), person("a1", "mitarbeiter")],
  zyklus: { wochen: 1, tage: ["F", "-", "-", "-", "-", "-", "-"] },
  anker: "2026-01-05",
  abweichungen: {},
  abwesenheiten: [],
  erfassung: {},
  einstempeln: {},
  anfragen: [],
  aenderungen: [],
  nachrichten: [],
  freigaben: {},
  planstaende: {},
  qualifikationen: [],
  einstellungen: { sollWochenstunden: 38, ruhezeit: 11, maxFolge: 6, planFreigabePflicht: true },
  matrix: kopie(MATRIX_STD),
  ...extra,
});

describe("W13B P1 — RBAC client-side matrix non-escalation (src/lib/rollen.js)", () => {
  it("hält FESTE_RECHTE unverändert auf ['plan.publish'] und verhindert Eskalation von org.edit/roles.assign/billing.view", () => {
    expect(FESTE_RECHTE).toEqual(["plan.publish"]);
    expect(NICHT_ESKALIERBARE_RECHTE).toEqual(["org.edit", "roles.assign", "billing.view"]);

    const manipuliert = {
      ...kopie(MATRIX_STD),
      planer: [...MATRIX_STD.planer, "org.edit", "roles.assign", "billing.view"],
      mitarbeiter: [...MATRIX_STD.mitarbeiter, "org.edit", "roles.assign", "billing.view"],
      subplaner: [...MATRIX_STD.subplaner, "org.edit"],
      betriebsrat: [...MATRIX_STD.betriebsrat, "org.edit", "roles.assign", "billing.view"],
      leitung: ["pattern.edit"],
    };

    for (const r of ["planer", "mitarbeiter", "subplaner", "betriebsrat"]) {
      const eff = rechteDerRolle(manipuliert, r);
      for (const geschuetzt of NICHT_ESKALIERBARE_RECHTE) {
        expect(eff, `${r} darf ${geschuetzt} nicht eskalieren`).not.toContain(geschuetzt);
        expect(darfClient({ rolle: "kunde", person: person("x", r, { bereich: "ALLE" }), mandant: betrieb({ matrix: manipuliert }) }, geschuetzt)).toBe(false);
      }
    }
    /* Entzug bei leitung bleibt für Anzeige/Tests erhalten (p0b-dienstmodelle.test.js). */
    expect(rechteDerRolle(manipuliert, "leitung")).not.toContain("org.edit");
  });
});

describe("W13B P1 — RBAC server-side PUT /api/bestand (m.matrix, m.name, m.bundesland, m.einstellungen.*)", () => {
  let wurzel, laden, daten, sitzungAnlegen, B, nr = 0;

  const anfrage = async (pfad, { methode = "GET", rumpf, token } = {}) => {
    nr += 1;
    const kopf = { host: WIRT, origin: `http://${WIRT}`, "x-forwarded-for": `10.13.${Math.floor(nr / 250) % 250}.${nr % 250}` };
    if (methode !== "GET") kopf["content-type"] = "application/json";
    if (token) kopf.authorization = `Bearer ${token}`;
    const res = await daten(new Request(`http://${WIRT}${pfad}`, {
      method: methode, headers: kopf, ...(methode === "GET" ? {} : { body: JSON.stringify(rumpf || {}) }),
    }), {});
    let json = {};
    try { json = await res.json(); } catch { /* leer */ }
    return { status: res.status, ...json };
  };

  beforeAll(async () => {
    wurzel = await mkdtemp(path.join(tmpdir(), "centric-w13b-"));
    process.env.CENTRIC_DATEN = wurzel;
    process.env.CENTRIC_ABLAGE = "dateien";
    process.env.CENTRIC_PFEFFER = "pfeffer-nur-zum-pruefen-0123456789";
    const { getStore } = await import("../server/lib/ablage.mjs");
    laden = () => getStore({ name: "centric", consistency: "strong" });
    daten = (await import("../server/funktionen/daten.mjs")).default;
    ({ sitzungAnlegen } = await import("../server/lib/sitzungen.mjs"));
    B = await import("../server/lib/bestand.mjs");
  }, 60000);

  afterAll(async () => {
    if (wurzel) await rm(wurzel, { recursive: true, force: true });
  });

  const resetAndToken = async (pid, rolle) => {
    await B.bestandSchreiben(laden(), RAUM, { version: 9, stand: 1, mandanten: [betrieb()] }, { durch: "Test" });
    const s = await sitzungAnlegen({ bestand: RAUM, name: pid, rolle, person: pid, betrieb: 0, mandantId: "m1", einheit: null }, 3600_000);
    return s.token;
  };

  const plPut = async (mut) => {
    const tok = await resetAndToken("p1", "planer");
    const g = await anfrage("/api/bestand", { token: tok });
    const b = kopie(g.bestand);
    mut(b.mandanten[0]);
    const p = await anfrage("/api/bestand", { methode: "PUT", token: tok, rumpf: { bestand: b, etag: g.etag } });
    const nach = (await B.bestandLesen(laden(), RAUM)).bestand.mandanten[0];
    return { p, nach };
  };

  it("weist PL-Änderungen an m.matrix, m.name, m.bundesland und org.edit-Einstellungen mit 403 ab", async () => {
    const faelle = [
      ["matrix.planer Eskalation", (m) => { m.matrix.planer = [...m.matrix.planer, "org.edit", "roles.assign", "billing.view"]; },
        (n) => expect(n.matrix.planer).not.toContain("org.edit")],
      ["matrix.mitarbeiter Eskalation", (m) => { m.matrix.mitarbeiter = [...m.matrix.mitarbeiter, "org.edit"]; },
        (n) => expect(n.matrix.mitarbeiter).not.toContain("org.edit")],
      ["m.name", (m) => { m.name = "Fremdname"; },
        (n) => expect(n.name).toBe("Synthetik Sicherheits GmbH")],
      ["m.bundesland", (m) => { m.bundesland = "BY"; },
        (n) => expect(n.bundesland).toBe("HE")],
      ["m.einstellungen.aufbewahrung", (m) => { m.einstellungen.aufbewahrung = { lohnunterlagen: 1 }; },
        (n) => expect(n.einstellungen.aufbewahrung).toBeUndefined()],
      ["m.einstellungen.nachtVon", (m) => { m.einstellungen.nachtVon = "22:00"; },
        (n) => expect(n.einstellungen.nachtVon).toBeUndefined()],
      ["m.einstellungen.sollWochenstunden", (m) => { m.einstellungen.sollWochenstunden = 42; },
        (n) => expect(n.einstellungen.sollWochenstunden).toBe(38)],
      ["m.einstellungen.urlaubsregeln", (m) => { m.einstellungen.urlaubsregeln = { uebertrag: 99 }; },
        (n) => expect(n.einstellungen.urlaubsregeln).toBeUndefined()],
      ["m.einstellungen.kontoGrenzeHart", (m) => { m.einstellungen.kontoGrenzeHart = 120; },
        (n) => expect(n.einstellungen.kontoGrenzeHart).toBeUndefined()],
      ["m.einstellungen.feiertagsregel", (m) => { m.einstellungen.feiertagsregel = "bund"; },
        (n) => expect(n.einstellungen.feiertagsregel).toBeUndefined()],
      ["m.einstellungen.maxUrlaubJeEinheit", (m) => { m.einstellungen.maxUrlaubJeEinheit = 5; },
        (n) => expect(n.einstellungen.maxUrlaubJeEinheit).toBeUndefined()],
      ["m.einstellungen als Array []", (m) => { m.einstellungen = []; },
        (n) => expect(n.einstellungen.planFreigabePflicht).toBe(true)],
      ["m.einstellungen als null", (m) => { m.einstellungen = null; },
        (n) => expect(n.einstellungen.planFreigabePflicht).toBe(true)],
      ["m.einstellungen als String", (m) => { m.einstellungen = "ungueltig"; },
        (n) => expect(n.einstellungen.planFreigabePflicht).toBe(true)],
      ["m.einstellungen.ausfallkette", (m) => { m.einstellungen.ausfallkette = { an: true }; },
        (n) => expect(n.einstellungen.ausfallkette).toBeUndefined()],
    ];
    for (const [label, mut, pruefe] of faelle) {
      const { p, nach } = await plPut(mut);
      expect(p.status, `${label}: ${JSON.stringify(p)}`).toBe(403);
      pruefe(nach);
    }
  });

  it("erlaubt PL weiter normale Planänderungen mit unveränderten org-Feldern und erlaubt OL org-Änderungen", async () => {
    const { p, nach } = await plPut((m) => { m.abweichungen["a1|2027-01-10"] = "F"; });
    expect(p.status, JSON.stringify(p)).toBe(200);
    expect(nach.abweichungen["a1|2027-01-10"]).toBe("F");

    const olTok = await resetAndToken("l1", "leitung");
    const g = await anfrage("/api/bestand", { token: olTok });
    const b = kopie(g.bestand);
    b.mandanten[0].name = "Neu GmbH";
    b.mandanten[0].bundesland = "BY";
    b.mandanten[0].einstellungen.aufbewahrung = { lohnunterlagen: 10 };
    const olRes = await anfrage("/api/bestand", { methode: "PUT", token: olTok, rumpf: { bestand: b, etag: g.etag } });
    expect(olRes.status, JSON.stringify(olRes)).toBe(200);
    const nachOl = (await B.bestandLesen(laden(), RAUM)).bestand.mandanten[0];
    expect(nachOl.name).toBe("Neu GmbH");
    expect(nachOl.bundesland).toBe("BY");
    expect(nachOl.einstellungen.aufbewahrung).toEqual({ lohnunterlagen: 10 });
  });

  it("orgFelderGeaendert und orgFelderAusGespeichert schützen alle neuen org.edit-Felder konsistent inkl. m.einstellungen=[]", () => {
    const alt = betrieb();
    const manip = kopie(alt);
    manip.matrix.planer.push("org.edit");
    manip.name = "X";
    manip.bundesland = "BE";
    manip.einstellungen.aufbewahrung = { lohnunterlagen: 1 };
    expect(orgFelderGeaendert(alt, manip)).toMatch(/Rechtetabelle/);
    const zurueck = orgFelderAusGespeichert(alt, manip);
    expect(zurueck.matrix).toEqual(alt.matrix);
    expect(zurueck.name).toBe(alt.name);
    expect(zurueck.bundesland).toBe(alt.bundesland);
    expect(zurueck.einstellungen.aufbewahrung).toBeUndefined();
    const arrayVersuch = { ...kopie(alt), einstellungen: [] };
    expect(orgFelderGeaendert(alt, arrayVersuch)).toMatch(/Betriebseinstellung/);
    expect(orgFelderAusGespeichert(alt, arrayVersuch).einstellungen).toEqual(alt.einstellungen);
  });

  it("P3 (#1099): gleichJson vergleicht Objekte schlüsselreihenfolge-unabhängig ohne falsches 403 ORG_FELD_GESCHUETZT", async () => {
    const alt = betrieb({
      zuschlaege: { nacht: { prozent: 25, ab: "22:00" }, feiertag: { prozent: 100, ab: "00:00" } },
      einstellungen: {
        ...betrieb().einstellungen,
        urlaubsregeln: { uebertrag: 5, verfall: "03-31", sonder: [undefined, NaN, Infinity, -0] },
      },
      qualifikationen: [{ id: "q1", name: "Erste Hilfe", gueltigMonate: 24 }],
      einheiten: [{ id: "e1", name: "Schichtgruppe 1", versatz: 0, ppugvBereich: { aktiv: true, schluessel: "A" } }],
    });

    const umgedreht = {
      ...kopie(alt),
      matrix: Object.fromEntries(Object.entries(alt.matrix).reverse()),
      zuschlaege: {
        feiertag: { ab: "00:00", prozent: 100 },
        nacht: { ab: "22:00", prozent: 25, ignoriert: undefined },
      },
      einstellungen: {
        ...alt.einstellungen,
        urlaubsregeln: {
          sonder: [null, null, null, 0],
          verfall: "03-31",
          uebertrag: 5,
        },
      },
      qualifikationen: [{ gueltigMonate: 24, name: "Erste Hilfe", id: "q1" }],
      einheiten: [{ id: "e1", name: "Schichtgruppe 1", versatz: 0, ppugvBereich: { schluessel: "A", aktiv: true } }],
    };
    expect(orgFelderGeaendert(alt, umgedreht)).toBeNull();

    // Array-Reihenfolge bleibt relevant
    const falscheArrayReihenfolge = kopie(alt);
    falscheArrayReihenfolge.einstellungen.urlaubsregeln.sonder = [0, null, null, null];
    expect(orgFelderGeaendert(alt, falscheArrayReihenfolge)).toMatch(/Betriebseinstellung/);

    // E2E via PUT /api/bestand: PL sendet unveränderte matrix mit umgekehrter Schlüsselreihenfolge -> 200
    const { p, nach } = await plPut((m) => {
      m.matrix = Object.fromEntries(Object.entries(m.matrix).reverse());
      m.abweichungen["a1|2027-01-11"] = "F";
    });
    expect(p.status, JSON.stringify(p)).toBe(200);
    expect(nach.abweichungen["a1|2027-01-11"]).toBe("F");
  });
});

describe("W13B P1 — Dienstmodell-Bewertung rankt nicht_bewertbar hinter gemessene Modelle", () => {
  const simBasis = (id, name, besetzungStatus, ergoSerie = 4) => ({
    modellId: id,
    modellName: name,
    tage: 28,
    legalitaet: {
      ruhezeitVerletzungen: 0,
      ruhezeitGrenzeH: 11,
      wochenstunden: 38,
      wochenstundenUeberschritten: 0,
      tageUeberZehnStunden: 0,
      serieUeberschritten: 0,
      nichtPruefbareDienste: 0,
      para7GrundlageVorhanden: false,
      rechtlicheVoraussetzungen: {},
    },
    besetzung: besetzungStatus === "gemessen"
      ? { status: "gemessen", deckungsgradPct: 100, leereSchichten: 0, qualifikationsLuecken: 0, unterdeckteSchichten: 0, grund: null }
      : { status: "nicht_bewertbar", deckungsgradPct: null, leereSchichten: 0, qualifikationsLuecken: 0, unterdeckteSchichten: 0, grund: "Keine Mindestbesetzung." },
    stresstest: besetzungStatus === "gemessen"
      ? [{ modus: "gleichmaessig", haltbar: true }]
      : [{ modus: "gleichmaessig", haltbar: null }],
    ergonomie: { maxSerie: ergoSerie, maxNacht: 2, rueckwaertswechsel: 0, einzeldienste: 0, zyklusLaenge: 28 },
    fairness: { stundenSpanne: 0, weNachtSpanne: 0, feiertagsSpanne: 0 },
    sollzeit: { status: "gemessen", modellWochenstunden: 38, sollWochenstunden: 38, abweichungWochenstunden: 0, freischichtenVorschlagJahr: 0 },
    kosten: { status: "nicht_bewertbar", grund: "Keine Kostendaten." },
  });

  it("ohne gemessene Besetzung/Belastbarkeit: Status nicht_bewertbar und hinter empfohlenem Bestand einsortiert", () => {
    const bestand = simBasis("bestand", "Bestand", "gemessen", 6);
    const unbew = simBasis("kandidat-unbew", "Kandidat ohne Bedarf", "nicht_bewertbar", 3);
    const bewUnbew = bewerteKandidat(unbew, STANDARD_GEWICHTE, bestand);
    expect(bewUnbew.status).toBe("nicht_bewertbar");
    const rang = vergleicheKandidaten([unbew, bestand], STANDARD_GEWICHTE);
    expect(rang.map((x) => [x.rang, x.modellId, x.status])).toEqual([
      [1, "bestand", "empfohlen"],
      [2, "kandidat-unbew", "nicht_bewertbar"],
    ]);
  });
});

describe("W13B P2 — UI-Überlauf, Grammatik, Doppelpunkt & Self-Loop", () => {
  it("befunde.mjs erzeugt keinen Doppelpunkt (..) nach fKurz()", () => {
    const m = betrieb({
      dienstarten: [{ id: "N", name: "Nachtdienst", kurz: "N", start: "22:00", ende: "06:00", pause: 30, farbe: "#6049a3", mindest: 1 }],
      zyklus: { wochen: 1, tage: ["N", "-", "-", "-", "-", "-", "-"] },
      personen: [person("a1", "mitarbeiter", { geburtstag: undefined })],
    });
    const list = pruefen(m, "2026-12-28", "2026-12-28");
    const jarb = list.filter((b) => String(b.text || "").includes("Eingeteilt ist"));
    expect(jarb.length).toBeGreaterThan(0);
    for (const b of jarb) expect(b.text).not.toContain(".."); // kollision-ok: prüft explizit auf fehlenden Doppel-Punkt ("..") im Hinweistext
  });

  it("SelbstplanRunde Pill erlaubt Umbruch gegen Überlauf", () => {
    const m = betrieb();
    const html = renderToStaticMarkup(h(SelbstplanRunde, {
      m,
      r: { id: "sp1", monat: "2027-02", status: "offen", schliesst: "2027-01-06", eintraege: [] },
      f: { gesamt: 568, belegt: 0, beteiligt: 0, moeglich: 81 },
      darfFuehren: true,
      akt: { rundeSchliessen: () => {} },
    }));
    expect(html).toContain("0 von 81 haben sich eingetragen");
    expect(html).toContain("white-space:normal");
    expect(html).toContain("max-width:100%");
  });

  it("PlanungsreifeKarte unterdrückt Self-Loop 'Monatsplan öffnen' bei aktuelleAnsicht='plan' (mit Positiv-Gegenprobe)", () => {
    const m = betrieb({ freigaben: { "2026-12": { stand: 1, zeit: "2026-12-01" } } });
    const sitz = { rolle: "kunde", mandant: m, person: m.personen[1], zugangRolle: "planer" };
    const mitPlan = renderToStaticMarkup(h(PlanungsreifeKarte, { sitz, ym: "2026-12", gehZu: () => {}, aktuelleAnsicht: "plan" }));
    expect(mitPlan).not.toContain("Monatsplan öffnen");
    const ohnePlan = renderToStaticMarkup(h(PlanungsreifeKarte, { sitz, ym: "2026-12", gehZu: () => {} }));
    expect(ohnePlan).toContain("Monatsplan öffnen");
    const mOffen = betrieb({ freigaben: {} });
    const sitzOffen = { rolle: "kunde", mandant: mOffen, person: mOffen.personen[1], zugangRolle: "planer" };
    expect(renderToStaticMarkup(h(PlanungsreifeKarte, { sitz: sitzOffen, ym: "2026-12", gehZu: () => {}, aktuelleAnsicht: "plan" })))
      .not.toContain("Monatsplan öffnen");
  });

  it("tagesdetail.jsx, selbstplanung.jsx, monatsplan.jsx & crystal.css enthalten die gezielten Korrekturen", () => {
    const td = readFileSync(new URL("../src/ansichten/tagesdetail.jsx", import.meta.url), "utf8");
    expect(td).toContain('"1 fehlt"');
    const sp = readFileSync(new URL("../src/ansichten/selbstplanung.jsx", import.meta.url), "utf8");
    expect(sp).toContain('fKurz(r.schliesst).replace(/\\.$/, "")');
    const mp = readFileSync(new URL("../src/ansichten/monatsplan.jsx", import.meta.url), "utf8");
    expect(mp).toContain("c15-aufm-balken");
    expect(mp).toContain('aktuelleAnsicht="plan"');
    const css = readFileSync(new URL("../src/crystal15/crystal.css", import.meta.url), "utf8");
    expect(css).toContain('.c15-aufm-balken[data-stufe="2"]');
    expect(css).toContain(".c15-plan .planzelle");
  });
});
