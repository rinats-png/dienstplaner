/* ==========================================================================
   Regressionstest: WeakMap in branchenVorab (kein `planer-speicher` OOM bei
   75 MA monolithisch & 499 MA partitioniert unter realen 192/24 MB Limits),
   globale Einteilungskappe in `planeVorschlagPartitioniert` (`<= 2000`, kein
   `vorschlag-zu-gross`) sowie Entfernen von `r.abweichungen` ausschließlich
   auf dem `parentPort.postMessage`-Rückkanal (nicht bei direktem `rechnen()`).
   ========================================================================== */
import { describe, it, expect } from "vitest";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { baueLeerenBetrieb } from "../server/lib/leerbetrieb.mjs";
import { planeVorschlag, PLANER_EINTEILUNGEN_HOECHST } from "../server/lib/engine/planer.mjs";
import { UEBERNAHME_GRENZE } from "../server/lib/engine/planer-uebernahme.mjs";
import { rechnen, tiefEinfrieren } from "../server/lib/planer-rechenworker.mjs";
import { mitTagesdatum } from "../server/lib/engine/zeit.mjs";

const execFileAsync = promisify(execFile);
const WURZEL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const HEUTE = "2026-12-22";
const YM = "2027-01";

/**
 * Deterministischer synthetischer Betrieb analog P3 (75/5, monolithisch) bzw.
 * P5 (499/30, partitioniert): leerer Zyklus, `einheiten[].bedarf` gesetzt,
 * `sollOrientiert`-tauglich, ohne echte oder personenbezogene Daten.
 * @param {number} ma
 * @param {number} standorte
 */
