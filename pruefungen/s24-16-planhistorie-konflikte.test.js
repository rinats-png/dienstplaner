/* ==========================================================================
   S24-16 — Planhistorie, Konflikte & Ausfallvorschlag (Verhaltenstests)
   Prüft Schutz veröffentlichter Pläne/Entwürfe, Nebenläufigkeit/Versionskonflikte,
   Fail-Closed bei unlesbaren Scherben, Audit-/Löschbuch-Integrität und Cross-Tenant
   (inkl. zweier Mandanten im selben Raum) über die echten Handler.
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll, afterEach, vi } from "vitest";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { mappe } from "./import-parser-hilfen.mjs";

vi.setConfig({ testTimeout: 30000 });

const WIRT = "127.0.0.1:3000";
const HEUTE = "2026-12-15";
const AM = "2026-12-01T08:00:00.000Z";
const KI_ALLE = {
  betrieb: { an: true, am: AM },
  funktionen: { F3: { an: true, am: AM }, F15: { an: true, am: AM } },
  betriebsratFrage: { antwort: "nein", am: AM, vonRolle: "leitung" },
};
const ZR = { von: "2027-03-01", bis: "2027-03-31" };
const TAG = "2027-03-10";

let wurzel, laden, spurStore, hist, imp, aenMod, ausMod, B, H, V, standMod, L, KB, WB, sitzungAnlegen, schutz, raumNr = 0, nr = 0;
let alteGrenzen;

const kopf = (token, extra = {}) => {
  nr += 1;
  return {
    host: WIRT,
    origin: `http://${WIRT}`,
    "x-forwarded-for": `10.94.${Math.floor(nr / 250) % 250}.${nr % 250}`,
    ...(token ? { authorization: `Bearer ${token}` } : {}),
    ...extra,
  };
};

const jsonReq = async (handler, pfad, { methode = "POST", token, rumpf, extra = {} } = {}) => {
  const res = await handler(new Request(`http://${WIRT}${pfad}`, {
    method: methode,
    headers: kopf(token, { ...(methode === "GET" ? {} : { "content-type": "application/json" }), ...extra }),
    ...(methode === "GET" ? {} : { body: JSON.stringify(rumpf ?? {}) }),
  }), {});
  const text = await res.text();
  let daten = {};
  try { daten = JSON.parse(text); } catch { /* leer */ }
  return { ...daten, status: res.status, headers: res.headers, text, ...(daten.status !== undefined ? { ergebnisStatus: daten.status } : {}) };
};

const bPerson = (id, rolle, mehr = {}) => ({
  id, vorname: `V_${id}`, nachname: `N_${id}`, rolle, bereich: "e1", status: "aktiv",
  email: "", funktion: "Fachkraft", eintritt: "2020-01-01", wochenstunden: 38.5, urlaubsanspruch: 30,
  imSchichtdienst: rolle === "mitarbeiter", qualifikationen: [],
  zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }], ...mehr,
});

const bBetrieb = (id, personen, extra = {}) => ({
  id, name: `Betrieb ${id}`, status: "aktiv", bundesland: "HB",
  einheiten: [{ id: "e1", name: "Station", versatz: 0 }],
  standorte: [], zyklus: { wochen: 1, tage: ["-", "-", "-", "-", "-", "-", "-"] },
  dienstarten: [
    { id: "F", kurz: "F", name: "Früh", start: "06:00", ende: "14:00", pause: 30, mindest: { mo_do: 2, fr: 2, sa: 2, so: 2 } },
    { id: "S", kurz: "S", name: "Spät", start: "14:00", ende: "22:00", pause: 30, mindest: { mo_do: 1, fr: 1, sa: 1, so: 1 } },
  ],
  qualifikationen: [],
  einstellungen: { ruhezeit: 11, maxFolge: 6, maxNachtFolge: 4, kiSteuerung: KI_ALLE },
  personen, abweichungen: {}, abwesenheiten: [], krankmeldungen: [],
  erfassung: {}, einstempeln: {}, anfragen: [], nachrichten: [], notrufe: [], bestaetigungen: [],
  ...extra,
});

