// „Zuletzt gespeichert von … um …“ in GET /api/bestand und in der Konfliktantwort gilt je Betrieb: In einem Raum mit
// mehreren Betrieben steht der Name nur, wenn zuletzt im eigenen Betrieb gespeichert wurde. Die Konflikterkennung selbst
// hängt am ETag und bleibt. Synthetische Daten, eigene temporäre Ablage.
// zeit-ok: „angelegt“ ist nur ein Füllwert des Kontos; keine Erwartung hängt an der Uhr
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

const WIRT = "127.0.0.1:3000";
let wurzel, daten, konten, codes, laden, B, nr = 0;

const betrieb = (id) => ({ id, name: `Betrieb ${id}`, status: "aktiv", tarif: "pro", land: "HE", einstellungen: {},
  einheiten: [{ id: "e1", name: "E1" }], standorte: [], dienstarten: [{ id: "F", name: "Früh", kurz: "F" }],
  personen: [{ id: "lt", vorname: "V", nachname: "N", rolle: "leitung", bereich: "ALLE", status: "aktiv" },
    { id: "ma", vorname: "V", nachname: "N", rolle: "mitarbeiter", bereich: "e1", status: "aktiv" }],
  abweichungen: {}, erfassung: {}, einstempeln: {}, anfragen: [], notrufe: [], abwesenheiten: [], nachrichten: [], dienstbuch: [], protokoll: [] });

async function anfrage(pfad, { methode = "POST", rumpf, token } = {}) {
  nr += 1;
  const kopf = { host: WIRT, origin: `http://${WIRT}`, "content-type": "application/json", "x-forwarded-for": `10.9.1.${nr % 250}` };
  if (token) kopf.authorization = `Bearer ${token}`;
  const a = await daten(new Request(`http://${WIRT}${pfad}`, { method: methode, headers: kopf,
    ...(methode === "GET" ? {} : { body: JSON.stringify(rumpf || {}) }) }), { ip: kopf["x-forwarded-for"] });
  return { ...(await a.json()), status: a.status };
}

let zaehler = 0;
async function zugang(raum, name, rolle, person, index, mandantId) {
  zaehler += 1;
  const code = `LZSP-${String(zaehler).padStart(4, "0")}-AAAA-0001`;
  await konten.kontoSchreiben(laden(), codes.ablageSchluessel(code),
    { name, bestand: raum, rolle, person, betrieb: index, mandantId, angelegt: new Date().toISOString() });
  return (await anfrage("/api/anmelden", { rumpf: { zugangscode: code } })).token;
}
const anlegen = (raum, ids) => B.bestandSchreiben(laden(), raum,
  { version: 9, stand: 1, session: null, mandanten: ids.map(betrieb) }, { durch: "Aufbau" });
const lesen = (token) => anfrage("/api/bestand", { methode: "GET", token });
/** Lesen, eine Zelle setzen, speichern; `von` erlaubt einen früher gelesenen (veralteten) Stand. */
async function speichern(token, tag, dienst = "F", von = null) {
  const g = structuredClone(von || await lesen(token));
  g.bestand.mandanten[0].abweichungen[`ma|${tag}`] = dienst;
  return anfrage("/api/bestand", { methode: "PUT", token, rumpf: { bestand: g.bestand, etag: g.etag } });
}
const ohneEtag = async (token) => anfrage("/api/bestand", { methode: "PUT", token, rumpf: { bestand: (await lesen(token)).bestand } });

beforeAll(async () => {
  wurzel = await mkdtemp(path.join(tmpdir(), "centric-lzsp-"));
  process.env.CENTRIC_DATEN = path.join(wurzel, "daten");
  process.env.CENTRIC_ZUSTAND = path.join(wurzel, "zustand");
  process.env.CENTRIC_ABLAGE = "dateien";
  process.env.CENTRIC_PFEFFER = "pfeffer-nur-zum-pruefen-0123456789";
  const { getStore } = await import("../server/lib/ablage.mjs");
  laden = () => getStore({ name: "centric", consistency: "strong" });
  konten = await import("../server/lib/konten.mjs");
  codes = await import("../server/lib/codes.mjs");
  B = await import("../server/lib/bestand.mjs");
  daten = (await import("../server/funktionen/daten.mjs")).default;
}, 120000);
afterAll(async () => { await rm(wurzel, { recursive: true, force: true }); });

describe("Angaben zur letzten Speicherung je Betrieb", { timeout: 120000 }, () => {
  it("zwei Betriebe: Lesen und beide Konfliktantworten; eigener Betrieb wird genannt, der Konflikt bleibt", async () => {
    const raum = "lzsp-zwei";
    await anlegen(raum, ["m-1", "m-2"]);
    const erika = await zugang(raum, "Erika Eins", "leitung", "lt", 0, "m-1");
    const emil = await zugang(raum, "Emil Eins", "leitung", "lt", 0, "m-1");
    const ma = await zugang(raum, "Mira Eins", "mitarbeiter", "ma", 0, "m-1");
    const zora = await zugang(raum, "Zora Zwei", "leitung", "lt", 1, "m-2");

    /* Eigener Betrieb zuletzt: Name und Zeit wie bisher, auch in der Konfliktantwort des Abgleichs. */
    const alt = await lesen(erika);
    expect((await speichern(emil, "2027-03-01")).status).toBe(200);
    const g1 = await lesen(ma);
    expect(g1.durch).toBe("Emil Eins");
    expect(g1.geaendert).toBeTruthy();
    const k1 = await speichern(erika, "2027-03-03", "F", alt);
    expect([k1.status, k1.fehler, k1.durch], JSON.stringify(k1).slice(0, 300)).toEqual([409, "konflikt", "Emil Eins"]);
    expect(k1.zeit).toBeTruthy();

    /* Danach speichert der andere Betrieb: weder Name noch Zeit, der Konflikt wird weiter erkannt. */
    expect((await speichern(zora, "2027-03-02")).status).toBe(200);
    for (const token of [ma, erika]) {
      const g = await lesen(token);
      expect([g.status, g.durch, g.geaendert]).toEqual([200, null, null]);
    }
    const k2 = await speichern(erika, "2027-03-03", "F", alt);
    expect([k2.status, k2.fehler, k2.durch, k2.zeit]).toEqual([409, "konflikt", null, null]);
    const k3 = await ohneEtag(erika);
    expect([k3.status, k3.durch, k3.zeit]).toEqual([409, null, null]);
    expect(k3.etag).toBeTruthy();

    /* Der speichernde Betrieb selbst sieht seine Angaben. */
    expect((await lesen(zora)).durch).toBe("Zora Zwei");
    expect((await ohneEtag(zora)).durch).toBe("Zora Zwei");
  });

  it("ein Betrieb: Angaben wie bisher, auch ohne Sitzung geschrieben", async () => {
    const raum = "lzsp-eins";
    await anlegen(raum, ["m-1"]);
    const erika = await zugang(raum, "Erika Allein", "leitung", "lt", 0, "m-1");
    expect((await lesen(erika)).durch).toBe("Aufbau");
    expect((await ohneEtag(erika)).durch).toBe("Aufbau");
  });
});
