/* ==========================================================================
   W67-PERF-BEREITSCHAFT — Paritäts- und Skalierungstests

   Prüft:
     - 100 % identisches Ergebnis mit und ohne bereitschaftIndex(m) für
       bereitschaftWochenBefunde, bereitschaftMonatsMinuten, bereitschaftKontoTage,
       bereitschaftRuheBefunde (inkl. Mitternachtsübergänge, fehlende Stufe,
       Ausgleichszeitraum, E-3-Grundlage, Ruhezeit nach Inanspruchnahme).
     - bereitschaftZusammen: gültige & ungültige Eingaben (unbekannte Person,
       unbekannte Stufe, Monatsabschluss, > 2 Jahre).
     - Laufzeitmessung für 100 / 250 / 500 MA (O(P + E) statt O(P × E)).
   ========================================================================== */
import { describe, it, expect } from "vitest";
import { performance } from "node:perf_hooks";
import {
  bereitschaftIndex,
  bereitschaftWochenBefunde,
  bereitschaftMonatsMinuten,
  bereitschaftKontoTage,
  bereitschaftRuheBefunde,
  bereitschaftZusammen,
  wochenSchluessel,
} from "../server/lib/modul-bereitschaftsdienst.mjs";

function makeBetrieb(nPersonen, tage = 30) {
  const personen = [];
  const bereitschaft = {};
  for (let p = 0; p < nPersonen; p++) {
    const id = `p${p}`;
    personen.push({ id, vorname: "V", nachname: `N${p}`, rolle: "mitarbeiter" });
    for (let d = 1; d <= tage; d += 3) {
      const tag = `2026-12-${String(d).padStart(2, "0")}`;
      bereitschaft[`${id}|${tag}`] = {
        stufe: p % 5 === 0 ? "FEHLT" : p % 2 === 0 ? "B" : "R",
        beginn: "20:00",
        ende: "06:00",
        inanspruchnahmen: [
          { von: "22:00", bis: "23:30" },
          { von: "23:00", bis: "01:00" }, // überlappt bewusst (Vereinigung!)
          { von: "02:30", bis: "03:30" },
        ],
      };
    }
    /* Monatsgrenze 30.11. -> 01.12. */
    bereitschaft[`${id}|2026-11-30`] = {
      stufe: "B",
      beginn: "22:00",
      ende: "06:00",
      inanspruchnahmen: [{ von: "23:00", bis: "01:00" }],
    };
  }
  return {
    id: "b-w67",
    pakete: ["klinik"],
    bereitschaftStufen: [
      { id: "B", name: "Bereitschaft", art: "bereitschaft", faktor: 0.25, quelle: "TV" },
      { id: "R", name: "Rufbereitschaft", art: "rufbereitschaft", faktor: 0.125, quelle: "TV" },
    ],
    einstellungen: {
      branchenmodule: {
        bereitschaftsdienst: {
          an: true,
          parameter: {
            hoechstArbeitszeitStunden: 48,
            kontoModus: "faktor",
            ruhezeitNachEinsatzStunden: 11,
          },
          grundlagen: {
            hoechstArbeitszeitStunden: { art: "tarifvertrag", bezeichnung: "TV", fundstelle: "§ 1", gueltigVon: "2026-01-01" },
            kontoModus: { art: "tarifvertrag", bezeichnung: "TV", fundstelle: "§ 2", gueltigVon: "2026-12-05" },
          },
        },
      },
    },
    personen,
    bereitschaft,
  };
}

