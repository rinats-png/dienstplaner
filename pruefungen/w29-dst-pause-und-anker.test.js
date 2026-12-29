/* ==========================================================================
   W29: DST + Pause im geteilten Dienst und optionaler externer
   Regelregister-Anker in /api/regelregister.

   1. paar2 Zeitumstellungs-Check (ZEITUMSTELLUNG) in der Herbst-Rückstellnacht
      (gleicher Tag und über Mitternacht), kein Fehlalarm in der Frühjahrsnacht.
   2. erfAlt2.pause Leerstring-Fix: "" darf nicht als 0 den Fallback auf
      alt.pause / planDa2.pause überschreiben; explizite 0 bleibt 0.
   3. pauseZuLang: zweiter Abschnitt komplett nach Mitternacht einer
      Zeitumstellungsnacht rechnet bruttoAm auf dem Folgetag statt auf datum.
   4. Externer Regelregister-Anker in /api/regelregister (inkl. FB4-04):
      ohne CENTRIC_ZUSTAND abwärtskompatibel (keine Ankerdatei erzeugt);
      mit CENTRIC_ZUSTAND legt schon die Erstschreibung den externen Anker an
      und prüft danach strikt fail-closed (Rücksprung, fehlendes Register,
      gelöschter/korrupter Anker, Hash-Abweichung -> 503) und monoton fortschreibend.
   ========================================================================== */
// zeit-ok: Uhr fest (fake timers, nur Date) bzw. Stichtage fest übergeben.
import { describe, it, expect, beforeAll, afterAll, afterEach, vi } from "vitest";
import { mkdtemp, rm, readdir, writeFile, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { pauseZuLang, uhrDauerAbweichend, regelHinweise } from "../server/lib/zeitregeln.mjs";
import { VERSION } from "../src/migration.js";

const WIRT = "127.0.0.1:3000";
const PFEFFER = "pfeffer-w29-nur-zum-pruefen-0123456789";
const GRUND1 = "Prüfung der Datenschutzstelle abgeschlossen, Regel bestätigt.";
const GRUND2 = "Erneute Prüfung erfordert vorläufige Rückstufung der Regel.";
const RECHT = { quelle: "Datenschutzstelle des Betreibers", fundstelle: "Prüfvermerk 2026-12 Nr. 29", fassung: "1", geprueftAm: "2026-12-05" };
const HEUTE_REG = "2026-12-06T09:00:00Z";
const AB1 = "2027-01-15";
const AB2 = "2027-02-20";
const ANTRAG1 = { name: "uebergaben", status: "bestaetigt", begruendung: GRUND1, rechtsgrundlage: RECHT, gueltigAb: AB1 };
const ANTRAG2 = { name: "uebergaben", status: "vorlaeufig", begruendung: GRUND2, gueltigAb: AB2 };

let wurzel, zustand, laden, daten, B, sitzungAnlegen, A, K, ZF, BZ, RR, L;
let nr = 0;
const evId = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;

const person = (id = "a1") => ({
  id, vorname: "V", nachname: id, rolle: "mitarbeiter", bereich: "e1",
  zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }],
});
const basisBetrieb = (tag, da, extra = {}) => ({
  id: "m1", name: "W29 Betrieb", pakete: ["klinik"],
  einheiten: [{ id: "e1", name: "Station 1" }], dienstarten: [da], personen: [person("a1")],
  einstellungen: { ruhezeit: 11, branchenmodule: { geteilterdienst: { an: true } } },
  abweichungen: { [`a1|${tag}`]: da.id }, abwesenheiten: [], erfassung: {}, einstempeln: {}, ...extra,
});

const raumSetzen = async (raum, mandant) => {
  await B.bestandSchreiben(laden(), raum, { version: VERSION, mandanten: [mandant] }, { durch: "Pruefung" });
};
const raumStand = async (raum) => (await B.bestandLesen(laden(), raum)).bestand.mandanten[0];

