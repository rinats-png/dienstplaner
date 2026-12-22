/* ==========================================================================
   W12-A: Verhaltensprüfungen für fünf aktive C-Funktionen:
     1. loeschweg       (CENTRIC_LOESCHWEG_KONTROLLIERT=true, CENTRIC_LOESCHBUCH=true —
                         ohne CENTRIC_DATENSCHUTZLAUF=an oder LOESCHWIRKUNG_FREIGEGEBEN)
     2. abloesebuch     (CENTRIC_ABLOESEBUCH=true — fail-closed 503 bei fehlendem/unlesbarem Buch)
     3. regelregister   (CENTRIC_REGELREGISTER_SCHREIBEN=true — Vorschau, Hash-Bindung, 2FA, 403, TOCTOU, UI)
     4. vertragsdaten   (CENTRIC_VERTRAGSDATEN=true — Betreiber-2FA, 503 fail-closed, TOCTOU, Persistenz, UI)
     5. rechtliches     (FREIGEGEBENER_STAND === null, Vorläufig-Hinweis, Navigation, Website-Konsistenz)
   Nur synthetische Daten, Wegwerfablage.
   ========================================================================== */
// zeit-ok: Uhr fest (fake timers, nur Date).
import { describe, it, expect, beforeAll, afterAll, afterEach, vi } from "vitest";
import { mkdtemp, rm, mkdir, copyFile, writeFile, readFile } from "node:fs/promises";
import { readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { VERSION } from "../src/migration.js";

const WIRT = "127.0.0.1:3000";
const JETZT = "2026-12-06T09:00:00Z";
const AB = "2027-01-15";
const PFEFFER = "pfeffer-w12a-nur-zum-pruefen-0123456789abcdef";
const GRUND = "Prüfung der Datenschutzstelle abgeschlossen, Frist bestätigt.";
const RECHT = { quelle: "Datenschutzstelle des Betreibers", fundstelle: "Prüfvermerk 2026-12 Nr. 9", fassung: "1", geprueftAm: "2026-12-05" };
const ANTRAG = { name: "uebergaben", status: "bestaetigt", begruendung: GRUND, rechtsgrundlage: RECHT, gueltigAb: AB };
const VERMERK = "Kündigung zum Jahresende dokumentiert.";
const SCHALTER_ALLE = [
  "CENTRIC_LOESCHWEG_KONTROLLIERT",
  "CENTRIC_LOESCHBUCH",
  "CENTRIC_TEILSPEICHERUNG",
  "CENTRIC_ABLOESEBUCH",
  "CENTRIC_WIDERRUFBUCH_SICHERUNG_STATUS",
  "CENTRIC_REGELREGISTER_SCHREIBEN",
  "CENTRIC_VERTRAGSDATEN",
];

let wurzel, zustand, statusVerz, laden, daten, B, G, A, SL, LB, KB, WS, ZF, BZ, K, RR, RRA, VS, VA, EINW, sitzungAnlegen, HEUTE, tag;
let AppMod, LfMod, RechtMod, RechtAnzMod;
let nr = 0;

const anfrage = async (pfad, { methode = "GET", rumpf, token } = {}) => {
  nr += 1;
  const kopf = { host: WIRT, origin: `http://${WIRT}`, "x-forwarded-for": `10.120.${Math.floor(nr / 250) % 250}.${nr % 250}` };
  if (methode !== "GET") kopf["content-type"] = "application/json";
  if (token) kopf.authorization = `Bearer ${token}`;
  const res = await daten(new Request(`http://${WIRT}${pfad}`, {
    method: methode,
    headers: kopf,
    ...(methode === "GET" ? {} : { body: JSON.stringify(rumpf || {}) }),
  }), {});
  const roh = await res.text();
  let d = {};
  try { d = JSON.parse(roh); } catch { /* leer */ }
  return { status: res.status, roh, ...d };
};

const betreiber = async (raum, { faktor = true } = {}) => {
  nr += 1;
  const schluessel = `pruef-w12a-betreiber-${raum}-${nr}`;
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
    einheit: null, konto: schluessel, zweifaktor: faktor,
  }, 24 * 3600 * 1000)).token;
  return { t, code };
};

