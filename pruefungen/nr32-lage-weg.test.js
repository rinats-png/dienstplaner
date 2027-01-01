/* Nr. 32/33: GET /lage liefert die Meldungen, POST /lage handelt — nur Betreiber, über den echten Handler.
   Wegwerfablage, synthetische Daten, kein Netz. */
// zeit-ok: keine datumsabhängige Erwartung; Zeitpunkte nur als „jetzt“ des Handlers.
import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

const WIRT = "pruef.invalid";
let wurzel, lage, btGeheim, btJetzt;
const tokens = {};
const naechsterCode = async () => {
  const ZF = await import("../server/lib/zweifaktor.mjs");
  btJetzt += 30_000;
  vi.setSystemTime(btJetzt);
  return ZF.hotp(btGeheim, ZF.schrittZu(btJetzt));
};
const ruf = async (token, rumpf) => {
  const headers = { host: WIRT, origin: `http://${WIRT}`, "x-forwarded-for": "10.32.0.1", ...(token ? { authorization: `Bearer ${token}` } : {}) };
  const a = await lage(new Request(`http://${WIRT}/lage?tage=1`, rumpf
    ? { method: "POST", headers, body: typeof rumpf === "string" ? rumpf : JSON.stringify(rumpf) } : { headers }), {});
  return { status: a.status, ...(await a.json()) };
};

beforeAll(async () => {
  btJetzt = Date.parse("2026-12-20T10:00:15.000Z");
  vi.useFakeTimers({ now: btJetzt, toFake: ["Date"] });
  wurzel = await mkdtemp(path.join(tmpdir(), "centric-nr32-"));
  process.env.CENTRIC_DATEN = wurzel;
  process.env.CENTRIC_ABLAGE = "dateien";
  process.env.CENTRIC_PFEFFER = "pfeffer-nur-zum-pruefen-0123456789";
  lage = (await import("../server/funktionen/lage.mjs")).default;
  const { getStore } = await import("../server/lib/ablage.mjs");
  const K = await import("../server/lib/konten.mjs");
  const ZF = await import("../server/lib/zweifaktor.mjs");
  const BZ = await import("../server/lib/betreiber-zweifaktor.mjs");
  const { sitzungAnlegen } = await import("../server/lib/sitzungen.mjs");
  const store = getStore({ name: "centric", consistency: "strong" });
  const btSchluessel = "pruef-nr32-bt";
  await K.kontoSchreiben(store, btSchluessel, {
    bestand: "raum-nr32", name: "betreiber", rolle: "betreiber", person: null, betrieb: 0, mandantId: null,
    angelegt: new Date(btJetzt).toISOString(),
  });
  const btFid = BZ.betreiberZweifaktorId(btSchluessel);
  const btEin = await ZF.zweifaktorBeginnen(store, btFid, { name: "betreiber" });
  btGeheim = ZF.base32Dekodieren(btEin.geheimnis);
  await ZF.zweifaktorBestaetigen(store, btFid, ZF.hotp(btGeheim, ZF.schrittZu(btJetzt)), btJetzt);
  const sitz = (rolle, extra = {}) => sitzungAnlegen({ bestand: "raum-nr32", name: rolle, rolle, person: `p_${rolle}`,
    betrieb: 0, mandantId: "m-a", ...extra }, 600000).then((x) => x.token);
  tokens.betreiber = await sitz("betreiber", { person: null, mandantId: null, konto: btSchluessel, zweifaktor: true });
  tokens.leitung = await sitz("leitung");
  for (const flag of ["demo", "nurSicherung", "intelligence", "platzhalter"]) {
    tokens[flag] = await sitz("betreiber", { person: null, mandantId: null, [flag]: true });
  }
}, 120000);
afterAll(async () => {
  vi.useRealTimers();
  if (wurzel) await rm(wurzel, { recursive: true, force: true });
});

