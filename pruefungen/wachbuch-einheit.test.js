/* ==========================================================================
   E-1 Wachbuch: Einheit eines Eintrags (Betreiberentscheidung 2026-12-03, Variante A)

   Die Einheit leitet der Server aus Objekt bzw. Posten ab; der Client kann sie nicht setzen. Objekte und Posten tragen dafür eine
   Einheitenzuordnung (`einheitId`, Sachfeld), gepflegt von Leitung und Planung auf dem vollen Schreibweg (wie die Objekte selbst).
     G1  Form: `einheitId` an Objekt und Posten zulässig (Kennung), sonst abgewiesen; Verweis nur auf eine Einheit des Betriebs.
     G2  Löschschutz: Eine Einheit, auf die ein Objekt oder Posten verweist, lässt sich nicht entfernen.
     G3  Ableitung (POST /api/wachbuch, wachbuchAnhaengen): Posten-Einheit vor Objekt-Einheit; Springer/Fremdeinsatz: maßgeblich ist
         der Posten, auf dem die Person an dem Tag eingeteilt ist, nicht ihre Stammeinheit; ohne (gültige) Zuordnung keine Einheit;
         mehrere Posten verschiedener Einheiten am Tag → Objekt-Einheit, sonst keine.
     G4  Nachtrag erbt die Einheit seines Ursprungseintrags (dieselbe Sichtbarkeit für die Schichtverantwortung).
     G5  Voller Schreibweg (PUT/Teilweg, wachbuchZusammen): eine vom Client gesetzte Einheit wird abgewiesen; sonst dieselbe Ableitung.
     G6  Alteinträge bleiben byte-gleich (keine nachträgliche Einheit), die Schichtverantwortung sieht nur Einträge ihrer Einheit.
   ========================================================================== */
import { describe, it, expect, vi } from "vitest";

vi.mock("../server/lib/branchenmodule.mjs", async (original) => {
  const echt = await original();
  return { ...echt, BRANCHENMODULE: Object.freeze(echt.BRANCHENMODULE.map((x) => (x.id === "wachbuch" ? Object.freeze({ ...x, status: "vorlaeufig" }) : x))) };
});

const { wachbuchAnhaengen } = await import("../server/lib/modul-wachbuchweg.mjs");
const { wachbuchZusammen, wachbuchSicht, wachbuchEinheit } = await import("../server/lib/modul-wachbuch.mjs");
const { pruefeObjekte, postenZusammen, objektEinheitenSchutz } = await import("../server/lib/modul-posten.mjs");
const { darfEintragen } = await import("../server/lib/modul-wege.mjs");
const { BRANCHENMODULE } = await import("../server/lib/branchenmodule.mjs");

const HEUTE = "2026-12-03";
const MITBEST = { grundlage: "Betriebsvereinbarung 1/2026 (synthetisch)", bestaetigtAm: "2026-11-01T08:00:00.000Z", bestaetigtVon: "l1" };
const kopie = (x) => JSON.parse(JSON.stringify(x));
const person = (id, rolle, einheit = "e1") => ({ id, vorname: `V${id}`, nachname: `N${id}`, rolle, bereich: einheit, status: "aktiv",
  zugehoerigkeit: [{ ab: "2020-01-01", einheitId: einheit }] });
const betrieb = ({ objekte, plan } = {}) => ({
  id: "m1", name: "Wache Nord", pakete: ["sicherheit"],
  einheiten: [{ id: "e1", name: "Team 1" }, { id: "e2", name: "Team 2" }],
  personen: [person("l1", "leitung"), person("p1", "planer"), person("a1", "mitarbeiter", "e1"), person("a2", "mitarbeiter", "e2")],
  objekte: objekte || [
    { id: "o1", name: "Objekt Nord", einheitId: "e1", posten: [{ id: "po1", name: "Tor" }, { id: "po2", name: "Halle", einheitId: "e2" }] },
    { id: "o2", name: "Objekt Süd", posten: [{ id: "po3", name: "Pforte" }] },
    { id: "o3", name: "Objekt Ost", einheitId: "e9", posten: [{ id: "po4", name: "Rampe" }] },
  ],
  postenPlan: plan || { [`a1|${HEUTE}`]: "po1", [`a2|${HEUTE}`]: "po1", [`l1|${HEUTE}`]: "po2", [`p1|${HEUTE}`]: "po3" },
  wachbuch: {},
  einstellungen: { branchenmodule: { wachbuch: { an: true, mitbestimmung: { ...MITBEST } } } },
});
const eintrag = (extra = {}) => ({ datum: HEUTE, uhrzeit: "08:15", objektId: "o1", art: "kontrollgang", text: "Rundgang ohne Befund (synthetisch)", ...extra });
const O = (id = "wb-servererzeugt1") => ({ jetzt: "2026-12-03T09:00:00.000Z", id, heute: HEUTE, liste: BRANCHENMODULE });
const anhaengen = (m, wer, rolle, e, id) => wachbuchAnhaengen(m, { personId: wer, rolle }, e, O(id));

