/* ==========================================================================
   P18-5 — MITTEILUNGEN BEIM VERÖFFENTLICHEN (WP-23 Option C, T4)

   docs/acc45/P18-SCHNITT.md, Paket P18-5; MITTEILUNG-E-2 (BETREIBERAUFGABEN 8b, entschieden; 8a offen).
   - Empfänger aus der Differenz (nur Tage nach heute), nur aktive Betroffene; die erste Version an die im Monat
     Eingeplanten.
   - Inhalt: Tag, Dienst alt/neu, Zeitpunkt, Verweis auf den eigenen Plan; keine Gründe, keine Daten Dritter.
   - Kennung n-pub-<Hash(Mandant, Monat, Version, Person)>; im selben Schreiben wie die Veröffentlichung;
     Zustellung nach dem Schreiben über versand.mjs (zustellregeln.mjs).
   - Abwesenheiten (Review W6b zu P18-4b): Tage, an denen die Person abwesend ist, fehlen in ihrer Mitteilung
     (keine Dienstpflicht nahelegen); Mitteilungen an andere verraten nie eine Abwesenheit.
   - Wiederherstellung, Entwurfsänderungen und Migration: keine Mitteilung.
   - Der Satz zur CENTRIC-Mitwirkung liegt als Konstante bereit und wird nicht ausgegeben (8a offen).
   Alles synthetisch.
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { readFileSync } from "node:fs";
import { execSync } from "node:child_process";
import { tmpdir } from "node:os";
import path from "node:path";
import { entwurfZellenHash, aufgeloesterMonat, planInhaltHash, versionNachWiederherstellung } from "../server/lib/entwurfsmodell.mjs";
import { veroeffentlichenAktion } from "../server/lib/plan-veroeffentlichen.mjs";
import { veroeffentlichungsMitteilungen, mitteilungKennung, HINWEIS_MITWIRKUNG } from "../server/lib/plan-mitteilungen.mjs";
import { mitteilungenVorfiltern, neueServermitteilungen, nurVomServer } from "../server/lib/mitteilungen.mjs";
import { betrifftEntwurf } from "../server/lib/zustellregeln.mjs";

const WURZEL = path.resolve(import.meta.dirname, "..");
const YM = "2099-05";
const JETZT = new Date("2099-05-10T10:00:00Z");
let wurzel, laden, B, raumNr = 0;

const person = (id, rolle = "mitarbeiter", extra = {}) => ({ id, vorname: `V${id}`, nachname: `N${id}`, rolle, bereich: "e1",
  eintritt: "2020-01-01", zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }], ...extra });
const zelle = (wert, basis) => ({ wert, basis, herkunft: "mensch", am: "2099-05-01T08:00:00Z", von: "p1" });
/* Folge F F S frei ab 2099-05-01 (12. frei, 13. F). Entwurf: a1 am 12. frei → Spät, b1 am 13. Früh → frei. */
function betrieb({ zellen, extra = {}, erste = false, a1 = {} } = {}) {
  const m = { id: "m1", name: "Haus m1", einheiten: [{ id: "e1", name: "WB" }],
    dienstarten: [{ id: "F", name: "Früh", start: "06:00", ende: "14:00" }, { id: "S", name: "Spät", start: "10:00", ende: "18:00" }],
    zyklus: { tage: ["F", "F", "S", "-"] }, anker: "2099-05-01",
    personen: [person("a1", "mitarbeiter", a1), person("b1"), person("p1", "planer"), person("l1", "leitung")],
    abweichungen: {}, abwesenheiten: [], erfassung: {}, einstempeln: {}, anfragen: [], aenderungen: [], nachrichten: [],
    freigaben: { [YM]: { stand: 3, zeit: "2099-05-01T08:00:00.000Z", durch: "PL" } },
    einstellungen: { entwurfsmodell: { aktiv: true, am: "2099-04-01T08:00:00Z", von: "l1" } },
    entwurfAbweichungen: zellen || { "a1|2099-05-12": zelle("S", "-"), "b1|2099-05-13": zelle("-", "F") },
    ...extra };
  const inhalt = planInhaltHash(aufgeloesterMonat(m, YM));
  m.veroeffentlichung = erste ? {} : { [YM]: { version: 3, inhalt, am: "2099-05-01T08:00:00Z", von: "p1", rolle: "planer", art: "veroeffentlichung",
    verlauf: [{ version: 3, art: "veroeffentlichung", am: "2099-05-01T08:00:00Z", von: "p1", inhalt, geaendert: 0 }] } };
  m.entwuerfe = { [YM]: { status: "offen", basisVersion: erste ? 0 : 3, entwurf: entwurfZellenHash(m, YM), geaendertAm: "2099-05-01T09:00:00Z", zurPruefung: null } };
  return m;
}
const rumpf = (m, extra = {}) => ({ ym: YM, basisVersion: m.entwuerfe[YM].basisVersion, entwurf: m.entwuerfe[YM].entwurf, bestaetigt: true, ...extra });
const PL = (raum, extra = {}) => ({ rolle: "planer", person: "p1", bestand: raum, betrieb: 0, mandantId: "m1", ...extra });

