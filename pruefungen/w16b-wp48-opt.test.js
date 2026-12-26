/* ==========================================================================
   W16B — Regressionstest für WP-48.9-Optimierungen (strikt äquivalenzerhaltend)

   Geprüft:
   1. eigenIdentitaeten (Set, O(P)) vs. gleicheIdentitaet (linearer Scan),
      inkl. numerische/String-IDs, fehlende Person, Zweitidentität/frühere Nummer
      und Ersttreffer-Regel bei doppelten Kennungen.
   2. erfassungZweiterAbschnittFehler / schluesselText / laengeGeprueftSchritte
      inkl. Zyklus-, Tiefen- (12 vs. 13, Re-Check bei geringerer Tiefe!),
      Überlängen-, Array-1000- und __proto__-Negativtests.
   3. Cache-/Invalidierungs-Safety in bestandLesenAuswahlStreng / teileSchreiben
      (tief eingefroren gegen In-Place-Mutation, ETag-/Dateiinhaltswechsel bei
      gleicher Länge, Referenzwechsel einer Zelle, veraltetes `gelesen`, harte
      Deckel GETEILT & ABDRUCK_JE_ETAG) sowie unveraenderteScherben-Parität.
   4. mitStempelEintraegenSchritte Chunk-Parität, stempelSichernSchritte-,
      selbstErfassungWiderspruchSchritte- und beruehrteVersionenSchritte-Parität.

   Aufruf: npx vitest run pruefungen/w16b-wp48-opt.test.js
   ========================================================================== */