async function sitzung(raum, rolle, person, betrieb, mandantId) {
  return (await sitzungAnlegen({
    bestand: raum, name: `${rolle}-${person}`, rolle, person, betrieb, mandantId,
    einheit: rolle === "subplaner" ? "e1" : null,
  }, 2 * 3600 * 1000)).token;
}

async function neuerRaum(m1Extra = {}, m2Extra = {}) {
  const raum = `s24-16-${++raumNr}`;
  const m1 = bBetrieb("m1", [
    bPerson("l1", "leitung"),
    bPerson("p1", "planer"),
    bPerson("ma1", "mitarbeiter", { personalnummer: "PN-1" }),
    bPerson("ma2", "mitarbeiter", { personalnummer: "PN-2" }),
    bPerson("x1", "mitarbeiter"),
    bPerson("x2", "mitarbeiter"),
    bPerson("e1", "mitarbeiter"),
  ], m1Extra);
  const m2 = bBetrieb("m2", [
    bPerson("l1", "leitung", { vorname: "FremdL", nachname: "Zwei" }),
    bPerson("ma1", "mitarbeiter", { personalnummer: "PN-1", vorname: "FremdM", nachname: "Zwei" }),
    bPerson("x1", "mitarbeiter", { vorname: "FremdX", nachname: "Zwei" }),
    bPerson("only2", "mitarbeiter", { vorname: "NurZwei", nachname: "Geheim" }),
  ], m2Extra);
  await B.bestandSchreiben(laden(), raum, { version: 9, mandanten: [m1, m2] }, { durch: "Pruefung" });
  const t = {
    lt1: await sitzung(raum, "leitung", "l1", 0, "m1"),
    pl1: await sitzung(raum, "planer", "p1", 0, "m1"),
    ma1: await sitzung(raum, "mitarbeiter", "ma1", 0, "m1"),
    lt2: await sitzung(raum, "leitung", "l1", 1, "m2"),
    ma2_m2: await sitzung(raum, "mitarbeiter", "ma1", 1, "m2"),
    mismatch: await sitzung(raum, "leitung", "l1", 0, "m2"),
  };
  return { raum, t };
}

const ZEILEN = [
  ["Personalnummer", "Datum", "Dienst"],
  ["PN-1", "2025-05-01", "F"],
  ["PN-1", "2025-05-02", "krank"],
  ["PN-2", "2025-05-01", "S"],
  ["PN-1", "2026-12-15", "F"], // heute → darf nicht gespeichert werden
  ["PN-1", "2027-01-02", "F"], // Zukunft → darf nicht gespeichert werden
];

async function ladeVorgang(token, zeilen = ZEILEN) {
  const up = await imp(new Request(`http://${WIRT}/api/import/upload?art=planhistorie`, {
    method: "POST",
    headers: kopf(token, { "content-type": "application/octet-stream", "x-dateiname": "altplan.xlsx" }),
    body: mappe({ H: zeilen }),
  }), {});
  const upJson = await up.json();
  expect(up.status).toBe(201);
  const an = await imp(new Request(`http://${WIRT}/api/import/analyse`, {
    method: "POST",
    headers: kopf(token, { "content-type": "application/json" }),
    body: JSON.stringify({ vorgang: upJson.vorgang }),
  }), {});
  expect(an.status).toBe(200);
  return upJson.vorgang;
}

const aendereBestand = async (raum, fn) => {
  await B.unterRaumsperre(raum, async () => {
    const g = await B.bestandLesenStreng(laden(), raum);
    const kopie = structuredClone(g.bestand);
    fn(kopie);
    const erg = await B.bestandSchreiben(laden(), raum, kopie, { durch: "Pruefung", erwarteterStand: g.stand });
    expect(erg.ok).toBe(true);
  });
};

