/* ==========================================================================
   WP-19.13 — Vertrag der Browser-Specs FD-8 (e2e/wp19-abnahme-funktionsdienst.spec.mjs) und PO-8 (e2e/wp19-abnahme-posten.spec.mjs), ohne Browser:
   axe-Flächen eindeutig und ohne Ausnahme, eigene Räume je Projekt, getrennt von allen anderen; der gemeinsame Seed bleibt unverändert; die Registry
   steht unverändert auf „vorlaeufig“. Die Läufe selbst (isoliert über werkzeug/isoliert.sh) stehen in docs/acc45/wp19-modul-rest-nachweis.md.
   ========================================================================== */
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";
import { modulVon } from "../server/lib/branchenmodule.mjs";

const lies = (datei) => readFileSync(path.join(path.resolve(import.meta.dirname, ".."), datei), "utf8");
const flaechen = (datei, konst) => {
  const q = lies(datei);
  const block = new RegExp(`${konst} = Object\\.freeze\\(\\[([\\s\\S]*?)\\]\\)`).exec(q);
  expect(block, datei).not.toBeNull();
  const n = [...block[1].matchAll(/"([^"]+)"/g)].map((x) => x[1]);
  for (const x of n) expect(q, x).toContain(`"${x}")`);
  return n;
};
const ALLE = [["e2e/branchenmodule-ablauf.spec.mjs", "MODULE_FLAECHEN"], ["e2e/branchenmodule-rest.spec.mjs", "MODULE_REST_FLAECHEN"],
  ["e2e/wp19-abnahme-anlagen-konti.spec.mjs", "ABNAHME_FLAECHEN"], ["e2e/wp19-abnahme-pflege.spec.mjs", "ABNAHME_PFLEGE_FLAECHEN"],
  ["e2e/wp19-abnahme-geteilter-dienst.spec.mjs", "ABNAHME_GETEILT_FLAECHEN"], ["e2e/bp1-eigener-bereich.spec.mjs", "EIGENER_BEREICH_FLAECHEN"],
  ["e2e/wp19-abnahme-funktionsdienst.spec.mjs", "ABNAHME_FUNKTION_FLAECHEN"], ["e2e/wp19-abnahme-posten.spec.mjs", "ABNAHME_POSTEN_FLAECHEN"],
  ["e2e/wp19-abnahme-rotation.spec.mjs", "ABNAHME_ROTATION_FLAECHEN"]];

