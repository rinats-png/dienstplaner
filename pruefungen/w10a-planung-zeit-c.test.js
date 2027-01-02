/* ==========================================================================
   W10-A — Fachprüfung & Verhaltensprüfungen für 5 aktive C-Funktionen (Planung/Zeit):
     1. bereitschaft-kern (inkl. Ausschluss archivierter Rufbereitschaften)
     2. planhistorie (PLANHISTORIE_FREIGEGEBEN=true)
     3. urlaubsverfall (VERFALL_FESTSTELLUNG_AN=true, inkl. Rollen-Neuberechnung unter Raumsperre)
     4. jarbschg13 (CENTRIC_JARBSCHG13_HINWEIS=true)
     5. einsatz-auswertung (CENTRIC_EINSATZ_AUSWERTUNG=true, inkl. Rollen-Neuberechnung unter Raumsperre)

   Synthetische Daten, feste Uhr (Date), Wegwerfablage.
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll, beforeEach, vi } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { mappe } from "./import-parser-hilfen.mjs";
import { einsatzOptInEinstellungen } from "./hilfen/einsatzauswertung-optin.mjs";

const sperrHaken = vi.hoisted(() => ({ vor: null }));
vi.mock("../server/lib/raumsperre.mjs", async (original) => {
  const orig = await original();
  return {
    ...orig,
    unterRaumsperre: async (raum, fn) => orig.unterRaumsperre(raum, async () => {
      if (typeof sperrHaken.vor === "function") {
        const cb = sperrHaken.vor;
        sperrHaken.vor = null;
        await cb(raum);
      }
      return fn();
    }),
  };
});

vi.setConfig({ testTimeout: 60000, hookTimeout: 60000 });

const WIRT = "127.0.0.1:3000";
const HEUTE = "2026-12-18";
let wurzel, laden, B, V, H, schutz, sitzungAnlegen;
let daten, imp, hist, einsatzFn;
let nr = 0;

const kopf = (token, extra = {}) => {
  nr += 1;
  return {
    host: WIRT,
    origin: `http://${WIRT}`,
    "x-forwarded-for": `10.101.${Math.floor(nr / 250) % 250}.${nr % 250}`,
    ...(token ? { authorization: `Bearer ${token}` } : {}),
    ...extra,
  };
};
const lese = async (a) => { let d = {}; try { d = await a.json(); } catch { /* leer */ } return { status: a.status, ...d }; };
const basisPerson = (id, rolle, mehr = {}) => ({
  id, vorname: `Vorname${id}`, nachname: `Nachname${id}`, rolle, bereich: "e1", status: "aktiv",
  email: "", funktion: "Fachkraft", eintritt: "2020-01-01", wochenstunden: 38.5, urlaubsanspruch: 30, urlaubsuebertrag: 0,
  arbeitstageWoche: 5, qualifikationen: [], zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }], ...mehr,
});
const basisBetrieb = (id, personen, mehr = {}) => ({
  id, name: `Testbetrieb ${id}`, status: "aktiv", einheiten: [{ id: "e1", name: "Bereich 1", versatz: 0 }],
  standorte: [], zyklus: { wochen: 1, tage: ["-", "-", "-", "-", "-", "-", "-"] },
  dienstarten: [{ id: "F", kurz: "F", name: "Früh", start: "06:00", ende: "14:00", pause: 30, mindest: { mo_do: 0, fr: 0, sa: 0, so: 0 } }],
  qualifikationen: [], einstellungen: { ruhezeit: 11, maxFolge: 6, maxNachtFolge: 4, ...einsatzOptInEinstellungen() }, personen,
  abweichungen: {}, abwesenheiten: [], erfassung: {}, einstempeln: {}, anfragen: [], nachrichten: [], bestaetigungen: [], ...mehr,
});
const tokenFuer = async (raum, personId, rolle, mandantId = "m1") =>
  (await sitzungAnlegen({
    bestand: raum, name: `Test ${personId}`, rolle, person: personId, betrieb: 0, mandantId,
    einheit: rolle === "subplaner" ? "e1" : null, demo: false,
  }, 2 * 3600 * 1000)).token;

