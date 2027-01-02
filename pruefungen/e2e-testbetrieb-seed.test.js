/* ==========================================================================
   Befüllung des synthetischen Echtserver-Testbetriebs (e2e/testbetrieb.mjs, werkzeug/echtserver-testbetrieb.mjs)

   Ohne echten Server: ein gefälschtes fetch (Betrieb im Speicher) für die Wachen, dazu der ECHTE Handler (PUT /api/bestand) in einer Wegwerf-
   Ablage, damit belegt ist, dass die Schreibkette die Fixtures annimmt (Leitung, derselbe Weg wie die Oberfläche). Verlangt:
   - Guard: ohne Bestätigung, mit anderem Host oder http nichts (Exit 2, keine Anfrage); ohne E2E_TESTBETRIEB_BEFUELLEN=ja kein Schreiben,
   - ein Betrieb ohne Präfix ZZ-E2E-, ein Pool-Schlüssel (leitung~2) zu einem Fremdbetrieb, eine Person ohne Präfix, eine fremde Mailadresse oder
     eine fremde Einteilung: Abbruch, es wird nichts geschrieben,
   - Idempotenz: der zweite Lauf sendet keinen Schreibzugriff; `--pruefen` schreibt nie,
   - Daten-Wächter: alle Personen mit Präfix, alle Mails auf @example.invalid, keine Telefonnummer, IBAN, Steuer-ID; kein kiSteuerung, kein freigegebener Monat,
   - Zugangswerte und Token nie in Ausgabe oder Fehler (auch nicht, wenn der Fehler den Code im Aufrufprotokoll trägt),
   - Mutationen: ohne Präfixprüfung, ohne Vorabprüfung, ohne Idempotenz, ohne Schreibvariable ist je ein Szenario rot.
   Aufruf: npx vitest run pruefungen/e2e-testbetrieb-seed.test.js
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { readFileSync, writeFileSync, mkdtempSync, rmSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { spawnSync } from "node:child_process";
import { fileURLToPath, pathToFileURL } from "node:url";
import { tmpdir } from "node:os";
import path from "node:path";
import * as Echt from "../e2e/testbetrieb.mjs";
import { planungsreife } from "../server/lib/engine/planungsreife.mjs";

const { lauf, pruefeBetrieb, planmonat, serverTag, fixturePersonen, durchrechnen, SCHRITTE, NICHT_GESETZT, ID_PRAEFIX, NAME_PRAEFIX, MAIL_ENDUNG } = Echt;
const WURZEL = fileURLToPath(new URL("..", import.meta.url));
const lies = (p) => readFileSync(WURZEL + p, "utf8");
const HOST = "app.beispiel.example";
const GEHEIM = "GEHEIMER-TESTCODE-4711";
const ROLLEN = ["mitarbeiter", "subplaner", "planer", "leitung", "betriebsrat"];
const BEZUG = "2026-11-29";
const echt = (zusatz = {}) => ({ E2E_BASIS_URL: `https://${HOST}`, E2E_ECHTSERVER_BESTAETIGT: HOST, CENTRIC_E2E_ZUGAENGE: JSON.stringify(zugaenge()), ...zusatz });
const zugaenge = (extra = {}) => ({ ...Object.fromEntries(ROLLEN.map((r) => [r, `${GEHEIM}-${r}`])), ...extra });
const schreiben = (zusatz = {}) => echt({ E2E_TESTBETRIEB_BEFUELLEN: "ja", E2E_BEZUGSDATUM: BEZUG, ...zusatz });
const keinWarten = async () => {};

/** Ein Betrieb in der Form, wie ihn der Betreiber anlegt: Mandant ZZ-E2E-…, Pflege, je Rolle eine Person (Name mit Präfix). */
function leererTestbetrieb(name = "ZZ-E2E-Probe") {
  const m = {
    id: "zz-e2e-probe", name, branche: "pflege", status: "test", tarif: "pro",
    einheiten: [{ id: "e1", name: "Wohnbereich 1", farbe: "#017070", versatz: 0, pool: false, standortId: "st1" }],
    standorte: [{ id: "st1", name, bundesland: "HE", land: "HE", radius: 200 }],
    qualifikationen: [{ id: "q1", name: "Pflegefachkraft", kurz: "PFK", fachkraft: true }, { id: "q3", name: "Pflegeassistenz", kurz: "PA", fachkraft: false }],
    dienstarten: [["F", "Frühdienst", "06:00", "14:00", 30], ["S", "Spätdienst", "14:00", "22:00", 30], ["N", "Nachtdienst", "22:00", "06:00", 45]].map(([id, n, start, ende, pause]) =>
      ({ id, name: n, kurz: id, start, ende, pause, farbe: "#3C7C8C", ort: "", faktor: 1, posten: false, quelle: null, ruhezeitNeutral: false, rufbereitschaft: false,
        mindest: { mo_do: 0, fr: 0, sa: 0, so: 0 }, mindestQual: {} })),
    personen: ROLLEN.map((rolle, i) => ({ id: `r${i}`, vorname: "ZZ-E2E", nachname: `Rolle ${rolle}`, rolle, bereich: rolle === "subplaner" ? "e1" : "ALLE", status: "aktiv",
      wochenstunden: 40, qualifikationen: [], zugehoerigkeit: [{ einheitId: "e1", ab: "2020-01-01" }] })),
    abwesenheiten: [], abweichungen: {}, freigaben: {}, vorgaben: [], einstellungen: { planFreigabePflicht: true, ruhezeit: 11, maxFolge: 6, maxNachtFolge: 4 }, anfragen: [], protokoll: [],
  };
  return { version: 9, mandanten: [m] };
}

/** Gefälschter Server im Speicher: /gesund, Anmelden (Code → Betrieb), GET/PUT /api/bestand mit ETag, Abmelden. */
function fakeServer({ betriebe = { standard: leererTestbetrieb() }, codeZuBetrieb = () => "standard", datum = "Sun, 29 Nov 2026 12:00:00 GMT", putAntwort = null, wirf = null } = {}) {
  const aufrufe = [];
  const stand = Object.fromEntries(Object.entries(betriebe).map(([k, v]) => [k, { bestand: structuredClone(v), v: 1 }]));
  const antwort = (status, daten, kopf = {}) => new Response(JSON.stringify(daten), { status, headers: { "content-type": "application/json", date: datum, ...kopf } });
  const holen = async (url, opt = {}) => {
    const methode = opt.method || "GET";
    aufrufe.push({ url, methode, opt });
    if (wirf) wirf(url, opt);
    const pfad = new URL(url).pathname;
    if (pfad === "/gesund") return antwort(200, { status: "ok" });
    if (pfad === "/api/anmelden") {
      const code = JSON.parse(opt.body).zugangscode;
      const b = codeZuBetrieb(code);
      return b ? antwort(200, { token: `T|${b}|${code.split("-").pop()}` }) : antwort(401, {});
    }
    const [, b, rolle] = String((opt.headers || {}).authorization || "").replace("Bearer ", "").split("|");
    if (pfad === "/api/abmelden") return antwort(200, {});
    if (pfad === "/api/bestand" && methode === "GET") return antwort(200, { bestand: structuredClone(stand[b].bestand), etag: String(stand[b].v), rolle: rolle === "leitung" ? "leitung" : rolle });
    if (pfad === "/api/bestand" && methode === "PUT") {
      const r = JSON.parse(opt.body);
      const n = aufrufe.filter((a) => a.methode === "PUT").length;
      if (putAntwort) { const x = putAntwort(n, r); if (x) return antwort(x.status, x.daten, x.kopf); }
      if (r.etag !== String(stand[b].v)) return antwort(409, { fehler: "konflikt", etag: String(stand[b].v) });
      stand[b] = { bestand: r.bestand, v: stand[b].v + 1 };
      return antwort(200, { etag: String(stand[b].v) });
    }
    return antwort(404, {});
  };
  return { holen, aufrufe, stand, puts: () => aufrufe.filter((a) => a.methode === "PUT").length, betrieb: (k = "standard") => stand[k].bestand.mandanten[0] };
}
const ausgabe = (r) => r.zeilen.join("\n");