beforeAll(async () => {
  wurzel = await mkdtemp(path.join(tmpdir(), "centric-s24-16-"));
  Object.assign(process.env, {
    CENTRIC_IMPORT_AKTIV: "true",
    CENTRIC_IMPORT_PLANMUSTER: "true",
    CENTRIC_DATEN: wurzel,
    CENTRIC_ABLAGE: "dateien",
    CENTRIC_ZUSTAND: `${wurzel}-zustand`,
    CENTRIC_PFEFFER: "pfeffer-s24-16-nur-test-0123456789abcdef",
  });
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(`${HEUTE}T10:00:00Z`));
  const { getStore } = await import("../server/lib/ablage.mjs");
  laden = () => getStore({ name: "centric", consistency: "strong" });
  spurStore = () => getStore({ name: "centric-spur" });
  schutz = await import("../server/lib/schutz.mjs");
  alteGrenzen = {
    planaenderungen: { ...schutz.GRENZEN.planaenderungen },
    ausfallvorschlag: { ...schutz.GRENZEN.ausfallvorschlag },
    schreiben: { ...schutz.GRENZEN.schreiben },
  };
  for (const k of Object.keys(alteGrenzen)) schutz.GRENZEN[k] = { ...alteGrenzen[k], versuche: 100000 };
  hist = (await import("../server/funktionen/planhistorie.mjs")).default;
  imp = (await import("../server/funktionen/import.mjs")).default;
  aenMod = await import("../server/funktionen/planaenderungen.mjs");
  ausMod = await import("../server/funktionen/ausfallvorschlag.mjs");
  B = await import("../server/lib/bestand.mjs");
  H = await import("../server/lib/planhistorie.mjs");
  V = await import("../server/lib/import/vorgaenge.mjs");
  standMod = await import("../server/lib/aenderungsstand.mjs");
  L = await import("../server/lib/loeschbuch.mjs");
  KB = await import("../server/lib/kontowiderrufbuch.mjs");
  WB = await import("../server/lib/widerrufbuch.mjs");
  ({ sitzungAnlegen } = await import("../server/lib/sitzungen.mjs"));
});

afterAll(async () => {
  vi.useRealTimers();
  delete process.env.CENTRIC_IMPORT_AKTIV;
  delete process.env.CENTRIC_IMPORT_PLANMUSTER;
  delete process.env.CENTRIC_LOESCHBUCH;
  L.loeschbuchErfassungSetzen(undefined);
  L.loeschbuchVergessen();
  for (const [k, v] of Object.entries(alteGrenzen)) schutz.GRENZEN[k] = v;
  if (wurzel) for (const d of [wurzel, `${wurzel}-zustand`]) await rm(d, { recursive: true, force: true });
});

afterEach(() => {
  V._zuruecksetzen();
  delete process.env.CENTRIC_LOESCHBUCH;
  L.loeschbuchErfassungSetzen(undefined);
  L.loeschbuchVergessen();
});

