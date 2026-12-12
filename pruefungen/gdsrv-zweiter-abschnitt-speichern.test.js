/* ==========================================================================
   GD2 — zweiter Abschnitt im allgemeinen Speichern (PUT /api/bestand)

   Befund: Die Leitung trägt einen fehlenden zweiten Abschnitt über das allgemeine Speichern nach (bestaetigeZeit); Lage
   und Reihenfolge prüfte nur die Oberfläche. Jetzt gelten für neu geschriebene oder geänderte Werte die Regeln des
   Antragswegs; gespeicherte Bestände bleiben speicherbar. Nur synthetische Daten.
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { ALT_ANGELEGT, alterZugang } from "./entscheidende-alt.mjs";

const TAG = "2026-11-03", NACHT = "2026-11-05", ZU = "2026-10-06";
const GET = { id: "G", name: "Geteilt", start: "07:00", ende: "11:00", pause: 30, zweiterAbschnitt: { start: "16:00", ende: "20:00" } };
const SPAET = { id: "N", name: "Geteilt spät", start: "18:00", ende: "21:00", pause: 0, zweiterAbschnitt: { start: "23:00", ende: "02:00" } };
const FRUEH = { id: "F", name: "Früh", start: "06:00", ende: "14:00", pause: 30 };
const person = (id, rolle = "mitarbeiter") => ({ id, vorname: `V${id}`, nachname: `N${id}`, rolle, bereich: "e1", status: "aktiv",
  geburtstag: "1985-01-01", wochenstunden: 40, zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }], angelegtAm: ALT_ANGELEGT });
const zeit = (extra = {}) => ({ start: "06:00", ende: "12:15", bestaetigt: true, grund: "Übergabe", ...extra });
const Z2 = { start: "16:00", ende: "20:00" };
/* Gespeicherter Altwert, den die neue Prüfung abweisen würde (Überschneidung). */
const KAPUTT = { start: "11:00", ende: "20:00" };
const betrieb = (erfassung) => ({ id: "m1", name: "Haus", einheiten: [{ id: "e1", name: "WB 1" }], einstellungen: { ruhezeit: 11 },
  dienstarten: [GET, SPAET, FRUEH], personen: [person("l1", "leitung"), person("a1"), person("a2")],
  abweichungen: { [`a1|${TAG}`]: "G", [`a1|${NACHT}`]: "N", [`a1|${ZU}`]: "G", [`a2|${TAG}`]: "F" }, abwesenheiten: [],
  anfragen: [], nachrichten: [], einstempeln: {}, monatsabschluss: { "2026-10": { abgeschlossen: true } },
  erfassung: { [`a2|${TAG}`]: { start: "06:00", ende: "14:00", bestaetigt: true, grund: "" }, [`a1|${ZU}`]: zeit(), ...erfassung } });