async function raum(mandanten) {
  const r = `p18-5-raum-${++raumNr}`;
  await B.bestandSchreiben(laden(), r, { version: 9, mandanten }, { durch: "Pruefung" });
  return r;
}
const lesen = async (r) => B.bestandLesen(laden(), r);
const los = (r, m, extra = {}) => veroeffentlichenAktion({ store: laden(), sitzung: PL(r), rumpf: rumpf(m, extra), jetzt: JETZT }, true);
const pub = (m) => (m.nachrichten || []).filter((n) => String(n.id).startsWith("n-pub-"));
const fuer = (m, pid) => pub(m).filter((n) => n.personId === pid);

beforeAll(async () => {
  wurzel = await mkdtemp(path.join(tmpdir(), "centric-p18-5-"));
  process.env.CENTRIC_DATEN = wurzel;
  process.env.CENTRIC_ABLAGE = "dateien";
  process.env.CENTRIC_PFEFFER = "pfeffer-nur-zum-pruefen-0123456789";
  const { getStore } = await import("../server/lib/ablage.mjs");
  laden = () => getStore({ name: "centric", consistency: "strong" });
  B = await import("../server/lib/bestand.mjs");
}, 60000);
afterAll(async () => { await rm(wurzel, { recursive: true, force: true }); });