const leitungSitzung = async (raum, mandantId = "m1") => (await sitzungAnlegen({
  bestand: raum, name: "Lea Leitung", rolle: "leitung", person: "l1", betrieb: 0, mandantId, einheit: null,
  konto: `pruef-w12a-leitung-${++nr}`, zweifaktor: true,
}, 2 * 3600 * 1000)).token;

const person = (id, rolle, einheit) => ({
  id, vorname: "V", nachname: `N${id}`, rolle, bereich: einheit, status: "aktiv",
  geburtstag: "1980-01-01", qualifikationen: [], zugehoerigkeit: [{ ab: "2020-01-01", einheitId: einheit }],
  telefon: "0", email: `${id}@example.org`,
});

const loeschBestand = () => G.personenAngleichen(G.uebergabenAngleichen({
  version: 9,
  stand: 1,
  mandanten: [{
    id: "m1",
    name: "W12A Haus",
    branche: "pflege",
    bundesland: "BE",
    status: "aktiv",
    einheiten: [{ id: "e1", name: "WB 1", versatzTage: 0 }],
    dienstarten: [{ id: "F", name: "Früh", start: "06:00", ende: "14:00", pause: 30, mindest: { mo_do: 0, fr: 0, sa: 0, so: 0 } }],
    zyklus: ["-"],
    anker: "2026-01-05",
    zyklusLaenge: 1,
    gruppen: [],
    versatzTageVon: {},
    einstellungen: { ruhezeit: 11, maxFolge: 6 },
    personen: [person("a1", "mitarbeiter", "e1"), person("l1", "leitung", "ALLE")],
    abweichungen: { [`a1|${tag(10)}`]: "F", [`a1|${tag(-1000)}`]: "F" },
    erfassung: {},
    einstempeln: {},
    wuensche: [],
    anfragen: [],
    nachrichten: [],
    abwesenheiten: [{ id: "ab1", personId: "a1", art: "krank", von: tag(-200), bis: tag(-199), grund: "Attest alt" }],
    aufbewahrung: { plandatenMonate: 24, stammdatenMonate: 6, gruendeMonate: 3 },
    aenderungen: [],
    freigaben: {},
    bestaetigungen: [],
    protokoll: [],
  }],
}));

beforeAll(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(JETZT));
  wurzel = await mkdtemp(path.join(tmpdir(), "centric-w12a-"));
  zustand = await mkdtemp(path.join(tmpdir(), "centric-w12a-zustand-"));
  statusVerz = await mkdtemp(path.join(tmpdir(), "centric-w12a-status-"));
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
  G = await import("../server/lib/gestalt.mjs");
  A = await import("../server/lib/aufbewahrung.mjs");
  SL = await import("../server/lib/standortloeschung.mjs");
  LB = await import("../server/lib/loeschbuch.mjs");
  KB = await import("../server/lib/kontowiderrufbuch.mjs");
  WS = await import("../server/lib/widerrufbuchsicherung.mjs");
  ZF = await import("../server/lib/zweifaktor.mjs");
  BZ = await import("../server/lib/betreiber-zweifaktor.mjs");
  K = await import("../server/lib/konten.mjs");
  RR = await import("../server/lib/regelregister.mjs");
  RRA = await import("../server/lib/regelregister-ablage.mjs");
  VS = await import("../server/lib/vertragsstatus.mjs");
  VA = await import("../server/lib/vertragsstatus-ablage.mjs");
  EINW = await import("../server/lib/einwilligung.mjs");
  ({ sitzungAnlegen } = await import("../server/lib/sitzungen.mjs"));
  const Z = await import("../server/lib/zeiterfassung.mjs");
  HEUTE = Z.heuteBerlin();
  tag = (n) => Z.tagePlus(HEUTE, n);
  AppMod = await import("../src/App.jsx");
  LfMod = await import("../src/ansichten/lohnfreigabe-freigaben.jsx");
  RechtMod = await import("../src/rechtstexte.jsx");
  RechtAnzMod = await import("../src/rechtstexte-anzeige.js");
}, 120000);