describe("S24-16: Schutz veröffentlichter Pläne, Entwürfe & Historie", () => {
  it("planaenderungen: Entwurfstage bleiben für Beschäftigte unsichtbar; Zurückziehen einer Freigabe blendet erneut aus", async () => {
    const { raum, t } = await neuerRaum({
      einstellungen: { planFreigabePflicht: true, kiSteuerung: KI_ALLE },
      freigaben: { "2027-03": true },
      abweichungen: { "ma1|2027-03-05": "F" },
    });
    const l0 = await jsonReq(aenMod.default, "/api/planaenderungen", { token: t.ma1, rumpf: { zeitraum: ZR } });
    expect(l0.status).toBe(200);
    expect((await jsonReq(aenMod.default, "/api/planaenderungen/gesehen", { token: t.ma1, rumpf: { zeitraum: ZR, stand: l0.stand } })).status).toBe(200);

    await aendereBestand(raum, (b) => { b.mandanten[0].abweichungen["ma1|2027-03-05"] = "S"; });
    const pub = await jsonReq(aenMod.default, "/api/planaenderungen", { token: t.ma1, rumpf: { zeitraum: ZR } });
    expect(pub.ereignisse).toHaveLength(1);
    expect(pub.ereignisse[0]).toMatchObject({ datum: "2027-03-05", art: "geaendert", entwurf: false });

    await aendereBestand(raum, (b) => { b.mandanten[0].freigaben = {}; });
    const entwurf = await jsonReq(aenMod.default, "/api/planaenderungen", { token: t.ma1, rumpf: { zeitraum: ZR } });
    expect(entwurf.ereignisse).toEqual([]);
    expect(entwurf.zaehler).toEqual({ neu: 0, geaendert: 0, entfernt: 0 });
  });

  it("planhistorie: speichert nie heute oder Zukunft und lässt den laufenden Bestand byte-gleich", async () => {
    const { raum, t } = await neuerRaum();
    const vorher = JSON.stringify((await B.bestandLesenStreng(laden(), raum)).bestand);
    const vg = await ladeVorgang(t.lt1);
    const r = await jsonReq(hist, "/api/planhistorie", {
      token: t.lt1,
      rumpf: { aktion: "speichern", vorgang: vg, von: "2025-05-01", bis: "2027-12-31" },
    });
    expect(r.status).toBe(201);
    expect(r.zaehler).toMatchObject({ personen: 2, tage: 3 });
    expect(JSON.stringify((await B.bestandLesenStreng(laden(), raum)).bestand)).toBe(vorher);
    const liste = await jsonReq(hist, "/api/planhistorie", { methode: "GET", token: t.lt1 });
    const alleTage = liste.eintraege[0].personen.flatMap((p) => p.tage.map((x) => x[0]));
    expect(alleTage.every((d) => d < HEUTE)).toBe(true);
  });

  it("ausfallvorschlag: Stapel vergibt dieselbe Ersatzperson am selben Tag nicht doppelt und ändert nichts am Bestand", async () => {
    const { raum, t } = await neuerRaum({
      abweichungen: { [`x1|${TAG}`]: "F", [`x2|${TAG}`]: "F" },
    });
    const vorher = JSON.stringify((await B.bestandLesenStreng(laden(), raum)).bestand);
    const r = await jsonReq(ausMod.default, "/api/ausfallvorschlag", {
      token: t.pl1,
      rumpf: { ausfaelle: [{ personId: "x1", von: TAG }, { personId: "x2", von: TAG }] },
    });
    expect(r.status).toBe(200);
    const v1 = r.ergebnisse[0].direkt.find((k) => k.vorgemerkt);
    const v2 = r.ergebnisse[1].direkt.find((k) => k.vorgemerkt);
    expect(v1 && v2).toBeTruthy();
    expect(v1.personId).not.toBe(v2.personId);
    expect(JSON.stringify((await B.bestandLesenStreng(laden(), raum)).bestand)).toBe(vorher);
  });
});