describe("P18-5 Mitteilungen im selben Schreiben", () => {
  it("je betroffene Person eine Mitteilung mit Tag, Dienst alt/neu, Zeitpunkt und Verweis auf den eigenen Plan", async () => {
    const m0 = betrieb();
    const r = await raum([m0]);
    const vorher = await lesen(r);
    const e = await los(r, m0);
    expect(e.status, JSON.stringify(e.daten)).toBe(200);
    expect(e.daten.mitteilungen).toBe(2);
    expect(e.spur).toMatch(/· Mitteilungen 2$/);
    const nach = await lesen(r);
    expect(Number(nach.stand)).toBe(Number(vorher.stand) + 1);   // dasselbe Schreiben
    const m = nach.bestand.mandanten[0];
    expect(pub(m)).toHaveLength(2);
    const [a] = fuer(m, "a1"), [b] = fuer(m, "b1");
    expect(a).toMatchObject({ id: mitteilungKennung("m1", YM, 4, "a1"), art: "planGeaendert", ziel: "plan", gelesen: false,
      quelle: { art: "veroeffentlichung", ym: YM, version: 4, von: "p1" } });
    expect(a.text).toContain("Di 12.05.: frei → Spät");
    expect(a.text).toContain("10.05.2099, 12:00");                  // Zeitpunkt (Europe/Berlin)
    expect(a.text).toMatch(/in deinem Dienstplan/);
    expect(b.text).toContain("Mi 13.05.: Früh → frei");
    expect(m.veroeffentlichung[YM].verlauf.at(-1).empfaenger).toBe(2);
    /* Zustellung nach dem Schreiben: die Aktion nennt dem Aufrufer die neuen Kennungen, die Antwort nicht. */
    expect([...e.zustellen].sort()).toEqual([a.id, b.id].sort());
    expect(JSON.stringify(e.daten)).not.toMatch(/n-pub-/);
    expect(neueServermitteilungen(vorher.bestand.mandanten[0], m).sort()).toEqual([a.id, b.id].sort());
  });

  it("Pflicht-Mutation: keine Mitteilung an Personen ohne eigene Änderung (Planung, Leitung)", async () => {
    const m0 = betrieb();
    const r = await raum([m0]);
    await los(r, m0);
    const m = (await lesen(r)).bestand.mandanten[0];
    expect(fuer(m, "p1")).toEqual([]);
    expect(fuer(m, "l1")).toEqual([]);
    const n = veroeffentlichungsMitteilungen(m0, { ym: YM, version: 4, diff: [{ person: "a1", tag: "2099-05-12", vorher: "-", nachher: "S" }],
      nachher: {}, heute: "2099-05-10", am: JETZT.toISOString(), von: "p1", erste: false });
    expect(n.map((x) => x.personId)).toEqual(["a1"]);
  });

  it("Pflicht-Mutation: kein Grund und keine fremde Person im Inhalt", async () => {
    const m0 = betrieb({ zellen: { "a1|2099-05-12": { ...zelle("S", "-"), grund: "GEHEIMER-GRUND" }, "b1|2099-05-13": zelle("-", "F") } });
    const n = veroeffentlichungsMitteilungen(m0, { ym: YM, version: 4,
      diff: [{ person: "a1", tag: "2099-05-12", vorher: "-", nachher: "S" }, { person: "b1", tag: "2099-05-13", vorher: "F", nachher: "-" }],
      nachher: {}, heute: "2099-05-10", am: JETZT.toISOString(), von: "p1", erste: false });
    const a = n.find((x) => x.personId === "a1"), b = n.find((x) => x.personId === "b1");
    for (const [x, fremd] of [[a, "b1"], [b, "a1"]]) {
      const s = JSON.stringify({ titel: x.titel, text: x.text });
      expect(s).not.toMatch(new RegExp(`${fremd}|V${fremd}|N${fremd}`));
      expect(s).not.toMatch(/GEHEIMER-GRUND|Grund|Vp1|Np1/);
    }
    expect(a.text).not.toContain("13.05.");
    expect(b.text).not.toContain("12.05.");
  });

  it("Pflicht-Mutation: keine zweite Mitteilung bei Wiederholung", async () => {
    const m0 = betrieb();
    const r = await raum([m0]);
    await los(r, m0);
    const nach1 = (await lesen(r)).bestand.mandanten[0];
    const e = await los(r, m0);
    expect(e.daten.code).toBe("bereits-veroeffentlicht");
    expect(e.zustellen).toBeUndefined();
    expect(pub((await lesen(r)).bestand.mandanten[0])).toHaveLength(2);
    /* Rein: dieselbe Version noch einmal — die vorhandenen Kennungen werden übersprungen. */
    const n = veroeffentlichungsMitteilungen(nach1, { ym: YM, version: 4,
      diff: [{ person: "a1", tag: "2099-05-12", vorher: "-", nachher: "S" }], nachher: {}, heute: "2099-05-10", am: JETZT.toISOString(), von: "p1", erste: false });
    expect(n).toEqual([]);
  });

  it("eine vom Client vorab angelegte n-pub-Kennung unterdrückt die Mitteilung nicht", async () => {
    const id = mitteilungKennung("m1", YM, 4, "a1");
    const m0 = betrieb({ extra: { nachrichten: [{ id, personId: "a1", art: "aushang", titel: "x", text: "x", gelesen: true }] } });
    const r = await raum([m0]);
    await los(r, m0);
    const m = (await lesen(r)).bestand.mandanten[0];
    const mit = m.nachrichten.filter((n) => n.id === id);
    expect(mit).toHaveLength(1);
    expect(mit[0]).toMatchObject({ art: "planGeaendert", gelesen: false, quelle: { art: "veroeffentlichung" } });
  });

  it("nur Tage nach heute und nur des Monats zählen", () => {
    const n = veroeffentlichungsMitteilungen(betrieb(), { ym: YM, version: 4,
      diff: [{ person: "a1", tag: "2099-05-10", vorher: "-", nachher: "S" }, { person: "b1", tag: "2099-06-02", vorher: "F", nachher: "S" }],
      nachher: {}, heute: "2099-05-10", am: JETZT.toISOString(), von: "p1", erste: false });
    expect(n).toEqual([]);
  });

  it("L-2 (Review W6b): eine neue n-pub-Kennung vom Client (ohne quelle) wird im PUT verworfen — die Kennung ist reserviert", () => {
    const m0 = betrieb();
    const id = mitteilungKennung("m1", YM, 4, "a1");
    const client = { ...m0, nachrichten: [{ id, personId: "a1", art: "planGeaendert", titel: "Dienstplan geändert", text: "x", gelesen: false },
      { id: "n-eigen-1", personId: "a1", art: "aushang", titel: "Aushang", text: "x", gelesen: false }] };
    const v = mitteilungenVorfiltern(m0, client).mandant;
    expect(v.nachrichten.map((n) => n.id)).toEqual(["n-eigen-1"]);
    expect(nurVomServer({ id, art: "aushang" })).toBe(true);
  });

  it("die Kennung hängt an Mandant, Monat, Version und Person", () => {
    const k = mitteilungKennung("m1", YM, 4, "a1");
    expect(k).toMatch(/^n-pub-[0-9a-f]{24}$/);
    for (const anders of [mitteilungKennung("m2", YM, 4, "a1"), mitteilungKennung("m1", "2099-06", 4, "a1"),
      mitteilungKennung("m1", YM, 5, "a1"), mitteilungKennung("m1", YM, 4, "b1")]) expect(anders).not.toBe(k);
  });

  /* Korrektur (P18-8a): Version 1 IST über den Serverweg erreichbar — ein Monat ohne Version und ohne Entwurf wird mit
     { basisVersion: 0, entwurf: null } veröffentlicht (Inhalt = heutige Abweichungen). Ein Entwurf braucht dagegen
     Basisversion ab 1. Der Fall läuft unten auch über die Aktion. */
  it("erste Version über die Aktion: Monat ohne Version und ohne Entwurf, Mitteilung an die Eingeplanten", async () => {
    const m0 = betrieb({ erste: true, zellen: {} });
    m0.entwuerfe = {};
    const r = await raum([m0]);
    const e = await veroeffentlichenAktion({ store: laden(), sitzung: PL(r), rumpf: { ym: YM, basisVersion: 0, entwurf: null, bestaetigt: true }, jetzt: JETZT }, true);
    expect(e.status, JSON.stringify(e.daten)).toBe(200);
    expect(e.daten.version).toBe(1);
    const m = (await lesen(r)).bestand.mandanten[0];
    expect(m.veroeffentlichung[YM].art).toBe("veroeffentlichung");
    const ids = pub(m).map((n) => n.personId);
    expect(ids).toContain("a1");
    expect(pub(m).every((n) => n.art === "planFreigegeben")).toBe(true);
  });

  it("erste Version: an die im Monat Eingeplanten, ohne Tagesliste; wer nur frei hat, bekommt keine", () => {
    const m0 = betrieb({ erste: true });
    const diff = [{ person: "a1", tag: "2099-05-12", vorher: null, nachher: "S" }, { person: "a1", tag: "2099-05-13", vorher: null, nachher: "F" },
      { person: "b1", tag: "2099-05-13", vorher: null, nachher: "F" }, { person: "l1", tag: "2099-05-13", vorher: null, nachher: "-" }];
    const n = veroeffentlichungsMitteilungen(m0, { ym: YM, version: 1, diff, nachher: {}, heute: "2099-05-10", am: JETZT.toISOString(), von: "p1", erste: true });
    expect(n.map((x) => x.personId)).toEqual(["a1", "b1"]);
    expect(n[0]).toMatchObject({ id: mitteilungKennung("m1", YM, 1, "a1"), art: "planFreigegeben", ziel: "plan", quelle: { art: "veroeffentlichung", version: 1 } });
    expect(n[0].text).toMatch(/Mai 2099/);
    expect(n[0].text).not.toMatch(/\d{2}\.05\.:/);
  });

  it("ausgetretene oder anonymisierte Personen bekommen keine Mitteilung", () => {
    const m0 = betrieb({ a1: { austritt: "2099-05-09" } });
    const n = veroeffentlichungsMitteilungen(m0, { ym: YM, version: 4, diff: [{ person: "a1", tag: "2099-05-12", vorher: "-", nachher: "S" }],
      nachher: {}, heute: "2099-05-10", am: JETZT.toISOString(), von: "p1", erste: false });
    expect(n).toEqual([]);
    const m1 = betrieb({ a1: { anonym: true } });
    expect(veroeffentlichungsMitteilungen(m1, { ym: YM, version: 4, diff: [{ person: "a1", tag: "2099-05-12", vorher: "-", nachher: "S" }],
      nachher: {}, heute: "2099-05-10", am: JETZT.toISOString(), von: "p1", erste: false })).toEqual([]);
  });

  it("W43: gesperrte, inaktive, ruhende oder mehrdeutige Personen bekommen weder planGeaendert noch planFreigegeben", () => {
    const diffGeaendert = [{ person: "a1", tag: "2099-05-12", vorher: "-", nachher: "S" }];
    const diffErste = [{ person: "a1", tag: "2099-05-12", vorher: null, nachher: "S" }];
    for (const a1 of [
      { status: "gesperrt" },
      { status: "inaktiv" },
      { status: "aktiv", zugangRuht: true },
      { zugangRuht: true },
    ]) {
      const m = betrieb({ a1 });
      expect(veroeffentlichungsMitteilungen(m, { ym: YM, version: 4, diff: diffGeaendert, nachher: {},
        heute: "2099-05-10", am: JETZT.toISOString(), von: "p1", erste: false }), JSON.stringify(a1)).toEqual([]);
      expect(veroeffentlichungsMitteilungen(m, { ym: YM, version: 1, diff: diffErste, nachher: {},
        heute: "2099-05-10", am: JETZT.toISOString(), von: "p1", erste: true }), JSON.stringify(a1)).toEqual([]);
    }
    const mDup = betrieb();
    mDup.personen = [...mDup.personen, person("a1")];
    expect(veroeffentlichungsMitteilungen(mDup, { ym: YM, version: 4, diff: diffGeaendert, nachher: {},
      heute: "2099-05-10", am: JETZT.toISOString(), von: "p1", erste: false })).toEqual([]);
    const mAktiv = betrieb({ a1: { status: "aktiv" } });
    expect(veroeffentlichungsMitteilungen(mAktiv, { ym: YM, version: 4, diff: diffGeaendert, nachher: {},
      heute: "2099-05-10", am: JETZT.toISOString(), von: "p1", erste: false }).map((x) => x.personId)).toEqual(["a1"]);
  });

  it("veröffentlichte Tage sind keine Entwurfstage: die Zustellregel hält die Mitteilung nicht zurück", async () => {
    const m0 = betrieb();
    const r = await raum([m0]);
    await los(r, m0);
    const m = (await lesen(r)).bestand.mandanten[0];
    const [a] = fuer(m, "a1");
    expect(betrifftEntwurf(m, a, m.personen[0], "2099-05-10")).toBe(false);
  });

  it("ein Client kann eine n-pub-Mitteilung nicht ändern (Serverquelle bleibt bis auf gelesen)", async () => {
    const m0 = betrieb();
    const r = await raum([m0]);
    await los(r, m0);
    const m = (await lesen(r)).bestand.mandanten[0];
    const [a] = fuer(m, "a1");
    const client = { ...m, nachrichten: m.nachrichten.map((n) => (n.id === a.id ? { ...n, text: "anders", gelesen: true } : n)) };
    const v = mitteilungenVorfiltern(m, client).mandant;
    expect(v.nachrichten.find((n) => n.id === a.id)).toEqual({ ...a, gelesen: true });
  });
});

