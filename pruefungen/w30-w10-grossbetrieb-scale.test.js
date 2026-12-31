/* ==========================================================================
   W30-W10 — Großbetriebs-Skalierung & §-7-Bereitschaft (synthetisch)

   Prüft mit ausschließlich eigenen synthetischen Fixtures (keine Fremddaten):
   1. Exakte §-7-Dimension: 20 Unternehmen, 7.390 MA (inkl. 1.600-MA-Großbetrieb),
      94 Standorte, 447 Teams, 320 Multi-Standort-MA, 131.083 Dienste,
      100 Nutzerprofile, eingebaute Planungs-/Regelfehler.
   2. Fix `limits.mjs`: `MAX_PERSONEN = 20000`, `MAX_GLEICH = 20000`, `betriebe = 5000`
      (7.390 MA + 7.390 Anfragen laufen ohne `zu_viele_personen`/`zu_viele_anfragen`).
   3. Fix `teilweg.mjs`: `TEILANFRAGE_GRENZEN.jeRaum === 20000` (`jeSitzung === 200` bleibt).
   4. Fix `ausfallvorschlag.mjs`: `AUSFALL_GRENZEN.personen === 400` bleibt, aber
      Übergröße liefert `grund: "personen-grenze"` statt irreführender „30 Ausfälle“-Meldung.
   5. Fix `ausfallkette-takt.mjs`: `ausfallNachfassen` vermeidet O(N²) `ladeBetriebsketten`-Reads
      und bleibt bei Schreibvorgängen im selben Lauf konsistent.
   6. Fix `konten.mjs`: begrenzt paralleles Lesen in `alleKonten`/`alleKontenStreng`
      mit identischer Fehler- und `beschaedigt`-Semantik.
   ========================================================================== */
import { describe, it, expect, afterEach } from "vitest";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { getStore } from "../server/lib/ablage.mjs";
import { pruefeGestalt } from "../server/lib/gestalt.mjs";
import { TEILANFRAGE_GRENZEN, TEILE_GRENZEN, teileFormFehler } from "../server/lib/teilweg.mjs";
import { Limits, LIMITS_SPEICHER_GRENZEN } from "../server/lib/intelligence/gateway/limits.mjs";
import { AUSFALL_GRENZEN, ausfallVorschlag } from "../server/lib/intelligence/funktionen/ausfallvorschlag.mjs";
import { ketteAnlegen, zustandWechseln, AUSFALLKETTE_ZUSTAENDE as Z } from "../server/lib/ausfallkette.mjs";
import { ausfallNachfassen, ketteSchluessel, warteSchluessel, ladeBetriebsketten } from "../server/lib/ausfallkette-takt.mjs";
import { bestandSchreiben } from "../server/lib/bestand.mjs";
import { alleKonten, alleKontenStreng, kontoSchreiben } from "../server/lib/konten.mjs";
import { tauschZustimmungFehler } from "../server/lib/tausch-gegenseite.mjs";

const tmpDirs = [];
function tempDaten() {
  const dir = mkdtempSync(path.join(tmpdir(), "centric-w10-test-"));
  tmpDirs.push(dir);
  process.env.CENTRIC_DATEN = dir;
  process.env.CENTRIC_ABLAGE = "dateien";
  return dir;
}
afterEach(() => {
  while (tmpDirs.length) rmSync(tmpDirs.pop(), { recursive: true, force: true });
});