describe("S24-16: Nebenläufigkeit, Versionskonflikte & Fail-Closed", () => {
  it("planaenderungen: unlesbare Monatsscherbe führt zu 503 statt Scheinentfernungen oder korruptem Basisstand", async () => {
    const { raum, t } = await neuerRaum({ abweichungen: { [`ma1|${TAG}`]: "F" } });
    const l0 = await jsonReq(aenMod.default, "/api/planaenderungen", { token: t.ma1, rumpf: { zeitraum: ZR } });
    expect(l0.status).toBe(200);
    expect((await jsonReq(aenMod.default, "/api/planaenderungen/gesehen", { token: t.ma1, rumpf: { zeitraum: ZR, stand: l0.stand } })).status).toBe(200);
    const standVorher = await laden().get(standMod.standSchluessel(raum, "ma1"), { type: "json" });

    const { blobs } = await laden().list({ prefix: `scherbe:${raum}:` });
    const scherbe = blobs.find((b) => b.key.includes("2027-03"));
    expect(scherbe).toBeTruthy();
    const dateiPfad = path.join(wurzel, "centric", `${encodeURIComponent(scherbe.key)}.json`);
    await writeFile(dateiPfad, "{kaputtes json", "utf8");

    const lKaputt = await jsonReq(aenMod.default, "/api/planaenderungen", { token: t.ma1, rumpf: { zeitraum: ZR } });
    expect(lKaputt.status).toBe(503);
    expect(lKaputt.ereignisse).toBeUndefined();

    const gKaputt = await jsonReq(aenMod.default, "/api/planaenderungen/gesehen", { token: t.ma1, rumpf: { zeitraum: ZR, stand: l0.stand } });
    expect(gKaputt.status).toBe(503);
    expect(await laden().get(standMod.standSchluessel(raum, "ma1"), { type: "json" })).toEqual(standVorher);
  });

  it("planaenderungen/gesehen: gleichzeitiger veralteter Stand vs. neuer Stand → 409/200 ohne Rücksetzen", async () => {
    const { raum, t } = await neuerRaum({ abweichungen: { [`ma1|${TAG}`]: "F" } });
    const alt = await jsonReq(aenMod.default, "/api/planaenderungen", { token: t.ma1, rumpf: { zeitraum: ZR } });
    await aendereBestand(raum, (b) => { b.mandanten[0].abweichungen[`ma1|${TAG}`] = "S"; });
    const neu = await jsonReq(aenMod.default, "/api/planaenderungen", { token: t.ma1, rumpf: { zeitraum: ZR } });
    expect(neu.stand).not.toBe(alt.stand);

    const [rAlt, rNeu] = await Promise.all([
      jsonReq(aenMod.default, "/api/planaenderungen/gesehen", { token: t.ma1, rumpf: { zeitraum: ZR, stand: alt.stand } }),
      jsonReq(aenMod.default, "/api/planaenderungen/gesehen", { token: t.ma1, rumpf: { zeitraum: ZR, stand: neu.stand } }),
    ]);
    expect(rAlt.status).toBe(409);
    expect(rNeu.status).toBe(200);
    const gespeichert = await laden().get(standMod.standSchluessel(raum, "ma1"), { type: "json" });
    const idx = Math.round((Date.parse(`${TAG}T00:00:00Z`) - Date.parse(`${ZR.von}T00:00:00Z`)) / 86400000);
    expect(gespeichert.zellen.zellen.ma1[idx]).toBe("S");
  });

  it("planhistorie: gleichzeitiges Speichern derselben Datei/Zeitspanne → genau 1× 201 und 1× 409; gleichzeitiges Löschen → 1× 200 und 1× 404", async () => {
    const { raum, t } = await neuerRaum();
    const vg1 = await ladeVorgang(t.lt1);
    const vg2 = await ladeVorgang(t.lt1);
    const [s1, s2] = await Promise.all([
      jsonReq(hist, "/api/planhistorie", { token: t.lt1, rumpf: { aktion: "speichern", vorgang: vg1, von: "2025-05-01", bis: "2025-05-31" } }),
      jsonReq(hist, "/api/planhistorie", { token: t.lt1, rumpf: { aktion: "speichern", vorgang: vg2, von: "2025-05-01", bis: "2025-05-31" } }),
    ]);
    expect([s1.status, s2.status].sort()).toEqual([201, 409]);
    const id = (s1.status === 201 ? s1 : s2).id;
    expect(await H.planhistorieLesen(laden(), raum, "m1")).toHaveLength(1);

    const [d1, d2] = await Promise.all([
      jsonReq(hist, "/api/planhistorie", { token: t.lt1, rumpf: { aktion: "loeschen", id } }),
      jsonReq(hist, "/api/planhistorie", { token: t.lt1, rumpf: { aktion: "loeschen", id } }),
    ]);
    expect([d1.status, d2.status].sort()).toEqual([200, 404]);
    expect(await H.planhistorieLesen(laden(), raum, "m1")).toEqual([]);
  });

  it("planhistorie: ungültige id oder personId bei loeschen liefert 400 statt den Filter still zu entfernen", async () => {
    const { raum, t } = await neuerRaum();
    const vg = await ladeVorgang(t.lt1);
    const s = await jsonReq(hist, "/api/planhistorie", {
      token: t.lt1,
      rumpf: { aktion: "speichern", vorgang: vg, von: "2025-05-01", bis: "2025-05-31" },
    });
    expect(s.status).toBe(201);

    for (const schlecht of [
      { aktion: "loeschen", id: s.id, personId: "" },
      { aktion: "loeschen", id: s.id, personId: 123 },
      { aktion: "loeschen", id: s.id, personId: {} },
      { aktion: "loeschen", id: "", personId: "ma1" },
      { aktion: "loeschen", id: 42, personId: "ma1" },
    ]) {
      const r = await jsonReq(hist, "/api/planhistorie", { token: t.lt1, rumpf: schlecht });
      expect(r.status, JSON.stringify(schlecht)).toBe(400);
      expect(r.code).toBe("RUMPF_UNGUELTIG");
    }
    const nach = await H.planhistorieLesen(laden(), raum, "m1");
    expect(nach).toHaveLength(1);
    expect(nach[0].personen.map((p) => p.personId).sort()).toEqual(["ma1", "ma2"]);
  });
});

