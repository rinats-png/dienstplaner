/* ==========================================================================
   P18-10 b — Entwurfsansicht am Client (ENTSCHEIDUNG-ABSCHLUSS-2026-12-03 §4)

   Reine Bibliothek src/lib/entwurfsansicht.js und die Komponente src/komponenten/entwurfsansicht.jsx
   (seit 17399e55, W3, im Monatsplan eingehängt; Nachtrag W41 2026-12-04: Kopf nachgeführt, Prüfungen unverändert):
   - Differenzliste: je künftige Entwurfszelle des Monats Person, Tag, veröffentlicht → Entwurf, Herkunft, Konflikt
     (Konfliktmodell 2.5 wie der Server: veröffentlicht ≠ Basis und Entwurf ≠ veröffentlicht).
   - Verwerfen (eine, mehrere, alle Zellen): POST /api/plan-entwurf mit wert null.
   - Konflikt je Zelle lösen: „meins“ schreibt den Entwurfswert neu auf die heutige Basis (folge, wenn der Entwurf die
     Abweichung entfernt), „veröffentlicht“ verwirft die Zelle.
   - Veröffentlichen in zwei Schritten: Prüfmodus (ohne bestaetigt: Änderungen, Konflikte, Befunde, Stammdaten), dann
     mit bestaetigt; verlangt der Server Bestätigungen (bestaetigung-noetig), gehen sie mit dem zweiten Versuch.
   - Dunkel: ohne ENTWURFSMODELL_AN genau true oder ohne Marke des Betriebs nichts.
   Alles synthetisch.
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll, beforeEach, vi } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";

const SPM = { planEntwurfSenden: vi.fn(), planVeroeffentlichenSenden: vi.fn() };
vi.mock("../src/speicher.js", async (original) => ({ ...(await original()),
  planEntwurfSenden: (...a) => SPM.planEntwurfSenden(...a), planVeroeffentlichenSenden: (...a) => SPM.planVeroeffentlichenSenden(...a) }));

const WURZEL = path.join(import.meta.dirname, "..");
const YM = "2099-05";
const JETZT = new Date("2099-05-10T10:00:00Z");
const HASH = "a".repeat(64);
let A;
beforeAll(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(JETZT);
  A = await import("../src/lib/entwurfsansicht.js");
});
afterAll(() => { vi.useRealTimers(); });
beforeEach(() => { SPM.planEntwurfSenden.mockReset(); SPM.planVeroeffentlichenSenden.mockReset(); });

const person = (id, rolle = "mitarbeiter") => ({ id, vorname: `V${id}`, nachname: `N${id}`, rolle, bereich: "e1",
  eintritt: "2020-01-01", zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }] });
const zelle = (wert, basis, herkunft = "mensch") => ({ wert, basis, herkunft, am: "2099-05-01T08:00:00Z", von: "p1" });
/* Folge F F S frei ab 2099-05-01: 12. frei, 13. F, 14. F, 15. S, 9. F. Veröffentlicht: b1 am 14. S (Abweichung). */
function betrieb(zellen = {}, extra = {}) {
  return { id: "m1", name: "Haus", einheiten: [{ id: "e1", name: "WB" }],
    dienstarten: [{ id: "F", name: "Früh", start: "06:00", ende: "14:00" }, { id: "S", name: "Spät", start: "14:00", ende: "22:00" }],
    zyklus: { tage: ["F", "F", "S", "-"] }, anker: "2099-05-01",
    personen: [person("a1"), person("b1"), person("p1", "planer")],
    abweichungen: { "b1|2099-05-14": "S" }, abwesenheiten: [], bestaetigungen: [],
    freigaben: { [YM]: { stand: 3, zeit: "2099-05-01T08:00:00.000Z", durch: null } },
    einstellungen: { entwurfsmodell: { aktiv: true, am: "2099-04-01T08:00:00Z", von: "l1" } },
    entwurfAbweichungen: zellen,
    entwuerfe: Object.keys(zellen).length ? { [YM]: { status: "offen", basisVersion: 3, entwurf: HASH, marke: "mk-1" } } : {},
    ...extra };
}
const ZELLEN = {
  "a1|2099-05-12": zelle("S", "-", "centric-vorschlag"),     // frei → Spät
  "b1|2099-05-14": zelle(null, "S"),                         // zurück zur Folge: S → F
  "a1|2099-05-13": zelle("S", "S"),                          // Konflikt: veröffentlicht ist F, Basis war S
  "b1|2099-05-09": zelle("S", "F"),                          // verfallen (vor heute)
};
function kontext(m) {
  const k = { ref: { current: { mandanten: [m], session: { mandantId: "m1" } } }, melde: vi.fn(),
    wer: () => ({ personId: "p1", name: "Vp1 Np1", rolle: "planer" }),
    sitz: { person: { id: "p1", rolle: "planer" }, rolle: "planer" },
    serverstandNachladen: vi.fn(async (spiegeln) => { k.ref.current = spiegeln(k.ref.current); }) };
  return k;
}

