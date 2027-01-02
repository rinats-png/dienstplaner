/* ==========================================================================
   P27-W03 (WP-48.9): Pruefung der Lastlauf-Auswahl und Messberechnungen

   Deckt die gezielten Verbesserungen in werkzeug/wp48-lastlauf.mjs und
   werkzeug/wp48-messung.mjs ab:
   - zellenAusArgs akzeptiert explizite Groessen ausserhalb der 3x3-Matrix
     (z. B. 500/1000 MA) und weist ungueltige Werte mit Fehler ab;
   - zelleMessen liefert bytegleiche Ergebnisse fuer vermerkHeuteMB,
     vermerkHashKB, putHeuteMB und putOhneStempelMB (ohne doppelte
     Volldaten-Stringifizierung);
   - bestandErzeugen bleibt deterministisch (gepinnte SHA-256-Hashes) und
     synthetisch bei nicht-matrixmaessiger Groesse.
   ========================================================================== */
import { createHash } from "node:crypto";
import { describe, it, expect } from "vitest";
import { zellenAusArgs } from "../werkzeug/wp48-lastlauf.mjs";
import { MATRIX, bestandHash, lastBestand, synthetischPruefen } from "../werkzeug/wp48-lastdaten.mjs";
import { zelleMessen, bestandErzeugen, monateBis, LAUFEND, ABNAHME_ZIELE, RUMPF_MAX } from "../werkzeug/wp48-messung.mjs";
import { zerlegen, abdruckText } from "../server/lib/scherben.mjs";

const mb = (bytes) => Math.round((bytes / 1048576) * 100) / 100;
const sha32 = (text) => createHash("sha256").update(text).digest("hex").slice(0, 32);

describe("P27-W03 wp48-lastlauf: zellenAusArgs", () => {
  it("liefert ohne Filter alle neun Zellen der Standardmatrix", () => {
    const z = zellenAusArgs([]);
    expect(z).toHaveLength(MATRIX.personen.length * MATRIX.monate.length);
    expect(z[0]).toEqual({ personen: 60, monate: 12 });
    expect(z[8]).toEqual({ personen: 400, monate: 36 });
  });

  it("erlaubt explizite Zellen ausserhalb der Standardmatrix (500/1000 MA)", () => {
    expect(zellenAusArgs(["--personen", "500", "--monate", "12"])).toEqual([{ personen: 500, monate: 12 }]);
    expect(zellenAusArgs(["--personen", "1000", "--monate", "12"])).toEqual([{ personen: 1000, monate: 12 }]);
    expect(zellenAusArgs(["--personen", "500"])).toEqual([
      { personen: 500, monate: 12 },
      { personen: 500, monate: 24 },
      { personen: 500, monate: 36 },
    ]);
    expect(zellenAusArgs(["--monate", "6"])).toEqual([
      { personen: 60, monate: 6 },
      { personen: 150, monate: 6 },
      { personen: 400, monate: 6 },
    ]);
  });

  it("weist ungueltige oder fehlende Zahlenwerte mit klarem Fehler ab", () => {
    for (const args of [
      ["--personen", "0"],
      ["--personen", "-5"],
      ["--personen", "12.5"],
      ["--personen", "abc"],
      ["--personen"],
      ["--monate", "0"],
      ["--monate", ""],
      ["--monate"],
    ]) {
      expect(() => zellenAusArgs(args), JSON.stringify(args)).toThrow(/positive ganze Zahl/);
    }
  });
});

describe("P27-W03 wp48-messung: Genauigkeit und Determinismus", () => {
  it("haelt gepinnte SHA-256-Hashes und Synthetik auch bei 500 MA ein", () => {
    expect(bestandHash(lastBestand(60, 12))).toBe("677a4a5d42108b5c30317b76db5c98d6d1abef1c93e00332dad7f1d5cf842a43");
    expect(bestandHash(lastBestand(150, 12))).toBe("29083b47bfd69bdc2bfae803e3d96f39243b535f6812c7138cd79b86c51bdb00");
    const gross = bestandErzeugen(500, monateBis(LAUFEND, 1));
    expect(gross.mandanten[0].personen).toHaveLength(500);
    expect(synthetischPruefen(gross)).toEqual([]);
  });

  it("berechnet Vermerk- und PUT-Groessen in zelleMessen exakt wie die Voll-Referenz", async () => {
    const personen = 24;
    const monate = 3;
    const gemessen = await zelleMessen(personen, monate, { ohneAblage: true });
    const b = bestandErzeugen(personen, monateBis(LAUFEND, monate));
    const m = b.mandanten[0];
    const z = zerlegen(b);

    const vermerkRef = { kern: JSON.stringify(z.kern) };
    for (const [id, s] of z.scherben) vermerkRef[id] = abdruckText(s);
    const vermerkRefBytes = Buffer.byteLength(JSON.stringify({ abdruecke: vermerkRef }));
    const hashRef = Object.fromEntries(Object.entries(vermerkRef).map(([k, v]) => [k, sha32(v)]));
    const hashRefKB = Math.round(Buffer.byteLength(JSON.stringify({ abdruecke: hashRef })) / 102.4) / 10;
    const putRefBytes = Buffer.byteLength(JSON.stringify({ bestand: { ...b, session: null }, etag: "7", durch: "Mess" }));
    const einstempelnRefBytes = Buffer.byteLength(JSON.stringify(m.einstempeln));

    expect(gemessen.vermerkHeuteMB).toBe(mb(vermerkRefBytes));
    expect(gemessen.vermerkHashKB).toBe(hashRefKB);
    expect(gemessen.putHeuteMB).toBe(mb(putRefBytes));
    expect(gemessen.putHeute413).toBe(putRefBytes > RUMPF_MAX);
    expect(gemessen.putOhneStempelMB).toBe(mb(putRefBytes - einstempelnRefBytes));
    expect(gemessen.scherben).toBe(monate);
  });

  it("laesst die Abnahmegrenzen unveraendert", () => {
    expect(ABNAHME_ZIELE).toEqual({
      teilPutRumpfBytes: 2048,
      rumpfMax: 6 * 1024 * 1024,
      teilPutP95Ms: 1000,
      abschlussHaltMs: 2000,
      schleifeMs: 200,
    });
  });
});
