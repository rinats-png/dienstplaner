/* ==========================================================================
   P41 — WP-48.9 Stream-/JSON-Bytes- & Integer-Index-IstEinfrieren-Parität

   Prüft byte-gleiche Korrektheit und Grenzverhalten der Wave-25Q-Optimierungen:
     1. `nachgeben.mjs` (`jsonSchritte`, `jsonBytesSchritte`, `jsonStrom`):
        Tiefe-1-Blattsammlungen (`kleinBlatt`, z. B. `markierungen: []` und
        `["offline", "warn"]`), `toJSON` auf Tiefe 1, `BigInt` (`TypeError`),
        Zyklus auf Tiefe 1 (`TypeError`), dünnbesetztes Array `[1, , 3]`,
        `Object.create(null)`-Kind, einzelnes Ersatzzeichen `\ud800`,
        `undefined`/`Symbol`/`Function` in Tiefe-1-Objekt und -Array, sowie
        früher `cancel()`-Abbruch.
     2. `isteinfrieren.mjs` (`planTagSchnell`, `monatsFeldJePerson`,
        `einheitDienstMonat`, `daDauer`): exakte Tiefenparität (mit vs. ohne
        eingefrorene `monatsTeile`-Scherben) auf März-/Oktober-Zeitumstellung
        (`2026-03`, `2026-10`), `person.id` mit `"|"`, `ungeplant: true`
        bestätigter Erfassung an freiem Tag, bestätigter abweichender vs.
        `istGleichDa`-Erfassung, Mehreinheiten-Zyklusversatz und unterjähriger
        `schichtmodellWirkungAm`.
     3. `bestand.mjs` (`scherbeEintragVon`): Null-Slice-Monatsprüfung über
        `bestandLesenAuswahlStreng` / `hatMonatsTeile` für saubere Scherbe,
        fremden Monatsschlüssel, undatierten Schlüssel und ungültiges `s.monat`.
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { mkdtemp, rm, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { createHash } from "node:crypto";
import path from "node:path";

import { jsonSchritte, jsonBytesSchritte, jsonStrom, synchron, inHaeppchen, monatsTeileMerken, hatMonatsTeile } from "../server/lib/nachgeben.mjs";
import { istEinfrieren } from "../server/lib/isteinfrieren.mjs";
import { sollServerSetzen } from "../server/lib/monatssoll.mjs";
import { schichtmodellWirkungSetzen, schichtmodellStichtagSetzen, schichtfolgeServerSetzen } from "../server/lib/fachpruefung.mjs";
import { MONATSFELDER, scherbenSchluessel } from "../server/lib/scherben.mjs";
import { dateiname } from "../server/lib/ablage.mjs";
import { lastBestand } from "../werkzeug/wp48-lastdaten.mjs";

const text = (wert) => {
  const teile = [];
  synchron(jsonSchritte(wert, (s) => { teile.push(s); }));
  return teile.join("");
};

const stromText = async (wert, o) => new Response(jsonStrom(wert, o)).text();

function tiefEinfrieren(x) {
  if (!x || typeof x !== "object" || Object.isFrozen(x)) return x;
  Object.freeze(x);
  if (Array.isArray(x)) {
    for (let i = 0; i < x.length; i += 1) tiefEinfrieren(x[i]);
  } else {
    for (const k of Object.keys(x)) tiefEinfrieren(x[k]);
  }
  return x;
}

function mitMonatsTeilen(mandant) {
  const klon = structuredClone(mandant);
  for (const feld of MONATSFELDER) {
    const obj = klon[feld];
    if (!obj || typeof obj !== "object" || Array.isArray(obj)) continue;
    const nachMonat = new Map();
    for (const k of Object.keys(obj)) {
      const sep = k.indexOf("|");
      if (sep < 0 || k.length < sep + 8) continue;
      const mon = k.slice(sep + 1, sep + 8);
      if (!/^\d{4}-\d{2}$/.test(mon)) continue;
      let teil = nachMonat.get(mon);
      if (!teil) { teil = {}; nachMonat.set(mon, teil); }
      teil[k] = obj[k];
    }
    for (const teil of nachMonat.values()) tiefEinfrieren(teil);
    Object.freeze(obj);
    monatsTeileMerken(obj, nachMonat);
  }
  return klon;
}

describe("P41: nachgeben.mjs jsonSchritte / jsonBytesSchritte / jsonStrom Parität", () => {
  it("stempel-/erfassung-ähnliche Tiefe-1-Blätter sind byte-gleich zu JSON.stringify & Buffer.byteLength", async () => {
    const probe = {
      stempel: {
        "p1|2026-10-01": { start: "06:00", ende: "14:30", markierungen: [], geo: { lat: 52.5, lon: 13.4, ok: true } },
        "p2|2026-10-02": { start: "22:00", ende: "06:00", markierungen: ["offline", "warn"], notiz: "Zoë € 😀 \ud800" },
        "p3|2026-10-03": { werte: [1, 2, 3, null, false, true, "x\"y\\z"], leer: {} },
      },
      liste: [
        { markierungen: [], n: 1 },
        ["a", "b", 3, null, true],
        Object.assign(Object.create(null), { k: "null-proto", z: 42 }),
      ],
      ohneProtoKind: {
        a: Object.assign(Object.create(null), { eins: 1, zwei: "2" }),
      },
    };
    const soll = JSON.stringify(probe);
    expect(text(probe)).toBe(soll);
    expect(await stromText(probe)).toBe(soll);
    expect(synchron(jsonBytesSchritte(probe))).toBe(Buffer.byteLength(soll, "utf8"));
    expect(await inHaeppchen(jsonBytesSchritte(probe))).toBe(Buffer.byteLength(soll, "utf8"));
  });

  it("Tiefe-1-Sonderfälle (toJSON, undefined/Symbol/Function, dünnbesetztes Array, BigInt, Zyklus) verhalten sich exakt wie JSON.stringify", async () => {
    const spärlich = [1, , 3];
    const sonder = {
      toJsonObj: { kind: { toJSON: (k) => `j:${k}` } },
      toJsonArr: [{ toJSON: () => [1, 2] }],
      ausgelassenObj: { kind: { a: 1, u: undefined, s: Symbol("x"), f: () => 1 } },
      ausgelassenArr: { kind: [1, undefined, Symbol("y"), () => 2, null] },
      spärlichObj: { kind: spärlich },
      spärlichArr: [spärlich],
      nullProto: { kind: Object.assign(Object.create(null), { b: 2, a: undefined }) },
      surrogat: { kind: ["\ud800", "\udc00a", "  "] },
      ueberTiefe: { kind: Array.from({ length: 20 }, (_, i) => i) },
    };
    const soll = JSON.stringify(sonder);
    expect(text(sonder)).toBe(soll);
    expect(await stromText(sonder)).toBe(soll);
    expect(synchron(jsonBytesSchritte(sonder))).toBe(Buffer.byteLength(soll, "utf8"));

    // BigInt auf Tiefe 1 muss TypeError werfen
    expect(() => text({ a: { b: 1n } })).toThrow(TypeError);
    expect(() => text({ a: [1n] })).toThrow(TypeError);
    expect(() => synchron(jsonBytesSchritte({ a: { b: 1n } }))).toThrow(TypeError);

    // Zyklus auf Tiefe 1 (Selbstverweis und Verweis auf Elternteil) muss TypeError werfen
    const selbst = {};
    selbst.ref = selbst;
    expect(() => text({ kind: selbst })).toThrow(TypeError);
    const elter = { name: "e" };
    const kind = { back: elter };
    elter.kind = kind;
    expect(() => text(elter)).toThrow(TypeError);
    expect(() => text([elter])).toThrow(TypeError);
  });

  it("jsonBytesSchritte bündelt große Ausgaben über 16 KiB korrekt und byte-gleich", async () => {
    const gross = {
      eintraege: Object.fromEntries(Array.from({ length: 600 }, (_, i) => [
        `p${i % 40}|2026-10-${String((i % 28) + 1).padStart(2, "0")}`,
        { start: "06:00", ende: "14:00", markierungen: i % 3 === 0 ? [] : ["offline", "warn"], notiz: `Schicht € äöü #${i}` },
      ])),
    };
    const soll = JSON.stringify(gross);
    expect(text(gross)).toBe(soll);
    expect(await stromText(gross)).toBe(soll);
    expect(await inHaeppchen(jsonBytesSchritte(gross))).toBe(Buffer.byteLength(soll, "utf8"));
  });

  it("cancel() beendet jsonStrom frühzeitig vor Durchlauf aller Elemente", async () => {
    let gelesen = 0;
    const quelle = {
      zeilen: Array.from({ length: 4000 }, (_, i) => ({
        get wert() { gelesen += 1; return i; },
        markierungen: [],
      })),
    };
    const leser = jsonStrom(quelle, { stueckZeichen: 256 }).getReader();
    await leser.read();
    await leser.cancel();
    const stand = gelesen;
    await new Promise((r) => setTimeout(r, 20));
    expect(gelesen).toBe(stand);
    expect(gelesen).toBeLessThan(4000);
  });
});

describe("P41: isteinfrieren.mjs Integer-Index-Parität", () => {
  it("erzeugt tiefengleiches Ergebnis (mit vs. ohne monatsTeile) für März-/Oktober-DST, pipe-ID, ungeplant, istGleichDa und Mehreinheiten", () => {
    const basis = lastBestand(12, 12);
    const m = structuredClone(basis.mandanten[0]);
    m.einheiten = [
      { id: "e1", name: "Nord", versatzTage: 0 },
      { id: "e2", name: "Süd", versatzTage: 3 },
    ];
    m.dienstarten = [
      { id: "F", name: "Früh", kurz: "F", start: "06:00", ende: "14:30", pause: 30, mindest: { mo_do: 0, fr: 0, sa: 0, so: 0 } },
      { id: "S", name: "Spät", kurz: "S", start: "14:00", ende: "22:30", pause: 30, mindest: { mo_do: 0, fr: 0, sa: 0, so: 0 } },
      { id: "N", name: "Nacht", kurz: "N", start: "22:00", ende: "06:00", pause: 30, mindest: { mo_do: 0, fr: 0, sa: 0, so: 0 } },
    ];
    m.zyklus = { tage: ["F", "F", "S", "S", "N", "N", "-", "-"] };
    m.personen = m.personen.slice(0, 6).map((p, idx) => ({
      ...p,
      id: idx === 5 ? "p|pipe" : `p${idx + 1}`,
      zugehoerigkeit: [{ einheitId: idx % 2 === 0 ? "e1" : "e2", ab: "2025-01-01" }],
      eintritt: "2025-01-01",
    }));
    m.abweichungen = {
      "p1|2026-03-29": "N",
      "p1|2026-10-25": "N",
      "p2|2026-03-28": "N",
      "p2|2026-10-24": "N",
      "p3|2026-10-05": "-",
      "p|pipe|2026-10-07": "S",
      "p|pipe|2026-03-10": "F",
    };
    m.erfassung = {
      // ungeplant: true bestätigt an freiem Tag (p3 hat "-" am 2026-10-05)
      "p3|2026-10-05": { start: "09:00", ende: "13:00", pause: 0, ungeplant: true, bestaetigt: true },
      // istGleichDa: exakt gleiche Zeiten wie Dienstart F
      "p1|2026-10-02": { start: "06:00", ende: "14:30", pause: 30, bestaetigt: true },
      // bestätigte abweichende Erfassung
      "p1|2026-10-03": { start: "06:00", ende: "15:15", pause: 45, bestaetigt: true },
      // DST-Nachtdienste bestätigt
      "p1|2026-03-29": { start: "22:00", ende: "06:00", pause: 30, bestaetigt: true },
      "p1|2026-10-25": { start: "22:00", ende: "06:00", pause: 30, bestaetigt: true },
      // Person mit "|" im ID
      "p|pipe|2026-10-07": { start: "14:00", ende: "23:00", pause: 30, bestaetigt: true },
    };

    const mMitTeilen = mitMonatsTeilen(m);
    expect(hatMonatsTeile(mMitTeilen.abweichungen)).toBe(true);
    expect(hatMonatsTeile(mMitTeilen.erfassung)).toBe(true);

    // Ohne und mit monatsTeile exakt gleich (inkl. März- & Oktober-DST)
    expect(istEinfrieren(mMitTeilen, "2026-03")).toEqual(istEinfrieren(m, "2026-03"));
    expect(istEinfrieren(mMitTeilen, "2026-10")).toEqual(istEinfrieren(m, "2026-10"));

    // P2.1: leere p.id === "", numerische p.id, Abwesenheiten, geteilter Dienst, Schaltjahr 2024-02-29, ungültige Tage 00/32
    const mEdge = structuredClone(m);
    mEdge.dienstarten.push({
      id: "G", name: "Geteilt", kurz: "G", start: "06:00", ende: "10:00", pause: 30,
      zweiterAbschnitt: { start: "16:00", ende: "20:00" },
      mindest: { mo_do: 0, fr: 0, sa: 0, so: 0 },
    });
    mEdge.personen.push(
      { ...mEdge.personen[0], id: "", eintritt: "2024-01-01" },
      { ...mEdge.personen[0], id: 42, eintritt: "2024-01-01" },
    );
    mEdge.personen[0].eintritt = "2024-01-01";
    mEdge.abwesenheiten = [{ personId: "p2", art: "U", von: "2026-10-08", bis: "2026-10-10" }];
    mEdge.abweichungen = {
      ...mEdge.abweichungen,
      "|2026-10-06": "F",
      "42|2026-10-08": "G",
      "p1|2026-10-23": "G",
      "p1|2026-10-24": "G",
      "p1|2024-02-29": "F",
      "p1|2026-10-00": "S",
      "p1|2026-10-32": "S",
    };
    mEdge.erfassung = {
      ...mEdge.erfassung,
      "|2026-10-06": { start: "06:00", ende: "14:30", pause: 30, bestaetigt: true },
      "|2026-03-06": { start: "09:00", ende: "13:00", pause: 0, ungeplant: true, bestaetigt: true },
      "42|2026-10-08": { start: "06:00", ende: "10:00", pause: 30, zweiterAbschnitt: { start: "16:00", ende: "20:00" }, bestaetigt: true },
      "p1|2024-02-29": { start: "06:00", ende: "14:30", pause: 30, bestaetigt: true },
    };
    const mEdgeTeile = mitMonatsTeilen(mEdge);
    expect(istEinfrieren(mEdgeTeile, "2024-02")).toEqual(istEinfrieren(mEdge, "2024-02"));
    expect(istEinfrieren(mEdgeTeile, "2026-03")).toEqual(istEinfrieren(mEdge, "2026-03"));
    expect(istEinfrieren(mEdgeTeile, "2026-10")).toEqual(istEinfrieren(mEdge, "2026-10"));
    expect(istEinfrieren(mEdgeTeile, "2026-10")["|2026-10-06"]).toBeDefined();

    // Echte Modul-Umschaltung: schichtmodellWirkungAm === true (Stichtag 2026-06-01) und hatServerFolge === true
    try {
      schichtmodellWirkungSetzen(() => true);
      schichtmodellStichtagSetzen(() => "2026-06-01");
      expect(istEinfrieren(mEdgeTeile, "2026-10")).toEqual(istEinfrieren(mEdge, "2026-10"));
      schichtmodellWirkungSetzen(() => false);
      schichtmodellStichtagSetzen(() => null);
      schichtfolgeServerSetzen({
        von: "2026-10-01",
        bis: "2026-10-31",
        personen: { p1: Array(31).fill("S") },
      });
      expect(istEinfrieren(mEdgeTeile, "2026-10")).toEqual(istEinfrieren(mEdge, "2026-10"));
    } finally {
      schichtmodellWirkungSetzen(() => false);
      schichtmodellStichtagSetzen(() => null);
      schichtfolgeServerSetzen(null);
    }
  });

  it("wahrt Feiertags-Parität bei Einheitenwechsel über Monatsgrenze (Bundeslandwechsel am 01.11.) und bei Vor-Freeze", () => {
    const m = {
      id: "m-bl",
      name: "Bundeslandwechsel",
      bundesland: "BE",
      anker: "2026-10-01",
      zyklus: { wochen: 1, tage: ["N"] },
      standorte: [
        { id: "s-be", name: "Berlin", bundesland: "BE" },
        { id: "s-nw", name: "NRW", bundesland: "NW" },
      ],
      einheiten: [
        { id: "e-be", name: "BE", standortId: "s-be" },
        { id: "e-nw", name: "NW", standortId: "s-nw" },
      ],
      dienstarten: [
        { id: "N", name: "Nacht", kurz: "N", start: "21:15", ende: "06:15", pause: 30, form: "regel", mindest: { mo_do: 0, fr: 0, sa: 0, so: 0 } },
        { id: "B", name: "Bereitschaft", kurz: "B", start: "08:00", ende: "16:00", pause: 0, form: "bereitschaft", faktor: 0.5, mindest: { mo_do: 0, fr: 0, sa: 0, so: 0 } },
      ],
      personen: [
        { id: "p-be", vorname: "A", nachname: "BE", wochenstunden: 40, eintritt: "2026-01-01", zugehoerigkeit: [{ ab: "2026-01-01", einheitId: "e-be" }] },
        { id: "p-wechsel", vorname: "B", nachname: "Wechsel", wochenstunden: 40, eintritt: "2026-01-01", zugehoerigkeit: [{ ab: "2026-01-01", einheitId: "e-be" }, { ab: "2026-11-01", einheitId: "e-nw" }] },
        { id: "p-ber", vorname: "C", nachname: "Ber", wochenstunden: 40, eintritt: "2026-01-01", zugehoerigkeit: [{ ab: "2026-01-01", einheitId: "e-be" }] },
      ],
      abwesenheiten: [],
      abweichungen: { "p-ber|2026-10-05": "B" },
      erfassung: {},
      einstellungen: {},
    };
    const fz = istEinfrieren(m, "2026-10");
    // In BE ist 2026-11-01 kein Feiertag (Sonntag), in NW ist Allerheiligen (Feiertag).
    expect(fz["p-wechsel|2026-10"].z[2]).toBeGreaterThan(fz["p-be|2026-10"].z[2]);
    expect(fz["p-wechsel|2026-10"].z[1]).toBeLessThan(fz["p-be|2026-10"].z[1]);
    expect(fz["p-wechsel|2026-10"].zh?.p).toEqual(fz["p-wechsel|2026-10"].z);
    expect(fz["p-ber|2026-10"].br[0]).toBe(8);
    // Wenn altFreeze bereits einen Eintrag im selben Monat hat, zählt summeAusTagen den Altbestand mit.
    const mMitAlt = {
      ...m,
      istEingefroren: {
        ...fz,
        "p-be|2026-10-01": { d: 0, std: 10 },
      },
    };
    // Mit Abweichung "-" am 02.10. entfällt die 8,5 h-Schicht, während der Vor-Freeze dort { d: 0, std: 8 } trägt →
    // summeAusTagen übernimmt den vereinigten Vor-Freeze (264,5 - 8,5 + 8 = 264).
    const mAltExtra = {
      ...m,
      abweichungen: { ...m.abweichungen, "p-be|2026-10-02": "-" },
      istEingefroren: {
        ...fz,
        "p-be|2026-10-02": { d: 0, std: 8 },
      },
    };
    expect(istEinfrieren(mAltExtra, "2026-10")["p-be|2026-10"].ig).toBe(fz["p-be|2026-10"].ig - 0.5);
    // Leer-Feld-Parität zwischen ungescherbten {} und gemerkten monatsTeile
    const mLeer = { ...m, abweichungen: {}, erfassung: {} };
    expect(istEinfrieren(mitMonatsTeilen(mLeer), "2026-10")).toEqual(istEinfrieren(mLeer, "2026-10"));
    expect(istEinfrieren(mMitAlt, "2026-10")["p-be|2026-10"].ig).toBe(fz["p-be|2026-10"].ig);
  });

  it("deckt sollServerSetzen, untermonatigen Einheiten-/Bundeslandwechsel, form:ruf + bezahlte Abwesenheit sowie ungescherbte Vormonate + undefined ab", () => {
    const mBasis = {
      id: "m-p3",
      name: "P3-Parität",
      bundesland: "BE",
      anker: "2026-09-01",
      zyklus: { wochen: 1, tage: ["F"] },
      standorte: [
        { id: "s-be", name: "Berlin", bundesland: "BE" },
        { id: "s-nw", name: "NRW", bundesland: "NW" },
      ],
      einheiten: [
        { id: "e-be", name: "BE", standortId: "s-be" },
        { id: "e-nw", name: "NW", standortId: "s-nw" },
      ],
      dienstarten: [
        { id: "F", name: "Früh", kurz: "F", start: "06:00", ende: "14:00", pause: 30, form: "regel", mindest: { mo_do: 0, fr: 0, sa: 0, so: 0 } },
        { id: "N", name: "Nacht", kurz: "N", start: "22:00", ende: "06:00", pause: 30, form: "regel", mindest: { mo_do: 0, fr: 0, sa: 0, so: 0 } },
        { id: "R", name: "Ruf", kurz: "R", start: "18:00", ende: "22:00", pause: 0, form: "ruf", faktor: 0.25, mindest: { mo_do: 0, fr: 0, sa: 0, so: 0 } },
      ],
      personen: [
        { id: "p1", vorname: "A", nachname: "One", wochenstunden: 40, eintritt: "2026-01-01", zugehoerigkeit: [{ ab: "2026-01-01", einheitId: "e-be" }] },
        { id: "p2", vorname: "B", nachname: "Two", wochenstunden: 40, eintritt: "2026-01-01", zugehoerigkeit: [{ ab: "2026-01-01", einheitId: "e-be" }] },
        { id: "p-mid", vorname: "C", nachname: "Mid", wochenstunden: 40, eintritt: "2026-01-01", zugehoerigkeit: [{ ab: "2026-01-01", einheitId: "e-be" }, { ab: "2026-10-15", einheitId: "e-nw" }] },
        { id: "p-ruf", vorname: "D", nachname: "Ruf", wochenstunden: 40, eintritt: "2026-01-01", zugehoerigkeit: [{ ab: "2026-01-01", einheitId: "e-be" }] },
      ],
      abwesenheiten: [{ id: "u-ruf", personId: "p-ruf", art: "urlaub", von: "2026-10-12", bis: "2026-10-14", notiz: "" }],
      abweichungen: {
        "p1|2026-09-10": "N",
        "p1|2026-10-05": undefined,
        "p-mid|2026-10-14": "N",
        "p-mid|2026-10-31": "N",
        "p-ruf|2026-10-06": "R",
      },
      erfassung: {
        "p1|2026-09-10": { start: "22:00", ende: "06:00", pause: 30, bestaetigt: true },
        "p1|2026-10-05": undefined,
        "p-ruf|2026-10-06": { start: "18:00", ende: "22:00", pause: 0, bestaetigt: true },
      },
      einstellungen: {},
    };
    // 1. sollServerSetzen darf nicht über einheitBasisSoll von p1 auf p2 leaken (und umgekehrt).
    try {
      const hOkt = Array(31).fill(5);
      sollServerSetzen({ person: "p2", von: "2026-10-01", bis: "2026-10-31", h: hOkt });
      const fzSoll = istEinfrieren(mBasis, "2026-10");
      expect(fzSoll["p2|2026-10"].s).toBe(155);
      expect(fzSoll["p1|2026-10"].s).not.toBe(155);
      // Auch p1 zuerst mit eigenem Server-Soll prüfen -> p2 bleibt unverändert.
      sollServerSetzen({ person: "p1", von: "2026-10-01", bis: "2026-10-31", h: Array(31).fill(3) });
      const fzSoll2 = istEinfrieren(mBasis, "2026-10");
      expect(fzSoll2["p1|2026-10"].s).toBe(93);
      expect(fzSoll2["p2|2026-10"].s).toBe(fzSoll["p1|2026-10"].s);
    } finally {
      sollServerSetzen(null);
    }
    // 2. Parität ungescherbt (Vormonat + Abschlussmonat + undefined) vs. monatsTeile,
    //    untermonatiger Einheiten-/Bundeslandwechsel (15.10. BE -> NW, inkl. 31.10. -> 01.11. Allerheiligen),
    //    sowie form: "ruf" (br[1] = 4 h) + bezahlte Urlaubs-Gutschrift (gg = 24 h).
    const mBereinigt = {
      ...mBasis,
      abweichungen: Object.fromEntries(Object.entries(mBasis.abweichungen).filter(([, v]) => v !== undefined)),
      erfassung: Object.fromEntries(Object.entries(mBasis.erfassung).filter(([, v]) => v !== undefined)),
    };
    const fzRoh = istEinfrieren(mBasis, "2026-10");
    const fzTeile = istEinfrieren(mitMonatsTeilen(mBereinigt), "2026-10");
    expect(fzRoh).toEqual(fzTeile);
    expect(fzRoh["p-mid|2026-10-15"].u).toBe("e-nw");
    expect(fzRoh["p-mid|2026-10"].z[2]).toBeGreaterThan(fzRoh["p1|2026-10"].z[2]);
    expect(fzRoh["p-ruf|2026-10"].br).toEqual([0, 4]);
    // 3 Urlaubstage bei durchgehender 7-Tage-Folge ["F"] → Tagessoll 40/7 ≈ 5,7143 h → 17,14 h Gutschrift.
    expect(fzRoh["p-ruf|2026-10"].gg).toBe(17.14);
  });
});

describe("P41: bestand.mjs scherbeEintragVon Null-Slice-Prüfung", () => {
  let wurzel;
  let altDaten;
  let altAblage;
  let altPfeffer;
  let B;
  let store;

  beforeAll(async () => {
    wurzel = await mkdtemp(path.join(tmpdir(), "centric-p41-"));
    altDaten = process.env.CENTRIC_DATEN;
    altAblage = process.env.CENTRIC_ABLAGE;
    altPfeffer = process.env.CENTRIC_PFEFFER;
    process.env.CENTRIC_DATEN = wurzel;
    process.env.CENTRIC_ABLAGE = "dateien";
    process.env.CENTRIC_PFEFFER = "pfeffer-nur-zum-pruefen-p41-0123456789";
    const { getStore } = await import("../server/lib/ablage.mjs");
    B = await import("../server/lib/bestand.mjs");
    store = getStore({ name: "centric", consistency: "strong" });
  });

  afterAll(async () => {
    if (altDaten === undefined) delete process.env.CENTRIC_DATEN; else process.env.CENTRIC_DATEN = altDaten;
    if (altAblage === undefined) delete process.env.CENTRIC_ABLAGE; else process.env.CENTRIC_ABLAGE = altAblage;
    if (altPfeffer === undefined) delete process.env.CENTRIC_PFEFFER; else process.env.CENTRIC_PFEFFER = altPfeffer;
    if (wurzel) await rm(wurzel, { recursive: true, force: true });
  });

  it("erkennt saubere Scherbe als rein und schließt fremde, undatierte sowie ungültige s.monat-Scherben aus monatsTeile aus", async () => {
    const b = lastBestand(4, 3);
    const mId = b.mandanten[0].id;
    const leseTeile = async (raum, monat) => B.unterRaumsperre(raum, async () => {
      const g = await B.bestandLesenAuswahlStreng(store, raum, () => [`${mId}::${monat}`]);
      return g && g.bestand && g.bestand.mandanten[0];
    });
    const manipuliereScherbe = async (raum, monat, aendern) => {
      const key = scherbenSchluessel(raum, mId, monat);
      const pfad = path.join(wurzel, "centric", dateiname(key));
      const umschlag = JSON.parse(await readFile(pfad, "utf8"));
      aendern(umschlag.daten);
      umschlag.etag = createHash("sha256").update(JSON.stringify(umschlag.daten)).digest("hex").slice(0, 16);
      await writeFile(pfad, JSON.stringify(umschlag), "utf8");
    };

    // 1. Sauber -> hatMonatsTeile === true
    await B.bestandSchreiben(store, "p41-rein", b, { durch: "P41" });
    const mRein = await leseTeile("p41-rein", "2026-10");
    expect(hatMonatsTeile(mRein.abweichungen)).toBe(true);

    // 2. Fremder Monatsschlüssel in Scherbe -> rein=false -> hatMonatsTeile === false
    await B.bestandSchreiben(store, "p41-fremd", b, { durch: "P41" });
    await manipuliereScherbe("p41-fremd", "2026-10", (s) => { s.felder.abweichungen["p1|2026-09-01"] = "F"; });
    const mFremd = await leseTeile("p41-fremd", "2026-10");
    expect(hatMonatsTeile(mFremd.abweichungen)).toBe(false);

    // 3. Undatierter Schlüssel in Scherbe -> rein=false -> hatMonatsTeile === false
    await B.bestandSchreiben(store, "p41-undatiert", b, { durch: "P41" });
    await manipuliereScherbe("p41-undatiert", "2026-10", (s) => { s.felder.abweichungen.undatiert = "F"; });
    const mUndat = await leseTeile("p41-undatiert", "2026-10");
    expect(hatMonatsTeile(mUndat.abweichungen)).toBe(false);

    // 4. Ungültiges s.monat ("2026-13") -> rein=false -> hatMonatsTeile === false
    await B.bestandSchreiben(store, "p41-ungueltig", b, { durch: "P41" });
    await manipuliereScherbe("p41-ungueltig", "2026-10", (s) => { s.monat = "2026-13"; });
    const mUng = await leseTeile("p41-ungueltig", "2026-10");
    expect(hatMonatsTeile(mUng.abweichungen)).toBe(false);
  });
});
