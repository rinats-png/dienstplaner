/* ==========================================================================
   KALENDER-FEED: TERMINE PRÜFEN, FEHLER PROTOKOLLIEREN

   Zwei Altbefunde aus der Staging-Prüfung von Phase A.1:

   - /kalender/daten speicherte jede Liste, die ein Array war. Ein kaputter
     Termin fiel erst beim Abruf des Feeds auf — als 500.
   - Der Kalender-Handler antwortete bei einem Fehler mit 500 und
     protokollierte nichts.

   Geprüft wird der echte Handler, derselbe Standardexport, den server.mjs
   unter /kalender/* einhängt.
   ========================================================================== */

import { describe, it, expect, beforeAll, afterAll, beforeEach } from "vitest";
import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { aufbauen, hash, WIRT } from "./hilfen/szenario.mjs";
import { terminFehler, baueICS } from "../server/funktionen/kalender.mjs";
import { feedTermine } from "../server/lib/kalenderfeed.mjs";
import { heuteBerlin, tagePlus } from "../server/lib/zeiterfassung.mjs";

let Z, ich;
const LIMIT = 60000;

beforeAll(async () => {
  Z = await aufbauen("kalender");
  ich = await Z.arbeitsbereich("kalender");
}, LIMIT);
afterAll(async () => { await Z.abbauen(); });
beforeEach(async () => { await Z.taktLeeren(); });

const dienst = (x = {}) => ({ id: "d-p_1-2026-11-02", datum: "2026-11-02", von: "06:00",
  endDatum: "2026-11-02", bisZeit: "14:00", ganztags: false, titel: "Frühdienst",
  text: "8 Stunden · 30 Min Pause", ort: "Wohnbereich Süd", ...x });
const nacht = (x = {}) => dienst({ id: "d-p_1-2026-11-03", datum: "2026-11-03", von: "21:30",
  endDatum: "2026-11-04", bisZeit: "06:30", titel: "Nachtdienst", ...x });
const urlaub = (x = {}) => ({ id: "abw-a_1-2026-11-05", datum: "2026-11-05", bis: "2026-11-06",
  ganztags: true, titel: "Urlaub", text: "", ...x });

const einrichten = async () => {
  const e = await Z.bearer(Z.kalender, "/kalender/einrichten", ich.token,
    { methode: "POST", rumpf: { personId: "p_1" } });
  expect(e.status).toBe(200);
  return e.daten.geheim;
};
const senden = (geheim, termine, x = {}) => Z.bearer(Z.kalender, "/kalender/daten", ich.token,
  { methode: "POST", rumpf: { geheim, name: "Jürgen Größ", betrieb: "Haus Ä", termine, ...x } });
const feed = async (geheim) => {
  const antwort = await Z.kalender(new Request(`http://${WIRT}/kalender/feed/${geheim}.ics`,
    { headers: { host: WIRT, "x-forwarded-for": "198.51.100.7" } }), {});
  return { status: antwort.status, text: await antwort.text() };
};
const roh = async (pfad, text) => {
  const antwort = await Z.kalender(new Request(`http://${WIRT}${pfad}`, { method: "POST",
    headers: { host: WIRT, "x-forwarded-for": "198.51.100.8", authorization: `Bearer ${ich.token}`,
      "content-type": "application/json" }, body: text }), {});
  return { status: antwort.status, daten: await antwort.json().catch(() => null) };
};

