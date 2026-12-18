/* ==========================================================================
   FACHKRAFTQUOTE JE DIENSTART (Pflege, Klinik; 17.12.2026)

   Der Mindestanteil der Fachkräfte je Dienstart und die Kennzeichnung der Fachkraft-Qualifikationen waren in der Oberfläche
   nicht pflegbar (Handbuch: „lässt sich zurzeit nicht ändern“). Jetzt steht beides im Dialog der Dienstart (Leitung:
   Kennzeichnung und Quote, Planung: Quote). Geprüft werden die Rechenvorschriften der Eingabe (server/lib/fachkraftquote.mjs), der Schreibweg
   (PUT /api/bestand weist eine NEUE oder GEÄNDERTE Quote außerhalb 0 bis 100 Prozent mit 422 ab; unverändert blockiert nie)
   und die Quelle der Maske. Nur erfundene Daten. Browser: e2e/branchenmodule-rest.spec.mjs.
   Aufruf: npx vitest run pruefungen/fachkraftquote.test.js
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fachkraftQuoteFehler, quoteAusProzent, quoteProzent, bestandFachkraftquoteFehler } from "../server/lib/fachkraftquote.mjs";
import { fachkraftLage } from "../server/lib/engine/befunde.mjs";
import { testhausLinde } from "../werkzeug/testbetriebe-bestand.mjs";

describe("Eingabe und Wertebereich", () => {
  it("quoteAusProzent: ganze Prozent 1 bis 100 als Anteil, leer als keine Quote, alles andere mit Hinweis", () => {
    expect(quoteAusProzent("40")).toEqual({ wert: 0.4 });
    expect(quoteAusProzent(" 100 ")).toEqual({ wert: 1 });
    expect(quoteAusProzent("1")).toEqual({ wert: 0.01 });
    expect(quoteAusProzent("")).toEqual({ wert: null });
    expect(quoteAusProzent(null)).toEqual({ wert: null });
    for (const t of ["0", "101", "-5", "4,5", "40.5", "abc", "1e2", "0040"]) expect(quoteAusProzent(t), t).toHaveProperty("fehler");
  });
  it("quoteProzent ist die Umkehrung für die Anzeige; ungültige und fehlende Werte ergeben leer", () => {
    expect(quoteProzent(0.4)).toBe("40");
    expect(quoteProzent(1)).toBe("100");
    for (const q of [null, undefined, 0, -1, 1.5, "0.4", NaN]) expect(quoteProzent(q), String(q)).toBe("");
  });
  it("fachkraftQuoteFehler: kein Wert oder Anteil über 0 bis 1", () => {
    for (const q of [null, undefined, 0.01, 0.4, 1]) expect(fachkraftQuoteFehler(q), String(q)).toBeNull();
    for (const q of [0, -0.1, 1.01, 40, "0.4", NaN, Infinity, true, [], {}]) expect(fachkraftQuoteFehler(q), String(q)).toMatch(/Anteil über 0 bis 100 Prozent/);
  });
  it("die Quote wirkt in der Prüfung: Quote aus der Eingabe, Kennzeichnung der Fachkraft und das Fehlen der Quote ändern die Lage", () => {
    const tag = "2026-12-14";
    const mit = (aendern) => { const m = testhausLinde(); aendern(m); return m; };
    const nacht = (m) => fachkraftLage(m, tag, "N");
    const basis = nacht(mit(() => {}));
    expect(basis.gesamt).toBe(3);
    expect(basis.fk).toBe(2);
    /* 100 Prozent: alle drei müssten Fachkraft sein. */
    const voll = nacht(mit((m) => { m.dienstarten.find((d) => d.id === "N").fachkraftQuote = quoteAusProzent("100").wert; }));
    expect({ soll: voll.soll, noetig: voll.noetig, erfuellt: voll.erfuellt }).toEqual({ soll: 100, noetig: 3, erfuellt: false });
    /* Leere Eingabe: keine Quote, keine Prüfung. */
    expect(nacht(mit((m) => { m.dienstarten.find((d) => d.id === "N").fachkraftQuote = quoteAusProzent("").wert; }))).toBeNull();
    /* Ohne Kennzeichnung der Fachkraft gibt es nichts zu zählen. */
    expect(nacht(mit((m) => { for (const q of m.qualifikationen) q.fachkraft = false; }))).toBeNull();
    /* Wird die zweite Qualifikation gekennzeichnet, zählen ihre Träger mit. */
    const mehr = nacht(mit((m) => { m.qualifikationen.find((q) => q.id === "q2").fachkraft = true; }));
    expect(mehr.fk).toBeGreaterThanOrEqual(basis.fk);
  });
});

