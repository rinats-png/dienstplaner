/* Bedienelemente ohne Wirkung oder mit falscher Erfolgsmeldung (12.12.2026):
   Kalender-Abo, Verfügbarkeit teilen, verworfene Zahleneingaben. */
import { describe, it, expect, vi, afterEach } from "vitest";
import { createElement as h, isValidElement } from "react";
import { aktionenPlanung } from "../src/app/aktionen/planung.js";
import { aktionenBranchen } from "../src/app/aktionen/branchen.js";
import { aktionenZeiterfassung } from "../src/app/aktionen/zeiterfassung.js";
import { KalenderAbo } from "../src/komponenten/kalender-abo.jsx";
import { renderToStaticMarkup } from "react-dom/server";
import { BetreiberMandanten } from "../src/ansichten/betreibermandanten.jsx";
import { bestandFuerRolle, zusammenfuehren } from "../server/lib/rechte.mjs";

const person = { id: "p1", kalenderVerweis: "https://x/kalender/feed/g.ics", kalenderGeheim: "g" };
function kontext(extra = {}) {
  const meldungen = [];
  let m = { id: "m1", personen: [person], dienstarten: [], abwesenheiten: [], abweichungen: {} };
  const k = {
    melde: (t) => meldungen.push(t),
    mUpd: (fn) => { m = fn(m); },
    ref: { current: { session: { mandantId: "m1", personId: "p1" }, mandanten: [m] } },
    sitz: { person },
    setAusgabe: vi.fn(),
    ...extra,
  };
  return { k, meldungen, stand: () => m };
}
const antwort = (ok, daten) => Promise.resolve({ ok, status: ok ? 200 : 503, json: () => Promise.resolve(daten) });

afterEach(() => vi.unstubAllGlobals());

describe("Kalender-Abo: keine Erfolgsmeldung nach einem Fehlschlag", () => {
  it("Entfernen ohne Bestätigung des Servers: Meldung, Verweis bleibt, Ergebnis false", async () => {
    vi.stubGlobal("fetch", () => antwort(false, { fehler: "Gerade nicht verfügbar." }));
    const t = kontext();
    expect(await aktionenPlanung(t.k).kalenderLoeschen()).toBe(false);
    expect(t.meldungen[0]).toMatch(/noch nicht abgeschaltet/);
    expect(t.stand().personen[0].kalenderVerweis).toBe(person.kalenderVerweis);
  });

  it("Entfernen mit Bestätigung: Verweis weg, Ergebnis true", async () => {
    vi.stubGlobal("fetch", () => antwort(true, { ok: true }));
    const t = kontext();
    expect(await aktionenPlanung(t.k).kalenderLoeschen()).toBe(true);
    expect(t.stand().personen[0].kalenderVerweis).toBe(null);
  });

  it("Entfernen bei HTTP 200 ohne ok: true oder bei kaputtem JSON: Verweis und Geheimnis bleiben, Ergebnis false", async () => {
    for (const resp of [
      antwort(true, { ok: false }),
      Promise.resolve({ ok: true, status: 200, json: () => Promise.reject(new SyntaxError("bad json")) }),
    ]) {
      vi.stubGlobal("fetch", () => resp);
      const t = kontext();
      expect(await aktionenPlanung(t.k).kalenderLoeschen()).toBe(false);
      expect(t.meldungen[0]).toMatch(/noch nicht abgeschaltet/);
      expect(t.stand().personen[0].kalenderVerweis).toBe(person.kalenderVerweis);
      expect(t.stand().personen[0].kalenderGeheim).toBe(person.kalenderGeheim);
    }
  });

  it("Entfernen bei HTTP 503 mit Servertext: zeigt Text, hält Verweis und Geheimnis, Ergebnis false", async () => {
    vi.stubGlobal("fetch", () => antwort(false, {
      ok: false,
      fehler: "Der Widerruf konnte nicht gespeichert werden.",
      text: "Der Kalender-Verweis könnte weiter gültig sein. Bitte versuche es gleich noch einmal.",
    }));
    const t = kontext();
    expect(await aktionenPlanung(t.k).kalenderLoeschen()).toBe(false);
    expect(t.meldungen[0]).toMatch(/noch nicht abgeschaltet/);
    expect(t.meldungen[0]).toContain("Der Kalender-Verweis könnte weiter gültig sein.");
    expect(t.stand().personen[0].kalenderVerweis).toBe(person.kalenderVerweis);
    expect(t.stand().personen[0].kalenderGeheim).toBe(person.kalenderGeheim);
  });

  it("Einrichten abgewiesen: Begründung des Servers, Ergebnis false", async () => {
    vi.stubGlobal("fetch", () => antwort(false, { fehler: "Kein Kalender für diese Anmeldung." }));
    const t = kontext();
    expect(await aktionenPlanung(t.k).kalenderEinrichten()).toBe(false);
    expect(t.meldungen).toEqual(["Kein Kalender für diese Anmeldung."]);
  });

  it("Einrichten bei HTTP 200 ohne ok: true, ohne verweis/geheim oder bei 503 mit text: Ergebnis false, alter Verweis bleibt", async () => {
    const faelle = [
      [antwort(true, { ok: false, verweis: "https://x/n.ics", geheim: "n" }), "Der Kalender konnte nicht eingerichtet werden."],
      [antwort(true, { ok: true, verweis: "https://x/n.ics" }), "Der Kalender konnte nicht eingerichtet werden."],
      [antwort(false, { ok: false, fehler: "Der Widerruf konnte nicht gespeichert werden.", text: "Bitte gleich noch einmal versuchen." }),
        "Bitte gleich noch einmal versuchen."],
    ];
    for (const [resp, erwartung] of faelle) {
      vi.stubGlobal("fetch", () => resp);
      const t = kontext();
      expect(await aktionenPlanung(t.k).kalenderEinrichten()).toBe(false);
      expect(t.meldungen).toEqual([erwartung]);
      expect(t.stand().personen[0].kalenderVerweis).toBe(person.kalenderVerweis);
      expect(t.stand().personen[0].kalenderGeheim).toBe(person.kalenderGeheim);
    }
  });

  it("das Abo-Blatt meldet bei false keinen Erfolg", async () => {
    const meldungen = [];
    const akt = { kalenderEinrichten: async () => false, kalenderLoeschen: async () => false, exportICS() {} };
    const klicks = {};
    const lauf = (x) => {
      if (Array.isArray(x)) return x.forEach(lauf);
      if (!isValidElement(x)) return;
      if (typeof x.props.onClick === "function") klicks[String(x.props.children)] = x.props.onClick;
      lauf(x.props.children);
    };
    lauf(KalenderAbo({ p: person, akt, melde: (t) => meldungen.push(t) }));
    await klicks["Neu erzeugen"]();
    await klicks["Entfernen"]();
    lauf(KalenderAbo({ p: { id: "p1" }, akt, melde: (t) => meldungen.push(t) }));
    await klicks["Einrichten"]();
    expect(meldungen).toEqual([]);
  });
});