describe("Termine: die Form, die die Anwendung baut", () => {
  it("Dienst, Nachtdienst, ganztägig und Dienstende 24:00 sind gültig", () => {
    expect(terminFehler(dienst())).toBe(null);
    expect(terminFehler(nacht())).toBe(null);
    expect(terminFehler(urlaub())).toBe(null);
    expect(terminFehler(dienst({ von: "16:00", bisZeit: "24:00" }))).toBe(null);
    expect(terminFehler(dienst({ text: undefined, ort: undefined }))).toBe(null);
  });

  it.each([
    ["kein Objekt", "x", "termin"],
    ["Array", [], "termin"],
    ["Kennung fehlt", dienst({ id: undefined }), "id"],
    ["Kennung mit Zeilenumbruch", dienst({ id: "d-1\r\nATTENDEE:x" }), "id"],
    ["Datum fehlt", dienst({ datum: undefined }), "datum"],
    ["Datum ohne Kalendertag", dienst({ datum: "2026-02-30", endDatum: "2026-02-30" }), "datum"],
    ["Monat 13", dienst({ datum: "2026-13-01" }), "datum"],
    ["Datum als Wort", dienst({ datum: "heute" }), "datum"],
    ["Titel fehlt", dienst({ titel: undefined }), "titel"],
    ["Titel leer", dienst({ titel: "" }), "titel"],
    ["Titel zu lang", dienst({ titel: "x".repeat(201) }), "titel"],
    ["Text keine Zeichenkette", dienst({ text: 5 }), "text"],
    ["Beginn fehlt", dienst({ von: undefined }), "von"],
    ["Stunde 25", dienst({ von: "25:00" }), "von"],
    ["Stunde einstellig", dienst({ von: "6:00" }), "von"],
    ["Minute 60", dienst({ von: "12:60" }), "von"],
    ["Beginn 24:00", dienst({ von: "24:00" }), "von"],
    ["Ende fehlt", dienst({ bisZeit: undefined }), "bisZeit"],
    ["Ende vor Beginn am selben Tag", dienst({ bisZeit: "05:00" }), "bisZeit"],
    ["Enddatum fehlt", dienst({ endDatum: undefined }), "endDatum"],
    ["Enddatum zwei Tage später", dienst({ endDatum: "2026-11-04" }), "endDatum"],
    ["Enddatum davor", dienst({ endDatum: "2026-11-01" }), "endDatum"],
    ["ganztags ohne bis", urlaub({ bis: undefined }), "bis"],
    ["ganztags bis = datum", urlaub({ bis: "2026-11-05" }), "bis"],
    ["ganztags als Text", dienst({ ganztags: "ja" }), "ganztags"],
  ])("%s → %s", (_, t, feld) => {
    expect(terminFehler(t)).toBe(feld);
  });
});

describe("POST /kalender/daten", () => {
  it("gültige Termine werden angenommen und geprüft (alte Oberflächen), aber nicht mehr gespeichert: der Feed ist live (WP-24)", async () => {
    const geheim = await einrichten();
    const s = await senden(geheim, [dienst(), nacht(), urlaub(), dienst({ id: "d-p_1-2026-11-07",
      datum: "2026-11-07", endDatum: "2026-11-07", von: "16:00", bisZeit: "24:00", titel: "Spätdienst" })]);
    expect(s.status, JSON.stringify(s.daten)).toBe(200);
    expect(s.daten.termine).toBe(4);
    expect(s.daten.live).toBe(true);
    expect(await Z.laden().get(`feeddaten:${hash(geheim)}`, { type: "json" })).toBeNull();
    const f = await feed(geheim);
    expect(f.status).toBe(200);
    expect(f.text).toContain("BEGIN:VCALENDAR");
    expect(f.text).not.toContain("Spätdienst");                  // was das Gerät schickt, kommt nie hinein
  });

  it("Umlaute und 24:00 im live gerechneten Feed: Nachtdienst über Mitternacht, Dienstende 24:00 als Mitternacht des Folgetags", async () => {
    const geheim = await einrichten();
    const heute = heuteBerlin();
    const tag = (n) => tagePlus(heute, n);
    const b = (await Z.B.bestandLesen(Z.laden(), ich.raum)).bestand;
    const neu = JSON.parse(JSON.stringify(b));
    Object.assign(neu.mandanten[0], { name: "Haus Ä",
      dienstarten: [{ id: "N", name: "Nachtdienst", start: "21:30", ende: "06:30" }, { id: "S", name: "Spätdienst", start: "16:00", ende: "24:00" }],
      abweichungen: { [`p_1|${tag(2)}`]: "N", [`p_1|${tag(3)}`]: "S" } });
    neu.mandanten[0].personen.find((p) => p.id === "p_1").zugehoerigkeit = [{ ab: "2026-01-01", einheitId: "e1" }];
    const e = await Z.B.bestandSchreiben(Z.laden(), ich.raum, neu, { durch: "Pruefung" });
    expect(e.ok, JSON.stringify(e)).toBe(true);
    const f = await feed(geheim);
    expect(f.status).toBe(200);
    expect(f.text).toContain("SUMMARY:Nachtdienst");
    expect(f.text).toContain(`DTSTART;TZID=Europe/Berlin:${tag(2).replace(/-/g, "")}T213000`);
    expect(f.text).toContain(`DTEND;TZID=Europe/Berlin:${tag(3).replace(/-/g, "")}T063000`);
    expect(f.text).toContain(`DTEND;TZID=Europe/Berlin:${tag(4).replace(/-/g, "")}T000000`);   // 24:00
    expect(f.text).not.toContain("T240000");
    expect(f.text).toContain("X-WR-CALNAME:Dienstplan Haus Ä");
  });

  it("ungültiger Termin: 400 mit Feld und Stelle, gespeichert wird nichts", async () => {
    const geheim = await einrichten();
    expect((await senden(geheim, [dienst()])).status).toBe(200);
    const vorher = await Z.laden().get(`feeddaten:${hash(geheim)}`, { type: "json" });

    for (const [t, feld] of [[dienst({ von: "25:00" }), "von"], [dienst({ datum: "2026-02-30" }), "datum"],
      [dienst({ titel: undefined }), "titel"], [{ datum: "2026-11-02" }, "id"]]) {
      const s = await senden(geheim, [dienst(), t]);
      expect(s.status).toBe(400);
      expect(s.daten).toMatchObject({ fehler: "Ungültiger Termin.", termin: 1, feld });
    }
    const nachher = await Z.laden().get(`feeddaten:${hash(geheim)}`, { type: "json" });
    expect(nachher).toEqual(vorher);
  });

  it("fehlende Pflichtangaben, falsche Typen, zu viele Termine", async () => {
    const geheim = await einrichten();
    expect((await senden(geheim, "keine Liste")).status).toBe(400);
    expect((await senden(undefined, [dienst()])).status).toBe(400);
    expect((await senden(geheim, [dienst()], { name: "x".repeat(201) })).status).toBe(400);
    expect((await senden(geheim, [dienst()], { betrieb: { a: 1 } })).status).toBe(400);
    expect((await senden(geheim, Array.from({ length: 801 }, () => dienst()))).status).toBe(400);
  });

  it("kaputtes JSON und ein Array als Rumpf: 400 statt 500", async () => {
    expect((await roh("/kalender/daten", "{kaputt")).status).toBe(400);
    expect((await roh("/kalender/daten", "[1,2]")).status).toBe(400);
    expect((await roh("/kalender/einrichten", "{kaputt")).status).toBe(400);
    expect((await roh("/kalender/loeschen", "{kaputt")).status).toBe(400);
  });

  it("Zeilenumbrüche in Texten werden maskiert, nicht zu neuen ICS-Zeilen", async () => {
    const geheim = await einrichten();
    const s = await senden(geheim, [dienst({ text: "a\rATTENDEE:mailto:x@example.org\nb", ort: "c\r\nORGANIZER:y" })]);
    expect(s.status).toBe(200);
    const zeilen = (await feed(geheim)).text.split("\r\n");
    expect(zeilen.some((z) => z.includes("\r") || z.includes("\n"))).toBe(false);
    expect(zeilen.some((z) => /^(ATTENDEE|ORGANIZER)/.test(z))).toBe(false);
  });
});

