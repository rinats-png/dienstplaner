/* ==========================================================================
   R-04: Betriebsprotokoll im Voll-PUT nur anhängen (SCHREIBEN_VOLL)

   Prüft `protokollVollZusammen` und die Einbindung in `zusammenfuehren` für
   leitung, planer und kunde:
   - Anhängen vorn, Formprüfung (`id`, `zeit`, `text`, optional `durch`)
   - Kompatibilität mit Teil-PUT-Anhang (T-04, einschließlich 300er-Kappung)
   - Abweisung von `[]`, Ersatzliste, Löschen vorn/in der Mitte, Änderungen
   - Erhalt der End-Einträge bei 200er-Kappung älterer Oberflächen
   - Verhalten bei >300 Einträgen (Kappung erst nach Anhängen, sonst unverändert)
   - Ausnahme `loeschlauf: true`, Altbestand ohne `id`, Rückfall (`vollVorbereiten`/`logMischen`)
   ========================================================================== */
import { describe, it, expect } from "vitest";
import { zusammenfuehren, protokollVollZusammen } from "../server/lib/rechte.mjs";
import { ANHANG_GRENZEN, teileAnwenden } from "../server/lib/teilweg.mjs";
import * as T from "../src/app/teilkonflikt.js";
import * as W from "../src/app/teilweg-steuerung.js";

const kopie = (x) => JSON.parse(JSON.stringify(x));
const eintrag = (id, text = `Eintrag ${id}`, extra = {}) => ({
  id,
  zeit: "18.12.2026, 10:00:00",
  text,
  ...extra,
});

const betrieb = (protokoll, extra = {}) => ({
  id: "m1",
  name: "Haus Nord",
  personen: [
    { id: "l1", vorname: "Lena", nachname: "Leitung", rolle: "leitung", funktion: "Leitung" },
    { id: "p1", vorname: "Paul", nachname: "Plan", rolle: "planer", funktion: "Planung" },
    { id: "k1", vorname: "Kai", nachname: "Kunde", rolle: "kunde", funktion: "Kunde" },
    { id: "a1", vorname: "Ana", nachname: "Alt", rolle: "mitarbeiter", funktion: "Verkauf" },
  ],
  dienstarten: [{ id: "F", name: "Früh" }],
  abwesenheiten: [],
  abweichungen: {},
  erfassung: {},
  anfragen: [],
  ...(protokoll !== undefined ? { protokoll } : {}),
  ...extra,
});

const bestand = (protokoll, extra = {}) => ({
  version: 9,
  stand: 4,
  session: null,
  protokoll: [{ id: "bp1", zeit: "18.12.2026, 09:00:00", text: "Betreiber" }],
  mandanten: [betrieb(protokoll, extra)],
});

const sitz = (rolle) => ({
  rolle,
  mandantId: "m1",
  person: rolle === "leitung" ? "l1" : rolle === "planer" ? "p1" : "k1",
});

const putMit = (gespeichert, rolle, mutieren, optionen) => {
  const neu = kopie(gespeichert);
  mutieren(neu.mandanten[0]);
  return zusammenfuehren(gespeichert, neu, sitz(rolle), optionen);
};