describe("GD2: zweiter Abschnitt im allgemeinen Speichern", { timeout: 120000 }, () => {
  const WIRT = "127.0.0.1:3000", RAUM = "gdsrv-raum";
  let wurzel, laden, daten, B, token, nr = 0;
  const anfrage = async (pfad, methode = "GET", rumpf) => {
    nr += 1;
    const a = await daten(new Request(`http://${WIRT}${pfad}`, { method: methode, ...(rumpf ? { body: JSON.stringify(rumpf) } : {}),
      headers: { host: WIRT, origin: `http://${WIRT}`, "content-type": "application/json", "x-forwarded-for": `10.18.0.${nr}`,
        authorization: `Bearer ${token}` } }), {});
    return { http: a.status, ...(await a.json()) };
  };
  const roh = async () => (await B.bestandLesen(laden(), RAUM)).bestand.mandanten[0];
  const stand = (erfassung = {}) => B.bestandSchreiben(laden(), RAUM, { version: 9, mandanten: [betrieb(erfassung)] }, { durch: "Pruefung" });
  /* Laden, erfassung ändern, speichern. */
  const speichern = async (aenderung) => {
    const g = await anfrage("/api/bestand");
    expect(g.http, g.fehler).toBe(200);
    const m = g.bestand.mandanten[0];
    return anfrage("/api/bestand", "PUT", { etag: g.etag,
      bestand: { ...g.bestand, mandanten: [{ ...m, erfassung: { ...m.erfassung, ...aenderung } }] } });
  };

  beforeAll(async () => {
    wurzel = await mkdtemp(path.join(tmpdir(), "centric-gdsrv-"));
    process.env.CENTRIC_DATEN = wurzel;
    process.env.CENTRIC_ABLAGE = "dateien";
    process.env.CENTRIC_PFEFFER = "pfeffer-nur-zum-pruefen-0123456789";
    const { getStore } = await import("../server/lib/ablage.mjs");
    laden = () => getStore({ name: "centric", consistency: "strong" });
    daten = (await import("../server/funktionen/daten.mjs")).default;
    B = await import("../server/lib/bestand.mjs");
    const { sitzungAnlegen } = await import("../server/lib/sitzungen.mjs");
    await stand();
    const konto = await alterZugang(laden, { raum: RAUM, person: "l1", rolle: "leitung" });
    token = (await sitzungAnlegen({ bestand: RAUM, name: "V l1", rolle: "leitung", person: "l1", betrieb: 0, mandantId: "m1",
      einheit: null, konto }, 2 * 3600 * 1000)).token;
  }, 60000);
  afterAll(async () => { if (wurzel) await rm(wurzel, { recursive: true, force: true }); });

  it.each([
    ["Überschneidung mit dem ersten Abschnitt", { start: "11:00", ende: "20:00" }],
    ["ohne Lücke nach dem ersten", { start: "12:15", ende: "20:00" }],
    ["vor dem ersten (liefe als Folgetag)", { start: "01:00", ende: "03:00" }],
    ["über Mitternacht, der geplante Dienst nicht", { start: "22:00", ende: "02:00" }],
    ["Beginn gleich Ende", { start: "16:00", ende: "16:00" }],
    ["keine Uhrzeit HH:MM", { start: "16:00", ende: "8 Uhr" }],
    ["Ende fehlt", { start: "16:00" }],
    ["fremdes Feld", { ...Z2, ort: "x" }],
    ["kein Objekt", "16:00-20:00"],
  ])("neu geschrieben, ungültig: %s — 422, nichts gespeichert", async (_, zweiterAbschnitt) => {
    await stand({ [`a1|${TAG}`]: zeit() });
    const vorher = JSON.stringify(await roh());
    const r = await speichern({ [`a1|${TAG}`]: zeit({ zweiterAbschnitt }) });
    expect([r.http, r.code]).toEqual([422, "ZWEITER_ABSCHNITT_UNGUELTIG"]);
    expect(JSON.stringify(await roh())).toBe(vorher);
  });

  it("Pause: höchstens kürzer als beide Abschnitte zusammen", async () => {
    await stand({ [`a1|${TAG}`]: zeit() });
    const r = await speichern({ [`a1|${TAG}`]: zeit({ zweiterAbschnitt: { start: "13:00", ende: "14:00" }, pause: "x" }) });
    expect([r.http, r.code]).toEqual([422, "PAUSE_UNGUELTIG"]);
  });

  it.each([
    ["gültiger zweiter Abschnitt", TAG, zeit({ zweiterAbschnitt: Z2, pause: 30 })],
    ["nicht gearbeitet (null)", TAG, zeit({ zweiterAbschnitt: null })],
    ["über Mitternacht wie der geplante Dienst", NACHT, { start: "18:00", ende: "21:00", bestaetigt: true, grund: "",
      zweiterAbschnitt: { start: "23:00", ende: "02:00" } }],
  ])("gültig: %s — gespeichert wie geschickt", async (_, tag, eintrag) => {
    await stand();
    const r = await speichern({ [`a1|${tag}`]: eintrag });
    expect(r.http, `${r.fehler} ${r.text}`).toBe(200);
    expect((await roh()).erfassung[`a1|${tag}`]).toEqual(eintrag);
  });

  it("ungeteilter Dienst bleibt byte-gleich", async () => {
    await stand();
    const e = { start: "06:00", ende: "13:00", bestaetigt: true, grund: "früher gegangen", pause: 30 };
    expect((await speichern({ [`a2|${TAG}`]: e })).http).toBe(200);
    expect(JSON.stringify((await roh()).erfassung[`a2|${TAG}`])).toBe(JSON.stringify(e));
  });

  it("gespeicherter ungültiger Altwert: Bestand bleibt speicherbar, nur geänderte Zeiten werden geprüft", async () => {
    const alt = zeit({ zweiterAbschnitt: KAPUTT });
    await stand({ [`a1|${TAG}`]: alt });
    /* Anderer Eintrag geändert, dann am Alteintrag nur der Grund. */
    let r = await speichern({ [`a2|${TAG}`]: { start: "06:00", ende: "13:00", bestaetigt: true, grund: "" } });
    expect(r.http, `${r.fehler} ${r.text}`).toBe(200);
    r = await speichern({ [`a1|${TAG}`]: { ...alt, grund: "Rückfrage geklärt" } });
    expect(r.http, `${r.fehler} ${r.text}`).toBe(200);
    expect((await roh()).erfassung[`a1|${TAG}`].zweiterAbschnitt).toEqual(KAPUTT);
    /* Geänderte Zeiten daneben oder ein anderer ungültiger Wert: geprüft. */
    for (const neu of [{ ...alt, ende: "12:30" }, { ...alt, zweiterAbschnitt: { start: "12:00", ende: "20:00" } }])
      expect((await speichern({ [`a1|${TAG}`]: neu })).code).toBe("ZWEITER_ABSCHNITT_UNGUELTIG");
    r = await speichern({ [`a1|${TAG}`]: { ...alt, zweiterAbschnitt: Z2 } });
    expect(r.http, `${r.fehler} ${r.text}`).toBe(200);
  });

  it("abgeschlossener Monat bleibt gesperrt — auch mit gültigem zweiten Abschnitt", async () => {
    await stand();
    const vorher = JSON.stringify(await roh());
    const r = await speichern({ [`a1|${ZU}`]: zeit({ zweiterAbschnitt: Z2 }) });
    expect([r.http, r.code]).toEqual([403, "MONAT_ABGESCHLOSSEN"]);
    expect(`${r.fehler} ${r.text}`).toMatch(/abgeschlossen/);
    expect(JSON.stringify(await roh())).toBe(vorher);
  });
});
