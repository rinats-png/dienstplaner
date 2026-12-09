/* ==========================================================================
   Rückweg-Stand: Das Löschbuch eines neueren Stands (Art „raum“, Sperrmenge `ohne`) wird gelesen, erhalten, beachtet
   und fortgeschrieben. BUCH wurde mit dem Kandidaten 19b86fb5 erzeugt. Der Rundlauf Kandidat → Rückweg → Kandidat
   läuft nur mit CENTRIC_KANDIDAT_VERZ=<Checkout des Kandidaten>. Synthetische Daten, Temp-Verzeichnisse.
   ========================================================================== */
// zeit-ok: Tage werden fest übergeben.
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import * as L from "../server/lib/loeschbuch.mjs";

const P = "pfeffer-rueckweg-loeschbuch-0123456789";
const BUCH = {"fassung":1,"id":"7a6fc30403cd37d27516019e420e6287","ids":["7a6fc30403cd37d27516019e420e6287"],"epoche":"5a671797b5d899e818c46ceac06e9bfc","eintraege":[{"n":1,"am":"2026-12-09","art":"person","raum":"160c81e401db8b211a72b83592209006f79894bae9e123ac119f19a18e6e30db","mandant":"1380f4723c67146038fb09611341077725bbe1df575238de840486ceec2f87bd","ziel":"5ca3b458321dc0c28211f3dd99cb1e876c3b5848be4316f9e69dcdadd426627f","vor":"0000000000000000000000000000000000000000000000000000000000000000","mac":"efede7e88cb54b77aaeec0ab543a32b55396694e7677673dc8a35aa149c94bc7"},{"n":2,"am":"2026-12-09","art":"loeschlauf","raum":"160c81e401db8b211a72b83592209006f79894bae9e123ac119f19a18e6e30db","mandant":"1380f4723c67146038fb09611341077725bbe1df575238de840486ceec2f87bd","ziel":"8b636c09593ded11c8a11e2def91478135d30ef69c565b399d9a1707b3bda767","tag":"2026-12-01","vor":"efede7e88cb54b77aaeec0ab543a32b55396694e7677673dc8a35aa149c94bc7","ohne":["planerRueckgaengig","standort"],"mac":"af339cc3d7da0834b9e95396a75c3fe284092f9c22326da9adab00b198c28b7e"},{"n":3,"am":"2026-12-09","art":"raum","raum":"d329a239fca4cac95451ecb9be3f47084fa38ed625529296fb8f1c7ee49c7af5","mandant":"b405cb2465ed890bc54cf7cec6ce851beef9b4d8532d7d6f2531ae4f90b757d3","ziel":"bba070df1afcc37c49a1107c601d2865d69f53e1cd750c1fd341ce02c31cf2ab","vor":"af339cc3d7da0834b9e95396a75c3fe284092f9c22326da9adab00b198c28b7e","mac":"93e86a04739a7a770b2438b43fc850f9ba0299f4c9219d970a9fce5e7ff69b36"}],"siegel":"68f53c8a1075d619b3dbf254d52c790acbf78e56b1f60f93b840b58d755316fe"};
const kopie = () => structuredClone(BUCH);
const siegeln = (b) => ({ ...b, siegel: L.loeschbuchSiegel(b, P) });
let wurzel;
beforeAll(async () => {
  wurzel = await mkdtemp(path.join(tmpdir(), "centric-rueckweg-"));
  process.env.CENTRIC_DATEN = path.join(wurzel, "daten");
  process.env.CENTRIC_ZUSTAND = path.join(wurzel, "zustand");
  process.env.CENTRIC_ABLAGE = "dateien";
  process.env.CENTRIC_PFEFFER = P;
});
afterAll(async () => { delete process.env.CENTRIC_LOESCHBUCH; await rm(wurzel, { recursive: true, force: true }); });