describe("S24-16: Audit-Integrität & Löschbuch-Tor", () => {
  it("planhistorie: Protokoll enthält mandantId/rolle ohne Klartextnamen oder Zelltexte", async () => {
    const { t } = await neuerRaum();
    const vg = await ladeVorgang(t.lt1);
    const s = await jsonReq(hist, "/api/planhistorie", {
      token: t.lt1,
      rumpf: { aktion: "speichern", vorgang: vg, von: "2025-05-01", bis: "2025-05-31" },
    });
    expect(s.status).toBe(201);
    const d = await jsonReq(hist, "/api/planhistorie", { token: t.lt1, rumpf: { aktion: "loeschen", id: s.id } });
    expect(d.status).toBe(200);

    const { blobs } = await spurStore().list({ prefix: `${HEUTE}/planhistorie/` });
    expect(blobs.length).toBeGreaterThanOrEqual(2);
    const eintraege = await Promise.all(blobs.map((b) => spurStore().get(b.key, { type: "json" })));
    const eigene = eintraege.filter((e) => e && e.mandantId === "m1");
    expect(eigene.some((e) => e.ausgang === "gespeichert" && e.rolle === "leitung" && e.weg === "planhistorie")).toBe(true);
    expect(eigene.some((e) => e.ausgang === "geloescht" && e.rolle === "leitung" && e.weg === "planhistorie")).toBe(true);
    for (const e of eigene) {
      const txt = JSON.stringify(e);
      expect(txt).not.toMatch(/krank|PN-1|V_ma1|N_ma1|altplan\.xlsx/);
    }
  });

  it("planhistorie: raumTor weist Sitzung nach frisch angewandten Löschungen mit 503 LOESCHBUCH (retry-after: 2) ab", async () => {
    const { raum, t } = await neuerRaum();
    await KB.kontobuchGeprueft(laden());
    await WB.buchGeprueft(laden());
    L.loeschbuchErfassungSetzen(true);
    await L.loeschungenVermerken(laden(), [{ art: "person", raum, mandantId: "m1", personId: "x2" }]);
    await laden().delete(L.LOESCHBUCH_STAND(raum));
    process.env.CENTRIC_LOESCHBUCH = "true";

    const r = await jsonReq(hist, "/api/planhistorie", { methode: "GET", token: t.lt1 });
    expect(r.status).toBe(503);
    expect(r.code).toBe("LOESCHBUCH");
    expect(r.headers.get("retry-after")).toBe("2");
  });
});

