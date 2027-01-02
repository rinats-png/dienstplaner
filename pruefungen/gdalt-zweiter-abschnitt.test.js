/* ==========================================================================
   GD2-Altbestand — freigegebene „abweichend“-Angaben ohne zweiten Abschnitt

   Befund: Vor GD2 nannte die abweichende Angabe am geteilten Dienst nur den ersten Abschnitt; freigegeben zählt nur dieser
   (06:00–12:15 = 5,75 h statt 9,75 h). Gespeicherte Einträge werden nicht umgeschrieben. Leitung und Planung sehen die Fälle
   (GET /api/zweiter-abschnitt-offen, nur lesend) und ziehen sie über den vorhandenen Speicherweg nach.
   Nur synthetische Daten.
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { ALT_ANGELEGT, alterZugang } from "./entscheidende-alt.mjs";
import { erfassungZweiterAbschnittFehler } from "../server/lib/gestalt.mjs";
import { zweiterAbschnittNachzuholen } from "../server/lib/selbstauskunft.mjs";
import { istZeitFuer } from "../server/lib/istdaten.mjs";
import { ZweiterAbschnittOffen, nachholFehler } from "../src/ansichten/korrekturoffene.jsx";
import { aktionenPlan } from "../src/app/aktionen/plan.js";

const TAG = "2026-11-03";
const GET = { id: "G", name: "Geteilt", start: "07:00", ende: "11:00", pause: 30, zweiterAbschnitt: { start: "16:00", ende: "20:00" } };
const FRUEH = { id: "F", name: "Früh", start: "06:00", ende: "14:00", pause: 30 };
const person = (id, rolle = "mitarbeiter") => ({ id, vorname: `V${id}`, nachname: `N${id}`, rolle, bereich: "e1", status: "aktiv",
  geburtstag: "1985-01-01", wochenstunden: 40, zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }], angelegtAm: ALT_ANGELEGT });
/* Der Eintrag, wie ihn die Freigabe vor GD2 hinterlassen hat. */
const alt = (vorschlag = { start: "06:00", ende: "12:15" }, extra = {}) => ({ start: vorschlag.start, ende: vorschlag.ende, bestaetigt: true,
  grund: "Übergabe", ...extra, selbstauskunft: { id: "sa-1", status: "genehmigt", gestellt: "2026-11-04T09:00:00.000Z",
    von: { personId: "a1", name: null, rolle: "mitarbeiter" }, wieGeplant: false, vorschlag, grund: "Übergabe", stempel: "keiner",
    abweichung: { abweichend: true, marken: ["BEGINN"], plan: { dienst: "Geteilt", start: "07:00", ende: "11:00", pause: 30 } },
    entschieden: { durch: { personId: "l1", name: null, rolle: "leitung" }, wann: "2026-11-04T10:00:00.000Z" } } });
const betrieb = (extra = {}) => ({ id: "m1", name: "Haus", einheiten: [{ id: "e1", name: "WB 1" }], einstellungen: { ruhezeit: 11 },
  dienstarten: [GET, FRUEH], personen: [person("l1", "leitung"), person("a1"), person("a2"), person("s1", "subplaner"), person("b1", "betriebsrat")],
  abweichungen: { [`a1|${TAG}`]: "G", [`a2|${TAG}`]: "F" }, abwesenheiten: [], erfassung: { [`a1|${TAG}`]: alt() }, einstempeln: {}, ...extra });
const mit = (eintrag) => betrieb({ erfassung: { [`a1|${TAG}`]: eintrag } });

describe("GD2-Altbestand: Erkennung (nur lesend)", () => {
  it("findet den Fall mit Person, Tag und geplantem zweiten Abschnitt, ohne etwas zu ändern", () => {
    const m = betrieb(), vorher = JSON.stringify(m);
    expect(zweiterAbschnittNachzuholen(m)).toEqual([{ personId: "a1", datum: TAG, start: "06:00", ende: "12:15",
      plan: { start: "16:00", ende: "20:00" } }]);
    expect(JSON.stringify(m)).toBe(vorher);
  });

  const sa = (e, aenderung) => ({ ...e, selbstauskunft: { ...e.selbstauskunft, ...aenderung } });
  it.each([
    ["mit zweitem Abschnitt", alt(undefined, { zweiterAbschnitt: { start: "16:00", ende: "20:00" } })],
    ["ausdrücklich nicht gearbeitet (null am Vorschlag)", alt({ start: "06:00", ende: "12:15", zweiterAbschnitt: null })],
    ["wie geplant", sa(alt(), { wieGeplant: true })],
    ["nicht freigegeben", sa(alt(), { status: "offen" })],
    ["später korrigiert (Kennzeichen)", alt(undefined, { korrigiert: true })],
    ["später geändert (andere Zeit)", { ...alt(), ende: "12:00" }],
    ["ohne Selbstauskunft", { start: "06:00", ende: "12:15", bestaetigt: true }],
  ])("kein Fall: %s", (_, eintrag) => expect(zweiterAbschnittNachzuholen(mit(eintrag))).toEqual([]));

  it("kein Fall am ungeteilten Dienst", () => {
    expect(zweiterAbschnittNachzuholen(betrieb({ abweichungen: { [`a1|${TAG}`]: "F" } }))).toEqual([]);
  });
});