beforeAll(async () => {
  wurzel = await mkdtemp(path.join(tmpdir(), "centric-w10a-"));
  Object.assign(process.env, {
    CENTRIC_DATEN: wurzel,
    CENTRIC_ABLAGE: "dateien",
    CENTRIC_ZUSTAND: `${wurzel}-zustand`,
    CENTRIC_PFEFFER: "pfeffer-nur-zum-pruefen-0123456789",
    CENTRIC_IMPORT_AKTIV: "true",
    CENTRIC_IMPORT_PLANMUSTER: "true",
    CENTRIC_EINSATZ_AUSWERTUNG: "true",
  });
  delete process.env.CENTRIC_JARBSCHG13_HINWEIS;
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(`${HEUTE}T10:00:00Z`));
  const { getStore } = await import("../server/lib/ablage.mjs");
  laden = () => getStore({ name: "centric", consistency: "strong" });
  schutz = await import("../server/lib/schutz.mjs");
  for (const art of Object.keys(schutz.GRENZEN)) {
    schutz.GRENZEN[art].versuche = 1000;
    schutz.GRENZEN[art].pro = 1;
  }
  B = await import("../server/lib/bestand.mjs");
  V = await import("../server/lib/import/vorgaenge.mjs");
  H = await import("../server/lib/planhistorie.mjs");
  ({ sitzungAnlegen } = await import("../server/lib/sitzungen.mjs"));
  daten = (await import("../server/funktionen/daten.mjs")).default;
  imp = (await import("../server/funktionen/import.mjs")).default;
  hist = (await import("../server/funktionen/planhistorie.mjs")).default;
  einsatzFn = (await import("../server/funktionen/einsatzauswertung.mjs")).default;
});

beforeEach(async () => {
  sperrHaken.vor = null;
  V._zuruecksetzen();
  delete process.env.CENTRIC_JARBSCHG13_HINWEIS;
  const { jugendfreizeitSetzen } = await import("../server/lib/jarbschg13.mjs");
  const { auswertungSchalterSetzen } = await import("../src/lib/auswertung-schalter.js");
  jugendfreizeitSetzen(undefined);
  auswertungSchalterSetzen({});
});

afterAll(async () => {
  vi.useRealTimers();
  delete process.env.CENTRIC_IMPORT_AKTIV;
  delete process.env.CENTRIC_IMPORT_PLANMUSTER;
  delete process.env.CENTRIC_EINSATZ_AUSWERTUNG;
  delete process.env.CENTRIC_JARBSCHG13_HINWEIS;
  if (wurzel) for (const d of [wurzel, `${wurzel}-zustand`]) await rm(d, { recursive: true, force: true });
});