afterEach(async () => {
  for (const k of SCHALTER_ALLE) delete process.env[k];
  vi.setSystemTime(new Date(JETZT));
  LB.loeschbuchVergessen();
  KB.kontowiderrufbuchVergessen();
  KB.zustandRuecksprungSetzen(0);
  await laden().delete(RRA.REGISTER_SCHLUESSEL).catch(() => {});
  for (const b of (await laden().list({ prefix: "vertrag:" })).blobs) await laden().delete(b.key);
  await rm(path.join(zustand, VA.VERTRAG_ANKER_DATEI), { force: true });
});

afterAll(async () => {
  vi.useRealTimers();
  for (const d of [wurzel, zustand, statusVerz]) if (d) await rm(d, { recursive: true, force: true });
});

describe("W12-A 1. loeschweg + loeschbuch", () => {
  it("derselbe Tag: Teil-Lauf 1 (plan), Sicherung, Teil-Lauf 2 (grund) -> Restore spielt grund nach, stamm bleibt", () => {
    const start = loeschBestand();
    const nach1 = {
      ...start,
      mandanten: [A.raeumen(start.mandanten[0], HEUTE, { gesperrt: new Set(["grund", "stamm"]), sperrVermerk: true }).mandant],
    };
    const nach2 = {
      ...start,
      mandanten: [A.raeumen(nach1.mandanten[0], HEUTE, { gesperrt: new Set(["plan", "stamm"]), sperrVermerk: true }).mandant],
    };
    expect(nach1.mandanten[0].aufbewahrung.zuletztGeraeumt).toBe(HEUTE);
    expect(nach1.mandanten[0].aufbewahrung.zuletztGesperrt).toEqual(["grund", "stamm"]);
    expect(nach1.mandanten[0].abwesenheiten[0].grund).toBe("Attest alt");
    expect(nach2.mandanten[0].abwesenheiten[0].grund).toBe("");

    const buch = LB.loeschbuchNeu();
    const e1 = LB.loeschungenAusSchreiben(start, nach1, { ohne: true });
    const e2 = LB.loeschungenAusSchreiben(nach1, nach2, { ohne: true });
    expect(e1).toHaveLength(1);
    expect(e2).toHaveLength(1);
    for (const e of [...e1, ...e2]) LB.eintragAnhaengen(buch, { ...e, raum: "w12a-lb-r1" }, HEUTE, PFEFFER);

    const wieder = LB.bestandBereinigen(buch, nach1, "w12a-lb-r1", {
      raeumen: SL.raeumen, anonymisiere: A.anonymisiere, pfeffer: PFEFFER, standortKontrolliert: true,
    });
    expect(wieder.geaendert).toBe(1);
    expect(wieder.bestand.mandanten[0].abwesenheiten[0].grund).toBe("");
    expect(wieder.bestand.mandanten[0].aufbewahrung.zuletztGesperrt).toEqual(["stamm"]);

    const nochmal = LB.bestandBereinigen(buch, wieder.bestand, "w12a-lb-r1", {
      raeumen: SL.raeumen, anonymisiere: A.anonymisiere, pfeffer: PFEFFER, standortKontrolliert: true,
    });
    expect(nochmal.geaendert).toBe(0);
  });

  it("derselbe Tag: Teil-Lauf 1 (plan), Sicherung, voller Lauf 2 -> Restore räumt grund und leert zuletztGesperrt", () => {
    const start = loeschBestand();
    const nach1 = {
      ...start,
      mandanten: [A.raeumen(start.mandanten[0], HEUTE, { gesperrt: new Set(["grund", "stamm"]), sperrVermerk: true }).mandant],
    };
    const nachVoll = {
      ...start,
      mandanten: [A.raeumen(nach1.mandanten[0], HEUTE).mandant],
    };
    expect(nachVoll.mandanten[0].aufbewahrung.zuletztGesperrt).toBeUndefined();
    const buch = LB.loeschbuchNeu();
    for (const e of [
      ...LB.loeschungenAusSchreiben(start, nach1, { ohne: true }),
      ...LB.loeschungenAusSchreiben(nach1, nachVoll, { ohne: true }),
    ]) LB.eintragAnhaengen(buch, { ...e, raum: "w12a-lb-r2" }, HEUTE, PFEFFER);

    const wieder = LB.bestandBereinigen(buch, nach1, "w12a-lb-r2", {
      raeumen: SL.raeumen, anonymisiere: A.anonymisiere, pfeffer: PFEFFER, standortKontrolliert: true,
    });
    expect(wieder.geaendert).toBe(1);
    expect(wieder.bestand.mandanten[0].abwesenheiten[0].grund).toBe("");
    expect(wieder.bestand.mandanten[0].aufbewahrung.zuletztGesperrt).toBeUndefined();
  });

  it("POST /api/loeschlauf mit kategorien=['plan'] löscht nur plan, erhält grund und lässt Datenschutzlauf/Löschwirkung aus", async () => {
    process.env.CENTRIC_TEILSPEICHERUNG = "true";
    process.env.CENTRIC_LOESCHWEG_KONTROLLIERT = "true";
    expect(process.env.CENTRIC_DATENSCHUTZLAUF).not.toBe("an");
    expect(RR.LOESCHWIRKUNG_FREIGEGEBEN).toBe(false);
    const raum = "w12a-lw-http";
    await B.bestandSchreiben(laden(), raum, loeschBestand(), { durch: "Pruefung" });
    const token = await leitungSitzung(raum);

    const v = await anfrage("/api/loeschlauf", { methode: "POST", token, rumpf: { vorschau: true, kategorien: ["plan"] } });
    expect(v.status, v.roh).toBe(200);
    expect(v.faellig).toBe(true);
    expect(v.gewaehlt).toEqual(["plan"]);
    expect(v.kennung).toMatch(/^[0-9a-f]{32}$/);

    const falsch = await anfrage("/api/loeschlauf", { methode: "POST", token, rumpf: { bestaetigt: v.kennung } });
    expect(falsch.status).toBe(409);

    const ok = await anfrage("/api/loeschlauf", { methode: "POST", token, rumpf: { bestaetigt: v.kennung, kategorien: ["plan"] } });
    expect(ok.status, ok.roh).toBe(200);
    expect(ok.ausgefuehrt).toBe(true);
    expect(ok.gewaehlt).toEqual(["plan"]);

    const geladen = (await B.bestandLesenStreng(laden(), raum)).bestand.mandanten[0];
    expect(geladen.abweichungen[`a1|${tag(-1000)}`]).toBeUndefined();
    expect(geladen.abweichungen[`a1|${tag(10)}`]).toBe("F");
    expect(geladen.abwesenheiten[0].grund).toBe("Attest alt");
  });

  it("CENTRIC_LOESCHBUCH=true: beschädigtes Löschbuch sperrt GET /api/bestand mit 503 LOESCHBUCH", async () => {
    process.env.CENTRIC_LOESCHBUCH = "true";
    const raum = "w12a-lb-503";
    await B.bestandSchreiben(laden(), raum, loeschBestand(), { durch: "Pruefung" });
    const token = await leitungSitzung(raum);
    await LB.loeschbuchGeprueft(laden());
    const datei = path.join(zustand, LB.LOESCHBUCH_DATEI);
    const original = await readFile(datei, "utf8");
    await writeFile(datei, "{kaputt");
    LB.loeschbuchVergessen();
    try {
      const r = await anfrage("/api/bestand", { token });
      expect(r.status).toBe(503);
      expect(r.code).toBe("LOESCHBUCH");
    } finally {
      await writeFile(datei, original);
      LB.loeschbuchVergessen();
    }
  });
});

