/* ==========================================================================
   INTELLIGENCE — F3 AUSFALL-VORSCHLAG (WP-I20 Teil 1)

   Geprüft über den echten serverseitigen Kern (ausfallVorschlag): Schalter aus (Vorgabe), Rollenmatrix, Freigabe,
   Anfrageform und Grenzen, kein Anbieteraufruf, keine Gesundheits-/Abwesenheitsangaben in der Ausgabe (mit einer
   Gegenprobe, dass der Prüfer selbst anschlägt), genaue Ausgabe, Determinismus, nichts geschrieben, anderer Betrieb,
   und die EINE Ruhezeit-Rechnung (ruheIst) im Rechenkern und im Vorschlag.
   ========================================================================== */
import { describe, it, expect, vi, afterEach } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { ausfallVorschlag, F3_TEXT, F3_HINWEIS, AUSFALL_GRENZEN, WEGE_GRENZEN } from "../server/lib/intelligence/funktionen/ausfallvorschlag.mjs";
import { offenePersonenAm } from "../server/lib/klaerung.mjs";
import { ruheIst, ruheZuNachbarn, ersatzKandidaten } from "../server/lib/engine/ersatzfakten.mjs";
import { rechnen } from "../server/lib/engine/rechenkern.mjs";
import { mitTagesdatum } from "../server/lib/engine/zeit.mjs";
import { bestand, S, sitzung } from "./intelligence-gateway-fixture.mjs";
import { deepFreeze } from "../server/lib/intelligence/felder.mjs";

const WURZEL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const AN = { prozess: () => "an", laufzeit: () => "an" };
const HEUTE = "2026-11-02";
const TAG = "2026-11-04";

/* W2 Befund 8 (2026-12-03): Beschäftigte sind im Schichtdienst; Leitung, Planung und Betriebsrat nicht — die Engine schlägt sie
   seitdem nicht mehr vor (ersatzVorschlaege: „nicht im Schichtdienst“). Bis dahin stand hier imSchichtdienst: false für alle. */
const P = (id, vn, nn, extra = {}) => ({ id, vorname: vn, nachname: nn, rolle: "mitarbeiter", bereich: "e1", wochenstunden: 38, imSchichtdienst: true,
  qualifikationen: [], zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }], ...extra });
/* x1 fällt aus (Früh am 4.11.). k1 direkt; k2 Near-Miss (Spät am Vortag); k3 krank (Abwesenheit mit Grund und Diagnose);
   k4 offener Krankmeldungsfall ohne Abwesenheit; br1 Betriebsrat; l1/pl1 Leitung/Planung. */
const betrieb = (id = "m1") => ({
  id, name: "Testheim", einheiten: [{ id: "e1", name: "Station" }], bundesland: "HB",
  einstellungen: { ruhezeit: 11, maxFolge: 6 }, qualifikationen: [],
  dienstarten: [{ id: "F", kurz: "F", name: "Früh", start: "06:00", ende: "14:00", mindest: { mo_do: 2, fr: 2, sa: 2, so: 2 } },
    { id: "S", kurz: "S", name: "Spät", start: "14:00", ende: "22:00", mindest: { mo_do: 1, fr: 1, sa: 1, so: 1 } }],
  personen: [P("l1", "Lena", "Brandt", { rolle: "leitung", imSchichtdienst: false }), P("pl1", "Piotr", "Kowalski", { rolle: "planer", imSchichtdienst: false }), P("x1", "Xaver", "Ausfall"),
    P("k1", "Karla", "Direkt"), P("k2", "Kurt", "Nahe"), P("k3", "Kira", "Krank"), P("k4", "Karl", "Offenerfall"),
    P("br1", "Gerda", "Rat", { rolle: "betriebsrat", imSchichtdienst: false })],
  abweichungen: { [`x1|${TAG}`]: "F", "k2|2026-11-03": "S" },
  abwesenheiten: [{ id: "ab1", personId: "k3", von: TAG, bis: "2026-11-05", art: "krank", grund: "Grippe", anmerkung: "Diagnose J11" }],
  krankmeldungen: [{ id: "km1", personId: "k4", von: TAG, bis: TAG, status: "eingegangen", verlauf: [], notiz: "Magen-Darm" }],
  klaerung: [{ fallId: "km1", personId: "k4", datum: TAG, dienstId: "F", hinweis: "Besetzung klärungsbedürftig" }],
  notizen: { [`x1|${TAG}`]: "Bandscheibe" },
});
const ZIEL = { personId: "x1", von: TAG };
function lauf(o = {}) {
  const ladeBestand = vi.fn(async () => bestand(betrieb()));
  const args = { ausgeschlossenAm: offenePersonenAm, sitzung: S.leitung, anfrage: { ausfaelle: [ZIEL] }, heute: HEUTE, ladeBestand, schalter: AN, funktionenFreigegeben: ["F3"], ...o };
  return { ladeBestand, ruf: () => ausfallVorschlag(args) };
}
const fehlerCode = async (p) => { try { await p; } catch (e) { return e.code; } return null; };
const fold = (s) => String(s).toLowerCase().replace(/ä/g, "ae").replace(/ö/g, "oe").replace(/ü/g, "ue").replace(/ß/g, "ss");

