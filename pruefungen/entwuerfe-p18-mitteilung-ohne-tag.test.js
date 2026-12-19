/* Planmitteilungen aus Vergabe und Tausch für einen Tag in einem nicht freigegebenen Monat: Die Sicht verbirgt den Plan,
   also dürfen auch Mitteilung, Mail und Push ihn nicht zeigen. Echte Client-Aktionen, echte Handler; Post und Push ersetzt. */
import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { aktionenAusschreibung } from "../src/app/aktionen/ausschreibung.js";
import { aktionenAssistenz } from "../src/app/aktionen/assistenz.js";
import { betrifftEntwurf } from "../server/lib/entwurfsmitteilung.mjs";

const post = vi.hoisted(() => ({ mails: [], pushes: [] }));
vi.mock("../server/lib/post.mjs", async (original) => ({ ...(await original()),
  sendeMail: async (an) => { post.mails.push(an); return { ok: true }; } }));
vi.mock("../server/lib/webpush.mjs", async (original) => ({ ...(await original()),
  sendePush: async (a) => { post.pushes.push(a && a.endpoint); return { ok: true }; } }));

const WIRT = "127.0.0.1:3000";
const ENTWURF = "2099-05-05", FREI = "2099-06-09";
let wurzel, laden, daten, zustellung, V, nr = 0;
const T = {};
const anfrage = async (handler, pfad, { methode = "POST", rumpf, token } = {}) => {
  nr += 1;
  const kopf = { host: WIRT, origin: `http://${WIRT}`, "x-forwarded-for": `10.9.0.${nr % 250}` };
  if (methode !== "GET") kopf["content-type"] = "application/json";
  if (token) kopf.authorization = `Bearer ${token}`;
  const a = await handler(new Request(`http://${WIRT}${pfad}`, { method: methode, headers: kopf,
    ...(methode === "GET" ? {} : { body: JSON.stringify(rumpf || {}) }) }), {});
  const text = await a.text();
  let d = {}; try { d = JSON.parse(text); } catch { /* leer */ }
  return { status: a.status, text, ...d };
};
const lies = (t) => anfrage(daten, "/api/bestand", { methode: "GET", token: t });
/** Die Planung führt eine echte Client-Aktion auf ihrem Stand aus und speichert; Ergebnis: die neuen Mitteilungen. */
async function planung(aktion) {
  const r = await lies(T.p1);
  const b = JSON.parse(JSON.stringify(r.bestand));
  const bekannt = new Set((b.mandanten[0].nachrichten || []).map((n) => n.id));
  aktion({ mUpd: (fn) => { b.mandanten[0] = fn(b.mandanten[0]); }, melde: () => {}, wer: () => "Planung",
    ref: { current: null }, sitz: { rolle: "planer", bereich: "ALLE", person: { id: "p1", vorname: "Vp1", nachname: "Np1" } } });
  const neu = b.mandanten[0].nachrichten.filter((n) => !bekannt.has(n.id));
  const w = await anfrage(daten, "/api/bestand", { methode: "PUT", token: T.p1, rumpf: { bestand: b, etag: r.etag, durch: "Test" } });
  expect(w.status, w.text).toBe(200);
  return neu;
}
const vergabe = (asId) => planung((k) => aktionenAusschreibung(k).vergibSchicht(asId, "a1", {}));
const tausch = (id) => planung((k) => aktionenAssistenz(k).tauschZuteilen(id, "a2", {}));
const sichtbar = async (t) => (await lies(t)).bestand.mandanten[0].nachrichten.map((n) => n.id);
const zustellen = async (id) => {
  const r = await anfrage(zustellung, "/zustellung/senden", { token: T.p1, rumpf: { nachrichten: [id] } });
  expect(r.status, r.text).toBe(200);
  return laden().get(V.statusSchluessel("mtag", "m-a", id, "mail"), { type: "json" });
};

