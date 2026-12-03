/* ==========================================================================
   Personenbezug im Bereichsprotokoll bei Löschung (Art. 17 DSGVO) — Lücke 1 aus der E-2-Klarstellung (2026-12-03)

   A4 „dauerhaft“ hebt die Löschpflicht für Personendaten nicht auf. Die Einträge und Vermerke des Bereichsprotokolls bleiben als
   Nachweis (Tag, Bereich, Anzahl, Zeitpunkt), nur die Kennung der Person wird pseudonymisiert — mit dem vorhandenen Verfahren der
   Löschvermerke (loeschvermerkHash: HMAC mit dem Schlüssel aus CENTRIC_PFEFFER, sonst SHA-256), keine zweite Logik.
     P1  Reine Funktion, Personen: zuordnungen[].person und `von` (Zuordnungseinträge, Lücken- und Archivvermerke) werden zum
         Pseudonym; Tag, vorher/nachher, Anzahl, Zeitpunkte bleiben; andere Personen und andere Arten unverändert; wiederholbar
         (zweiter Lauf ändert nichts); dasselbe Pseudonym je Betrieb und Person, ein anderes in einem anderen Betrieb.
     P2  Reine Funktion, Paare Person|Tag (Ausnahmeweg): nur die Zeilen dieses Tages; `von` bleibt.
     P3  Ausnahmeweg Art. 17 über den echten Schreibweg (zusammenfuehren): Zeilen des gelöschten Person|Tag pseudonym, Rest gleich.
     P4  Anonymisieren einer Person durch die Leitung (voller Schreibweg): alle ihre Zeilen und ihr `von` pseudonym.
     P5  Datenschutzlauf: nach raeumen dieselbe Funktion (statisch belegt).
     P6  H-1 (W10, 2026-12-03): Maßgeblich ist der GESPEICHERTE Stand. Ein im Rumpf gesetztes `anonym: true` pseudonymisiert nichts;
         Planung darf `anonym` gar nicht setzen (abgewiesen), Leitung und Kundenrolle (org.edit) schon — die Pseudonymisierung
         folgt erst beim nächsten vollen Speichern.
     P7  Der Wechsel anonym true → false wird abgewiesen (jede Rolle).
     P8  L-12: Ohne CENTRIC_PFEFFER kein (durch Durchprobieren auflösbares) Pseudonym: Die Funktion lässt alles stehen und meldet
         `offen`; der Ausnahmeweg Art. 17 auf den Bereichsplan wird abgewiesen (fail-closed).
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { readFileSync } from "node:fs";
import { bereichsprotokollPseudonymisieren, personPseudonym, PSEUDONYM_PRAEFIX } from "../server/lib/modulschreibwege.mjs";
import { BRANCHENMODULE, BEREICH_PROTOKOLL_ART, BEREICH_ARCHIV_ART, BEREICH_LUECKE_ART } from "../server/lib/branchenmodule.mjs";
import { zusammenfuehren, bestandFuerRolle } from "../server/lib/rechte.mjs";
import { branchenbestand, SITZUNGEN } from "./hilfen/branchenbetrieb.mjs";

const MO = "2026-11-02", DI = "2026-11-03";
const AKTIV = BRANCHENMODULE.map((x) => (x.id === "bereichsplan" ? { ...x, status: "vorlaeufig" } : x));
const kopie = (x) => JSON.parse(JSON.stringify(x));
const GEHEIM = Buffer.alloc(32, 7);
const PROTOKOLL = Object.freeze([
  { art: "eingeschaltet", modul: "bereichsplan", am: "2026-10-01T08:00:00.000Z", von: "a1" },
  { art: BEREICH_PROTOKOLL_ART, modul: "bereichsplan", am: "2026-11-02T08:00:00.000Z", von: "s1", einheit: "e1", anzahl: 3,
    zuordnungen: [{ person: "a1", tag: MO, vorher: null, nachher: "b1" }, { person: "a1", tag: DI, vorher: null, nachher: "b2" },
      { person: "x2", tag: MO, vorher: "b1", nachher: null }] },
  { art: BEREICH_PROTOKOLL_ART, modul: "bereichsplan", am: "2026-11-03T08:00:00.000Z", von: "a1", einheit: "e1", anzahl: 1,
    zuordnungen: [{ person: "x2", tag: DI, vorher: null, nachher: "b1" }] },
  { art: BEREICH_LUECKE_ART, modul: "bereichsplan", am: "2026-11-04T08:00:00.000Z", rolle: "leitung", von: "a1", anzahl: 1 },
  { art: BEREICH_ARCHIV_ART, modul: "bereichsplan", am: "2026-11-05T08:00:00.000Z", von: "a1", anzahl: 1, bytes: 10,
    pruefsumme: "0".repeat(64), erster: "2026-11-01T08:00:00.000Z", letzter: "2026-11-01T08:00:00.000Z" },
]);
const betrieb = (id = "m1") => ({ id, einstellungen: { modulprotokoll: kopie(PROTOKOLL) } });

/* Synthetischer Serverschlüssel nur für diese Datei (ohne ihn pseudonymisiert der Server nicht, P8). */
const PFEFFER_VORHER = process.env.CENTRIC_PFEFFER;
beforeAll(() => { process.env.CENTRIC_PFEFFER = "pruef-pfeffer-synthetisch-art17"; });
afterAll(() => { if (PFEFFER_VORHER === undefined) delete process.env.CENTRIC_PFEFFER; else process.env.CENTRIC_PFEFFER = PFEFFER_VORHER; });