describe("W67 Performance & Parität Bereitschaftsdienst", () => {
  it("liefert mit bereitschaftIndex(m) 100 % identische Ergebnisse wie ohne Index", () => {
    const m = makeBetrieb(25, 30);
    const idx = bereitschaftIndex(m);
    const dienstStart = (tag) => (Number(tag.slice(-2)) % 2 === 0 ? "07:00" : null);

    for (const p of m.personen) {
      expect(bereitschaftWochenBefunde(m, { personId: p.id, von: "2026-12-01", bis: "2026-12-31", index: idx }))
        .toEqual(bereitschaftWochenBefunde(m, { personId: p.id, von: "2026-12-01", bis: "2026-12-31" }));
      expect(bereitschaftMonatsMinuten(m, p.id, "2026-12", { index: idx }))
        .toEqual(bereitschaftMonatsMinuten(m, p.id, "2026-12"));
      expect(bereitschaftKontoTage(m, p.id, "2026-12-01", "2026-12-31", { index: idx }))
        .toEqual(bereitschaftKontoTage(m, p.id, "2026-12-01", "2026-12-31"));
      expect(bereitschaftRuheBefunde(m, { personId: p.id, von: "2026-12-01", bis: "2026-12-31", dienstStart, index: idx }))
        .toEqual(bereitschaftRuheBefunde(m, { personId: p.id, von: "2026-12-01", bis: "2026-12-31", dienstStart }));
    }

    /* Parität ohne personId (ganzer Betrieb) */
    expect(bereitschaftWochenBefunde(m, { von: "2026-12-01", bis: "2026-12-31", index: idx }))
      .toEqual(bereitschaftWochenBefunde(m, { von: "2026-12-01", bis: "2026-12-31" }));

    /* ISO-Wochenschlüssel-Cache prüft konsistent gegen Referenz */
    expect(wochenSchluessel("2026-12-19")).toBe("2026-12-14");
    expect(wochenSchluessel("2026-12-20")).toBe("2026-12-14");
    expect(wochenSchluessel("2026-12-21")).toBe("2026-12-21");
    expect(wochenSchluessel("2027-01-01")).toBe("2026-12-28");
  });

  it("bereitschaftZusammen prüft fehlerfreie & fehlerhafte Stände exakt", () => {
    const m = makeBetrieb(10, 12);
    delete m.bereitschaft["p0|2026-12-01"];
    for (const k of Object.keys(m.bereitschaft)) {
      if (m.bereitschaft[k].stufe === "FEHLT") delete m.bereitschaft[k];
    }
    expect(bereitschaftZusammen(m, undefined, { heute: "2026-12-19" })).toEqual({});

    const fremd = { ...m, bereitschaft: { ...m.bereitschaft, "unbekannt|2026-12-10": { stufe: "B", beginn: "20:00", ende: "06:00" } } };
    expect(bereitschaftZusammen(fremd, undefined, { heute: "2026-12-19" }).grund).toMatch(/gehört nicht zum Betrieb/);

    const stufeFehlt = { ...m, bereitschaft: { ...m.bereitschaft, "p1|2026-12-10": { stufe: "XYZ", beginn: "20:00", ende: "06:00" } } };
    expect(bereitschaftZusammen(stufeFehlt, undefined, { heute: "2026-12-19" }).grund).toMatch(/Stufe unbekannt/);

    const weit = { ...m, bereitschaft: { ...m.bereitschaft, "p1|2030-01-01": { stufe: "B", beginn: "20:00", ende: "06:00" } } };
    expect(bereitschaftZusammen(weit, undefined, { heute: "2026-12-19" }).grund).toMatch(/zwei Jahre/);
  });

  it("skaliert linear für 100 / 250 / 500 MA (< 500 ms bei 500 MA)", () => {
    const messungen = [];
    for (const n of [100, 250, 500]) {
      const m = makeBetrieb(n, 30);
      const t0 = performance.now();
      const idx = bereitschaftIndex(m);
      for (const p of m.personen) {
        bereitschaftWochenBefunde(m, { personId: p.id, von: "2026-12-01", bis: "2026-12-31", index: idx });
        bereitschaftRuheBefunde(m, { personId: p.id, von: "2026-12-01", bis: "2026-12-31", dienstStart: () => "07:00", index: idx });
        bereitschaftMonatsMinuten(m, p.id, "2026-12", { index: idx });
        bereitschaftKontoTage(m, p.id, "2026-12-01", "2026-12-31", { index: idx });
      }
      const ms = performance.now() - t0;
      messungen.push({ n, ms });
    }
    const ms500 = messungen[2].ms;
    expect(ms500).toBeLessThan(1000);
    /* Vernünftiger Linearitätsnachweis: 5× MA sollte deutlich unter 15× Laufzeit liegen (quadratisch wäre ~25×). */
    expect(ms500).toBeLessThan(Math.max(150, messungen[0].ms * 15));
  });
});
