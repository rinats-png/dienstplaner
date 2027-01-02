/* ==========================================================================
   E-9 — Bremse der Mailbestätigung je PERSON, nicht je Raum (server/funktionen/zustellung.mjs)

   Befund (Fachablauf e2e/schalter-b-fachablauf.spec.mjs): Die Bremsen „mailbestaetigung“ (5 Anforderungen je Stunde, Sperre 1 Stunde) und
   „mailbestaetigen“ (10 je 10 Minuten) liefen auf kennung(req, sitzung) — und das ist je Raum. Fünf Anforderungen irgendwelcher Personen eines
   Betriebs sperrten alle übrigen eine Stunde lang: In einer Bestätigungsrunde („angebot“) scheiterte die sechste Person mit 429, obwohl der
   Betrieb mit 30 Codes je Tag und 3 je Person und Adresse noch weit unter den fachlichen Tagesgrenzen lag.
   Jetzt zählt die Bremse je Person (kennungPerson). Die ECHTEN Grenzen bleiben (nichts wird angehoben).
   Aufruf: npx vitest run pruefungen/mailbestaetigung-bremse-je-person.test.js
   ========================================================================== */
// zeit-ok: Die Handlerwege laufen auf der echten Uhr (Sitzungen); die Grenzen zählen je Fenster ab jetzt.
import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

const post = vi.hoisted(() => ({ mails: [] }));
vi.mock("../server/lib/post.mjs", async (original) => ({
  ...(await original()),
  sendeMail: async (an, betreff, text) => { post.mails.push({ an, betreff, text }); return { ok: true, trocken: true }; },
}));

const WIRT = "127.0.0.1:3000";
const ANZAHL = 8;
let wurzel, laden, daten, zustellung;
let nr = 0;
const anfrage = async (handler, pfad, { methode = "POST", rumpf, token } = {}) => {
  nr += 1;
  const kopf = { host: WIRT, origin: `http://${WIRT}`, "x-forwarded-for": `10.19.${Math.floor(nr / 250)}.${nr % 250}` };
  if (methode !== "GET") kopf["content-type"] = "application/json";
  if (token) kopf.authorization = `Bearer ${token}`;
  const a = await handler(new Request(`http://${WIRT}${pfad}`, { method: methode, headers: kopf,
    ...(methode === "GET" ? {} : { body: JSON.stringify(rumpf || {}) }) }), {});
  const text = await a.text();
  let d = {}; try { d = JSON.parse(text); } catch { /* leer */ }
  return { status: a.status, text, ...d };
};
const ids = Array.from({ length: ANZAHL }, (_, i) => `q${i + 1}`);
const person = (id) => ({ id, vorname: `Vorname-${id}`, nachname: `Nachname-${id}`, rolle: "mitarbeiter", bereich: "e1",
  zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }], email: `${id}@kunde.example` });
const T = {};

beforeAll(async () => {
  wurzel = await mkdtemp(path.join(tmpdir(), "centric-mailbest-bremse-"));
  process.env.CENTRIC_DATEN = wurzel;
  process.env.CENTRIC_ABLAGE = "dateien";
  process.env.CENTRIC_PFEFFER = "pfeffer-nur-zum-pruefen-0123456789";
  process.env.CENTRIC_ZUSTELL_BACKOFF = "0,0";
  process.env.CENTRIC_MAILBESTAETIGUNG = "angebot";
  const { getStore } = await import("../server/lib/ablage.mjs");
  laden = () => getStore({ name: "centric", consistency: "strong" });
  daten = (await import("../server/funktionen/daten.mjs")).default;
  zustellung = (await import("../server/funktionen/zustellung.mjs")).default;
  const { kontoSchreiben } = await import("../server/lib/konten.mjs");
  const { ablageSchluessel } = await import("../server/lib/codes.mjs");
  const B = await import("../server/lib/bestand.mjs");
  await B.bestandSchreiben(laden(), "mbp", { version: 9, mandanten: [
    { id: "m-a", name: "Haus-Pruefung", einheiten: [{ id: "e1" }], personen: ids.map(person), abweichungen: {}, notrufe: [], anfragen: [], nachrichten: [] },
  ] }, { durch: "Pruefung" });
  for (const id of ids) {
    const code = `MBP${id.toUpperCase()}-AAAA-0001`;
    await kontoSchreiben(laden(), ablageSchluessel(code), { name: id, bestand: "mbp", rolle: "mitarbeiter", person: id, betrieb: 0, mandantId: "m-a",
      angelegt: "2026-01-01T00:00:00.000Z" });
    const a = await anfrage(daten, "/api/anmelden", { rumpf: { zugangscode: code } });
    expect(a.token, JSON.stringify(a)).toBeTruthy();
    T[id] = a.token;
  }
});
afterAll(async () => { delete process.env.CENTRIC_MAILBESTAETIGUNG; await rm(wurzel, { recursive: true, force: true }); });

describe("Bremse der Mailbestätigung je Person", () => {
  it("acht Personen desselben Betriebs fordern nacheinander einen Code an: alle bekommen ihn (nicht erst fünf, dann Sperre für alle)", async () => {
    const stati = [];
    for (const id of ids) stati.push((await anfrage(zustellung, "/zustellung/mailbestaetigung/anfordern", { token: T[id] })).status);
    expect(stati).toEqual(ids.map(() => 200));
    expect(post.mails.length).toBe(ANZAHL);
  });
  it("eine Person allein bleibt gebremst: wiederholtes Anfordern endet mit 429 (die Grenze von fünf je Stunde gilt je Person)", async () => {
    const stati = [];
    for (let i = 0; i < 7; i++) stati.push((await anfrage(zustellung, "/zustellung/mailbestaetigung/anfordern", { token: T.q1 })).status);
    expect(stati.every((s) => s === 429), JSON.stringify(stati)).toBe(true);   // erste Wartezeit (60 s) bzw. Bremse
    expect(post.mails.length, "keine weitere Mail").toBe(ANZAHL);
  });
  it("die Bremse des Einlösens zählt ebenfalls je Person: zehn Fehlversuche einer Person sperren nicht die übrigen", async () => {
    let letzter = 0;
    for (let i = 0; i < 12; i++) letzter = (await anfrage(zustellung, "/zustellung/mailbestaetigung/bestaetigen", { token: T.q2, rumpf: { code: `ZZZZ-ZZZZ-ZZ${String(i).padStart(2, "0")}` } })).status;
    expect(letzter, "die Person selbst wird gebremst").toBe(429);
    const andere = await anfrage(zustellung, "/zustellung/mailbestaetigung/bestaetigen", { token: T.q3, rumpf: { code: "ZZZZ-ZZZZ-ZZ99" } });
    expect(andere.status, "eine andere Person im selben Betrieb bleibt frei (400 = falscher Code, nicht 429)").toBe(400);
  });
});