const anfrage = async (pfad, { methode = "POST", rumpf, token } = {}) => {
  nr += 1;
  const kopf = { host: WIRT, origin: `http://${WIRT}`, "x-forwarded-for": `10.29.${Math.floor(nr / 250) % 250}.${nr % 250}` };
  if (methode !== "GET") kopf["content-type"] = "application/json";
  if (token) kopf.authorization = `Bearer ${token}`;
  const resp = await daten(new Request(`http://${WIRT}${pfad}`, {
    method: methode, headers: kopf,
    ...(methode === "GET" ? {} : { body: JSON.stringify(rumpf || {}) }),
  }), {});
  const text = await resp.text();
  let d = {};
  try { d = JSON.parse(text); } catch { /* leer */ }
  return { status: resp.status, roh: text, kopf: resp.headers, ...d };
};

const stempelToken = async (raum, pid = "a1") => {
  nr += 1;
  return (await sitzungAnlegen({
    bestand: raum, name: "Mitarbeiter", rolle: "mitarbeiter", person: pid,
    betrieb: 0, mandantId: "m1", einheit: "e1", konto: `pruef-ma-${nr}`,
  }, 3600000)).token;
};
const stempeln = async (raum, rumpf) => {
  const token = await stempelToken(raum);
  return anfrage("/api/stempeln", { rumpf, token });
};
const zeitAuf = (iso) => vi.setSystemTime(new Date(iso));

const betreiber = async (raum) => {
  nr += 1;
  const schluessel = `pruef-betreiber-${raum}-${nr}`;
  await K.kontoSchreiben(laden(), schluessel, {
    bestand: raum, rolle: "betreiber", person: null, betrieb: 0, mandantId: null, name: "Betreiber", angelegt: "2026-01-01T00:00:00.000Z",
  });
  const id = BZ.betreiberZweifaktorId(schluessel);
  const ein = await ZF.zweifaktorBeginnen(laden(), id, { name: "Betreiber" });
  const geheim = ZF.base32Dekodieren(ein.geheimnis);
  let ms = Date.now();
  await ZF.zweifaktorBestaetigen(laden(), id, ZF.hotp(geheim, ZF.schrittZu(ms)), ms);
  const code = () => { ms += 30_000; vi.setSystemTime(new Date(ms)); return ZF.hotp(geheim, ZF.schrittZu(ms)); };
  const t = (await sitzungAnlegen({
    bestand: raum, name: "Betreiber", rolle: "betreiber", person: null, betrieb: 0, mandantId: null,
    einheit: null, konto: schluessel, zweifaktor: true,
  }, 24 * 3600 * 1000)).token;
  return { t, code };
};
const raumMitUebergaben = async (raum) => {
  const m = A.leererMandant("W29 Haus (erfunden)", "pflege");
  m.id = "m1";
  m.personen = [];
  m.uebergaben = [{ id: "u1", datum: "2020-03-01", text: "erfunden" }];
  await B.bestandSchreiben(laden(), raum, { version: VERSION, mandanten: [m] }, { durch: "Pruefung" });
};

beforeAll(async () => {
  wurzel = await mkdtemp(path.join(tmpdir(), "centric-w29-daten-"));
  zustand = await mkdtemp(path.join(tmpdir(), "centric-w29-zustand-"));
  process.env.CENTRIC_DATEN = wurzel;
  process.env.CENTRIC_ZUSTAND = zustand;
  process.env.CENTRIC_ABLAGE = "dateien";
  process.env.CENTRIC_PFEFFER = PFEFFER;
  const { getStore } = await import("../server/lib/ablage.mjs");
  laden = () => getStore({ name: "centric", consistency: "strong" });
  const schutz = await import("../server/lib/schutz.mjs");
  for (const art of Object.keys(schutz.GRENZEN)) schutz.GRENZEN[art] = { ...schutz.GRENZEN[art], versuche: 100000 };
  daten = (await import("../server/funktionen/daten.mjs")).default;
  B = await import("../server/lib/bestand.mjs");
  ({ sitzungAnlegen } = await import("../server/lib/sitzungen.mjs"));
  vi.useFakeTimers({ toFake: ["Date"] });
  A = await import("../src/App.jsx");
  K = await import("../server/lib/konten.mjs");
  ZF = await import("../server/lib/zweifaktor.mjs");
  BZ = await import("../server/lib/betreiber-zweifaktor.mjs");
  RR = await import("../server/lib/regelregister.mjs");
  L = await import("../server/lib/loeschregeln.mjs");
}, 120000);