describe("GD2-Altbestand: Server und Korrekturweg", { timeout: 120000 }, () => {
  const WIRT = "127.0.0.1:3000", RAUM = "gdalt-raum";
  let wurzel, laden, daten, B, sitzungAnlegen, zugang, nr = 0;
  const token = async (wer, rolle) => (await sitzungAnlegen({ bestand: RAUM, name: `V ${wer}`, rolle, person: wer, betrieb: 0,
    mandantId: "m1", einheit: rolle === "subplaner" ? "e1" : null, ...(wer === "l1" ? { konto: zugang } : {}) }, 2 * 3600 * 1000)).token;
  const anfrage = async (pfad, t, methode = "GET", rumpf) => {
    nr += 1;
    const a = await daten(new Request(`http://${WIRT}${pfad}`, { method: methode, ...(rumpf ? { body: JSON.stringify(rumpf) } : {}),
      headers: { host: WIRT, origin: `http://${WIRT}`, "content-type": "application/json", "x-forwarded-for": `10.17.0.${nr}`,
        ...(t ? { authorization: `Bearer ${t}` } : {}) } }), {});
    return { http: a.status, ...(await a.json()) };
  };
  const roh = async () => (await B.bestandLesen(laden(), RAUM)).bestand;

  beforeAll(async () => {
    wurzel = await mkdtemp(path.join(tmpdir(), "centric-gdalt-"));
    process.env.CENTRIC_DATEN = wurzel;
    process.env.CENTRIC_ABLAGE = "dateien";
    process.env.CENTRIC_PFEFFER = "pfeffer-nur-zum-pruefen-0123456789";
    const { getStore } = await import("../server/lib/ablage.mjs");
    laden = () => getStore({ name: "centric", consistency: "strong" });
    daten = (await import("../server/funktionen/daten.mjs")).default;
    B = await import("../server/lib/bestand.mjs");
    ({ sitzungAnlegen } = await import("../server/lib/sitzungen.mjs"));
    const fremd = { ...betrieb(), id: "m2", erfassung: { [`a1|2026-11-10`]: alt() }, abweichungen: { "a1|2026-11-10": "G" } };
    await B.bestandSchreiben(laden(), RAUM, { version: 9, mandanten: [betrieb({ anfragen: [], nachrichten: [] }), fremd] }, { durch: "Pruefung" });
    zugang = await alterZugang(laden, { raum: RAUM, person: "l1", rolle: "leitung" });
  }, 60000);
  afterAll(async () => { if (wurzel) await rm(wurzel, { recursive: true, force: true }); });

  it("nur Leitung und Planung, nur der eigene Betrieb, nichts geschrieben", async () => {
    const vorher = JSON.stringify(await roh());
    const r = await anfrage("/api/zweiter-abschnitt-offen", await token("l1", "leitung"));
    expect(r.http, r.fehler).toBe(200);
    expect(r.faelle.map((f) => `${f.personId}|${f.datum}`)).toEqual([`a1|${TAG}`]);
    for (const [wer, rolle] of [["a1", "mitarbeiter"], ["s1", "subplaner"], ["b1", "betriebsrat"]]) {
      const n = await anfrage("/api/zweiter-abschnitt-offen", await token(wer, rolle));
      expect(n.http, rolle).toBe(403);
      expect(n.faelle).toBeUndefined();
    }
    expect((await anfrage("/api/zweiter-abschnitt-offen", null)).http).toBe(401);
    expect(JSON.stringify(await roh())).toBe(vorher);
  });

  it("Korrektur über die vorhandene Aktion: Server nimmt an, Antrag bleibt, beide Abschnitte zählen, Fall ist weg", async () => {
    const t = await token("l1", "leitung");
    const g = await anfrage("/api/bestand", t);
    expect(g.http, g.fehler).toBe(200);
    let m = g.bestand.mandanten[0];
    const std = () => istZeitFuer(m, m.personen.find((p) => p.id === "a1"), TAG, GET).std;
    expect(std()).toBe(5.75);                                                     // Befund: 16–20 Uhr fehlen
    const akt = aktionenPlan({ sitz: { mandant: m, person: { id: "l1" } }, mUpd: (f) => { m = f(m); } });
    await akt.bestaetigeZeit("a1", TAG, "06:00", "12:15", "Zweiten Abschnitt nachgetragen", { start: "16:00", ende: "20:00" }, "30");
    expect(std()).toBe(9.75);
    const p = await anfrage("/api/bestand", t, "PUT", { bestand: { ...g.bestand, mandanten: [m] }, etag: g.etag });
    expect(p.http, `${p.fehler} ${p.text}`).toBe(200);
    const e = (await roh()).mandanten[0].erfassung[`a1|${TAG}`];
    expect(e).toMatchObject({ start: "06:00", ende: "12:15", bestaetigt: true, korrigiert: true, pause: 30,
      zweiterAbschnitt: { start: "16:00", ende: "20:00" } });
    expect(e.selbstauskunft).toEqual(alt().selbstauskunft);
    expect((await anfrage("/api/zweiter-abschnitt-offen", t)).faelle).toEqual([]);
  });
});