describe("Feed-Abruf mit Altdaten", () => {
  it("alte feeddaten: (Termine vom Gerät) werden nie ausgeliefert — der Feed kommt aus dem Bestand", async () => {
    const geheim = await einrichten();
    await Z.laden().setJSON(`feeddaten:${hash(geheim)}`, { name: "Alt", betrieb: "Haus",
      termine: [dienst({ titel: "AUS-DEM-GERAET" }), { id: "kaputt", datum: "2026-11-09", titel: "ohne Zeiten" }, null] });
    const f = await feed(geheim);
    expect(f.status).toBe(200);
    expect(f.text).not.toContain("AUS-DEM-GERAET");
    expect(f.text).not.toContain("ohne Zeiten");
  });
});

describe("Fehler im Handler", () => {
  it("500 nach außen ohne Interna, Ursache im Protokoll, Geheimnis nicht", async () => {
    const geheim = await einrichten();
    expect((await senden(geheim, [dienst()])).status).toBe(200);
    /* Die Datei des Feeds unlesbar machen: kein gültiges JSON mehr. */
    const datei = path.join(Z.wurzel, "centric", `${encodeURIComponent(`feed:${hash(geheim)}`)}.json`);
    const vorherDatei = await readFile(datei, "utf8");
    const spur = Z.ablageSpur();
    const vorher = new Set((await spur.list({})).blobs.map((b) => b.key));
    let f;
    try {
      await writeFile(datei, "{kaputt");
      f = await feed(geheim);
    } finally {
      await writeFile(datei, vorherDatei);
    }
    expect(f.status).toBe(500);
    const daten = JSON.parse(f.text);
    expect(daten).toEqual({ fehler: "Serverfehler", text: "Das hat nicht geklappt. Versuch es noch einmal." });
    expect(f.text).not.toMatch(/JSON|Unexpected|centric|feed:|\//);

    const neu = (await spur.list({})).blobs.map((b) => b.key).filter((k) => !vorher.has(k) && k.includes("/fehler/"));
    expect(neu).toHaveLength(1);
    const eintrag = await spur.get(neu[0], { type: "json" });
    expect(eintrag).toMatchObject({ art: "fehler", ausgang: "kalender/feed" });
    expect(String(eintrag.zusatz)).toMatch(/Umschlag|JSON/);
    expect(JSON.stringify(eintrag)).not.toContain(geheim);
  });
});

describe("Schaltjahr, Zeitumstellung, UTF-8-Faltung und Widerruf (PB-41)", () => {
  it("Schaltjahr 2028-02-29, 24:00-Ende, geteilter Dienst über Mitternacht und kein 2027-02-29", () => {
    expect(terminFehler({ id: "t-schalt", datum: "2028-02-29", endDatum: "2028-02-29", von: "16:00", bisZeit: "24:00", titel: "Spät" })).toBeNull();
    expect(terminFehler({ id: "t-ungueltig", datum: "2027-02-29", endDatum: "2027-02-29", von: "06:00", bisZeit: "14:00", titel: "Falsch" })).toBe("datum");
    const m = {
      id: "m-pb41",
      name: "Klinik;Nord\r\nINJECT:1",
      personen: [{ id: "p1", vorname: "A", nachname: "B", rolle: "mitarbeiter" }],
      dienstarten: [
        { id: "N", name: "Nacht", start: "22:00", ende: "06:00", pause: 30 },
        { id: "S24", name: "Spät24", start: "16:00", ende: "24:00", pause: 30 },
        { id: "SP", name: "Geteilt", start: "18:00", ende: "22:00", pause: 30, zweiterAbschnitt: { start: "00:30", ende: "04:00" } },
      ],
      abweichungen: { "p1|2028-02-26": "SP", "p1|2028-02-28": "N", "p1|2028-02-29": "S24" },
      einstellungen: {},
    };
    const terms = feedTermine(m, "p1", "2028-02-26", 4);
    expect(terms.every((t) => terminFehler(t) === null)).toBe(true);
    expect(terms.some((t) => t.id === "d-p1-2028-02-26-2" && t.datum === "2028-02-27")).toBe(true);
    expect(terms.some((t) => t.id === "d-p1-2028-02-28" && t.endDatum === "2028-02-29")).toBe(true);
    expect(terms.some((t) => t.id === "d-p1-2028-02-29" && t.bisZeit === "24:00")).toBe(true);
    const ics = baueICS(m.name, terms, new Date("2028-02-26T00:00:00Z"));
    expect(ics).toContain("TZID:Europe/Berlin");
    expect(ics).toContain("DTSTART;TZID=Europe/Berlin:20280229T160000");
    expect(ics).toContain("DTEND;TZID=Europe/Berlin:20280301T000000");
    expect(ics.split("\r\n").some((l) => l.startsWith("INJECT:"))).toBe(false);
    // Nachtdienst vom 29.02. bleibt am 01.03. im Feed sichtbar
    const m2 = { ...m, abweichungen: { "p1|2028-02-29": "N" } };
    expect(feedTermine(m2, "p1", "2028-03-01", 1).some((t) => t.id === "d-p1-2028-02-29")).toBe(true);
  });

  it("Zeitumstellung Frühjahr/Herbst (Europe/Berlin) und UTF-8-Faltung <= 75 Oktett", () => {
    const m = {
      id: "m-dst",
      name: "Haus",
      personen: [{ id: "p1", vorname: "A", nachname: "B", rolle: "mitarbeiter" }],
      dienstarten: [{ id: "N", name: "Nacht", start: "22:00", ende: "06:00", pause: 30 }],
      abweichungen: { "p1|2027-03-27": "N", "p1|2027-10-30": "N" },
      einstellungen: {},
    };
    const frueh = feedTermine(m, "p1", "2027-03-27", 2);
    const herbst = feedTermine(m, "p1", "2027-10-30", 2);
    expect(frueh).toMatchObject([{ datum: "2027-03-27", endDatum: "2027-03-28", von: "22:00", bisZeit: "06:00" }]);
    expect(herbst).toMatchObject([{ datum: "2027-10-30", endDatum: "2027-10-31", von: "22:00", bisZeit: "06:00" }]);
    const ics = baueICS("Klinik", [{
      id: "e-utf8", datum: "2028-02-29", endDatum: "2028-02-29", von: "06:00", bisZeit: "14:00",
      titel: `${"A".repeat(60)}${"\u{1F3E5}".repeat(8)}\\;\r\nFAKE:1`, text: "ok",
    }], new Date("2028-02-29T00:00:00Z"));
    const zeilen = ics.split("\r\n");
    expect(Math.max(...zeilen.map((z) => Buffer.byteLength(z, "utf8")))).toBeLessThanOrEqual(75);
    expect(zeilen.some((z) => z.startsWith("FAKE:"))).toBe(false);
  });
});

describe("Widerruf schlägt fail-closed fehl (503)", () => {
  const dateiFuer = (schluessel) => path.join(Z.wurzel, "centric", `${encodeURIComponent(schluessel)}.json`);

  it("POST /kalender/loeschen liefert 503 bei unlesbarem feed: und lässt Wiederholung zu", async () => {
    const geheim = await einrichten();
    const datei = dateiFuer(`feed:${hash(geheim)}`);
    const vorher = await readFile(datei, "utf8");
    try {
      await writeFile(datei, "{kaputt");
      const r = await Z.bearer(Z.kalender, "/kalender/loeschen", ich.token,
        { methode: "POST", rumpf: { geheim } });
      expect(r.status).toBe(503);
      expect(r.daten).toEqual({
        ok: false,
        fehler: "Der Widerruf konnte nicht gespeichert werden.",
        text: "Der Kalender-Verweis könnte weiter gültig sein. Bitte versuche es gleich noch einmal.",
      });
    } finally {
      await writeFile(datei, vorher);
    }
    const retry = await Z.bearer(Z.kalender, "/kalender/loeschen", ich.token,
      { methode: "POST", rumpf: { geheim } });
    expect(retry.status).toBe(200);
    expect(retry.daten).toEqual({ ok: true });
    expect(await Z.laden().get(`feed:${hash(geheim)}`, { type: "json" })).toBeNull();
  });

  it("POST /kalender/loeschen liefert 503 bei unlesbarem Index (feedperson:)", async () => {
    const geheim = await einrichten();
    const { blobs } = await Z.laden().list({ prefix: "feedperson:" });
    let indexKey = null;
    for (const b of blobs) {
      const idx = await Z.laden().get(b.key, { type: "json" });
      if (idx && idx.hash === hash(geheim)) { indexKey = b.key; break; }
    }
    expect(indexKey).toBeTruthy();
    const datei = dateiFuer(indexKey);
    const vorher = await readFile(datei, "utf8");
    try {
      await writeFile(datei, "{kaputt");
      const r = await Z.bearer(Z.kalender, "/kalender/loeschen", ich.token,
        { methode: "POST", rumpf: { geheim } });
      expect(r.status).toBe(503);
      expect(r.daten.ok).toBe(false);
    } finally {
      await writeFile(datei, vorher);
    }
    const retry = await Z.bearer(Z.kalender, "/kalender/loeschen", ich.token,
      { methode: "POST", rumpf: { geheim } });
    expect(retry.status).toBe(200);
    expect(await Z.laden().get(`feed:${hash(geheim)}`, { type: "json" })).toBeNull();
  });

  it("POST /kalender/einrichten liefert 503 statt ok: true, wenn der alte Feed nicht widerrufen werden kann", async () => {
    const alt = await einrichten();
    const datei = dateiFuer(`feed:${hash(alt)}`);
    const vorher = await readFile(datei, "utf8");
    try {
      await writeFile(datei, "{kaputt");
      const r = await Z.bearer(Z.kalender, "/kalender/einrichten", ich.token,
        { methode: "POST", rumpf: { alt } });
      expect(r.status).toBe(503);
      expect(r.daten.ok).toBe(false);
      expect(r.daten.geheim).toBeUndefined();
      expect(r.daten.verweis).toBeUndefined();
    } finally {
      await writeFile(datei, vorher);
    }
    const retry = await Z.bearer(Z.kalender, "/kalender/einrichten", ich.token,
      { methode: "POST", rumpf: { alt } });
    expect(retry.status).toBe(200);
    expect(retry.daten.ok).toBe(true);
    expect(retry.daten.geheim).toBeTruthy();
    expect(retry.daten.verweis).toBeTruthy();
    expect(await Z.laden().get(`feed:${hash(alt)}`, { type: "json" })).toBeNull();
  });
});