afterEach(async () => {
  delete process.env.CENTRIC_REGELREGISTER_SCHREIBEN;
  await laden().delete("regelregister:stand");
  await rm(path.join(zustand, RR.REGISTER_ANKER_DATEI), { force: true });
});

afterAll(async () => {
  vi.useRealTimers();
  if (wurzel) await rm(wurzel, { recursive: true, force: true });
  if (zustand) await rm(zustand, { recursive: true, force: true });
});

describe("W29 Nr. 3: pauseZuLang mit zweitem Abschnitt nach Mitternacht einer DST-Nacht", () => {
  it("Frühjahrsnacht 2026-03-28: 18:00–22:00 + 01:00–04:00 (Folgetag) hat 6 h (360 min), nicht 7 h", () => {
    expect(pauseZuLang("18:00", "22:00", 359, "2026-03-28", { start: "01:00", ende: "04:00" })).toBe(false);
    expect(pauseZuLang("18:00", "22:00", 360, "2026-03-28", { start: "01:00", ende: "04:00" })).toBe(true);
  });

  it("Herbstnacht 2026-10-24: 18:00–22:00 + 01:00–03:00 (Folgetag) hat 7 h (420 min), nicht 6 h", () => {
    expect(pauseZuLang("18:00", "22:00", 419, "2026-10-24", { start: "01:00", ende: "03:00" })).toBe(false);
    expect(pauseZuLang("18:00", "22:00", 420, "2026-10-24", { start: "01:00", ende: "03:00" })).toBe(true);
  });

  it("Abschnitt 2 über Mitternacht hinweg (Start vor 00:00) bleibt exakt", () => {
    // 2026-03-28: 06:00–10:00 (4 h) + 22:00–04:00 (5 h wegen Sprung 02:00->03:00) = 540 min
    expect(pauseZuLang("06:00", "10:00", 539, "2026-03-28", { start: "22:00", ende: "04:00" })).toBe(false);
    expect(pauseZuLang("06:00", "10:00", 540, "2026-03-28", { start: "22:00", ende: "04:00" })).toBe(true);
  });

  it("gewöhnlicher Tag 2026-11-03: 18:00–22:00 + 01:00–04:00 bleibt 7 h (420 min)", () => {
    expect(pauseZuLang("18:00", "22:00", 419, "2026-11-03", { start: "01:00", ende: "04:00" })).toBe(false);
    expect(pauseZuLang("18:00", "22:00", 420, "2026-11-03", { start: "01:00", ende: "04:00" })).toBe(true);
  });

  it("weist Booleans, Arrays und Leerstrings in pauseZuLang, uhrDauerAbweichend und regelHinweise ab", () => {
    expect(pauseZuLang("08:00", "12:00", [240], "2026-11-03")).toBe(false);
    expect(pauseZuLang("08:00", "12:00", true, "2026-11-03")).toBe(false);
    expect(pauseZuLang("08:00", "12:00", "240", "2026-11-03")).toBe(true);

    for (const falsch of [true, false, [], [480], "", "   "]) {
      expect(uhrDauerAbweichend("2026-11-03", "08:00", "16:00", falsch), String(falsch)).toBe(false);
    }

    const m = { personen: [{ id: "p1", geburtstag: "1990-01-01" }], einstellungen: {} };
    // [45] oder -30 dürfen keine gesetzliche 45-min-Pause vortäuschen oder Nettozeit aufblähen
    expect(regelHinweise(m, "p1", "2026-11-03", { start: "06:00", ende: "16:00", pause: [45] }).some((h) => h.code === "PAUSE")).toBe(true);
    expect(regelHinweise(m, "p1", "2026-11-03", { start: "06:00", ende: "16:00", pause: -30 }).some((h) => h.code === "PAUSE")).toBe(true);
  });
});