describe("Differenzliste", () => {
  it("Pflicht-Mutation: künftige Zellen mit veröffentlicht → Entwurf, Herkunft, Konflikt; verfallene gezählt; sortiert", () => {
    const d = A.differenzListe(betrieb(ZELLEN), YM, JETZT, true);
    expect(d.verfallen).toBe(1);
    expect(d.konflikte).toBe(1);
    expect(d.zeilen).toEqual([
      { schluessel: "a1|2099-05-12", person: "a1", name: "Va1 Na1", tag: "2099-05-12", vorher: "-", nachher: "S", herkunft: "centric-vorschlag", konflikt: false },
      { schluessel: "a1|2099-05-13", person: "a1", name: "Va1 Na1", tag: "2099-05-13", vorher: "F", nachher: "S", herkunft: "mensch", konflikt: true },
      { schluessel: "b1|2099-05-14", person: "b1", name: "Vb1 Nb1", tag: "2099-05-14", vorher: "S", nachher: "F", herkunft: "mensch", konflikt: false },
    ]);
  });
  it("eine Zelle für heute ist verfallen (wirksam wird nur, was nach heute liegt)", () => {
    expect(A.differenzListe(betrieb({ "a1|2099-05-10": zelle("S", "F") }), YM, JETZT, true)).toEqual({ zeilen: [], verfallen: 1, konflikte: 0 });
  });
  it("kein Konflikt, wenn der Entwurf schon dem veröffentlichten Wert entspricht", () => {
    const d = A.differenzListe(betrieb({ "a1|2099-05-13": zelle("F", "S") }), YM, JETZT, true);
    expect(d.zeilen[0].konflikt).toBe(false);
  });
  it("andere Monate zählen nicht; dunkel ohne Schalter oder ohne Marke", () => {
    const m = betrieb({ ...ZELLEN, "a1|2099-06-02": zelle("S", "F") });
    expect(A.differenzListe(m, YM, JETZT, true).zeilen.map((z) => z.tag)).not.toContain("2099-06-02");
    expect(A.differenzListe(m, YM, JETZT, false)).toEqual({ zeilen: [], verfallen: 0, konflikte: 0 });
    expect(A.differenzListe(betrieb(ZELLEN, { einstellungen: {} }), YM, JETZT, true).zeilen).toEqual([]);
    expect(A.entwurfAktiv(betrieb(ZELLEN), false)).toBe(false);
    expect(A.entwurfAktiv(betrieb(ZELLEN), true)).toBe(true);
  });
  it("jede Herkunft hat einen Text", () => {
    for (const h of ["mensch", "centric-vorschlag", "centric-verbessern", "wiederherstellung"]) expect(A.HERKUNFT_TEXT[h]).toEqual(expect.any(String));
  });
});