describe("P18-5 Abwesenheiten (Review W6b zu P18-4b)", () => {
  const abw = (personId, von, bis = von) => ({ id: `abw-${personId}-${von}`, personId, von, bis, art: "urlaub" });

  it("abwesender Tag fehlt in der eigenen Mitteilung; ist es der einzige, gibt es keine", async () => {
    const m0 = betrieb({ extra: { abwesenheiten: [abw("a1", "2099-05-12")] } });
    const r = await raum([m0]);
    const e = await los(r, m0);
    expect(e.status, JSON.stringify(e.daten)).toBe(200);
    const m = (await lesen(r)).bestand.mandanten[0];
    expect(fuer(m, "a1")).toEqual([]);
    expect(fuer(m, "b1")).toHaveLength(1);
    expect(m.veroeffentlichung[YM].verlauf.at(-1).empfaenger).toBe(1);
  });

  it("mit weiteren Tagen: nur die anwesenden Tage, kein Hinweis auf die Abwesenheit", () => {
    const m0 = betrieb({ extra: { abwesenheiten: [abw("a1", "2099-05-12")] } });
    const n = veroeffentlichungsMitteilungen(m0, { ym: YM, version: 4,
      diff: [{ person: "a1", tag: "2099-05-12", vorher: "-", nachher: "S" }, { person: "a1", tag: "2099-05-20", vorher: "F", nachher: "S" }],
      nachher: {}, heute: "2099-05-10", am: JETZT.toISOString(), von: "p1", erste: false });
    expect(n).toHaveLength(1);
    expect(n[0].text).toContain("Mi 20.05.: Früh → Spät");
    expect(n[0].text).not.toContain("12.05.");
    expect(n[0].text).not.toMatch(/urlaub|abwesen|krank/i);
  });

  it("Mitteilungen an andere verraten keine Abwesenheit", () => {
    const m0 = betrieb({ extra: { abwesenheiten: [abw("a1", "2099-05-12"), { ...abw("a1", "2099-05-13"), art: "krank" }] } });
    const n = veroeffentlichungsMitteilungen(m0, { ym: YM, version: 4,
      diff: [{ person: "a1", tag: "2099-05-12", vorher: "-", nachher: "S" }, { person: "b1", tag: "2099-05-13", vorher: "F", nachher: "-" }],
      nachher: {}, heute: "2099-05-10", am: JETZT.toISOString(), von: "p1", erste: false });
    expect(n.map((x) => x.personId)).toEqual(["b1"]);
    expect(JSON.stringify(n)).not.toMatch(/a1|Va1|Na1|urlaub|krank|abwesen/i);
  });

  it("erste Version: ganz abwesend im Rest des Monats — keine Mitteilung", () => {
    const m0 = betrieb({ erste: true, extra: { abwesenheiten: [abw("b1", "2099-05-11", "2099-05-31")] } });
    const nachher = aufgeloesterMonat(m0, YM);
    const diff = Object.entries(nachher).filter(([k]) => k.split("|")[1] > "2099-05-10")
      .map(([k, w]) => ({ person: k.split("|")[0], tag: k.split("|")[1], vorher: null, nachher: w }));
    const n = veroeffentlichungsMitteilungen(m0, { ym: YM, version: 1, diff, nachher, heute: "2099-05-10", am: JETZT.toISOString(), von: "p1", erste: true });
    expect(n.map((x) => x.personId)).toContain("a1");
    expect(n.map((x) => x.personId)).not.toContain("b1");   // kollision-ok: feste Personenkennung der Fixture, keine Zufalls-ID
  });
});

