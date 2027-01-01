/* ==========================================================================
   W14 — Löschvorschau und gebundene Bestätigung (lib/loeschvorschau.mjs, /api/raum-loeschen-vorschau, /api/raum-loeschen)

   Gelöscht wird nur mit dem Stand genau der gezeigten Vorschau; ein Raum, der nicht eindeutig Demo- oder Testraum ist,
   erscheint als echter Kundenraum und verlangt „KUNDENRAUM <raum>“. Nur synthetische Daten.
   ========================================================================== */

import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import { mkdtemp, rm, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { loeschVorschau, GEZAEHLT, FLUECHTIG } from "../server/lib/loeschvorschau.mjs";

vi.setConfig({ testTimeout: 60000 });

const WIRT = "127.0.0.1:3000";
const OP = "WEVI-BTRB-0001", LEITUNG = "WEVI-LEIT-0001";
let wurzel, laden, daten, konten, B, ablage, spur, nr = 0;

const rufen = async (pfad, { rumpf, token } = {}) => {
  nr += 1;
  const kopf = { host: WIRT, origin: `http://${WIRT}`, "content-type": "application/json", "x-forwarded-for": `10.14.${Math.floor(nr / 250)}.${nr % 250}` };
  if (token) kopf.authorization = `Bearer ${token}`;
  const a = await daten(new Request(`http://${WIRT}${pfad}`,
    { method: rumpf ? "POST" : "GET", headers: kopf, ...(rumpf ? { body: JSON.stringify(rumpf) } : {}) }), {});
  return { status: a.status, d: await a.json().catch(() => ({})) };
};
/* Eigener Betreiberraum je Anmeldung: Die Bremse `zugaenge` zählt je Raum der Sitzung. */
const betreiber = async () => {
  const code = `${OP.slice(0, -4)}${String(++nr).padStart(4, "0")}`;
  const eigen = `op-${nr}`;
  await konten.kontoSchreiben(laden(), ablage(code), { name: "Konsole", bestand: eigen, rolle: "betreiber", person: null, betrieb: 0 });
  return { token: (await rufen("/api/anmelden", { rumpf: { zugangscode: code } })).d.token, eigen };
};
const vorschau = (t, raum) => rufen(`/api/raum-loeschen-vorschau?bestand=${raum}`, { token: t });
const loesche = (t, raum, v) => rufen("/api/raum-loeschen", { token: t, rumpf: { bestand: raum, bestaetigung: v.bestaetigung, vorschau: v.stand } });

const betrieb = (id, extra = {}) => ({ id, name: `Betrieb ${id}`, status: "test", einheiten: [{ id: "e1" }],
  personen: [{ id: "p1", vorname: "Vera", nachname: "Geheimname", rolle: "leitung", bereich: "ALLE",
    zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }] }], nachrichten: [], notrufe: [], anfragen: [], ...extra });
const anlegen = (raum, ...betriebe) => B.bestandSchreiben(laden(), raum,
  { version: 9, mandanten: betriebe.length ? betriebe : [betrieb(`m-${raum}`)] }, { durch: "Pruefung" });
const konto = (raum, extra = {}) => konten.kontoSchreiben(laden(), ablage(`WEKO-${String(++nr).padStart(4, "0")}-0001`),
  { name: "Zugang", bestand: raum, rolle: "leitung", person: "p1", betrieb: 0, mandantId: `m-${raum}`, demo: false, ...extra });
const besteht = async (raum) => !!(await laden().get(`kern:${raum}`, { type: "json" }));