describe("1. bereitschaft-kern", () => {
  it("blendet archivierte Rufbereitschaften in bereitschaftsplan und Bereitschaft-Ansicht aus", async () => {
    const { bereitschaftsplan } = await import("../src/lib/fachlogik.js");
    const { Bereitschaft } = await import("../src/ansichten/bereitschaft.jsx");
    const personen = [basisPerson("l1", "leitung"), basisPerson("p1", "mitarbeiter")];
    const m = basisBetrieb("m1", personen, {
      dienstarten: [
        { id: "RB_AKT", kurz: "RBA", name: "Rufbereitschaft Aktiv", start: "17:00", ende: "07:00", pause: 0, form: "ruf", faktor: 0.125, mindest: { mo_do: 1, fr: 1, sa: 1, so: 1 } },
        { id: "RB_ALT", kurz: "RBX", name: "Rufbereitschaft Archiv", start: "18:00", ende: "06:00", pause: 0, form: "ruf", faktor: 0.25, archiviert: true, mindest: { mo_do: 1, fr: 1, sa: 1, so: 1 } },
      ],
      abweichungen: { "p1|2026-12-18": "RB_AKT" },
    });
    const plan = bereitschaftsplan(m, "2026-12-14", 7);
    expect(plan.dienstarten.map((d) => d.id)).toEqual(["RB_AKT"]);

    const html = renderToStaticMarkup(h(Bereitschaft, { sitz: { mandant: m, person: personen[0] }, akt: {}, oeffneTag: () => {} }));
    expect(html).toContain("RBA");
    expect(html).not.toContain("RBX"); // kollision-ok: fester Testname einer archivierten Bereitschaftsbezeichnung
  });

  it("speichert Zuweisung/Entfernung per PUT /api/bestand, lädt sie neu und sperrt unberechtigte Rollen", async () => {
    const { Bereitschaft } = await import("../src/ansichten/bereitschaft.jsx");
    const raum = "w10a-bereit-1";
    const personen = [basisPerson("l1", "leitung"), basisPerson("p1", "mitarbeiter"), basisPerson("p2", "mitarbeiter"), basisPerson("br1", "betriebsrat")];
    const rb = { id: "RB", kurz: "RB", name: "Rufbereitschaft", start: "17:00", ende: "07:00", pause: 0, form: "ruf", rufbereitschaft: true, ruhezeitNeutral: true, faktor: 0.125, mindest: { mo_do: 1, fr: 1, sa: 1, so: 1 } };
    await B.bestandSchreiben(laden(), raum, { version: 9, mandanten: [basisBetrieb("m1", personen, { dienstarten: [rb] })] }, { durch: "Prüfung" });
    const tL = await tokenFuer(raum, "l1", "leitung");
    const tM = await tokenFuer(raum, "p1", "mitarbeiter");
    const tB = await tokenFuer(raum, "br1", "betriebsrat");
    const getB = (t) => daten(new Request(`http://${WIRT}/api/bestand`, { headers: kopf(t) }), {}).then(lese);
    const putB = (t, bestand, etag) => daten(new Request(`http://${WIRT}/api/bestand`, {
      method: "PUT", headers: kopf(t, { "content-type": "application/json" }), body: JSON.stringify({ bestand, etag }),
    }), {}).then(lese);

    const s0 = await getB(tL);
    const zugewiesen = structuredClone(s0.bestand);
    zugewiesen.mandanten[0].abweichungen["p1|2026-12-18"] = "RB";
    zugewiesen.mandanten[0].abweichungen["p2|2026-12-18"] = "RB";
    await putB(tM, zugewiesen, s0.etag);
    expect((await getB(tL)).bestand.mandanten[0].abweichungen["p1|2026-12-18"]).toBeUndefined();
    expect((await putB(tB, zugewiesen, s0.etag)).status).toBe(403);
    expect((await getB(tL)).bestand.mandanten[0].abweichungen["p1|2026-12-18"]).toBeUndefined();
    const ok1 = await putB(tL, zugewiesen, s0.etag);
    expect(ok1.status).toBe(200);

    const s1 = await getB(tL);
    const html1 = renderToStaticMarkup(h(Bereitschaft, { sitz: { mandant: s1.bestand.mandanten[0], person: s1.bestand.mandanten[0].personen[0] }, akt: {}, oeffneTag: () => {} }));
    expect(html1).toContain("Nachnamep1");
    expect(html1).toContain("Rückfall: Nachnamep2");

    const ohneRueckfall = structuredClone(s1.bestand);
    ohneRueckfall.mandanten[0].abweichungen["p2|2026-12-18"] = "-";
    expect((await putB(tL, ohneRueckfall, s1.etag)).status).toBe(200);
    const s2 = await getB(tL);
    expect(s2.bestand.mandanten[0].abweichungen["p1|2026-12-18"]).toBe("RB");
    expect(s2.bestand.mandanten[0].abweichungen["p2|2026-12-18"]).toBe("-");
    const html2 = renderToStaticMarkup(h(Bereitschaft, { sitz: { mandant: s2.bestand.mandanten[0], person: s2.bestand.mandanten[0].personen[0] }, akt: {}, oeffneTag: () => {} }));
    expect(html2).toContain("Nachnamep1");
    expect(html2).not.toContain("Rückfall: Nachnamep2");

    const geleert = structuredClone(s2.bestand);
    geleert.mandanten[0].abweichungen["p1|2026-12-18"] = "-";
    const konf = await putB(tL, geleert, s2.etag);
    expect(konf.status).toBe(409);
    expect(konf.fachbefunde[0].befunde[0].regel).toBe("untergrenze");
  });
});