describe("W12-A 2. abloesebuch (503 fail-closed)", () => {
  it("CENTRIC_ABLOESEBUCH=true sperrt bei fehlender Statusvariable, fehlender/kaputter Kopie und kaputtem Buch", async () => {
    const statusDatei = path.join(statusVerz, "widerrufbuch-status.json");
    const kopieVerz = path.join(statusVerz, WS.LETZTE_KOPIE);
    const buchDatei = path.join(zustand, KB.KONTOBUCH_DATEI);
    await KB.kontobuchGeprueft(laden());
    const originalBuch = await readFile(buchDatei, "utf8");
    const altEnv = process.env.NODE_ENV;
    process.env.CENTRIC_ABLOESEBUCH = "true";
    try {
      await expect(KB.abgeloestImBuch(laden(), ["faktor|w12a|g:1"])).rejects.toThrow(/CENTRIC_WIDERRUFBUCH_SICHERUNG_STATUS/);
      expect(await WS.widerrufbuchSicherungPruefen()).toMatchObject({ stufe: "kritisch" });

      process.env.CENTRIC_WIDERRUFBUCH_SICHERUNG_STATUS = statusDatei;
      await rm(kopieVerz, { recursive: true, force: true });
      KB.zustandRuecksprungSetzen(0, { ms: 0 });
      await expect(KB.abgeloestImBuch(laden(), ["faktor|w12a|g:1"])).rejects.toThrow(/keine Kopie/);

      await mkdir(kopieVerz, { recursive: true });
      await writeFile(path.join(kopieVerz, KB.KONTOBUCH_DATEI), "{kaputt");
      KB.zustandRuecksprungSetzen(0, { ms: 0 });
      await expect(KB.abgeloestImBuch(laden(), ["faktor|w12a|g:1"])).rejects.toThrow(/nicht prüfbar/);

      await copyFile(buchDatei, path.join(kopieVerz, KB.KONTOBUCH_DATEI));
      KB.zustandRuecksprungSetzen(0, { ms: 0 });
      expect(await KB.abgeloestImBuch(laden(), ["faktor|w12a|g:1"])).toBe(false);

      await KB.abloesungVermerken(laden(), ["faktor|w12a-rev|g:1"], "w12a");
      KB.kontowiderrufbuchVergessen();
      expect(await KB.abgeloestImBuch(laden(), ["faktor|w12a-rev|g:1"])).toBe(true);

      await writeFile(buchDatei, "{kaputt");
      KB.kontowiderrufbuchVergessen();
      KB.zustandRuecksprungSetzen(0, { ms: 0 });
      await expect(KB.abgeloestImBuch(laden(), ["faktor|w12a|g:1"])).rejects.toThrow();

      process.env.NODE_ENV = "production";
      expect(await ZF.abloesebuchWirksam(laden())).toBe("buch");
    } finally {
      process.env.NODE_ENV = altEnv;
      await writeFile(buchDatei, originalBuch);
      KB.kontowiderrufbuchVergessen();
    }
  });
});