describe("Rümpfe", () => {
  it("Pflicht-Mutation: verwerfen — eine, mehrere oder alle künftigen Zellen, wert null, Basisversion und Marke", () => {
    const m = betrieb(ZELLEN);
    expect(A.verwerfenRumpf(m, YM, ["a1|2099-05-12"], JETZT)).toEqual({ ym: YM, basisVersion: 3, marke: "mk-1",
      zellen: [{ person: "a1", tag: "2099-05-12", wert: null }] });
    expect(A.verwerfenRumpf(m, YM, null, JETZT).zellen.map((z) => `${z.person}|${z.tag}`).sort())
      .toEqual(["a1|2099-05-12", "a1|2099-05-13", "b1|2099-05-14"]);
    expect(A.verwerfenRumpf(m, YM, ["b1|2099-05-09", "x1|2099-05-20"], JETZT)).toBeNull();   // verfallen bzw. unbekannt
    expect(A.verwerfenRumpf(betrieb(ZELLEN, { entwuerfe: {} }), YM, null, JETZT)).toBeNull();  // ohne Marke
  });
  it("Pflicht-Mutation: Konflikt lösen — meins schreibt den Wert neu, veröffentlicht verwirft, Folge als folge", () => {
    const m = betrieb(ZELLEN);
    expect(A.konfliktRumpf(m, YM, "a1|2099-05-13", "meins", JETZT).zellen).toEqual([{ person: "a1", tag: "2099-05-13", wert: "S" }]);
    expect(A.konfliktRumpf(m, YM, "a1|2099-05-13", "veroeffentlicht", JETZT).zellen).toEqual([{ person: "a1", tag: "2099-05-13", wert: null }]);
    expect(A.konfliktRumpf(m, YM, "b1|2099-05-14", "meins", JETZT).zellen).toEqual([{ person: "b1", tag: "2099-05-14", folge: true }]);
    expect(A.konfliktRumpf(m, YM, "a1|2099-05-13", "egal", JETZT)).toBeNull();
  });
  it("Pflicht-Mutation: veröffentlichen — Basisversion aus der Freigabe (sonst 0), Entwurf-Hash, bestaetigt nur im zweiten Schritt", () => {
    expect(A.veroeffentlichenRumpf(betrieb(ZELLEN), YM)).toEqual({ ym: YM, basisVersion: 3, entwurf: HASH });
    expect(A.veroeffentlichenRumpf(betrieb(ZELLEN), YM, { bestaetigt: true })).toEqual({ ym: YM, basisVersion: 3, entwurf: HASH, bestaetigt: true });
    expect(A.veroeffentlichenRumpf(betrieb({}, { freigaben: {} }), YM)).toEqual({ ym: YM, basisVersion: 0, entwurf: null });
  });
  it("Prüfergebnis: freigebbar nur ohne sperrenden Befund und ohne Konflikt", () => {
    const d = { ok: true, aenderungen: 3, betroffene: 2, konflikte: 0, stammdatenGeaendert: false, befunde: { sperrend: 0, warnend: 1 } };
    expect(A.pruefErgebnis(d)).toEqual({ aenderungen: 3, betroffene: 2, konflikte: 0, sperrend: 0, warnend: 1, stammdatenGeaendert: false, freigebbar: true,
      ruheUnter: 0, ruheAbs2: 0, ruheAbs2Zustaende: null });
    /* Ruhezeitunterschreitungen (12.12.2026, Abschnitt 3): vom Server gezählt, sichtbar, ändern „freigebbar“ nicht. */
    expect(A.pruefErgebnis({ ...d, ruhezeit: { unterschreitungen: 2, ausnahmenAbs2: 1 } })).toMatchObject({ ruheUnter: 2, ruheAbs2: 1, freigebbar: true });
    expect(A.pruefErgebnis({ ...d, konflikte: 1 }).freigebbar).toBe(false);
    expect(A.pruefErgebnis({ ...d, befunde: { sperrend: 1, warnend: 0 } }).freigebbar).toBe(false);
    expect(A.pruefErgebnis({}).freigebbar).toBe(false);
    expect(A.pruefErgebnis({ ok: true, aenderungen: 1, konflikte: 0 }).freigebbar).toBe(false);   // ohne Befunde: nie freigebbar
  });
});

