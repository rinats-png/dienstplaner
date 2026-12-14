/* ==========================================================================
   LEITUNGSCODE: 72 STUNDEN FÜR DIE ERSTE ANMELDUNG (Stabilisierung S1, Betreiberentscheidung 14.12., Abschnitt 6)
   Die Frist gilt nur bis zur ersten Anmeldung; die Laufzeit eines eingerichteten Zugangs bleibt unberührt. Der Code
   erscheint einmal in der Antwort und steht nirgends in Ablage oder Zustand. Echte Handler, synthetische Daten.
   ========================================================================== */
// zeit-ok: Die Frist wird relativ zur Jetztzeit geprüft (szenario.uhr rückt sie vor); kein Kalenderbezug.
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { readFile, readdir } from "node:fs/promises";
import { spawnSync } from "node:child_process";
import path from "node:path";
import { aufbauen, uhr } from "./hilfen/szenario.mjs";

const LIMIT = 180000;
const STUNDE = 3600000;
const ADMIN = "frist-verwaltung-nur-zum-pruefen";

let Z, einrichten, ablageSchluessel, betreiberCode;
beforeAll(async () => {
  Z = await aufbauen("leitungsfrist");
  process.env.CENTRIC_ADMIN = ADMIN;
  einrichten = (await import("../server/funktionen/einrichten.mjs")).default;
  ({ ablageSchluessel } = await import("../server/lib/codes.mjs"));
  const b = await post(einrichten, "/einrichten", { verwaltung: ADMIN, name: "Betreiber", bestand: "frist-betreiber",
    rolle: "betreiber", person: null, betrieb: 0 });
  expect(b.status, JSON.stringify(b.daten)).toBe(200);
  betreiberCode = b.daten.zugangscode;
}, LIMIT);
afterAll(async () => { uhr.ende(); delete process.env.CENTRIC_ADMIN; await Z.abbauen(); });

const post = async (handler, pfad, rumpf, token) => {
  await Z.taktLeeren();
  return Z.bearer(handler, pfad, token, { methode: "POST", rumpf });
};
const anmelden = (code) => post(Z.daten, "/api/anmelden", { zugangscode: code });
const konto = (code) => Z.K.kontoLesen(Z.laden(), ablageSchluessel(code));

let nr = 0;
/** Ein Betrieb; mit `leer` ohne Personen, sonst mit zwei Personen. */
async function betrieb(leer = false) {
  const raum = `frist-haus-${++nr}`;
  const personen = leer ? [] : [{ id: "p_1", name: "Lea Frist", rolle: "leitung", einheit: "e1" },
    { id: "p_2", name: "Max Frist", rolle: "mitarbeiter", einheit: "e1" }];
  expect((await Z.B.bestandSchreiben(Z.laden(), raum, { version: 5,
    mandanten: [{ id: "m1", name: "Haus Frist", einheiten: [{ id: "e1", name: "A" }], personen }] }, { durch: "Pruefung" })).ok).toBe(true);
  return raum;
}
/** Neue Zugänge über den Betreiberweg (auch der Weg der Neuerteilung). */
async function zugaenge(bestand, eintraege) {
  const bt = await anmelden(betreiberCode);
  expect(bt.status, JSON.stringify(bt.daten)).toBe(200);
  const z = await post(Z.daten, "/api/zugaenge", { bestand, eintraege }, bt.daten.token);
  expect(z.status, JSON.stringify(z.daten)).toBe(200);
  return z.daten.zugaenge.map((x) => x.code);
}

/** Alle Dateien eines Ordners als Text. */
async function inhalt(ordner) {
  let aus = "";
  for (const e of await readdir(ordner, { withFileTypes: true, recursive: true }).catch(() => []))
    if (e.isFile()) aus += `${e.name}\n${await readFile(path.join(e.parentPath, e.name), "utf8")}\n`;
  return aus;
}

