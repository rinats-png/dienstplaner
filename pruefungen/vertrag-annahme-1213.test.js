/* ==========================================================================
   Nr. 75: Vertragsannahme und digitale Kündigung (lib/vertragsannahme.mjs, GET/POST /api/vertragsunterlagen), dunkel.
   Echte Handler, Wegwerfablage.
   ========================================================================== */
// zeit-ok: Uhr fest (fake timers, nur Date).
import { describe, it, expect, beforeAll, afterAll, afterEach, vi } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { VERSION } from "../src/migration.js";

const WIRT = "127.0.0.1:3000";
const JETZT = "2026-12-06T09:00:00Z";
const PFEFFER = "pfeffer-w215-nur-zum-pruefen-0123456789";
const VERMERK = "Kündigung zum Jahresende eingegangen.";
let VM, wurzel, zustand, laden, daten, B, sitzungAnlegen, A, K, ZF, BZ, VS, VA, VAA;

beforeAll(async () => {
  wurzel = await mkdtemp(path.join(tmpdir(), "centric-va-"));
  zustand = await mkdtemp(path.join(tmpdir(), "centric-va-zustand-"));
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
  vi.setSystemTime(new Date(JETZT));
  A = await import("../src/App.jsx");
  K = await import("../server/lib/konten.mjs");
  ZF = await import("../server/lib/zweifaktor.mjs");
  BZ = await import("../server/lib/betreiber-zweifaktor.mjs");
  VS = await import("../server/lib/vertragsstatus.mjs");
  VA = await import("../server/lib/vertragsstatus-ablage.mjs");
  VAA = await import("../server/lib/vertragsannahme-anker.mjs");
  VM = await import("../server/lib/vertragsannahme.mjs");
}, 120000);
afterAll(async () => {
  vi.useRealTimers();
  if (wurzel) await rm(wurzel, { recursive: true, force: true });
  if (zustand) await rm(zustand, { recursive: true, force: true });
});
afterEach(async () => {
  delete process.env.CENTRIC_VERTRAGSDATEN;
  VM.unterlagenFuerPruefungen(null);
  vi.setSystemTime(new Date(JETZT));
  for (const b of (await laden().list({ prefix: "vertrag" })).blobs) await laden().delete(b.key);
  await rm(path.join(zustand, VA.VERTRAG_ANKER_DATEI), { force: true });
  await rm(path.join(zustand, VAA.ANNAHME_ANKER_DATEI), { force: true });
});