describe("Aktionen (Server-Rufe)", () => {
  it("Pflicht-Mutation: verwerfen ruft plan-entwurf und lädt nach; nie ein Veröffentlichen", async () => {
    const k = kontext(betrieb(ZELLEN));
    SPM.planEntwurfSenden.mockResolvedValue({ status: 200, daten: { ok: true, geschrieben: true, marke: null } });
    expect(await A.entwurfVerwerfen(k, YM, ["a1|2099-05-12"])).toBe(true);
    expect(SPM.planEntwurfSenden).toHaveBeenCalledWith({ ym: YM, basisVersion: 3, marke: "mk-1", zellen: [{ person: "a1", tag: "2099-05-12", wert: null }] });
    expect(SPM.planVeroeffentlichenSenden).not.toHaveBeenCalled();
    expect(k.serverstandNachladen).toHaveBeenCalled();
  });
  it("Absage beim Verwerfen: Text, nachladen bei geändertem Entwurf, false", async () => {
    const k = kontext(betrieb(ZELLEN));
    SPM.planEntwurfSenden.mockResolvedValue({ status: 409, daten: { code: "entwurf-geaendert" } });
    expect(await A.konfliktLoesen(k, YM, "a1|2099-05-13", "meins")).toBe(false);
    expect(k.serverstandNachladen).toHaveBeenCalled();
    expect(k.melde.mock.calls[0][0]).toMatch(/geändert/);
  });
  it("Pflicht-Mutation: Prüfmodus ohne bestaetigt; Ergebnis zurück, nichts geschrieben", async () => {
    const k = kontext(betrieb(ZELLEN));
    SPM.planVeroeffentlichenSenden.mockResolvedValue({ status: 200, daten: { ok: true, aenderungen: 2, betroffene: 2, konflikte: 1,
      stammdatenGeaendert: true, befunde: { sperrend: 0, warnend: 0 } } });
    const e = await A.veroeffentlichungPruefen(k, YM);
    expect(SPM.planVeroeffentlichenSenden).toHaveBeenCalledWith({ ym: YM, basisVersion: 3, entwurf: HASH });
    expect(e).toMatchObject({ aenderungen: 2, konflikte: 1, stammdatenGeaendert: true, freigebbar: false });
  });
  it("Pflicht-Mutation: veröffentlichen mit bestaetigt; Erfolg erst nach der Antwort, mit Version, nachladen", async () => {
    const k = kontext(betrieb(ZELLEN));
    SPM.planVeroeffentlichenSenden.mockResolvedValue({ status: 200, daten: { ok: true, geschrieben: true, version: 4, aenderungen: 2, mitteilungen: 2 } });
    expect(await A.veroeffentlichen(k, YM)).toEqual({ ok: true });
    expect(SPM.planVeroeffentlichenSenden).toHaveBeenCalledWith({ ym: YM, basisVersion: 3, entwurf: HASH, bestaetigt: true });
    expect(k.melde).toHaveBeenCalledWith(expect.stringContaining("Version 4"));
    expect(k.serverstandNachladen).toHaveBeenCalled();
  });
  it("Pflicht-Mutation: bestaetigung-noetig — die Lage zurück; der zweite Versuch trägt die Bestätigungen", async () => {
    const k = kontext(betrieb(ZELLEN));
    const fachbefunde = [{ personId: "a1", datum: "2099-05-12", dienstId: "S", befunde: [{ regel: "ruhezeit", stufe: "recht", text: "Ruhezeit" }] }];
    SPM.planVeroeffentlichenSenden.mockResolvedValueOnce({ status: 409, daten: { code: "bestaetigung-noetig", fachbefunde, sammelVorschlag: [] } });
    const e = await A.veroeffentlichen(k, YM);
    expect(e).toEqual({ bestaetigen: { fachbefunde, sammelVorschlag: [] } });
    const best = A.bestaetigungenFuer(betrieb(ZELLEN), e.bestaetigen, true, false, k.wer());
    expect(best).toHaveLength(1);
    expect(best[0]).toMatchObject({ personId: "a1", datum: "2099-05-12", dienstId: "S", aktion: "veroeffentlichen", gelesen: true });
    SPM.planVeroeffentlichenSenden.mockResolvedValueOnce({ status: 200, daten: { ok: true, geschrieben: true, version: 4 } });
    expect(await A.veroeffentlichen(k, YM, best)).toEqual({ ok: true });
    expect(SPM.planVeroeffentlichenSenden.mock.calls[1][0]).toEqual({ ym: YM, basisVersion: 3, entwurf: HASH, bestaetigt: true, bestaetigungen: best });
  });
  it("Sammelbestätigung: eine je Vorschlag, Aktion veröffentlichen", () => {
    const lage = { fachbefunde: [], sammelVorschlag: [{ regel: "ruhezeit", einheitId: "e1", von: "2099-05-12", bis: "2099-05-20" }] };
    expect(A.bestaetigungenFuer(betrieb(), lage, false, true, null)).toEqual([expect.objectContaining({ art: "sammel", regel: "ruhezeit",
      einheitId: "e1", von: "2099-05-12", bis: "2099-05-20", aktion: "veroeffentlichen", gelesen: false })]);
  });
  it("Absagen beim Veröffentlichen: Text, kein Erfolg; Konflikt und sperrender Befund verständlich", async () => {
    for (const [d, muster] of [[{ code: "entwurf-konflikt", konflikte: 2 }, /2 .*Konflikt/], [{ code: "befund-sperrt", text: "Ruhezeit." }, /sperrt: Ruhezeit/],
      [{ code: "bereits-veroeffentlicht", version: 4 }, /bereits veröffentlicht/], [{ code: "veroeffentlichung-geaendert" }, /geladen/]]) {
      const k = kontext(betrieb(ZELLEN));
      SPM.planVeroeffentlichenSenden.mockResolvedValueOnce({ status: 409, daten: d });
      expect(await A.veroeffentlichen(k, YM)).toEqual({ ok: false });
      expect(k.melde.mock.calls[0][0], d.code).toMatch(muster);
    }
  });
  it("200 ohne „geschrieben“ (etwa nur geprüft) ist kein Erfolg", async () => {
    const k = kontext(betrieb(ZELLEN));
    SPM.planVeroeffentlichenSenden.mockResolvedValueOnce({ status: 200, daten: { ok: true, aenderungen: 2 } });
    expect(await A.veroeffentlichen(k, YM)).toEqual({ ok: false });
    expect(k.melde.mock.calls[0][0]).not.toMatch(/Veröffentlicht/);
  });
  it("Netzfehler: Ausgang unklar, nachladen", async () => {
    const k = kontext(betrieb(ZELLEN));
    SPM.planVeroeffentlichenSenden.mockRejectedValueOnce(new Error("netz"));
    expect(await A.veroeffentlichen(k, YM)).toEqual({ ok: false });
    expect(k.melde.mock.calls[0][0]).toMatch(/unklar/);
    expect(k.serverstandNachladen).toHaveBeenCalled();
  });
});

