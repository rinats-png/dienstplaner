/* ==========================================================================
   W225 (Betreibervorgabe 07.12., Review zu d6b130d9) — JEDE Sperre „Betrieb entfernt“ einzeln

   Fall je Sperre: Der Betrieb m1 wird entfernt und mit derselben Kennung an DERSELBEN Stelle wieder eingefügt. Stelle
   und Kennung passen danach wieder; allein der Verlauf (server/lib/betriebsfolge.mjs) verhindert das Erbe. Fällt die
   jeweilige Prüfung weg (Mutation), wird genau der zugehörige Fall rot:
     1. laufende Code-Sitzung mit Kennung      — arbeitssitzung.mjs, Zweig ohne Herkunft
     2. Betriebsauswahl der Mitgliedschaft       — betriebsauswahl.mjs, betriebWaehlen
     3. Konto-Sitzungsweg je Anfrage             — arbeitssitzung.mjs, Schritt 5
     4. Einladung einlösen                       — einladungen.mjs
     5. Sicherungsschlüssel                      — arbeitssitzung.mjs, sicherungsschluesselPruefen
     6. Verlauf im Teile-Schreibweg              — bestand.mjs, teileSchreiben
   Dazu: Sicherungsschlüssel folgen ihrer Kennung (keine Entwertung nach Verschieben), Wettlauf beim Anmelden
   (`bindungSeit` = Lesezeitpunkt des Bestands), Mitgliedschaft zählt ab `eingeladenAm`.
   ========================================================================== */
// zeit-ok: Der Server stempelt Verlauf, Codes und Sitzungen mit der echten Uhr; geprüft wird die Reihenfolge dieser Zeitpunkte, kein Kalendertag.
import { describe, it, expect, beforeAll, afterAll, beforeEach } from "vitest";
import { aufbauen, hash } from "./hilfen/szenario.mjs";

const LIMIT = 60000;
let Z, AS, E;

beforeAll(async () => {
  Z = await aufbauen("w225entfernt");
  AS = await import("../server/lib/arbeitssitzung.mjs");
  E = await import("../server/lib/einladungen.mjs");
}, LIMIT);
afterAll(async () => { await Z.abbauen(); });
beforeEach(async () => { await Z.taktLeeren(); });

const lesen = (raum) => Z.B.bestandLesenStreng(Z.laden(), raum);
const zweiter = { id: "m2", name: "Haus Zwei", einheiten: [{ id: "e1", name: "WB" }], personen: [] };

/** [m1] → [m1, m2] → [m2] → [m1, m2]: m1 steht danach wieder an Stelle 0, mit derselben Kennung. */
async function entfernenUndWiedereinfuegen(raum) {
  const g = await lesen(raum);
  const m1 = g.bestand.mandanten.find((m) => m.id === "m1");
  for (const liste of [[m1, zweiter], [zweiter], [m1, zweiter]]) {
    const jetzt = (await lesen(raum)).bestand;
    const e = await Z.B.bestandSchreiben(Z.laden(), raum, { ...jetzt, mandanten: liste }, { durch: "Pruefung" });
    expect(e.ok, JSON.stringify(e)).toBe(true);
  }
  const n = (await lesen(raum)).bestand;
  expect(n.mandanten.map((m) => m.id)).toEqual(["m1", "m2"]);
  expect(n.betriebsfolge.entfernt.m1).toBeTruthy();
  /* Danach ist die Zeit sicher jünger als die Entfernung. */
  await new Promise((r) => setTimeout(r, 5));
}