/* Die Prüfung, dass nichts über Gesundheit oder Abwesenheit in der Ausgabe steht. */
const VERBOTEN = ["grippe", "diagnose", "j11", "magen", "bandscheibe", "krank", "kira", "k3", "k4", "offenerfall", "km1", "klaerung",
  "abwesen", "urlaub", "notiz", "anmerkung", "grund", "ab1", "\"art\""];
const leckt = (ausgabe) => { const s = fold(JSON.stringify(ausgabe)); return VERBOTEN.filter((v) => s.includes(v)); };

const ERWARTET = {
  funktion: "F3", quelle: "berechnet", zusammenfassung: { verfuegbar: false, text: F3_TEXT },
  ergebnisse: [{
    personId: "x1", datum: TAG, hinweis: F3_HINWEIS, name: "Xaver Ausfall", status: "ok",
    dienst: { id: "F", kurz: "F", beginn: "06:00", ende: "14:00" },
    /* Leitung, Planung, Betriebsrat (nicht im Schichtdienst) sind wie in der Engine keine Kandidaten (W2 Befund 8). */
    direkt: [{ personId: "k1", name: "Karla Direkt", punkte: 8, ruheIstMin: null }],
    nahe: [{ personId: "k2", name: "Kurt Nahe", punkte: -8, hinderung: "ruhezeitGesetz", spielraumMin: 180, ruheIstMin: 480 }],
    wege: [], abweichung: null,
  }],
};

afterEach(() => { vi.restoreAllMocks(); });

describe("Schalter, Sitzung, Rolle, Freigabe", () => {
  it("Schalter aus (Vorgabe): KI_AUS, nichts wird geladen; ein einzelner Schalter zählt als aus", async () => {
    for (const schalter of [undefined, { prozess: () => "aus", laufzeit: () => "aus" }, { prozess: () => "an", laufzeit: () => "aus" },
      { prozess: () => "an", laufzeit: () => true }, { prozess: () => { throw new Error("x"); }, laufzeit: () => "an" }]) {
      const l = lauf({ schalter });
      expect(await fehlerCode(l.ruf())).toBe("KI_AUS");
      expect(l.ladeBestand).not.toHaveBeenCalled();
    }
  });
  it("Rollenmatrix: Leitung und Planung ja; alle anderen KI_ROLLE ohne Laden", async () => {
    for (const rolle of ["leitung", "planer"]) {
      const r = await lauf({ sitzung: sitzung(rolle, rolle === "leitung" ? "l1" : "pl1") }).ruf();
      expect(r.ergebnisse[0].status).toBe("ok");
    }
    for (const rolle of ["subplaner", "mitarbeiter", "betriebsrat", "betreiber", "kunde", "admin"]) {
      const l = lauf({ sitzung: { ...S.leitung, rolle } });
      expect(await fehlerCode(l.ruf())).toBe("KI_ROLLE");
      expect(l.ladeBestand).not.toHaveBeenCalled();
    }
    for (const [s, code] of [[null, "KI_NICHT_ANGEMELDET"], [{ ...S.leitung, rolle: "" }, "KI_ROLLE"], [{ ...S.leitung, rolle: undefined }, "KI_NICHT_ANGEMELDET"],
      [{ ...S.leitung, person: "" }, "KI_NICHT_ANGEMELDET"], [{ ...S.leitung, bestand: "" }, "KI_NICHT_ANGEMELDET"]]) {
      const l = lauf({ sitzung: s });
      expect(await fehlerCode(l.ruf())).toBe(code);
      expect(l.ladeBestand).not.toHaveBeenCalled();
    }
  });
  it("ohne Freigabe der Funktion F3: KI_FUNKTION", async () => {
    expect(await fehlerCode(lauf({ funktionenFreigegeben: ["F1", "F2", "F15"] }).ruf())).toBe("KI_FUNKTION");
    expect(await fehlerCode(lauf({ funktionenFreigegeben: undefined }).ruf())).toBe("KI_FUNKTION");
  });
});