describe("W29 Nr. 1: paar2 Zeitumstellungs-Check in /api/stempeln", () => {
  it("Herbst-Rückstellnacht 2026-10-25 (gleicher Tag): 02:00 MESZ bis 02:50 MEZ -> ZEITUMSTELLUNG, zur Prüfung, keine Hinweise", async () => {
    const tag = "2026-10-25";
    const da = { id: "GD", name: "Geteilt Nacht", start: "00:15", ende: "01:15", zweiterAbschnitt: { start: "02:00", ende: "03:00" } };
    await raumSetzen("w29-dst-herbst-tag", basisBetrieb(tag, da));

    zeitAuf("2026-10-24T22:15:00Z"); // 00:15 MESZ
    expect((await stempeln("w29-dst-herbst-tag", { art: "start", clientEventId: evId(1) })).status).toBe(200);
    zeitAuf("2026-10-24T23:15:00Z"); // 01:15 MESZ
    expect((await stempeln("w29-dst-herbst-tag", { art: "ende", clientEventId: evId(2) })).status).toBe(200);

    zeitAuf("2026-10-25T00:00:00Z"); // 02:00 MESZ
    const s2 = await stempeln("w29-dst-herbst-tag", { art: "start", clientEventId: evId(3) });
    expect(s2).toMatchObject({ status: 200, abschnitt: 2, zeit: "02:00" });

    zeitAuf("2026-10-25T01:50:00Z"); // 02:50 MEZ (110 min gemessen, 50 min Uhrzeit)
    const e2 = await stempeln("w29-dst-herbst-tag", { art: "ende", clientEventId: evId(4) });
    expect(e2.status, e2.roh).toBe(200);
    expect(e2.erfassung.bestaetigt).toBe(false);
    expect(e2.erfassung.pruefstand).toBe("zur_pruefung");
    expect(e2.erfassung.grund).toMatch(/^ZEITUMSTELLUNG:/);
    expect(e2.hinweise).toEqual([]);
    const st = await raumStand("w29-dst-herbst-tag");
    expect(st.einstempeln[`a1|${tag}`].abschnitt2.markierungen).toContain("ZEITUMSTELLUNG");
  });

  it("Herbst-Rückstellnacht über Mitternacht (Diensttag 2026-10-24): 02:30 MESZ bis 02:10 MEZ -> ZEITUMSTELLUNG", async () => {
    const tag = "2026-10-24";
    const da = { id: "GN", name: "Geteilt Mitternacht", start: "18:00", ende: "22:00", zweiterAbschnitt: { start: "02:00", ende: "03:00" } };
    await raumSetzen("w29-dst-herbst-mn", basisBetrieb(tag, da, {
      einstempeln: { [`a1|${tag}`]: { start: "18:00", ende: "22:00", startAm: "2026-10-24T16:00:00Z", endeAm: "2026-10-24T20:00:00Z",
        abschnitt2: { start: "02:30", startAm: "2026-10-25T00:30:00Z" } } },
      erfassung: { [`a1|${tag}`]: { start: "18:00", ende: "22:00", bestaetigt: true, grund: "" } },
    }));

    zeitAuf("2026-10-25T01:10:00Z"); // 02:10 MEZ (40 min gemessen, 23:40 Uhrzeit)
    const e2 = await stempeln("w29-dst-herbst-mn", { art: "ende", clientEventId: evId(14) });
    expect(e2.status, e2.roh).toBe(200);
    expect(e2.abschnitt).toBe(2);
    expect(e2.erfassung.bestaetigt).toBe(false);
    expect(e2.erfassung.grund).toMatch(/^ZEITUMSTELLUNG:/);
    expect(e2.hinweise).toEqual([]);
    const st = await raumStand("w29-dst-herbst-mn");
    expect(st.einstempeln[`a1|${tag}`].abschnitt2.markierungen).toContain("ZEITUMSTELLUNG");
  });

  it("Frühjahrsnacht über Mitternacht (Diensttag 2026-03-28): 01:00 MEZ bis 04:00 MESZ -> kein Fehlalarm ZEITUMSTELLUNG", async () => {
    const tag = "2026-03-28";
    const da = { id: "GF", name: "Geteilt Frühling", start: "18:00", ende: "22:00", zweiterAbschnitt: { start: "01:00", ende: "04:00" } };
    await raumSetzen("w29-dst-frueh", basisBetrieb(tag, da, {
      einstempeln: { [`a1|${tag}`]: { start: "18:00", ende: "22:00", startAm: "2026-03-28T17:00:00Z", endeAm: "2026-03-28T21:00:00Z",
        abschnitt2: { start: "01:00", startAm: "2026-03-29T00:00:00Z" } } },
      erfassung: { [`a1|${tag}`]: { start: "18:00", ende: "22:00", bestaetigt: true, grund: "" } },
    }));

    zeitAuf("2026-03-29T02:00:00Z"); // 04:00 MESZ (120 min gemessen = 120 min Uhrzeit auf 2026-03-29)
    const e2 = await stempeln("w29-dst-frueh", { art: "ende", clientEventId: evId(24) });
    expect(e2.status, e2.roh).toBe(200);
    expect(e2.abschnitt).toBe(2);
    expect(e2.erfassung.bestaetigt).toBe(true);
    const st = await raumStand("w29-dst-frueh");
    expect(st.einstempeln[`a1|${tag}`].abschnitt2.markierungen || []).not.toContain("ZEITUMSTELLUNG");
  });
});