describe("R-04: protokoll im Voll-PUT (SCHREIBEN_VOLL)", () => {
  it.each(["leitung", "planer", "kunde"])("Rolle %s: gültige neue Einträge werden vorn angehängt; ohne `durch` bleibt es weg", (rolle) => {
    const alt = [eintrag("l_1"), eintrag("l_0")];
    const g = bestand(alt);
    const r = putMit(g, rolle, (m) => {
      m.protokoll = [
        eintrag("l_3", "Mit Durch", { durch: "Chef", fremdesFeld: "weg" }),
        eintrag("l_2", "Ohne Durch"),
        ...m.protokoll,
      ];
    });
    expect(r.verweigert).toBeUndefined();
    expect(r.mandanten[0].protokoll).toEqual([
      { id: "l_3", zeit: "18.12.2026, 10:00:00", text: "Mit Durch", durch: "Chef" },
      { id: "l_2", zeit: "18.12.2026, 10:00:00", text: "Ohne Durch" },
      ...alt,
    ]);
  });

  it("fehlende `zeit` wird vom Server gesetzt; ungültige Form/Länge bei neuen Einträgen wird abgewiesen", () => {
    const altM = betrieb([eintrag("l_0")]);
    const ohneZeit = protokollVollZusammen(altM, { ...altM, protokoll: [{ id: "l_1", text: "Neu" }, eintrag("l_0")] }, sitz("leitung"));
    expect(ohneZeit.grund).toBeUndefined();
    expect(ohneZeit.liste[0].id).toBe("l_1");
    expect(typeof ohneZeit.liste[0].zeit).toBe("string");
    expect(ohneZeit.liste[0].zeit.length).toBeGreaterThan(0);
    expect(ohneZeit.liste[0].zeit.length).toBeLessThanOrEqual(ANHANG_GRENZEN.zeitZeichen);
    expect("durch" in ohneZeit.liste[0]).toBe(false);

    const faelle = [
      ["Text leer", { id: "l_x", zeit: "t", text: "" }],
      ["Text keine Zeichenkette", { id: "l_x", zeit: "t", text: 42 }],
      ["Text zu lang", { id: "l_x", zeit: "t", text: "x".repeat(ANHANG_GRENZEN.textZeichen + 1) }],
      ["Zeit leer", { id: "l_x", zeit: "", text: "ok" }],
      ["Zeit null", { id: "l_x", zeit: null, text: "ok" }],
      ["Zeit zu lang", { id: "l_x", zeit: "t".repeat(ANHANG_GRENZEN.zeitZeichen + 1), text: "ok" }],
      ["durch keine Zeichenkette", { id: "l_x", zeit: "t", text: "ok", durch: { name: "x" } }],
      ["durch zu lang", { id: "l_x", zeit: "t", text: "ok", durch: "d".repeat(201) }],
      ["Kennung fehlt", { zeit: "t", text: "ok" }],
    ];
    for (const [name, neu] of faelle) {
      const r = protokollVollZusammen(altM, { ...altM, protokoll: [neu, eintrag("l_0")] }, sitz("leitung"));
      expect(r.grund, name).toBeTruthy();
    }
  });

  it("fehlendes `protokoll` im Voll-PUT erhält den gespeicherten Stand unverändert", () => {
    const alt = [eintrag("l_1"), eintrag("l_0")];
    const g = bestand(alt);
    const r = putMit(g, "leitung", (m) => { delete m.protokoll; m.abweichungen["a1|2026-12-20"] = "F"; });
    expect(r.verweigert).toBeUndefined();
    expect(r.mandanten[0].protokoll).toEqual(alt);
    expect(r.mandanten[0].abweichungen["a1|2026-12-20"]).toBe("F");
  });

  it("weist leere Liste, Ersatzliste, Löschen vorn/Mitte, doppelte Kennung und falsche Form ab", () => {
    const alt = [eintrag("l_2"), eintrag("l_1"), eintrag("l_0")];
    const g = bestand(alt);
    const abweisen = [
      ["ersetzen durch []", () => []],
      ["ersetzen durch fremde Liste", () => [eintrag("l_fremd")]],
      ["vordersten Eintrag löschen", () => [alt[1], alt[2]]],
      ["mittleren Eintrag löschen", () => [alt[0], alt[2]]],
      ["doppelte Kennung", () => [eintrag("l_3"), eintrag("l_3"), ...alt]],
      ["null statt Liste", () => null],
      ["Text statt Liste", () => "falsch"],
    ];
    for (const [name, bauen] of abweisen) {
      const r = putMit(g, "leitung", (m) => { m.protokoll = bauen(); });
      expect(r.verweigert, name).toBeTruthy();
    }
  });

  it("weist Änderungen an bestehenden Einträgen ab (Text, Zeit, durch, Zusatzfeld)", () => {
    const alt = [eintrag("l_1", "Original", { durch: "Lena" }), eintrag("l_0", "Alt")];
    const g = bestand(alt);
    const varianten = [
      ["text", [{ ...alt[0], text: "Geändert" }, alt[1]]],
      ["zeit", [{ ...alt[0], zeit: "01.01.2020, 00:00:00" }, alt[1]]],
      ["durch", [{ ...alt[0], durch: "Jemand anderes" }, alt[1]]],
      ["Zusatzfeld", [{ ...alt[0], extra: true }, alt[1]]],
    ];
    for (const [name, liste] of varianten) {
      const r = putMit(g, "planer", (m) => { m.protokoll = liste; });
      expect(r.verweigert, name).toBeTruthy();
    }
  });

  it("200er-Kappung älterer Oberflächen auf 250 gespeicherte Einträge verliert keine End-Einträge", () => {
    const alt = Array.from({ length: 250 }, (_, i) => eintrag(`l_${i}`, `Alt ${i}`));
    const g = bestand(alt);
    const r = putMit(g, "leitung", (m) => {
      m.protokoll = [eintrag("l_neu", "Neu"), ...m.protokoll].slice(0, 200);
    });
    expect(r.verweigert).toBeUndefined();
    expect(r.mandanten[0].protokoll).toHaveLength(251);
    expect(r.mandanten[0].protokoll[0].id).toBe("l_neu");
    expect(r.mandanten[0].protokoll[1].id).toBe("l_0");
    expect(r.mandanten[0].protokoll[250].id).toBe("l_249");
  });

  it("Grenze 300: kappt erst nach dem Anhängen; ein unveränderter Bestand über 300 bleibt ungekürzt", () => {
    const alt300 = Array.from({ length: ANHANG_GRENZEN.behalten }, (_, i) => eintrag(`l_${i}`));
    const rAnhang = putMit(bestand(alt300), "leitung", (m) => {
      m.protokoll = [eintrag("l_neu"), ...m.protokoll];
    });
    expect(rAnhang.verweigert).toBeUndefined();
    expect(rAnhang.mandanten[0].protokoll).toHaveLength(ANHANG_GRENZEN.behalten);
    expect(rAnhang.mandanten[0].protokoll[0].id).toBe("l_neu");
    expect(rAnhang.mandanten[0].protokoll[ANHANG_GRENZEN.behalten - 1].id).toBe(`l_${ANHANG_GRENZEN.behalten - 2}`);

    const alt320 = Array.from({ length: ANHANG_GRENZEN.behalten + 20 }, (_, i) => eintrag(`l_${i}`));
    const rOhneNeu = putMit(bestand(alt320), "leitung", (m) => {
      m.protokoll = kopie(alt320);
      m.abweichungen["a1|2026-12-20"] = "F";
    });
    expect(rOhneNeu.verweigert).toBeUndefined();
    expect(rOhneNeu.mandanten[0].protokoll).toHaveLength(ANHANG_GRENZEN.behalten + 20);
  });

  it("Teil-PUT-Anhang (T-04) bleibt bei 300 gespeicherten Einträgen voll kompatibel", () => {
    const alt300 = Array.from({ length: ANHANG_GRENZEN.behalten }, (_, i) => eintrag(`l_${i}`));
    const g = bestand(alt300);
    const angewandt = teileAnwenden(g, "m1", { anhaengen: { protokoll: [eintrag("l_teil1")] } });
    expect(angewandt.konflikt).toBeUndefined();
    const r = zusammenfuehren(g, angewandt.virtuell, sitz("leitung"));
    expect(r.verweigert).toBeUndefined();
    expect(r.mandanten[0].protokoll).toHaveLength(ANHANG_GRENZEN.behalten);
    expect(r.mandanten[0].protokoll[0].id).toBe("l_teil1");
    expect(r.mandanten[0].protokoll[1].id).toBe("l_0");
    expect(r.mandanten[0].protokoll[ANHANG_GRENZEN.behalten - 1].id).toBe(`l_${ANHANG_GRENZEN.behalten - 2}`);
  });

  it("loeschlauf: true bleibt von der Anhänge-Prüfung ausgenommen", () => {
    const alt = [eintrag("l_2"), eintrag("l_1"), eintrag("l_0")];
    const g = bestand(alt);
    const r = putMit(g, "leitung", (m) => { m.protokoll = [eintrag("l_loesch", "Löschlauf")]; }, { loeschlauf: true });
    expect(r.verweigert).toBeUndefined();
    expect(r.mandanten[0].protokoll.map((x) => x.id)).toEqual(["l_loesch"]);
  });

  it("Altbestand ohne Kennung (`id`): unverändert erhalten, auch beim Anhängen; Änderung abgewiesen", () => {
    const altEintrag = { text: "Historischer Eintrag" };
    const alt = [altEintrag, eintrag("l_0")];
    const g = bestand(alt);

    const okGleich = putMit(g, "leitung", (m) => {
      m.protokoll = [eintrag("l_neu"), altEintrag, eintrag("l_0")];
    });
    expect(okGleich.verweigert).toBeUndefined();
    expect(okGleich.mandanten[0].protokoll).toEqual([eintrag("l_neu"), altEintrag, eintrag("l_0")]);

    const okWeggelassen = putMit(g, "leitung", (m) => {
      m.protokoll = [eintrag("l_neu"), eintrag("l_0")];
    });
    expect(okWeggelassen.verweigert).toBeUndefined();
    expect(okWeggelassen.mandanten[0].protokoll).toEqual([eintrag("l_neu"), altEintrag, eintrag("l_0")]);

    const neinGeaendert = putMit(g, "leitung", (m) => {
      m.protokoll = [{ text: "Verfälscht" }, eintrag("l_0")];
    });
    expect(neinGeaendert.verweigert).toBeTruthy();
  });

  it("gleichzeitiger Rückfall (`vollVorbereiten` / `logMischen`) geht sauber durch den Voll-PUT", () => {
    const basis = betrieb([eintrag("l_0", "alt")]);
    const lokal = betrieb([eintrag("l_ich", "eigener Eintrag"), eintrag("l_0", "alt")]);
    const frischM = betrieb([eintrag("l_fremd", "fremder Eintrag"), eintrag("l_0", "alt")]);
    const antwort = (m) => ({
      bestand: { session: { mandantId: "m1", rolle: "leitung" }, mandanten: [m] },
      etag: 5,
      teile: { format: 1, epoche: "e0e0e0e0", versionen: { "kern:personen": "c".repeat(32) } },
    });
    const z = T.teilwegStart(antwort(basis), "m1", "leitung");
    const v = W.vollVorbereiten(z, lokal, antwort(frischM));
    expect(v.ergebnis).toBe("voll");
    expect(v.lokal.protokoll.map((x) => x.id)).toEqual(["l_ich", "l_fremd", "l_0"]);

    const g = bestand(frischM.protokoll);
    const r = putMit(g, "leitung", (m) => { m.protokoll = v.lokal.protokoll; });
    expect(r.verweigert).toBeUndefined();
    expect(r.mandanten[0].protokoll.map((x) => x.id)).toEqual(["l_ich", "l_fremd", "l_0"]);
  });
});