describe("Anfrage und Grenzen", () => {
  it("nur ausdrücklich genannte Ausfälle: Zusatzschlüssel (Grund, Art, Rolle, Raum, Betrieb) und Formfehler werden abgelehnt", async () => {
    const schlecht = [
      undefined, null, [], {}, { ausfaelle: [] }, { ausfaelle: "x1" }, { ausfaelle: [ZIEL], grund: "krank" }, { ausfaelle: [ZIEL], rolle: "leitung" },
      { ausfaelle: [ZIEL], bestand: "raum-b" }, { ausfaelle: [ZIEL], betrieb: 1 }, { ausfaelle: [{ ...ZIEL, art: "krank" }] },
      { ausfaelle: [{ ...ZIEL, grund: "Grippe" }] }, { ausfaelle: [{ ...ZIEL, notiz: "x" }] }, { ausfaelle: [{ von: TAG }] },
      { ausfaelle: [{ personId: 7, von: TAG }] }, { ausfaelle: [{ personId: "", von: TAG }] }, { ausfaelle: [{ personId: "x".repeat(65), von: TAG }] },
      { ausfaelle: [{ personId: "x1" }] }, { ausfaelle: [{ personId: "x1", von: "04.11.2026" }] }, { ausfaelle: [{ personId: "x1", von: "2026-02-30" }] },
      { ausfaelle: [{ personId: "x1", von: TAG, bis: "2026-11-03" }] }, { ausfaelle: [{ personId: "x1", von: TAG, bis: "morgen" }] },
      { ausfaelle: [null] }, { ausfaelle: [[]] },
    ];
    for (const anfrage of schlecht) {
      const l = lauf({ anfrage });
      expect(await fehlerCode(l.ruf()), JSON.stringify(anfrage)).toBe("KI_EINGABE");
      expect(l.ladeBestand).not.toHaveBeenCalled();
    }
    expect(await fehlerCode(lauf({ heute: "morgen" }).ruf())).toBe("KI_EINGABE");
  });
  it("Obergrenzen: 30 Ausfälle, 14 Tage je Ausfall, 100 Personentage zusammen, 2000 Personen (Grippewelle: 15 Ausfälle über je 5 Tage)", async () => {
    expect(AUSFALL_GRENZEN).toEqual({ ausfaelle: 30, tageJeAusfall: 14, tageGesamt: 100, personen: 2000 });
    const mehr = (n) => Array.from({ length: n }, () => ZIEL);
    expect((await lauf({ anfrage: { ausfaelle: mehr(30) } }).ruf()).ergebnisse).toHaveLength(30);
    expect(await fehlerCode(lauf({ anfrage: { ausfaelle: mehr(31) } }).ruf())).toBe("KI_EINGABE");
    expect((await lauf({ anfrage: { ausfaelle: [{ personId: "x1", von: "2026-11-02", bis: "2026-11-15" }] } }).ruf()).ergebnisse).toHaveLength(14);
    expect(await fehlerCode(lauf({ anfrage: { ausfaelle: [{ personId: "x1", von: "2026-11-02", bis: "2026-11-16" }] } }).ruf())).toBe("KI_EINGABE");
    const vierzehn = { personId: "x1", von: "2026-11-02", bis: "2026-11-15" };
    expect((await lauf({ anfrage: { ausfaelle: Array.from({ length: 7 }, () => vierzehn) } }).ruf()).ergebnisse).toHaveLength(98);
    expect(await fehlerCode(lauf({ anfrage: { ausfaelle: [...Array.from({ length: 7 }, () => vierzehn), { personId: "x1", von: "2026-11-02", bis: "2026-11-04" }] } }).ruf())).toBe("KI_EINGABE");
    const gross = (n) => { const b = betrieb(); b.personen = [...b.personen, ...Array.from({ length: n - b.personen.length }, (_, i) => P(`z${i}`, "Z", `P${i}`))]; return bestand(b); };
    expect((await lauf({ ladeBestand: async () => gross(AUSFALL_GRENZEN.personen) }).ruf()).ergebnisse[0].status).toBe("ok");
    expect(await fehlerCode(lauf({ ladeBestand: async () => gross(AUSFALL_GRENZEN.personen + 1) }).ruf())).toBe("KI_EINGABE");
  });
  it("höchstens 10 Kandidaten je Liste", async () => {
    const b = betrieb();
    b.personen = [...b.personen, ...Array.from({ length: 15 }, (_, i) => P(`z${String(i).padStart(2, "0")}`, "Z", `P${i}`))];
    const r = await lauf({ ladeBestand: async () => bestand(b) }).ruf();
    expect(r.ergebnisse[0].direkt).toHaveLength(10);
    expect(r.ergebnisse[0].direkt.map((k) => k.personId)).toEqual(["k1", "z00", "z01", "z02", "z03", "z04", "z05", "z06", "z07", "z08"]);
  });
});