let nr = 0;
const anfrage = async (pfad, { methode = "POST", rumpf, token } = {}) => {
  nr += 1;
  const kopf = { host: WIRT, origin: `http://${WIRT}`, "x-forwarded-for": `10.215.${Math.floor(nr / 250) % 250}.${nr % 250}` };
  if (methode !== "GET") kopf["content-type"] = "application/json";
  if (token) kopf.authorization = `Bearer ${token}`;
  const a = await daten(new Request(`http://${WIRT}${pfad}`, { method: methode, headers: kopf,
    ...(methode === "GET" ? {} : { body: JSON.stringify(rumpf || {}) }) }), {});
  const text = await a.text();
  let d = {}; try { d = JSON.parse(text); } catch { /* leer */ }
  return { status: a.status, roh: text, ...d };
};
const betreiber = async (raum, { faktor = true } = {}) => {
  nr += 1;
  const schluessel = `pruef-betreiber-${raum}-${nr}`;
  await K.kontoSchreiben(laden(), schluessel, { bestand: raum, rolle: "betreiber", person: null, betrieb: 0, mandantId: null, name: "Betreiber", angelegt: "2026-01-01T00:00:00.000Z" });
  const id = BZ.betreiberZweifaktorId(schluessel);
  const ein = await ZF.zweifaktorBeginnen(laden(), id, { name: "Betreiber" });
  const geheim = ZF.base32Dekodieren(ein.geheimnis);
  let ms = Date.now();
  await ZF.zweifaktorBestaetigen(laden(), id, ZF.hotp(geheim, ZF.schrittZu(ms)), ms);
  const code = () => { ms += 30_000; vi.setSystemTime(new Date(ms)); return ZF.hotp(geheim, ZF.schrittZu(ms)); };
  const t = (await sitzungAnlegen({ bestand: raum, name: "Betreiber", rolle: "betreiber", person: null, betrieb: 0, mandantId: null,
    einheit: null, konto: schluessel, zweifaktor: faktor }, 24 * 3600 * 1000)).token;
  return { t, code };
};
const leitung = async (raum) => {
  nr += 1;
  return (await sitzungAnlegen({ bestand: raum, name: "Leitung", rolle: "leitung", person: "l1", betrieb: 0, mandantId: "m1", einheit: null,
    konto: `pruef-leitung-${nr}`, zweifaktor: true }, 3600000)).token;
};
const raumAnlegen = async (raum) => {
  const m = A.leererMandant("W215 Haus (erfunden)", "pflege");
  m.id = "m1"; m.personen = [{ id: "l1", name: "Lena Leitung", rolle: "leitung", personalnummer: "L-1" }];
  await B.bestandSchreiben(laden(), raum, { version: VERSION, mandanten: [m] }, { durch: "Pruefung" });
};
const an = () => { process.env.CENTRIC_VERTRAGSDATEN = "true"; };
const liste = (t, q = "") => anfrage(`/api/vertraege${q}`, { methode: "GET", token: t });
const aendern = (b, rumpf, code) => anfrage("/api/vertrag-aendern", { token: b.t, rumpf: { raum: "w215-r", mandantId: "m1", ...rumpf, ...(code === false ? {} : { zweifaktor: code ?? b.code() }) } });
const bestandText = async (raum) => JSON.stringify((await B.bestandLesenStreng(laden(), raum)).bestand);

const FREI = { fassung: "P1", dokumente: [{ id: "agb", sha256: "a".repeat(64) }, { id: "avv", sha256: "b".repeat(64) }] };
const offen = () => { process.env.CENTRIC_VERTRAGSDATEN = "true"; VM.unterlagenFuerPruefungen(FREI); };
const holen = (t) => anfrage("/api/vertragsunterlagen", { methode: "GET", token: t });
const senden = (t, rumpf) => anfrage("/api/vertragsunterlagen", { token: t, rumpf });
const zustimmen = { aktion: "annehmen", ...FREI, vertretungsberechtigt: true };
const kuendigen = { aktion: "kuendigen", vertretungsberechtigt: true };
const zuruecknehmen = { aktion: "kuendigungZuruecknehmen", vertretungsberechtigt: true };

