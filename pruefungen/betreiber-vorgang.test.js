/* ==========================================================================
   Wiederholschutz für Betreiberaktionen (12.12.2026): „Betrieb anlegen" und
   „Zugänge erzeugen" mit Vorgangskennung — verlorene Antwort, Doppelklick,
   Missbrauch (fremde Sitzung, andere Angaben, ohne Faktor, Grenzen).
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { hotp, base32Dekodieren, schrittZu } from "../server/lib/zweifaktor.mjs";

const WIRT = "127.0.0.1:3000";
const T0 = Date.UTC(2026, 10, 7, 9, 0, 15);
const OP = "VGOP-OHNE-0001";       // ohne zweiten Faktor
const OP_MIT = "VGOP-MITF-0002";   // mit zweitem Faktor
let wurzel, laden, daten, konten, V, ablageSchluessel;
let jetzt = T0, nr = 0, geheimnis, token, token2, tokenMit;
const uhr = (ms) => { jetzt = ms; vi.setSystemTime(ms); };
const code = (d = 0) => hotp(base32Dekodieren(geheimnis), schrittZu(jetzt) + d);
const kennung = () => (++nr).toString(16).padStart(32, "0");

const rufen = async (pfad, rumpf, t) => {
  nr += 1;
  const kopf = { host: WIRT, origin: `http://${WIRT}`, "content-type": "application/json", "x-forwarded-for": `10.62.${Math.floor(nr / 250)}.${nr % 250}` };
  if (t) kopf.authorization = `Bearer ${t}`;
  const a = await daten(new Request(`http://${WIRT}/api/${pfad}`, { method: "POST", headers: kopf, body: JSON.stringify(rumpf) }), {});
  const text = await a.text(); let d = {}; try { d = JSON.parse(text); } catch { /* leer */ }
  return { status: a.status, text, ...d };
};
const inhalt = (id) => ({ version: 9, mandanten: [{ id, name: id, einheiten: [{ id: "e1" }],
  personen: [{ id: "p1", vorname: "V", nachname: "N", rolle: "leitung", bereich: "ALLE",
    zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }] }], nachrichten: [], notrufe: [], anfragen: [] }] });
const anlegen = (rumpf, t = token) => rufen("bestand-anlegen", { neu: true, inhalt: inhalt("m-vg"), ...rumpf }, t);
const schluessel = async () => (await laden().list()).blobs.length;
const konto = async (raum) => (await konten.raumUebersicht(laden(), raum)).zugaenge.length;

beforeAll(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  uhr(T0);
  wurzel = await mkdtemp(path.join(tmpdir(), "centric-vg-"));
  process.env.CENTRIC_DATEN = wurzel;
  process.env.CENTRIC_ABLAGE = "dateien";
  process.env.CENTRIC_PFEFFER = "pfeffer-nur-zum-pruefen-vg-0123456789";
  delete process.env.CENTRIC_BETREIBER_ZWEIFAKTOR_PFLICHT;
  const { getStore } = await import("../server/lib/ablage.mjs");
  laden = () => getStore({ name: "centric", consistency: "strong" });
  const schutz = await import("../server/lib/schutz.mjs");
  schutz.GRENZEN.anmelden = { ...schutz.GRENZEN.anmelden, versuche: 100000 };
  schutz.WEITERE.anmelden = { ziel: { versuche: 100000, fenster: 300 }, gesamt: { versuche: 100000, fenster: 300 } };
  schutz.NOTGRENZEN.anmelden = { versuche: 100000, fenster: 300, gesamt: 100000 };
  schutz.GRENZEN.zugaenge = { ...schutz.GRENZEN.zugaenge, versuche: 100000 };
  schutz.WEITERE.zugaenge = { gesamt: { versuche: 100000, fenster: 600 } };
  daten = (await import("../server/funktionen/daten.mjs")).default;
  konten = await import("../server/lib/konten.mjs");
  V = await import("../server/lib/betreiber-vorgang.mjs");
  ablageSchluessel = (await import("../server/lib/codes.mjs")).ablageSchluessel;
  for (const c of [OP, OP_MIT])
    await konten.kontoSchreiben(laden(), ablageSchluessel(c), { name: "Betreiber VG", bestand: "vg-betreiber",
      rolle: "betreiber", person: null, betrieb: 0, mandantId: null, angelegt: "2026-01-01T00:00:00.000Z" });
  geheimnis = (await rufen("anmelden", { zugangscode: OP_MIT, zweifaktorAktion: "beginnen" })).geheimnis;
  await rufen("anmelden", { zugangscode: OP_MIT, zweifaktorAktion: "bestaetigen", zweifaktor: code() });
  tokenMit = (await rufen("anmelden", { zugangscode: OP_MIT, zweifaktor: code(1) })).token;
  token = (await rufen("anmelden", { zugangscode: OP })).token;
  token2 = (await rufen("anmelden", { zugangscode: OP })).token;
  expect(token && token2 && tokenMit).toBeTruthy();
  uhr(jetzt + 60_000);
}, 120000);
afterAll(async () => { vi.useRealTimers(); await rm(wurzel, { recursive: true, force: true }); });

