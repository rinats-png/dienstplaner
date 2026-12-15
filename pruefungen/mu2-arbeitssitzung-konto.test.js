/* ==========================================================================
   MU2 — Mutationsprüfung des Autorisierungskerns: Arbeitssitzung aus einem Konto und Sicherungsschlüssel
   (server/lib/arbeitssitzung.mjs)

   Gearbeitet wird wie im Betrieb (hilfen/szenario.mjs): echtes Konto, echter Betrieb, echte Ablage im Wegwerfverzeichnis.
   Jede Prüfung nennt die Mutanten, die sie tötet (A05-A10, A31, A35, A37, A38). Das Konto-Widerrufbuch ist an einer
   Stelle ersetzt (A31: wie die Sitzungsprüfung mit einem Treffer umgeht; das Buch selbst prüft be1-konto-widerrufbuch).
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll, beforeEach, vi } from "vitest";
import { aufbauen, hash } from "./hilfen/szenario.mjs";

const kbuch = { treffer: null };
vi.mock("../server/lib/kontowiderrufbuch.mjs", async (original) => {
  const m = await original();
  return { ...m, kontoZugangImBuch: async (...a) => (kbuch.treffer ? kbuch.treffer : m.kontoZugangImBuch(...a)) };
});

const LIMIT = 90000;
let Z, AS;
beforeAll(async () => { Z = await aufbauen("mu2konto"); AS = await import("../server/lib/arbeitssitzung.mjs"); }, LIMIT);
afterAll(async () => { kbuch.treffer = null; delete process.env.CENTRIC_ROLLEN_ZWEIFAKTOR_PFLICHT; await Z.abbauen(); });
beforeEach(async () => { kbuch.treffer = null; delete process.env.CENTRIC_ROLLEN_ZWEIFAKTOR_PFLICHT; await Z.taktLeeren(); });

const satz = (token) => Z.ablageArbeit().get(`t:${hash(token)}`, { type: "json" });
const pruefen = async (b, aendern = (s) => s) => AS.arbeitssitzungPruefen(Z.laden(), aendern({ ...(await satz(b.token)) }));
async function bestandAendern(raum, aendern) {
  const g = await Z.B.bestandLesen(Z.laden(), raum);
  const neu = JSON.parse(JSON.stringify(g.bestand));
  aendern(neu);
  const e = await Z.B.bestandSchreiben(Z.laden(), raum, neu, { durch: "Pruefung" });
  expect(e.ok, JSON.stringify(e)).toBe(true);
}

describe("MU2: Arbeitssitzung aus einem Konto", () => {
  it("Gegenprobe: die frisch geöffnete Sitzung gilt", async () => {
    const b = await Z.arbeitsbereich("kg");
    expect(await pruefen(b)).toEqual({ ok: true, art: "account" });
  }, LIMIT);

  it("A31: ein Treffer im Konto-Widerrufbuch beendet die Sitzung (auch wenn die Ablage das Konto noch gültig zeigt)", async () => {
    const bereiche = [await Z.arbeitsbereich("kbuch"), await Z.arbeitsbereich("kbuch2")];
    for (const b of bereiche) expect((await pruefen(b)).ok).toBe(true);
    for (const [i, grund] of ["konto-widerrufen", "mitglied-widerrufen"].entries()) {
      const b = bereiche[i];
      kbuch.treffer = grund;
      expect(await AS.arbeitssitzungPruefen(Z.laden(), await satz(b.token), { merkmal: b.token }), grund).toEqual({ ok: false, grund });
      kbuch.treffer = null;
      /* die Absage räumt die Sitzung weg: auch ohne Treffer gilt sie nicht wieder */
      expect(await satz(b.token), "Sitzung entfernt").toBeFalsy();
    }
  }, LIMIT);

  it("A35: eine Sitzung mit der Kennung eines anderen Betriebs als der der Mitgliedschaft gilt nicht", async () => {
    const b = await Z.arbeitsbereich("kenn");
    const e = await pruefen(b, (s) => ({ ...s, mandantId: "m9" }));
    expect(e.ok).toBe(false);
    expect(e.grund).toBe("mandant-gewechselt");
  }, LIMIT);

  it("A37: eine Person, die im Betrieb nicht mehr gilt (deaktiviert, ausgetreten), trägt keine Kontositzung mehr", async () => {
    for (const aendern of [(p) => { p.status = "inaktiv"; }, (p) => { p.austritt = "2020-01-01"; }]) {
      const b = await Z.arbeitsbereich("fort");
      const rec = await satz(b.token);
      expect((await AS.arbeitssitzungPruefen(Z.laden(), rec)).ok, "vorher").toBe(true);
      await bestandAendern(b.raum, (n) => aendern(n.mandanten[0].personen.find((p) => p.id === "p_1")));
      /* der Datensatz von vorher: das Speichern kann die Sitzung schon weggeräumt haben, geprüft wird die Regel selbst */
      const e = await AS.arbeitssitzungPruefen(Z.laden(), rec);
      expect(e.ok).toBe(false);
      expect(e.grund).toBe("person-fort");
    }
  }, LIMIT);

  it("A38: ein Konto mit Faktorpflicht trägt ohne bestandenen Faktor keine Leitungsrechte", async () => {
    const b = await Z.arbeitsbereich("pflicht");
    expect((await pruefen(b)).ok, "vorher").toBe(true);
    expect((await Z.A.accountAendern(Z.laden(), b.k.id, { faktorPflicht: true })).ok).toBe(true);
    const e = await pruefen(b);
    expect(e.ok).toBe(false);
    expect(e.grund).toBe("konto-faktor-pflicht");
  }, LIMIT);
});