describe("Ausgabe", () => {
  it("genau die erwartete Ausgabe: Kandidaten, Near-Miss mit Spielraum und Ruhezeit (Minuten); Ausgefallene, Kranke, offener Fall nie Kandidat; Betriebsrat wie in der Engine", async () => {
    const r = await lauf().ruf();
    expect(r).toEqual(ERWARTET);
    const ids = [...r.ergebnisse[0].direkt, ...r.ergebnisse[0].nahe].map((k) => k.personId);
    for (const nie of ["x1", "k3", "k4"]) expect(ids).not.toContain(nie);
  });
  it("keine Gesundheits- oder Abwesenheitsangabe, kein Fall, keine Markierung in der Ausgabe", async () => {
    expect(leckt(await lauf().ruf())).toEqual([]);
    /* Auch dann nicht, wenn die genannte Person selbst krank gemeldet ist (Abwesenheit mit Grund, offener Fall). */
    const b = betrieb();
    b.abwesenheiten = [...b.abwesenheiten, { id: "ab9", personId: "x1", von: TAG, bis: TAG, art: "krank", grund: "Grippe" }];
    b.krankmeldungen = [...b.krankmeldungen, { id: "km9", personId: "x1", von: TAG, bis: TAG, status: "vorlaeufig", verlauf: [], notiz: "Grippe" }];
    const r = await lauf({ ladeBestand: async () => bestand(b) }).ruf();
    expect(r).toEqual(ERWARTET);
    expect(leckt(r)).toEqual([]);
  });
  it("ohne Ausschlussfunktion (offene Fälle): fail closed, nichts geladen, nichts gerechnet", async () => {
    for (const ausgeschlossenAm of [undefined, null, "x"]) {
      const l = lauf({ ausgeschlossenAm });
      expect(await fehlerCode(l.ruf())).toBe("KI_INTERN");
      expect(l.ladeBestand).not.toHaveBeenCalled();
    }
    expect(await fehlerCode(lauf({ ausgeschlossenAm: () => { throw new Error("x"); } }).ruf())).toBe("KI_INTERN");
  });
  it("Gegenprobe (Mutation der Prüfung): der Prüfer schlägt an, sobald etwas durchrutscht", async () => {
    const r = await lauf().ruf();
    for (const dreck of [{ grund: "Grippe" }, { art: "krank" }, { name: "Kira Krank" }, { personId: "k4" }, { hinweis: "Besetzung klärungsbedürftig" },
      { notiz: "Bandscheibe" }, { anmerkung: "x" }, { text: "abwesend (Urlaub)" }])
      expect(leckt({ ...r, ergebnisse: [{ ...r.ergebnisse[0], ...dreck }] }), JSON.stringify(dreck)).not.toEqual([]);
  });
  it("kein Dienst am genannten Tag und unbekannte Person: neutral, ohne Kandidaten, ohne Begründung", async () => {
    const r = await lauf({ anfrage: { ausfaelle: [{ personId: "x1", von: "2026-11-05" }, { personId: "k3", von: TAG }, { personId: "nie-gehoert", von: TAG }] } }).ruf();
    expect(r.ergebnisse).toEqual([
      { personId: "x1", datum: "2026-11-05", hinweis: F3_HINWEIS, name: "Xaver Ausfall", status: "kein_dienst", dienst: null, direkt: [], nahe: [], wege: [], abweichung: null },
      { personId: "k3", datum: TAG, hinweis: F3_HINWEIS, name: "Kira Krank", status: "kein_dienst", dienst: null, direkt: [], nahe: [], wege: [], abweichung: null },
      { personId: "nie-gehoert", datum: TAG, hinweis: F3_HINWEIS, name: null, status: "unbekannt", dienst: null, direkt: [], nahe: [], wege: [], abweichung: null },
    ]);
  });
  it("Zeitraum: je Tag ein Eintrag in Tagesfolge", async () => {
    const b = betrieb(); b.abweichungen = { ...b.abweichungen, "x1|2026-11-05": "S" };
    const r = await lauf({ ladeBestand: async () => bestand(b), anfrage: { ausfaelle: [{ personId: "x1", von: TAG, bis: "2026-11-05" }] } }).ruf();
    expect(r.ergebnisse.map((e) => [e.datum, e.status, e.dienst && e.dienst.id])).toEqual([[TAG, "ok", "F"], ["2026-11-05", "ok", "S"]]);
  });
  it("deterministisch: zweimal gleich, unabhängig von der Reihenfolge der Personen", async () => {
    const r1 = await lauf().ruf();
    expect(await lauf().ruf()).toEqual(r1);
    const b = betrieb(); b.personen.reverse();
    expect(await lauf({ ladeBestand: async () => bestand(b) }).ruf()).toEqual(r1);
  });
});

describe("Schalter wie das Gateway (ohne Import aus gateway/)", () => {
  it("dieselbe Entscheidung wie gatewayAn für jede Kombination, und derselbe Fehler wie GatewayFehler KI_AUS", async () => {
    const { gatewayAn, SCHALTER_AUS: GW_AUS } = await import("../server/lib/intelligence/gateway/schalter.mjs");
    const { GatewayFehler } = await import("../server/lib/intelligence/gateway/codes.mjs");
    const werte = ["an", "aus", "", "AN", " an", "an ", "An", "an\n", "\tan", "a n", true, 1, null, undefined, {}, () => "an", () => " an", () => "an\n", () => "aus", () => true, () => { throw new Error("x"); }, async () => "an"];
    const ebene = (w) => (typeof w === "function" ? w : () => w);
    const kombis = [undefined, null, 5, "an", {}, { prozess: () => "an" }, { laufzeit: () => "an" }, GW_AUS, ...werte.flatMap((a) => werte.map((b) => ({ prozess: ebene(a), laufzeit: ebene(b) })))];
    const hinein = (schalter) => ausfallVorschlag({ ausgeschlossenAm: offenePersonenAm, sitzung: S.leitung, anfrage: { ausfaelle: [ZIEL] }, heute: HEUTE,
      ladeBestand: async () => bestand(betrieb()), schalter, funktionenFreigegeben: ["F3"] });
    for (const k of kombis) {
      const gw = gatewayAn(k);
      let code = null; try { await hinein(k); } catch (e) { code = e.code; }
      expect(code === "KI_AUS", String(k && k.prozess)).toBe(!gw);
    }
    const eigen = await hinein(GW_AUS).catch((e) => e);
    const gwFehler = new GatewayFehler("KI_AUS", "Intelligence ist ausgeschaltet.");
    expect([eigen.code, eigen.name, eigen.message, Object.getPrototypeOf(Object.getPrototypeOf(eigen)).constructor.name])
      .toEqual([gwFehler.code, gwFehler.name, gwFehler.message, Object.getPrototypeOf(Object.getPrototypeOf(gwFehler)).constructor.name]);
  });
});