describe("E-1 Wachbuch: Einheit aus Objekt bzw. Posten", () => {
  it("G1: Form und Verweis der Einheitenzuordnung an Objekt und Posten", () => {
    expect(pruefeObjekte(betrieb().objekte)).toBeNull();
    expect(pruefeObjekte([{ id: "o1", name: "N", einheitId: 7, posten: [] }])).toMatch(/Einheit/);
    expect(pruefeObjekte([{ id: "o1", name: "N", posten: [{ id: "p", name: "P", einheitId: "" }] }])).toMatch(/Einheit/);
    const alt = betrieb({ objekte: [{ id: "o1", name: "N", posten: [] }] });
    const ok = { ...alt, objekte: [{ id: "o1", name: "N", einheitId: "e2", posten: [{ id: "p", name: "P", einheitId: "e1" }] }] };
    expect(postenZusammen(ok, alt).grund).toBeUndefined();
    const fremd = { ...alt, objekte: [{ id: "o1", name: "N", einheitId: "e7", posten: [] }] };
    expect(postenZusammen(fremd, alt).grund).toMatch(/Einheit/);
    const fremdP = { ...alt, objekte: [{ id: "o1", name: "N", posten: [{ id: "p", name: "P", einheitId: "e7" }] }] };
    expect(postenZusammen(fremdP, alt).grund).toMatch(/Einheit/);
  });

  it("G2: Löschschutz — eine zugeordnete Einheit lässt sich nicht entfernen", () => {
    const alt = betrieb();
    expect(objektEinheitenSchutz({ ...alt, einheiten: [{ id: "e1" }] }, alt).grund).toMatch(/Team 2|e2/);
    expect(objektEinheitenSchutz({ ...alt, einheiten: [{ id: "e2" }] }, alt).grund).toMatch(/Team 1|e1/);
    const ohne = betrieb({ objekte: [{ id: "o2", name: "S", posten: [{ id: "po3", name: "P" }] }] });
    expect(objektEinheitenSchutz({ ...ohne, einheiten: [{ id: "e1" }] }, ohne).grund).toBeUndefined();
  });

  it("G3: Ableitung — Posten vor Objekt, Springer nach Posten, ohne Zuordnung keine Einheit", () => {
    const m = betrieb();
    /* a1 (Stamm e1) auf po1 (ohne eigene Einheit) → Objekt-Einheit e1. */
    expect(anhaengen(m, "a1", "mitarbeiter", eintrag()).eintrag.einheitId).toBe("e1");
    /* a2 (Stamm e2) als Springer auf po1 von o1 → e1 (Objekt), nicht die Stammeinheit. */
    expect(anhaengen(m, "a2", "mitarbeiter", eintrag()).eintrag.einheitId).toBe("e1");
    /* l1 auf po2 (Posten-Einheit e2) → e2. */
    expect(anhaengen(m, "l1", "leitung", eintrag()).eintrag.einheitId).toBe("e2");
    /* p1 auf po3 von o2 ohne Zuordnung → keine Einheit. */
    expect("einheitId" in anhaengen(m, "p1", "planer", eintrag({ objektId: "o2" })).eintrag).toBe(false);
    /* Verweis auf eine unbekannte Einheit (Altbestand) → keine Einheit. */
    const m3 = betrieb({ plan: { [`a1|${HEUTE}`]: "po4" } });
    expect("einheitId" in anhaengen(m3, "a1", "mitarbeiter", eintrag({ objektId: "o3" })).eintrag).toBe(false);
    /* Postenwechsel am Tag über zwei Einheiten → Objekt-Einheit. */
    const plan = { [`a1|${HEUTE}`]: [{ ab: null, posten: "po1" }, { ab: "12:00", posten: "po2" }] };
    expect(wachbuchEinheit({ ...betrieb(), postenPlan: plan }, { objektId: "o1", datum: HEUTE, person: "a1" })).toBe("e1");
    expect(wachbuchEinheit({ ...betrieb(), postenPlan: plan, objekte: [{ id: "o1", name: "N", posten: [{ id: "po1", name: "T", einheitId: "e1" },
      { id: "po2", name: "H", einheitId: "e2" }] }] }, { objektId: "o1", datum: HEUTE, person: "a1" })).toBeNull();
  });

  it("G4: ein Nachtrag erbt die Einheit seines Ursprungseintrags", () => {
    const r1 = anhaengen(betrieb(), "a1", "mitarbeiter", eintrag(), "wb-ursprung01");
    expect(r1.eintrag.einheitId).toBe("e1");
    const r2 = anhaengen(r1.mandant, "a1", "mitarbeiter", eintrag({ text: "Nachtrag (synthetisch)", nachtragZu: "wb-ursprung01" }), "wb-nachtrag01");
    expect(r2.eintrag.einheitId).toBe("e1");
    /* Ursprung ohne Einheit (Alteintrag) → Nachtrag ohne Einheit, auch wenn das Objekt inzwischen eine hat. */
    const alt = betrieb();
    alt.wachbuch = { [`wb-alt000001|${HEUTE}`]: { id: "wb-alt000001", ...eintrag(), vonId: "a1", erfasst: "2026-12-03T07:00:00.000Z" } };
    const r3 = anhaengen(alt, "a1", "mitarbeiter", eintrag({ text: "Nachtrag (synthetisch)", nachtragZu: "wb-alt000001" }), "wb-nachtrag02");
    expect("einheitId" in r3.eintrag).toBe(false);
  });

  it("G5: voller Schreibweg — Einheit vom Client abgewiesen, sonst abgeleitet", () => {
    const alt = betrieb();
    const ktx = { person: "l1", jetzt: "2026-12-03T09:00:00.000Z", darfEintragen: darfEintragen(alt), geloescht: [], einheiten: alt.einheiten, heute: HEUTE };
    const neu = (e) => ({ ...alt, wachbuch: { [`wb-voll000001|${HEUTE}`]: { id: "wb-voll000001", ...e } } });
    expect(wachbuchZusammen(alt, neu(eintrag({ einheitId: "e1" })), ktx).grund).toMatch(/Einheit/);
    const r = wachbuchZusammen(alt, neu(eintrag()), ktx);
    expect(r.grund).toBeUndefined();
    expect(r.mandant.wachbuch[`wb-voll000001|${HEUTE}`]).toEqual({ id: "wb-voll000001", ...eintrag(), vonId: "l1", erfasst: "2026-12-03T09:00:00.000Z", einheitId: "e2" });
  });

  it("G5b: voller Schreibweg — Ursprung und Nachtrag in einer Übermittlung: der Nachtrag erbt die abgeleitete Einheit", () => {
    const alt = betrieb();
    const ktx = { person: "l1", jetzt: "2026-12-03T09:00:00.000Z", darfEintragen: darfEintragen(alt), geloescht: [], einheiten: alt.einheiten, heute: HEUTE };
    /* Nachtrag zuerst (Schlüsselreihenfolge darf keine Rolle spielen). */
    const wb = { [`wb-nach000001|${HEUTE}`]: { id: "wb-nach000001", ...eintrag({ text: "Nachtrag (synthetisch)", nachtragZu: "wb-urs0000001" }) },
      [`wb-urs0000001|${HEUTE}`]: { id: "wb-urs0000001", ...eintrag() } };
    const r = wachbuchZusammen(alt, { ...alt, wachbuch: wb }, ktx);
    expect(r.grund).toBeUndefined();
    expect(r.mandant.wachbuch[`wb-urs0000001|${HEUTE}`].einheitId).toBe("e2");
    expect(r.mandant.wachbuch[`wb-nach000001|${HEUTE}`].einheitId).toBe("e2");
  });

  it("G6: Alteinträge bleiben byte-gleich; die Schichtverantwortung sieht nur Einträge ihrer Einheit", () => {
    const m = betrieb();
    const altEintrag = { id: "wb-alt000001", ...eintrag(), vonId: "a1", erfasst: "2026-12-02T07:00:00.000Z" };
    m.wachbuch = { [`wb-alt000001|${HEUTE}`]: kopie(altEintrag) };
    const r = anhaengen(m, "l1", "leitung", eintrag(), "wb-neu0000001");
    expect(r.mandant.wachbuch[`wb-alt000001|${HEUTE}`]).toEqual(altEintrag);
    expect(wachbuchSicht(r.mandant.wachbuch, { zugriff: "einheit", eigeneEinheit: "e2" }).map((x) => x.id)).toEqual(["wb-neu0000001"]);
    expect(wachbuchSicht(r.mandant.wachbuch, { zugriff: "einheit", eigeneEinheit: "e1" })).toEqual([]);
  });
});