describe("bestandFachkraftquoteFehler (Schreibweg, rein)", () => {
  const bestand = (q, extra = {}) => ({ mandanten: [{ id: "m1", dienstarten: [{ id: "F", name: "Früh", fachkraftQuote: q, ...extra }] }] });
  it("neu oder geändert und ungültig: Grund und Feld; gültig oder leer: nichts", () => {
    expect(bestandFachkraftquoteFehler(bestand(null), bestand(0.4))).toBeNull();
    expect(bestandFachkraftquoteFehler(bestand(0.4), bestand(null))).toBeNull();
    const f = bestandFachkraftquoteFehler(bestand(0.4), bestand(40));
    expect(f.feld).toBe("mandanten[0].dienstarten[0].fachkraftQuote");
    expect(f.grund).toContain("Früh");
    expect(bestandFachkraftquoteFehler(null, bestand(0))).not.toBeNull();
    expect(bestandFachkraftquoteFehler(null, bestand("0.4"))).not.toBeNull();
  });
  it("unverändert blockiert nie (auch ein ungültiger Altwert), eine neue Dienstart mit ungültiger Quote schon", () => {
    expect(bestandFachkraftquoteFehler(bestand(40), bestand(40, { name: "Früh 2" }))).toBeNull();
    const neu = { mandanten: [{ id: "m1", dienstarten: [{ id: "F", name: "Früh", fachkraftQuote: 0.4 }, { id: "S", name: "Spät", fachkraftQuote: 2 }] }] };
    expect(bestandFachkraftquoteFehler(bestand(0.4), neu).feld).toBe("mandanten[0].dienstarten[1].fachkraftQuote");
  });
  it("fremde Betriebe und Fehlformen stören nicht", () => {
    expect(bestandFachkraftquoteFehler(null, null)).toBeNull();
    expect(bestandFachkraftquoteFehler({}, { mandanten: [null, { id: "x" }, { id: "y", dienstarten: [null, 3] }] })).toBeNull();
  });
});

/* ------------------------------ Schreibweg: PUT /api/bestand ------------------------------ */
const WIRT = "127.0.0.1:3000", RAUM = "fachkraftquote", ADMIN = "fq-verwaltung-0123456789";
let wurzel, laden, daten, B, T, nr = 0;
const anfrage = async (pfad, { methode = "POST", rumpf, token } = {}) => {
  nr += 1;
  const kopf = { host: WIRT, origin: `http://${WIRT}`, "x-forwarded-for": `10.77.${Math.floor(nr / 250)}.${nr % 250}` };
  if (methode !== "GET") kopf["content-type"] = "application/json";
  if (token) kopf.authorization = `Bearer ${token}`;
  const a = await daten(new Request(`http://${WIRT}${pfad}`, { method: methode, headers: kopf, ...(methode === "GET" ? {} : { body: JSON.stringify(rumpf || {}) }) }), {});
  const text = await a.text(); let d = {}; try { d = JSON.parse(text); } catch { /* leer */ }
  return { status: a.status, roh: text, ...d };
};
const person = (id, rolle) => ({ id, vorname: `V${id}`, nachname: `N${id}`, rolle, bereich: "ALLE", status: "aktiv",
  eintritt: "2020-01-01", zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }] });
const bestand = () => ({ version: 9, stand: 1, session: null, mandanten: [{ id: "m-f", name: "m-f", status: "aktiv", tarif: "pro", pakete: ["pflege"],
  einheiten: [{ id: "e1" }], standorte: [], qualifikationen: [{ id: "q1", name: "Pflegefachkraft", kurz: "PFK" }, { id: "q2", name: "Assistenz", kurz: "AS" }],
  dienstarten: [{ id: "F", name: "Frühdienst", start: "06:00", ende: "14:00", mindest: { mo_do: 2, fr: 2, sa: 2, so: 2 } },
    { id: "N", name: "Nachtdienst", start: "21:00", ende: "06:00", mindest: { mo_do: 2, fr: 2, sa: 2, so: 2 }, fachkraftQuote: 40 }],
  personen: [person("fl", "leitung"), person("fm", "mitarbeiter")],
  einstellungen: { ruhezeit: 11, maxFolge: 6 }, abweichungen: {}, anfragen: [], notrufe: [], nachrichten: [], dienstbuch: [], abwesenheiten: [] }] });
const eigener = (b) => b.mandanten.find((x) => x.id === "m-f");
const kopie = (x) => JSON.parse(JSON.stringify(x));
const gespeichert = async () => eigener((await B.bestandLesenStreng(laden(), RAUM)).bestand);
const schreiben = async (aendern) => {
  const g = await anfrage("/api/bestand", { methode: "GET", token: T });
  expect(g.status, g.roh).toBe(200);
  const b = kopie(g.bestand);
  aendern(eigener(b));
  return anfrage("/api/bestand", { methode: "PUT", token: T, rumpf: { bestand: b, etag: g.etag } });
};

