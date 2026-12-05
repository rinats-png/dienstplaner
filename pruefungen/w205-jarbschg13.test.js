/* ==========================================================================
   W205 Punkt 5 (A-7, JArbSchG § 13): Jugendliche brauchen nach Ende der täglichen Arbeitszeit mindestens 12 Stunden
   ununterbrochene Freizeit. Die Planprüfung meldet das als HINWEIS (schwere „info“, Gruppe „Schutzvorschriften“) — DUNKEL
   hinter CENTRIC_JARBSCHG13_HINWEIS (Vorgabe aus, nur genau `true`). Damit ist nicht entschieden, ob die Regel hart gilt
   (Sperre) oder als Hinweis: Das bleibt eine Betreiberfrage. Unter der Ruhezeitgrenze des Betriebs (mind. 11 h) meldet
   schon der Ruhezeitbefund; der Hinweis kommt dann nicht doppelt. Synthetische Daten.
   ========================================================================== */
// zeit-ok: Tage fest.
import { describe, it, expect, afterEach } from "vitest";
import { readFileSync } from "node:fs";
import { demobestand, pruefen } from "../src/lib/fachlogik.js";
import { jugendfreizeitAn, jugendfreizeitSetzen, JUGEND_FREIZEIT_STUNDEN } from "../server/lib/jarbschg13.mjs";

const S = "CENTRIC_JARBSCHG13_HINWEIS";
afterEach(() => { delete process.env[S]; jugendfreizeitSetzen(undefined); });

/** Person p16 (16 Jahre): Dienst J1 bis 18:30, am Folgetag Beginn um `start` — Freizeit dazwischen. */
function betrieb(start, geburtstag = "2010-06-01") {
  const m = structuredClone(demobestand().mandanten[0]);
  m.dienstarten.push({ ...m.dienstarten[0], id: "J1", name: "Jugend lang", kurz: "J1", start: "08:00", ende: "18:30", pause: 60 },
    { ...m.dienstarten[0], id: "J2", name: "Jugend früh", kurz: "J2", start, ende: "12:00", pause: 30 });
  const p = m.personen[1];
  p.geburtstag = geburtstag;
  for (const d of ["2026-12-05", "2026-12-06", "2026-12-09"]) m.abweichungen[`${p.id}|${d}`] = "-";
  m.abweichungen[`${p.id}|2026-12-07`] = "J1";
  m.abweichungen[`${p.id}|2026-12-08`] = "J2";
  return { m, p };
}
const jugend = (m, p) => pruefen(m, "2026-12-07", "2026-12-08").filter((b) => b.personId === p.id && String(b.ref).includes("jarbschg13"));

describe("W205 JArbSchG § 13 (Hinweis, dunkel)", () => {
  it("J1 Schalter nur bei genau `true`; Vorgabe aus; 12 Stunden", () => {
    expect(JUGEND_FREIZEIT_STUNDEN).toBe(12);
    for (const w of [undefined, "", "1", "TRUE", " true", "ja"]) expect(jugendfreizeitAn({ [S]: w }), String(w)).toBe(false);
    expect(jugendfreizeitAn({ [S]: "true" })).toBe(true);
  });
  it("J2 aus: kein Befund (11,5 h Freizeit, 16 Jahre)", () => {
    const { m, p } = betrieb("06:00");
    expect(jugend(m, p)).toEqual([]);
  });
  it("J3 an: ein Hinweis (info, Schutzvorschriften) unter 12 h; ab 12 h und für Erwachsene keiner", () => {
    process.env[S] = "true";
    const { m, p } = betrieb("06:00");
    const b = jugend(m, p);
    expect(b).toHaveLength(1);
    expect(b[0]).toMatchObject({ art: "schutz", schwere: "info", datum: "2026-12-08" });
    expect(b[0].titel).toContain("§ 13 JArbSchG");
    expect(b[0].text).toContain("11,5 h");
    const zwoelf = betrieb("06:30");
    expect(jugend(zwoelf.m, zwoelf.p)).toEqual([]);
    const erwachsen = betrieb("06:00", "1990-01-01");
    expect(jugend(erwachsen.m, erwachsen.p)).toEqual([]);
  });
  it("J4 an: unter der Ruhezeitgrenze meldet der Ruhezeitbefund — kein zweiter Hinweis", () => {
    process.env[S] = "true";
    const { m, p } = betrieb("05:00");   // 10,5 h
    expect(jugend(m, p)).toEqual([]);
    expect(pruefen(m, "2026-12-07", "2026-12-08").some((b) => b.personId === p.id && b.art === "ruhezeit" && b.datum === "2026-12-08")).toBe(true);
  });
  it("J5 Oberfläche: der Server meldet den Schalter im GET, die Oberfläche setzt ihn (fehlt die Angabe: aus)", () => {
    jugendfreizeitSetzen(true);
    const { m, p } = betrieb("06:00");
    expect(jugend(m, p)).toHaveLength(1);
    jugendfreizeitSetzen(false);
    process.env[S] = "true";
    const neu = betrieb("06:00");       // neuer Bestand (die Engine merkt sich Ergebnisse je Bestand)
    expect(jugend(neu.m, neu.p)).toEqual([]);   // die gesetzte Angabe der Oberfläche gilt vor der Umgebung
    const d = readFileSync(new URL("../server/funktionen/daten.mjs", import.meta.url), "utf8");
    expect(d).toMatch(/\.\.\.\(jugendfreizeitAn\(\) \? \{ jugendFreizeitHinweis: true \} : \{\}\)/);
    const sp = readFileSync(new URL("../src/speicher.js", import.meta.url), "utf8");
    expect(sp).toContain("jugendfreizeitSetzen(daten.jugendFreizeitHinweis === true);");
  });
  it("J6 registriert: Release-Schalter (schalter-aus), Handbuch, .env.example, Härtung, Inventur, NACH_E8", () => {
    const lies = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");
    expect(JSON.parse(lies("docs/acc45/RELEASE-SCHALTER.json")).variablen[S]).toMatchObject({ klasse: "schalter-aus" });
    expect(lies("docs/BETRIEBSHANDBUCH.md")).toContain(`| \`${S}\` |`);
    expect(lies(".env.example")).toContain(`# ${S}=true`);
    expect(JSON.parse(lies("deploy/haertung-soll.json")).umgebung).toContain(S);
    expect(lies("deploy/inventur-konsole.sh")).toMatch(new RegExp(`^${S}$`, "m"));
    expect(lies("pruefungen/w113-auslieferung.test.js")).toMatch(new RegExp(`const NACH_E8 = Object\\.freeze\\(\\[[^\\]]*"${S}"`));
  });
});