describe("GD2-Altbestand: Oberfläche", () => {
  const fall = { personId: "a1", datum: TAG, start: "06:00", ende: "12:15", plan: { start: "16:00", ende: "20:00" } };
  const html = (props) => renderToStaticMarkup(h(ZweiterAbschnittOffen, { sitz: { mandant: betrieb(), person: person("l1", "leitung"), rolle: "leitung" },
    akt: { bestaetigeZeit() {} }, ...props }));
  const text = (s) => s.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();

  it("ohne Fälle erscheint nichts", () => expect(html({})).toBe(""));

  it("Person, Datum, geplanter zweiter Abschnitt und Knopf; ohne Inline-Stil im Block", () => {
    const s = html({ start: [fall] });
    expect(text(s)).toContain("Va1 Na1");
    expect(text(s)).toContain("zweiter Abschnitt laut Plan 16:00–20:00");
    expect(text(s)).toContain("Korrigieren");
    expect(s.replace(/<button[\s\S]*?<\/button>/g, "")).not.toContain("style=");
  });

  it("abgeschlossener Monat und eigene Zeit: nur Anzeige", () => {
    const zu = renderToStaticMarkup(h(ZweiterAbschnittOffen, { sitz: { mandant: betrieb({ monatsabschluss: { "2026-11": { abgeschlossen: true } } }),
      person: person("l1", "leitung"), rolle: "leitung" }, akt: { bestaetigeZeit() {} }, start: [fall] }));
    expect(text(zu)).toContain("Monat abgeschlossen");
    expect(zu).not.toContain("<button");
    const eigen = html({ sitz: { mandant: betrieb(), person: person("a1", "leitung"), rolle: "leitung" }, start: [fall] });
    expect(text(eigen)).toContain("korrigiert eine andere Person");
    expect(eigen).not.toContain("<button");
  });

  it("ohne Recht oder nach der Korrektur erscheint nichts; die Lage wird vor dem Speichern geprüft", () => {
    expect(html({ sitz: { mandant: betrieb(), person: person("a2"), rolle: "mitarbeiter" }, start: [fall] })).toBe("");
    expect(html({ sitz: { mandant: mit(alt(undefined, { korrigiert: true })), person: person("l1", "leitung"), rolle: "leitung" }, start: [fall] })).toBe("");
    const v = { start: "06:00", ende: "12:15", pause: "" };
    expect(nachholFehler(TAG, { ...v, zweiterAbschnitt: { start: "11:00", ende: "20:00" } })).toMatch(/hinter dem ersten/);
    expect(nachholFehler(TAG, { ...v, zweiterAbschnitt: { start: "16:00", ende: "20:00" } })).toBeNull();
    expect(nachholFehler(TAG, { ...v, zweiterAbschnitt: null })).toBeNull();
  });

  it("über Mitternacht bei Plan am selben Tag: die Oberfläche weist ab, was das Speichern des Servers abweist", () => {
    const v = { start: "06:00", ende: "10:00", pause: "", zweiterAbschnitt: { start: "16:00", ende: "01:00" } };
    const eintrag = { ...alt(), start: v.start, ende: v.ende, zweiterAbschnitt: v.zweiterAbschnitt };
    const server = erfassungZweiterAbschnittFehler({ mandanten: [mit(eintrag)] }, { mandanten: [betrieb()] });
    expect(server.code).toBe("ZWEITER_ABSCHNITT_UNGUELTIG");
    const oben = nachholFehler(TAG, v, { m: betrieb(), personId: "a1" });
    expect(oben).toMatch(/über Mitternacht/);
    expect(server.grund).toBe(`${oben} (Ist-Zeit ${TAG})`);
    /* Plan reicht über Mitternacht: beide nehmen an. */
    const nachts = { dienstarten: [{ ...GET, zweiterAbschnitt: { start: "18:00", ende: "02:00" } }, FRUEH] };
    expect(nachholFehler(TAG, v, { m: betrieb(nachts), personId: "a1" })).toBeNull();
    expect(erfassungZweiterAbschnittFehler({ mandanten: [{ ...mit(eintrag), ...nachts }] }, { mandanten: [betrieb(nachts)] })).toBeNull();
    /* Gestempelter Tag: Die Stempelkorrektur kennt die Regel nicht und antwortet selbst — nicht strenger als sie. */
    const gestempelt = betrieb({ einstempeln: { [`a1|${TAG}`]: { start: "06:00", ende: "10:00" } } });
    expect(nachholFehler(TAG, v, { m: gestempelt, personId: "a1" })).toBeNull();
  });

  it("toleriert null-Werte und fehlende Objekte in der offenen Liste ohne Absturz", () => {
    const leitSitz = { mandant: mit(alt()), person: person("l1", "leitung"), rolle: "leitung" };
    expect(html({ sitz: leitSitz, start: null })).toBe("");
    expect(html({ sitz: leitSitz, start: [null, undefined, fall] })).toContain("1 freigegebene Zeit ohne zweiten Abschnitt");
  });
});