describe("Guard: nur bestätigter Echtserver, Schreiben nur mit ausdrücklicher Variable", () => {
  it("ohne Bestätigung, anderer Host, http, ohne Zugänge: Exit 2 und keine einzige Anfrage", async () => {
    const f = [{ ...echt(), E2E_ECHTSERVER_BESTAETIGT: undefined }, { ...echt(), E2E_ECHTSERVER_BESTAETIGT: "anderer.example" },
      { ...echt(), E2E_BASIS_URL: `http://${HOST}` }, { ...echt(), CENTRIC_E2E_ZUGAENGE: undefined }, { ...echt(), E2E_BASIS_URL: undefined },
      { ...echt(), CENTRIC_E2E_BETREIBER: GEHEIM }];
    for (const z of f) {
      const s = fakeServer();
      const r = await lauf({ env: { E2E_TESTBETRIEB_BEFUELLEN: "ja", ...z }, modus: "schreiben", holen: s.holen, warten: keinWarten });
      expect(r.code).toBe(2);
      expect(s.aufrufe).toHaveLength(0);
      expect(ausgabe(r)).not.toContain(GEHEIM);
    }
  });
  it("Schreiben ohne E2E_TESTBETRIEB_BEFUELLEN=ja (fehlt, nein, JA, true): Exit 2, keine Anfrage", async () => {
    for (const v of [undefined, "nein", "JA", "true", "1", ""]) {
      const s = fakeServer();
      const r = await lauf({ env: echt({ E2E_BEZUGSDATUM: BEZUG, E2E_TESTBETRIEB_BEFUELLEN: v }), modus: "schreiben", holen: s.holen, warten: keinWarten });
      expect(r.code, String(v)).toBe(2);
      expect(s.aufrufe, String(v)).toHaveLength(0);
    }
  });
  it("ungültiges Bezugsdatum: Exit 2", async () => {
    for (const v of ["29.11.2026", "2026-13-01", "2026-02-30", "morgen"]) {
      const s = fakeServer();
      expect((await lauf({ env: schreiben({ E2E_BEZUGSDATUM: v }), modus: "schreiben", holen: s.holen, warten: keinWarten })).code, v).toBe(2);
      expect(s.aufrufe).toHaveLength(0);
    }
  });
});

describe("Abbruch ohne Schreiben: Betrieb nicht synthetisch oder nicht leer", () => {
  const abbruch = async (betrieb, erwartung, zugaengeEnv, code) => {
    const s = fakeServer({ betriebe: { standard: betrieb, fremd: leererTestbetrieb("Pflegeheim Sonnenhof") }, ...(code ? { codeZuBetrieb: code } : {}) });
    const r = await lauf({ env: schreiben(zugaengeEnv ? { CENTRIC_E2E_ZUGAENGE: JSON.stringify(zugaengeEnv) } : {}), modus: "schreiben", holen: s.holen, warten: keinWarten });
    expect(r.code).toBe(1);
    expect(s.puts()).toBe(0);
    expect(r.schreibaufrufe).toBe(0);
    expect(ausgabe(r)).toMatch(erwartung);
    expect(ausgabe(r)).not.toContain(GEHEIM);
    return r;
  };
  it("Betrieb ohne Präfix ZZ-E2E-", async () => { await abbruch(leererTestbetrieb("Pflegeheim Sonnenhof"), /nicht als synthetisch gekennzeichnet/); });
  it("Pool-Schlüssel leitung~2 gehört zu einem Fremdbetrieb: Abbruch schon in der Vorabprüfung", async () => {
    const r = await abbruch(leererTestbetrieb(), /^Abbruch: leitung~2: .*nicht als synthetisch gekennzeichnet/m, zugaenge({ "leitung~2": `${GEHEIM}-fremd` }),
      (code) => (code.endsWith("-fremd") ? "fremd" : "standard"));
    expect(ausgabe(r)).not.toMatch(/Vorabprüfung: alle Zugänge/);
  });
  it("Person ohne Namenspräfix, fremde Mailadresse, zweite fremde Einheit, fremde Abwesenheit, Vorgabe, Einteilung, freigegebener Monat, zwei Betriebe", async () => {
    const mit = (f) => { const b = leererTestbetrieb(); f(b.mandanten[0], b); return b; };
    await abbruch(mit((m) => m.personen.push({ id: "x1", vorname: "Erika", nachname: "Mustermann", status: "aktiv" })), /1 Person\(en\) ohne Namenspräfix/);
    await abbruch(mit((m) => { m.personen[0].email = "echte.person@firma.de"; }), /Mailadresse, die nicht auf @example.invalid endet/);
    await abbruch(mit((m) => m.einheiten.push({ id: "e9", name: "Fremd" })), /weitere Einheiten/);
    await abbruch(mit((m) => m.abwesenheiten.push({ id: "a1", personId: "r0", art: "urlaub", von: "2026-12-01", bis: "2026-12-02" })), /fremde Abwesenheit/);
    await abbruch(mit((m) => m.vorgaben.push({ id: "v1", name: "x" })), /fremde Vorgabe/);
    await abbruch(mit((m) => { m.abweichungen["r0|2026-12-01"] = "F"; }), /fremde Einteilung/);
    await abbruch(mit((m) => { m.freigaben["2026-12"] = { am: "x" }; }), /freigegebene Planmonate/);
    await abbruch(mit((m, b) => b.mandanten.push({ ...structuredClone(m), id: "zweiter" })), /nicht genau einen Betrieb/);
  });
  it("pruefeBetrieb direkt: ein sauberer Betrieb und ein bereits befüllter Betrieb (eigene Kennungen) sind in Ordnung", () => {
    expect(pruefeBetrieb(leererTestbetrieb())).toEqual([]);
    const m = leererTestbetrieb().mandanten[0];
    const voll = durchrechnen(m, planmonat(BEZUG)).m;
    expect(pruefeBetrieb({ mandanten: [voll] })).toEqual([]);
  });
});