describe("kein Anbieter, kein Schreiben, nur der eigene Betrieb", () => {
  it("kein Netzzugriff und kein Gateway-/Anbietercode im Kern", async () => {
    const f = vi.spyOn(globalThis, "fetch").mockImplementation(() => { throw new Error("Netz"); });
    expect((await lauf().ruf()).zusammenfassung.verfuegbar).toBe(false);
    expect(f).not.toHaveBeenCalled();
    const q = readFileSync(path.join(WURZEL, "server/lib/intelligence/funktionen/ausfallvorschlag.mjs"), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
    const importe = [...q.matchAll(/^import .* from "(.*)";/gm)].map((x) => x[1]);
    /* Architekturinvariante (abnahme-c-schalter D): kein Import aus gateway/ — weder direkt noch als Nebenimport. */
    expect(importe.filter((x) => /gateway/.test(x))).toEqual([]);
    for (const verboten of [/\bfetch\s*\(/, /node:https?/, /node:net/, /process\.env/, /anbieter/i, /gateway\.mjs/, /router\.mjs/, /writeFile|appendFile/]) expect(q).not.toMatch(verboten);
  });
  it("nichts geschrieben: der Bestand ist danach gleich (tief eingefroren, strukturgleich)", async () => {
    const b = bestand(betrieb());
    const vorher = structuredClone(b);
    deepFreeze(b);
    const r = await lauf({ ladeBestand: async () => b }).ruf();
    expect(r.ergebnisse[0].status).toBe("ok");
    expect(b).toEqual(vorher);
  });
  it("Raum und Betrieb nur aus der Sitzung: zweiter Betrieb bleibt unberührt; falscher Betrieb: KI_NICHT_GEFUNDEN", async () => {
    const zwei = () => bestand(betrieb("m1"), { ...betrieb("m2"), personen: [P("l1", "Lena", "Zwei", { rolle: "leitung" }), P("y9", "Yvonne", "Fremd")], abweichungen: {}, abwesenheiten: [], krankmeldungen: [] });
    const nach = (betriebIdx) => lauf({ sitzung: { ...S.leitung, betrieb: betriebIdx }, ladeBestand: async () => zwei() });
    expect((await nach(0).ruf()).ergebnisse[0].status).toBe("ok");
    expect(JSON.stringify(await nach(0).ruf())).not.toMatch(/Yvonne|Fremd|Zwei/);
    /* Betrieb 1 (anderer Betrieb): x1 gibt es dort nicht. */
    const r1 = await nach(1).ruf();
    expect(r1.ergebnisse).toEqual([{ personId: "x1", datum: TAG, hinweis: F3_HINWEIS, name: null, status: "unbekannt", dienst: null, direkt: [], nahe: [], wege: [], abweichung: null }]);
    expect(await fehlerCode(nach(5).ruf())).toBe("KI_NICHT_GEFUNDEN");
    expect(await fehlerCode(nach(-1).ruf())).toBe("KI_NICHT_GEFUNDEN");
    /* Ein Betrieb in der Anfrage ändert nichts: abgelehnt (siehe Anfrage). */
    expect(await fehlerCode(lauf({ anfrage: { ausfaelle: [ZIEL], betrieb: 1 } }).ruf())).toBe("KI_EINGABE");
  });
});

describe("eine Ruhezeit-Rechnung: ruhezeit.ist", () => {
  it("ruheIst ist die Zahl des Near-Miss im Vorschlag und des Ruhezeitfakts im Rechenkern", () => {
    const m = betrieb();
    const k2 = m.personen.find((p) => p.id === "k2");
    const da = m.dienstarten.find((d) => d.id === "F");
    expect(mitTagesdatum(HEUTE, () => ruheIst(m, k2, TAG, da))).toBe(480);
    expect(mitTagesdatum(HEUTE, () => ruheIst(m, k2, "2026-11-20", da))).toBeNull();
    const r = mitTagesdatum(HEUTE, () => rechnen(m, { zeitraum: { von: "2026-11-02", bis: "2026-11-08" }, heute: HEUTE, ausfaelle: [{ datum: TAG, dienst: "F" }] }));
    const ist = r.fakten.filter((f) => f.feld === "ruhezeit.ist" && f.person === "k2");
    expect(ist.map((f) => f.wert)).toEqual([480]);
  });
  /* Golden. Bis 2026-11-29 rechneten Near-Miss, Spielraum und RB-5 OHNE Zeitumstellung (ruheVorMin 480 an beiden
     Umstellungstagen), nur der Ruhezeitbefund der Planprüfung mit. Seit der Betreiberentscheidung 2026-11-29 (B,
     Zeitumstellung) rechnen alle Pfade mit Zeitumstellung (Vorgabe zeitumstellung = true): ist + Spielraum = Grenze
     bleibt, die Zahlen sind jetzt die tatsächlichen (Oktober 540, März 420). `{ zeitumstellung: false }` nur ausdrücklich. */
  const FAELLE = [["gewöhnlicher Tag", "2026-11-04", "2026-11-03", 480, 480], ["Ende der Sommerzeit", "2026-10-25", "2026-10-24", 480, 540],
    ["Beginn der Sommerzeit", "2026-03-29", "2026-03-28", 480, 420]];
  for (const [titel, tag, vortag, ohneZu, mitZu] of FAELLE) {
    it(`${titel} (${tag}): Near-Miss, Spielraum, ruheIst und Befundfakt mit Zeitumstellung`, () => {
      const m = betrieb();
      m.abweichungen = { [`x1|${tag}`]: "F", [`k2|${vortag}`]: "S" };
      const k2 = m.personen.find((q) => q.id === "k2");
      const da = m.dienstarten.find((q) => q.id === "F");
      const heute = "2026-03-20";
      const kand = mitTagesdatum(heute, () => ersatzKandidaten({ ...m, abwesenheiten: [{ id: "g", personId: "x1", art: "abwesend", von: tag, bis: tag }] }, tag, "F"));
      expect(kand.nahe).toEqual([{ personId: "k2", hinderung: "ruhezeitGesetz", spielraumMin: 660 - mitZu, ruheVorMin: mitZu, punkte: expect.any(Number) }]);
      expect(kand.nahe[0].ruheVorMin + kand.nahe[0].spielraumMin).toBe(660);
      expect(mitTagesdatum(heute, () => ruheIst(m, k2, tag, da))).toBe(mitZu);
      expect(mitTagesdatum(heute, () => ruheIst(m, k2, tag, da, { zeitumstellung: true }))).toBe(mitZu);
      expect(mitTagesdatum(heute, () => ruheIst(m, k2, tag, da, { zeitumstellung: false }))).toBe(ohneZu);
      expect(mitTagesdatum(heute, () => ruheZuNachbarn(m, k2, tag, da).vor)).toBe(mitZu);
      /* Befundfakt der Planprüfung (Spät, dann Früh bei derselben Person): mit Zeitumstellung, wie bisher. */
      const m2 = { ...m, abweichungen: { ...m.abweichungen, [`k2|${tag}`]: "F" } };
      const r = mitTagesdatum(heute, () => rechnen(m2, { zeitraum: { von: vortag, bis: tag }, heute, ausfaelle: [] }));
      expect(r.fakten.filter((f) => f.feld === "ruhezeit.ist" && f.person === "k2" && f.datum === tag).map((f) => f.wert)).toEqual([mitZu]);
    });
  }
});

/* Golden: die Grenzen von Ruhezeit und Dienste in Folge (Review-Hinweis #174, offen nach WP-I20 Teil 1). Festgehalten wird, was der Rechenkern an
   den Rändern liefert, damit sich keine Grenze unbemerkt verschiebt: Eine Ruhezeit GENAU auf der Grenze ist zulässig, eine Minute darunter ist
   ein Near-Miss mit Spielraum 1; der strengere Betriebswert heißt ruhezeitBetrieb, eine Unterschreitung des Gesetzes ruhezeitGesetz; wer schon
   `maxFolge` Dienste in Folge hat, ist weder Kandidat noch Near-Miss (auch nicht bei zusätzlich kurzer Ruhezeit), wer eine Lücke im Lauf hat, schon. */
describe("Golden: Ruhegrenze und Dienste in Folge", () => {
  const T = (n) => { const d = new Date(`${TAG}T00:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
  /* Zieldienst F beginnt 06:00. Vortagsdienste enden 18:59 / 19:00 / 19:01: Ruhe 661 / 660 / 659 Minuten. */
  const DIENSTE = [["A", "18:59"], ["B", "19:00"], ["C", "19:01"]].map(([id, ende]) => ({ id, kurz: id, name: id, start: "11:00", ende, mindest: { mo_do: 1, fr: 1, sa: 1, so: 1 } }));
  const PERSONEN = ["a", "b", "c", "f5", "f6", "f6c", "f2"];
  function grenzBetrieb(ruhezeit, maxFolge = 6) {
    const b = betrieb();
    b.einstellungen = { ruhezeit, maxFolge };
    b.dienstarten = [...b.dienstarten, ...DIENSTE];
    b.personen = [P("l1", "Lena", "Brandt", { rolle: "leitung", imSchichtdienst: false }), P("x1", "Xaver", "Ausfall"), ...PERSONEN.map((id) => P(id, id.toUpperCase(), "Test"))];
    const ab = { [`x1|${TAG}`]: "F", [`a|${T(-1)}`]: "A", [`b|${T(-1)}`]: "B", [`c|${T(-1)}`]: "C" };
    for (let i = 1; i <= 5; i++) ab[`f5|${T(-i)}`] = "F";                         // fünf in Folge: noch zulässig (maxFolge 6)
    for (let i = 1; i <= 6; i++) ab[`f6|${T(-i)}`] = "F";                         // sechs in Folge: gesperrt
    for (let i = 2; i <= 6; i++) ab[`f6c|${T(-i)}`] = "F";                        // sechs in Folge UND kurze Ruhe (Spät bis 19:01 am Vortag)
    ab[`f6c|${T(-1)}`] = "C";
    for (const i of [1, 2, 4, 5, 6]) ab[`f2|${T(-i)}`] = "F";                     // Lücke am dritten Tag davor: Lauf von zwei
    b.abweichungen = ab; b.abwesenheiten = []; b.krankmeldungen = []; b.klaerung = []; b.notizen = {};
    return b;
  }
  const kern = (ruhezeit, maxFolge) => mitTagesdatum(HEUTE, () => ersatzKandidaten(grenzBetrieb(ruhezeit, maxFolge), TAG, "F"));
  const kurz = (l) => l.map((k) => [k.personId, k.hinderung, k.spielraumMin, k.ruheVorMin]);

  it("Gesetzesgrenze 11 h: 661 und 660 Minuten zulässig, 659 ist ein Near-Miss mit Spielraum 1 (ruhezeitGesetz)", () => {
    const r = kern(11);
    expect(r.direkt.map((k) => k.personId).sort()).toEqual(["a", "b", "f2", "f5"]);
    expect(kurz(r.nahe)).toEqual([["c", "ruhezeitGesetz", 1, 659]]);
  });
  it("strengerer Betriebswert 12 h: dieselben Dienste werden Near-Miss (ruhezeitBetrieb), nur 659 liegt unter dem Gesetz (ruhezeitGesetz); ist + Spielraum = Grenze", () => {
    const r = kern(12);
    expect(r.direkt.map((k) => k.personId).sort()).toEqual(["f2", "f5"]);
    expect(kurz(r.nahe)).toEqual([["a", "ruhezeitBetrieb", 59, 661], ["b", "ruhezeitBetrieb", 60, 660], ["c", "ruhezeitGesetz", 61, 659]]);
    for (const k of r.nahe) expect(k.ruheVorMin + k.spielraumMin).toBe(720);
  });
  it("Folgegrenze 6: fünf Dienste in Folge zulässig, sechs weder Kandidat noch Near-Miss (auch nicht mit kurzer Ruhe), eine Lücke im Lauf zählt neu", () => {
    for (const ruhe of [11, 12]) {
      const r = kern(ruhe);
      const ids = [...r.direkt, ...r.nahe].map((k) => k.personId);
      expect(ids, `Ruhegrenze ${ruhe}`).toEqual(expect.arrayContaining(["f5", "f2"]));
      expect(ids, `Ruhegrenze ${ruhe}`).not.toContain("f6"); // kollision-ok: feste Personenkennung im Testdatensatz
      expect(ids, `Ruhegrenze ${ruhe}`).not.toContain("f6c"); // kollision-ok: feste Personenkennung im Testdatensatz
      expect(r.andere, `Ruhegrenze ${ruhe}: f6, f6c und die ausgefallene Person selbst`).toBe(3);
    }
    /* Die Grenze ist die Einstellung des Betriebs: mit 5 ist der Lauf von fünf schon gesperrt, mit 7 der von sechs zulässig. */
    const fuenf = kern(11, 5), sieben = kern(11, 7);
    expect([...fuenf.direkt, ...fuenf.nahe].map((k) => k.personId)).not.toContain("f5"); // kollision-ok: feste Personenkennung im Testdatensatz
    expect(sieben.direkt.map((k) => k.personId)).toContain("f6");
    expect(sieben.nahe.map((k) => k.personId)).toContain("f6c");
  });
  it("durch den Kern des Ausfall-Vorschlags: dieselben Grenzen in der Ausgabe (Minuten, Hinderung), ohne Folgegrund und ohne die Gesperrten", async () => {
    const r = await lauf({ ladeBestand: async () => bestand(grenzBetrieb(12)), anfrage: { ausfaelle: [ZIEL] } }).ruf();
    const e = r.ergebnisse[0];
    expect(e.status).toBe("ok");
    expect(e.nahe.map((k) => [k.personId, k.hinderung, k.spielraumMin, k.ruheIstMin])).toEqual([["a", "ruhezeitBetrieb", 59, 661], ["b", "ruhezeitBetrieb", 60, 660], ["c", "ruhezeitGesetz", 61, 659]]);
    expect(e.direkt.map((k) => k.personId).sort()).toEqual(["f2", "f5"]);
    const text = JSON.stringify(r);
    expect(text).not.toMatch(/f6|F6/);
    expect(text).not.toMatch(/folge/i);
  });
});

/* ==========================================================================
   Lösungswege (WP-I20, Rest der Akzeptanz): Tauschkette und „nicht lösbar ohne Regelabweichung“, nur ohne direkten Kandidaten.
   x1 fällt am 4.11. aus (Früh). a1 hat dort Spät und kann Früh übernehmen; b1 hat am 3.11. Spät (nach 22:00, Früh 06:00 wäre
   Ruhe 8 h), kann aber Spät übernehmen: Kette a1 → Früh, b1 → Spät. Alles erfundene Daten.
   ========================================================================== */
describe("Lösungswege: Tauschkette und nicht lösbar ohne Regelabweichung", () => {
  const basis = (personen, abweichungen, extra = {}) => ({ ...betrieb(), personen: [P("l1", "Lena", "Brandt", { rolle: "leitung", imSchichtdienst: false }), ...personen],
    abweichungen, abwesenheiten: [], krankmeldungen: [], klaerung: [], notizen: {}, ...extra });
  const mitBetrieb = (b, o = {}) => lauf({ ladeBestand: vi.fn(async () => bestand(b)), ...o });
  const KETTE = () => basis([P("x1", "Xaver", "Ausfall"), P("a1", "Anna", "Tausch"), P("b1", "Bert", "Spaet")],
    { [`x1|${TAG}`]: "F", [`a1|${TAG}`]: "S", "b1|2026-11-03": "S" });

  it("ohne direkten Kandidaten: eine Tauschkette aus zwei Schritten, beide von der Engine zugelassen", async () => {
    const r = (await mitBetrieb(KETTE()).ruf()).ergebnisse[0];
    expect(r.direkt).toEqual([]);
    expect(r.nahe.map((k) => k.personId)).toEqual(["b1"]);
    expect(r.abweichung).toBeNull();
    expect(r.wege).toEqual([{ weg: "tauschkette", schritte: [
      { personId: "a1", name: "Anna Tausch", uebernimmt: { id: "F", kurz: "F", beginn: "06:00", ende: "14:00" }, ruheIstMin: null },
      { personId: "b1", name: "Bert Spaet", uebernimmt: { id: "S", kurz: "S", beginn: "14:00", ende: "22:00" }, ruheIstMin: 960 }] }]);
    expect(leckt(r)).toEqual([]);
  });

  it("mit direktem Kandidaten werden keine Wege gesucht und nichts behauptet", async () => {
    const b = basis([P("x1", "Xaver", "Ausfall"), P("a1", "Anna", "Tausch"), P("b1", "Bert", "Spaet"), P("k1", "Karla", "Direkt")],
      { [`x1|${TAG}`]: "F", [`a1|${TAG}`]: "S", "b1|2026-11-03": "S" });
    const r = (await mitBetrieb(b).ruf()).ergebnisse[0];
    expect(r.direkt.map((k) => k.personId)).toEqual(["k1"]);
    expect(r.wege).toEqual([]);
    expect(r.abweichung).toBeNull();
  });

  it("nicht lösbar ohne Regelabweichung: nennt die Ruheregel und die fehlenden Minuten; ohne Near-Miss keine Regel", async () => {
    const nurNahe = basis([P("x1", "Xaver", "Ausfall"), P("b1", "Bert", "Spaet")], { [`x1|${TAG}`]: "F", "b1|2026-11-03": "S" });
    const r = (await mitBetrieb(nurNahe).ruf()).ergebnisse[0];
    expect(r.direkt).toEqual([]);
    expect(r.wege).toEqual([]);
    expect(r.abweichung).toEqual({ aussage: "nicht_loesbar_ohne_regelabweichung", regel: "ruhezeitGesetz", spielraumMin: 180 });
    const niemand = basis([P("x1", "Xaver", "Ausfall")], { [`x1|${TAG}`]: "F" });
    expect((await mitBetrieb(niemand).ruf()).ergebnisse[0].abweichung)
      .toEqual({ aussage: "nicht_loesbar_ohne_regelabweichung", regel: null, spielraumMin: null });
  });

  it("wer an dem Tag fehlt (offener Fall, Abwesenheit), ist weder Tauschpartner noch wird sein Grund genannt", async () => {
    const offen = KETTE();
    offen.krankmeldungen = [{ id: "km9", personId: "a1", von: TAG, bis: TAG, status: "eingegangen", verlauf: [], notiz: "Rücken" }];
    offen.klaerung = [{ fallId: "km9", personId: "a1", datum: TAG, dienstId: "S", hinweis: "Besetzung klärungsbedürftig" }];
    const r = (await mitBetrieb(offen).ruf()).ergebnisse[0];
    expect(r.wege).toEqual([]);
    expect(r.abweichung).toMatchObject({ regel: "ruhezeitGesetz" });
    expect(fold(JSON.stringify(r))).not.toMatch(/ruecken|km9|a1/);
    const abwesend = KETTE();
    abwesend.abwesenheiten = [{ id: "u1", personId: "a1", von: TAG, bis: TAG, art: "urlaub" }];
    expect((await mitBetrieb(abwesend).ruf()).ergebnisse[0].wege).toEqual([]);
  });

  it("deterministisch (unabhängig von der Reihenfolge im Bestand), nichts geschrieben, die Eingabe bleibt unverändert", async () => {
    const b = KETTE();
    const eingefroren = deepFreeze(structuredClone(bestand(b)));
    const vorher = JSON.stringify(eingefroren);
    const r1 = await mitBetrieb(b, { ladeBestand: async () => eingefroren }).ruf();
    const umgekehrt = { ...b, personen: [...b.personen].reverse() };
    const r2 = await mitBetrieb(umgekehrt).ruf();
    expect(r2).toEqual(r1);
    expect(JSON.stringify(eingefroren)).toBe(vorher);
  });

  it("Grenzen: höchstens WEGE_GRENZEN.wege Wege und WEGE_GRENZEN.tauschpartner geprüfte Partner je Ausfalltag", async () => {
    const viele = [];
    for (let i = 1; i <= 9; i += 1) viele.push(P(`a${i}`, "Anna", `T${i}`));
    const ab = { [`x1|${TAG}`]: "F", "b1|2026-11-03": "S" };
    for (let i = 1; i <= 9; i += 1) ab[`a${i}|${TAG}`] = "S";
    const b = basis([P("x1", "Xaver", "Ausfall"), P("b1", "Bert", "Spaet"), ...viele], ab);
    const r = (await mitBetrieb(b).ruf()).ergebnisse[0];
    expect(r.wege.length).toBeLessThanOrEqual(WEGE_GRENZEN.wege);
  });

  it("fremde Sitzungen (demo, nurSicherung, intelligence, platzhalter, support) rufen den KI-Dispatcher nicht auf", async () => {
    const ausfuehren = vi.fn(async () => ({ ok: true, modus: "gemini_gateway", ergebnis: { status: "fertig", ergebnis: { text: "Entwurf" }, kennzeichnung: { kiGestuetzt: true, entwurf: true, veroeffentlicht: false } } }));
    const dispatcher = { status: () => ({ bereit: true }), ausfuehren };
    for (const flag of ["demo", "nurSicherung", "intelligence", "platzhalter", "support"]) {
      const r = await lauf({ sitzung: { ...S.leitung, [flag]: true }, dispatcher }).ruf();
      expect(r.zusammenfassung.verfuegbar, flag).toBe(false);
    }
    expect(ausfuehren).not.toHaveBeenCalled();
  });
});
