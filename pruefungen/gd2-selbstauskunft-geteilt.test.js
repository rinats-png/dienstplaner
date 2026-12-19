/* ==========================================================================
   GD2 — Selbstauskunft „abweichend“ am geteilten Dienst (Nachweis zur Durchsicht WP-15/16)

   Befund: Die abweichende Angabe kannte nur einen Abschnitt. 06:00–12:15 ergab 6,25 h Ist; der zweite geplante Abschnitt
   (16–20 Uhr) fiel weg. Jetzt nennt sie am geteilten Dienst beide Abschnitte — oder ausdrücklich „zweiter nicht
   gearbeitet“ (zweiterAbschnitt: null). Ungeteilte Dienste: unverändert. Gespeicherte Einträge werden nicht umgeschrieben.
   Nur synthetische Daten.
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { ALT_ANGELEGT, alterZugang } from "./entscheidende-alt.mjs";
import { selbstauskunftStellen, selbstauskunftEntscheiden, abweichungVomPlan } from "../server/lib/selbstauskunft.mjs";
import { istZeitFuer } from "../server/lib/istdaten.mjs";
import { SelbstauskunftStatus, SelbstauskunftFreigabe } from "../src/ansichten/selbstauskunft.jsx";

const TAG = "2026-11-03", HEUTE = "2026-11-04", JETZT = new Date("2026-11-04T09:00:00.000Z");
/* Geteilt: 07–11 und 16–20 Uhr (8 h Anwesenheit, 30 min Pause = 7,5 h). */
const GET = { id: "G", name: "Geteilt", start: "07:00", ende: "11:00", pause: 30, zweiterAbschnitt: { start: "16:00", ende: "20:00" } };
const FRUEH = { id: "F", name: "Früh", start: "06:00", ende: "14:00", pause: 30 };
const person = (id, rolle = "mitarbeiter") => ({ id, vorname: `V${id}`, nachname: `N${id}`, rolle, bereich: "e1", status: "aktiv",
  geburtstag: "1985-01-01", wochenstunden: 40, zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }], angelegtAm: ALT_ANGELEGT });
const betrieb = (extra = {}) => ({ id: "m1", name: "Haus", einheiten: [{ id: "e1", name: "WB 1" }], einstellungen: { ruhezeit: 11 },
  dienstarten: [GET, FRUEH], personen: [person("l1", "leitung"), person("a1"), person("a2")],
  abweichungen: { [`a1|${TAG}`]: "G", [`a2|${TAG}`]: "F" }, abwesenheiten: [], erfassung: {}, einstempeln: {}, ...extra });

const A1 = { personId: "a1", rolle: "mitarbeiter" }, L1 = { personId: "l1", rolle: "leitung" };
const stellen = (m, wert, pid = "a1") => selbstauskunftStellen(m, m.personen.find((p) => p.id === pid), { personId: pid, rolle: "mitarbeiter" }, TAG,
  { grund: "Übergabe", ...wert }, JETZT, "sa-1", HEUTE);
const freigeben = (m, pid = "a1", id = "sa-1") => selbstauskunftEntscheiden(m, { personId: pid, datum: TAG, antragId: id, entscheidung: "genehmigt" }, L1, JETZT);
const ist = (m, pid = "a1") => istZeitFuer(m, m.personen.find((p) => p.id === pid), TAG, m.dienstarten.find((d) => d.id === (pid === "a1" ? "G" : "F")));
const beide = (extra = {}) => ({ start: "06:00", ende: "12:15", zweiterAbschnitt: { start: "16:00", ende: "20:00" }, ...extra });

