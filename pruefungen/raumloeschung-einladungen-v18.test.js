/* ==========================================================================
   Raumlöschung und Einladungen (Stabilisierung V18): „gelöscht" heißt auch für die Einladungen des Raums gelöscht.
   Blieben `einladung:`-Einträge liegen, legte die Erfassung beim Serverstart für den gelöschten Raum wieder ein
   Verzeichnis früherer Kennungen an. Gegenprobe: Ein fremder Raum bleibt unberührt. Synthetische Daten.
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { aufbauen, GUT } from "./hilfen/szenario.mjs";

const LIMIT = 180000;

let Z, einladung, raumLoeschen, fruehereKennungenErfassen;
beforeAll(async () => {
  Z = await aufbauen("v18");
  einladung = (await import("../server/funktionen/einladung.mjs")).default;
  ({ raumLoeschen } = await import("../server/lib/raumloeschung.mjs"));
  ({ fruehereKennungenErfassen } = await import("../server/lib/fruehere-kennungen.mjs"));
}, LIMIT);
afterAll(async () => { await Z.abbauen(); });

const lesen = (k) => Z.laden().get(k, { type: "json" });
const schluessel = async (praefix) => (await Z.laden().list({ prefix: praefix })).blobs.map((b) => b.key);

/** Ein Arbeitsbereich mit einer offenen Einladung über den echten Weg, samt ihren drei Ablageschlüsseln. */
async function mitEinladung(name) {
  const l = await Z.arbeitsbereich(name, { rolle: "leitung" });
  const e = await Z.bearer(einladung, "/api/einladung", l.token,
    { methode: "POST", rumpf: { personId: "p_2", bestaetigung: { passwort: GUT } } });
  expect(e.status, JSON.stringify(e.daten)).toBe(200);
  let meta = null;
  for (const k of await schluessel("einladung:")) {
    const x = await lesen(k);
    if (x.raum === l.raum) meta = { key: k, ...x };
  }
  expect(meta, "Metadaten der Einladung").toBeTruthy();
  /* Ein Vermerk, wie ihn Widerrufen oder Ersetzen anlegt — ohne ihn einzulösen. */
  await Z.laden().setJSON(`einladungsstatus:${meta.id}`, { status: "widerrufen", grund: "probe" });
  return { ...l, code: e.daten.einladung, meta: meta.key, token: meta.tokenSchluessel, status: `einladungsstatus:${meta.id}` };
}

const loeschen = (raum, ablage = Z.laden()) => raumLoeschen(ablage, Z.ablageArbeit(), raum);

describe("V18: Raumlöschung nimmt die Einladungen des Raums mit", { timeout: LIMIT }, () => {
  it("Metadaten, Token und Vermerk gehen; der fremde Raum bleibt; nichts wird neu erfasst", async () => {
    const weg = await mitEinladung("v18-weg");
    const fremd = await mitEinladung("v18-fremd");
    const fremdVorher = await Promise.all([fremd.meta, fremd.token, fremd.status].map(lesen));
    for (const w of fremdVorher) expect(w).toBeTruthy();

    const r = await loeschen(weg.raum);
    expect(r.vollstaendig, JSON.stringify(r.fehler)).toBe(true);
    for (const k of [weg.meta, weg.token, weg.status]) expect(await lesen(k), k).toBeNull();
    expect(await Promise.all([fremd.meta, fremd.token, fremd.status].map(lesen))).toEqual(fremdVorher);

    await fruehereKennungenErfassen(Z.laden());
    expect(await schluessel(`fruehere-kennungen:${weg.raum}:`), "gelöschter Raum wieder erfasst").toEqual([]);
    expect(await schluessel(`fruehere-kennungen:${fremd.raum}:`), "fremder Raum weiter erfasst").toHaveLength(1);
  });

  it("Token nicht löschbar: unvollständig, der Zeiger darauf bleibt; der nächste Lauf räumt nach", async () => {
    const weg = await mitEinladung("v18-fehler");
    const echt = Z.laden();
    const stoerend = new Proxy(echt, { get: (ziel, name) => name === "delete"
      ? async (k) => { if (k === weg.token) throw new Error("Störung (Probe)"); return ziel.delete(k); }
      : typeof ziel[name] === "function" ? ziel[name].bind(ziel) : ziel[name] });

    const r = await loeschen(weg.raum, stoerend);
    expect(r.vollstaendig).toBe(false);
    expect(r.fehler.map((f) => f.schluessel)).toEqual([weg.token]);
    expect(await lesen(weg.meta)).toBeTruthy();
    expect(await lesen(`kern:${weg.raum}`)).toBeTruthy();

    const zweit = await loeschen(weg.raum);
    expect(zweit.vollstaendig, JSON.stringify(zweit.fehler)).toBe(true);
    for (const k of [weg.meta, weg.token, weg.status]) expect(await lesen(k), k).toBeNull();
  });
});
