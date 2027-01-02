/* ==========================================================================
   BETREIBERANSICHTEN UNTER STÖRUNGEN (12.12.2026)

   Verlorene Antwort, 401/403/409/500, 2xx ohne Inhalt, Doppelklick: kein
   falscher Erfolg, kein roher Browsertext, bei offenem Ausgang steht „offen“
   da, und „Abbrechen“ ändert nichts. Ohne DOM: fetch ist ersetzt; die
   Ansichten werden serverseitig gerendert, useState nimmt Vorgaben an.
   ========================================================================== */
import { describe, it, expect, vi, afterEach } from "vitest";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";

const spur = vi.hoisted(() => ({ /** @type {any[]} */ vorgaben: [], nr: 0, /** @type {any[]} */ gesetzt: [],
  /** @type {any[]} */ knoepfe: [], /** @type {Record<string, Function>} */ sp: {} }));
vi.mock("react", async (importOriginal) => {
  /** @type {any} */
  const o = await importOriginal();
  const useState = (init) => {
    const i = spur.nr++;
    const [w, setze] = o.useState(i in spur.vorgaben ? spur.vorgaben[i] : init);
    return [w, (x) => { spur.gesetzt.push([i, x]); return setze(x); }];
  };
  return { ...o, useState, default: { ...o, useState } };
});
vi.mock("../src/ui/bausteine.jsx", async (importOriginal) => {
  /** @type {any} */
  const o = await importOriginal();
  return { ...o, Btn: (p) => { spur.knoepfe.push(p); return o.Btn(p); } };
});
vi.mock("../src/speicher.js", async (importOriginal) => {
  /** @type {any} */
  const o = await importOriginal();
  const m = { ...o };
  for (const n of ["raumLoeschen", "raumLoeschVorschau", "lage", "zugangSperren", "demosStreng", "zugaengeUebersicht", "tarifwechsel"])
    m[n] = (...a) => (spur.sp[n] || o[n])(...a);
  return m;
});

const SP = await import("../src/speicher.js");
const U = await import("../src/sicherungen-ui.js");
const { aktionenBetreiber } = await import("../src/app/aktionen/betreiber.js");

const antwort = (status, rumpf) => vi.stubGlobal("fetch", vi.fn(async () =>
  new Response(rumpf === undefined ? "" : JSON.stringify(rumpf), { status })));
const verloren = () => vi.stubGlobal("fetch", vi.fn(async () => { throw new TypeError("Failed to fetch"); }));
const fehlerVon = async (p) => { try { await p; } catch (e) { return e; } throw new Error("kein Fehler — falscher Erfolg"); };
const zeichnen = (C, props, vorgaben = []) => {
  spur.vorgaben = vorgaben; spur.nr = 0; spur.knoepfe = []; spur.gesetzt = [];
  return renderToStaticMarkup(h(C, props));
};
const textVon = (p) => [].concat(p.children).filter((x) => typeof x === "string").join("");

afterEach(() => { vi.unstubAllGlobals(); spur.sp = {}; spur.vorgaben = []; });

const WEGE = {
  "Raum löschen": () => SP.raumLoeschen("r-abc"),
  "Zugänge erzeugen": () => SP.zugaengeErzeugen("r-abc", [{ rolle: "leitung" }], "123456"),
  "Zugang sperren": () => SP.zugangSperren({ kennung: "0123abcd" }),
  "Betrieb anlegen": () => SP.bestandAnlegen(null, {}, undefined, { neu: true }),
  "Tarifwechsel": () => SP.tarifwechsel({}),
};

describe("Betreiberwege: Ausgang offen statt Erfolg oder rohem Fehler", () => {
  for (const [name, weg] of Object.entries(WEGE)) {
    it(`${name}: verlorene Antwort, 2xx ohne Inhalt, 500 und 502 ohne Erklärung`, async () => {
      for (const stoere of [verloren, () => antwort(200), () => antwort(200, {}), () => antwort(500, { fehler: "intern" }),
        () => antwort(502)]) {
        stoere();
        const e = await fehlerVon(weg());
        expect(e.offen).toBe(true);
        expect(e.message).toMatch(/offen/);
        expect(e.message).not.toMatch(/fetch|JSON|undefined/i);
      }
    });
    it(`${name}: 401, 403 und 409 sind Absagen mit Satz`, async () => {
      antwort(401, {});
      expect((await fehlerVon(weg())).message).toMatch(/Sitzung ist beendet/);
      for (const status of [403, 409]) {
        antwort(status, { fehler: "Kurz.", text: "Der erklärende Satz." });
        const e = await fehlerVon(weg());
        expect([e.message, e.status, e.offen]).toEqual(["Der erklärende Satz.", status, false]);
      }
    });
  }
  it("Erfolg mit passendem Inhalt bleibt Erfolg", async () => {
    antwort(200, { ok: true, geloescht: 3 });
    expect((await SP.raumLoeschen("r-abc")).geloescht).toBe(3);
    antwort(200, { ok: true, zugaenge: [{ rolle: "leitung", code: "A" }] });
    expect(await SP.zugaengeErzeugen("r-abc", [{ rolle: "leitung" }])).toHaveLength(1);
    antwort(200, { ok: true, bestand: "r-neu" });
    expect((await SP.bestandAnlegen(null, {}, undefined, { neu: true })).bestand).toBe("r-neu");
  });
});