describe("Verfügbarkeit teilen", () => {
  it("meldet den Erfolg erst nach dem Kopieren", async () => {
    vi.stubGlobal("navigator", { clipboard: { writeText: () => Promise.resolve() } });
    const t = kontext();
    await aktionenPlanung(t.k).verfuegbarkeitTeilen(14);
    expect(t.meldungen).toEqual(["Übersicht in die Zwischenablage kopiert."]);
  });

  it("ohne Zwischenablage: Text im Fenster statt Erfolgsmeldung", async () => {
    vi.stubGlobal("navigator", { clipboard: { writeText: () => Promise.reject(new Error("nein")) } });
    const t = kontext();
    await aktionenPlanung(t.k).verfuegbarkeitTeilen(14);
    expect(t.meldungen[0]).toMatch(/Kopieren nicht möglich/);
    expect(t.k.setAusgabe).toHaveBeenCalledWith(expect.objectContaining({ titel: "Verfügbarkeit",
      inhalt: expect.stringContaining("Wann ich Zeit habe") }));
  });
});

describe("Negative Zahlen werden nicht stumm verworfen", () => {
  it.each([
    ["Belegung", (k) => aktionenBranchen(k).setzeBelegung("e1", "2026-12-14", "tag", "-3")],
    ["Therapieminuten", (k) => aktionenBranchen(k).setzeTherapie("e1", "2026-12-14", "patienten", "-1")],
    ["Lenkzeit", (k) => aktionenZeiterfassung(k).setzeFahrzeit("p1", "2026-12-14", "lenkzeit", "-5")],
  ])("%s", (_, aufruf) => {
    const t = kontext();
    const vorher = t.stand();
    aufruf(t.k);
    expect(t.meldungen).toEqual(["Nicht gespeichert: Bitte eine Zahl ab 0 eingeben."]);
    expect(t.stand()).toBe(vorher);
  });
});

/* „Neuer Mandant“ (eigener Datenraum): Der Vermerk übersteht Speichern und Neuladen und steht in der Liste „Mandanten“. */
const EINTRAG = { id: "m9", name: "Nordwacht Probe", branche: "sicherheit", raum: "r-probe1234",
  angelegt: "2026-12-12T14:00:00.000Z", zugaenge: 4 };
const SITZUNG = { rolle: "betreiber" };
const liste = (db) => renderToStaticMarkup(h(BetreiberMandanten, { db, akt: {}, oeffne: () => {} }));

describe("Vermerk zu „Neuer Mandant“", () => {
  it("bleibt nach Speichern und Neuladen erhalten und wird angezeigt", () => {
    const gespeichert = { version: 5, stand: 1, mandanten: [], tarife: [], rechnungen: [], protokoll: [] };
    let db = JSON.parse(JSON.stringify(bestandFuerRolle(gespeichert, SITZUNG)));
    aktionenPlanung({ upd: (fn) => { db = fn(db); } }).mandantVermerken(EINTRAG);
    const neu = zusammenfuehren(gespeichert, JSON.parse(JSON.stringify(db)), SITZUNG);
    const geladen = JSON.parse(JSON.stringify(bestandFuerRolle(neu, SITZUNG)));
    const html = liste(geladen);
    expect(html).toContain("Nordwacht Probe");
    expect(html).toContain("r-probe1234");
  });

  it("ohne Vermerk erscheint kein zusätzlicher Abschnitt", () => {
    expect(liste({ mandanten: [], tarife: [], protokoll: [{ id: "l1", text: "Sonstiges" }] }))
      .not.toContain("eigenen Datenräumen");
  });

  it("stempelt den Protokollvermerk nach Europe/Berlin (Jahreswechsel)", () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    try {
      let db = { protokoll: [] };
      vi.setSystemTime(new Date("2026-12-31T22:59:59.000Z"));
      aktionenPlanung({ upd: (fn) => { db = fn(db); } }).mandantVermerken(EINTRAG);
      expect(db.protokoll[0].zeit).toContain("31.12.2026");

      vi.setSystemTime(new Date("2026-12-31T23:00:00.000Z"));
      aktionenPlanung({ upd: (fn) => { db = fn(db); } }).mandantVermerken(EINTRAG);
      expect(db.protokoll[0].zeit).toContain("1.1.2027");
    } finally {
      vi.useRealTimers();
    }
  });
});