describe("2. planhistorie (PLANHISTORIE_FREIGEGEBEN=true)", () => {
  it("legt Planstand ab, lädt ihn neu, prüft Rollennegativfälle, löscht und rendert Verwaltung/Liste", async () => {
    const { PlanhistorieListe } = await import("../src/ansichten/import-schicht.jsx");
    const { PlanhistorieVerwaltung } = await import("../src/komponenten/datenschutz-zusatz.jsx");
    const { auswertungSchalterSetzen } = await import("../src/lib/auswertung-schalter.js");
    expect(H.PLANHISTORIE_FREIGEGEBEN).toBe(true);

    const raum = "w10a-hist-1";
    const personen = [
      basisPerson("l1", "leitung"),
      basisPerson("pl", "planer"),
      basisPerson("sv", "subplaner"),
      basisPerson("br", "betriebsrat"),
      basisPerson("a1", "mitarbeiter", { personalnummer: "PN-10" }),
    ];
    await B.bestandSchreiben(laden(), raum, { version: 9, mandanten: [basisBetrieb("m1", personen)] }, { durch: "Prüfung" });
    const tL = await tokenFuer(raum, "l1", "leitung");
    const tP = await tokenFuer(raum, "pl", "planer");
    const tS = await tokenFuer(raum, "sv", "subplaner");
    const tM = await tokenFuer(raum, "a1", "mitarbeiter");
    const tB = await tokenFuer(raum, "br", "betriebsrat");

    const bL = await lese(await daten(new Request(`http://${WIRT}/api/bestand`, { headers: kopf(tL) }), {}));
    const bP = await lese(await daten(new Request(`http://${WIRT}/api/bestand`, { headers: kopf(tP) }), {}));
    expect(bL.planhistorieArchiv).toBe(true);
    expect(bP.planhistorieArchiv).toBeUndefined();

    const histCall = async (t, rumpf) => lese(await hist(new Request(`http://${WIRT}/api/planhistorie`, rumpf
      ? { method: "POST", headers: kopf(t, { "content-type": "application/json" }), body: JSON.stringify(rumpf) }
      : { headers: kopf(t) }), {}));
    for (const t of [tP, tS, tM, tB]) {
      expect((await histCall(t)).status).toBe(403);
      expect((await histCall(t, { aktion: "loeschen", id: "egal" })).status).toBe(403);
    }

    const zeilen = [["Personalnummer", "Datum", "Dienst"], ["PN-10", "2024-03-01", "F"], ["PN-10", "2024-03-02", "-"]];
    const up = await lese(await imp(new Request(`http://${WIRT}/api/import/upload?art=planhistorie`, {
      method: "POST", headers: kopf(tL, { "content-type": "application/octet-stream", "x-dateiname": "alt.xlsx" }), body: mappe({ H: zeilen }),
    }), {}));
    expect(up.status).toBe(201);
    const an = await lese(await imp(new Request(`http://${WIRT}/api/import/analyse`, {
      method: "POST", headers: kopf(tL, { "content-type": "application/json" }), body: JSON.stringify({ vorgang: up.vorgang }),
    }), {}));
    expect(an.status).toBe(200);

    const gespeichert = await histCall(tL, { aktion: "speichern", vorgang: up.vorgang, von: "2024-03-01", bis: "2024-03-31" });
    expect(gespeichert.status).toBe(201);
    expect(gespeichert.zaehler).toEqual({ personen: 1, tage: 2, ohneZuordnung: 0 });
    expect((await histCall(tL, { aktion: "speichern", vorgang: up.vorgang, von: "2024-03-01", bis: "2024-03-31" })).status).toBe(409);

    const geladen = await histCall(tL);
    expect(geladen.status).toBe(200);
    expect(geladen.eintraege).toHaveLength(1);
    expect(geladen.eintraege[0].pruefFaellig).toBe(true);

    const listeHtml = renderToStaticMarkup(h(PlanhistorieListe, { eintraege: geladen.eintraege, personen, onLoeschen: () => {}, laeuft: false }));
    expect(listeHtml).toContain("01.03.2024 bis 31.03.2024");
    expect(listeHtml).toContain("Nachnamea1");
    expect(listeHtml).toContain("Prüftermin erreicht");
    expect(listeHtml).toContain("Eintrag löschen");

    auswertungSchalterSetzen({});
    expect(renderToStaticMarkup(h(PlanhistorieVerwaltung, { m: bL.bestand.mandanten[0], akt: { setzeAufbewahrung: () => {} } }))).toBe("");
    auswertungSchalterSetzen(bL);
    expect(renderToStaticMarkup(h(PlanhistorieVerwaltung, { m: bL.bestand.mandanten[0], akt: { setzeAufbewahrung: () => {} } }))).toContain("Historische Dienstpläne");

    const geloescht = await histCall(tL, { aktion: "loeschen", id: gespeichert.id, personId: "a1" });
    expect(geloescht).toMatchObject({ status: 200, ok: true, entfernt: 2 });
    expect((await histCall(tL)).eintraege).toEqual([]);
  });
});