describe("P18-5 keine Mitteilung ohne Veröffentlichung", () => {
  it("Wiederherstellung: neue Version ohne Mitteilung", () => {
    const alt = betrieb();
    const neu = { ...alt, abweichungen: { "a1|2099-05-20": "S" }, veroeffentlichung: undefined, entwuerfe: undefined };
    const x = versionNachWiederherstellung(alt, neu, { am: JETZT.toISOString(), heute: "2099-05-10", sitzung: { person: "l1" } });
    expect(x.veroeffentlichung[YM].art).toBe("wiederherstellung");
    expect(pub(x)).toEqual([]);
  });

  it("Prüfmodus schreibt keine Mitteilung", async () => {
    const m0 = betrieb();
    const r = await raum([m0]);
    const e = await los(r, m0, { bestaetigt: false });
    expect(e.status).toBe(200);
    expect(e.zustellen).toBeUndefined();
    expect(pub((await lesen(r)).bestand.mandanten[0])).toEqual([]);
  });

  it("Absage (Konflikt): keine Mitteilung", async () => {
    const m0 = betrieb({ extra: { abweichungen: { "a1|2099-05-12": "F" } } });
    const r = await raum([m0]);
    const e = await los(r, m0);
    expect(e.daten.code).toBe("entwurf-konflikt");
    expect(pub((await lesen(r)).bestand.mandanten[0])).toEqual([]);
  });
});

