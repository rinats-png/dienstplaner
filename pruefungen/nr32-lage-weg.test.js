/* Nr. 32/33: GET /lage liefert die Meldungen, POST /lage handelt — nur Betreiber, über den echten Handler.
   Wegwerfablage, synthetische Daten, kein Netz. */
// zeit-ok: keine datumsabhängige Erwartung; Zeitpunkte nur als „jetzt“ des Handlers.
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

const WIRT = "pruef.invalid";
let wurzel, lage;
const tokens = {};
const ruf = async (token, rumpf) => {
  const headers = { host: WIRT, origin: `http://${WIRT}`, "x-forwarded-for": "10.32.0.1", ...(token ? { authorization: `Bearer ${token}` } : {}) };
  const a = await lage(new Request(`http://${WIRT}/lage?tage=1`, rumpf
    ? { method: "POST", headers, body: typeof rumpf === "string" ? rumpf : JSON.stringify(rumpf) } : { headers }), {});
  return { status: a.status, ...(await a.json()) };
};

beforeAll(async () => {
  wurzel = await mkdtemp(path.join(tmpdir(), "centric-nr32-"));
  process.env.CENTRIC_DATEN = wurzel;
  process.env.CENTRIC_ABLAGE = "dateien";
  process.env.CENTRIC_PFEFFER = "pfeffer-nur-zum-pruefen-0123456789";
  lage = (await import("../server/funktionen/lage.mjs")).default;
  const { sitzungAnlegen } = await import("../server/lib/sitzungen.mjs");
  const sitz = (rolle, extra = {}) => sitzungAnlegen({ bestand: "raum-nr32", name: rolle, rolle, person: `p_${rolle}`,
    betrieb: 0, mandantId: "m-a", ...extra }, 600000).then((x) => x.token);
  tokens.betreiber = await sitz("betreiber", { person: null, mandantId: null });
  tokens.leitung = await sitz("leitung");
}, 120000);
afterAll(async () => { if (wurzel) await rm(wurzel, { recursive: true, force: true }); });

describe("/lage: Meldungen", { timeout: 120000 }, () => {
  it("ohne Sitzung 401, andere Rollen 403, lesend wie handelnd", async () => {
    expect((await ruf(null, { aktion: "vorfall-anlegen" })).status).toBe(401);
    expect((await ruf(tokens.leitung, { aktion: "vorfall-anlegen" })).status).toBe(403);
    expect((await ruf(tokens.leitung)).status).toBe(403);
  });
  it("Vorfall erfassen, fortschreiben; unbekannte und ungültige Handlungen werden abgewiesen", async () => {
    const r = await ruf(tokens.betreiber, { aktion: "vorfall-anlegen" });
    expect(r).toMatchObject({ status: 200, ok: true });
    expect((await ruf(tokens.betreiber, { aktion: "vorfall-stand", id: r.id, status: "gemeldet" })).status).toBe(409);
    expect((await ruf(tokens.betreiber, { aktion: "vorfall-stand", id: r.id, status: "bewertet" })).status).toBe(200);
    expect((await ruf(tokens.betreiber, { aktion: "quittieren", id: "fehlt" })).status).toBe(404);
    expect((await ruf(tokens.betreiber, "kein json")).status).toBe(400);
    expect((await ruf(tokens.betreiber, { aktion: "push-anmelden", anmeldung: { endpoint: "https://intern.invalid/x",
      keys: { p256dh: "a", auth: "b" } } })).status).toBe(422);
    const g = await ruf(tokens.betreiber);
    expect(g.meldungen.vorfaelle).toMatchObject([{ id: r.id, status: "bewertet" }]);
    expect(g.meldungen.kapazitaet.stufe).toBeDefined();
    expect(g.meldungen.kanaele).toMatchObject({ pushGeraete: 0, mail: null });
    expect((await ruf(tokens.betreiber, { aktion: "mail", adresse: "kein" })).status).toBe(422);
    expect((await ruf(tokens.betreiber, { aktion: "mail", adresse: "betrieb@example.invalid" })).status).toBe(200);
    expect((await ruf(tokens.betreiber)).meldungen.kanaele.mail).toBe("betrieb@example.invalid");
  });
});