describe("3. urlaubsverfall (VERFALL_FESTSTELLUNG_AN=true)", () => {
  it("stellt Verfall nach Nachweis fest, lädt neu, sperrt Nebenrollen und blockt herabgestufte Leitung unter Raumsperre", async () => {
    const { VERFALL_FESTSTELLUNG_AN } = await import("../server/lib/urlaubskonto.mjs");
    const { UrlaubsfristenKarte } = await import("../src/ansichten/urlaubsfristen.jsx");
    expect(VERFALL_FESTSTELLUNG_AN).toBe(true);

    const raum = "w10a-verfall-1";
    const personen = [
      basisPerson("l1", "leitung"),
      basisPerson("pl", "planer"),
      basisPerson("a1", "mitarbeiter", { arbeitszeitverteilung: [{ ab: "2020-01-01", tage: [1, 2, 3, 4, 5] }] }),
      basisPerson("br", "betriebsrat"),
    ];
    await B.bestandSchreiben(laden(), raum, { version: 9, mandanten: [basisBetrieb("m1", personen)] }, { durch: "Prüfung" });
    const tL = await tokenFuer(raum, "l1", "leitung");
    const tP = await tokenFuer(raum, "pl", "planer");
    const tM = await tokenFuer(raum, "a1", "mitarbeiter");
    const tB = await tokenFuer(raum, "br", "betriebsrat");

    const postUk = (t, rumpf) => daten(new Request(`http://${WIRT}/api/urlaubskonto`, {
      method: "POST", headers: kopf(t, { "content-type": "application/json" }), body: JSON.stringify(rumpf),
    }), {}).then(lese);
    const getB = (t) => daten(new Request(`http://${WIRT}/api/bestand`, { headers: kopf(t) }), {}).then(lese);

    expect((await postUk(tL, { aktion: "einstellung", einstellung: { ab: 2025, hinweisVorlaufTage: 60 } })).status).toBe(200);
    expect((await postUk(tL, { aktion: "ereignis", personId: "a1", ereignis: { typ: "aufteilung", jahr: 2025, tage: { mindest: 20, vertrag: 10 } } })).status).toBe(200);
    expect((await postUk(tL, { aktion: "ereignis", personId: "a1", ereignis: { typ: "aufteilung", jahr: 2026, tage: { mindest: 20, vertrag: 10 } } })).status).toBe(200);

    /* Hinweis und Kenntnisnahme in 2025 (vor Ablauf 31.12.2025). */
    vi.setSystemTime(new Date("2025-09-01T10:00:00Z"));
    const hRes = await postUk(tL, {
      aktion: "ereignis", personId: "a1",
      ereignis: { typ: "hinweis", posten: [{ jahr: 2025, art: "mindest", tage: 20, fristEnde: "2025-12-31" }], aufforderung: true, belehrung: true, kanal: "app" },
    });
    expect(hRes.status).toBe(200);
    const hinweisId = hRes.ereignisse[0].id;
    vi.setSystemTime(new Date("2025-09-05T10:00:00Z"));
    expect((await postUk(tM, { aktion: "ereignis", personId: "a1", ereignis: { typ: "kenntnisnahme", hinweisId, weg: "app" } })).status).toBe(200);

    vi.setSystemTime(new Date(`${HEUTE}T10:00:00Z`));
    const verfallRumpf = {
      aktion: "ereignis", personId: "a1",
      ereignis: { typ: "verfall", jahr: 2025, art: "mindest", fristEnde: "2025-12-31", tage: 20, begruendung: "Hinweis und Kenntnisnahme belegt" },
    };
    for (const t of [tP, tM, tB]) expect((await postUk(t, verfallRumpf)).status).toBe(403);

    const bVor = await getB(tL);
    const mVor = bVor.bestand.mandanten[0];
    const pA1 = mVor.personen.find((p) => p.id === "a1");
    expect(renderToStaticMarkup(h(UrlaubsfristenKarte, { sitz: { mandant: mVor, person: mVor.personen[0] }, m: mVor, p: pA1, akt: {} }))).toContain("Verfall feststellen");
    const bPl = await getB(tP);
    const mPl = bPl.bestand.mandanten[0];
    const pA1Pl = mPl.personen.find((p) => p.id === "a1");
    const plHtml = renderToStaticMarkup(h(UrlaubsfristenKarte, { sitz: { mandant: mPl, person: mPl.personen.find((p) => p.id === "pl") }, m: mPl, p: pA1Pl, akt: {} }));
    expect(plHtml).not.toContain("Verfall feststellen");
    expect(renderToStaticMarkup(h(UrlaubsfristenKarte, { sitz: { mandant: mVor, person: pA1 }, m: mVor, p: pA1, akt: {} }))).toBe("");

    /* TOCTOU: l1 wird erst nach dem Vorlesen, unmittelbar beim Eintritt in die Raumsperre, auf planer herabgestuft. */
    sperrHaken.vor = async (r) => {
      const g = await B.bestandLesen(laden(), r);
      const neu = structuredClone(g.bestand);
      neu.mandanten[0].personen.find((p) => p.id === "l1").rolle = "planer";
      await B.bestandSchreiben(laden(), r, neu, { durch: "Herabstufung" });
    };
    expect((await postUk(tL, verfallRumpf)).status).toBe(403);

    /* Rolle wiederherstellen → Verfall speichern, neu laden, Doppelbuchung abweisen, stornieren. */
    const gReset = await B.bestandLesen(laden(), raum);
    const reset = structuredClone(gReset.bestand);
    reset.mandanten[0].personen.find((p) => p.id === "l1").rolle = "leitung";
    await B.bestandSchreiben(laden(), raum, reset, { durch: "Wiederherstellung" });

    const ok = await postUk(tL, verfallRumpf);
    expect(ok.status).toBe(200);
    const verfallId = ok.ereignisse[0].id;
    expect((await postUk(tL, verfallRumpf)).status).toBe(409);

    const bNach = await getB(tL);
    const mNach = bNach.bestand.mandanten[0];
    expect(mNach.urlaubskonten.a1.ereignisse.some((e) => e.id === verfallId && e.typ === "verfall")).toBe(true);
    expect(renderToStaticMarkup(h(UrlaubsfristenKarte, { sitz: { mandant: mNach, person: mNach.personen[0] }, m: mNach, p: mNach.personen.find((p) => p.id === "a1"), akt: {} })))
      .not.toContain("Verfall feststellen");

    expect((await postUk(tL, { aktion: "ereignis", personId: "a1", ereignis: { typ: "storno", bezug: verfallId, grund: "Korrektur" } })).status).toBe(200);
  });
});