describe("GD2 Stellen und Freigabe am geteilten Dienst", () => {
  it("Befund: nur ein Abschnitt wird nicht mehr angenommen (vorher 6,25 h Ist, 16–20 Uhr fielen weg)", () => {
    const r = stellen(betrieb(), { start: "06:00", ende: "12:15" });
    expect(r.status).toBe(422);
    expect(r.grund).toMatch(/beide Abschnitte/);
  });

  it("beide Abschnitte: Antrag markiert, nach der Freigabe zählen beide", () => {
    const r = stellen(betrieb(), beide());
    expect(r.antrag.vorschlag).toEqual({ start: "06:00", ende: "12:15", zweiterAbschnitt: { start: "16:00", ende: "20:00" } });
    expect(r.antrag.abweichung).toMatchObject({ marken: ["BEGINN", "ENDE", "DAUER"], beginnMin: -60, endeMin: 75, dauerMin: 135,
      plan: { start: "07:00", ende: "11:00", zweiterAbschnitt: { start: "16:00", ende: "20:00" } } });
    const f = freigeben(r.mandant);
    expect(f.eintrag).toMatchObject({ start: "06:00", ende: "12:15", bestaetigt: true, zweiterAbschnitt: { start: "16:00", ende: "20:00" } });
    expect(ist(f.mandant).std).toBe(9.75);                                   // 6,25 + 4 − 0,5 h Pause
    expect(f.hinweise.map((x) => x.code)).not.toContain("PAUSE");           // die Lücke zählt als Ruhepause
  });

  it("nur der zweite Abschnitt weicht ab: Marke, Dauer und Regelhinweis über beide Abschnitte", () => {
    const r = stellen(betrieb(), { start: "07:00", ende: "11:00", zweiterAbschnitt: { start: "13:00", ende: "21:00" } });
    expect(r.antrag.abweichung).toMatchObject({ marken: ["ABSCHNITT2", "DAUER"], dauerMin: 240 });
    const f = freigeben(r.mandant);
    expect(ist(f.mandant).std).toBe(11.5);
    expect(f.hinweise.map((x) => x.code)).toContain("TAGESGRENZE");
  });

  it("zweiter Abschnitt ausdrücklich nicht gearbeitet: nur der erste zählt, im Ist steht kein Feld", () => {
    const r = stellen(betrieb(), { start: "07:00", ende: "11:00", zweiterAbschnitt: null, pause: 0 });
    expect(r.antrag.vorschlag.zweiterAbschnitt).toBeNull();
    expect(r.antrag.abweichung).toMatchObject({ abweichend: true, marken: ["ABSCHNITT2", "DAUER", "PAUSE"], dauerMin: -240 });
    const f = freigeben(r.mandant);
    expect("zweiterAbschnitt" in f.eintrag).toBe(false);
    expect(ist(f.mandant).std).toBe(4);
  });

  it("Pause gegen beide Abschnitte: 180 min bei 2 h + 2 h gehen, bei 1 h + 1 h nicht", () => {
    expect(stellen(betrieb(), { start: "07:00", ende: "09:00", zweiterAbschnitt: { start: "16:00", ende: "18:00" }, pause: 180 }).antrag).toBeTruthy();
    expect(stellen(betrieb(), { start: "07:00", ende: "08:00", zweiterAbschnitt: { start: "16:00", ende: "17:00" }, pause: 180 }).status).toBe(422);
  });

  it.each([
    ["überschneidet den ersten", { start: "11:00", ende: "20:00" }],
    ["liegt vor dem ersten (Folgetag)", { start: "05:00", ende: "06:00" }],
    ["reicht über Mitternacht, der Plan nicht", { start: "20:00", ende: "00:30" }],
    ["ohne Zeiten", { start: "", ende: "" }],
    ["fremdes Feld", { start: "16:00", ende: "20:00", pause: 5 }],
    ["kein Objekt", "16:00-20:00"],
  ])("ungültiger zweiter Abschnitt: %s → 422", (_, z) => {
    expect(stellen(betrieb(), { start: "07:00", ende: "11:00", zweiterAbschnitt: z }).status).toBe(422);
  });

  it("„wie geplant“ bleibt: beide Abschnitte aus der Dienstart; eine Angabe zum zweiten passt nicht dazu", () => {
    const r = stellen(betrieb(), { start: null, ende: null });
    expect(r.antrag.vorschlag).toEqual({ start: null, ende: null });
    expect(r.antrag.abweichung).toMatchObject({ abweichend: false, marken: [], dauerMin: 0 });
    expect(ist(freigeben(r.mandant).mandant).std).toBe(7.5);
    expect(stellen(betrieb(), { start: null, ende: null, zweiterAbschnitt: null }).status).toBe(422);
  });
});