describe("Betrieb anlegen", () => {
  it("dieselbe Kennung liefert denselben Raum und schreibt nichts Zweites", async () => {
    const vorgang = kennung();
    const a = await anlegen({ vorgang });
    expect(a.status).toBe(200);
    const stand = await schluessel();
    const b = await anlegen({ vorgang });
    expect(b.status).toBe(200);
    expect(b).toMatchObject({ bestand: a.bestand, mandanten: a.mandanten, wiederholt: true });
    expect(await schluessel()).toBe(stand);
  });
  it("gleichzeitig (Doppelklick): genau eine Ausführung", async () => {
    const vorgang = kennung();
    const r = await Promise.all([anlegen({ vorgang }), anlegen({ vorgang })]);
    expect(r.map((x) => x.status).sort()).toEqual([200, 409]);
    expect(r.find((x) => x.status === 409).grund).toBe("vorgang_laeuft");
  });
  it("andere Angaben unter derselben Kennung werden abgewiesen", async () => {
    const vorgang = kennung();
    await anlegen({ vorgang });
    const stand = await schluessel();
    const r = await anlegen({ vorgang, inhalt: inhalt("m-anders") });
    expect(r).toMatchObject({ status: 409, grund: "vorgang_abweichend" });
    expect(await schluessel()).toBe(stand);
  });
  it("die Kennung gilt nur in ihrer Sitzung", async () => {
    const vorgang = kennung();
    const a = await anlegen({ vorgang });
    const b = await anlegen({ vorgang }, token2);
    expect(b.status).toBe(200);
    expect(b.wiederholt).toBeUndefined();
    expect(b.bestand).not.toBe(a.bestand);
  });
  it("ohne Sitzung oder mit veralteter Anmeldung erfährt niemand das Ergebnis", async () => {
    const vorgang = kennung();
    const a = await anlegen({ vorgang });
    const ohne = await anlegen({ vorgang }, null);
    expect(ohne.status).toBe(403);
    expect(ohne.text).not.toContain(a.bestand);
    const davor = jetzt;
    uhr(jetzt + 21 * 60_000);
    try {
      const alt = await anlegen({ vorgang });
      expect(alt).toMatchObject({ status: 403, neuAnmelden: true });
      expect(alt.text).not.toContain(a.bestand);
    } finally { uhr(davor); }
  });
  it("ungültige Kennungen: 400, nichts entsteht", async () => {
    const stand = await schluessel();
    for (const vorgang of ["", "abc", "A".repeat(32), "0".repeat(33), 7, null, { a: 1 }, ["0".repeat(32)]]) {
      const r = await anlegen({ vorgang });
      expect([r.status, r.grund]).toEqual([400, "vorgang_ungueltig"]);
    }
    expect(await schluessel()).toBe(stand);
  });
  it("eine Absage ohne Schreiben gibt die Kennung wieder frei", async () => {
    const vorgang = kennung();
    expect((await anlegen({ vorgang, inhalt: { mandanten: "kaputt" } })).status).not.toBe(200);
    expect((await anlegen({ vorgang })).status).toBe(200);
  });
  it("ohne Kennung (alte Clients) wie bisher: zwei Anfragen, zwei Räume", async () => {
    const a = await anlegen({});
    const b = await anlegen({});
    expect([a.status, b.status]).toEqual([200, 200]);
    expect(b.bestand).not.toBe(a.bestand);
  });
});

