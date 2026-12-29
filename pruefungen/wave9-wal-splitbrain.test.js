/* ==========================================================================
   WAL-JOURNAL SPLIT-BRAIN REGRESSIONSTEST

   Prüft die beiden im Audit von bestandSchreiben()-Aufrufern gefundenen
   Split-Brain-Stellen unter echter Fehler-Injektion gegen die Dateiablage:

     1. server/lib/ausfallkette-takt.mjs (rundeAusfuehren):
        - Fehler VOR journal:${raum}: rueckrollen() räumt kKey, wKey und
          zustellwarte:* sauber ab.
        - Fehler NACH journal:${raum} (kern-Write wirft EIO): rueckrollen()
          läuft NICHT; Kette, Warteauftrag und Zustellmarker bleiben erhalten
          und passen nach dem Vorwärts-Einspielen des Journals exakt zum Bestand.

     2. server/funktionen/daten.mjs (POST /api/sicherungsschluessel, pexportMeldet):
        - Fehler NACH journal:${raum} + nicht lesbarer Bestand (kern-Read wirft):
          offenes Journal enthält n-pexport-${skNr}- → Schlüssel bleibt erhalten
          (200), nächstes Lesen spielt Journal mit passender Mitteilung ein.
        - Fehler VOR journal:${raum} + nicht lesbarer Bestand:
          kein passendes Journal → fail-closed 503, Schlüssel widerrufen/gelöscht.

   Aufruf: npx vitest run pruefungen/wave9-wal-splitbrain.test.js --maxWorkers=1
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll, beforeEach, vi } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { aufbauen, hash } from "./hilfen/szenario.mjs";

const storeHook = vi.hoisted(() => ({ intercept: null }));
vi.mock("../server/lib/ablage.mjs", async (original) => {
  const mod = await original();
  return {
    ...mod,
    getStore: (opts) => {
      const store = mod.getStore(opts);
      if (!opts || opts.name !== "centric") return store;
      return new Proxy(store, {
        get(target, prop) {
          const fn = target[prop];
          if (typeof fn !== "function") return fn;
          return (...args) => {
            if (typeof storeHook.intercept === "function") {
              const res = storeHook.intercept(String(prop), args, target);
              if (res !== undefined) return res;
            }
            return fn.apply(target, args);
          };
        },
      });
    },
  };
});

const LIMIT = 60000;
const DATUM = "2099-06-15";
const JETZT_AK = new Date("2099-06-10T08:00:00Z");
const JETZT_SK = Date.parse("2027-03-01T09:00:00Z");

describe("WAL-Journal Split-Brain-Schutz", () => {
  let tmpAk, ablageAk, B, AKT, AK, Z, ZF, BZ, ms = JETZT_SK;

  beforeAll(async () => {
    tmpAk = await mkdtemp(path.join(tmpdir(), "centric-wal-sb-ak-"));
    process.env.CENTRIC_DATEN = tmpAk;
    process.env.CENTRIC_ABLAGE = "dateien";
    ablageAk = (await import("../server/lib/ablage.mjs")).getStore({ name: "centric", consistency: "strong" });
    B = await import("../server/lib/bestand.mjs");
    AKT = await import("../server/lib/ausfallkette-takt.mjs");
    AK = await import("../server/lib/ausfallkette.mjs");

    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date(JETZT_SK));
    Z = await aufbauen("wal-sb");
    ZF = await import("../server/lib/zweifaktor.mjs");
    BZ = await import("../server/lib/betreiber-zweifaktor.mjs");
  }, LIMIT);

  beforeEach(async () => {
    storeHook.intercept = null;
    await Z.taktLeeren();
  });

  afterAll(async () => {
    storeHook.intercept = null;
    vi.useRealTimers();
    await Z?.abbauen();
    if (tmpAk) await rm(tmpAk, { recursive: true, force: true });
  });

  function akBetrieb(id) {
    return {
      version: 9,
      stand: 0,
      tarife: [],
      rechnungen: [],
      protokoll: [],
      mandanten: [{
        id,
        name: "WAL-Testbetrieb",
        bundesland: "NW",
        standorte: [{ id: "st1", name: "Standort 1", bundesland: "NW" }],
        einheiten: [{ id: "e1", name: "Einheit 1", standortId: "st1" }],
        dienstarten: [{ id: "F", name: "Früh", start: "06:00", ende: "14:00", mindest: { mo_do: 1, fr: 1, sa: 1, so: 1 } }],
        zyklus: { tage: ["-"] },
        anker: "2099-06-01",
        personen: [
          { id: "p1", vorname: "A", nachname: "Krank", rolle: "mitarbeiter", bereich: "e1", qualifikationen: [], eintritt: "2020-01-01", zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }] },
          { id: "p2", vorname: "B", nachname: "Frei", rolle: "mitarbeiter", bereich: "e1", qualifikationen: [], eintritt: "2020-01-01", zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }] },
          { id: "l1", vorname: "L", nachname: "Leitung", rolle: "leitung", bereich: "ALLE", qualifikationen: [], eintritt: "2020-01-01", zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }] },
        ],
        abweichungen: { [`p1|${DATUM}`]: "F" },
        abwesenheiten: [{ id: "ab-p1", personId: "p1", art: "krank", von: DATUM, bis: DATUM }],
        krankmeldungen: [],
        erfassung: {},
        einstempeln: {},
        aenderungen: [],
        nachrichten: [],
        einspruenge: [],
        anfragen: [],
        freigaben: {},
        einstellungen: {
          ruhezeit: 11,
          maxFolge: 6,
          maxNachtFolge: 4,
          ausfallkette: {
            an: true,
            freigabeRef: "FG-WAL-01",
            zustellpruefungOk: true,
            zustellpruefungAm: "2099-06-01T09:00:00.000Z",
            zustellpruefungRef: "ZP-WAL-01",
          },
        },
      }],
    };
  }

  it("ausfallkette-takt (rundeAusfuehren): Pre-Journal-Fehler rollt zurück; Post-Journal-Fehler behält Sidecars", async () => {
    // 1. Pre-Journal-Fehler -> rueckrollen() entfernt Kette und Warteauftrag
    const raumPre = "ak-wal-pre";
    await B.bestandSchreiben(ablageAk, raumPre, akBetrieb("m1"), { durch: "test" });
    storeHook.intercept = (prop, args) => {
      if ((prop === "setJSON" || prop === "set") && String(args[0]) === `journal:${raumPre}`) {
        return Promise.reject(Object.assign(new Error("synth-ak-journal-fail"), { code: "EIO" }));
      }
      return undefined;
    };
    await expect(AKT.ketteStartenOderAktualisieren({
      store: ablageAk, raum: raumPre, mandantId: "m1", datum: DATUM, dienstId: "F", einheitId: "e1",
      ausloeser: "krankmeldung_endgueltig", ausfallPersonId: "p1", jetzt: JETZT_AK, opt: { an: true, sendePush: async () => ({ ok: true }) },
    })).rejects.toThrow("synth-ak-journal-fail");
    storeHook.intercept = null;
    expect(await AKT.ladeBetriebsketten(ablageAk, raumPre, "m1")).toHaveLength(0);
    const wPre = await ablageAk.list({ prefix: `ausfallwarte:${raumPre}:` });
    expect(wPre.blobs).toHaveLength(0);

    // 2. Post-Journal-Fehler (kern-Write wirft) -> Sidecars bleiben erhalten, Journal-Replay konsistent
    const raumPost = "ak-wal-post";
    await B.bestandSchreiben(ablageAk, raumPost, akBetrieb("m1"), { durch: "test" });
    storeHook.intercept = (prop, args) => {
      if ((prop === "setJSON" || prop === "set") && String(args[0]).startsWith(`kern:${raumPost}`)) {
        return Promise.reject(Object.assign(new Error("synth-ak-kern-fail"), { code: "EIO" }));
      }
      return undefined;
    };
    await expect(AKT.ketteStartenOderAktualisieren({
      store: ablageAk, raum: raumPost, mandantId: "m1", datum: DATUM, dienstId: "F", einheitId: "e1",
      ausloeser: "krankmeldung_endgueltig", ausfallPersonId: "p1", jetzt: JETZT_AK, opt: { an: true, sendePush: async () => ({ ok: true }) },
    })).rejects.toThrow("synth-ak-kern-fail");
    storeHook.intercept = null;

    const ketten = await AKT.ladeBetriebsketten(ablageAk, raumPost, "m1");
    expect(ketten).toHaveLength(1);
    expect(ketten[0].status).toBe(AK.AUSFALLKETTE_ZUSTAENDE.WARTET_ANTWORT);
    const wPost = await ablageAk.get(AKT.warteSchluessel(raumPost, "m1", ketten[0].id), { type: "json" });
    expect(wPost).toBeTruthy();

    // Nach Journal-Replay ist das System-Angebot im Bestand exakt der erhaltenen Kette zugeordnet
    const nach = await B.bestandLesenStreng(ablageAk, raumPost);
    const sysAnf = nach.bestand.mandanten[0].anfragen.filter((a) => a.ketteId === ketten[0].id);
    expect(sysAnf.length).toBeGreaterThanOrEqual(1);
  }, LIMIT);

  async function leitungMitFaktor(name) {
    const raum = Z.raum(name);
    await Z.betriebAnlegen(raum);
    const g = (await Z.B.bestandLesen(Z.laden(), raum)).bestand;
    g.mandanten[0].personen = g.mandanten[0].personen.map((p) => (p.id === "p_2" ? { ...p, iban: "DE00SYNTHETISCH" } : p));
    await Z.B.bestandSchreiben(Z.laden(), raum, g, { durch: "Pruefung" });
    const konto = await Z.zugangskonto(raum, { rolle: "leitung", person: "p_1" });
    const id = BZ.rollenZweifaktorId(konto);
    const ein = await ZF.zweifaktorBeginnen(Z.laden(), id, { name: "Leitung" });
    const geheim = ZF.base32Dekodieren(ein.geheimnis);
    await ZF.zweifaktorBestaetigen(Z.laden(), id, ZF.hotp(geheim, ZF.schrittZu(ms)), ms);
    const code = () => { ms += 30_000; vi.setSystemTime(new Date(ms)); return ZF.hotp(geheim, ZF.schrittZu(ms)); };
    const s = await Z.S.sitzungAnlegen({ bestand: raum, rolle: "leitung", person: "p_1", betrieb: 0, konto, name: "Leitung", zweifaktor: true }, 24 * 3600 * 1000);
    return { raum, token: s.token, code };
  }

  it("sicherungsschluessel (pexportMeldet): Post-Journal-Fehler + unlesbarer Bestand hält Schlüssel; Pre-Journal widerruft fail-closed", async () => {
    // 1. Pre-Journal-Fehler + kern-Read-Fehler -> fail-closed 503, Schlüssel gelöscht
    const lPre = await leitungMitFaktor("skwalpre");
    let preJournalHit = false;
    storeHook.intercept = (prop, args) => {
      const key = String(args[0]);
      if ((prop === "setJSON" || prop === "set") && key === `journal:${lPre.raum}`) {
        preJournalHit = true;
        return Promise.reject(Object.assign(new Error("synth-sk-journal-fail"), { code: "EIO" }));
      }
      if (preJournalHit && (prop === "get" || prop === "getWithMetadata") && key.startsWith(`kern:${lPre.raum}`)) {
        return Promise.reject(Object.assign(new Error("synth-sk-read-fail"), { code: "EIO" }));
      }
      return undefined;
    };
    const totpPre = lPre.code();
    const resPre = await Z.bearer(Z.daten, "/api/sicherungsschluessel", lPre.token, {
      methode: "POST", rumpf: { umfang: "personal", zweck: "anbieterwechsel", zweifaktor: totpPre },
    });
    storeHook.intercept = null;
    expect(preJournalHit).toBe(true);
    expect(resPre.status).toBe(503);
    const skPre = await Z.ablageArbeit().list({ prefix: "sk:" });
    expect(skPre.blobs).toHaveLength(0);

    // 2. Post-Journal-Fehler + kern-Read-Fehler (Journal lesbar mit n-pexport-Marke) -> Schlüssel bleibt (200), Journal-Replay liefert Mitteilung
    const lPost = await leitungMitFaktor("skwalpost");
    let postKernWriteHit = false;
    storeHook.intercept = (prop, args) => {
      const key = String(args[0]);
      if ((prop === "setJSON" || prop === "set") && key.startsWith(`kern:${lPost.raum}`)) {
        postKernWriteHit = true;
        return Promise.reject(Object.assign(new Error("synth-sk-kern-fail"), { code: "EIO" }));
      }
      if (postKernWriteHit && (prop === "get" || prop === "getWithMetadata") && key.startsWith(`kern:${lPost.raum}`)) {
        return Promise.reject(Object.assign(new Error("synth-sk-read-fail"), { code: "EIO" }));
      }
      return undefined;
    };
    const totpPost = lPost.code();
    const resPost = await Z.bearer(Z.daten, "/api/sicherungsschluessel", lPost.token, {
      methode: "POST", rumpf: { umfang: "personal", zweck: "anbieterwechsel", zweifaktor: totpPost },
    });
    storeHook.intercept = null;
    expect(postKernWriteHit).toBe(true);
    expect(resPost.status, JSON.stringify(resPost.daten)).toBe(200);
    const roh = resPost.daten.schluessel;
    expect(roh).toBeTruthy();
    expect(await Z.ablageArbeit().get(`sk:${hash(roh)}`, { type: "json" })).toBeTruthy();
    const nachPost = await Z.B.bestandLesenStreng(Z.laden(), lPost.raum);
    const skNr = hash(roh).slice(0, 12);
    expect(nachPost.bestand.mandanten[0].nachrichten.some((n) => n && String(n.id).startsWith(`n-pexport-${skNr}-`))).toBe(true);
  }, LIMIT);
});