beforeAll(async () => {
  wurzel = await mkdtemp(path.join(tmpdir(), "centric-w14-"));
  process.env.CENTRIC_DATEN = wurzel;
  process.env.CENTRIC_ABLAGE = "dateien";
  process.env.CENTRIC_PFEFFER = "pfeffer-nur-zum-pruefen-w14-0123456789";
  delete process.env.CENTRIC_BETREIBER_ZWEIFAKTOR_PFLICHT;
  const { getStore } = await import("../server/lib/ablage.mjs");
  laden = () => getStore({ name: "centric", consistency: "strong" });
  spur = () => getStore({ name: "centric-spur", consistency: "strong" });
  daten = (await import("../server/funktionen/daten.mjs")).default;
  konten = await import("../server/lib/konten.mjs");
  B = await import("../server/lib/bestand.mjs");
  ({ ablageSchluessel: ablage } = await import("../server/lib/codes.mjs"));
});
afterAll(async () => { await rm(wurzel, { recursive: true, force: true }); });

describe("Art des Raums", () => {
  it("Demoraum nur mit „demo-“, Demozugang und ohne Zugang außerhalb der Demo", async () => {
    await anlegen("demo-w14", betrieb("m-demo-w14", { status: "aktiv" }));
    /* Die Vorsilbe allein genügt nicht — auch ein Betreiberzugang macht keine Demo. */
    expect((await loeschVorschau(laden(), "demo-w14")).art).toBe("kunde");
    await konto("demo-w14", { rolle: "betreiber" });
    expect((await loeschVorschau(laden(), "demo-w14")).art).toBe("kunde");
    await konto("demo-w14", { demo: true });
    expect((await loeschVorschau(laden(), "demo-w14"))).toMatchObject({ art: "demo", echterKundenraum: false, bestaetigung: "demo-w14" });
    await konto("demo-w14");
    expect((await loeschVorschau(laden(), "demo-w14"))).toMatchObject({ art: "kunde", bestaetigung: "KUNDENRAUM demo-w14" });
    await anlegen("demo-w14-m");
    await laden().setJSON("raummitglied:demo-w14-m:acc1", { x: 1 });
    expect((await loeschVorschau(laden(), "demo-w14-m")).art).toBe("kunde");
  });
  it("Testraum nur als Selbststart „t-“ in der Testphase; Status „test“ allein zählt nicht", async () => {
    await anlegen("t-w14", betrieb("a", { selbstAngelegt: true }));
    expect((await loeschVorschau(laden(), "t-w14"))).toMatchObject({ art: "test", bestaetigung: "t-w14" });
    await anlegen("t-w14-kunde", betrieb("a", { selbstAngelegt: true, status: "aktiv" }));
    await anlegen("t-w14-zwei", betrieb("a", { selbstAngelegt: true }), betrieb("b", { status: "aktiv" }));
    await anlegen("t-w14-alt", betrieb("a"));
    await anlegen("r-w14-pilot", betrieb("a", { selbstAngelegt: true }));
    await anlegen("Demo-w14", betrieb("a"));
    for (const raum of ["t-w14-kunde", "t-w14-zwei", "t-w14-alt", "r-w14-pilot", "Demo-w14"])
      expect((await loeschVorschau(laden(), raum)).art, raum).toBe("kunde");
  });
  it("Nicht lesbar heißt Kundenraum — die Löschung bleibt möglich", async () => {
    await anlegen("demo-w14-kaputt");
    const s = laden();
    const stur = { ...s, get: (k, o) => (k === "konten" ? Promise.reject(new Error("kaputt")) : s.get(k, o)) };
    const v = await loeschVorschau(stur, "demo-w14-kaputt");
    expect(v).toMatchObject({ art: "kunde", bestaetigung: "KUNDENRAUM demo-w14-kaputt" });
    expect(v.nichtLesbar).toBeGreaterThan(0);
  });
});