describe("Fachkraftquote am Schreibweg (PUT /api/bestand, Leitung)", () => {
  beforeAll(async () => {
    wurzel = await mkdtemp(path.join(tmpdir(), "centric-fachkraftquote-"));
    Object.assign(process.env, { CENTRIC_DATEN: wurzel, CENTRIC_ABLAGE: "dateien", CENTRIC_PFEFFER: "pfeffer-nur-zum-pruefen-0123456789", CENTRIC_ADMIN: ADMIN });
    const { getStore } = await import("../server/lib/ablage.mjs");
    laden = () => getStore({ name: "centric", consistency: "strong" });
    const schutz = await import("../server/lib/schutz.mjs");
    for (const art of Object.keys(schutz.GRENZEN)) schutz.GRENZEN[art] = { ...schutz.GRENZEN[art], versuche: 100000 };
    daten = (await import("../server/funktionen/daten.mjs")).default;
    const { kontoSchreiben } = await import("../server/lib/konten.mjs");
    const { ablageSchluessel } = await import("../server/lib/codes.mjs");
    B = await import("../server/lib/bestand.mjs");
    await B.bestandSchreiben(laden(), RAUM, bestand(), { durch: "Pruefung" });
    await kontoSchreiben(laden(), ablageSchluessel("FQ-LEIT-0001"), { name: "Test leitung", bestand: RAUM, rolle: "leitung", person: "fl",
      betrieb: 0, mandantId: "m-f", angelegt: "2026-01-01T00:00:00.000Z" });
    const a = await anfrage("/api/anmelden", { rumpf: { zugangscode: "FQ-LEIT-0001" } });
    expect(a.token, a.roh).toBeTruthy();
    T = a.token;
  }, 180000);
  afterAll(async () => { if (wurzel) await rm(wurzel, { recursive: true, force: true }); });

  it("Q1 unverändert ungültiger Altwert (40) blockiert andere Änderungen nicht und bleibt stehen", async () => {
    const w = await schreiben((m) => { m.personen.find((p) => p.id === "fm").nachname = "Geaendert"; });
    expect(w.status, w.roh).toBe(200);
    const m = await gespeichert();
    expect(m.personen.find((p) => p.id === "fm").nachname).toBe("Geaendert");
    expect(m.dienstarten.find((d) => d.id === "N").fachkraftQuote).toBe(40);
  });
  it.each([[0], [-0.2], [1.5], [40], ["0.4"], [true]])("Q2 geändert auf %j: 422 mit Grund und Feld, nichts gespeichert", async (wert) => {
    const w = await schreiben((m) => { m.dienstarten.find((d) => d.id === "F").fachkraftQuote = wert; m.name = "nicht-gespeichert"; });
    expect(w.status, w.roh).toBe(422);
    expect(w.fehler).toBe("Die Fachkraftquote ist ungültig.");
    expect(w.text).toMatch(/Frühdienst.*Anteil über 0 bis 100 Prozent.*Es wurde nichts geändert\.$/);
    expect(w.feld).toBe("mandanten[0].dienstarten[0].fachkraftQuote");
    const m = await gespeichert();
    expect(m.dienstarten.find((d) => d.id === "F").fachkraftQuote).toBeUndefined();
    expect(m.name).toBe("m-f");
  });
  it("Q3 gültige Quote und Kennzeichnung der Fachkraft werden gespeichert; leer entfernt die Quote wieder", async () => {
    const w = await schreiben((m) => { m.dienstarten.find((d) => d.id === "F").fachkraftQuote = 0.5; m.qualifikationen.find((q) => q.id === "q1").fachkraft = true; });
    expect(w.status, w.roh).toBe(200);
    let m = await gespeichert();
    expect(m.dienstarten.find((d) => d.id === "F").fachkraftQuote).toBe(0.5);
    expect(m.qualifikationen.find((q) => q.id === "q1").fachkraft).toBe(true);
    const w2 = await schreiben((x) => { x.dienstarten.find((d) => d.id === "F").fachkraftQuote = null; });
    expect(w2.status, w2.roh).toBe(200);
    m = await gespeichert();
    expect(m.dienstarten.find((d) => d.id === "F").fachkraftQuote).toBeNull();
  });
  it("Q4 ein nicht boolesches Fachkraft-Kennzeichen weist der Server weiter ab (Typprüfung der Qualifikation)", async () => {
    const w = await schreiben((m) => { m.qualifikationen.find((q) => q.id === "q2").fachkraft = "ja"; });
    expect(w.status, w.roh).toBeGreaterThanOrEqual(400);
    expect((await gespeichert()).qualifikationen.find((q) => q.id === "q2").fachkraft).toBeUndefined();
  });
});

describe("Quelle der Maske (src/ansichten/dienstarten.jsx)", () => {
  const q = readFileSync(path.join(import.meta.dirname, "../src/ansichten/dienstarten.jsx"), "utf8");
  it("die Quote erscheint nur mit dem Merkmal fachkraftquote und wird mit der Prüfung des Servers gelesen und geschrieben", () => {
    expect(q).toContain('kann(m, "fachkraftquote")');
    expect(q).toContain("quoteAusProzent(quoteText)");
    expect(q).toContain("g.fachkraftQuote = q.wert");
    expect(q).toContain("Mindestanteil Fachkräfte in Prozent");
  });
  it("die Kennzeichnung der Fachkräfte schreibt nur die Leitung (org.edit) und nur geänderte Qualifikationen", () => {
    expect(q).toContain('darf(sitz, "org.edit")');
    expect(q).toContain('akt.setzeQual(qu.id, "fachkraft"');
    expect(q).toContain("(qu.fachkraft === true) !== fachWahl.includes(qu.id)");
  });
});