describe("Listen und Sicherungen: leere Antwort ist kein Ergebnis", () => {
  it("Sicherungen, Zugangsübersicht, Demozugänge", async () => {
    for (const weg of [() => SP.sicherungen(), () => SP.zugaengeUebersicht(), () => SP.demosStreng()]) {
      antwort(200); await fehlerVon(weg());
      antwort(200, {}); await fehlerVon(weg());
    }
    verloren(); expect((await fehlerVon(SP.demosStreng())).message).toMatch(/ließen sich nicht laden/);
  });
  it("Vollausgabe: ohne Inhalt keine Datei; Schlüssel anlegen und widerrufen: kein stiller Erfolg", async () => {
    for (const weg of [() => SP.vollausgabe(), () => SP.schluesselAnlegen(90), () => SP.schluesselWiderrufen("0123abcd")]) {
      antwort(200); await fehlerVon(weg());
      antwort(200, {}); await fehlerVon(weg());
    }
    verloren(); expect((await fehlerVon(SP.schluesselAnlegen(90))).message).toMatch(/offen/);
  });
  it("Zurückspielen: 200 ohne Inhalt ist nicht „Zurückgespielt“", () => {
    for (const daten of [null, {}]) {
      const m = U.ergebnisMeldung({ status: 200, daten });
      expect([m.ok, m.titel]).toEqual([false, "Ergebnis unklar"]);
    }
    expect(U.ergebnisMeldung({ status: 200, daten: { ok: true } }).ok).toBe(true);
  });
});

function aktionen(extra = {}) {
  let s = { mandanten: [{ id: "m1", name: "Nord", raum: "r-abc", status: "aktiv" }], protokoll: [] };
  const meldungen = [];
  const k = { db: s, ym: "2026-12", melde: (t) => meldungen.push(t), setAusgabe() {}, setDetail() {},
    bLog: (x) => x, upd: (f) => { s = f(s); }, ...extra };
  return { akt: aktionenBetreiber(k), meldungen, stand: () => s };
}

describe("Aktionen der Konsole", () => {
  it("„Abbrechen“ bei Kündigung/Testende ändert den Status nicht", () => {
    vi.stubGlobal("window", { prompt: () => null });
    const a = aktionen();
    a.akt.setzeStatus("m1", "gekuendigt");
    a.akt.setzeStatus("m1", "test");
    expect(a.stand().mandanten[0].status).toBe("aktiv");
    expect(a.meldungen).toEqual([]);
  });
  const VORSCHAU = { raum: "r-abc", art: "kunde", grund: "Nicht gekennzeichnet.", betriebe: [{ name: "Nord", status: "aktiv", personen: 3 }],
    umfang: { personen: 3 }, nichtLesbar: 0, stand: "s1", bestaetigung: "KUNDENRAUM r-abc" };
  const warte = () => new Promise((r) => setTimeout(r, 0));
  it("Doppelklick beim Löschen sendet nur einmal; offener Ausgang lässt den Betrieb stehen", async () => {
    const frage = vi.fn(() => "KUNDENRAUM r-abc");
    vi.stubGlobal("window", { prompt: frage });
    let ab;
    const raum = vi.fn(() => new Promise((_, nein) => { ab = nein; }));
    spur.sp.raumLoeschVorschau = async () => VORSCHAU;
    spur.sp.raumLoeschen = raum;
    const a = aktionen();
    a.akt.loescheMandant("m1"); a.akt.loescheMandant("m1");
    await warte();
    expect(raum.mock.calls).toEqual([["r-abc", "KUNDENRAUM r-abc", "s1"]]);
    expect(frage.mock.calls[0][0]).toMatch(/^ACHTUNG: ECHTER KUNDENRAUM — „Nord“[\s\S]*Zur Bestätigung eingeben: KUNDENRAUM r-abc$/);
    ab(Object.assign(new Error("Ausgang offen."), { offen: true }));
    await warte();
    expect(a.meldungen.at(-1)).toBe("Ausgang offen.");
    expect(a.stand().mandanten).toHaveLength(1);
    a.akt.loescheMandant("m1");
    await warte();
    expect(raum).toHaveBeenCalledTimes(2);
    ab(Object.assign(new Error("intern"), { status: 500, offen: false }));
    await warte();
    expect(a.meldungen.at(-1)).toMatch(/^Löschung unvollständig/);
  });
  it("Löschen: falsche Eingabe, gescheiterte Vorschau und veralteter Stand löschen nichts und sagen es", async () => {
    const raum = vi.fn(async () => { throw Object.assign(new Error("Der Datenraum hat sich geändert."), { status: 409, offen: false }); });
    spur.sp.raumLoeschen = raum;
    spur.sp.raumLoeschVorschau = async () => VORSCHAU;
    vi.stubGlobal("window", { prompt: () => "r-abc" });          // der Raumname allein genügt bei einem Kundenraum nicht
    const a = aktionen();
    a.akt.loescheMandant("m1"); await warte();
    expect([raum.mock.calls.length, a.meldungen.at(-1)]).toEqual([0, "Löschung abgebrochen."]);
    spur.sp.raumLoeschVorschau = async () => { throw Object.assign(new Error("Die Vorschau ließ sich nicht laden."), { status: 0, offen: true }); };
    a.akt.loescheMandant("m1"); await warte();
    expect([raum.mock.calls.length, a.meldungen.at(-1)]).toEqual([0, "Die Vorschau ließ sich nicht laden."]);
    spur.sp.raumLoeschVorschau = async () => VORSCHAU;
    vi.stubGlobal("window", { prompt: () => "KUNDENRAUM r-abc" });
    a.akt.loescheMandant("m1"); await warte();
    expect(a.meldungen.at(-1)).toBe("Der Datenraum hat sich geändert.");
    expect(a.stand().mandanten).toHaveLength(1);
  });
  it("Tarifwechsel erfasst, Nachladen scheitert: kein Fehlschlag gemeldet", async () => {
    spur.sp.tarifwechsel = async () => ({ ok: true, tarif: "pro", ab: "2027-01" });
    const a = aktionen({ serverstandNachladen: async () => { throw new Error("Netz"); } });
    await a.akt.tarifWechseln("m1", {});
    expect(a.meldungen.at(-1)).toMatch(/ab 2027-01 erfasst.*neu laden/);
  });
});