describe("GD2 ungeteilte Dienste unverändert", () => {
  it("Antrag und Ist byte-gleich zum bisherigen Stand", () => {
    const r = stellen(betrieb(), { start: "05:30", ende: "15:00", pause: 15 }, "a2");
    expect(JSON.stringify(r.eintrag)).toBe(JSON.stringify({ start: null, ende: null, bestaetigt: false, selbstauskunft: {
      id: "sa-1", status: "offen", gestellt: JETZT.toISOString(), von: { personId: "a2", name: null, rolle: "mitarbeiter" }, wieGeplant: false,
      vorschlag: { start: "05:30", ende: "15:00", pause: 15 }, grund: "Übergabe",
      abweichung: { abweichend: true, marken: ["BEGINN", "ENDE", "DAUER", "PAUSE"], beginnMin: -30, endeMin: 60, dauerMin: 90, pauseMin: -15,
        plan: { dienst: "Früh", start: "06:00", ende: "14:00", pause: 30 } }, stempel: "keiner", entschieden: null } }));
    const f = freigeben(r.mandant, "a2");
    expect(Object.keys(f.eintrag)).toEqual(["start", "ende", "bestaetigt", "grund", "pause", "pruefstand", "selbstauskunft"]);        // P8: Freigabe = durch eine Person
  });

  it("zweiterAbschnitt: null wird übergangen, ein Abschnitt wird nicht still verworfen, sondern abgewiesen", () => {
    const mit = stellen(betrieb(), { start: "06:00", ende: "14:00", zweiterAbschnitt: null }, "a2");
    expect("zweiterAbschnitt" in mit.antrag.vorschlag).toBe(false);
    const r = stellen(betrieb(), { start: "06:00", ende: "14:00", zweiterAbschnitt: { start: "16:00", ende: "20:00" } }, "a2");
    expect(r.status).toBe(422);
    expect(r.grund).toMatch(/nur beim geteilten Dienst/);
  });
});

describe("GD2 alte gespeicherte Einträge", () => {
  /* So hat der bisherige Stand gespeichert: ohne Feld zum zweiten Abschnitt, auch nicht am Plan. */
  const alt = (vorschlag) => ({ start: null, ende: null, bestaetigt: false, selbstauskunft: { id: "sa-alt", status: "offen",
    gestellt: "2026-11-04T08:00:00.000Z", von: { personId: "a1" }, wieGeplant: vorschlag.start === null, vorschlag, grund: "Übergabe",
    abweichung: { abweichend: true, marken: [], plan: { dienst: "Geteilt", start: "07:00", ende: "11:00", pause: 30 } },
    stempel: "keiner", entschieden: null } });
  const mit = (eintrag) => betrieb({ erfassung: { [`a1|${TAG}`]: eintrag } });

  it("offener Antrag „wie geplant“ lässt sich weiter freigeben", () => {
    const f = freigeben(mit(alt({ start: null, ende: null })), "a1", "sa-alt");
    expect(f.eintrag.bestaetigt).toBe(true);
    expect(ist(f.mandant).std).toBe(7.5);
  });

  it("offener abweichender Antrag mit nur einem Abschnitt: Freigabe 409, Eintrag unverändert; Ablehnen geht", () => {
    const m = mit(alt({ start: "06:00", ende: "12:15" }));
    const vorher = JSON.stringify(m);
    const f = freigeben(m, "a1", "sa-alt");
    expect(f).toMatchObject({ status: 409, art: "ZWEITER_ABSCHNITT_FEHLT" });
    expect(JSON.stringify(m)).toBe(vorher);
    const ab = selbstauskunftEntscheiden(m, { personId: "a1", datum: TAG, antragId: "sa-alt", entscheidung: "abgelehnt",
      begruendung: "Bitte beide Abschnitte angeben." }, L1, JETZT);
    expect(ab.antrag.status).toBe("abgelehnt");
    /* Danach neu stellen: beide Abschnitte, der alte Antrag bleibt unverändert im Verlauf. */
    const neu = stellen(ab.mandant, beide());
    expect(neu.antrag.verlauf[0].vorschlag).toEqual({ start: "06:00", ende: "12:15" });
    expect(A1.personId).toBe("a1");
  });

  it("schon freigegebene Altangabe mit einem Abschnitt bleibt, wie sie ist", () => {
    const e = { start: "06:00", ende: "12:15", bestaetigt: true, grund: "Übergabe" };
    expect(stellen(mit(e), beide()).status).toBe(409);
    expect(ist(mit(e)).std).toBe(5.75);
  });

  it("W45: abweichungVomPlan wertet zweiterAbschnitt unabhängig von start/ende aus", () => {
    const m = betrieb();
    const p = m.personen.find((x) => x.id === "a1");
    expect(abweichungVomPlan(m, p, TAG, { start: null, ende: null, zweiterAbschnitt: null }))
      .toMatchObject({ abweichend: true, marken: ["ABSCHNITT2", "DAUER"], dauerMin: -240 });
    expect(abweichungVomPlan(m, p, TAG, { start: null, ende: null, zweiterAbschnitt: { start: "15:00", ende: "19:00" } }))
      .toMatchObject({ abweichend: true, marken: ["ABSCHNITT2"], dauerMin: 0 });
    expect(abweichungVomPlan(m, p, TAG, { start: null, ende: null }))
      .toMatchObject({ abweichend: false, marken: [], dauerMin: 0 });
  });

  it("W45: nachträglich zum geteilten Dienst umgebauter Plan weist neue „wie geplant“-Anfrage ab (409 PLAN_GEAENDERT)", () => {
    const r = stellen(betrieb(), { start: null, ende: null }, "a2");
    expect(r.antrag.abweichung.dauerMin).toBe(0);
    const umgebaut = {
      ...r.mandant,
      dienstarten: [GET, { ...FRUEH, zweiterAbschnitt: { start: "16:00", ende: "20:00" } }],
    };
    const f = freigeben(umgebaut, "a2");
    expect(f).toMatchObject({ status: 409, art: "PLAN_GEAENDERT" });
  });
});