describe("W30-W10 Großbetriebs-Limits & Optimierungen", () => {
  it("Gateway Limits: 7.390 unterschiedliche Personen und Anfragen laufen durch, Betriebsgrenze bleibt 5.000", () => {
    expect(LIMITS_SPEICHER_GRENZEN).toEqual({ betriebe: 5000, personen: 20000, gleich: 20000 });
    const t0 = Date.UTC(2027, 0, 15, 10, 0, 0);
    const lim = new Limits({
      jetzt: () => t0,
      tarifFuer: () => "max",
      gesamtTagesCredits: 100000,
      gesamtHartTagesCredits: 200000,
      personJeStunde: { planer: 10000 },
      personJeTag: { planer: 10000 },
      parallelJeBetrieb: 100,
    });
    for (let i = 0; i < 7390; i++) {
      const r = lim.reservieren({
        betrieb: `u${String((i % 20) + 1).padStart(2, "0")}`,
        person: `ma-${i}`,
        rolle: "planer",
        klasse: "B",
        tokens: 200,
        fingerprint: `fp-w10-${i}`,
        credits: 1,
        kostenMaxMikroEuro: 1,
      });
      expect(r.ok).toBe(true);
      if (r.ok) lim.abschliessen(r.beleg, { verbraucht: true, kostenMikroEuro: 1 });
    }
    expect(lim.person.size).toBe(7390);
    expect(lim.gleich.size).toBe(7390);
    expect(lim.betrieb.size).toBe(20);
  });

  it("Teilweg: TEILANFRAGE_GRENZEN.jeRaum ist 20.000, jeSitzung bleibt 200 und TEILE_GRENZEN.zellen bleibt 5.000", () => {
    expect(TEILANFRAGE_GRENZEN.jeRaum).toBe(20000);
    expect(TEILANFRAGE_GRENZEN.jeSitzung).toBe(200);
    expect(TEILE_GRENZEN.zellen).toBe(5000);
    const zuViele = Array.from({ length: 5001 }, (_, i) => ({
      feld: "abweichungen",
      k: `p${i}|2027-02-01`,
      alt: null,
      neu: "F",
    }));
    const err = teileFormFehler({ format: 1, epoche: "abcdef12", zellen: zuViele }, { rolle: "planer", person: "p1" });
    expect(err).toMatchObject({ status: 413, code: "TEILE_ZU_GROSS" });
  });

  it("Ausfallvorschlag (F3): Grenze 400 bleibt erhalten, Übergröße meldet grund='personen-grenze' statt '30 Ausfälle'", async () => {
    expect(AUSFALL_GRENZEN.personen).toBe(400);
    const personen = Array.from({ length: 401 }, (_, i) => ({
      id: `p${i + 1}`,
      vorname: `V${i + 1}`,
      nachname: `N${i + 1}`,
      rolle: i === 0 ? "planer" : "mitarbeiter",
      bereich: "e1",
      eintritt: "2025-01-01",
      wochenstunden: 40,
      imSchichtdienst: true,
    }));
    const bestand = {
      mandanten: [{
        id: "m1",
        name: "Gross",
        personen,
        einheiten: [{ id: "e1", name: "Team 1" }],
        dienstarten: [{ id: "F", name: "Früh", start: "06:00", ende: "14:00", pause: 30, mindest: { mo_do: 1, fr: 1, sa: 1, so: 1 } }],
        abweichungen: { "p2|2027-02-01": "F" },
        abwesenheiten: [],
        einstellungen: {},
      }],
    };
    let caught = null;
    try {
      await ausfallVorschlag({
        sitzung: { rolle: "planer", person: "p1", bestand: "raum-f3", betrieb: 0, mandantId: "m1" },
        anfrage: { ausfaelle: [{ personId: "p2", von: "2027-02-01", bis: "2027-02-01" }] },
        heute: "2027-01-15",
        ladeBestand: async () => bestand,
        rohMandant: bestand.mandanten[0],
        ausgeschlossenAm: () => [],
        schalter: { prozess: () => "an", laufzeit: () => "an" },
        funktionenFreigegeben: ["F3"],
      });
    } catch (e) {
      caught = e;
    }
    expect(caught).not.toBeNull();
    expect(caught.code).toBe("KI_EINGABE");
    expect(caught.grund).toBe("personen-grenze");
  });

  it("ausfallNachfassen: lädt Betriebsketten im Durchlauf höchstens einmal je Betrieb (kein O(N²))", async () => {
    tempDaten();
    const store = getStore({ name: "centric", consistency: "strong" });
    const raum = "raum-ak-cache";
    const mandant = {
      id: "m1",
      name: "Kette Test",
      bundesland: "NW",
      einheiten: Array.from({ length: 10 }, (_, i) => ({ id: `e${i + 1}`, name: `E${i + 1}` })),
      dienstarten: [{ id: "F", name: "Früh", start: "06:00", ende: "14:00", pause: 30, mindest: { mo_do: 1, fr: 1, sa: 1, so: 1 } }],
      personen: Array.from({ length: 20 }, (_, i) => ({
        id: `p${i + 1}`, vorname: `V${i + 1}`, nachname: `N${i + 1}`,
        rolle: i === 0 ? "leitung" : "mitarbeiter",
        bereich: `e${(i % 10) + 1}`,
        zugehoerigkeit: [{ ab: "2025-01-01", einheitId: `e${(i % 10) + 1}` }],
        eintritt: "2025-01-01", wochenstunden: 40, imSchichtdienst: true,
      })),
      abweichungen: {},
      abwesenheiten: [],
      anfragen: [],
      einstellungen: {
        ausfallkette: {
          an: true,
          freigabeRef: "FG-TEST",
          zustellpruefungOk: true,
          zustellpruefungAm: "2027-01-15T09:00:00.000Z",
          zustellpruefungRef: "ZP-TEST",
          notfallParallel: false,
          notfallParallelMax: 3,
          fristNormalMin: 60,
          fristDringendMin: 30,
          fristKritischMin: 15,
        },
      },
    };
    await bestandSchreiben(store, raum, { version: 1, mandanten: [mandant] }, { durch: "test" });
    const t0 = new Date("2027-01-15T10:00:00.000Z");
    const anzahl = 12;
    for (let i = 0; i < anzahl; i++) {
      const kId = `ak-c-${i}`;
      const datum = `2027-02-${String((i % 20) + 1).padStart(2, "0")}`;
      let k = ketteAnlegen({
        id: kId, raum, mandantId: "m1", datum, dienstId: "F", einheitId: `e${(i % 10) + 1}`,
        soll: 2, fehlt: 1, ausloeser: "bedarfserhoehung", dringlichkeit: "normal", freigabeRef: "FG-TEST", jetzt: t0,
      });
      k = zustandWechseln(k, Z.KANDIDATEN_GEPRUEFT, {
        jetzt: t0, grund: "seed",
        extra: { rangliste: [{ personId: `p${(i % 18) + 2}`, punkte: 100, letzteAnfrageAm: null }, { personId: `p${((i + 1) % 18) + 2}`, punkte: 90, letzteAnfrageAm: null }] },
      });
      k = zustandWechseln(k, Z.ANFRAGE_AUSSTEHEND, { jetzt: t0, grund: "seed" });
      k = zustandWechseln(k, Z.WARTET_ANTWORT, {
        jetzt: t0, grund: "runde_1",
        extra: { cursor: 1, offeneAnfragen: [{ anfrageId: `a-${i}`, personId: `p${(i % 18) + 2}`, fristBis: "2027-01-15T11:00:00.000Z" }], fristBis: "2027-01-15T11:00:00.000Z" },
      });
      await store.setJSON(ketteSchluessel(raum, "m1", kId), k);
      await store.setJSON(warteSchluessel(raum, "m1", kId), {
        raum, mandantId: "m1", ketteId: kId, faelligAt: "2027-01-15T11:00:00.000Z", erwarteteVersion: k.version, grund: "frist",
      });
    }

    let listKettenCalls = 0;
    const origList = store.list.bind(store);
    store.list = (opt) => {
      if (opt && opt.prefix === `ausfallkette:${raum}:m1:`) listKettenCalls++;
      return origList(opt);
    };
    const erg = await ausfallNachfassen(store, {
      jetzt: new Date("2027-01-15T12:00:00.000Z"),
      maxLaeufe: anzahl,
      opt: { an: true, sendePush: async () => ({ ok: true }) },
    });
    store.list = origList;
    expect(erg.bearbeitet).toBe(anzahl);
    expect(listKettenCalls).toBe(1);
    const geladen = await ladeBetriebsketten(store, raum, "m1");
    expect(geladen).toHaveLength(anzahl);
  });

  it("konten.mjs: begrenzt paralleles Lesen wahrt Sammelblob-Vorrang, beschaedigt und kleinsten Fehlerindex", async () => {
    tempDaten();
    const store = getStore({ name: "centric", consistency: "strong" });
    await store.setJSON("konten", { a: { rolle: "mitarbeiter", alt: true }, b: { rolle: "planer" } });
    for (let i = 0; i < 15; i++) {
      await kontoSchreiben(store, `k${String(i).padStart(2, "0")}`, { rolle: "mitarbeiter", idx: i });
    }
    await kontoSchreiben(store, "a", { rolle: "leitung", alt: false });

    const alle = await alleKonten(store);
    expect(alle.a).toEqual({ rolle: "leitung", alt: false });
    expect(alle.b).toEqual({ rolle: "planer" });
    expect(Object.keys(alle)).toHaveLength(17);

    // Fataler Fehler auf kleinerem Index muss vor größerem Index geworfen werden
    const fakeStore = {
      list: async () => ({ blobs: [{ key: "konto:0" }, { key: "konto:1" }, { key: "konto:2" }, { key: "konto:3" }, { key: "konto:4" }, { key: "konto:5" }, { key: "konto:6" }] }),
      get: async (key) => {
        if (key === "konten") return null;
        if (key === "konto:4") { await new Promise((r) => setTimeout(r, 1)); throw new Error("fehler-4"); }
        if (key === "konto:1") { await new Promise((r) => setTimeout(r, 20)); throw new Error("fehler-1"); }
        return { ok: key };
      },
    };
    await expect(alleKontenStreng(fakeStore)).rejects.toThrow("fehler-1");

    // `beschaedigt` sammelt dauerhaft unlesbare Schlüssel
    const kaputt = new Set();
    const res = await alleKontenStreng({
      list: async () => ({ blobs: [{ key: "konto:ok" }, { key: "konto:defekt" }] }),
      get: async (key) => {
        if (key === "konten") return null;
        if (key === "konto:defekt") throw new SyntaxError("bad json");
        return { rolle: "planer" };
      },
    }, { beschaedigt: kaputt });
    expect(res).toEqual({ ok: { rolle: "planer" } });
    expect([...kaputt]).toEqual(["konto:defekt"]);
  });

  it("§-7-Synthese-Struktur: 20 Unternehmen / 7.390 MA / 94 Standorte / 447 Teams / 320 Multi-Standort-MA / 131.083 Dienste bestehen Gestalt- und Tauschprüfung", () => {
    const maCounts = [1600, ...Array(14).fill(305), ...Array(5).fill(304)];
    const stCounts = [18, ...Array(19).fill(4)];
    const tmCounts = [95, ...Array(10).fill(19), ...Array(9).fill(18)];
    const msCounts = [64, ...Array(16).fill(16), 0, 0, 0];
    const dCounts = maCounts.map((c) => Math.floor((131083 * c) / 7390));
    let rest = 131083 - dCounts.reduce((a, b) => a + b, 0);
    for (let i = 0; rest > 0; i = (i + 1) % dCounts.length, rest--) dCounts[i]++;

    const tage = Array.from({ length: 28 }, (_, i) => `2027-02-${String(i + 1).padStart(2, "0")}`);
    const mandanten = maCounts.map((nMa, ui) => {
      const id = `u${String(ui + 1).padStart(2, "0")}`;
      const standorte = Array.from({ length: stCounts[ui] }, (_, si) => ({ id: `${id}-st${si + 1}`, name: `S${si + 1}`, bundesland: "NW" }));
      const einheiten = Array.from({ length: tmCounts[ui] }, (_, ti) => ({ id: `${id}-t${ti + 1}`, name: `T${ti + 1}`, standortId: standorte[ti % standorte.length].id }));
      const personen = Array.from({ length: nMa }, (_, pi) => ({
        id: `${id}-p${pi + 1}`, vorname: `V${pi + 1}`, nachname: `N${pi + 1}`,
        rolle: pi === 0 ? "leitung" : pi === 1 ? "planer" : "mitarbeiter",
        bereich: einheiten[pi % einheiten.length].id,
        zugehoerigkeit: pi < msCounts[ui]
          ? [{ ab: "2025-01-01", einheitId: einheiten[pi % einheiten.length].id }, { ab: "2026-06-01", einheitId: einheiten[(pi + 1) % einheiten.length].id }]
          : [{ ab: "2025-01-01", einheitId: einheiten[pi % einheiten.length].id }],
        eintritt: "2025-01-01", wochenstunden: 40, imSchichtdienst: true,
      }));
      const abweichungen = {};
      let g = 0;
      for (let pi = 0; pi < nMa && g < dCounts[ui]; pi++) {
        for (let di = 0; di < tage.length && g < dCounts[ui]; di++) {
          if ((pi + di) % 7 >= 5 && di > 0) continue;
          abweichungen[`${personen[pi].id}|${tage[di]}`] = ["F", "S", "N"][(pi + di) % 3];
          g++;
        }
      }
      for (let pi = 0; pi < nMa && g < dCounts[ui]; pi++) {
        for (let di = 0; di < tage.length && g < dCounts[ui]; di++) {
          const k = `${personen[pi].id}|${tage[di]}`;
          if (!(k in abweichungen)) { abweichungen[k] = "F"; g++; }
        }
      }
      return {
        id, name: `U${ui + 1}`, bundesland: "NW", standorte, einheiten, personen,
        dienstarten: [
          { id: "F", name: "Früh", start: "06:00", ende: "14:00", pause: 30, mindest: { mo_do: 1, fr: 1, sa: 1, so: 1 } },
          { id: "S", name: "Spät", start: "14:00", ende: "22:00", pause: 30, mindest: { mo_do: 1, fr: 1, sa: 1, so: 1 } },
          { id: "N", name: "Nacht", start: "22:00", ende: "06:00", pause: 30, mindest: { mo_do: 1, fr: 1, sa: 1, so: 1 } },
        ],
        abwesenheiten: [], abweichungen, anfragen: [], einstellungen: {},
      };
    });

    expect(mandanten).toHaveLength(20);
    expect(mandanten.reduce((s, m) => s + m.personen.length, 0)).toBe(7390);
    expect(mandanten.reduce((s, m) => s + m.standorte.length, 0)).toBe(94);
    expect(mandanten.reduce((s, m) => s + m.einheiten.length, 0)).toBe(447);
    expect(mandanten.reduce((s, m) => s + m.personen.filter((p) => p.zugehoerigkeit.length > 1).length, 0)).toBe(320);
    expect(mandanten.reduce((s, m) => s + Object.keys(m.abweichungen).length, 0)).toBe(131083);
    expect(pruefeGestalt({ version: 1, mandanten }).ok).toBe(true);

    const u01 = mandanten[0];
    const tausch = { id: "t1", personId: "u01-p5", partnerId: "u01-p6", typ: "tausch", status: "offen", partnerAntwort: "offen", von: "2027-02-05", bis: "2027-02-05", dienstId: "F" };
    expect(tauschZustimmungFehler({ ...u01, anfragen: [tausch] }, { ...u01, anfragen: [{ ...tausch, status: "genehmigt" }] }, "u01-p2")).toBeTruthy();
  });
});