describe("Ansichten", () => {
  it("Demozugänge: Ladefehler zeigt nicht „keine“", async () => {
    const { Demozugaenge } = await import("../src/ansichten/demozugaenge.jsx");
    const html = zeichnen(Demozugaenge, {}, [[], "Ladefehler A", null, null, { zugaenge: [] }, "Ladefehler B"]);
    expect(html).toContain("Ladefehler A");
    expect(html).not.toMatch(/Keine Demozugänge|Keine Konten/);
  });
  it("Demozugänge: nach gescheiterter Sperre wird neu geladen, der Fehler bleibt stehen", async () => {
    const { Demozugaenge } = await import("../src/ansichten/demozugaenge.jsx");
    vi.stubGlobal("window", { confirm: () => true });
    spur.sp.zugangSperren = async () => { throw new Error("Ausgang offen."); };
    spur.sp.demosStreng = vi.fn(async () => []);
    spur.sp.zugaengeUebersicht = async () => ({ zugaenge: [] });
    zeichnen(Demozugaenge, {}, [[], null, null, null, { zugaenge: [{ kennung: "0123abcd", rolle: "leitung" }] }, null]);
    await spur.knoepfe.find((p) => textVon(p) === "Sperren").onClick();
    expect(spur.sp.demosStreng).toHaveBeenCalled();
    expect(spur.gesetzt.filter(([i]) => i === 1).at(-1)[1]).toBe("Ausgang offen.");
  });
  it("Selbststarts: nach gescheiterter Löschung wird die Liste neu geholt, der Fehler bleibt stehen", async () => {
    const { Selbststarts } = await import("../src/ansichten/selbststarts.jsx");
    vi.stubGlobal("window", { prompt: () => "r-abc" });
    spur.sp.raumLoeschVorschau = async () => ({ raum: "r-abc", art: "test", grund: "", betriebe: [], umfang: {}, nichtLesbar: 0,
      stand: "s1", bestaetigung: "r-abc" });
    spur.sp.raumLoeschen = async () => { throw new Error("Ausgang offen."); };
    spur.sp.lage = vi.fn(async () => ({ selbststarts: [] }));
    const stand = { selbststarts: [{ raum: "r-abc", name: "Test", angelegt: "2026-12-01", laeuftAb: "2026-12-31" }] };
    zeichnen(Selbststarts, {}, [stand, false, null]);
    await spur.knoepfe.find((p) => textVon(p) === "Datenraum löschen").onClick();
    expect(spur.sp.lage).toHaveBeenCalled();
    expect(spur.gesetzt.filter(([i]) => i === 2).at(-1)[1]).toBe("Ausgang offen.");
  });
  it("Betrieb anlegen: während des Sendens ist „Abbrechen“ gesperrt (Codes erscheinen nur einmal)", async () => {
    const { MandantNeuAnlegen } = await import("../src/ansichten/mandantneuanlegen.jsx");
    zeichnen(MandantNeuAnlegen, { db: {}, akt: {}, onFertig() {} }, ["Nord", "sicherheit", "", "", [], true]);
    expect(spur.knoepfe.find((p) => textVon(p) === "Abbrechen").disabled).toBe(true);
  });
});