describe("Nr. 75 Vertragsunterlagen", () => {
  it("Stand im Code: keine Fassung freigegeben", () => expect(VM.FREIGEGEBENE_UNTERLAGEN).toBe(null));
  it("ohne Schalter oder ohne freigegebene Fassung: 404, nichts geschrieben", async () => {
    await raumAnlegen("va-r");
    const t = await leitung("va-r");
    VM.unterlagenFuerPruefungen(FREI);
    expect((await holen(t)).status).toBe(404);
    expect((await senden(t, kuendigen)).status).toBe(404);
    VM.unterlagenFuerPruefungen(null);
    process.env.CENTRIC_VERTRAGSDATEN = "true";
    expect((await holen(t)).status).toBe(404);
    expect((await senden(t, kuendigen)).status).toBe(404);
    expect((await laden().list({ prefix: "vertragsannahme:" })).blobs).toHaveLength(0);
  });
  it("nur die Leitung mit zweitem Faktor; Betreiber 403, ohne Anmeldung 401", async () => {
    offen(); await raumAnlegen("va-r");
    expect((await holen((await betreiber("va-r")).t)).status).toBe(403);
    expect((await holen(undefined)).status).toBe(401);
    const ohne = (await sitzungAnlegen({ bestand: "va-r", name: "Leitung", rolle: "leitung", person: "l1", betrieb: 0, mandantId: "m1", einheit: null,
      konto: "pruef-ohne", zweifaktor: false }, 3600000)).token;
    expect((await senden(ohne, kuendigen)).status).toBe(403);
  });
  it("Zustimmung: nur genau die freigegebene Fassung, mit Erklärung, einmal", async () => {
    offen(); await raumAnlegen("va-r");
    const t = await leitung("va-r");
    const preisversion = (await holen(t)).preisversion;
    expect((await senden(t, { ...zustimmen, preisversion, vertretungsberechtigt: "ja" })).code).toBe("VERTRETUNG");
    expect((await senden(t, { ...zustimmen, preisversion, fassung: "P0" })).code).toBe("FASSUNG");
    expect((await senden(t, { ...zustimmen, preisversion, mandantId: "m2" })).status).toBe(400);
    const r = await senden(t, { ...zustimmen, preisversion });
    expect(r.status, r.roh).toBe(200);
    expect(r.historie).toMatchObject([{ art: "annahme", fassung: "P1", person: "l1", vertretung: true, am: JETZT.replace("Z", ".000Z") }]);
    expect((await senden(t, { ...zustimmen, preisversion })).code).toBe("SCHON_ANGENOMMEN");
    expect((await holen(t)).historie).toHaveLength(1);
  });
  it("Kündigung: nur beim aktiven Vertrag, einmal, synchronisiert den Vertragsstatus (§ 11); der Betreiber sieht sie ohne Personenkennung", async () => {
    offen(); await raumAnlegen("va-r");
    const t = await leitung("va-r");
    expect((await senden(t, kuendigen)).code).toBe("KEIN_LAUFENDER_VERTRAG");
    let v = VS.vertragAnlegen({ raum: "va-r", mandantId: "m1", heute: "2026-11-01", durch: "betreiber-x" }).vertrag;
    v = VS.statusWechseln(v, { nach: "aktiv", am: "2026-11-01", heute: "2026-11-01", durch: "betreiber-x", vertragsbeginn: "2026-11-01" }).vertrag;
    await VA.vertragSchreiben(laden(), v, { mitAnker: true });
    const r = await senden(t, kuendigen);
    expect(r.status, r.roh).toBe(200);
    expect(r.historie[0]).toMatchObject({ art: "kuendigung", wirksamZum: "2026-12-31" });
    expect((await senden(t, kuendigen)).code).toBe("SCHON_GEKUENDIGT");
    expect((await VA.vertragLesen(laden(), "va-r", "m1", { mitAnker: true })).vertrag)
      .toMatchObject({ status: "gekuendigt", kuendigungAm: "2026-12-06", vertragsendeAm: "2026-12-31" });
    const b = await betreiber("va-r");
    const e = await anfrage("/api/vertraege?raum=va-r&mandantId=m1", { methode: "GET", token: b.t });
    expect(e.erklaerungen).toEqual([{ nr: 1, art: "kuendigung", am: r.historie[0].am, fassung: null, wirksamZum: "2026-12-31" }]);
  });
  it("veränderte Kette: 503, nichts überschrieben", async () => {
    offen(); await raumAnlegen("va-r");
    const t = await leitung("va-r");
    const preisversion = (await holen(t)).preisversion;
    await senden(t, { ...zustimmen, preisversion });
    const roh = await laden().get("vertragsannahme:va-r:m1", { type: "json" });
    roh.eintraege[0].person = "p9";
    await laden().setJSON("vertragsannahme:va-r:m1", roh);
    expect((await holen(t)).status).toBe(503);
    expect((await senden(t, { ...zustimmen, preisversion })).status).toBe(503);
    expect(await laden().get("vertragsannahme:va-r:m1", { type: "json" })).toEqual(roh);
  });
  it("W46: GET /api/vertragsunterlagen liefert non-PII vertrag-Zusammenfassung und offeneKuendigung", async () => {
    offen(); await raumAnlegen("va-r");
    const t = await leitung("va-r");
    let v = VS.vertragAnlegen({ raum: "va-r", mandantId: "m1", heute: "2026-11-01", durch: "betreiber-x" }).vertrag;
    v = VS.statusWechseln(v, { nach: "aktiv", am: "2026-11-01", heute: "2026-11-01", durch: "betreiber-x", vertragsbeginn: "2026-11-01" }).vertrag;
    await VA.vertragSchreiben(laden(), v, { mitAnker: true });
    const vor = await holen(t);
    expect(vor.status).toBe(200);
    expect(vor.vertrag).toEqual({
      status: "aktiv", kuendigungMoeglich: true, ruecknahmeMoeglich: false, kuendigungZum: "2026-12-31", kuendigungGrund: null, offeneKuendigung: false, offeneKuendigungZum: null,
    });
    const nach = await senden(t, kuendigen);
    expect(nach.vertrag).toEqual({
      status: "gekuendigt", kuendigungMoeglich: false, ruecknahmeMoeglich: true, kuendigungZum: null, kuendigungGrund: null, offeneKuendigung: true, offeneKuendigungZum: "2026-12-31",
    });
    expect(VM.offeneKuendigung(nach.historie, v, "2026-12-06")).toMatchObject({ art: "kuendigung", wirksamZum: "2026-12-31" });
    expect(VM.offeneKuendigung(nach.historie, v, "2027-01-01")).toBeNull();
    const vZurueck = { ...v, historie: [...v.historie, { nr: 3, von: "gekuendigt", nach: "aktiv", am: "2026-12-07T09:00:00.000Z" }] };
    expect(VM.offeneKuendigung(nach.historie, vZurueck, "2026-12-08")).toBeNull();
  });
  it("W47: Kündigungsrücknahme — Kündigen → Zurücknehmen → erneut Kündigen, Hashkette intakt, Vertragsstatus synchronisiert (§ 11)", async () => {
    offen(); await raumAnlegen("va-r");
    const t = await leitung("va-r");
    let v = VS.vertragAnlegen({ raum: "va-r", mandantId: "m1", heute: "2026-11-01", durch: "betreiber-x" }).vertrag;
    v = VS.statusWechseln(v, { nach: "aktiv", am: "2026-11-01", heute: "2026-11-01", durch: "betreiber-x", vertragsbeginn: "2026-11-01" }).vertrag;
    await VA.vertragSchreiben(laden(), v, { mitAnker: true });

    // Ohne offene Kündigung: 409
    const ohne = await senden(t, zuruecknehmen);
    expect(ohne.status).toBe(409);
    expect(ohne.code).toBe("KEINE_OFFENE_KUENDIGUNG");

    // Kündigen
    const k1 = await senden(t, kuendigen);
    expect(k1.status, k1.roh).toBe(200);
    expect(k1.vertrag.offeneKuendigung).toBe(true);
    expect(k1.vertrag.ruecknahmeMoeglich).toBe(true);

    // Falsche Rolle: 403; ohne Vertretungserklärung: 422
    expect((await senden((await betreiber("va-r")).t, zuruecknehmen)).status).toBe(403);
    const ohne2fa = (await sitzungAnlegen({ bestand: "va-r", name: "Leitung", rolle: "leitung", person: "l1", betrieb: 0, mandantId: "m1", einheit: null,
      konto: "pruef-ohne-w47", zweifaktor: false }, 3600000)).token;
    expect((await senden(ohne2fa, zuruecknehmen)).status).toBe(403);
    expect((await senden(t, { ...zuruecknehmen, vertretungsberechtigt: false })).code).toBe("VERTRETUNG");

    // Zurücknehmen (selber Kalendertag & sogar identischer Zeitstempel -> Reihenfolge in Hashkette entscheidet)
    const r1 = await senden(t, zuruecknehmen);
    expect(r1.status, r1.roh).toBe(200);
    expect(r1.historie).toHaveLength(2);
    expect(r1.historie[1]).toMatchObject({ nr: 2, art: "kuendigungZuruecknehmen", person: "l1", fassung: null, dokumente: [], wirksamZum: null, vertretung: true });
    expect(r1.vertrag).toEqual({
      status: "aktiv", kuendigungMoeglich: true, ruecknahmeMoeglich: false, kuendigungZum: "2026-12-31", kuendigungGrund: null, offeneKuendigung: false, offeneKuendigungZum: null,
    });
    expect(VM.kettePruefen(r1.historie)).toBe(true);
    expect((await VA.vertragLesen(laden(), "va-r", "m1", { mitAnker: true })).vertrag.status).toBe("aktiv");

    // Zweite Rücknahme ohne offene Kündigung: 409
    const r2 = await senden(t, zuruecknehmen);
    expect(r2.status).toBe(409);
    expect(r2.code).toBe("KEINE_OFFENE_KUENDIGUNG");

    // Erneute Kündigung möglich
    const k2 = await senden(t, kuendigen);
    expect(k2.status, k2.roh).toBe(200);
    expect(k2.historie).toHaveLength(3);
    expect(k2.historie[2]).toMatchObject({ nr: 3, art: "kuendigung", wirksamZum: "2026-12-31", nachRuecknahmeNr: 4 });
    expect(k2.vertrag.offeneKuendigung).toBe(true);
    expect(k2.vertrag.ruecknahmeMoeglich).toBe(true);
    expect(k2.vertrag.status).toBe("gekuendigt");
    expect(VM.kettePruefen(k2.historie)).toBe(true);
    expect((await VA.vertragLesen(laden(), "va-r", "m1", { mitAnker: true })).vertrag)
      .toMatchObject({ status: "gekuendigt", kuendigungAm: "2026-12-06", vertragsendeAm: "2026-12-31" });

    // Betreiber sieht alle drei Erklärungen ohne Personenkennung
    const b = await betreiber("va-r");
    const e = await anfrage("/api/vertraege?raum=va-r&mandantId=m1", { methode: "GET", token: b.t });
    expect(e.erklaerungen.map((x) => [x.nr, x.art, x.wirksamZum])).toEqual([
      [1, "kuendigung", "2026-12-31"],
      [2, "kuendigungZuruecknehmen", null],
      [3, "kuendigung", "2026-12-31"],
    ]);
    expect(e.erklaerungen.every((x) => !("person" in x))).toBe(true);

    // Am Stichtag (2026-12-31) und nach Stichtag (2027-01-01): 409 (frische Sitzung nach Zeitsprung)
    vi.setSystemTime(new Date("2026-12-31T09:00:00Z"));
    const tStichtag = await leitung("va-r");
    const stichtag = await senden(tStichtag, zuruecknehmen);
    expect(stichtag.status).toBe(409);
    expect(stichtag.code).toBe("STICHTAG_ERREICHT");
    const gStichtag = await holen(tStichtag);
    expect(gStichtag.vertrag.ruecknahmeMoeglich).toBe(false);
    vi.setSystemTime(new Date("2027-01-01T09:00:00Z"));
    const tNachStichtag = await leitung("va-r");
    const nachStichtag = await senden(tNachStichtag, zuruecknehmen);
    /* § 11/§ 12 (BE19): Nach Vertragsende (Exportfenster) sperrt das zentrale Gate jede Schreibaktion. */
    expect(nachStichtag.status).toBe(403);
    expect(nachStichtag.code).toBe("VERTRAGSENDE_NUR_LESEN");

    // Manipulierter Vertrag / falscher Status direkt in kuendigungZuruecknehmen: fail-closed
    expect(VM.kuendigungZuruecknehmen(k2.historie, { person: "l1", am: JETZT, heute: "2026-12-06", vertrag: { ...v, status: "abgeschlossen" }, vertretungsberechtigt: true }).status).toBe(503);
    let vEnde = VS.statusWechseln(v, { nach: "gekuendigt", am: "2026-12-06", heute: "2026-12-06", durch: "betreiber-x", vertragsendeAm: "2026-12-31" }).vertrag;
    expect(VM.kuendigungZuruecknehmen(k2.historie, { person: "l1", am: JETZT, heute: "2026-12-06", vertrag: vEnde, vertretungsberechtigt: true }).ok).toBe(true);
    expect(VM.kuendigungZuruecknehmen(k2.historie, { person: "l1", am: JETZT, heute: "2026-12-31", vertrag: vEnde, vertretungsberechtigt: true }).status).toBe(409);
    vEnde = VS.statusWechseln(vEnde, { nach: "vertragsende", am: "2026-12-31", heute: "2026-12-31", durch: "betreiber-x" }).vertrag;
    expect(VM.kuendigungZuruecknehmen(k2.historie, { person: "l1", am: JETZT, heute: "2026-12-31", vertrag: vEnde, vertretungsberechtigt: true }).status).toBe(409);
  });

  it("§ 11: vertragsstatusFuerErklaerung synchronisiert idempotent und speist kuendigungsVorgangId", () => {
    let v = VS.vertragAnlegen({ raum: "va-sync", mandantId: "m1", heute: "2026-11-01", durch: "betreiber-x" }).vertrag;
    v = VS.statusWechseln(v, { nach: "aktiv", am: "2026-11-01", heute: "2026-11-01", durch: "betreiber-x", vertragsbeginn: "2026-11-01" }).vertrag;
    const k1 = VM.kuendigen([], { person: "l1", am: "2026-12-06T09:00:00.000Z", heute: "2026-12-06", vertrag: v, jahresAb: null, vertretungsberechtigt: true });
    expect(k1.ok).toBe(true);
    const s1 = VM.vertragsstatusFuerErklaerung(v, k1.kette, { aktion: "kuendigen", am: "2026-12-06T09:00:00.000Z", heute: "2026-12-06", durch: "leitung-000000000001" });
    expect(s1.ok).toBe(true);
    expect(s1.geaendert).toBe(true);
    expect(s1.vertrag).toMatchObject({ status: "gekuendigt", kuendigungAm: "2026-12-06", vertragsendeAm: "2026-12-31" });
    expect(VS.kuendigungsVorgangId(s1.vertrag)).toMatch(/^k-3-2026-12-06-2026-12-31$/);
    const s1Wdh = VM.vertragsstatusFuerErklaerung(s1.vertrag, k1.kette, { aktion: "kuendigen", am: "2026-12-06T09:00:00.000Z", heute: "2026-12-06", durch: "leitung-000000000001" });
    expect(s1Wdh).toMatchObject({ ok: true, geaendert: false });
    const r1 = VM.kuendigungZuruecknehmen(k1.kette, { person: "l1", am: "2026-12-07T09:00:00.000Z", heute: "2026-12-07", vertrag: s1.vertrag, vertretungsberechtigt: true });
    expect(r1.ok).toBe(true);
    const s2 = VM.vertragsstatusFuerErklaerung(s1.vertrag, r1.kette, { aktion: "kuendigungZuruecknehmen", am: "2026-12-07T09:00:00.000Z", heute: "2026-12-07", durch: "leitung-000000000001" });
    expect(s2.ok).toBe(true);
    expect(s2.geaendert).toBe(true);
    expect(s2.vertrag).toMatchObject({ status: "aktiv", kuendigungAm: null, vertragsendeAm: null });
    expect(VS.kuendigungsVorgangId(s2.vertrag)).toBeNull();
  });
});