describe("Zugänge erzeugen", () => {
  const eintraege = [{ rolle: "leitung", personId: "p1" }, { rolle: "planer", personId: "p1" }];
  it("die Wiederholung gibt keine Codes aus, legt nichts an und nichts davon liegt im Vermerk", async () => {
    const { bestand } = await anlegen({});
    const vorgang = kennung();
    const a = await rufen("zugaenge", { bestand, eintraege, vorgang }, token);
    expect(a.status).toBe(200);
    expect(a.zugaenge).toHaveLength(2);
    const b = await rufen("zugaenge", { bestand, eintraege, vorgang }, token);
    expect(b).toMatchObject({ status: 409, grund: "schon_ausgefuehrt", anzahl: 2 });
    expect(b.zugaenge).toBeUndefined();
    const vermerk = JSON.stringify([...V._vorgaenge()]);
    for (const z of a.zugaenge) { expect(b.text).not.toContain(z.code); expect(vermerk).not.toContain(z.code); }
    for (const geheim of [vorgang, token]) expect(vermerk).not.toContain(geheim);
    expect(await konto(bestand)).toBe(2);
    /* Andere Einträge unter derselben Kennung: abgewiesen. */
    const c = await rufen("zugaenge", { bestand, eintraege: [eintraege[0]], vorgang }, token);
    expect(c.grund).toBe("vorgang_abweichend");
    expect(await konto(bestand)).toBe(2);
  });
  it("der zweite Faktor gilt auch für die Wiederholung: ohne oder mit verbrauchtem Code keine Auskunft", async () => {
    const { bestand } = await anlegen({});
    const vorgang = kennung();
    uhr(jetzt + 60_000);
    const benutzt = code();
    const a = await rufen("zugaenge", { bestand, eintraege, vorgang, zweifaktor: benutzt }, tokenMit);
    expect(a.status).toBe(200);
    for (const zweifaktor of [undefined, benutzt, "000000"]) {
      const r = await rufen("zugaenge", { bestand, eintraege, vorgang, zweifaktor }, tokenMit);
      expect(r.status).not.toBe(200);
      expect(r.grund).not.toBe("schon_ausgefuehrt");
      expect(r.anzahl).toBeUndefined();
    }
    uhr(jetzt + 60_000);
    const b = await rufen("zugaenge", { bestand, eintraege, vorgang, zweifaktor: code() }, tokenMit);
    expect(b.grund).toBe("schon_ausgefuehrt");
    expect(await konto(bestand)).toBe(2);
  });
  it("ohne Kennung (alte Clients) wie bisher: jede Anfrage erzeugt Codes", async () => {
    const { bestand } = await anlegen({});
    await rufen("zugaenge", { bestand, eintraege }, token);
    expect((await rufen("zugaenge", { bestand, eintraege }, token)).status).toBe(200);
    expect(await konto(bestand)).toBe(4);
  });
});

describe("Vermerke: Ablauf, Grenzen, abgebrochenes Schreiben", () => {
  const belegen = (vorgang, merkmal = "sitzung-a", jetztMs = 1000) => V.vorgangBelegen({ merkmal, weg: "w", vorgang, angaben: 1 }, jetztMs);
  it("nach begonnenem Schreiben bleibt die Kennung als „offen“ belegt", () => {
    const k = kennung();
    const v = belegen(k);
    v.beginnen(); v.freigeben();
    expect(belegen(k)).toMatchObject({ ok: false, grund: "offen" });
  });
  it("Ablauf: nach der Frist vergessen, ein laufender Vorgang nicht", () => {
    V._vorgaenge().clear();
    const fertig = kennung(), laeuft = kennung();
    belegen(fertig).erledigt(1);
    belegen(laeuft);
    expect(belegen(fertig, "sitzung-a", 1000 + V.FRIST_MS).grund).toBe("fertig");
    expect(belegen(laeuft, "sitzung-a", 2000 + V.FRIST_MS).grund).toBe("laeuft");
    expect(belegen(fertig, "sitzung-a", 2000 + V.FRIST_MS).ok).toBe(true);
  });
  it("voll heißt abweisen: je Sitzung und insgesamt, ohne Vermerke zu verdrängen", () => {
    V._vorgaenge().clear();
    const erste = kennung();
    belegen(erste).erledigt(1);
    for (let i = 1; i < V.HOECHST.jeSitzung; i++) belegen(kennung()).erledigt(1);
    expect(belegen(kennung()).grund).toBe("voll");
    expect(belegen(erste).grund).toBe("fertig");
    for (let s = 0; V._vorgaenge().size < V.HOECHST.gesamt; s++) belegen(kennung(), `s${s}`).erledigt(1);
    expect(belegen(kennung(), "neu").grund).toBe("voll");
    V._vorgaenge().clear();
  });
});

describe("Oberfläche: die Kennung geht mit", () => {
  it("speicher.js schickt sie nur, wenn sie da ist, und benennt den offenen Ausgang passend", async () => {
    const SP = await import("../src/speicher.js");
    const gesendet = [];
    vi.stubGlobal("fetch", vi.fn(async (_p, init) => { gesendet.push(JSON.parse(init.body)); throw new TypeError("weg"); }));
    try {
      const k = SP.vorgangKennung();
      expect(k).toMatch(/^[0-9a-f]{32}$/);
      await expect(SP.bestandAnlegen(null, {}, undefined, { neu: true, vorgang: k })).rejects.toThrow(/kein zweiter Datenraum/);
      await expect(SP.zugaengeErzeugen("r-abc", [{ rolle: "leitung" }], "", k)).rejects.toThrow(/ohne zusätzliche/);
      await expect(SP.bestandAnlegen(null, {}, undefined, { neu: true })).rejects.toThrow(/zweiten Datenraum anlegen/);
      expect(gesendet.map((r) => r.vorgang)).toEqual([k, k, undefined]);
    } finally { vi.unstubAllGlobals(); }
  });
});
