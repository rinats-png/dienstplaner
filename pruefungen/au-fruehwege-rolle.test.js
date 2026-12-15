/* ==========================================================================
   AU-1 und AU-3 (Stabilisierung 15.12.2026): frühe Wege in daten.mjs

   AU-1  Ein Zugangscode trägt die Rolle „leitung“, die Person im Betrieb ist laut Personalliste aber nur noch
         Beschäftigte. Alle anderen Wege rechnen mit der Rolle der Person (wirksameRolle); vier frühe Wege
         (zugang-sperren, zugaenge-gemeinsam, zugang-br-zustaendigkeit, zugang-br-einheit) prüften die Rolle des
         Codes. Jetzt: wie überall — Beschäftigte bekommen 403, es wird nichts gesperrt.
   AU-3  Wird der Code einer aktiven Person gesperrt, endet auch ihre Push-Anmeldung; eine Zustellung geht danach
         nicht mehr an das Gerät.

   Über die echten Handler mit Wegwerfablage — nur erfundene Testdaten.
   Aufruf: npx vitest run pruefungen/au-fruehwege-rolle.test.js
   ========================================================================== */

import { describe, it, expect, beforeAll, afterAll, beforeEach, vi } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

const post = vi.hoisted(() => ({ pushes: [] }));
vi.mock("../server/lib/webpush.mjs", async (original) => ({
  ...(await original()),
  sendePush: async (anmeldung, titel, text, ziel) => {
    post.pushes.push({ endpoint: anmeldung && anmeldung.endpoint, titel, text, ziel });
    return { ok: true };
  },
}));

vi.setConfig({ testTimeout: 30000, hookTimeout: 60000 });

const WIRT = "127.0.0.1:3000";
let wurzel, laden, daten, zustellung, K, ablageSchluessel, B, V;
let nr = 0, lauf = 0;

const anfrage = async (handler, pfad, { methode = "POST", rumpf, token } = {}) => {
  nr += 1;
  const kopf = { host: WIRT, origin: `http://${WIRT}`, "x-forwarded-for": `10.31.${Math.floor(nr / 250)}.${nr % 250}` };
  if (methode !== "GET") kopf["content-type"] = "application/json";
  if (token) kopf.authorization = `Bearer ${token}`;
  const a = await handler(new Request(`http://${WIRT}${pfad}`, { method: methode, headers: kopf,
    ...(methode === "GET" ? {} : { body: JSON.stringify(rumpf || {}) }) }), {});
  const text = await a.text();
  let d = {}; try { d = JSON.parse(text); } catch { /* leer */ }
  return { status: a.status, roh: text, ...d };
};

const person = (id, rolle, extra = {}) => ({ id, vorname: `Test${id}`, nachname: `Person${id}`, rolle, bereich: "e1",
  status: "aktiv", zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }], ...extra });
const betrieb = (id, personen) => ({ id, name: `Testbetrieb ${id}`, status: "aktiv", tarif: "pro", einheiten: [{ id: "e1" }],
  standorte: [], dienstarten: [{ id: "F", name: "F" }], personen,
  abweichungen: {}, anfragen: [], notrufe: [], nachrichten: [], dienstbuch: [], abwesenheiten: [] });
/* „ah“: war Leitung, ist laut Personalliste jetzt Beschäftigte; ihr Code trägt noch „leitung“. */
const bestand = () => ({ version: 9, stand: 1, session: null, mandanten: [
  betrieb("m-a", [person("al", "leitung"), person("al2", "leitung"), person("ah", "mitarbeiter"), person("am", "mitarbeiter"),
    person("ar", "betriebsrat", { bereich: "ALLE" })]),
] });

let RAUM, C;
const codes = () => {
  const n = String(lauf).padStart(4, "0");
  return { al: `AUF1-LEIT-${n}`, al2: `AUF2-LEIT-${n}`, ah: `AUF3-HERA-${n}`, am: `AUF4-MITA-${n}`, br: `AUF5-BRAT-${n}` };
};
const anlegen = (code, rolle, personId, extra = {}) => K.kontoSchreiben(laden(), ablageSchluessel(code), {
  name: "Test", bestand: RAUM, rolle, person: personId, betrieb: 0, mandantId: "m-a", demo: false,
  angelegt: "2026-01-01T00:00:00.000Z", ...extra });