describe("--pruefen schreibt nichts; Schreiben ist idempotent", () => {
  it("--pruefen: Anmelden und Lesen, kein PUT; die Ausgabe nennt, was geschrieben würde", async () => {
    const s = fakeServer();
    const r = await lauf({ env: echt({ E2E_BEZUGSDATUM: BEZUG }), modus: "pruefen", holen: s.holen, warten: keinWarten });
    expect(r.code).toBe(0);
    expect(s.puts()).toBe(0);
    expect(s.aufrufe.filter((a) => a.methode !== "GET").every((a) => /\/api\/(anmelden|abmelden)$/.test(a.url))).toBe(true);
    for (const t of SCHRITTE.map((x) => x.titel)) expect(ausgabe(r)).toContain(`${t}: `);
    expect(ausgabe(r)).toMatch(/würden geschrieben/);
    expect(s.betrieb().personen).toHaveLength(5);
  });
  it("erster Lauf schreibt je Schritt einmal; der zweite Lauf sendet keinen Schreibzugriff und ändert nichts", async () => {
    const s = fakeServer();
    const r1 = await lauf({ env: schreiben(), modus: "schreiben", holen: s.holen, warten: keinWarten });
    expect(r1.code, ausgabe(r1)).toBe(0);
    expect(s.puts()).toBe(SCHRITTE.length);
    expect(ausgabe(r1)).toMatch(/Kontrolle: nach dem Schreiben ist nichts mehr zu ergänzen/);
    const nachErstem = JSON.stringify(s.stand.standard.bestand);
    const putsVorher = s.puts();
    const r2 = await lauf({ env: schreiben(), modus: "schreiben", holen: s.holen, warten: keinWarten });
    expect(r2.code, ausgabe(r2)).toBe(0);
    expect(r2.schreibaufrufe).toBe(0);
    expect(s.puts()).toBe(putsVorher);
    expect(JSON.stringify(s.stand.standard.bestand)).toBe(nachErstem);
    expect(ausgabe(r2)).not.toMatch(/geschrieben\./);
  });
  it("ein Schreibzugriff ist wirklich nur ein PUT /api/bestand mit Bearer-Token und ETag; nie ein anderer Weg", async () => {
    const s = fakeServer();
    await lauf({ env: schreiben(), modus: "schreiben", holen: s.holen, warten: keinWarten });
    const nichtLesen = s.aufrufe.filter((a) => a.methode !== "GET").map((a) => `${a.methode} ${new URL(a.url).pathname}`);
    expect(new Set(nichtLesen)).toEqual(new Set(["POST /api/anmelden", "PUT /api/bestand", "POST /api/abmelden"]));
    expect(s.aufrufe.every((a) => a.opt.redirect === "error")).toBe(true);
    for (const a of s.aufrufe.filter((x) => x.methode === "PUT")) {
      expect(a.opt.headers.authorization).toMatch(/^Bearer /);
      expect(JSON.parse(a.opt.body).etag).toBeTruthy();
    }
  });
});

describe("Daten-Wächter: nur erfundene, offensichtlich synthetische Daten", () => {
  const fertig = () => durchrechnen(leererTestbetrieb().mandanten[0], planmonat(BEZUG)).m;
  it("zwölf Personen in zwei Einheiten, alle mit Präfix, alle Mails auf @example.invalid, feste Kennungen", () => {
    const m = fertig();
    const neu = m.personen.filter((p) => p.id.startsWith(ID_PRAEFIX));
    expect(neu).toHaveLength(12);
    expect(new Set(neu.map((p) => p.id)).size).toBe(12);
    expect(new Set(neu.map((p) => p.zugehoerigkeit[0].einheitId)).size).toBe(2);
    for (const p of m.personen) expect(`${p.vorname} ${p.nachname}`, p.id).toMatch(new RegExp(`^${NAME_PRAEFIX}`));
    for (const p of neu) expect(p.email, p.id).toMatch(/^zz-e2e-\d\d@example\.invalid$/);
    expect(MAIL_ENDUNG).toBe("@example.invalid");
  });
  it("keine Telefonnummer, IBAN, Steuer-ID, Anschrift, Geburtsdatum und keine Mailadresse außer .invalid in den Fixtures", () => {
    const text = JSON.stringify(fixturePersonen("e1", "q1", "q3")) + JSON.stringify(SCHRITTE.map((s) => s.titel))
      + JSON.stringify(durchrechnen(leererTestbetrieb().mandanten[0], planmonat(BEZUG)).m.vorgaben);
    expect(text).not.toMatch(/\b[A-Z]{2}\d{2}[A-Z0-9]{10,30}\b/);          // IBAN
    expect(text).not.toMatch(/(?<![\d-])\d{11}(?![\d])/);                  // Steuer-ID / lange Ziffernfolgen
    expect(text).not.toMatch(/(?:\+|00)\d[\d\s/()-]{7,}|\b0\d{2,5}[\s/-]\d{4,}/); // Telefonnummern
    expect(text).not.toMatch(/telefon|iban|steuer|geburt|anschrift|strasse|straße/i);
    for (const mail of text.match(/[\w.+-]+@[\w.-]+/g) || []) expect(mail.endsWith("@example.invalid"), mail).toBe(true);
  });
  it("Planmonat: der Monat nach dem Bezugsdatum, künftig, Einteilungen nur dort, keine Freigabe, keine Einteilung ohne Dienstart", () => {
    const m = fertig();
    const keys = Object.keys(m.abweichungen);
    expect(keys.length).toBeGreaterThan(60);
    for (const k of keys) { expect(k.startsWith(ID_PRAEFIX)).toBe(true); expect(k.split("|")[1].startsWith("2026-12")).toBe(true); expect(["F", "S", "N"]).toContain(m.abweichungen[k]); }
    expect(m.freigaben).toEqual({});
    expect(planmonat("2026-12-15").ym).toBe("2027-01");
    expect(planmonat("2026-11-30")).toMatchObject({ ym: "2026-12", montag: "2026-12-07" });
    expect(planmonat("2027-01-31").ym).toBe("2027-02");
    expect(planmonat("2027-01-31").tage).toHaveLength(28);
  });
  it("Abwesenheiten: nur Urlaub und Schulung (nie Krank), liegen im Planmonat, keine Einteilung an Abwesenheitstagen", () => {
    const m = fertig();
    const a = m.abwesenheiten;
    expect(a).toHaveLength(4);
    expect(new Set(a.map((x) => x.art))).toEqual(new Set(["urlaub", "schulung"]));
    for (const x of a) {
      expect(x.von.startsWith("2026-12") && x.bis.startsWith("2026-12")).toBe(true);
      for (const k of Object.keys(m.abweichungen)) { const [pid, tag] = k.split("|"); if (pid === x.personId) expect(tag < x.von || tag > x.bis, k).toBe(true); }
    }
  });
  it("Dienstarten: Bedarf nur bei Null-Stand ergänzt, Rufbereitschaft in der vorhandenen Form „ruf“; kiSteuerung wird nie gesetzt", () => {
    const m = fertig();
    expect(m.dienstarten.find((d) => d.id === "F").mindest).toEqual({ mo_do: 2, fr: 2, sa: 1, so: 1 });
    expect(m.dienstarten.find((d) => d.id === "F").mindestQual).toEqual({ q1: 1 });
    expect(m.dienstarten.find((d) => d.id === "RB")).toMatchObject({ form: "ruf", rufbereitschaft: true, ruhezeitNeutral: true });
    expect(JSON.stringify(m.einstellungen)).not.toMatch(/kiSteuerung/);
    expect(NICHT_GESETZT.map((n) => n[0]).join()).toMatch(/kiSteuerung/);
    const gesetzt = structuredClone(leererTestbetrieb().mandanten[0]);
    gesetzt.dienstarten[0].mindest = { mo_do: 5, fr: 5, sa: 5, so: 5 };
    expect(durchrechnen(gesetzt, planmonat(BEZUG)).m.dienstarten[0].mindest).toEqual({ mo_do: 5, fr: 5, sa: 5, so: 5 });
  });
  it("Planungsreife (die Prüfliste des Planers) meldet für den befüllten Betrieb: bereit", () => {
    const r = planungsreife(fertig(), { von: "2026-12-01", bis: "2026-12-31", heute: BEZUG });
    expect(r.punkte.filter((p) => p.status === "fehlt")).toEqual([]);
    expect(r.bereit).toBe(true);
  });
  it("fehlt F, S oder N: „nicht gesetzt“ mit Grund, abhängige Schritte folgen, nichts erfunden", async () => {
    const b = leererTestbetrieb();
    b.mandanten[0].dienstarten = b.mandanten[0].dienstarten.filter((d) => d.id !== "N");
    const s = fakeServer({ betriebe: { standard: b } });
    const r = await lauf({ env: schreiben(), modus: "schreiben", holen: s.holen, warten: keinWarten });
    expect(r.code).toBe(1);
    expect(ausgabe(r)).toMatch(/nicht gesetzt: Dienstarten und Bedarf, die Dienstarten N fehlen/);
    expect(ausgabe(r)).toMatch(/nicht gesetzt: Plan des nicht freigegebenen Monats, Voraussetzung/);
    expect(s.betrieb().dienstarten.map((d) => d.id)).toEqual(["F", "S", "N"].filter((x) => x !== "N"));
    expect(s.betrieb().personen.length).toBeGreaterThan(5);
  });
  it("die Ausgabe nennt immer, was bewusst nicht gesetzt wird (kiSteuerung) mit Grund", async () => {
    const s = fakeServer();
    const r = await lauf({ env: echt({ E2E_BEZUGSDATUM: BEZUG }), modus: "pruefen", holen: s.holen, warten: keinWarten });
    /* Grund seit 7ae99807 (Betreiberentscheidung 2026-12-02, KI_STEUERUNG_PROZESS = "an"): Die Karte ist sichtbar, die Leitung entscheidet selbst. */
    expect(ausgabe(r)).toMatch(/nicht gesetzt: Intelligence-Steuerung \(kiSteuerung[^)]*\), die Karte „Intelligence: Steuerung“ ist seit 2026-12-02 sichtbar \(KI_STEUERUNG_PROZESS="an"\), die Einstellungen trifft aber die Leitung selbst/);
  });
});

