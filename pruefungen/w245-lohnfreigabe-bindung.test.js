/* ==========================================================================
   W245 — Der Zugangscode zählt für das Lohnfreigaberecht nur in dem Betrieb, zu dem er nach der Regel der Anmeldung
   (codeBindung) gehört (lohnfreigabe-zugang.mjs, zugangPruefen / personHatAltenZugang)
   ========================================================================== */
// zeit-ok: Der Server stempelt die Betriebsfolge mit der echten Uhr; geprüft wird die Reihenfolge dieser Zeitpunkte.
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { randomBytes } from "node:crypto";
import { tmpdir } from "node:os";
import path from "node:path";

const ALT = "2026-01-01T00:00:00.000Z";
const NAMEN = ["CENTRIC_DATEN", "CENTRIC_ZUSTAND", "CENTRIC_PFEFFER", "CENTRIC_ZWEIFAKTOR_SCHLUESSEL"];
const umgebung = {};
let wurzel, laden, B, K, BZ, ZF, LB, AC, KF;
let nr = 0;

beforeAll(async () => {
  for (const n of NAMEN) umgebung[n] = process.env[n];
  wurzel = await mkdtemp(path.join(tmpdir(), "w245-"));
  process.env.CENTRIC_DATEN = path.join(wurzel, "daten");
  process.env.CENTRIC_ZUSTAND = path.join(wurzel, "zustand");
  process.env.CENTRIC_PFEFFER = "w245-pfeffer-0123456789abcdef";
  process.env.CENTRIC_ZWEIFAKTOR_SCHLUESSEL = randomBytes(32).toString("hex");
  const ablage = await import("../server/lib/ablage.mjs");
  B = await import("../server/lib/bestand.mjs");
  K = await import("../server/lib/konten.mjs");
  BZ = await import("../server/lib/betreiber-zweifaktor.mjs");
  ZF = await import("../server/lib/zweifaktor.mjs");
  LB = await import("../server/lib/lohnfreigabe-zugang.mjs");
  AC = await import("../server/lib/accounts.mjs");
  KF = await import("../server/lib/kontofaktor.mjs");
  laden = () => ablage.getStore({ name: "centric" });
});
afterAll(async () => {
  for (const n of NAMEN) { if (umgebung[n] === undefined) delete process.env[n]; else process.env[n] = umgebung[n]; }
  await rm(wurzel, { recursive: true, force: true });
});

const betrieb = (id) => ({ id, name: `Betrieb ${id} (synthetisch)`, status: "aktiv", tarif: "pro", einheiten: [], dienstarten: [],
  personen: [{ id: "l1", vorname: "V", nachname: "N", rolle: "leitung", status: "aktiv" }],
  einstellungen: {}, abweichungen: {}, anfragen: [], nachrichten: [], abwesenheiten: [] });
const schreiben = async (raum, mandanten) => {
  const g = await B.bestandLesenStreng(laden(), raum).catch(() => null);
  const e = await B.bestandSchreiben(laden(), raum, { ...(g && g.bestand ? g.bestand : { version: 9 }), mandanten }, { durch: "Pruefung" });
  expect(e.ok, JSON.stringify(e)).toBe(true);
};
/** Alter Code der Person l1 mit altem zweitem Faktor. */
const code = async (raum, felder = {}) => {
  const h = `w245-${raum}-${++nr}`;
  await K.kontoSchreiben(laden(), h, { name: h, bestand: raum, rolle: "leitung", person: "l1", betrieb: 0, angelegt: ALT, ...felder });
  const fid = BZ.rollenZweifaktorId(h);
  await laden().setJSON(`zweifaktor:${fid}`, { stand: "aktiv", geheimnis: ZF.verschluesseln(Buffer.from("erfunden"), fid), generation: 1, aktiviert: ALT });
  return h;
};
const wo = (raum, mandantId) => ({ raum, person: "l1", mandantId });
const hat = (raum, mandantId) => LB.personHatAltenZugang(laden(), wo(raum, mandantId), Date.now());
const gebunden = async (h, raum, mandantId) => (await LB.zugangPruefen(laden(), { art: "code", roh: h }, wo(raum, mandantId))).gebundenMs;