describe("S24-16: Cross-Tenant im selben Raum", () => {
  it("planhistorie, planaenderungen und ausfallvorschlag trennen m1 und m2 strikt und blocken mismatching mandantId/betrieb", async () => {
    const { raum, t } = await neuerRaum(
      { abweichungen: { [`ma1|${TAG}`]: "F", [`x1|${TAG}`]: "F" } },
      { abweichungen: { [`ma1|${TAG}`]: "S", [`x1|${TAG}`]: "F" } },
    );
    // Planhistorie: Vorgang und Eintrag von m1 sind für m2 nicht nutzbar
    const vg1 = await ladeVorgang(t.lt1);
    const saved = await jsonReq(hist, "/api/planhistorie", {
      token: t.lt1,
      rumpf: { aktion: "speichern", vorgang: vg1, von: "2025-05-01", bis: "2025-05-31" },
    });
    expect(saved.status).toBe(201);
    expect((await jsonReq(hist, "/api/planhistorie", { methode: "GET", token: t.lt2 })).eintraege).toEqual([]);
    expect((await jsonReq(hist, "/api/planhistorie", { token: t.lt2, rumpf: { aktion: "loeschen", id: saved.id } })).status).toBe(404);
    expect((await jsonReq(hist, "/api/planhistorie", {
      token: t.lt2, rumpf: { aktion: "speichern", vorgang: vg1, von: "2025-05-01", bis: "2025-05-31" },
    })).status).toBe(404);
    expect((await jsonReq(hist, "/api/planhistorie", { methode: "GET", token: t.mismatch })).status).toBe(401);

    // Änderungsübersicht: identische Personenkennung ma1 in m1 und m2, aber getrennte Betriebe
    const l1 = await jsonReq(aenMod.default, "/api/planaenderungen", { token: t.ma1, rumpf: { zeitraum: ZR } });
    const l2 = await jsonReq(aenMod.default, "/api/planaenderungen", { token: t.ma2_m2, rumpf: { zeitraum: ZR } });
    expect(l1.stand).not.toBe(l2.stand);
    expect((await jsonReq(aenMod.default, "/api/planaenderungen/gesehen", {
      token: t.ma2_m2, rumpf: { zeitraum: ZR, stand: l1.stand },
    })).status).toBe(409);
    const msAen = await jsonReq(aenMod.default, "/api/planaenderungen/status", { methode: "GET", token: t.mismatch });
    expect(msAen.status).toBe(401);
    expect(msAen.verfuegbar).toBeUndefined();
    expect((await jsonReq(aenMod.default, "/api/planaenderungen", { token: t.mismatch, rumpf: { zeitraum: ZR } })).status).toBe(401);

    // Ausfallvorschlag: m1 sieht nie Personen aus m2, mismatch blockt mit 404
    const a1 = await jsonReq(ausMod.default, "/api/ausfallvorschlag", {
      token: t.lt1, rumpf: { ausfaelle: [{ personId: "x1", von: TAG }] },
    });
    expect(a1.status).toBe(200);
    expect(a1.text).not.toMatch(/FremdL|FremdM|FremdX|NurZwei|Geheim|only2/);
    const aUnbek = await jsonReq(ausMod.default, "/api/ausfallvorschlag", {
      token: t.lt1, rumpf: { ausfaelle: [{ personId: "only2", von: TAG }] },
    });
    expect(aUnbek.ergebnisse[0].status).toBe("unbekannt");
    const msAus = await jsonReq(ausMod.default, "/api/ausfallvorschlag/status", { methode: "GET", token: t.mismatch });
    expect(msAus.status).toBe(401);
    expect(msAus.verfuegbar).toBeUndefined();
    expect((await jsonReq(ausMod.default, "/api/ausfallvorschlag", {
      token: t.mismatch, rumpf: { ausfaelle: [{ personId: "x1", von: TAG }] },
    })).status).toBe(401);
    expect(await H.planhistorieLesen(laden(), raum, "m1")).toHaveLength(1);
  });
});