describe("/lage: Meldungen", { timeout: 120000 }, () => {
  it("ohne Sitzung 401, andere Rollen 403, lesend wie handelnd", async () => {
    expect((await ruf(null, { aktion: "vorfall-anlegen" })).status).toBe(401);
    expect((await ruf(tokens.leitung, { aktion: "vorfall-anlegen" })).status).toBe(403);
    expect((await ruf(tokens.leitung)).status).toBe(403);
  });
  it("Betreiber-Sitzungen mit Sonderflags (demo, nurSicherung, intelligence, platzhalter) werden fail-closed abgewiesen", async () => {
    for (const flag of ["demo", "intelligence", "platzhalter"]) {
      const g = await ruf(tokens[flag]);
      expect(g.status, `GET ${flag}`).toBe(403);
      expect(g.fehler, `GET ${flag}`).toBe("Keine Berechtigung.");
      expect(g.meldungen, `GET ${flag}`).toBeUndefined();
      expect(g.zugangsinventur, `GET ${flag}`).toBeUndefined();
      expect(g.letzte, `GET ${flag}`).toBeUndefined();
      expect(g.selbststarts, `GET ${flag}`).toBeUndefined();
      const p = await ruf(tokens[flag], { aktion: "vorfall-anlegen" });
      expect(p.status, `POST ${flag}`).toBe(403);
      expect(p.fehler, `POST ${flag}`).toBe("Keine Berechtigung.");
    }
    /* Realer Lauf: arbeitssitzungLesen weist nurSicherung ohne gültigen Sicherungsschlüssel bereits mit 401 ab. */
    expect((await ruf(tokens.nurSicherung)).status, "GET nurSicherung real").toBe(401);
    expect((await ruf(tokens.nurSicherung, { aktion: "vorfall-anlegen" })).status, "POST nurSicherung real").toBe(401);

    /* Direkter Handler-Schutz (Defense-in-Depth): auch wenn arbeitssitzungLesen eine Sitzung mit Sonderflag durchreicht -> 403. */
    let aktuell = null;
    vi.resetModules();
    vi.doMock("../server/lib/arbeitssitzung.mjs", () => ({ arbeitssitzungLesen: async () => ({ sitzung: aktuell }) }));
    try {
      const lageDirekt = (await import("../server/funktionen/lage.mjs")).default;
      const direkt = async (rumpf) => {
        const headers = { host: WIRT, origin: `http://${WIRT}`, "x-forwarded-for": "10.32.0.2" };
        const a = await lageDirekt(new Request(`http://${WIRT}/lage?tage=1`, rumpf
          ? { method: "POST", headers, body: JSON.stringify(rumpf) } : { headers }), {});
        return { status: a.status, ...(await a.json()) };
      };
      for (const flag of ["demo", "nurSicherung", "intelligence", "platzhalter"]) {
        aktuell = { bestand: "raum-nr32", name: "betreiber", rolle: "betreiber", person: null, betrieb: 0, mandantId: null, [flag]: true };
        const g = await direkt();
        expect(g.status, `GET direkt ${flag}`).toBe(403);
        expect(g.fehler, `GET direkt ${flag}`).toBe("Keine Berechtigung.");
        expect(g.meldungen, `GET direkt ${flag}`).toBeUndefined();
        const p = await direkt({ aktion: "vorfall-anlegen" });
        expect(p.status, `POST direkt ${flag}`).toBe(403);
        expect(p.fehler, `POST direkt ${flag}`).toBe("Keine Berechtigung.");
      }
    } finally {
      vi.doUnmock("../server/lib/arbeitssitzung.mjs");
      vi.resetModules();
    }

    expect((await ruf(tokens.betreiber)).meldungen.vorfaelle).toEqual([]);
  });
  it("Vorfall erfassen, fortschreiben; unbekannte und ungültige Handlungen werden abgewiesen", async () => {
    const r = await ruf(tokens.betreiber, { aktion: "vorfall-anlegen", zweifaktor: await naechsterCode() });
    expect(r).toMatchObject({ status: 200, ok: true });
    expect((await ruf(tokens.betreiber, { aktion: "vorfall-stand", id: r.id, status: "gemeldet", zweifaktor: await naechsterCode() })).status).toBe(409);
    expect((await ruf(tokens.betreiber, { aktion: "vorfall-stand", id: r.id, status: "bewertet", zweifaktor: await naechsterCode() })).status).toBe(200);
    expect((await ruf(tokens.betreiber, { aktion: "quittieren", id: "fehlt", zweifaktor: await naechsterCode() })).status).toBe(404);
    expect((await ruf(tokens.betreiber, "kein json")).status).toBe(400);
    expect((await ruf(tokens.betreiber, { aktion: "push-anmelden", anmeldung: { endpoint: "https://intern.invalid/x",
      keys: { p256dh: "a", auth: "b" } }, zweifaktor: await naechsterCode() })).status).toBe(422);
    const g = await ruf(tokens.betreiber);
    expect(g.meldungen.vorfaelle).toMatchObject([{ id: r.id, status: "bewertet" }]);
    expect(g.meldungen.kapazitaet.stufe).toBeDefined();
    expect(g.meldungen.kanaele).toMatchObject({ pushGeraete: 0, mail: null, allowlistAktiv: expect.any(Boolean), nurAndroidPush: expect.any(Boolean) });
    expect(g.meldungen.kanaele.nurAndroidPush).toBe(g.meldungen.kanaele.allowlistAktiv);
    expect((await ruf(tokens.betreiber, { aktion: "mail", adresse: "kein", zweifaktor: await naechsterCode() })).status).toBe(422);
    expect((await ruf(tokens.betreiber, { aktion: "mail", adresse: "betrieb@example.invalid", zweifaktor: await naechsterCode() })).status).toBe(200);
    expect((await ruf(tokens.betreiber)).meldungen.kanaele.mail).toBe("betrieb@example.invalid");
  });
});