describe("4. jarbschg13 (CENTRIC_JARBSCHG13_HINWEIS=true)", () => {
  it("meldet Schalter im Server-GET, erzeugt harte 12-h-Sperre (§ 13 JArbSchG, E7.2) nur für Jugendliche <12h und blendet sie für unberechtigte Rollen aus", async () => {
    const { jugendfreizeitSetzen } = await import("../server/lib/jarbschg13.mjs");
    const { pruefBefunde, Pruefung } = await import("../src/ansichten/pruefung.jsx");
    const raum = "w10a-jarb-1";
    const personen = [
      basisPerson("l1", "leitung"),
      basisPerson("pl", "planer"),
      basisPerson("br", "betriebsrat"),
      basisPerson("j1", "mitarbeiter", { geburtstag: "2010-06-01" }),
      basisPerson("e1p", "mitarbeiter", { geburtstag: "1990-01-01" }),
    ];
    const m = basisBetrieb("m1", personen, {
      dienstarten: [
        { id: "J1", kurz: "J1", name: "Jugend lang", start: "08:00", ende: "18:30", pause: 60, mindest: { mo_do: 0, fr: 0, sa: 0, so: 0 } },
        { id: "J2", kurz: "J2", name: "Jugend früh", start: "06:00", ende: "12:00", pause: 30, mindest: { mo_do: 0, fr: 0, sa: 0, so: 0 } },
      ],
      abweichungen: { "j1|2026-12-07": "J1", "j1|2026-12-08": "J2", "e1p|2026-12-07": "J1", "e1p|2026-12-08": "J2" },
    });
    await B.bestandSchreiben(laden(), raum, { version: 9, mandanten: [m] }, { durch: "Prüfung" });
    const tL = await tokenFuer(raum, "l1", "leitung");
    const tB = await tokenFuer(raum, "br", "betriebsrat");

    const ausGet = await lese(await daten(new Request(`http://${WIRT}/api/bestand`, { headers: kopf(tL) }), {}));
    expect(ausGet.jugendFreizeitHinweis).toBeUndefined();

    process.env.CENTRIC_JARBSCHG13_HINWEIS = "true";
    const anGet = await lese(await daten(new Request(`http://${WIRT}/api/bestand`, { headers: kopf(tL) }), {}));
    expect(anGet.jugendFreizeitHinweis).toBe(true);
    jugendfreizeitSetzen(anGet.jugendFreizeitHinweis === true);

    const mGeladen = anGet.bestand.mandanten[0];
    const bL = pruefBefunde({ mandant: mGeladen, person: mGeladen.personen[0] }, null, "2026-12-07", "2026-12-08");
    const treffer = bL.filter((x) => String(x.ref).includes("jarbschg13"));
    expect(treffer).toHaveLength(1);
    expect(treffer[0]).toMatchObject({ art: "ruhezeit", schwere: "danger", personId: "j1" });

    const bBrGet = await lese(await daten(new Request(`http://${WIRT}/api/bestand`, { headers: kopf(tB) }), {}));
    const mBr = bBrGet.bestand.mandanten[0];
    const bBr = pruefBefunde({ mandant: mBr, person: mBr.personen.find((p) => p.id === "br") }, null, "2026-12-07", "2026-12-08");
    expect(bBr.filter((x) => String(x.ref).includes("jarbschg13"))).toEqual([]);

    const html = renderToStaticMarkup(h(Pruefung, { sitz: { mandant: mGeladen, person: mGeladen.personen[0] }, ym: "2026-12", setYm: () => {}, oeffneTag: () => {}, akt: {} }));
    expect(html).toContain("§ 13 JArbSchG");
    expect(html).toContain("Schutzvorschriften");
  });
});