describe("W12-A 3. regelregister", () => {
  it("Vorschau, Hash-Bindung, gleichzeitiges Ändern, Rollen 403, Persistenz und UI-Maske", async () => {
    process.env.CENTRIC_REGELREGISTER_SCHREIBEN = "true";
    const raum = "w12a-rr";
    const m = AppMod.leererMandant("W12A Regel", "pflege");
    m.id = "m1"; m.personen = [{ id: "l1", name: "Lea Leitung", rolle: "leitung", personalnummer: "L-1" }]; m.uebergaben = [{ id: "u1", datum: "2020-01-10", text: "alt" }];
    await B.bestandSchreiben(laden(), raum, { version: VERSION, mandanten: [m] }, { durch: "Pruefung" });
    const b = await betreiber(raum);
    const l = await leitungSitzung(raum);

    expect((await anfrage("/api/regelregister", { token: l })).status).toBe(403);
    const v = await anfrage("/api/regelregister-aendern", { methode: "POST", token: b.t, rumpf: { aktion: "vorschau", antrag: ANTRAG, zweifaktor: b.code() } });
    expect(v.status, v.roh).toBe(200);
    expect(v.vorschau.hash).toMatch(/^[0-9a-f]{64}$/);

    const falschHash = await anfrage("/api/regelregister-aendern", {
      methode: "POST", token: b.t, rumpf: { aktion: "aendern", antrag: ANTRAG, vorschauHash: "0".repeat(64), zweifaktor: b.code() },
    });
    expect(falschHash.status).toBe(409);
    expect(falschHash.code).toBe("VORSCHAU_ABWEICHEND");

    const b2 = await betreiber(raum);
    const [r1, r2] = await Promise.all([
      anfrage("/api/regelregister-aendern", { methode: "POST", token: b.t, rumpf: { aktion: "aendern", antrag: ANTRAG, vorschauHash: v.vorschau.hash, zweifaktor: b.code() } }),
      anfrage("/api/regelregister-aendern", { methode: "POST", token: b2.t, rumpf: { aktion: "aendern", antrag: ANTRAG, vorschauHash: v.vorschau.hash, zweifaktor: b2.code() } }),
    ]);
    const statusListe = [r1.status, r2.status].sort((x, y) => x - y);
    expect(statusListe).toEqual([200, 409]);

    const erneut = await anfrage("/api/regelregister", { token: b.t });
    expect(erneut.status).toBe(200);
    expect(erneut.loeschwirkung).toEqual({ freigegeben: false });
    expect(erneut.historie).toHaveLength(1);
    expect(RR.registerPruefen((await RRA.registerLesen(laden())).register).ok).toBe(true);

    const html = renderToStaticMarkup(h(LfMod.RegelregisterKarte, { vorgabe: erneut, vorschauVorgabe: v.vorschau, antragVorgabe: "uebergaben" }));
    expect(html).toContain("ohne Löschwirkung");
    expect(html).toContain("Änderung vorschlagen");
    const quelle = readFileSync(path.join(import.meta.dirname, "..", "src/ansichten/lohnfreigabe-freigaben.jsx"), "utf8");
    expect(quelle).toMatch(/VORSCHAU_ABWEICHEND.*setVorschau\(null\)/);
  });
});