describe("Vorsilbe „demo-“ für neue Räume", () => {
  const neuerRaum = (t, rumpf) => rufen("/api/bestand-anlegen", { token: t, rumpf });
  it("ohne Vorlage „demo“ abgewiesen, auch für den eigenen Raum der Sitzung; nichts entsteht", async () => {
    const { token: t } = await betreiber();
    const inhalt = { version: 9, mandanten: [betrieb("m-neu")] };
    for (const bestand of ["demo-w14-neu", "Demo-w14-neu"]) {
      const a = await neuerRaum(t, { bestand, inhalt });
      expect([a.status, a.d.fehler], bestand).toEqual([400, expect.stringMatching(/Demoräumen vorbehalten/)]);
      expect(await besteht(bestand)).toBe(false);
    }
    const code = `${OP.slice(0, -4)}${String(++nr).padStart(4, "0")}`;
    await konten.kontoSchreiben(laden(), ablage(code), { name: "Konsole", bestand: "demo-w14-eigen", rolle: "betreiber", person: null, betrieb: 0 });
    const eigen = (await rufen("/api/anmelden", { rumpf: { zugangscode: code } })).d.token;
    expect((await neuerRaum(eigen, { inhalt })).status).toBe(400);
    expect(await besteht("demo-w14-eigen")).toBe(false);
  });
  it("mit Vorlage „demo“ wie bisher möglich", async () => {
    const { token: t } = await betreiber();
    const { DEMO_KENNUNGEN } = await import("../server/lib/erstbefuellung.mjs");
    const a = await neuerRaum(t, { bestand: "demo-w14-vorlage", vorlage: "demo",
      inhalt: { version: 9, mandanten: DEMO_KENNUNGEN.map((id) => betrieb(id)) } });
    expect([a.status, a.d.fehler]).toEqual([200, undefined]);
    expect(await besteht("demo-w14-vorlage")).toBe(true);
  });
});