describe("P18-5 Quelltext und Hinweis zur CENTRIC-Mitwirkung (8a offen)", () => {
  const quelle = (p) => readFileSync(path.join(WURZEL, p), "utf8");

  it("der Satz liegt bereit und erscheint in keiner Mitteilung", async () => {
    expect(typeof HINWEIS_MITWIRKUNG).toBe("string");
    expect(HINWEIS_MITWIRKUNG.length).toBeGreaterThan(20);
    const m0 = betrieb();
    const r = await raum([m0]);
    await los(r, m0);
    for (const n of pub((await lesen(r)).bestand.mandanten[0])) expect(`${n.titel} ${n.text}`).not.toContain("CENTRIC");
    /* P18-5 c: Erklärung und eine Verwendung, nur hinter MITWIRKUNG_HINWEIS_AUSGEBEN (aus; Test p18-5c). */
    const q = quelle("server/lib/plan-mitteilungen.mjs");
    expect(q.split("HINWEIS_MITWIRKUNG").length).toBe(3);
    expect(q).toContain("if (hinweisAusgeben === true && mitwirkung instanceof Set && mitwirkung.has(pid)) text = `${text} ${HINWEIS_MITWIRKUNG}`;");
  });

  it("die Route stellt nach dem Schreiben zu, nur mit der Konstante", () => {
    const d = quelle("server/funktionen/daten.mjs");
    const i = d.indexOf('pfad === "plan-veroeffentlichen"');
    expect(i).toBeGreaterThan(0);
    const block = d.slice(i, d.indexOf("\n      }\n", i));
    expect(d.slice(i - 40, i)).toMatch(/ENTWURFSMODELL_AN === true && $/);
    expect(block).toMatch(/eV\.zustellen/);
    expect(block).toMatch(/zustellen\(store, \{ raum: s\.bestand/);
  });

  it("nur Veröffentlichen und Sofortänderung (P18-8a) importieren die Mitteilungen", () => {
    /* Nur echte Importe zählen; ein Verweis im Kommentar (mitteilungen.mjs seit L-2) liest nichts. */
    const treffer = execSync("git grep -l plan-mitteilungen -- server src", { cwd: WURZEL, encoding: "utf8" }).trim().split("\n")
      .filter((f) => /from\s*["'][^"']*plan-mitteilungen\.mjs["']/.test(readFileSync(path.join(WURZEL, f), "utf8"))).sort();
    expect(treffer).toEqual(["server/lib/plan-sofort.mjs", "server/lib/plan-veroeffentlichen.mjs"]);
  });
});