beforeAll(async () => {
  wurzel = await mkdtemp(path.join(tmpdir(), "centric-mtag-"));
  process.env.CENTRIC_DATEN = wurzel;
  process.env.CENTRIC_ABLAGE = "dateien";
  process.env.CENTRIC_PFEFFER = "pfeffer-nur-zum-pruefen-0123456789";
  const { getStore } = await import("../server/lib/ablage.mjs");
  laden = () => getStore({ name: "centric", consistency: "strong" });
  daten = (await import("../server/funktionen/daten.mjs")).default;
  zustellung = (await import("../server/funktionen/zustellung.mjs")).default;
  V = await import("../server/lib/versand.mjs");
  const { kontoSchreiben } = await import("../server/lib/konten.mjs");
  const { ablageSchluessel } = await import("../server/lib/codes.mjs");
  const B = await import("../server/lib/bestand.mjs");
  const person = (id, rolle) => ({ id, vorname: `V${id}`, nachname: `N${id}`, rolle, bereich: "e1", email: `${id}@x.de`,
    zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }], abschnitte: [] });
  const schicht = (id, datum) => ({ id, datum, dienstId: "F", status: "offen", bewerbungen: [{ personId: "a1" }] });
  const anfr = (id, von) => ({ id, personId: "a1", typ: "tausch", art: "tausch", status: "offen", von, bis: von, interessenten: ["a2"] });
  await B.bestandSchreiben(laden(), "mtag", { version: 9, mandanten: [{ id: "m-a", name: "A", einheiten: [{ id: "e1", versatzTage: 0 }],
    zyklus: { wochen: 1, tage: ["-", "-", "-", "-", "-", "-", "-"] }, standorte: [], abwesenheiten: [], aenderungen: [],
    dienstarten: [{ id: "F", name: "Früh", kurz: "F", start: "06:00", ende: "14:00", pause: 30 }],
    einstellungen: { planFreigabePflicht: true }, freigaben: { "2099-06": { stand: 1 } },
    personen: [person("p1", "planer"), person("a1", "mitarbeiter"), person("a2", "mitarbeiter")],
    abweichungen: { [`a1|${ENTWURF}`]: "F", [`a1|${FREI}`]: "F" }, notrufe: [],
    ausschreibungen: [schicht("as-e", "2099-05-12"), schicht("as-f", "2099-06-16")],
    anfragen: [anfr("t-e", ENTWURF), anfr("t-f", FREI)],
    nachrichten: [] }] }, { durch: "Pruefung" });
  for (const [kurz, code, rolle] of [["p1", "MTAG-PPPP-0001", "planer"], ["a1", "MTAG-AAAA-0002", "mitarbeiter"], ["a2", "MTAG-AAAA-0003", "mitarbeiter"]]) {
    await kontoSchreiben(laden(), ablageSchluessel(code), { name: kurz, bestand: "mtag", rolle, person: kurz, betrieb: 0,
      mandantId: "m-a", angelegt: "2026-01-01T00:00:00.000Z" });
    const a = await anfrage(daten, "/api/anmelden", { rumpf: { zugangscode: code } });
    expect(a.token, a.text).toBeTruthy();
    T[kurz] = a.token;
  }
});
afterAll(async () => { await rm(wurzel, { recursive: true, force: true }); });

describe("Vergabe und Tausch in einem nicht freigegebenen Monat", () => {
  for (const [name, aktion, wer, entwurf, frei] of [["Vergabe", vergabe, "a1", "as-e", "as-f"], ["Tausch", tausch, "a2", "t-e", "t-f"]]) {
    const planmitteilung = async (id) => (await aktion(id)).find((n) => n.personId === wer && n.art === "planGeaendert");
    it(`${name}: Entwurfstag — nicht in der Sicht, keine Mail; die Planung behält die Mitteilung`, async () => {
      const n = await planmitteilung(entwurf);
      expect(n).toBeTruthy();
      expect(n.tag).toMatch(/^2099-05-/);
      expect(await sichtbar(T[wer])).not.toContain(n.id);
      expect(await zustellen(n.id)).toMatchObject({ status: "uebersprungen", grund: "entwurf" });
      expect(post.mails).not.toContain(`${wer}@x.de`);
      expect(await sichtbar(T.p1)).toContain(n.id);
    });
    it(`${name}: freigegebener Monat — Mitteilung und Mail wie bisher`, async () => {
      const n = await planmitteilung(frei);
      expect(await sichtbar(T[wer])).toContain(n.id);
      expect((await zustellen(n.id)).status).toBe("gesendet");
      expect(post.mails).toContain(`${wer}@x.de`);
    });
  }
});

describe("Mitteilungen ohne tag (Altbestand, älterer Seitenstand)", () => {
  const alt = (titel, erstellt = "2098-12-20T10:00:00.000Z", art = "planGeaendert") => ({ id: "n-alt", personId: "a1", art, titel, erstellt });
  const m = { einstellungen: { planFreigabePflicht: true }, freigaben: { "2099-06": { stand: 1 } } };
  const haelt = (n, heute = "2099-01-02", rolle = "mitarbeiter") => betrifftEntwurf(m, n, { rolle }, heute);

  it("gespeichert ohne tag: Entwurfstag verborgen, freigegebener Monat sichtbar", async () => {
    const lege = async (datum) => (await planung((k) => k.mUpd((x) => ({ ...x, nachrichten: [{ id: `n-alt-${datum}`,
      personId: "a1", art: "planGeaendert", titel: `Du hast die Schicht am ${datum}`, text: "Früh", ziel: "meine",
      erstellt: new Date("2099-01-02T00:00:00Z").toISOString(), gelesen: false }, ...x.nachrichten] }))))[0].id;
    const entwurf = await lege("05.05."), frei = await lege("09.06.");
    const da = await sichtbar(T.a1);
    expect(da).not.toContain(entwurf);
    expect(da).toContain(frei);
  });
  it("Jahr aus dem Anlegezeitpunkt, auch über den Jahreswechsel; beide festen Titel", () => {
    expect(haelt(alt("Du hast die Schicht am 05.01."))).toBe(true);
    expect(haelt(alt("Tausch am 05.01. bestätigt"))).toBe(true);
    /* kurz vor dem Anlegen: dasselbe Jahr, also vorbei und kein Entwurf */
    expect(haelt(alt("Tausch am 15.12. bestätigt"))).toBe(false);
  });
  it("sichtbar: heute und früher, freigegeben, Planung, andere Titel und Arten", () => {
    expect(haelt(alt("Du hast die Schicht am 05.01."), "2099-01-05")).toBe(false);
    expect(haelt(alt("Du hast die Schicht am 09.06."))).toBe(false);
    expect(haelt(alt("Du hast die Schicht am 05.01."), "2099-01-02", "planer")).toBe(false);
    expect(haelt(alt("Krankmeldung: A B"))).toBe(false);
    expect(haelt(alt("Tausch am 05.01. bestätigt", undefined, "antragEntschieden"))).toBe(false);
  });
});