import { describe, it, expect, beforeAll, afterAll, beforeEach } from "vitest";
import { mkdtemp, rm, readdir, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import * as A from "../server/lib/ablage.mjs";
import * as B from "../server/lib/bestand.mjs";
import * as R from "../server/lib/raumsperre.mjs";
import { gleicheIdentitaet, eigenIdentitaeten } from "../server/lib/lohnfreigabe-vergabe.mjs";
import { abdruckText, schluesselTextFuerPruefung } from "../server/lib/scherben.mjs";
import { erfassungZweiterAbschnittFehler, erfassungZweiterAbschnittFehlerSchritte,
  kalendertagFehler, erfassungPauseFehler, laengeGeprueftSchritteFuerPruefung } from "../server/lib/gestalt.mjs";
import { selbstErfassungWiderspruch, selbstErfassungWiderspruchSchritte, stempelSichern, stempelSichernSchritte } from "../server/lib/stempelintegritaet.mjs";
import { mitStempelEintraegen, mitStempelEintraegenSchritte } from "../server/lib/stempel-buendel.mjs";
import { teileVersionen, beruehrteVersionen, beruehrteVersionenSchritte } from "../server/lib/teilweg.mjs";
import { inHaeppchen, synchron } from "../server/lib/nachgeben.mjs";
import * as REF from "./hilfen/wp48-6-referenz.mjs";

const TEXT_MAX = 100_000;
const HEUTE = "2026-11-18";

const schluesselTextAlt = (k) => (!/[,="\r\n]/.test(k) && !k.startsWith("~") && k.split("|").length <= 2 ? k : `~${JSON.stringify(k)}`);

function zufall(start) {
  let z = start >>> 0;
  const r = () => { z = (z * 1664525 + 1013904223) >>> 0; return z / 2 ** 32; };
  return { r, wahl: (l) => l[Math.floor(r() * l.length)], int: (n) => Math.floor(r() * n) };
}

describe("W16B-1: eigenIdentitaeten vs. lineare gleicheIdentitaet", () => {
  it("stimmt für String-/Zahlen-IDs, fehlende Person, Personalnummern, frühere Nummern und Duplikate exakt überein", () => {
    const m = {
      id: "m1",
      personen: [
        { id: 1, personalnummer: " AB-12 ", frueherePersonalnummern: ["alt-7"] },
        { id: "2", personalnummer: "ab-12" },
        { id: "3", personalnummer: "xy-9", frueherePersonalnummern: ["ALT-7"] },
        { id: 4, personalnummer: "" },
        { id: "5", personalnummer: "alt-7" },
        { id: "6", personalnummer: "   " },
        /* Zweites Exemplar derselben Kennung — Ersttreffer-Regel wie Array.find (personVon) */
        { id: "1", personalnummer: "nur-zweit" },
        { id: "7", personalnummer: "nur-zweit" },
        { id: "8", personalnummer: "123" },
        { id: 9, personalnummer: 123 },
      ],
    };
    const handelnde = [1, "1", "2", 3, "4", 5, "6", "7", 8, "9", "fehlt", 999, "", null, undefined];
    const ziele = [1, "1", 2, "2", 3, "3", 4, "4", 5, "5", 6, "6", 7, "7", 8, "8", 9, "9", "fehlt", 999, "", "1|2026-11-01".split("|")[0]];
    for (const h of handelnde) {
      const menge = eigenIdentitaeten(m, h);
      for (const z of ziele) {
        expect(menge.has(String(z)), `handelnd=${String(h)} ziel=${String(z)}`).toBe(gleicheIdentitaet(m, h, z));
      }
    }
    expect(eigenIdentitaeten(null, "p1").has("p1")).toBe(true);
    expect(eigenIdentitaeten(null, "p1").has("p2")).toBe(false);
    expect(eigenIdentitaeten(m, null).size).toBe(0);
    expect(eigenIdentitaeten(m, "").size).toBe(0);
  });
});

describe("W16B-1: schluesselText ohne split/Regex", () => {
  it("20 000 Zufalls- und Sonderfälle bit-identisch", () => {
    const Z = zufall(0x16b001);
    const alphabet = ["a", "p", "1", "0", "-", "|", "~", ",", "=", '"', "\r", "\n", " ", "ä", "✓"];
    const fest = ["", "~", "a~b", "p1|2026-11-18", "p1|2026-11-18|x", "||", "|", "a,b", "a=b", 'a"b', "a\nb", "a\rb", "~p1|2026-11-18"];
    for (let i = 0; i < 20000; i++) {
      const len = Z.int(24);
      let s = "";
      for (let j = 0; j < len; j++) s += Z.wahl(alphabet);
      fest.push(s);
    }
    for (const k of fest) {
      expect(schluesselTextFuerPruefung(k), JSON.stringify(k)).toBe(schluesselTextAlt(k));
    }
    const s = { mandantId: "m1", monat: "2026-11", felder: { abweichungen: { "p1|2026-11-01": "F", "a|b|c": "S", "~x": "N", 'a=1,b"': "T" } } };
    expect(abdruckText(s)).toBe(
      `abweichungen:4:${schluesselTextAlt('a=1,b"')}="T",${schluesselTextAlt("a|b|c")}="S",p1|2026-11-01="F",${schluesselTextAlt("~x")}="N"|erfassung:0:|einstempeln:0:`,
    );
  });
});

describe("W16B-1/3: gestalt.mjs Parität & Negativtests", () => {
  it("erfassungZweiterAbschnittFehlerSchritte entspricht synchronem Lauf (inkl. Referenz-Fastpaths)", async () => {
    const da = [{ id: "F", name: "Früh", start: "06:00", ende: "14:00", pause: 30 }];
    const basis = {
      id: "m1",
      personen: [{ id: "p1" }, { id: "p2" }],
      dienstarten: da,
      erfassung: {
        "p1|2026-11-01": { start: "06:00", ende: "10:00", zweiterAbschnitt: { start: "12:00", ende: "16:00" } },
      },
      abweichungen: { "p1|2026-11-01": "F" },
    };
    const vorher = { mandanten: [basis] };
    expect(await inHaeppchen(erfassungZweiterAbschnittFehlerSchritte(vorher, vorher), { budgetMs: 0 })).toBeNull();
    expect(erfassungZweiterAbschnittFehler(vorher, vorher)).toBeNull();

    const gleichRef = { mandanten: [{ ...basis, erfassung: { ...basis.erfassung } }] };
    expect(await inHaeppchen(erfassungZweiterAbschnittFehlerSchritte(gleichRef, vorher), { budgetMs: 0 })).toBeNull();

    /* Überlappender zweiter Abschnitt — muss 422-Befund liefern. */
    const kaputt = {
      mandanten: [{
        ...basis,
        erfassung: {
          ...basis.erfassung,
          "p2|2026-11-02": { start: "08:00", ende: "12:00", zweiterAbschnitt: { start: "11:00", ende: "15:00" } },
        },
      }],
    };
    const syncErg = erfassungZweiterAbschnittFehler(kaputt, vorher);
    const stepErg = await inHaeppchen(erfassungZweiterAbschnittFehlerSchritte(kaputt, vorher), { budgetMs: 0 });
    expect(syncErg).not.toBeNull();
    expect(stepErg).toEqual(syncErg);
  });

  it("kalendertagFehler & erfassungPauseFehler: Referenz-Fastpath und geänderte Fehleinträge", () => {
    const altE = { "p1|2026-02-30": { start: "06:00", ende: "14:00", pause: 30 } };
    const alt = { mandanten: [{ id: "m1", erfassung: altE, abweichungen: { "p1|2026-02-30": "F" } }] };
    expect(kalendertagFehler(alt, alt)).toBeNull();
    expect(erfassungPauseFehler(alt, alt)).toBeNull();
    const selbeObjekte = { mandanten: [{ id: "m1", erfassung: { ...altE }, abweichungen: { ...alt.mandanten[0].abweichungen } }] };
    expect(kalendertagFehler(selbeObjekte, alt)).toBeNull();
    expect(erfassungPauseFehler(selbeObjekte, alt)).toBeNull();
    const neuerTag = { mandanten: [{ id: "m1", erfassung: { ...altE, "p1|2026-02-31": { start: "06:00", ende: "14:00" } }, abweichungen: {} }] };
    expect(kalendertagFehler(neuerTag, alt)?.code).toBe("UNGUELTIGER_KALENDERTAG");
    const neuePause = { mandanten: [{ id: "m1", erfassung: { ...altE, "p1|2026-11-01": { start: "06:00", ende: "14:00", pause: -5 } }, abweichungen: {} }] };
    expect(erfassungPauseFehler(neuePause, alt)?.code).toBe("PAUSE_UNGUELTIG");
  });

  it("laengeGeprueftSchritte: Zyklus, Tiefengrenze 12 vs. 13, Re-Check in geringerer Tiefe, Array-1000, __proto__ und Überlänge", async () => {
    const lang = "x".repeat(TEXT_MAX + 1);
    const pruefe = (w) => synchron(laengeGeprueftSchritteFuerPruefung(w));

    /* Überlänge im verschachtelten Pfad + Array-1000 */
    expect(pruefe({ a: [1, { b: lang }], c: lang })?.feld).toBe("a[1].b");
    expect(pruefe({ a: Array.from({ length: 1001 }, (_, i) => (i === 1000 ? lang : "k")) })).toBeNull();
    expect(pruefe({ a: Array.from({ length: 1001 }, (_, i) => (i === 999 ? lang : "k")) })?.feld).toBe("a[999]");
    expect(pruefe(JSON.parse(`{"__proto__":{"q":"${lang}"}}`))?.feld).toBe("__proto__.q");
    expect(pruefe(lang)?.feld).toBe("text");
    expect(pruefe([lang])?.feld).toBe("[0]");
    expect(pruefe("kurz")).toBeNull();

    /* Tiefe 12 (Befund) vs. Tiefe 13 (ignoriert) */
    const t12 = { a: { b: { c: { d: { e: { f: { g: { h: { i: { j: { k: { l: lang } } } } } } } } } } } };
    const t13 = { a: { b: { c: { d: { e: { f: { g: { h: { i: { j: { k: { l: { m: lang } } } } } } } } } } } } };
    expect(pruefe(t12)?.feld).toBe("a.b.c.d.e.f.g.h.i.j.k.l");
    expect(pruefe(t13)).toBeNull();

    /* Tief eingefrorenes Objekt zuerst auf tieferer Ebene (tiefe 11: Blatt auf 13 verdeckt),
       danach auf flacherer Ebene (tiefe 1: Blatt auf 3 sichtbar) — Cache darf Befund NIE verschlucken! */
    const inner = Object.freeze({ x: Object.freeze({ y: lang }) });
    const tiefContainer = { a: { b: { c: { d: { e: { f: { g: { h: { i: { j: { k: inner } } } } } } } } } } };
    expect(pruefe(tiefContainer)).toBeNull();
    expect(pruefe({ top: inner })?.feld).toBe("top.x.y");

    /* Eingefrorener Container mit veränderlichem Kind — Mutation danach darf NICHT durch Cache übersehen werden. */
    const mutKind = { text: "ok" };
    const gemischt = Object.freeze({ kind: mutKind });
    expect(pruefe(gemischt)).toBeNull();
    mutKind.text = lang;
    expect(pruefe(gemischt)?.feld).toBe("kind.text");

    /* Zyklus (unfrozen und frozen, sauber und mit Überlänge) — darf nie endlos laufen. */
    const zyk = { ok: "a" };
    zyk.self = zyk;
    expect(pruefe(zyk)).toBeNull();
    const zykLang = { ok: "a", bad: lang };
    zykLang.self = zykLang;
    expect(pruefe(zykLang)?.feld).toBe("bad");
    const zykFest = { ok: "a" };
    zykFest.self = zykFest;
    Object.freeze(zykFest);
    expect(pruefe(zykFest)).toBeNull();
    expect(await inHaeppchen(laengeGeprueftSchritteFuerPruefung(zykFest), { budgetMs: 0 })).toBeNull();
  });
});

describe("W16B-2/3: Cache-/Invalidierungs-Safety in auswahlLesen, teileSchreiben und unveraenderteScherben", () => {
  let wurzel, store, nr = 0;
  const raumNeu = () => `w16b-${++nr}`;
  const basisBestand = () => ({
    version: 9,
    stand: 1,
    session: null,
    mandanten: [{
      id: "m1",
      name: "Haus",
      personen: [{ id: "p1", vorname: "A", nachname: "B", rolle: "leitung" }],
      dienstarten: [{ id: "F", name: "Früh", start: "06:00", ende: "14:00" }],
      abweichungen: { "p1|2026-10-05": "F", "p1|2026-11-05": "F" },
      erfassung: { "p1|2026-10-05": { start: "06:00", ende: "14:00", pause: 30 } },
      einstempeln: { "p1|2026-10-05": { start: "06:00", ende: "14:00" } },
      abwesenheiten: [],
      anfragen: [],
    }],
  });
  const dateiVon = async (schluessel) => {
    const dir = path.join(wurzel, "centric");
    const n = (await readdir(dir)).find((x) => decodeURIComponent(x.replace(/\.json$/, "")) === schluessel);
    return n ? path.join(dir, n) : null;
  };

  beforeAll(async () => {
    wurzel = await mkdtemp(path.join(tmpdir(), "w16b-opt-"));
    process.env.CENTRIC_DATEN = wurzel;
    process.env.CENTRIC_ABLAGE = "dateien";
    store = A.getStore({ name: "centric", consistency: "strong" });
  });
  afterAll(async () => {
    delete process.env.CENTRIC_ABDRUCK_SPEICHER_MAX;
    A.GETEILT.grenzeBytes = null;
    await rm(wurzel, { recursive: true, force: true });
  });
  beforeEach(() => {
    delete process.env.CENTRIC_ABDRUCK_SPEICHER_MAX;
    A.geteiltLeeren();
    A.GETEILT.grenzeBytes = null;
  });

  it("auswahlLesen friert Scherben-Einträge tief ein (In-Place-Mutation scheitert laut mit TypeError)", async () => {
    const raum = raumNeu();
    await B.bestandSchreiben(store, raum, basisBestand(), { durch: "Test" });
    const g = await R.unterRaumsperre(raum, () => B.bestandLesenAuswahlStreng(store, raum, () => ["m1::2026-10", "m1::2026-11"]));
    expect(Object.isFrozen(g.bestand.mandanten[0].erfassung["p1|2026-10-05"])).toBe(true);
    expect(Object.isFrozen(g.bestand.mandanten[0].einstempeln["p1|2026-10-05"])).toBe(true);
    expect(() => { g.bestand.mandanten[0].erfassung["p1|2026-10-05"].start = "07:00"; }).toThrow(TypeError);
  });

  it("ETag-/Dateiinhaltswechsel bei gleicher Länge wird sofort gesehen (0 Stale-Reads)", async () => {
    const raum = raumNeu();
    await B.bestandSchreiben(store, raum, basisBestand(), { durch: "Test" });
    const eins = await R.unterRaumsperre(raum, () => B.bestandLesenAuswahlStreng(store, raum, () => ["m1::2026-10"]));
    expect(eins.bestand.mandanten[0].abweichungen["p1|2026-10-05"]).toBe("F");
    const pfad = await dateiVon(`scherbe:${raum}:m1:2026-10`);
    const vorher = await readFile(pfad, "utf8");
    const nachher = vorher.replace('"p1|2026-10-05":"F"', '"p1|2026-10-05":"S"');
    expect(nachher.length).toBe(vorher.length);
    await writeFile(pfad, nachher);
    const zwei = await R.unterRaumsperre(raum, () => B.bestandLesenAuswahlStreng(store, raum, () => ["m1::2026-10"]));
    expect(zwei.bestand.mandanten[0].abweichungen["p1|2026-10-05"]).toBe("S");
    /* Auch bei unverändertem Umschlag-etag zählt der SHA-256-Hash der tatsächlichen Dateibytes (r.inhalt),
       sodass teileSchreiben({ gelesen: zwei }) keinen alten Abdruck aus ABDRUCK_JE_ETAG übernimmt. */
    const mZwei = zwei.bestand.mandanten[0];
    const tNeu = await B.teileSchreiben(store, raum, {
      scherben: [{ mandantId: "m1", monat: "2026-10", felder: {
        abweichungen: mZwei.abweichungen,
        erfassung: mZwei.erfassung,
        einstempeln: mZwei.einstempeln,
      } }],
    }, { erwarteterStand: zwei.stand, erwarteteEpoche: zwei.epoche, durch: "Test", gelesen: zwei });
    expect(tNeu.ok).toBe(true);
    expect(tNeu.geschrieben).toBe(1);
  });

  it("Referenzwechsel einer Zelle sowie veraltetes gelesen in teileSchreiben werden korrekt behandelt", async () => {
    const raum = raumNeu();
    await B.bestandSchreiben(store, raum, basisBestand(), { durch: "Test" });
    const altG = await R.unterRaumsperre(raum, () => B.bestandLesenAuswahlStreng(store, raum, () => ["m1::2026-10", "m1::2026-11"]));
    /* Referenzwechsel auf 2026-10 (neues Objekt, neuer Wert) */
    const t1 = await B.teileSchreiben(store, raum, {
      scherben: [{ mandantId: "m1", monat: "2026-10", felder: {
        abweichungen: { "p1|2026-10-05": "F" },
        erfassung: { "p1|2026-10-05": { start: "06:30", ende: "14:30", pause: 30 } },
        einstempeln: { "p1|2026-10-05": { start: "06:00", ende: "14:00" } },
      } }],
    }, { erwarteterStand: altG.stand, erwarteteEpoche: altG.epoche, durch: "Test", gelesen: altG });
    expect(t1.ok).toBe(true);
    expect(t1.geschrieben).toBe(1);
    const neu = await B.bestandLesenStreng(store, raum);
    expect(neu.bestand.mandanten[0].erfassung["p1|2026-10-05"].start).toBe("06:30");

    /* Veraltetes `gelesen` (Stand 1 statt Stand 2) darf den neuen Schreibvorgang nicht täuschen. */
    const t2 = await B.teileSchreiben(store, raum, {
      scherben: [{ mandantId: "m1", monat: "2026-10", felder: {
        abweichungen: { "p1|2026-10-05": "S" },
        erfassung: { "p1|2026-10-05": { start: "06:00", ende: "14:00", pause: 30 } },
        einstempeln: { "p1|2026-10-05": { start: "06:00", ende: "14:00" } },
      } }],
    }, { erwarteterStand: neu.stand, erwarteteEpoche: neu.epoche, durch: "Test", gelesen: altG });
    expect(t2.ok).toBe(true);
    const final = await B.bestandLesenStreng(store, raum);
    expect(final.bestand.mandanten[0].abweichungen["p1|2026-10-05"]).toBe("S");
    expect(final.bestand.mandanten[0].erfassung["p1|2026-10-05"].start).toBe("06:00");
  });

  it("Cache-Grenzen GETEILT und ABDRUCK_JE_ETAG bleiben hart gedeckelt", async () => {
    process.env.CENTRIC_ABDRUCK_SPEICHER_MAX = "2";
    A.GETEILT.grenzeBytes = 1024;
    for (let i = 1; i <= 4; i++) {
      const raum = raumNeu();
      const b = basisBestand();
      b.mandanten[0].abweichungen = { [`p1|2026-0${i}-05`]: "F" };
      await B.bestandSchreiben(store, raum, b, { durch: "Test" });
      await R.unterRaumsperre(raum, () => B.bestandLesenAuswahlStreng(store, raum, () => [`m1::2026-0${i}`]));
    }
    expect(B.abdruckSpeicherGroesse()).toBeLessThanOrEqual(2);
    expect(A.geteiltStand().bytes).toBeLessThanOrEqual(1024);
  });

  it("unveraenderteScherben-Fastpath liefert identische Kennungen (inkl. leerer Scherbe und unverändert/verändert)", async () => {
    const raum = raumNeu();
    await B.bestandSchreiben(store, raum, basisBestand(), { durch: "Test" });
    /* Leere Scherbe direkt auf Platte simulieren — darf nicht in unveraenderteScherben auftauchen. */
    await store.setJSON(`scherbe:${raum}:m1:2026-12`, { mandantId: "m1", monat: "2026-12", felder: { abweichungen: {}, erfassung: {}, einstempeln: {} } });
    const g = await R.unterRaumsperre(raum, () => B.bestandLesenStreng(store, raum, { segmente: true, merken: false }));
    const fast = await B.unveraenderteScherben(store, raum, g.stand, g);
    expect([...fast].sort()).toEqual(["m1::2026-10", "m1::2026-11"]);
  });
});

describe("W16B-3: mitStempelEintraegenSchritte, stempelSichern, selbstErfassungWiderspruch, beruehrteVersionen", () => {
  it("mitStempelEintraegenSchritte entspricht mitStempelEintraegen (inkl. eigene WeakSet, null, __proto__)", async () => {
    const gelesen = { id: "m1", einstempeln: JSON.parse('{"a":1,"__proto__":{"p":1}}'), erfassung: {} };
    const eintraege = { einstempeln: JSON.parse('{"b":2,"__proto__":{"p":2}}'), erfassung: { b: { start: "06:00" } } };
    const syncRes = mitStempelEintraegen(gelesen, eintraege);
    const stepRes = await inHaeppchen(mitStempelEintraegenSchritte(gelesen, eintraege), { budgetMs: 0 });
    expect(stepRes).toEqual(syncRes);
    expect(Object.prototype.hasOwnProperty.call(stepRes.einstempeln, "__proto__")).toBe(true);
    expect(Object.prototype.hasOwnProperty.call(gelesen.einstempeln, "__proto__")).toBe(true);
    expect(gelesen.einstempeln.b).toBeUndefined();

    const eigene = new WeakSet();
    const eins = await inHaeppchen(mitStempelEintraegenSchritte(gelesen, { einstempeln: { c: 3 } }, eigene), { budgetMs: 0 });
    const zwei = await inHaeppchen(mitStempelEintraegenSchritte(eins, { einstempeln: { d: 4 }, erfassung: null }, eigene), { budgetMs: 0 });
    expect(zwei.einstempeln).toBe(eins.einstempeln);
    expect(zwei.einstempeln.c).toBe(3);
    expect(zwei.einstempeln.d).toBe(4);
    expect(zwei.erfassung).toEqual({});
  });

  it("selbstErfassungWiderspruch: e === a überspringt eigen(pid), altE === nE liefert null", async () => {
    const e1 = { start: "06:00", ende: "14:00" };
    const altM = { id: "m1", aufbewahrung: { planMonate: 24 }, erfassung: { "p1|2026-11-01": e1 } };
    let aufrufe = 0;
    const eigen = (pid) => { aufrufe++; return pid === "p1"; };
    expect(await inHaeppchen(selbstErfassungWiderspruchSchritte(altM, altM, eigen, { heute: HEUTE }), { budgetMs: 0 })).toBeNull();
    expect(aufrufe).toBe(0);
    const gleich = { ...altM, erfassung: { "p1|2026-11-01": e1 } };
    expect(selbstErfassungWiderspruch(altM, gleich, eigen, { heute: HEUTE })).toBeNull();
    expect(aufrufe).toBe(0);
    const geaendert = { ...altM, erfassung: { "p1|2026-11-01": { start: "07:00", ende: "14:00" } } };
    expect(selbstErfassungWiderspruch(altM, geaendert, eigen, { heute: HEUTE })?.schluessel).toBe("p1|2026-11-01");
    expect(aufrufe).toBe(1);
    const weggelassen = { ...altM, erfassung: {} };
    expect(selbstErfassungWiderspruch(altM, weggelassen, eigen, { heute: HEUTE, unveraendert: new Set(["m1::2026-11"]) })?.schluessel)
      .toBe("p1|2026-11-01");
  });

  it("stempelSichernSchritte stimmt mit WP-48.6-Referenz überein (unverändert, fremder Monat, sStich, Löschlauf, verworfen)", async () => {
    const alt = {
      id: "m1",
      aufbewahrung: { planMonate: 24, gruendeMonate: 1 },
      einstempeln: {
        "p1|2026-11-01": { start: "06:00", ende: "14:00" },
        "p1|2026-08-01": { start: "06:00", ende: "14:00" },
        "p1|2023-01-01": { start: "06:00", ende: "14:00" },
      },
      erfassung: {
        "p1|2026-11-01": { start: "06:00", ende: "14:00" },
        "p1|2026-08-01": { start: "06:00", ende: "14:00" },
      },
    };
    const faelle = [
      [alt, alt, { loeschlauf: true, heute: HEUTE, unveraendert: new Set(["m1::2026-11", "m1::2026-08", "m1::2023-01"]) }],
      [{ ...alt, einstempeln: { "p1|2026-11-01": alt.einstempeln["p1|2026-11-01"], "p1|2026-08-01": { start: "06:00", ende: "14:00", ortStart: "Z" } },
        erfassung: { ...alt.erfassung, "p1|2022-01-01": { start: "08:00", ende: "16:00" } } },
      { ...alt, einstempeln: { "p1|2026-11-01": alt.einstempeln["p1|2026-11-01"], "p1|2026-08-01": { start: "06:00", ende: "14:00", ortStart: "Z" } },
        erfassung: { ...alt.erfassung, "p1|2022-01-01": { start: "08:00", ende: "16:00" } } },
      { loeschlauf: true, heute: HEUTE, unveraendert: new Set(["m1::2026-11"]) }],
    ];
    for (const [ges, ziel, o] of faelle) {
      const ref = REF.stempelSichern(alt, ges, ziel, o);
      const neu = stempelSichern(alt, ges, ziel, o);
      const step = await inHaeppchen(stempelSichernSchritte(alt, ges, ziel, o), { budgetMs: 0 });
      expect(neu).toEqual(ref);
      expect(step).toEqual(ref);
    }
  });

  it("beruehrteVersionenSchritte Einzelmonat-Fastpath entspricht teileVersionen", async () => {
    const b = {
      mandanten: [{
        id: "m1",
        personen: [{ id: "p1" }],
        abweichungen: { "p1|2026-10-05": "F", "p1|2026-11-05": "S", "p1|2026-11-06": "N", "kaputt": "X" },
        erfassung: { "p1|2026-11-05": { start: "06:00", ende: "14:00" }, "p1|2026-12-01": { start: "08:00", ende: "16:00" } },
      }],
    };
    const voll = teileVersionen(b, "m1");
    const eins = await inHaeppchen(beruehrteVersionenSchritte(b, "m1", { kern: ["personen"], monate: ["2026-11"] }), { budgetMs: 0 });
    expect(eins["m1::2026-11"]).toBe(voll["m1::2026-11"]);
    expect(eins["kern:personen"]).toBe(voll["kern:personen"]);
    expect(beruehrteVersionen(b, "m1", { kern: [], monate: [] })).toEqual({});
  });
});
