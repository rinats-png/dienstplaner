/* ==========================================================================
   WP-19.8 Funktionsdienst — Anbindung der Befunde an die Einteilungsprüfung (Andockpunkt A2)

   Vorher hatte funktionsBefunde außerhalb von Modul und Tests keinen Aufrufer: Besetzungs- und
   Qualifikationshinweise je Funktionsbereich (F2 a) erreichten die Einteilung nie. Jetzt rechnet
   branchenBefunde sie mit — nur bei wirkendem Modul, nur mit Einteilung der Person, nur als Hinweis
   der Befundart „branche“ (sperrt nie), ohne Namen im Text.

   Akzeptanz aus WP19-MODULPLAN.md Abschnitt 8 (f): OP-Saal mit Soll 2 im Frühdienst, eine Person
   zugeordnet → Hinweis; fehlende Qualifikation → Hinweis mit Regel-ID und Prüfstatus; ohne
   Einteilung, ohne Modul, ohne Paket → nichts. Die Nachrechnung des Servers (ohne k.branchen)
   rechnet weiterhin keine Branchenbefunde.
   ========================================================================== */
import { describe, it, expect } from "vitest";
import { sperrtBefund } from "../server/lib/bestaetigungen.mjs";
import { einteilungsBefunde } from "../server/lib/fachpruefung.mjs";
import { BRANCHENMODULE } from "../server/lib/branchenmodule.mjs";
import { branchenbestand } from "./hilfen/branchenbetrieb.mjs";

const MO = "2026-11-02";
const F = { id: "F", name: "Früh", start: "06:00", ende: "14:00" };
const QUALS = [{ id: "q-op", name: "OP-Fachweiterbildung", fachkraft: false, gueltigMonate: null, nachweisPflicht: false }];
const BEREICHE = [{ id: "op", name: "OP-Saal", soll: { F: 2 }, qualifikationen: ["q-op"] }];

const betrieb = ({ module = { funktionsdienst: { an: true } }, pakete = ["klinik"], plan, quals = QUALS } = {}) => {
  const b = branchenbestand({ pakete, branche: "klinik", branchenmodule: module }).mandanten[0];
  const [p0, p1] = b.personen.filter((x) => x.rolle === "mitarbeiter" || x.rolle === "leitung");
  return { ...b, funktionsbereiche: BEREICHE, qualifikationen: quals,
    funktionsPlan: plan === undefined ? { [`${p0.id}|${MO}`]: "op" } : plan, _p: [p0, p1] };
};
const k = (extra = {}) => ({ dienstAm: () => null, alleinOhnePartner: () => false, heute: MO, ...extra });
const nurFunktion = (liste) => liste.filter((b) => b.regel === "branche" && /^FUNKTION-/.test(b.regelId || ""));
const befunde = (m, p, branchen) => nurFunktion(einteilungsBefunde(m, p, F, MO, k(branchen === null ? {} : { branchen: { personenImDienst: () => [p], ...branchen } })));

describe("WP-19.8 — funktionsBefunde ist an die Einteilungsprüfung angebunden", () => {
  it("Soll 2, eine Person im Bereich: Besetzungshinweis (Regel-ID, Stufe hinweis, Art branche), sperrt nie, ohne Namen", () => {
    const m = betrieb();
    const [p] = m._p;
    const b = befunde(m, p, {});
    const besetzung = b.find((x) => x.regelId === "FUNKTION-BESETZUNG-01");
    expect(besetzung).toMatchObject({ regel: "branche", stufe: "hinweis", art: "branche" });
    expect(besetzung.text).toMatch(/OP-Saal: 1 von 2 besetzt/);
    expect(besetzung.text).not.toMatch(new RegExp(p.nachname));
    for (const x of b) expect(sperrtBefund(x.regel)).toBe(false);
  });
  it("fehlende Qualifikation: Hinweis mit Bezeichnung der Qualifikation (Person ohne q-op)", () => {
    const m = betrieb();
    const [p] = m._p;
    const q = befunde(m, p, {}).find((x) => x.regelId === "FUNKTION-QUAL-01");
    expect(q).toMatchObject({ regel: "branche", stufe: "hinweis" });
    expect(q.text).toMatch(/OP-Fachweiterbildung/);
  });
  it("Person ohne Einteilung in einen Funktionsbereich: nichts (auch wenn andere eingeteilt sind)", () => {
    const m = betrieb();
    const [, anderer] = m._p;
    expect(befunde(m, anderer, {})).toEqual([]);
  });
  it("Plan der Person auf einen anderen Tag: nichts", () => {
    const m = betrieb();
    const [p] = m._p;
    expect(befunde({ ...m, funktionsPlan: { [`${p.id}|2026-11-03`]: "op" } }, p, {})).toEqual([]);
  });
  it("Modul aus, Paket fehlt, Registry „geplant“ (Fixture): keine Funktionsbefunde (fail-closed)", () => {
    const [p] = betrieb()._p;
    expect(befunde(betrieb({ module: {} }), p, {})).toEqual([]);
    expect(befunde(betrieb({ pakete: [] }), p, {})).toEqual([]);
    const geplant = BRANCHENMODULE.map((x) => ({ ...x, status: "geplant" }));
    expect(befunde(betrieb(), p, { module: geplant })).toEqual([]);
  });
  it("Nachrechnung des Servers (ohne Besetzung des Dienstes): keine Branchenbefunde", () => {
    const m = betrieb();
    const [p] = m._p;
    expect(befunde(m, p, null)).toEqual([]);
  });
  it("voll besetzt und qualifiziert: kein Hinweis", () => {
    const m0 = betrieb();
    const [p, q] = m0._p;
    const m = { ...m0, funktionsPlan: { [`${p.id}|${MO}`]: "op", [`${q.id}|${MO}`]: "op" } };
    const mitQual = (x) => ({ ...x, qualifikationen: ["q-op"] });
    const alle = einteilungsBefunde(m, mitQual(p), F, MO, k({ branchen: { personenImDienst: () => [mitQual(p), mitQual(q)] } }));
    expect(nurFunktion(alle)).toEqual([]);
  });
  it("Tagesaufgaben bleiben unberührt: ohne Funktionsbereiche keine Funktionsbefunde, andere Branchenbefunde unverändert", () => {
    const m = { ...betrieb(), funktionsbereiche: [], funktionsPlan: {} };
    const [p] = m._p;
    expect(befunde(m, p, {})).toEqual([]);
  });
});