const anmelden = async (code) => {
  const a = await anfrage(daten, "/api/anmelden", { rumpf: { zugangscode: code } });
  expect(a.token, a.roh).toBeTruthy();
  return a.token;
};
const konto = (code) => K.kontoLesenStreng(laden(), ablageSchluessel(code));
const gesperrt = async (code) => !!(await konto(code)).gesperrt;
const sperren = (token, rumpf) => anfrage(daten, "/api/zugang-sperren", { token, rumpf });

const SCHALTER = ["CENTRIC_BR_GELTUNG_SERVER", "CENTRIC_BR_ZUSTAENDIGKEIT_VORBEREITUNG"];

beforeAll(async () => {
  wurzel = await mkdtemp(path.join(tmpdir(), "centric-au-frueh-"));
  process.env.CENTRIC_DATEN = wurzel;
  process.env.CENTRIC_ABLAGE = "dateien";
  process.env.CENTRIC_PFEFFER = "pfeffer-nur-zum-pruefen-0123456789";
  process.env.CENTRIC_ZUSTELL_BACKOFF = "0,0";
  for (const s of SCHALTER) process.env[s] = "true";
  const { getStore } = await import("../server/lib/ablage.mjs");
  laden = () => getStore({ name: "centric", consistency: "strong" });
  const schutz = await import("../server/lib/schutz.mjs");
  for (const art of Object.keys(schutz.GRENZEN)) schutz.GRENZEN[art] = { ...schutz.GRENZEN[art], versuche: 100000 };
  daten = (await import("../server/funktionen/daten.mjs")).default;
  zustellung = (await import("../server/funktionen/zustellung.mjs")).default;
  K = await import("../server/lib/konten.mjs");
  ({ ablageSchluessel } = await import("../server/lib/codes.mjs"));
  B = await import("../server/lib/bestand.mjs");
  V = await import("../server/lib/versand.mjs");
});
afterAll(async () => {
  for (const s of SCHALTER) delete process.env[s];
  await rm(wurzel, { recursive: true, force: true });
});

beforeEach(async () => {
  lauf += 1;
  RAUM = `au-frueh-${lauf}`;
  C = codes();
  post.pushes.length = 0;
  await B.bestandSchreiben(laden(), RAUM, bestand(), { durch: "Pruefung" });
  await anlegen(C.al, "leitung", "al");
  await anlegen(C.al2, "leitung", "al2");
  await anlegen(C.ah, "leitung", "ah");            // Code: Leitung, Person: Beschäftigte
  await anlegen(C.am, "mitarbeiter", "am");
  await anlegen(C.br, "betriebsrat", null);
});

describe("AU-1: frühe Wege rechnen mit der Rolle der Person, nicht mit der des Codes", () => {
  it("Gegenprobe: die Leitung (Person und Code) darf wie bisher sperren und die Codeliste lesen", async () => {
    const t = await anmelden(C.al);
    const g = await anfrage(daten, "/api/zugaenge-gemeinsam", { methode: "GET", token: t });
    expect(g.status, g.roh).toBe(200);
    const r = await sperren(t, { code: C.am });
    expect(r.status, r.roh).toBe(200);
    expect(r.gesperrt).toBe(1);
    expect(await gesperrt(C.am)).toBe(true);
  });

  it("zugang-sperren: Leitungscode mit inzwischen beschäftigter Person sperrt niemanden (403)", async () => {
    const t = await anmelden(C.ah);
    for (const rumpf of [{ alleDesBetriebs: true }, { code: C.al }, { code: C.am }, { kennung: ablageSchluessel(C.al).slice(-8) },
      { eigenenSperren: true }]) {
      const r = await sperren(t, rumpf);
      expect(r.status, `${JSON.stringify(Object.keys(rumpf))} ${r.roh}`).toBe(403);
    }
    for (const c of [C.al, C.al2, C.ah, C.am, C.br]) expect(await gesperrt(c), c).toBe(false);
    /* Die echte Leitung ist weiter angemeldet und anmeldbar. */
    const tl = await anmelden(C.al);
    expect((await anfrage(daten, "/api/bestand", { methode: "GET", token: tl })).status).toBe(200);
  });

  it("zugaenge-gemeinsam: Leitungscode mit inzwischen beschäftigter Person liest die Liste nicht (403)", async () => {
    const t = await anmelden(C.ah);
    const g = await anfrage(daten, "/api/zugaenge-gemeinsam", { methode: "GET", token: t });
    expect(g.status, g.roh).toBe(403);
    expect(g.roh).not.toMatch(/codes|kennung/i);
  });

  it("zugang-br-zustaendigkeit und zugang-br-einheit (mit Schalter): 403 statt Fachprüfung", async () => {
    const th = await anmelden(C.ah);
    const kurz = ablageSchluessel(C.br).slice(-8);
    for (const [pfad, rumpf] of [["/api/zugang-br-zustaendigkeit", { kennung: kurz, einheit: "e1" }],
      ["/api/zugang-br-einheit", { kennung: kurz, einheit: "e1" }]]) {
      const r = await anfrage(daten, pfad, { token: th, rumpf });
      expect(r.status, `${pfad} ${r.roh}`).toBe(403);
      expect((await konto(C.br)).zustaendigkeitVorbereitet, pfad).toBeUndefined();
    }
    /* Die echte Leitung kommt an der Rollenprüfung vorbei (Fachantwort, nie 403 „ohne Recht“). */
    const tl = await anmelden(C.al);
    for (const pfad of ["/api/zugang-br-zustaendigkeit", "/api/zugang-br-einheit"]) {
      const r = await anfrage(daten, pfad, { token: tl, rumpf: { kennung: kurz, einheit: "e1" } });
      expect(r.status, `${pfad} ${r.roh}`).not.toBe(403);
    }
  });

  it("eine echte Beschäftigte bekommt an denselben Wegen weiter 403", async () => {
    const t = await anmelden(C.am);
    expect((await sperren(t, { alleDesBetriebs: true })).status).toBe(403);
    expect((await anfrage(daten, "/api/zugaenge-gemeinsam", { methode: "GET", token: t })).status).toBe(403);
  });
});