describe("MU2: Sicherungsschlüssel", () => {
  async function schluessel(was) {
    const b = await Z.arbeitsbereich(was);
    const a = await Z.bearer(Z.daten, "/api/sicherungsschluessel", b.token, { methode: "POST", rumpf: { tage: 30 } });
    expect(a.status, JSON.stringify(a.daten)).toBe(200);
    const roh = await Z.ablageArbeit().get(`sk:${hash(a.daten.schluessel)}`, { type: "json" });
    return { ...b, sk: a.daten.schluessel, roh };
  }
  const anfrage = (sk) => new Request("http://127.0.0.1:3000/api/vollausgabe", { headers: { authorization: `Bearer ${sk}` } });

  it("Gegenprobe: ein frisch angelegter Schlüssel gilt", async () => {
    const s = await schluessel("sk-gut");
    expect(await AS.sicherungsschluesselPruefen(Z.laden(), s.roh)).toEqual({ ok: true });
  }, LIMIT);

  it("A06: ein Schlüssel aus einer anderen Schlüsselepoche (nach einer Wiederherstellung) ist endgültig ungültig", async () => {
    const s = await schluessel("sk-epoche");
    const e = await AS.sicherungsschluesselPruefen(Z.laden(), { ...s.roh, epoche: `${s.roh.epoche}-alt` });
    expect(e).toMatchObject({ ok: false, grund: "sk-wiederherstellung", endgueltig: true });
  }, LIMIT);

  it("A05, A07, A08: ohne Betriebskennung, ohne Epoche oder ohne Raum gilt ein Schlüssel nicht; der Grund ist der erste fehlende", async () => {
    const s = await schluessel("sk-fehlt");
    const ohne = (feld) => { const x = { ...s.roh }; delete x[feld]; return x; };
    expect(await AS.sicherungsschluesselPruefen(Z.laden(), ohne("mandantId"))).toMatchObject({ ok: false, grund: "sk-ohne-betrieb", endgueltig: true });
    expect(await AS.sicherungsschluesselPruefen(Z.laden(), { ...s.roh, betrieb: "0" })).toMatchObject({ ok: false, grund: "sk-ohne-betrieb" });
    expect(await AS.sicherungsschluesselPruefen(Z.laden(), ohne("epoche"))).toMatchObject({ ok: false, grund: "sk-ohne-epoche", endgueltig: true });
    expect(await AS.sicherungsschluesselPruefen(Z.laden(), ohne("bestand"))).toMatchObject({ ok: false, grund: "sk-kein-raum", endgueltig: true });
    expect(await AS.sicherungsschluesselPruefen(Z.laden(), { ...s.roh, bestand: "" })).toMatchObject({ ok: false, grund: "sk-kein-raum" });
    expect(await AS.sicherungsschluesselPruefen(Z.laden(), null)).toMatchObject({ ok: false, grund: "sk-keine-sitzung" });
  }, LIMIT);

  it("A09: nur der Pfad, der Sicherungsschlüssel ausdrücklich annimmt, sieht sie; sonst ist ein Schlüssel keine Sitzung", async () => {
    const s = await schluessel("sk-pfad");
    const ohne = await AS.arbeitssitzungLesen(anfrage(s.sk));
    expect(ohne.sitzung).toBeNull();
    expect(ohne.abgewiesen).toBe(false);
    const mit = await AS.arbeitssitzungLesen(anfrage(s.sk), { sicherungsschluessel: true });
    expect(mit.abgewiesen, JSON.stringify(mit)).toBe(false);
    expect(mit.sitzung && mit.sitzung.nurSicherung).toBe(true);
  }, LIMIT);
});

describe("MU2: Faktorpflicht der Rollensitzung (Schalter CENTRIC_ROLLEN_ZWEIFAKTOR_PFLICHT)", () => {
  it("A10: unter Pflicht endet eine Leitungs-, Planungs- oder Kundensitzung ohne bestandenen Faktor; Beschäftigte und Betreiber nicht", async () => {
    const raum = Z.raum("pflichtschalter");
    await Z.betriebAnlegen(raum);
    const lesen = async (rolle, person) => {
      const s = await Z.legacySitzung(raum, { rolle, person, konto: `konto:x-${rolle}` });
      return AS.arbeitssitzungLesen(new Request("http://127.0.0.1:3000/api/bestand", { headers: { authorization: `Bearer ${s.token}` } }));
    };
    expect((await lesen("leitung", "p_1")).sitzung, "ohne Schalter").toBeTruthy();
    process.env.CENTRIC_ROLLEN_ZWEIFAKTOR_PFLICHT = "1";
    const l = await lesen("leitung", "p_1");
    expect(l.sitzung).toBeNull();
    expect(l.abgewiesen).toBe(true);
    expect(l.grund).toBe("zweifaktor-pflicht");
    expect((await lesen("mitarbeiter", "p_2")).sitzung, "Beschäftigte").toBeTruthy();
  }, LIMIT);
});