describe("Rückweg: Löschbuch des neueren Stands", () => {
  it("liest und führt fort, ohne Einträge zu ändern; Raumeintrag idempotent", () => {
    const b = L.loeschbuchPruefen(kopie(), P);
    expect(L.eintragAnhaengen(b, { art: "raum", raum: "r-weg" }, "2026-12-10", P)).toBe(false);
    /* Lauf ohne Serverweg am gebuchten Tag hebt die Sperrmenge nicht auf. */
    expect(L.eintragAnhaengen(b, { art: "loeschlauf", raum: "r-bleibt", mandantId: "m1", tag: "2026-12-01" }, "2026-12-10", P)).toBe(false);
    expect(L.eintragAnhaengen(b, { art: "person", raum: "r-bleibt", mandantId: "m1", personId: "p2" }, "2026-12-10", P)).toBe(true);
    L.loeschbuchPruefen(siegeln(b), P);
    expect(b.eintraege.slice(0, 3)).toEqual(BUCH.eintraege);
    const ziel = kopie();
    expect(L.loeschbuchVereinen(ziel, b)).toBe(1);
    L.loeschbuchPruefen(siegeln(ziel), P);
  });

  it("bleibt fail-closed bei Unbekanntem und Veränderung", () => {
    for (const aendern of [(e) => { e[2].art = "fremd"; }, (e) => { e[1].ohne = ["fremd"]; }, (e) => { delete e[1].ohne; },
      (e) => { e[0].ohne = ["plan"]; }]) {
      const b = kopie(); aendern(b.eintraege);
      expect(() => L.loeschbuchPruefen(siegeln(b), P)).toThrow();
    }
  });

  it("Nachspielen löscht nie mehr als die Sperrmenge; Raumeintrag löscht nichts", () => {
    const rufe = [];
    const werkzeug = { pfeffer: P, anonymisiere: (p) => ({ id: p.id, anonym: true }),
      raeumen: (m, tag, o) => { rufe.push([tag, o ? [...o.gesperrt].sort() : []]); return { mandant: m }; } };
    L.bestandBereinigen(kopie(), { mandanten: [{ id: "m1", personen: [] }] }, "r-bleibt", werkzeug);
    expect(rufe).toEqual([["2026-12-01", ["planerRueckgaengig", "standort"]]]);
    const weg = { mandanten: [{ id: "m1", personen: [{ id: "p1" }] }] };
    expect(L.bestandBereinigen(kopie(), weg, "r-weg", werkzeug)).toEqual({ bestand: weg, geaendert: 0 });
  });

  it("„standort“ allein sperrt nur die Standort-Löschung", async () => {
    const A = await import("../server/lib/aufbewahrung.mjs");
    const m = { id: "m1", personen: [], einstempeln: { "a|2026-08-01": { start: "06:00", ortStart: "X", geprueftStart: true } } };
    expect(A.vorschau(m, "2026-12-01").standort).toBe(1);
    expect(A.vorschau(m, "2026-12-01", { gesperrt: new Set(["standort"]) }).standort).toBe(0);
  });

  it("an: gelöschter Raum wird weder freigegeben noch zurückgespielt", async () => {
    const { getStore } = await import("../server/lib/ablage.mjs");
    const st = getStore({ name: "centric", consistency: "strong" });
    const { mkdir } = await import("node:fs/promises");
    await mkdir(process.env.CENTRIC_ZUSTAND, { recursive: true });
    await writeFile(path.join(process.env.CENTRIC_ZUSTAND, L.LOESCHBUCH_DATEI), JSON.stringify(BUCH));
    process.env.CENTRIC_LOESCHBUCH = "true";
    expect(await L.raumFreigabe(st, "r-weg")).toEqual({ frei: false, grund: "raum-geloescht" });
    expect(await L.bestandVorFreigabe(st, "r-weg", { mandanten: [] })).toEqual({ ok: false, grund: "raum-geloescht" });
    delete process.env.CENTRIC_LOESCHBUCH;
  });
});

describe.skipIf(!process.env.CENTRIC_KANDIDAT_VERZ)("Rundlauf Kandidat → Rückweg → Kandidat", () => {
  it("jeder liest und führt das Buch des anderen fort", async () => {
    const K = await import(/* @vite-ignore */ path.join(process.env.CENTRIC_KANDIDAT_VERZ, "server/lib/loeschbuch.mjs"));
    const verz = path.join(wurzel, "rundlauf");
    const neu = K.loeschbuchNeu();
    const lauf = { art: "loeschlauf", raum: "r", mandantId: "m", tag: "2026-12-01", serverweg: true };
    for (const e of [{ ...lauf, ohne: ["standort"] }, { art: "raum", raum: "weg" }]) K.eintragAnhaengen(neu, e, "2026-12-09", P);
    await K.loeschbuchSchreiben(verz, neu, { pfeffer: P });
    const alt = await L.loeschbuchLesen(verz, { pfeffer: P });
    /* Offener Nachtrag des Kandidaten, vom Rückweg-Stand nachgetragen: zweiter Serverlauf und weitere Raumlöschung. */
    for (const e of [{ ...lauf, ohne: ["grund"] }, { art: "raum", raum: "weg2" }, { art: "konto", accountId: "k1" }])
      expect(L.eintragAnhaengen(alt, e, "2026-12-10", P)).toBe(true);
    await L.loeschbuchSchreiben(verz, alt, { pfeffer: P });
    const wieder = await K.loeschbuchLesen(verz, { pfeffer: P });
    expect(wieder.eintraege.map((e) => e.art)).toEqual(["loeschlauf", "raum", "loeschlauf", "raum", "konto"]);
    for (const e of [{ ...lauf, ohne: ["grund"] }, { art: "raum", raum: "weg2" }])
      expect(K.eintragAnhaengen(wieder, e, "2026-12-11", P)).toBe(false);
    expect(K.eintragAnhaengen(wieder, { art: "raum", raum: "weg3" }, "2026-12-11", P)).toBe(true);
    await K.loeschbuchSchreiben(verz, wieder, { pfeffer: P });
    expect((await L.loeschbuchLesen(verz, { pfeffer: P })).eintraege).toHaveLength(6);
  });
});