describe("WP-19.13 FD-8/PO-8: Specs im Vertrag der Modul-Abnahme", () => {
  it("axe-Flächen: je Spec zwei, im Namensmuster, über alle Modul-Specs eindeutig, keine Ausnahme in axe-ausnahmen.json", () => {
    const fd = flaechen("e2e/wp19-abnahme-funktionsdienst.spec.mjs", "ABNAHME_FUNKTION_FLAECHEN");
    const po = flaechen("e2e/wp19-abnahme-posten.spec.mjs", "ABNAHME_POSTEN_FLAECHEN");
    expect(fd.length).toBe(2);
    expect(po.length).toBe(2);
    for (const x of fd) expect(x).toMatch(/^module-abnahme-funktion-[a-z0-9-]+$/);
    for (const x of po) expect(x).toMatch(/^module-abnahme-posten-[a-z0-9-]+$/);
    const alle = ALLE.flatMap(([d, k]) => flaechen(d, k));
    expect(new Set(alle).size).toBe(alle.length);
    for (const x of JSON.parse(lies("e2e/axe-ausnahmen.json")).ausnahmen) expect([...fd, ...po]).not.toContain(x.flaeche);
  });
  it("eigene Räume „abnahme-funktion“ und „abnahme-posten“ je Projekt (360x740, 390x844, 768x1024, 1024x768), von allen anderen Räumen verschieden", async () => {
    const T = await import("../e2e/module-testumgebung.mjs");
    const S = await import("../e2e/module-seed.mjs");
    for (const projekte of [T.ABNAHME_FUNKTION_PROJEKTE, T.ABNAHME_POSTEN_PROJEKTE]) expect([...projekte]).toEqual(["360x740", "390x844", "768x1024", "1024x768"]);
    for (const p of T.ABNAHME_PROJEKTE) {
      const f = T.moduleRaum(p, "abnahme-funktion"), q = T.moduleRaum(p, "abnahme-posten");
      expect(f).toBe(`e2e-module-abnahme-funktion-${p}`);
      expect(q).toBe(`e2e-module-abnahme-posten-${p}`);
      const andere = ["", "rest", "abnahme", "abnahme-pflege", "abnahme-geteilt", "abnahme-pflege-bereich"].map((t) => T.moduleRaum(p, t));
      for (const r of [f, q]) {
        expect(andere).not.toContain(r);
        expect(r.startsWith(S.ABNAHME_PRAEFIX), "Räume der Abnahme: Beschäftigte p1 vorhanden").toBe(true);
        for (const sonder of [S.ABNAHME_PFLEGE_PRAEFIX, S.ABNAHME_GETEILT_PRAEFIX, S.EIGENER_BEREICH_PRAEFIX]) expect(r.startsWith(sonder), `${r} ohne Sonderseed`).toBe(false);
      }
      expect(f).not.toBe(q);
    }
  });
  it("RO-8 Rotation: zwei Flächen, eigene Räume je Projekt, zweite Einheit nur dort", async () => {
    const T = await import("../e2e/module-testumgebung.mjs");
    const S = await import("../e2e/module-seed.mjs");
    const { baueLeerenBetrieb } = await import("../server/lib/leerbetrieb.mjs");
    const ro = flaechen("e2e/wp19-abnahme-rotation.spec.mjs", "ABNAHME_ROTATION_FLAECHEN");
    expect(ro.length).toBe(2);
    for (const x of ro) expect(x).toMatch(/^module-abnahme-rotation-[a-z0-9-]+$/);
    for (const p of T.ABNAHME_ROTATION_PROJEKTE) expect(T.moduleRaum(p, "abnahme-rotation").startsWith(S.ABNAHME_ROTATION_PRAEFIX)).toBe(true);
    const m = S.rotationAbnahmeErgaenzen(S.moduleBetrieb(baueLeerenBetrieb, "m-x"));
    expect(m.einheiten.map((e) => e.id)).toEqual(["e1", "e2"]);
    expect(m.rotationen || {}).toEqual({});
  });
  it("gemeinsamer Seed unverändert: drei Personen im Frühdienst, kein Modul eingeschaltet, kein Objekt, kein Funktionsbereich", async () => {
    const S = await import("../e2e/module-seed.mjs");
    const { baueLeerenBetrieb } = await import("../server/lib/leerbetrieb.mjs");
    const m = S.moduleBetrieb(baueLeerenBetrieb, "m-x");
    expect(S.IM_DIENST).toEqual(["p1", "p2", "p3"]);
    expect(m.objekte || []).toEqual([]);
    expect(m.funktionsbereiche || []).toEqual([]);
    expect(Object.values((m.einstellungen && m.einstellungen.branchenmodule) || {}).filter((x) => x && x.an === true)).toEqual([]);
  });
  it("Registry im Code unverändert „vorlaeufig“ (keine Statusänderung durch diese Abnahme)", () => {
    for (const id of ["posten", "funktionsdienst"]) expect(modulVon(id).status, id).toBe("vorlaeufig");
  });
  it("Alleinarbeit-Hinweis: Liste ohne Rolle „note“ an den Listenelementen (axe-Regel list), Text ohne Zusage zu Notsignal", () => {
    const q = lies("src/module/posten-pflege.js");
    const z = q.split("\n").find((l) => l.includes("hinweise.map"));
    expect(z, "Zeile der Hinweise").toBeTruthy();
    expect(z).not.toContain('role: "note"');
    expect(q).toContain('h("ul", { "aria-label": "Alleinarbeit"');
  });
});