describe("W245: Zugangscode und Betrieb beim Lohnfreigaberecht", () => {
  it("Code ohne Kennung in einem Raum mit zwei Betrieben zählt für keinen", async () => {
    await schreiben("w245-zwei", [betrieb("m-a"), betrieb("m-b")]);
    const h = await code("w245-zwei");
    for (const m of ["m-a", "m-b"]) {
      expect(await gebunden(h, "w245-zwei", m)).toBeNull();
      expect(await hat("w245-zwei", m)).toBe(false);
    }
  });

  it("gebundener Code zählt nur in seinem Betrieb, auch nach Umsortieren", async () => {
    await schreiben("w245-geb", [betrieb("m-a"), betrieb("m-b")]);
    await code("w245-geb", { mandantId: "m-a" });
    expect(await hat("w245-geb", "m-a")).toBe(true);
    expect(await hat("w245-geb", "m-b")).toBe(false);
    await schreiben("w245-geb", [betrieb("m-b"), betrieb("m-a")]);
    expect(await hat("w245-geb", "m-a")).toBe(true);
  });

  it("nach Entfernen und Wiedereinfügen des Betriebs zählt der frühere Code nicht", async () => {
    const a = betrieb("m-a"), b = betrieb("m-b");
    await schreiben("w245-weg", [a, b]);
    const h = await code("w245-weg", { mandantId: "m-a" });
    await schreiben("w245-weg", [b]);
    await schreiben("w245-weg", [a, b]);
    expect(await gebunden(h, "w245-weg", "m-a")).toBeNull();
    expect(await hat("w245-weg", "m-a")).toBe(false);
  });

  it("Ein-Betrieb-Raum: Altcode ohne Kennung zählt, auch nach der stillen Ergänzung beim Anmelden", async () => {
    await schreiben("w245-eins", [betrieb("m-a")]);
    const h = await code("w245-eins");
    expect(await hat("w245-eins", "m-a")).toBe(true);
    expect(await hat("w245-eins", "m-x")).toBe(false);
    await K.kontoAendern(laden(), h, (f) => ({ ...f, mandantId: "m-a", gebunden: new Date().toISOString() }));
    expect(await hat("w245-eins", "m-a")).toBe(true);
  });

  it("von Hand gebundener Code zählt erst ab der Bindung", async () => {
    await schreiben("w245-hand", [betrieb("m-a"), betrieb("m-b")]);
    const jetzt = new Date().toISOString();
    const h = await code("w245-hand", { mandantId: "m-a", gebunden: jetzt, gebundenDurch: "Verwaltung" });
    expect(await gebunden(h, "w245-hand", "m-a")).toBe(Date.parse(jetzt));
    expect(await hat("w245-hand", "m-a")).toBe(false);
  });

  it("Konto: Mitgliedschaft zählt, nach Entfernen und Wiedereinfügen des Betriebs nicht mehr", async () => {
    const a = betrieb("m-a"), b = betrieb("m-b");
    await schreiben("w245-konto", [a, b]);
    const e = await AC.accountAnlegen(laden(), { email: "w245@example.org", status: "aktiv" });
    expect(e.ok, e.grund).toBe(true);
    const fid = KF.kontoFaktorId(e.account.id);
    await laden().setJSON(`zweifaktor:${fid}`, { stand: "aktiv", geheimnis: ZF.verschluesseln(Buffer.from("erfunden"), fid), generation: 1, aktiviert: ALT });
    const mg = await AC.mitgliedschaftAnlegen(laden(), { accountId: e.account.id, raum: "w245-konto", betrieb: 0, mandantId: "m-a",
      person: "l1", rolle: "leitung", status: "aktiv" });
    expect(mg.ok, mg.grund).toBe(true);
    const spaeter = () => LB.personHatAltenZugang(laden(), wo("w245-konto", "m-a"), Date.now() + 31 * 86400000);
    expect(await spaeter()).toBe(true);
    await new Promise((r) => setTimeout(r, 5));
    await schreiben("w245-konto", [b]);
    await schreiben("w245-konto", [a, b]);
    expect(await spaeter()).toBe(false);
  });

  it("leerer Verwaltername bleibt eine Bindung von Hand", async () => {
    await schreiben("w245-leername", [betrieb("m-a")]);
    await code("w245-leername", { mandantId: "m-a", gebunden: new Date().toISOString(), gebundenDurch: "" });
    expect(await hat("w245-leername", "m-a")).toBe(false);
  });

  it("Betreibercode und Raum ohne Bestand zählen nicht", async () => {
    await schreiben("w245-betr", [betrieb("m-a")]);
    await code("w245-betr", { rolle: "betreiber" });
    expect(await hat("w245-betr", "m-a")).toBe(false);
    await code("w245-leer", { mandantId: "m-a" });
    expect(await hat("w245-leer", "m-a")).toBe(false);
  });
});