describe("S1: ein neuer Leitungscode muss binnen 72 Stunden benutzt werden", () => {
  /* Die Neuerteilung danach prüft wiedererteilung-s1.test.js; der gewöhnliche Weg bleibt dem Kundenraum verschlossen. */
  it("unbenutzt: nach 73 Stunden kein Zugang", async () => {
    uhr.start();
    try {
      const [code] = await zugaenge(await betrieb(), [{ rolle: "leitung", personId: "p_1" }]);
      uhr.vor(73 * STUNDE);
      const spaet = await anmelden(code);
      expect(spaet.status, JSON.stringify(spaet.daten)).toBe(403);
      expect(spaet.daten.fehler).toMatch(/Frist für die erste Anmeldung/);
      expect(spaet.daten.token).toBeUndefined();
    } finally { uhr.ende(); }
  }, LIMIT);

  it("rechtzeitig benutzt: die Laufzeit des Zugangs bleibt unberührt", async () => {
    uhr.start();
    try {
      const [code] = await zugaenge(await betrieb(), [{ rolle: "leitung", personId: "p_1" }]);
      uhr.vor(71 * STUNDE);
      expect((await anmelden(code)).status).toBe(200);
      uhr.vor(400 * 24 * STUNDE);
      const spaeter = await anmelden(code);
      expect(spaeter.status, JSON.stringify(spaeter.daten)).toBe(200);
      expect((await konto(code)).laeuftAb ?? null).toBeNull();
    } finally { uhr.ende(); }
  }, LIMIT);

  it("andere Rollen haben keine Frist", async () => {
    uhr.start();
    try {
      const [code] = await zugaenge(await betrieb(), [{ rolle: "mitarbeiter", personId: "p_2" }]);
      expect((await konto(code)).erstanmeldungBis).toBeUndefined();
      uhr.vor(200 * STUNDE);
      expect((await anmelden(code)).status).toBe(200);
    } finally { uhr.ende(); }
  }, LIMIT);

  it("auch Erstanmeldecode und Verwalterweg tragen die Frist; kein Code steht in Ablage oder Zustand", async () => {
    const [erst] = await zugaenge(await betrieb(true), [{ rolle: "leitung", personId: null }]);
    const v = await post(einrichten, "/einrichten", { verwaltung: ADMIN, name: "Erste", bestand: await betrieb(true),
      rolle: "leitung", person: null, betrieb: 0 });
    expect(v.status, JSON.stringify(v.daten)).toBe(200);
    for (const code of [erst, v.daten.zugangscode]) {
      const bis = Date.parse((await konto(code)).erstanmeldungBis);
      expect(bis - Date.now()).toBeGreaterThan(71 * STUNDE);
      expect(bis - Date.now()).toBeLessThanOrEqual(72 * STUNDE);
    }
    const alles = await inhalt(Z.wurzel) + await inhalt(`${Z.wurzel}-zustand`);
    expect(alles.length).toBeGreaterThan(1000);
    for (const code of [erst, v.daten.zugangscode, betreiberCode]) expect(alles).not.toContain(code);
  }, LIMIT);

  /* Ein älteres Image kennt die Frist nicht: Vor einem Rückweg werden die unbenutzten Codes aufgelistet und gesperrt. */
  it("Handbuch §5.1a: die Auflistung vor einem Rückweg liest nur; über die Kennung gesperrt gilt ein Code auch ohne Frist nicht", async () => {
    const [verfristet, offen, benutzt] = await zugaenge(await betrieb(), [{ rolle: "leitung", personId: "p_1" },
      { rolle: "leitung", personId: "p_1" }, { rolle: "leitung", personId: "p_1" }]);
    expect((await anmelden(benutzt)).status).toBe(200);
    const s = ablageSchluessel(verfristet);
    await Z.K.kontoSchreiben(Z.laden(), s, { ...await konto(verfristet), erstanmeldungBis: new Date(Date.now() - STUNDE).toISOString() });

    const handbuch = await readFile("docs/BETRIEBSHANDBUCH.md", "utf8");
    const skript = /node --input-type=module -e '\n([^']*erstanmeldungBis[^']*)'/.exec(handbuch)?.[1];
    expect(skript, "Auflistung im Handbuch").toBeTruthy();
    const vorher = await inhalt(Z.wurzel) + await inhalt(`${Z.wurzel}-zustand`);
    const p = spawnSync(process.execPath, ["--input-type=module", "-e", skript], { encoding: "utf8", env: process.env });
    expect(p.status, p.stderr).toBe(0);
    expect(await inhalt(Z.wurzel) + await inhalt(`${Z.wurzel}-zustand`), "nur lesend").toBe(vorher);
    const zeile = (code) => p.stdout.split("\n").find((z) => z.includes(ablageSchluessel(code).slice(-8)));
    expect(zeile(verfristet)).toMatch(/^VERFRISTET /);
    expect(zeile(offen)).toMatch(/^offen /);
    expect(zeile(benutzt)).toBeUndefined();
    for (const code of [verfristet, offen]) expect(p.stdout).not.toContain(code);

    const bt = await anmelden(betreiberCode);
    const g = await post(Z.daten, "/api/zugang-sperren", { kennung: s.slice(-8) }, bt.daten.token);
    expect(g.status, JSON.stringify(g.daten)).toBe(200);
    expect(g.daten.gesperrt).toBe(1);
    const { erstanmeldungBis: _frist, ...ohneFrist } = await konto(verfristet);
    await Z.K.kontoSchreiben(Z.laden(), s, ohneFrist);
    expect((await anmelden(verfristet)).status).toBe(403);
  }, LIMIT);
});