describe("W12-A 4. vertragsdaten", () => {
  it("kaputter Raum liefert 503 RAUM_UNLESBAR (nicht 404); fehlender Raum 404; Doppel-Anlage 409; Übergänge persistent", async () => {
    process.env.CENTRIC_VERTRAGSDATEN = "true";
    const raumOk = "w12a-vt-ok";
    const raumKaputt = "w12a-vt-kaputt";
    const m = AppMod.leererMandant("W12A Vertrag", "pflege");
    m.id = "m1"; m.personen = [{ id: "l1", name: "Lea Leitung", rolle: "leitung", personalnummer: "L-1" }];
    await B.bestandSchreiben(laden(), raumOk, { version: VERSION, mandanten: [m] }, { durch: "Pruefung" });
    await writeFile(path.join(wurzel, "centric", `kern%3A${raumKaputt}.json`), "{kaputt");
    const b = await betreiber(raumOk);

    const kaputtErg = await anfrage("/api/vertrag-aendern", {
      methode: "POST", token: b.t, rumpf: { aktion: "anlegen", raum: raumKaputt, mandantId: "m1", zweifaktor: b.code() },
    });
    expect(kaputtErg.status).toBe(503);
    expect(kaputtErg.code).toBe("RAUM_UNLESBAR");

    const fehltErg = await anfrage("/api/vertrag-aendern", {
      methode: "POST", token: b.t, rumpf: { aktion: "anlegen", raum: "w12a-vt-fehlt", mandantId: "m1", zweifaktor: b.code() },
    });
    expect(fehltErg.status).toBe(404);
    expect(fehltErg.code).toBe("BETRIEB_FEHLT");

    const b2 = await betreiber(raumOk);
    const [a1, a2] = await Promise.all([
      anfrage("/api/vertrag-aendern", { methode: "POST", token: b.t, rumpf: { aktion: "anlegen", raum: raumOk, mandantId: "m1", zweifaktor: b.code() } }),
      anfrage("/api/vertrag-aendern", { methode: "POST", token: b2.t, rumpf: { aktion: "anlegen", raum: raumOk, mandantId: "m1", zweifaktor: b2.code() } }),
    ]);
    expect([a1.status, a2.status].sort((x, y) => x - y)).toEqual([200, 409]);

    const aktiv = await anfrage("/api/vertrag-aendern", {
      methode: "POST", token: b.t, rumpf: { aktion: "wechseln", raum: raumOk, mandantId: "m1", nach: "aktiv", am: "2026-12-06", vertragsbeginn: "2026-12-06", vermerk: VERMERK, zweifaktor: b.code() },
    });
    expect(aktiv.status, aktiv.roh).toBe(200);
    const gek = await anfrage("/api/vertrag-aendern", {
      methode: "POST", token: b.t, rumpf: { aktion: "wechseln", raum: raumOk, mandantId: "m1", nach: "gekuendigt", am: "2026-12-06", vertragsendeAm: "2027-01-31", vermerk: VERMERK, zweifaktor: b.code() },
    });
    expect(gek.status, gek.roh).toBe(200);
    const rueck = await anfrage("/api/vertrag-aendern", {
      methode: "POST", token: b.t, rumpf: { aktion: "wechseln", raum: raumOk, mandantId: "m1", nach: "aktiv", am: "2026-12-06", vermerk: "Kündigung einvernehmlich zurückgenommen.", zweifaktor: b.code() },
    });
    expect(rueck.status, rueck.roh).toBe(200);
    expect(rueck.vertrag.kuendigungAm).toBeNull();
    expect(rueck.vertrag.vertragsendeAm).toBeNull();

    const detail = await anfrage(`/api/vertraege?raum=${raumOk}&mandantId=m1`, { token: b.t });
    expect(detail.status).toBe(200);
    expect(detail.vertrag.historie).toHaveLength(4);
    expect(detail.folge.loeschung).toBe(false);
    expect(VS.vertragPruefen((await VA.vertragLesen(laden(), raumOk, "m1", { mitAnker: true })).vertrag).ok).toBe(true);

    const quelle = readFileSync(path.join(import.meta.dirname, "..", "src/ansichten/lohnfreigabe-freigaben.jsx"), "utf8");
    expect(quelle).toMatch(/await detailNachladen\(r\.vertrag\)/);
  });
});

describe("W12-A 5. rechtliches (FREIGEGEBENER_STAND unverändert)", () => {
  it("FREIGEGEBENER_STAND ist null; App zeigt nur Impressum/Datenschutz mit Entwurfshinweis; Website trägt Vorläufig-Hinweis", () => {
    expect(EINW.FREIGEGEBENER_STAND).toBeNull();
    expect(RechtAnzMod.RECHTSTEXTE_ANGEZEIGT).toEqual(["impressum", "datenschutz"]);
    const html = renderToStaticMarkup(h(RechtMod.Rechtliches, { flaeche: true }));
    expect(html).toContain('role="note"');
    expect(html).toContain("Entwurf — öffentlich einsehbar, nicht rechtlich geprüft.");
    expect(html).toContain("bis zur rechtlichen Prüfung hier nicht angezeigt");
    const website = readFileSync(path.join(import.meta.dirname, "..", "website/build.py"), "utf8");
    expect(website).toContain("Rinat Schmidt");
    expect(website).toContain("info@centric-dienstplanung.de");
    expect(website).toContain("Dieser Text ist vorläufig");
    expect(website).toContain("Dieser Text ist eine Vorlage");
    expect(website).toContain("<strong>Vertragsentwurf.</strong>");
  });
});