function baueBetrieb(ma, standorte) {
  const m = baueLeerenBetrieb({
    name: `SpeicherKappe-${ma}`,
    branche: "pflege",
    email: `sk-${ma}@example.invalid`,
    land: "HE",
    raum: `sk-${ma}`,
  }).mandanten[0];
  m.id = `sk-${ma}-m`;
  m.status = "aktiv";
  m.pakete = ["pflege"];
  const q = Object.fromEntries(m.qualifikationen.map((x) => [x.kurz, x.id]));
  const laender = ["HE", "NW", "BY", "BW", "BE"];
  m.standorte = Array.from({ length: standorte }, (_, i) => ({
    id: `st-${String(i + 1).padStart(2, "0")}`,
    name: `Standort ${i + 1}`,
    land: laender[i % laender.length],
  }));
  const jeStandort = Math.max(1, ma / standorte);
  const fBed = Math.max(1, Math.min(4, Math.round(jeStandort * 0.25)));
  const sBed = Math.max(1, Math.min(3, Math.round(jeStandort * 0.20)));
  const nBed = Math.max(1, Math.min(2, Math.round(jeStandort * 0.10)));
  const einhBedarf = {
    F: { mo_do: fBed, fr: fBed, sa: Math.max(1, fBed - 1), so: Math.max(1, fBed - 1) },
    S: { mo_do: sBed, fr: sBed, sa: Math.max(1, sBed - 1), so: Math.max(1, sBed - 1) },
    N: { mo_do: nBed, fr: nBed, sa: nBed, so: nBed },
  };
  m.einheiten = m.standorte.map((st, i) => ({
    id: `E${String(i + 1).padStart(2, "0")}`,
    name: `Bereich ${i + 1}`,
    farbe: "#1D4ED8",
    versatz: i % 5,
    pool: false,
    standortId: st.id,
    bedarf: structuredClone(einhBedarf),
  }));
  const gesamt = (b) => ({
    mo_do: b.mo_do * standorte,
    fr: b.fr * standorte,
    sa: b.sa * standorte,
    so: b.so * standorte,
  });
  m.dienstarten = [
    { id: "F", name: "Früh", kurz: "F", start: "06:00", ende: "14:00", pause: 30, farbe: "#3C7C8C", ort: "", faktor: 1, posten: false, quelle: null, ruhezeitNeutral: false, rufbereitschaft: false, mindest: gesamt(einhBedarf.F), fachkraftQuote: 0.5, mindestQual: { [q.PFK]: Math.max(1, Math.floor(standorte * 0.5)) } },
    { id: "S", name: "Spät", kurz: "S", start: "14:00", ende: "22:00", pause: 30, farbe: "#A8621B", ort: "", faktor: 1, posten: false, quelle: null, ruhezeitNeutral: false, rufbereitschaft: false, mindest: gesamt(einhBedarf.S), fachkraftQuote: 0.5, mindestQual: { [q.PFK]: Math.max(1, Math.floor(standorte * 0.5)) } },
    { id: "N", name: "Nacht", kurz: "N", start: "22:00", ende: "06:00", pause: 45, farbe: "#43507E", ort: "", faktor: 1, posten: false, quelle: null, ruhezeitNeutral: false, rufbereitschaft: false, mindest: gesamt(einhBedarf.N), fachkraftQuote: 0.5, mindestQual: { [q.PFK]: Math.max(1, Math.floor(standorte * 0.5)) } },
  ];
  const beginn = "2026-11-01";
  m.seit = beginn;
  m.anker = beginn;
  m.zyklus = { wochen: 3, tage: new Array(21).fill("-"), vorlage: null };
  const T0 = "2026-11-01T10:00:00.000Z";
  Object.assign(m.einstellungen, {
    ruhezeit: 11,
    maxFolge: 5,
    maxNachtFolge: 3,
    quote: { tag: 0.5, nacht: 0.5 },
    maxUrlaubJeEinheit: 3,
    planFreigabePflicht: true,
    kontobeginn: beginn,
    kiSteuerung: {
      betrieb: { an: true, am: T0, vonRolle: "leitung" },
      betriebsratFrage: { antwort: "nein", am: T0, vonRolle: "leitung" },
      planerSchalter: { an: true, am: T0, vonRolle: "leitung" },
      funktionen: { F3: { an: true, am: T0 } },
    },
  });
  const stunden = [39, 39, 39, 30, 30, 25, 20];
  m.personen = Array.from({ length: ma }, (_, i) => {
    const id = `MIT${String(i + 1).padStart(4, "0")}`;
    const art = (i + 1) % 50 < 23 ? q.PFK : (i + 1) % 50 < 40 ? q.PA : q.BK;
    const eid = m.einheiten[i % m.einheiten.length].id;
    return {
      id,
      vorname: "Synth",
      nachname: `MA${i + 1}`,
      funktion: art === q.PFK ? "Pflegefachkraft" : art === q.PA ? "Pflegeassistenz" : "Betreuungskraft",
      email: `${id.toLowerCase()}@example.invalid`,
      zugehoerigkeit: [{ ab: beginn, einheitId: eid }],
      eintritt: beginn,
      austritt: null,
      wochenstunden: stunden[(i + 1) % stunden.length],
      qualifikationen: [art, q.HYG],
      qualNachweise: [{ qualId: art, ablauf: null, datei: null }, { qualId: q.HYG, ablauf: "2027-09-30", datei: null }],
      einschraenkungen: { keineNacht: i % 23 === 0, keinAlleindienst: false, maxDiensteWoche: null, wiedereingliederung: null },
      teilzeit: null,
      geburtstag: "1986-04-12",
      springer: false,
      rolle: "mitarbeiter",
      bereich: eid,
      verfuegbarkeit: { aktiv: false, raster: Array(21).fill(true) },
      nachweise: [],
      imSchichtdienst: true,
      status: "aktiv",
    };
  });
  m.abweichungen = {};
  m.abwesenheiten = [];
  m.wuensche = [];
  m.freigaben = {};
  return m;
}