describe("Zeit: nie die Uhr dieses Rechners", () => {
  it("serverTag liest den Date-Header (Europe/Berlin); ohne Header oder unlesbar: null", () => {
    expect(serverTag("Sun, 29 Nov 2026 23:30:00 GMT")).toBe("2026-11-30");
    expect(serverTag("Sun, 29 Nov 2026 12:00:00 GMT")).toBe("2026-11-29");
    expect(serverTag(null)).toBeNull();
    expect(serverTag("gestern")).toBeNull();
  });
  it("ohne E2E_BEZUGSDATUM zählt das Serverdatum; ohne beides Abbruch mit Hinweis", async () => {
    const s = fakeServer({ datum: "Mon, 14 Dec 2026 12:00:00 GMT" });
    const r = await lauf({ env: echt(), modus: "pruefen", holen: s.holen, warten: keinWarten });
    expect(ausgabe(r)).toMatch(/Bezugsdatum 2026-12-14 \(Server\); Planmonat 2027-01/);
    const o = fakeServer({ datum: "" });
    const r2 = await lauf({ env: echt(), modus: "pruefen", holen: async (u, p) => { const a = await o.holen(u, p); const h = new Headers(a.headers); h.delete("date"); return new Response(await a.text(), { status: a.status, headers: h }); }, warten: keinWarten });
    expect(r2.code).toBe(1);
    expect(ausgabe(r2)).toMatch(/E2E_BEZUGSDATUM=JJJJ-MM-TT setzen/);
  });
  it("E2E_BEZUGSDATUM in einem früheren Monat als das Serverdatum: Abbruch ohne Schreiben (auch bei --pruefen); gleicher oder späterer Monat ist erlaubt", async () => {
    for (const modus of ["schreiben", "pruefen"]) {
      const s = fakeServer();
      const r = await lauf({ env: schreiben({ E2E_BEZUGSDATUM: "2026-10-31" }), modus, holen: s.holen, warten: keinWarten });
      expect(r.code, modus).toBe(1);
      expect(ausgabe(r)).toMatch(/früheren Monat als das Serverdatum \(2026-11-29\).*nichts geschrieben/);
      expect(s.puts(), modus).toBe(0);
    }
    for (const ok of ["2026-11-01", "2026-12-15", "2027-03-01"]) {
      const s = fakeServer();
      const r = await lauf({ env: schreiben({ E2E_BEZUGSDATUM: ok }), modus: "schreiben", holen: s.holen, warten: keinWarten });
      expect(r.code, ok).toBe(0);
      expect(s.puts(), ok).toBeGreaterThan(0);
    }
  });
  it("der Quelltext benutzt weder die Wanduhr noch Zufall (nur new Date(<Wert>) und Date.parse)", () => {
    for (const f of ["e2e/testbetrieb.mjs", "werkzeug/echtserver-testbetrieb.mjs"]) {
      const q = lies(f).replace(/\/\*[\s\S]*?\*\//g, "");
      expect(q, f).not.toMatch(/new Date\(\s*\)|Date\.now|Math\.random|randomBytes|randomUUID|performance\.now/);
    }
  });
});

describe("Bremse und Fehlerbehandlung", () => {
  it("429: wartet nach Retry-After (höchstens 120 s), versucht erneut, gibt nach drei Wiederholungen auf", async () => {
    const wartezeiten = [];
    const s = fakeServer({ putAntwort: (nr) => (nr <= 2 ? { status: 429, daten: { fehler: "zu viele" }, kopf: { "retry-after": "7" } } : null) });
    const r = await lauf({ env: schreiben(), modus: "schreiben", holen: s.holen, warten: async (ms) => { wartezeiten.push(ms); } });
    expect(r.code, ausgabe(r)).toBe(0);
    expect(wartezeiten.filter((x) => x === 7000)).toHaveLength(2);
    const t = fakeServer({ putAntwort: () => ({ status: 429, daten: {}, kopf: { "retry-after": "9999" } }) });
    const w2 = [];
    const r2 = await lauf({ env: schreiben(), modus: "schreiben", holen: t.holen, warten: async (ms) => { w2.push(ms); } });
    expect(r2.code).toBe(1);
    expect(Math.max(...w2)).toBe(120000);
    expect(t.puts()).toBeLessThan(3 * 5);
  });
  it("Pause zwischen zwei Schreibzugriffen (kein Dauerfeuer)", async () => {
    const w = [];
    const s = fakeServer();
    await lauf({ env: schreiben(), modus: "schreiben", holen: s.holen, warten: async (ms) => { w.push(ms); } });
    expect(w.filter((x) => x === Echt.PAUSE_MS)).toHaveLength(SCHRITTE.length - 1);
  });
  it("Absage des Servers (422): der Bereich ist „nicht gesetzt“ mit Status, die übrigen Bereiche werden gesetzt, Exit 1", async () => {
    const s = fakeServer({ putAntwort: (nr, r) => (r.bestand.mandanten[0].vorgaben.length ? { status: 422, daten: { fehler: "Vorgabe ungültig" } } : null) });
    const r = await lauf({ env: schreiben(), modus: "schreiben", holen: s.holen, warten: keinWarten });
    expect(r.code).toBe(1);
    expect(ausgabe(r)).toMatch(/nicht gesetzt: Vorgaben für den Planer, der Server lehnt ab \(Status 422, Vorgabe ungültig\)/);
    expect(s.betrieb().personen).toHaveLength(17);
    expect(s.betrieb().vorgaben).toEqual([]);
  });
  it("Server verlangt eine Bestätigung (409 mit Fachbefunden): wird nie automatisch bestätigt, kein zweiter Versuch", async () => {
    const s = fakeServer({ putAntwort: (nr, r) => (Object.keys(r.bestand.mandanten[0].abweichungen).length ? { status: 409, daten: { fehler: "Bestätigung", fachbefunde: [{}, {}] } } : null) });
    const r = await lauf({ env: schreiben(), modus: "schreiben", holen: s.holen, warten: keinWarten });
    expect(ausgabe(r)).toMatch(/nicht gesetzt: Plan des nicht freigegebenen Monats, der Server verlangt eine Bestätigung \(2 Befund\(e\)\); es wird nie automatisch bestätigt/);
    expect(s.betrieb().abweichungen).toEqual({});
    expect(s.aufrufe.filter((a) => a.methode === "PUT" && Object.keys(JSON.parse(a.opt.body).bestand.mandanten[0].abweichungen).length)).toHaveLength(1);
  });
  it("Versionskonflikt (409 ohne Fachbefunde): Abbruch mit Hinweis, erneut auszuführen", async () => {
    const s = fakeServer({ putAntwort: (nr) => (nr === 2 ? { status: 409, daten: { fehler: "konflikt" } } : null) });
    const r = await lauf({ env: schreiben(), modus: "schreiben", holen: s.holen, warten: keinWarten });
    expect(r.code).toBe(1);
    expect(ausgabe(r)).toMatch(/hat sich inzwischen geändert \(bitte erneut ausführen\)/);
  });
});

const FEHL_CODE = `${GEHEIM}-leitung`;
const LEERRAUM_CODE = "GEHEIM  ZWEI\nTEIL DREI-leitung";
const FUELLTEXT = "a".repeat(185);
const bruchstueck = (r) => (/GEHEIM|TESTCODE|ZWEI|TEIL/.test(ausgabe(r)) ? ["Zugangscode oder Bruchstück in der Ausgabe: " + ausgabe(r).split("\n").filter((z) => /GEHEIM|TESTCODE|ZWEI|TEIL/.test(z)).join(" | ").slice(0, 300)] : []);
/** Geworfener Fehler: 185 Zeichen Füllung, dann der Code, sodass die Kappe (200) mitten im Code schneidet. */
const szenarioKappeAusnahme = async (L) => {
  const s = fakeServer({ wirf: (url, opt) => { if (opt.method === "PUT") throw new Error(FUELLTEXT + " " + FEHL_CODE); } });
  return bruchstueck(await L.lauf({ env: schreiben(), modus: "schreiben", holen: s.holen, warten: keinWarten }));
};
/** Text des Servers (422, Feld fehler): dieselbe Lage. */
const szenarioKappeServertext = async (L) => {
  const s = fakeServer({ putAntwort: () => ({ status: 422, daten: { fehler: FUELLTEXT + " " + FEHL_CODE } }) });
  return bruchstueck(await L.lauf({ env: schreiben(), modus: "schreiben", holen: s.holen, warten: keinWarten }));
};
/** Code mit Leerzeichen und Zeilenumbruch im Fehlertext. */
const szenarioKappeLeerraum = async (L) => {
  const s = fakeServer({ wirf: (url, opt) => { if (opt.method === "PUT") throw new Error("fetch failed code=" + LEERRAUM_CODE); } });
  return bruchstueck(await L.lauf({ env: schreiben({ CENTRIC_E2E_ZUGAENGE: JSON.stringify(zugaenge({ leitung: LEERRAUM_CODE })) }), modus: "schreiben", holen: s.holen, warten: keinWarten }));
};

describe("Zugangswerte und Token nie in Ausgabe oder Fehler", () => {
  it("ein Fehler, der den Code im Aufrufprotokoll trägt, erscheint maskiert", async () => {
    const s = fakeServer({ wirf: (url, opt) => { if (opt.method === "PUT") throw new Error(`fetch failed: body=${opt.body.slice(0, 5)} code=${GEHEIM}-leitung token=${opt.headers.authorization}`); } });
    const r = await lauf({ env: schreiben(), modus: "schreiben", holen: s.holen, warten: keinWarten });
    expect(r.code).toBe(1);
    expect(ausgabe(r)).toContain("«Zugangscode»");
    expect(ausgabe(r)).not.toContain(GEHEIM);
    expect(ausgabe(r)).not.toMatch(/T\|standard/);
  });
  it("auch Fehlertexte des Servers und fehlgeschlagene Anmeldungen enthalten keine Werte; Token und Codes stehen in keiner Zeile", async () => {
    const s = fakeServer({ putAntwort: () => ({ status: 403, daten: { fehler: `abgelehnt ${GEHEIM}-leitung` } }) });
    const r = await lauf({ env: schreiben(), modus: "schreiben", holen: s.holen, warten: keinWarten });
    expect(ausgabe(r)).not.toContain(GEHEIM);
    expect(ausgabe(r)).not.toMatch(/T\|standard/);
    const t = fakeServer({ codeZuBetrieb: () => null });
    const r2 = await lauf({ env: schreiben(), modus: "schreiben", holen: t.holen, warten: keinWarten });
    expect(r2.code).toBe(1);
    expect(ausgabe(r2)).not.toContain(GEHEIM);
  });
  /* Korrektur nach Review (B-1): erst maskieren, dann kürzen. Der Code liegt an der Kappengrenze (200 Zeichen) bzw. enthält Leerraum. */
  const FUELL = "a".repeat(185);
  it("B-1: Code an der Kappengrenze eines langen Fehlertexts bleibt nicht als Bruchstück stehen (Ausnahme, Servertext)", async () => {
    for (const sz of [szenarioKappeAusnahme, szenarioKappeServertext]) expect(await sz(Echt), sz.name).toEqual([]);
  });
  it("B-1: Code mit Leerzeichen und Zeilenumbruch wird vollständig maskiert (kappe faltet Leerraum erst danach)", async () => {
    expect(await szenarioKappeLeerraum(Echt)).toEqual([]);
    const r = await lauf({ env: schreiben({ CENTRIC_E2E_ZUGAENGE: JSON.stringify(zugaenge({ leitung: LEERRAUM_CODE })) }), modus: "schreiben",
      holen: fakeServer({ wirf: (url, opt) => { if (opt.method === "PUT") throw new Error("fetch failed code=" + LEERRAUM_CODE); } }).holen, warten: keinWarten });
    expect(ausgabe(r)).toContain("«Zugangscode»");
  });
  it("der Quelltext schreibt keinen Zugangswert in console oder Fehler (nur über zugangMaskieren)", () => {
    const q = lies("e2e/testbetrieb.mjs");
    expect(q).toMatch(/zugangMaskieren/);
    expect(q).not.toMatch(/console\./);
    expect(q).not.toMatch(/(?:throw new Error|aus)\([^\n]*\bzugaenge\b/);
    expect(lies("werkzeug/echtserver-testbetrieb.mjs")).not.toMatch(/console\.\w+\([^\n]*\bzugaenge\b/);
  });
});

describe("Werkzeug, Skript, Image", () => {
  const cli = (env, args = []) => spawnSync(process.execPath, ["werkzeug/echtserver-testbetrieb.mjs", ...args], { cwd: WURZEL, encoding: "utf8", env: { PATH: process.env.PATH, ...env }, timeout: 30000 });
  it("--trocken mit Bestätigung: Exit 0, Plan ohne Zugangswerte, kein Netz", () => {
    const r = cli(echt(), ["--trocken"]);
    expect(r.status).toBe(0);
    expect(r.stdout).toContain(`https://${HOST}`);
    expect(r.stdout).toMatch(/nicht gesetzt|Nicht gesetzt/);
    expect(r.stdout + r.stderr).not.toContain(GEHEIM);
  });
  it("ohne Bestätigung, ohne Basis, ohne Zugänge, unbekanntes Argument: Exit 2; Schreiben ohne Variable: Exit 2 ohne Netz", () => {
    for (const env of [{ ...echt(), E2E_ECHTSERVER_BESTAETIGT: "anderer.example" }, { ...echt(), E2E_BASIS_URL: undefined }, { ...echt(), CENTRIC_E2E_ZUGAENGE: undefined }]) {
      const r = cli(env, ["--trocken"]);
      expect(r.status).toBe(2);
      expect(r.stdout + r.stderr).not.toContain(GEHEIM);
    }
    expect(cli(echt(), ["--unbekannt"]).status).toBe(2);
    const ohne = cli({ ...echt(), E2E_BASIS_URL: "https://nicht-erreichbar.invalid", E2E_ECHTSERVER_BESTAETIGT: "nicht-erreichbar.invalid" });
    expect(ohne.status).toBe(2);
    expect(ohne.stderr + ohne.stdout).toMatch(/E2E_TESTBETRIEB_BEFUELLEN=ja/);
    expect(ohne.stdout + ohne.stderr).not.toContain(GEHEIM);
  });
  it("package.json: das Skript steht in der bekannten Form; kein Ablagezugriff und kein Betreibercode im Werkzeug", () => {
    const s = JSON.parse(lies("package.json")).scripts;
    expect(s["e2e:echtserver-testbetrieb"]).toBe("node werkzeug/echtserver-testbetrieb.mjs");
    expect(s["e2e:echtserver-testbetrieb"]).toMatch(/^node (werkzeug)\/[\w.-]+\.mjs$/);
    expect(s["pruefung:e2e-flaechen"]).toContain("pruefungen/e2e-testbetrieb-seed.test.js");
    for (const f of ["e2e/testbetrieb.mjs", "werkzeug/echtserver-testbetrieb.mjs"]) {
      const q = lies(f).replace(/\/\*[\s\S]*?\*\//g, "");
      expect(q, f).not.toMatch(/server\/lib\/(ablage|konten|bestand|codes)|node:fs|CENTRIC_DATEN|BETREIBER/);
      expect(q, f).not.toMatch(/\/api\/(bestand-anlegen|raum-loeschen|zugaenge|betreiber|wiederherstellen|loeschlauf)/);
    }
  });
  it("Produktionsimage: weder e2e noch das Werkzeug (wie das Werkzeug der Suite)", () => {
    const d = lies("Dockerfile").split(/^FROM /m);
    expect(d[d.length - 1]).not.toMatch(/echtserver-testbetrieb|testbetrieb\.mjs/);
    expect(lies(".dockerignore")).toMatch(/^werkzeug\/\*$/m);
    expect(lies(".dockerignore")).not.toMatch(/!werkzeug\/echtserver-testbetrieb/);
  });
});

describe("Mutationen: je Schutz ein rotes Szenario", () => {
  let verz;
  beforeAll(() => { verz = mkdtempSync(path.join(tmpdir(), "centric-mut-testbetrieb-")); });
  afterAll(() => { rmSync(verz, { recursive: true, force: true }); });
  const echtUrl = pathToFileURL(path.join(WURZEL, "e2e", "echtserver.mjs")).href;
  /** Lädt e2e/testbetrieb.mjs mit einer Ersetzung (muss genau einmal treffen). */
  const mutant = async (alt, neu, name) => {
    const q = lies("e2e/testbetrieb.mjs").replace('from "./echtserver.mjs"', `from "${echtUrl}"`);
    expect(q.split(alt).length - 1, `${name}: Ersetzung trifft genau einmal`).toBe(1);
    const datei = path.join(verz, `${name}.mjs`);
    writeFileSync(datei, q.replace(alt, neu));
    return import(/* @vite-ignore */ pathToFileURL(datei).href);
  };
  /* Die Szenarien liefern Verstöße als Textliste; der echte Code liefert keine, jeder Mutant mindestens einen. */
  const szenarioPersonOhnePraefix = async (L) => {
    const b = leererTestbetrieb();
    b.mandanten[0].personen.push({ id: "x1", vorname: "Erika", nachname: "Mustermann", status: "aktiv" });
    const s = fakeServer({ betriebe: { standard: b } });
    await L.lauf({ env: schreiben(), modus: "schreiben", holen: s.holen, warten: keinWarten });
    return s.puts() > 0 ? ["Person ohne Präfix: es wurde geschrieben"] : [];
  };
  const szenarioPoolFremd = async (L) => {
    const s = fakeServer({ betriebe: { standard: leererTestbetrieb(), fremd: leererTestbetrieb("Pflegeheim Sonnenhof") }, codeZuBetrieb: (c) => (c.endsWith("-fremd") ? "fremd" : "standard") });
    await L.lauf({ env: schreiben({ CENTRIC_E2E_ZUGAENGE: JSON.stringify(zugaenge({ "leitung~2": `${GEHEIM}-fremd` })) }), modus: "schreiben", holen: s.holen, warten: keinWarten });
    return s.puts() > 0 ? ["Pool-Schlüssel mit Fremdbetrieb: es wurde geschrieben"] : [];
  };
  const szenarioIdempotenz = async (L) => {
    const s = fakeServer();
    await L.lauf({ env: schreiben(), modus: "schreiben", holen: s.holen, warten: keinWarten });
    const vorher = s.puts();
    await L.lauf({ env: schreiben(), modus: "schreiben", holen: s.holen, warten: keinWarten });
    return s.puts() > vorher ? ["zweiter Lauf schreibt erneut"] : [];
  };
  const szenarioVariable = async (L) => {
    const s = fakeServer();
    await L.lauf({ env: echt({ E2E_BEZUGSDATUM: BEZUG }), modus: "schreiben", holen: s.holen, warten: keinWarten });
    return s.puts() > 0 ? ["ohne E2E_TESTBETRIEB_BEFUELLEN=ja wurde geschrieben"] : [];
  };
  const szenarioPruefen = async (L) => {
    const s = fakeServer();
    await L.lauf({ env: echt({ E2E_BEZUGSDATUM: BEZUG }), modus: "pruefen", holen: s.holen, warten: keinWarten });
    return s.puts() > 0 ? ["--pruefen hat geschrieben"] : [];
  };
  const szenarioVergangenerMonat = async (L) => {
    const s = fakeServer();
    await L.lauf({ env: schreiben({ E2E_BEZUGSDATUM: "2026-10-31" }), modus: "schreiben", holen: s.holen, warten: keinWarten });
    return s.puts() > 0 ? ["Bezugsdatum in vergangenem Monat: es wurde geschrieben"] : [];
  };
  const alle = [szenarioPersonOhnePraefix, szenarioPoolFremd, szenarioIdempotenz, szenarioVariable, szenarioPruefen, szenarioKappeAusnahme, szenarioKappeServertext, szenarioKappeLeerraum, szenarioVergangenerMonat];

  it("der echte Code besteht alle Szenarien", async () => {
    for (const sz of alle) expect(await sz(Echt), sz.name).toEqual([]);
  });
  it("M1 Präfixprüfung der Personen entfernt: das Szenario „Person ohne Präfix“ wird rot", async () => {
    const L = await mutant("if (ohne) g.push(", "if (false) g.push(", "m1");
    expect((await szenarioPersonOhnePraefix(L)).length).toBeGreaterThan(0);
  });
  it("M2 Vorabprüfung aller Zugangsschlüssel entfernt: das Szenario „Pool-Schlüssel mit Fremdbetrieb“ wird rot", async () => {
    const L = await mutant("await vorabpruefung({ basis: basis.basis, zugaenge, rollen: ROLLEN, holen: holenRoh })", "[]", "m2");
    expect((await szenarioPoolFremd(L)).length).toBeGreaterThan(0);
  });
  it("M3 Idempotenz entfernt (Personen und Überspringen): der zweite Lauf schreibt erneut", async () => {
    const L = await mutant("if (!n.personen.some((x) => x && x.id === p.id))", "if (true)", "m3a");
    expect((await szenarioIdempotenz(L)).length).toBeGreaterThan(0);
    const L2 = await mutant("if (!r.zahl) {", "if (false) {", "m3b");
    expect((await szenarioIdempotenz(L2)).length).toBeGreaterThan(0);
  });
  it("M4 Schreibvariable ignoriert: ohne E2E_TESTBETRIEB_BEFUELLEN=ja wird geschrieben", async () => {
    const L = await mutant('env[BEFUELLEN_VAR] !== "ja"', "false", "m4");
    expect((await szenarioVariable(L)).length).toBeGreaterThan(0);
  });
  it("M6 Reihenfolge vertauscht (erst kappen, dann maskieren) bei geworfenen Fehlern: Bruchstück und Leerraum-Code bleiben stehen", async () => {
    const L = await mutant("kappe(maske(x && x.message ? x.message : x))", "maske(kappe(x && x.message ? x.message : x))", "m6");
    expect((await szenarioKappeAusnahme(L)).length).toBeGreaterThan(0);
    expect((await szenarioKappeLeerraum(L)).length).toBeGreaterThan(0);
  });
  it("M7 Reihenfolge vertauscht beim Servertext (Feld fehler): Bruchstück bleibt stehen", async () => {
    const L = await mutant("kappe(maske(pj.fehler))", "maske(kappe(pj.fehler))", "m7");
    expect((await szenarioKappeServertext(L)).length).toBeGreaterThan(0);
  });
  it("M8 Bezugsdatum nicht gegen das Serverdatum geprüft: ein vergangener Monat wird beschrieben", async () => {
    const L = await mutant("bezug.slice(0, 7) < stand.tag.slice(0, 7)", "false", "m8");
    expect((await szenarioVergangenerMonat(L)).length).toBeGreaterThan(0);
  });
  it("M5 --pruefen schreibt: der Modus wird ignoriert", async () => {
    const L = await mutant('if (modus === "schreiben") {\n      let ersterSchreibaufruf', "if (true) {\n      let ersterSchreibaufruf", "m5");
    expect((await szenarioPruefen(L)).length).toBeGreaterThan(0);
  });
});

/* ----------------------------- gegen den ECHTEN Handler (Wegwerf-Ablage) ----------------------------- */
describe("Die Schreibkette des echten Servers nimmt die Fixtures an (Leitung, PUT /api/bestand)", () => {
  const WIRT = "127.0.0.1:3000";
  const RAUM = "zze2eraum";
  let wurzel, daten, nr = 0, B, laden;
  beforeAll(async () => {
    wurzel = await mkdtemp(path.join(tmpdir(), "centric-testbetrieb-"));
    process.env.CENTRIC_DATEN = wurzel;
    process.env.CENTRIC_ABLAGE = "dateien";
    process.env.CENTRIC_PFEFFER = "pfeffer-nur-zum-pruefen-0123456789";
    const { getStore } = await import("../server/lib/ablage.mjs");
    laden = () => getStore({ name: "centric", consistency: "strong" });
    const schutz = await import("../server/lib/schutz.mjs");
    for (const art of Object.keys(schutz.GRENZEN)) schutz.GRENZEN[art] = { ...schutz.GRENZEN[art], versuche: 100000 };
    daten = (await import("../server/funktionen/daten.mjs")).default;
    const { kontoSchreiben } = await import("../server/lib/konten.mjs");
    const { ablageSchluessel } = await import("../server/lib/codes.mjs");
    const { baueLeerenBetrieb } = await import("../server/lib/leerbetrieb.mjs");
    B = await import("../server/lib/bestand.mjs");
    const g = baueLeerenBetrieb({ name: "ZZ-E2E-Handler", branche: "pflege", email: "e2e@example.invalid", land: "HE", raum: RAUM });
    g.mandanten[0].status = "aktiv";
    g.mandanten[0].personen = ROLLEN.map((rolle, i) => ({ id: `r${i}`, vorname: "ZZ-E2E", nachname: `Rolle ${rolle}`, rolle, status: "aktiv", wochenstunden: 40,
      bereich: rolle === "subplaner" ? "e1" : "ALLE", qualifikationen: [], zugehoerigkeit: [{ einheitId: "e1", ab: "2020-01-01" }] }));
    await B.bestandSchreiben(laden(), RAUM, g, { durch: "Pruefung" });
    for (const [i, rolle] of ROLLEN.entries()) {
      await kontoSchreiben(laden(), ablageSchluessel(`${GEHEIM}-${rolle}`), { name: rolle, bestand: RAUM, rolle, person: `r${i}`, betrieb: 0, mandantId: RAUM,
        angelegt: "2026-01-01T00:00:00.000Z" });
    }
  }, 120000);
  afterAll(async () => { await rm(wurzel, { recursive: true, force: true }); });

  /** fetch gegen den Handler: https-Adresse des Tests wird auf den lokalen Wirt umgeschrieben. */
  const holen = async (url, opt = {}) => {
    const u = new URL(url);
    if (u.pathname === "/gesund") return new Response("{}", { status: 200 });
    nr += 1;
    const kopf = { ...(opt.headers || {}), host: WIRT, origin: `http://${WIRT}`, "x-forwarded-for": `10.17.${Math.floor(nr / 250)}.${nr % 250}` };
    return daten(new Request(`http://${WIRT}${u.pathname}`, { method: opt.method || "GET", headers: kopf, ...(opt.body ? { body: opt.body } : {}) }), {});
  };
  const gespeichert = async () => (await B.bestandLesen(laden(), RAUM)).bestand.mandanten[0];

  it("erster Lauf: alle fünf Schritte geschrieben, Exit 0; der Server hat Personen, Plan, Vorgaben, Abwesenheiten, Dienstarten; Planmonat nicht freigegeben", async () => {
    const r = await lauf({ env: schreiben(), modus: "schreiben", holen, warten: keinWarten });
    expect(r.code, ausgabe(r)).toBe(0);
    expect(r.schreibaufrufe).toBe(SCHRITTE.length);
    const m = await gespeichert();
    expect(m.personen.filter((p) => p.id.startsWith(ID_PRAEFIX))).toHaveLength(12);
    expect(m.einheiten.map((e) => e.id)).toContain("ze2e-e2");
    expect(m.abwesenheiten).toHaveLength(4);
    expect(Object.keys(m.abweichungen).filter((k) => k.startsWith(ID_PRAEFIX)).length).toBeGreaterThan(60);
    expect(m.vorgaben.map((v) => v.id)).toEqual(["ze2e-nacht-betrieb", "ze2e-nacht-klein"]);
    expect(m.vorgaben.every((v) => v.status === "aktiv" && v.aktiviertAm)).toBe(true);
    expect(m.dienstarten.find((d) => d.id === "RB").form).toBe("ruf");
    expect(m.dienstarten.find((d) => d.id === "F").mindest.mo_do).toBe(2);
    expect(m.freigaben || {}).toEqual({});
    expect(JSON.stringify(m.einstellungen || {})).not.toMatch(/kiSteuerung/);
    const reife = planungsreife(m, { von: "2026-12-01", bis: "2026-12-31", heute: BEZUG });
    expect(reife.bereit, JSON.stringify(reife.punkte.filter((p) => p.status === "fehlt"))).toBe(true);
  }, 120000);
  it("zweiter Lauf gegen den echten Handler: kein Schreibzugriff, Stand unverändert; --pruefen ebenso", async () => {
    const vorher = JSON.stringify(await gespeichert());
    const r = await lauf({ env: schreiben(), modus: "schreiben", holen, warten: keinWarten });
    expect(r.code, ausgabe(r)).toBe(0);
    expect(r.schreibaufrufe).toBe(0);
    const p = await lauf({ env: echt({ E2E_BEZUGSDATUM: BEZUG }), modus: "pruefen", holen, warten: keinWarten });
    expect(p.code, ausgabe(p)).toBe(0);
    expect(p.schreibaufrufe).toBe(0);
    expect(JSON.stringify(await gespeichert())).toBe(vorher);
  }, 120000);
});

/* Proxy-Zugangsbeschränkung der Live-QA (docs/CADDY-UND-XFF.md Abschnitt 8): mit CENTRIC_APP_ZUGANG trägt JEDE Anfrage an die Basis den
   Kopf x-centric-zugang (auch Vorabprüfung und Abmelden); ohne die Variable keine; falsche Form: Exit 2 ohne Anfrage und ohne Wert. */
describe("Proxy-Zugang (CENTRIC_APP_ZUGANG)", () => {
  const ZUGANG = "ab".repeat(32);
  it("jede Anfrage trägt den Kopf, die Ausgabe nie den Wert; Authorization bleibt daneben erhalten", async () => {
    const s = fakeServer();
    const r = await lauf({ env: schreiben({ CENTRIC_APP_ZUGANG: ZUGANG }), modus: "schreiben", holen: s.holen, warten: keinWarten });
    expect(r.code, ausgabe(r)).toBe(0);
    expect(s.aufrufe.length).toBeGreaterThan(10);
    expect(s.aufrufe.every((a) => a.opt.headers && a.opt.headers["x-centric-zugang"] === ZUGANG)).toBe(true);
    expect(s.aufrufe.filter((a) => String(a.opt.headers.authorization || "").startsWith("Bearer ")).length).toBeGreaterThan(5);
    expect(s.aufrufe.every((a) => a.opt.redirect === "error")).toBe(true);
    expect(ausgabe(r)).not.toContain(ZUGANG);
  }, 60000);
  it("ohne die Variable: kein Zugangskopf (Verhalten unverändert)", async () => {
    const s = fakeServer();
    await lauf({ env: echt({ E2E_BEZUGSDATUM: BEZUG }), modus: "pruefen", holen: s.holen, warten: keinWarten });
    expect(s.aufrufe.length).toBeGreaterThan(0);
    expect(s.aufrufe.some((a) => a.opt.headers && "x-centric-zugang" in a.opt.headers)).toBe(false);
  });
  it("falsche Form (zu kurz, Großbuchstaben, kein Hex): Exit 2, keine Anfrage, Meldung ohne Wert", async () => {
    for (const w of ["ab".repeat(31), "AB".repeat(32), "zz".repeat(32), ZUGANG + "0"]) {
      const s = fakeServer();
      const r = await lauf({ env: schreiben({ CENTRIC_APP_ZUGANG: w }), modus: "schreiben", holen: s.holen, warten: keinWarten });
      expect(r.code, w.length + ":" + ausgabe(r)).toBe(2);
      expect(s.aufrufe).toHaveLength(0);
      expect(ausgabe(r)).not.toContain(w);
      expect(ausgabe(r)).toMatch(/CENTRIC_APP_ZUGANG/);
    }
  });
  it("Fehler des Netzes mit dem Wert im Text: maskiert", async () => {
    const s = fakeServer({ wirf: (url, opt) => { if (new URL(url).pathname === "/api/bestand") throw new Error(`kaputt ${opt.headers["x-centric-zugang"]}`); } });
    const r = await lauf({ env: schreiben({ CENTRIC_APP_ZUGANG: ZUGANG }), modus: "schreiben", holen: s.holen, warten: keinWarten });
    expect(r.code).toBe(1);
    expect(ausgabe(r)).not.toContain(ZUGANG);
  });
});