describe("Umfang", () => {
  it("jede Raum-Ablage aus raumloeschung.mjs ist gezählt oder ausdrücklich flüchtig", async () => {
    const quelle = await readFile(path.join(process.cwd(), "server/lib/raumloeschung.mjs"), "utf8");
    const arten = new Set([...quelle.matchAll(/`([a-z-]+):\$\{(?:encodeURIComponent\()?raum\)?\}:/g)].map((m) => m[1]));
    for (const m of quelle.matchAll(/`([a-z-]+):\$\{raum\}`/g)) arten.add(m[1]);
    arten.add("erstleitung-marke");
    const bekannt = new Set([...Object.values(GEZAEHLT).flat(), ...FLUECHTIG, "raummitglied",
      "kern", "bestand", "ersteinrichtung", "loeschung"]);
    expect(arten.size).toBeGreaterThan(20);
    expect([...arten].filter((a) => !bekannt.has(a))).toEqual([]);
  });
  it("zählt je Datenart, nur diesen Raum, ohne Personennamen und Prüfsummen", async () => {
    await anlegen("r-w14-zahl");
    await konto("r-w14-zahl");
    await konto("r-w14-zahl-2");
    for (const k of ["sicherung:r-w14-zahl:a", "sicherung:r-w14-zahl:b", "sicherung:r-w14-zahl-2:a", "planhistorie:r-w14-zahl:1",
      "einsatznachweis:r-w14-zahl:1", "rueckmeldung:r-w14-zahl:1", "push:r-w14-zahl:p1"]) await laden().setJSON(k, { x: 1 });
    await laden().setJSON("feed:abc", { bestand: "r-w14-zahl" });
    await laden().setJSON("raummitglied:r-w14-zahl:acc1", { x: 1 });
    await laden().setJSON("mitglied:acc1:r-w14-zahl", { x: 1 });
    const v = await loeschVorschau(laden(), "r-w14-zahl");
    expect(v.umfang).toMatchObject({ betriebe: 1, personen: 1, sicherungen: 2, zugaenge: 1, mitgliedschaften: 1, plaene: 1,
      einsatznachweise: 1, rueckmeldungen: 1 });
    expect(v.betriebe).toEqual([{ name: "Betrieb m-r-w14-zahl", status: "test", personen: 1 }]);
    expect(JSON.stringify(v)).not.toMatch(/Geheimname|Vera/);
    expect((await loeschVorschau(laden(), "r-w14-zahl")).stand).toBe(v.stand);
  });
});

describe("Routen", () => {
  it("nur Betreiber: ohne Sitzung und als Leitung 403; eigener Raum und ungültiger Name 400", async () => {
    await anlegen("r-w14-recht");
    await konto("r-w14-recht");
    await konten.kontoSchreiben(laden(), ablage(LEITUNG), { name: "Leitung", bestand: "r-w14-recht", rolle: "leitung",
      person: "p1", betrieb: 0, mandantId: "m-r-w14-recht" });
    const l = (await rufen("/api/anmelden", { rumpf: { zugangscode: LEITUNG } })).d.token;
    expect(l).toBeTruthy();
    expect((await vorschau(undefined, "r-w14-recht")).status).toBe(403);
    expect((await vorschau(l, "r-w14-recht")).status).toBe(403);
    expect((await loesche(l, "r-w14-recht", { stand: "x", bestaetigung: "r-w14-recht" })).status).toBe(403);
    const { token: t, eigen } = await betreiber();
    expect((await vorschau(t, "a")).status).toBe(400);
    expect((await vorschau(t, eigen)).status).toBe(400);
    expect(await besteht("r-w14-recht")).toBe(true);
  });
  it("ohne Vorschau, ohne Bestätigung, mit Raumname beim Kundenraum: nichts wird gelöscht", async () => {
    await anlegen("r-w14-kunde");
    await konto("r-w14-kunde");
    const { token: t } = await betreiber();
    const blind = await rufen("/api/raum-loeschen", { token: t, rumpf: { bestand: "r-w14-kunde", bestaetigung: "r-w14-kunde" } });
    expect([blind.status, blind.d.code]).toEqual([409, "vorschau_noetig"]);
    const v = (await vorschau(t, "r-w14-kunde")).d;
    expect(v).toMatchObject({ art: "kunde", echterKundenraum: true, bestaetigung: "KUNDENRAUM r-w14-kunde" });
    for (const eingabe of [undefined, "r-w14-kunde", "KUNDENRAUM r-w14-anders"]) {
      const a = await loesche(t, "r-w14-kunde", { stand: v.stand, bestaetigung: eingabe });
      expect(a.status, String(eingabe)).toBe(400);
    }
    expect(await besteht("r-w14-kunde")).toBe(true);
    const weg = await loesche(t, "r-w14-kunde", v);
    expect([weg.status, weg.d.ok]).toEqual([200, true]);
    expect(await besteht("r-w14-kunde")).toBe(false);
  });
  it("geänderter Raum: 409, nichts gelöscht, erst die neue Vorschau gilt — auch bei Wechsel der Art", async () => {
    await anlegen("t-w14-stand", betrieb("a", { selbstAngelegt: true }));
    const { token: t } = await betreiber();
    const aenderungen = [
      () => laden().setJSON("sicherung:t-w14-stand:neu", { x: 1 }),
      () => konto("t-w14-stand"),
      () => anlegen("t-w14-stand", betrieb("a", { selbstAngelegt: true, status: "aktiv" })),
    ];
    for (const aendern of aenderungen) {
      const alt = (await vorschau(t, "t-w14-stand")).d;
      await aendern();
      const a = await loesche(t, "t-w14-stand", alt);
      expect([a.status, a.d.code]).toEqual([409, "vorschau_veraltet"]);
      expect(await besteht("t-w14-stand")).toBe(true);
    }
    const neu = (await vorschau(t, "t-w14-stand")).d;
    expect(neu.art).toBe("kunde");
    expect((await loesche(t, "t-w14-stand", neu)).status).toBe(200);
  });
  it("die Vorschau eines anderen Raums gilt nicht", async () => {
    await anlegen("demo-w14-a"); await anlegen("demo-w14-b");
    await konto("demo-w14-a", { demo: true }); await konto("demo-w14-b", { demo: true });
    const { token: t } = await betreiber();
    const v = (await vorschau(t, "demo-w14-a")).d;
    expect((await loesche(t, "demo-w14-b", { stand: v.stand, bestaetigung: "demo-w14-b" })).status).toBe(409);
    expect(await besteht("demo-w14-b")).toBe(true);
    expect((await loesche(t, "demo-w14-a", v)).status).toBe(200);
  });
  it("Protokoll: Vorschau, Abweisung und Erfolg mit Raum und Art, ohne Personennamen", async () => {
    await anlegen("demo-w14-spur");
    await konto("demo-w14-spur", { demo: true });
    const { token: t } = await betreiber();
    const v = (await vorschau(t, "demo-w14-spur")).d;
    await loesche(t, "demo-w14-spur", { stand: v.stand, bestaetigung: "falsch" });
    await loesche(t, "demo-w14-spur", v);
    const zeilen = [];
    for (const b of (await spur().list({})).blobs) zeilen.push(...[].concat(await spur().get(b.key, { type: "json" })));
    const meine = zeilen.filter((z) => z && z.art === "loeschen" && String(z.zusatz).startsWith("demo-w14-spur"));
    expect(meine.map((z) => z.ausgang).sort()).toEqual(["abgewiesen", "erfolg", "vorschau"]);
    expect(meine.every((z) => /demo/.test(z.zusatz))).toBe(true);
    expect(JSON.stringify(meine)).not.toMatch(/Geheimname/);
  });
  it("L-10 (#30): Raum mit hinterlegter Pilot-Richtlinie wird nur mit gültiger Löschfreigabe gelöscht", async () => {
    const mid = "m-r-w14-pilot";
    const raum = "r-w14-pilot-richtlinie";
    const pilotRichtlinie = {
      mandantId: mid,
      hauptkontakt: { id: "hk-1", kanal: "email", adresseRef: "hk-ref-1" },
      vertretung: { id: "vt-1", kanal: "telefon", adresseRef: "vt-ref-1" },
      vertragsempfaenger: { id: "ve-1", kanal: "email", adresseRef: "ve-ref-1", ausdruecklichBenannt: true,
        getrenntVonRechnungsempfaenger: true, benanntAm: "2026-12-31", benanntDurch: "leitung-synth-1" },
      exportberechtigte: [{ id: "exp-1", kanal: "email", adresseRef: "exp-ref-1", ausdruecklichBenannt: true,
        benanntAm: "2026-12-31", benanntDurch: "leitung-synth-1" }],
      loeschberechtigte: [{ id: "del-1", kanal: "email", adresseRef: "del-ref-1", ausdruecklichBenannt: true,
        benanntAm: "2026-12-31", benanntDurch: "leitung-synth-1" }],
    };
    await anlegen(raum, betrieb(mid, { pilotRichtlinie }));
    const { token: t } = await betreiber();
    const v = (await vorschau(t, raum)).d;
    const ohne = await loesche(t, raum, v);
    expect([ohne.status, ohne.d.code]).toEqual([403, "NICHT_LOESCHBERECHTIGT"]);
    expect(await besteht(raum)).toBe(true);
    const falsch = await rufen("/api/raum-loeschen", { token: t, rumpf: {
      bestand: raum, bestaetigung: v.bestaetigung, vorschau: v.stand,
      pilotFreigabe: { berechtigtePersonId: "del-1" },
    } });
    expect([falsch.status, falsch.d.code]).toEqual([403, "ZWEITER_KONTAKTWEG_FEHLT"]);
    expect(await besteht(raum)).toBe(true);
    const ok = await rufen("/api/raum-loeschen", { token: t, rumpf: {
      bestand: raum, bestaetigung: v.bestaetigung, vorschau: v.stand,
      pilotFreigabe: {
        mandantId: mid,
        berechtigtePersonId: "del-1",
        primaerKanal: "centric_in_app",
        bestaetigungsKanal: "telefon",
        zweiterKontaktwegBestaetigt: true,
        bestaetigtAm: "2026-12-31T16:00:00Z",
        bestaetigungsRef: "call-synth-04",
      },
    } });
    expect([ok.status, ok.d.ok]).toEqual([200, true]);
    expect(await besteht(raum)).toBe(false);
  });
});