describe("je Sperre: entfernt und an derselben Stelle wieder eingefügt — kein Erbe", () => {
  it("1. laufende Code-Sitzung mit Kennung", async () => {
    const raum = Z.raum("e1");
    await Z.betriebAnlegen(raum);
    const konto = await Z.zugangskonto(raum, { rolle: "leitung" });
    const s = await Z.S.sitzungAnlegen({ bestand: raum, rolle: "leitung", person: "p_1", betrieb: 0, mandantId: "m1",
      konto, name: "Code" });
    expect((await Z.bearer(Z.daten, "/api/bestand", s.token)).status).toBe(200);
    await entfernenUndWiedereinfuegen(raum);
    const r = await Z.bearer(Z.daten, "/api/bestand", s.token);
    expect(r.status, JSON.stringify(r.daten)).toBe(401);
  }, LIMIT);

  it("2. Betriebsauswahl der Mitgliedschaft", async () => {
    const b = await Z.arbeitsbereich("e2");
    await entfernenUndWiedereinfuegen(b.raum);
    const w = await Z.betriebOeffnen(b.keks, b.raum);
    expect(w.status, JSON.stringify(w.daten)).not.toBe(200);
    expect(w.token).toBeFalsy();
  }, LIMIT);

  it("3. Konto-Sitzungsweg: die vorher geöffnete Arbeitssitzung", async () => {
    const b = await Z.arbeitsbereich("e3");
    expect((await Z.bearer(Z.daten, "/api/bestand", b.token)).status).toBe(200);
    await entfernenUndWiedereinfuegen(b.raum);
    const r = await Z.bearer(Z.daten, "/api/bestand", b.token);
    expect(r.status, JSON.stringify(r.daten)).toBe(401);
  }, LIMIT);

  it("4. Einladung einlösen", async () => {
    const raum = Z.raum("e4");
    await Z.betriebAnlegen(raum);
    const sitz = { bestand: raum, rolle: "leitung", person: "p_1", betrieb: 0, mandantId: "m1" };
    const r = await E.einladungAusstellen(Z.laden(), { sitzung: sitz, bestand: (await lesen(raum)).bestand, personId: "p_2" });
    expect(r.ok, JSON.stringify(r)).toBe(true);
    await entfernenUndWiedereinfuegen(raum);
    const z = await E.einladungEinloesen(Z.laden(), { einladung: r.einladung, bestandLesen: (x) => lesen(x) });
    expect(z.ok, JSON.stringify(z)).toBe(false);
    expect(z.status).toBe(409);
  }, LIMIT);

  it("5. Sicherungsschlüssel (Prüfung des Schlüssels selbst und die Vollausgabe)", async () => {
    const b = await Z.arbeitsbereich("e5");
    const a = await Z.bearer(Z.daten, "/api/sicherungsschluessel", b.token, { methode: "POST", rumpf: { tage: 30 } });
    expect(a.status, JSON.stringify(a.daten)).toBe(200);
    const sk = a.daten.schluessel;
    expect((await Z.bearer(Z.daten, "/api/vollausgabe", sk)).status).toBe(200);
    const roh = await Z.ablageArbeit().get(`sk:${hash(sk)}`, { type: "json" });
    await entfernenUndWiedereinfuegen(b.raum);
    /* Die Prüfung des Schlüssels für sich (sicherungsschluesselPruefen) — unabhängig vom Sitzungszweig. */
    const e = await AS.sicherungsschluesselPruefen(Z.laden(), roh);
    expect(e).toMatchObject({ ok: false, grund: "sk-betrieb-entfernt" });
    expect((await Z.bearer(Z.daten, "/api/vollausgabe", sk)).status).toBe(401);
  }, LIMIT);

  it("6. Verlauf im Teile-Schreibweg: ein Kern ohne (oder mit leerem) Verlauf löscht ihn nicht", async () => {
    const raum = Z.raum("e6");
    await Z.betriebAnlegen(raum);
    await entfernenUndWiedereinfuegen(raum);
    const g = await lesen(raum);
    const meta = await Z.laden().getMetadata(`kern:${raum}`);
    const { betriebsfolge: _weg, ...kern } = JSON.parse(JSON.stringify(g.bestand));
    kern.notiz = "Teile-Schreibweg";
    const t = await Z.B.teileSchreiben(Z.laden(), raum, { kern: { ...kern, betriebsfolge: { entfernt: {} } } },
      { erwarteterStand: meta.metadata.stand, erwarteteEpoche: meta.metadata.epoche, durch: "Pruefung" });
    expect(t.ok, JSON.stringify(t)).toBe(true);
    const n = (await lesen(raum)).bestand;
    expect(n.notiz).toBe("Teile-Schreibweg");
    expect(n.betriebsfolge.entfernt.m1, "Verlauf blieb").toBeTruthy();
  }, LIMIT);
});