describe("GD2 Server (POST /api/zeit-bestaetigen)", { timeout: 120000 }, () => {
  const WIRT = "127.0.0.1:3000", RAUM = "gd2-selbstauskunft";
  let wurzel, laden, daten, B, sitzungAnlegen, tag, zugang, nr = 0;
  const anfrage = async (pfad, wer, rumpf) => {
    nr += 1;
    const token = (await sitzungAnlegen({ bestand: RAUM, name: `V ${wer}`, rolle: wer === "l1" ? "leitung" : "mitarbeiter", person: wer, betrieb: 0,
      mandantId: "m1", einheit: null, ...(wer === "l1" ? { konto: zugang } : {}) }, 2 * 3600 * 1000)).token;
    const a = await daten(new Request(`http://${WIRT}/api/${pfad}`, { method: "POST", body: JSON.stringify(rumpf),
      headers: { host: WIRT, origin: `http://${WIRT}`, "content-type": "application/json", "x-forwarded-for": `10.16.0.${nr}`,
        authorization: `Bearer ${token}` } }), {});
    return { http: a.status, ...(await a.json()) };
  };
  const gespeichert = async () => (await B.bestandLesen(laden(), RAUM)).bestand.mandanten[0];

  beforeAll(async () => {
    wurzel = await mkdtemp(path.join(tmpdir(), "centric-gd2-"));
    process.env.CENTRIC_DATEN = wurzel;
    process.env.CENTRIC_ABLAGE = "dateien";
    process.env.CENTRIC_PFEFFER = "pfeffer-nur-zum-pruefen-0123456789";
    const { getStore } = await import("../server/lib/ablage.mjs");
    laden = () => getStore({ name: "centric", consistency: "strong" });
    daten = (await import("../server/funktionen/daten.mjs")).default;
    B = await import("../server/lib/bestand.mjs");
    const Z = await import("../server/lib/zeiterfassung.mjs");
    ({ sitzungAnlegen } = await import("../server/lib/sitzungen.mjs"));
    tag = Z.tagePlus(Z.heuteBerlin(), -2);
    await B.bestandSchreiben(laden(), RAUM, { version: 9, mandanten: [betrieb({ abweichungen: { [`a1|${tag}`]: "G" },
      anfragen: [], nachrichten: [] })] }, { durch: "Pruefung" });
    zugang = await alterZugang(laden, { raum: RAUM, person: "l1", rolle: "leitung" });
  }, 60000);
  afterAll(async () => { if (wurzel) await rm(wurzel, { recursive: true, force: true }); });

  it("der Rumpf trägt den zweiten Abschnitt bis in Antrag und Ist", async () => {
    const ohne = await anfrage("zeit-bestaetigen", "a1", { datum: tag, start: "06:00", ende: "12:15", grund: "Übergabe" });
    expect(ohne.http).toBe(422);
    expect((await gespeichert()).erfassung).toEqual({});
    const r = await anfrage("zeit-bestaetigen", "a1", { datum: tag, grund: "Übergabe", ...beide() });
    expect(r.http, r.fehler).toBe(200);
    expect(r.antrag.vorschlag.zweiterAbschnitt).toEqual({ start: "16:00", ende: "20:00" });
    const f = await anfrage("selbstauskunft-entscheiden", "l1", { personId: "a1", datum: tag, antragId: r.antrag.id, entscheidung: "genehmigt" });
    expect(f.http, f.fehler).toBe(200);
    expect((await gespeichert()).erfassung[`a1|${tag}`]).toMatchObject({ start: "06:00", ende: "12:15",
      zweiterAbschnitt: { start: "16:00", ende: "20:00" } });
  });
});