describe("P0 Planer WeakMap, globale Kappe und Worker-Rückkanal (192/24 MB)", () => {
  it("läuft im echten Worker-Pool (speicherMb=192, jungMb=24, ohne NODE_OPTIONS) für 75 MA monolithisch und 499 MA partitioniert ohne planer-speicher und ohne vorschlag-zu-gross", { timeout: 180000 }, async () => {
    const childCode = `
      import { rechenpoolErzeugen, ergebnisGroesse } from "./server/lib/planer-rechenpool.mjs";
      const f = JSON.parse(await new Promise((res, rej) => {
        const chunks = [];
        process.stdin.on("data", (c) => chunks.push(c));
        process.stdin.on("end", () => res(Buffer.concat(chunks).toString("utf8")));
        process.stdin.on("error", rej);
      }));
      const pool = rechenpoolErzeugen({
        grenzen: { worker: 1, speicherMb: 192, jungMb: 24, ergebnisMb: 8, laufzeitMs: 120000 },
      });
      const besitz = { raum: "sk-raum", mandantId: "sk-m", wer: "p:1" };
      const out = [];
      try {
        for (const item of f.laeufe) {
          const r = pool.einreihen({
            art: "vorschlag",
            besitz: { ...besitz, mandantId: item.bestand.id },
            bestand: item.bestand,
            ym: f.ym,
            heute: f.heute,
            optionen: { freigabe: true, sollOrientiert: true },
          });
          if (!r.ok) { out.push({ label: item.label, einreihenFehler: r.code }); continue; }
          const e = await pool.warten(r.auftragId, { ...besitz, mandantId: item.bestand.id });
          const p = e?.ergebnis?.planer || null;
          out.push({
            label: item.label,
            zustand: e.zustand,
            code: e.code ?? null,
            status: p?.status ?? null,
            partition: p?.partition ?? null,
            gesetztAnzahl: Array.isArray(p?.gesetzt) ? p.gesetzt.length : null,
            ausgeschoepft: !!p?.aufwand?.ausgeschoepft,
            teilvorschlag: p?.teilvorschlag ?? null,
            fortsetzungMoeglich: p?.fortsetzungMoeglich ?? null,
            abschnitt: p?.abschnitt ?? null,
            hatAbweichungen: !!(p && Object.prototype.hasOwnProperty.call(p, "abweichungen")),
            ergebnisBytes: e?.ergebnis ? ergebnisGroesse(e.ergebnis, 16 * 1024 * 1024) : null,
            berichtFehler: e?.ergebnis?.berichtFehler ?? null,
          });
        }
      } finally {
        await pool.schliessen();
      }
      process.stdout.write(JSON.stringify(out));
    `;
    const input = JSON.stringify({
      ym: YM,
      heute: HEUTE,
      laeufe: [
        { label: "75ma-mono", bestand: baueBetrieb(75, 5) },
        { label: "499ma-part", bestand: baueBetrieb(499, 30) },
      ],
    });
    const proc = execFileAsync(process.execPath, ["--input-type=module", "-e", childCode], {
      cwd: WURZEL,
      env: { PATH: process.env.PATH || "" },
      maxBuffer: 16 * 1024 * 1024,
    });
    proc.child.stdin?.end(input);
    const { stdout } = await proc;
    const erg = JSON.parse(stdout);
    expect(erg).toHaveLength(2);

    const mono = erg[0];
    expect(mono.code).toBeNull();
    expect(mono.zustand).toBe("fertig");
    expect(mono.status).toBe("ok");
    expect(mono.partition).toBeNull();
    expect(mono.gesetztAnzahl).toBeGreaterThan(0);
    expect(mono.gesetztAnzahl).toBeLessThanOrEqual(UEBERNAHME_GRENZE.eintraege);
    expect(mono.hatAbweichungen).toBe(false);
    expect(mono.berichtFehler).toBe(false);
    expect(mono.ergebnisBytes).toBeLessThan(8 * 1024 * 1024);

    const part = erg[1];
    expect(part.code).toBeNull();
    expect(part.zustand).toBe("fertig");
    expect(part.status).toBe("ok");
    expect(part.partition).toMatchObject({ art: "einheiten", teile: 30, personen: 499, gekappt: true });
    /* PR #809 (verlustfrei): Abschnitt endet einheitenbündig VOR der Einheit, die nicht mehr ganz hineinpasst — ausdrücklich als Teilvorschlag. */
    expect(part.gesetztAnzahl).toBeGreaterThan(0);
    expect(part.gesetztAnzahl).toBeLessThanOrEqual(PLANER_EINTEILUNGEN_HOECHST);
    expect(part.teilvorschlag).toBe(true);
    expect(part.fortsetzungMoeglich).toBe(true);
    expect(part.abschnitt).toMatchObject({ einheitenGesamt: 30, einteilungen: part.gesetztAnzahl });
    expect(part.abschnitt.einheitenGeplant).toBeGreaterThan(0);
    expect(part.abschnitt.einheitenGeplant + part.abschnitt.einheitenOffen).toBe(30);
    expect(part.gesetztAnzahl).toBeLessThanOrEqual(UEBERNAHME_GRENZE.eintraege);
    expect(part.ausgeschoepft).toBe(true);
    expect(part.hatAbweichungen).toBe(false);
    expect(part.berichtFehler).toBe(false);
    expect(part.ergebnisBytes).toBeLessThan(8 * 1024 * 1024);
  });

  it("erzwingt globale Restbudget-Kappe direkt in planeVorschlagPartitioniert, lehnt > 2000 fail-closed ab und erhält abweichungen bei direktem rechnen()", { timeout: 120000 }, () => {
    const m499 = baueBetrieb(499, 30);
    const r500 = mitTagesdatum(HEUTE, () => planeVorschlag(m499, YM, {
      freigabe: true,
      sollOrientiert: true,
      maxEinteilungen: 500,
      heuteTag: HEUTE,
    }));
    expect(r500.status).toBe("ok");
    expect(r500.partition).toMatchObject({ art: "einheiten", teile: 30, personen: 499, gekappt: true });
    /* Einheitenbündig: nie mitten in einer Einheit geschnitten, solange sie allein hineinpasst (≤ 500, ganze Einheiten). */
    expect(r500.gesetzt.length).toBeGreaterThan(0);
    expect(r500.gesetzt.length).toBeLessThanOrEqual(500);
    expect(r500.teilvorschlag).toBe(true);
    expect(r500.fortsetzungMoeglich).toBe(true);
    expect(r500.abschnitt).toMatchObject({ einheitenGesamt: 30, einteilungen: r500.gesetzt.length });
    expect(r500.partition.abschnittEndeVor).toBe(r500.abschnitt.einheitenGeplant);
    expect(r500.aufwand?.ausgeschoepft).toBe(true);

    const r0 = mitTagesdatum(HEUTE, () => planeVorschlag(m499, YM, {
      freigabe: true,
      sollOrientiert: true,
      maxEinteilungen: 0,
      heuteTag: HEUTE,
    }));
    expect(r0.status).toBe("ok");
    expect(r0.gesetzt).toEqual([]);
    expect(r0.partition).toMatchObject({ art: "einheiten", teile: 30, personen: 499, gekappt: true });
    expect(r0.teilvorschlag).toBe(true);
    expect(r0.abschnitt).toMatchObject({ einheitenGeplant: 0, einheitenGesamt: 30, einheitenOffen: 30, einteilungen: 0 });
    expect(r0.aufwand?.ausgeschoepft).toBe(true);

    const m75 = baueBetrieb(75, 5);
    const rBad = mitTagesdatum(HEUTE, () => planeVorschlag(m75, YM, {
      freigabe: true,
      sollOrientiert: true,
      maxEinteilungen: PLANER_EINTEILUNGEN_HOECHST + 1,
      heuteTag: HEUTE,
    }));
    expect(rBad.status).toBe("ungueltig");

    const direkt = rechnen({
      art: "vorschlag",
      bestand: tiefEinfrieren(m75),
      ym: YM,
      heute: HEUTE,
      optionen: { freigabe: true, sollOrientiert: true },
    });
    expect(direkt.ok).toBe(true);
    if (direkt.ok) {
      expect(Object.prototype.hasOwnProperty.call(direkt.ergebnis.planer, "abweichungen")).toBe(true);
      expect(direkt.ergebnis.planer.gesetzt.length).toBeGreaterThan(0);
      expect(direkt.ergebnis.planer.gesetzt.length).toBeLessThanOrEqual(PLANER_EINTEILUNGEN_HOECHST);
    }
  });
});