describe("Sicherungsschlüssel folgen ihrer Kennung (keine Entwertung nach Verschieben)", () => {
  it("Betrieb davor eingefügt und wieder gelöscht: der Schlüssel liefert weiter SEINEN Betrieb, nie den an seiner alten Stelle", async () => {
    const b = await Z.arbeitsbereich("sk-schieben");
    const a = await Z.bearer(Z.daten, "/api/sicherungsschluessel", b.token, { methode: "POST", rumpf: { tage: 30 } });
    const sk = a.daten.schluessel;
    const g = await lesen(b.raum);
    const vorn = { id: "m0", name: "Haus Vorn", einheiten: [{ id: "e1", name: "WB" }], personen: [] };
    expect((await Z.B.bestandSchreiben(Z.laden(), b.raum, { ...g.bestand, mandanten: [vorn, ...g.bestand.mandanten] },
      { durch: "Pruefung" })).ok).toBe(true);
    const v = await Z.bearer(Z.daten, "/api/vollausgabe", sk);
    expect(v.status, JSON.stringify(v.daten).slice(0, 300)).toBe(200);
    expect(JSON.stringify(v.daten)).toContain("Haus Probe");
    expect(JSON.stringify(v.daten)).not.toContain("Haus Vorn");
    /* Nicht widerrufen: auch nach dem Zurückschieben gilt er. */
    const g2 = await lesen(b.raum);
    expect((await Z.B.bestandSchreiben(Z.laden(), b.raum, { ...g2.bestand, mandanten: g2.bestand.mandanten.slice(1) },
      { durch: "Pruefung" })).ok).toBe(true);
    expect((await Z.bearer(Z.daten, "/api/vollausgabe", sk)).status).toBe(200);
  }, LIMIT);
});

describe("Wettlauf und Zeitpunkte", () => {
  it("bindungSeit (Lesezeitpunkt) vor der Entfernung: die Sitzung gilt nicht, auch wenn sie danach angelegt wurde", async () => {
    const raum = Z.raum("wett");
    await Z.betriebAnlegen(raum);
    const vorher = Date.now();
    await new Promise((r) => setTimeout(r, 5));
    await entfernenUndWiedereinfuegen(raum);
    const basis = { bestand: raum, rolle: "planer", person: null, betrieb: 0, mandantId: "m1", name: "x", seit: Date.now() };
    expect(await AS.arbeitssitzungPruefen(Z.laden(), { ...basis, bindungSeit: vorher }))
      .toMatchObject({ ok: false, grund: "betrieb-entfernt" });
    expect(await AS.arbeitssitzungPruefen(Z.laden(), { ...basis, bindungSeit: Date.now() })).toMatchObject({ ok: true });
  }, LIMIT);

  it("Code-Anmeldung legt bindungSeit = Lesezeitpunkt an (nicht später als die Sitzung)", async () => {
    const raum = Z.raum("wett-anm");
    await Z.betriebAnlegen(raum);
    const code = "W225-WETT-ANM1";
    const { ablageSchluessel } = await import("../server/lib/codes.mjs");
    await Z.K.kontoSchreiben(Z.laden(), ablageSchluessel(code), { name: "Planer", bestand: raum, rolle: "planer",
      person: null, betrieb: 0, mandantId: "m1", demo: false, angelegt: new Date().toISOString() });
    const a = await Z.bearer(Z.daten, "/api/anmelden", null, { methode: "POST", rumpf: { zugangscode: code } });
    expect(a.status, JSON.stringify(a.daten)).toBe(200);
    const roh = await Z.ablageArbeit().get(`t:${hash(a.daten.token)}`, { type: "json" });
    expect(typeof roh.bindungSeit).toBe("number");
    expect(roh.bindungSeit).toBeLessThanOrEqual(roh.seit);
  }, LIMIT);

  it("Mitgliedschaft: maßgeblich ist eingeladenAm — vor der Entfernung eingeladen, danach aktiviert: kein Zugang", async () => {
    const k = await Z.kontoAnlegen(`w225-einl-${Date.now()}@example.org`);
    const raum = Z.raum("einl");
    await Z.betriebAnlegen(raum);
    const e = await Z.A.mitgliedschaftAnlegen(Z.laden(), { accountId: k.id, raum, betrieb: 0, mandantId: "m1",
      person: "p_1", rolle: "leitung", status: "eingeladen" });
    expect(e.ok, JSON.stringify(e)).toBe(true);
    await entfernenUndWiedereinfuegen(raum);
    expect((await Z.A.mitgliedschaftAktivieren(Z.laden(), k.id, raum)).ok).toBe(true);
    const a = await Z.anmelden(k.email);
    expect(a.status).toBe(200);
    const w = await Z.betriebOeffnen(a.keks, raum);
    expect(w.status, JSON.stringify(w.daten)).not.toBe(200);
  }, LIMIT);
});