describe("GD2 Oberfläche", () => {
  const text = (el) => renderToStaticMarkup(el).replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
  const mm = (antrag) => ({ personen: [person("a1")], erfassung: { [`a1|${TAG}`]: { start: null, ende: null, bestaetigt: false, selbstauskunft: antrag } } });
  const antragAus = (wert) => stellen(betrieb(), wert).antrag;

  it("Antrag und Freigabe nennen beide Abschnitte bzw. „nicht gearbeitet“", () => {
    const t = text(h(SelbstauskunftFreigabe, { ichId: "l1", m: mm(antragAus(beide())) }));
    expect(t).toContain("06:00–12:15 und 16:00–20:00");
    expect(t).toContain("07:00–11:00 und 16:00–20:00, Pause 30 min");
    expect(text(h(SelbstauskunftStatus, { ich: { id: "a1" }, m: mm(antragAus({ start: "07:00", ende: "11:00", zweiterAbschnitt: null })) })))
      .toContain("07:00–11:00, zweiter Abschnitt nicht gearbeitet");
    expect(text(h(SelbstauskunftFreigabe, { ichId: "l1", m: mm(antragAus({ start: "07:00", ende: "11:00",
      zweiterAbschnitt: { start: "16:00", ende: "19:00" } })) }))).toContain("Zweiter Abschnitt, Dauer");
  });

  it("Eingabe: Vorbelegung mit dem Plan nur am geteilten Dienst, zweites Zeitenpaar, „nicht gearbeitet“", async () => {
    const { abweichendVorgabe, ZweitesPaar, zweiterWert } = await import("../src/ansichten/selbstauskunft.jsx");
    expect(abweichendVorgabe(TAG, FRUEH)).toEqual({ datum: TAG, start: "06:00", ende: "14:00", grund: "" });
    const k = abweichendVorgabe(TAG, GET);
    expect(k).toEqual({ datum: TAG, start: "07:00", ende: "11:00", grund: "", zweiter: { start: "16:00", ende: "20:00" }, ohneZweiten: false });
    expect(zweiterWert(abweichendVorgabe(TAG, FRUEH))).toBeUndefined();
    expect(zweiterWert(k)).toEqual({ start: "16:00", ende: "20:00" });
    expect(zweiterWert({ ...k, ohneZweiten: true })).toBeNull();
    const html = renderToStaticMarkup(h(ZweitesPaar, { wert: k, setWert() {} }));
    expect(html).toContain('value="16:00"');
    expect(html).toContain('value="20:00"');
    expect(html).toContain("Zweiten Abschnitt nicht gearbeitet");
    expect(renderToStaticMarkup(h(ZweitesPaar, { wert: abweichendVorgabe(TAG, FRUEH), setWert() {} }))).toBe("");
  });

  it("der Client schickt das Feld nur, wenn es angegeben ist", async () => {
    const rumpfe = [];
    vi.stubGlobal("fetch", async (_, o) => { rumpfe.push(o.body); return { ok: true, json: async () => ({}) }; });
    try {
      const { zeitBestaetigen } = await import("../src/speicher.js");
      await zeitBestaetigen(TAG, "06:00", "14:00", "x");
      await zeitBestaetigen(TAG, "07:00", "11:00", "x", undefined, null);
      await zeitBestaetigen(TAG, "07:00", "11:00", "x", undefined, { start: "16:00", ende: "20:00" });
    } finally { vi.unstubAllGlobals(); }
    expect(rumpfe[0]).toBe(JSON.stringify({ datum: TAG, start: "06:00", ende: "14:00", grund: "x" }));
    expect(JSON.parse(rumpfe[1]).zweiterAbschnitt).toBeNull();
    expect(JSON.parse(rumpfe[2]).zweiterAbschnitt).toEqual({ start: "16:00", ende: "20:00" });
  });
});