describe("W29 Nr. 2: erfAlt2.pause Leerstring-Fix beim zweiten Ausstempeln", () => {
  const tag = "2026-11-03";
  // 06:00–09:00 + 09:05–13:05: 7 h Arbeit, Lücke 5 min (< 15 min, zählt nicht als Pause) -> 30 min Pause nötig (§ 4 ArbZG)
  const daMitPause = { id: "GP", name: "Geteilt Pause", start: "06:00", ende: "09:00", pause: 30, zweiterAbschnitt: { start: "09:05", ende: "13:05" } };
  const daOhnePause = { ...daMitPause, id: "GO", pause: 0 };

  it("erfAlt2.pause === \"\" fällt auf planDa2.pause (30) zurück — kein fälschlicher PAUSE-Hinweis", async () => {
    await raumSetzen("w29-pause-plan", basisBetrieb(tag, daMitPause, {
      einstempeln: { [`a1|${tag}`]: { start: "06:00", ende: "09:00", startAm: "2026-11-03T05:00:00Z", endeAm: "2026-11-03T08:00:00Z", abschnitt2: { start: "09:05", startAm: "2026-11-03T08:05:00Z" } } },
      erfassung: { [`a1|${tag}`]: { start: "06:00", ende: "09:00", pause: "", bestaetigt: true, grund: "" } },
    }));
    zeitAuf("2026-11-03T12:05:00Z"); // 13:05 MEZ
    const e2 = await stempeln("w29-pause-plan", { art: "ende", clientEventId: evId(31) });
    expect(e2.status, e2.roh).toBe(200);
    expect(e2.hinweise.some((h) => h.code === "PAUSE")).toBe(false);
  });

  it("erfAlt2.pause === \"\" fällt auf alt.pause (30) zurück, auch wenn planDa2.pause === 0", async () => {
    await raumSetzen("w29-pause-alt", basisBetrieb(tag, daOhnePause, {
      einstempeln: { [`a1|${tag}`]: { start: "06:00", ende: "09:00", startAm: "2026-11-03T05:00:00Z", endeAm: "2026-11-03T08:00:00Z", pause: 30, abschnitt2: { start: "09:05", startAm: "2026-11-03T08:05:00Z" } } },
      erfassung: { [`a1|${tag}`]: { start: "06:00", ende: "09:00", pause: "", bestaetigt: true, grund: "" } },
    }));
    zeitAuf("2026-11-03T12:05:00Z"); // 13:05 MEZ
    const e2 = await stempeln("w29-pause-alt", { art: "ende", clientEventId: evId(32) });
    expect(e2.status, e2.roh).toBe(200);
    expect(e2.hinweise.some((h) => h.code === "PAUSE")).toBe(false);
  });

  it("explizite erfAlt2.pause === 0 bleibt 0 und erzeugt den PAUSE-Hinweis", async () => {
    await raumSetzen("w29-pause-null", basisBetrieb(tag, daMitPause, {
      einstempeln: { [`a1|${tag}`]: { start: "06:00", ende: "09:00", startAm: "2026-11-03T05:00:00Z", endeAm: "2026-11-03T08:00:00Z", pause: 30, abschnitt2: { start: "09:05", startAm: "2026-11-03T08:05:00Z" } } },
      erfassung: { [`a1|${tag}`]: { start: "06:00", ende: "09:00", pause: 0, bestaetigt: true, grund: "" } },
    }));
    zeitAuf("2026-11-03T12:05:00Z"); // 13:05 MEZ
    const e2 = await stempeln("w29-pause-null", { art: "ende", clientEventId: evId(33) });
    expect(e2.status, e2.roh).toBe(200);
    expect(e2.hinweise.some((h) => h.code === "PAUSE")).toBe(true);
  });
});