describe("AU-3: Sperre des Codes beendet die Push-Anmeldung der Person", () => {
  const ANM = { anmeldung: { endpoint: "https://push.example/au3-geraet", keys: { p256dh: "BAbc_-12=", auth: "xy_-9" } } };
  const nachricht = (id) => ({ id, personId: "am", art: "planGeaendert", titel: "T", text: "X", ziel: "meine",
    zeit: "x", erstellt: new Date().toISOString(), gelesen: false, dringend: false });
  const regPush = async () => (await laden().get(V.pushSchluessel(RAUM, "m-a", "am"), { type: "json" }).catch(() => null)) || null;
  const zustellen = async (id) => {
    const g = await B.bestandLesen(laden(), RAUM);
    const m = g.bestand.mandanten.find((x) => x.id === "m-a");
    m.nachrichten = [...(m.nachrichten || []), nachricht(id)];
    await V.zustellen(laden(), { raum: RAUM, bestand: g.bestand, m, ids: [id] });
  };

  it("Gegenprobe: ohne Sperre geht die Mitteilung an das Gerät", async () => {
    const tm = await anmelden(C.am);
    expect((await anfrage(zustellung, "/zustellung/anmelden", { token: tm, rumpf: ANM })).status).toBe(200);
    expect(await regPush()).toBeTruthy();
    await zustellen("au3-n0");
    expect(post.pushes.length).toBe(1);
  });

  it("nach der Sperre ist die Anmeldung weg und kein Gerät bekommt mehr eine Mitteilung", async () => {
    const tm = await anmelden(C.am);
    expect((await anfrage(zustellung, "/zustellung/anmelden", { token: tm, rumpf: ANM })).status).toBe(200);
    expect(await regPush()).toBeTruthy();
    const tl = await anmelden(C.al);
    const r = await sperren(tl, { code: C.am });
    expect(r.status, r.roh).toBe(200);
    expect(await gesperrt(C.am)).toBe(true);
    expect(await regPush()).toBeNull();
    await zustellen("au3-n1");
    expect(post.pushes.length).toBe(0);
  });

  it("die Sperre aller Codes des Betriebs räumt die Anmeldungen aller betroffenen Personen", async () => {
    const tm = await anmelden(C.am);
    await anfrage(zustellung, "/zustellung/anmelden", { token: tm, rumpf: ANM });
    const tl = await anmelden(C.al);
    const r = await sperren(tl, { alleDesBetriebs: true });
    expect(r.status, r.roh).toBe(200);
    expect(await regPush()).toBeNull();
  });

  it("die Anmeldung einer Person, deren Code NICHT gesperrt wird, bleibt bestehen", async () => {
    const tm = await anmelden(C.am);
    await anfrage(zustellung, "/zustellung/anmelden", { token: tm, rumpf: ANM });
    const tl = await anmelden(C.al);
    expect((await sperren(tl, { code: C.al2 })).status).toBe(200);
    expect(await regPush()).toBeTruthy();
  });
});