describe("5. einsatz-auswertung (CENTRIC_EINSATZ_AUSWERTUNG=true)", () => {
  it("führt Auswertung und Nachweis-Lebenszyklus aus, prüft Rollen und blockt herabgestufte Leitung unter Raumsperre", async () => {
    const { auswertungSchalterSetzen } = await import("../src/lib/auswertung-schalter.js");
    const { EinsatzAuswertungKarte, EinsatzNachweisKarte } = await import("../src/komponenten/einsatz-auswertung.jsx");
    const raum = "w10a-einsatz-1";
    const personen = [
      basisPerson("l1", "leitung"),
      basisPerson("l2", "leitung"),
      basisPerson("pl", "planer"),
      basisPerson("a1", "mitarbeiter", { arbeitszeitverteilung: [{ ab: "2020-01-01", tage: [1, 2, 3, 4, 5] }] }),
      basisPerson("br", "betriebsrat"),
    ];
    await B.bestandSchreiben(laden(), raum, { version: 9, mandanten: [basisBetrieb("m1", personen)] }, { durch: "Prüfung" });
    const tL1 = await tokenFuer(raum, "l1", "leitung");
    const tL2 = await tokenFuer(raum, "l2", "leitung");
    const tP = await tokenFuer(raum, "pl", "planer");
    const tM = await tokenFuer(raum, "a1", "mitarbeiter");
    const tB = await tokenFuer(raum, "br", "betriebsrat");

    const bL1 = await lese(await daten(new Request(`http://${WIRT}/api/bestand`, { headers: kopf(tL1) }), {}));
    const bM = await lese(await daten(new Request(`http://${WIRT}/api/bestand`, { headers: kopf(tM) }), {}));
    const bB = await lese(await daten(new Request(`http://${WIRT}/api/bestand`, { headers: kopf(tB) }), {}));
    expect(bL1.einsatzAuswertung).toBe(true);
    expect(bL1.einsatzNachweis).toBe(true);
    expect(bM.einsatzAuswertung).toBeUndefined();
    expect(bM.einsatzNachweis).toBe(true);
    expect(bB.einsatzNachweis).toBeUndefined();

    const api = (t, qs = "", rumpf = null) => einsatzFn(new Request(`http://${WIRT}/api/einsatzauswertung${qs}`, rumpf
      ? { method: "POST", headers: kopf(t, { "content-type": "application/json" }), body: JSON.stringify(rumpf) }
      : { headers: kopf(t) }), {}).then(lese);

    expect((await api(tL1, "?person=a1&monat=2026-12")).status).toBe(200);
    for (const t of [tP, tM, tB]) expect((await api(t, "?person=a1&monat=2026-12")).status).toBe(403);
    expect((await api(tB, "?nachweise=1")).status).toBe(403);

    const erf = await api(tM, "", {
      aktion: "erfassen", person: "a1", beginn: "2026-12-10T06:00", ende: "2026-12-10T20:00",
      pauseMin: 45, anlass: "sonstiges", begruendung: "Verlängerte Übergabe im Spätbereich",
    });
    expect(erf.status).toBe(200);
    const nid = erf.nachweis.id;

    /* TOCTOU: l1 wird erst unmittelbar in der Raumsperre auf mitarbeiter herabgestuft. */
    sperrHaken.vor = async (r) => {
      const g = await B.bestandLesen(laden(), r);
      const neu = structuredClone(g.bestand);
      neu.mandanten[0].personen.find((p) => p.id === "l1").rolle = "mitarbeiter";
      await B.bestandSchreiben(laden(), r, neu, { durch: "Herabstufung" });
    };
    expect((await api(tL1, "", { aktion: "entscheiden", id: nid, entscheidung: "bestaetigen", begruendung: "So geleistet" })).status).toBe(403);

    const gBack = await B.bestandLesen(laden(), raum);
    const back = structuredClone(gBack.bestand);
    back.mandanten[0].personen.find((p) => p.id === "l1").rolle = "leitung";
    await B.bestandSchreiben(laden(), raum, back, { durch: "Wiederherstellung" });

    sperrHaken.vor = async (r) => {
      const g = await B.bestandLesen(laden(), r);
      const neu = structuredClone(g.bestand);
      neu.mandanten[0].personen.find((p) => p.id === "l1").rolle = "mitarbeiter";
      await B.bestandSchreiben(laden(), r, neu, { durch: "Herabstufung" });
    };
    const nurEigene = await api(tL1, "?nachweise=1");
    expect(nurEigene.status).toBe(200);
    expect(nurEigene.nachweise).toEqual([]);

    /* Andere Leitung bestätigt im Vier-Augen-Weg und Neuladen zeigt bestätigten Stand. */
    const ents = await api(tL2, "", { aktion: "entscheiden", id: nid, entscheidung: "bestaetigen", begruendung: "Geleistete Zeit geprüft" });
    expect(ents.status).toBe(200);
    expect(ents.nachweis.status).toBe("bestaetigt");
    const reload = await api(tL2, "?nachweise=1");
    expect(reload.nachweise[0]).toMatchObject({ id: nid, status: "bestaetigt" });

    const m = bL1.bestand.mandanten[0];
    auswertungSchalterSetzen(bL1);
    expect(renderToStaticMarkup(h(EinsatzAuswertungKarte, { sitz: { mandant: m, person: m.personen[1] }, personId: "a1", ym: "2026-12" }))).toContain("data-einsatz-auswertung");
    expect(renderToStaticMarkup(h(EinsatzAuswertungKarte, { sitz: { mandant: m, person: m.personen[2] }, personId: "a1", ym: "2026-12" }))).toBe("");
    expect(renderToStaticMarkup(h(EinsatzNachweisKarte, { sitz: { mandant: m, person: m.personen[3] }, m, personId: "a1" }))).toContain("data-einsatz-nachweis");
    expect(renderToStaticMarkup(h(EinsatzNachweisKarte, { sitz: { mandant: m, person: m.personen[4] }, m, personId: "a1" }))).toBe("");
  });
});