describe("Speicher und Komponente", () => {
  it("planVeroeffentlichenSenden: POST plan-veroeffentlichen", () => {
    const q = readFileSync(path.join(WURZEL, "src/speicher.js"), "utf8");
    expect(q).toMatch(/export async function planVeroeffentlichenSenden\(rumpf\) \{\n {2}const \{ status, daten \} = await ruf\("plan-veroeffentlichen", \{ method: "POST", body: JSON\.stringify\(rumpf\) \}\);/);
  });
  /* Nachgeführt (W3, Koordinator 2026-12-03): seit P18-10 im Monatsplan eingehängt — genau einmal, in App.jsx, nicht in der
     Navigation; dunkel bleibt die Komponente selbst (Byte-Gleichheit ohne Schalter: w3-abgleich.test.js P18-10). */
  it("die Komponente ist dunkel und genau einmal eingehängt (Monatsplan)", () => {
    const q = readFileSync(path.join(WURZEL, "src/komponenten/entwurfsansicht.jsx"), "utf8");
    expect(q).toContain("if (!entwurfAktiv(m) || !darf(sitz, \"plan.publish\")) return null;");
    expect(readFileSync(path.join(WURZEL, "src/app/navigation.js"), "utf8")).not.toContain("entwurfsansicht");
    const app = readFileSync(path.join(WURZEL, "src/App.jsx"), "utf8");
    expect(app.match(/komponenten\/entwurfsansicht\.jsx/g)).toHaveLength(1);
    expect(app.match(/<EntwurfAnsicht /g)).toHaveLength(1);
  });
});

/* Review W10 zu 8c247717: L-40 (Schritt 2 an den geprüften Stand gebunden), L-41 (ab 500 oder leer: Ausgang unklar), I-w (abgemeldet). */
describe("Review W10 L-40, L-41, I-w", () => {
  it("Pflicht-Mutation L-40: Schritt 2 sendet genau den geprüften Stand, auch wenn inzwischen ein anderer geladen ist", async () => {
    const k = kontext(betrieb(ZELLEN));
    SPM.planVeroeffentlichenSenden.mockResolvedValueOnce({ status: 200, daten: { ok: true, aenderungen: 2, betroffene: 1, konflikte: 0, befunde: { sperrend: 0, warnend: 0 } } });
    const p = await A.veroeffentlichungPruefen(k, YM);
    expect(p.stand).toEqual({ basisVersion: 3, entwurf: HASH });
    /* Inzwischen geladen: Entwurf geändert und neue Version. */
    const neu = betrieb(ZELLEN);
    neu.entwuerfe[YM] = { ...neu.entwuerfe[YM], entwurf: "b".repeat(64) };
    neu.freigaben[YM] = { ...neu.freigaben[YM], stand: 4 };
    k.ref.current = { mandanten: [neu], session: { mandantId: "m1" } };
    expect(A.pruefungGilt(p, neu, YM)).toBe(false);
    expect(A.pruefungGilt(p, betrieb(ZELLEN), YM)).toBe(true);
    const nurEntwurf = betrieb(ZELLEN);
    nurEntwurf.entwuerfe[YM] = { ...nurEntwurf.entwuerfe[YM], entwurf: "c".repeat(64) };
    expect(A.pruefungGilt(p, nurEntwurf, YM)).toBe(false);
    const nurVersion = betrieb(ZELLEN);
    nurVersion.freigaben[YM] = { ...nurVersion.freigaben[YM], stand: 5 };
    expect(A.pruefungGilt(p, nurVersion, YM)).toBe(false);
    expect(A.pruefungGilt(null, neu, YM)).toBe(false);
    expect(A.pruefungGilt({ ...p, stand: undefined }, betrieb(ZELLEN), YM)).toBe(false);
    SPM.planVeroeffentlichenSenden.mockResolvedValueOnce({ status: 409, daten: { ok: false, code: "entwurf-geaendert" } });
    await A.veroeffentlichen(k, YM, undefined, p.stand);
    expect(SPM.planVeroeffentlichenSenden.mock.calls[1][0]).toEqual({ ym: YM, basisVersion: 3, entwurf: HASH, bestaetigt: true });
  });
  it("L-40: die Komponente hält den Stand der Prüfung, sendet ihn und setzt die Prüfung bei geändertem Stand zurück", () => {
    const q = readFileSync(path.join(WURZEL, "src/komponenten/entwurfsansicht.jsx"), "utf8");
    expect(q).toContain("const gilt = pruefungGilt(pruefung, m, ym);");
    expect(q).toContain("useEffect(() => { if (pruefung && !gilt) { setPruefung(null); setLage(null); } }, [pruefung, gilt]);");
    expect(q).toContain("await veroeffentlichen(kontext, ym, best, pruefung.stand);");
    expect(q).toContain("{pruefung && gilt && (");
  });
  it("Pflicht-Mutation L-41: 504 oder 500 — Ausgang unklar, neu laden, kein Erfolg; ebenso leere Daten", async () => {
    for (const antwort of [{ status: 504, daten: {} }, { status: 500, daten: { ok: false, code: "schreiben-unklar" } }, { status: 200, daten: {} }, { status: 200 }]) {
      const k = kontext(betrieb(ZELLEN));
      SPM.planVeroeffentlichenSenden.mockResolvedValueOnce(antwort);
      expect(await A.veroeffentlichen(k, YM), JSON.stringify(antwort)).toEqual({ ok: false });
      expect(k.melde.mock.calls[0][0]).toMatch(/unklar/);
      expect(k.serverstandNachladen).toHaveBeenCalled();
    }
    const k = kontext(betrieb(ZELLEN));
    SPM.planEntwurfSenden.mockResolvedValueOnce({ status: 504, daten: {} });
    expect(await A.entwurfVerwerfen(k, YM, null)).toBe(false);
    expect(k.melde.mock.calls[0][0]).toMatch(/unklar/);
    SPM.planVeroeffentlichenSenden.mockResolvedValueOnce({ status: 502, daten: {} });
    expect(await A.veroeffentlichungPruefen(k, YM)).toBeNull();
    expect(k.serverstandNachladen).toHaveBeenCalledTimes(2);
  });
  it("Pflicht-Mutation I-w: abgemeldet eigens gemeldet — nichts geschrieben, kein „unklar“, kein Nachladen", async () => {
    const k = kontext(betrieb(ZELLEN));
    SPM.planVeroeffentlichenSenden.mockRejectedValueOnce(new Error("nicht-angemeldet"));
    expect(await A.veroeffentlichen(k, YM)).toEqual({ ok: false });
    expect(k.melde.mock.calls[0][0]).toMatch(/neu anmelden.*nichts geschrieben/);
    expect(k.melde.mock.calls[0][0]).not.toMatch(/unklar/);
    expect(k.serverstandNachladen).not.toHaveBeenCalled();
  });
});