describe("W29 Nr. 4: optionaler externer Regelregister-Anker in /api/regelregister", { timeout: 120000 }, () => {
  it("Schutzgrenzen bleiben unverändert false", () => {
    expect(RR.LOESCHWIRKUNG_FREIGEGEBEN).toBe(false);
    expect(RR.REGELREGISTER_WIRKSAM).toBe(false);
  });

  it("FB4-04: ohne CENTRIC_ZUSTAND abwärtskompatibel; keine Ankerdatei erzeugt", async () => {
    const { registerLesen, registerSchreiben } = await import("../server/lib/regelregister-ablage.mjs");
    const mem = new Map();
    const memStore = {
      async get(k) { return mem.has(k) ? structuredClone(mem.get(k)) : null; },
      async setJSON(k, v) { mem.set(k, structuredClone(v)); },
      async delete(k) { mem.delete(k); },
    };
    const antrag = RR.antragPruefen(ANTRAG1, { register: RR.registerLeer(), regeln: L.LOESCHREGELN, heute: "2026-12-06" }).antrag;
    const vorschau = RR.auswirkungsvorschau([], antrag, { regeln: L.LOESCHREGELN, heute: "2026-12-06" });
    const reg = RR.aenderungAnwenden(RR.registerLeer(), antrag, vorschau, { regeln: L.LOESCHREGELN, heute: "2026-12-06", durch: "betreiber-ab12" }).register;
    delete process.env.CENTRIC_ZUSTAND;
    try {
      expect(await RR.registerAnkerPfad()).toBeNull();
      await registerSchreiben(memStore, reg, { mitAnker: true });
      const gelesen = await registerLesen(memStore, { mitAnker: true });
      expect(gelesen).toMatchObject({ ok: true, leer: false, verankert: false });
      expect(await readdir(zustand)).not.toContain(RR.REGISTER_ANKER_DATEI);
    } finally {
      process.env.CENTRIC_ZUSTAND = zustand;
    }
  });

  it("FB4-04: Erstschreibung mit CENTRIC_ZUSTAND legt regelregister-anker.json sofort an; gelöschter Anker/Rollback/Manipulation -> 503", async () => {
    process.env.CENTRIC_REGELREGISTER_SCHREIBEN = "true";
    zeitAuf(HEUTE_REG);
    await raumMitUebergaben("w29-rr-erstanker");
    const { t, code } = await betreiber("w29-rr-erstanker");

    // Vor der Erstschreibung: weder Register noch Anker vorhanden -> GET 200 (leeres Register)
    expect(await readdir(zustand)).not.toContain(RR.REGISTER_ANKER_DATEI);
    expect((await anfrage("/api/regelregister", { methode: "GET", token: t })).status).toBe(200);

    // Erstschreibung über API legt den externen Hash-Anker sofort an (anzahl: 1)
    const v1 = await anfrage("/api/regelregister-aendern", { token: t, rumpf: { aktion: "vorschau", antrag: ANTRAG1, zweifaktor: code() } });
    expect(v1.status, v1.roh).toBe(200);
    const ae1 = await anfrage("/api/regelregister-aendern", { token: t, rumpf: { aktion: "aendern", antrag: ANTRAG1, vorschauHash: v1.vorschau.hash, zweifaktor: code() } });
    expect(ae1.status, ae1.roh).toBe(200);
    expect(await readdir(zustand)).toContain(RR.REGISTER_ANKER_DATEI);
    const reg1 = await laden().get("regelregister:stand", { type: "json" });
    const anker1 = await RR.registerAnkerLesen({ zustandVerz: zustand, pfeffer: PFEFFER });
    expect(anker1.anzahl).toBe(1);
    expect(anker1.kopfHash).toBe(reg1.historie[0].hash);

    // Zweite Fassung schreibt denselben Anker monoton auf anzahl: 2 fort
    const v2 = await anfrage("/api/regelregister-aendern", { token: t, rumpf: { aktion: "vorschau", antrag: ANTRAG2, zweifaktor: code() } });
    expect(v2.status, v2.roh).toBe(200);
    const ae2 = await anfrage("/api/regelregister-aendern", { token: t, rumpf: { aktion: "aendern", antrag: ANTRAG2, vorschauHash: v2.vorschau.hash, zweifaktor: code() } });
    expect(ae2.status, ae2.roh).toBe(200);
    const anker2 = await RR.registerAnkerLesen({ zustandVerz: zustand, pfeffer: PFEFFER });
    expect(anker2.anzahl).toBe(2);
    expect(anker2.id).toBe(anker1.id);

    // Rollback auf reg1 -> 503 fail-closed
    await laden().setJSON("regelregister:stand", reg1);
    const rb = await anfrage("/api/regelregister", { methode: "GET", token: t });
    expect(rb.status).toBe(503);
    expect(rb.code).toBe("REGISTER_UNGUELTIG");

    // Gelöschte Ankerdatei bei vorhandenem, nicht-leerem Register -> 503 fail-closed
    await rm(path.join(zustand, RR.REGISTER_ANKER_DATEI), { force: true });
    const ohneAnker = await anfrage("/api/regelregister", { methode: "GET", token: t });
    expect(ohneAnker.status).toBe(503);
    expect(ohneAnker.code).toBe("REGISTER_UNGUELTIG");
    expect((await anfrage("/api/regelregister-aendern", { token: t, rumpf: { aktion: "vorschau", antrag: ANTRAG2, zweifaktor: code() } })).status).toBe(503);
  });

  it("mit initialisierter Ankerdatei: schreibt Anker monoton fort und weist Rücksprung/Löschung/Manipulation fail-closed mit 503 ab", async () => {
    process.env.CENTRIC_REGELREGISTER_SCHREIBEN = "true";
    zeitAuf(HEUTE_REG);
    await raumMitUebergaben("w29-rr-anker");
    const { t, code } = await betreiber("w29-rr-anker");

    // Fassung 1 über API anlegen (FB4-04: legt Ankerdatei bereits an)
    const v1 = await anfrage("/api/regelregister-aendern", { token: t, rumpf: { aktion: "vorschau", antrag: ANTRAG1, zweifaktor: code() } });
    expect(v1.status, v1.roh).toBe(200);
    expect((await anfrage("/api/regelregister-aendern", { token: t, rumpf: { aktion: "aendern", antrag: ANTRAG1, vorschauHash: v1.vorschau.hash, zweifaktor: code() } })).status).toBe(200);

    // Ankerdatei initialisieren (analog anker-initialisieren.mjs --schreiben)
    const reg1 = await laden().get("regelregister:stand", { type: "json" });
    const anker1 = await RR.registerAnkerSchreiben(reg1, { zustandVerz: zustand, pfeffer: PFEFFER });
    expect(anker1.anzahl).toBe(1);

    // Mit Anker: GET ok; Fassung 2 über API schreibt Anker monoton auf anzahl: 2 fort
    expect((await anfrage("/api/regelregister", { methode: "GET", token: t })).status).toBe(200);
    const v2 = await anfrage("/api/regelregister-aendern", { token: t, rumpf: { aktion: "vorschau", antrag: ANTRAG2, zweifaktor: code() } });
    expect(v2.status, v2.roh).toBe(200);
    const ae2 = await anfrage("/api/regelregister-aendern", { token: t, rumpf: { aktion: "aendern", antrag: ANTRAG2, vorschauHash: v2.vorschau.hash, zweifaktor: code() } });
    expect(ae2.status, ae2.roh).toBe(200);

    const reg2 = await laden().get("regelregister:stand", { type: "json" });
    const anker2 = await RR.registerAnkerLesen({ zustandVerz: zustand, pfeffer: PFEFFER });
    expect(anker2.anzahl).toBe(2);
    expect(anker2.id).toBe(anker1.id);
    expect(anker2.kopfHash).toBe(reg2.historie[1].hash);

    // Rücksprung: Stand mit nur 1 Fassung zurückspielen -> 503 fail-closed
    await laden().setJSON("regelregister:stand", reg1);
    const rb = await anfrage("/api/regelregister", { methode: "GET", token: t });
    expect(rb.status).toBe(503);
    expect(rb.code).toBe("REGISTER_UNGUELTIG");
    expect((await anfrage("/api/regelregister-aendern", { token: t, rumpf: { aktion: "vorschau", antrag: ANTRAG2, zweifaktor: code() } })).status).toBe(503);

    // In sich stimmige, aber vom Anker abweichende Hashkette -> 503 fail-closed
    const abw = RR.aenderungAnwenden(
      RR.registerLeer(),
      RR.antragPruefen({ ...ANTRAG1, begruendung: "Abweichende Begründung nach Erstverankerung des Registers." }, { register: RR.registerLeer(), regeln: L.LOESCHREGELN, heute: "2026-12-06" }).antrag,
      RR.auswirkungsvorschau([{ raum: "w29-rr-anker", mandanten: [await raumStand("w29-rr-anker")] }],
        RR.antragPruefen({ ...ANTRAG1, begruendung: "Abweichende Begründung nach Erstverankerung des Registers." }, { register: RR.registerLeer(), regeln: L.LOESCHREGELN, heute: "2026-12-06" }).antrag,
        { regeln: L.LOESCHREGELN, heute: "2026-12-06" }),
      { regeln: L.LOESCHREGELN, heute: "2026-12-06", durch: "betreiber-ab12" },
    ).register;
    expect(RR.registerPruefen(abw)).toEqual({ ok: true });
    await laden().setJSON("regelregister:stand", abw);
    expect((await anfrage("/api/regelregister", { methode: "GET", token: t })).status).toBe(503);

    // Register komplett gelöscht bei vorhandenem Anker -> 503 fail-closed
    await laden().delete("regelregister:stand");
    expect((await anfrage("/api/regelregister", { methode: "GET", token: t })).status).toBe(503);

    // Beschädigte Ankerdatei -> 503 fail-closed (und Datei bleibt unverändert)
    await laden().setJSON("regelregister:stand", reg2);
    const ankerPfad = path.join(zustand, RR.REGISTER_ANKER_DATEI);
    await writeFile(ankerPfad, "{kaputt");
    expect((await anfrage("/api/regelregister", { methode: "GET", token: t })).status).toBe(503);
    expect(await readFile(ankerPfad, "utf8")).toBe("{kaputt");
  });
});