describe("Bereichsprotokoll: Personenbezug bei Löschung (Art. 17)", () => {
  it("P1: Personen — Zeilen und `von` pseudonym, Nachweis bleibt, andere unverändert, wiederholbar", () => {
    const ps = personPseudonym("m1", "a1", GEHEIM);
    expect(ps.startsWith(PSEUDONYM_PRAEFIX)).toBe(true);
    /* Das Pseudonym nennt die Kennung nicht — geprüft mit einer langen Kennung, die kein Hashwert zufällig enthält. */
    const langeKennung = "person-klartext-a1-art17";
    expect(personPseudonym("m1", langeKennung, GEHEIM)).not.toContain(langeKennung);
    expect(personPseudonym("m1", "a1", GEHEIM)).toBe(ps);
    expect(personPseudonym("m2", "a1", GEHEIM)).not.toBe(ps);
    const r = bereichsprotokollPseudonymisieren(betrieb(), { personen: ["a1"] }, GEHEIM);
    const l = r.mandant.einstellungen.modulprotokoll;
    expect(l[0]).toEqual(PROTOKOLL[0]);                          // andere Art: unverändert (keine Zuordnung)
    expect(l[1]).toEqual({ ...PROTOKOLL[1], zuordnungen: [{ ...PROTOKOLL[1].zuordnungen[0], person: ps },
      { ...PROTOKOLL[1].zuordnungen[1], person: ps }, PROTOKOLL[1].zuordnungen[2]] });
    expect(l[2]).toEqual({ ...PROTOKOLL[2], von: ps });
    expect(l[3]).toEqual({ ...PROTOKOLL[3], von: ps });
    expect(l[4]).toEqual({ ...PROTOKOLL[4], von: ps });
    expect(r.anzahl).toBe(5);
    expect(JSON.stringify(l.slice(1))).not.toMatch(/"a1"/);
    const zweit = bereichsprotokollPseudonymisieren(r.mandant, { personen: ["a1"] }, GEHEIM);
    expect(zweit.anzahl).toBe(0);
    expect(zweit.mandant).toBe(r.mandant);
    expect(bereichsprotokollPseudonymisieren(betrieb(), { personen: [] }, GEHEIM).anzahl).toBe(0);
  });

  it("P2: Paare Person|Tag — nur die Zeilen dieses Tages, `von` bleibt", () => {
    const ps = personPseudonym("m1", "a1", GEHEIM);
    const r = bereichsprotokollPseudonymisieren(betrieb(), { paare: [`a1|${MO}`] }, GEHEIM);
    const l = r.mandant.einstellungen.modulprotokoll;
    expect(l[1].zuordnungen).toEqual([{ ...PROTOKOLL[1].zuordnungen[0], person: ps }, PROTOKOLL[1].zuordnungen[1], PROTOKOLL[1].zuordnungen[2]]);
    expect(l.filter((_, i) => i !== 1)).toEqual(kopie(PROTOKOLL).filter((_, i) => i !== 1));
    expect(r.anzahl).toBe(1);
  });

  it("P3: Ausnahmeweg Art. 17 (zusammenfuehren) — Zeilen des gelöschten Person|Tag pseudonym, Rest gleich", () => {
    const g = branchenbestand({ pakete: ["pflege"], branchenmodule: { bereichsplan: { an: false, eingeschaltetAm: "2026-10-01T08:00:00.000Z",
      geaendertAm: "2026-10-01T08:00:00.000Z", geaendertVon: "l1" } } });
    const m = g.mandanten[0];
    m.einheiten = [{ id: "e1", versatzTage: 0, bereiche: [{ id: "b1", name: "Nord" }, { id: "b2", name: "Süd" }] }];
    m.personen.push({ ...m.personen[0], id: "x2", rolle: "mitarbeiter", bereich: "e1" });
    m.bereichsPlan = { [`a1|${MO}`]: "b1", [`a1|${DI}`]: "b2" };
    m.einstellungen.modulprotokoll = kopie(PROTOKOLL);
    const s = kopie(bestandFuerRolle(g, SITZUNGEN.LT));
    delete s.mandanten[0].bereichsPlan[`a1|${MO}`];
    s.mandanten[0].moduldatenAusnahme = { modul: "bereichsplan", art: "loeschung", grund: "art17", eintraege: { bereichsPlan: [`a1|${MO}`] } };
    const r = zusammenfuehren(g, s, SITZUNGEN.LT, { liste: AKTIV });
    expect(r.verweigert, r.verweigert).toBeFalsy();
    const l = r.mandanten[0].einstellungen.modulprotokoll;
    const ps = personPseudonym("m1", "a1");
    expect(l[1].zuordnungen).toEqual([{ ...PROTOKOLL[1].zuordnungen[0], person: ps }, PROTOKOLL[1].zuordnungen[1], PROTOKOLL[1].zuordnungen[2]]);
    expect(l.slice(2, 5)).toEqual(kopie(PROTOKOLL.slice(2)));
    expect(l.at(-1)).toMatchObject({ art: "moduldaten-loeschung", modul: "bereichsplan", feld: "bereichsPlan", anzahl: 1 });
  });

  it("P4: Leitung anonymisiert eine Person (voller Schreibweg) — beim nächsten vollen Speichern alle ihre Zeilen und ihr `von` pseudonym", () => {
    const g = branchenbestand({ pakete: ["pflege"], branchenmodule: { bereichsplan: { an: true } } });
    g.mandanten[0].einstellungen.modulprotokoll = kopie(PROTOKOLL);
    const s = kopie(bestandFuerRolle(g, SITZUNGEN.LT));
    const p = s.mandanten[0].personen.find((x) => x.id === "a1");
    Object.assign(p, { vorname: "", nachname: "Ausgeschieden a1", anonym: true });
    const r0 = zusammenfuehren(g, s, SITZUNGEN.LT, { liste: AKTIV });
    expect(r0.verweigert, r0.verweigert).toBeFalsy();
    expect(r0.mandanten[0].personen.find((x) => x.id === "a1").anonym).toBe(true);
    expect(r0.mandanten[0].einstellungen.modulprotokoll).toEqual(kopie(PROTOKOLL));   // erst gespeichert, dann pseudonym
    const r = zusammenfuehren(r0, kopie(bestandFuerRolle(r0, SITZUNGEN.LT)), SITZUNGEN.LT, { liste: AKTIV });
    expect(r.verweigert, r.verweigert).toBeFalsy();
    const l = r.mandanten[0].einstellungen.modulprotokoll;
    const ps = personPseudonym("m1", "a1");
    expect(l.filter((x) => x.modul === "bereichsplan" && x.art !== "eingeschaltet").every((x) => x.von === ps || x.von === "s1")).toBe(true);
    expect(l[1].zuordnungen.map((z) => z.person)).toEqual([ps, ps, "x2"]);
    expect(l[1].zuordnungen.map((z) => [z.tag, z.vorher, z.nachher])).toEqual(PROTOKOLL[1].zuordnungen.map((z) => [z.tag, z.vorher, z.nachher]));
    /* Ohne Anonymisierung: nichts pseudonymisiert. */
    const s2 = kopie(bestandFuerRolle(g, SITZUNGEN.LT));
    s2.mandanten[0].name = "Umbenannt";
    const r2 = zusammenfuehren(g, s2, SITZUNGEN.LT, { liste: AKTIV });
    expect(r2.mandanten[0].einstellungen.modulprotokoll).toEqual(kopie(PROTOKOLL));
  });

  it("P5: der Datenschutzlauf wendet nach raeumen dieselbe Funktion an", () => {
    const t = readFileSync("server/lib/datenschutzlauf.mjs", "utf8");
    expect(t).toMatch(/bereichsprotokollAnonymePseudonymisieren\(/);
  });

  it("P6: H-1 — nur gespeichertes `anonym` zählt; Planung darf es nicht setzen, Leitung und Kundenrolle schon", () => {
    const g = branchenbestand({ pakete: ["pflege"], branchenmodule: { bereichsplan: { an: true } } });
    g.mandanten[0].einstellungen.modulprotokoll = kopie(PROTOKOLL);
    const nurFlag = (sitz) => {
      const s = kopie(bestandFuerRolle(g, sitz));
      s.mandanten[0].personen.find((x) => x.id === "a1").anonym = true;
      return zusammenfuehren(g, s, sitz, { liste: AKTIV });
    };
    const rp = nurFlag(SITZUNGEN.PL);
    expect(rp.verweigert).toMatch(/anonym/i);
    for (const sitz of [SITZUNGEN.LT, SITZUNGEN.KD]) {
      const r = nurFlag(sitz);
      expect(r.verweigert, `${sitz.rolle}: ${r.verweigert}`).toBeFalsy();
      expect(r.mandanten[0].einstellungen.modulprotokoll, sitz.rolle).toEqual(kopie(PROTOKOLL));
    }
  });

  it("P7: anonym true → false wird abgewiesen (jede Rolle)", () => {
    const g = branchenbestand({ pakete: ["pflege"], branchenmodule: { bereichsplan: { an: true } } });
    g.mandanten[0].personen.find((x) => x.id === "a1").anonym = true;
    for (const sitz of [SITZUNGEN.LT, SITZUNGEN.KD, SITZUNGEN.PL]) {
      for (const wert of [false, undefined]) {
        const s = kopie(bestandFuerRolle(g, sitz));
        const p = s.mandanten[0].personen.find((x) => x.id === "a1");
        if (wert === undefined) delete p.anonym; else p.anonym = wert;
        const r = zusammenfuehren(g, s, sitz, { liste: AKTIV });
        expect(r.verweigert, `${sitz.rolle} ${String(wert)}`).toMatch(/anonym/i);
      }
    }
  });

  it("P8: L-12 — ohne Serverschlüssel kein Pseudonym (offen gemeldet), Ausnahmeweg Art. 17 abgewiesen", () => {
    const r = bereichsprotokollPseudonymisieren(betrieb(), { personen: ["a1"] }, null);
    expect(r.anzahl).toBe(0);
    expect(r.offen).toBe(5);
    expect(r.mandant.einstellungen.modulprotokoll).toEqual(kopie(PROTOKOLL));
    const vorher = process.env.CENTRIC_PFEFFER;
    delete process.env.CENTRIC_PFEFFER;
    try {
      const g = branchenbestand({ pakete: ["pflege"], branchenmodule: { bereichsplan: { an: false, eingeschaltetAm: "2026-10-01T08:00:00.000Z",
        geaendertAm: "2026-10-01T08:00:00.000Z", geaendertVon: "l1" } } });
      const m = g.mandanten[0];
      m.einheiten = [{ id: "e1", versatzTage: 0, bereiche: [{ id: "b1", name: "Nord" }, { id: "b2", name: "Süd" }] }];
      m.bereichsPlan = { [`a1|${MO}`]: "b1" };
      m.einstellungen.modulprotokoll = kopie(PROTOKOLL);
      const s = kopie(bestandFuerRolle(g, SITZUNGEN.LT));
      delete s.mandanten[0].bereichsPlan[`a1|${MO}`];
      s.mandanten[0].moduldatenAusnahme = { modul: "bereichsplan", art: "loeschung", grund: "art17", eintraege: { bereichsPlan: [`a1|${MO}`] } };
      expect(zusammenfuehren(g, s, SITZUNGEN.LT, { liste: AKTIV }).verweigert).toMatch(/CENTRIC_PFEFFER|Serverschlüssel/);
    } finally { process.env.CENTRIC_PFEFFER = vorher; }
  });
});
