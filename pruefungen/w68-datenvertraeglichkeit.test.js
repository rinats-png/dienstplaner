/* W68 — Vergleich des Werkzeugs werkzeug/datenvertraeglichkeit.mjs (Hin- und Rückweg zwischen live 5a1dca7b und dem
   Auslieferungsstand). Der Lauf selbst braucht den Quellbaum des Live-Stands (git worktree) und startet zwei Server;
   er läuft deshalb nicht in der Sammelprüfung, sein Ergebnis steht in docs/acc45/AUSLIEFERUNG-2026-12-04.md. Hier wird
   geprüft, dass der Vergleich einen Verlust wirklich meldet — sonst bewiese ein grüner Lauf nichts. */
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { unterschiede, verluste, LIVE_SCHALTER, PROFILE, ALT_STAENDE, PRODUKTIONSSTAND } from "../werkzeug/datenvertraeglichkeit.mjs";

const vorher = { mandanten: [{ id: "m1", personen: [{ id: "a1", angelegtAm: "2026-12-04T10:00:00.000Z", rolle: "mitarbeiter" }],
  einstempeln: { "a1|2026-11-13": { korrekturen: [{ id: "k1", selbstfreigabe: true }] } }, monatsabschluss: { "2026-11": { verlauf: [{ art: "abschluss", selbstfreigaben: 1 }] } } }] };
const kopie = () => JSON.parse(JSON.stringify(vorher));

describe("W68 Datenverträglichkeit: Vergleich", () => {
  it("gleicher Stand: keine Unterschiede", () => {
    expect(unterschiede(vorher, kopie())).toEqual([]);
    expect(verluste(vorher, kopie())).toEqual([]);
  });

  it("fehlendes Serverfeld wird als Verlust gemeldet", () => {
    const b = kopie(); delete b.mandanten[0].personen[0].angelegtAm;
    expect(verluste(vorher, b)).toEqual([{ art: "fehlt", pfad: "/mandanten/0/personen/0/angelegtAm" }]);
  });

  it("geänderter Wert und verkürztes Array werden gemeldet", () => {
    const b = kopie();
    b.mandanten[0].einstempeln["a1|2026-11-13"].korrekturen[0].selbstfreigabe = false;
    b.mandanten[0].monatsabschluss["2026-11"].verlauf = [];
    const v = verluste(vorher, b).map((x) => `${x.art} ${x.pfad}`);
    expect(v).toContain("geaendert /mandanten/0/einstempeln/a1|2026-11-13/korrekturen/0/selbstfreigabe");
    expect(v).toContain("fehlt /mandanten/0/monatsabschluss/2026-11/verlauf/0");
  });

  it("neue Felder sind kein Verlust, aber ein Unterschied", () => {
    const b = kopie(); b.mandanten[0].personen.push({ id: "a3" }); b.mandanten[0].neuesFeld = 1;
    expect(verluste(vorher, b)).toEqual([]);
    expect(unterschiede(vorher, b).map((x) => x.art)).toEqual(["neu", "neu"]);
  });

  it("erlaubte Pfade (Präfix oder Muster) sind ausgenommen, nur diese", () => {
    const b = kopie(); b.mandanten[0].monatsabschluss = {}; delete b.mandanten[0].personen[0].angelegtAm;
    expect(verluste(vorher, b, ["/mandanten/0/monatsabschluss"]).map((x) => x.pfad)).toEqual(["/mandanten/0/personen/0/angelegtAm"]);
    expect(verluste(vorher, b, [/angelegtAm$/, "/mandanten/0/monatsabschluss"])).toEqual([]);
    /* Präfix nur an einer Pfadgrenze: „/mandanten/0/person“ deckt „/mandanten/0/personen/…“ nicht. */
    expect(verluste(vorher, b, ["/mandanten/0/person", "/mandanten/0/monatsabschluss"]).length).toBe(1);
  });

  it("Profil live entspricht dem Schalterstand der Produktion in docs/CENTRIC-STAND.md", () => {
    const stand = readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "docs", "CENTRIC-STAND.md"), "utf8");
    const zeile = stand.split("\n").find((z) => z.startsWith("An: "));
    expect(zeile, "Zeile „An:“ unter „Schalter live“").toBeTruthy();
    const an = Object.fromEntries([...zeile.matchAll(/`(CENTRIC_[A-Z0-9_]+)(?:=([a-z]+))?`/g)].map((m) => [m[1], m[2] || "true"]));
    expect(LIVE_SCHALTER).toEqual(an);
    expect(PROFILE.aus).toEqual({});
    for (const p of ["vierAugen", "vollNeu"]) expect(PROFILE[p].CENTRIC_LOHN_ZWEITE_FREIGABE).toBe("true");
  });

  it("Typwechsel Objekt → Wert ist ein Verlust", () => {
    const b = kopie(); b.mandanten[0].einstempeln = null;
    expect(verluste(vorher, b)).toEqual([{ art: "geaendert", pfad: "/mandanten/0/einstempeln" }]);
  });
});

describe("W249 ALT-Stände", () => {
  it("Vorgabe ist der Produktionsstand mit den Regeln in ALT; der frühere Live-Stand bleibt wählbar", () => {
    expect(PRODUKTIONSSTAND).toBe("b698166b");
    expect(ALT_STAENDE).toEqual({ "5b70b60a": { regelnInAlt: true }, "5a1dca7b": { regelnInAlt: false },
      "99163582": { regelnInAlt: true, w248InAlt: true }, "b698166b": { regelnInAlt: true, w248InAlt: true }, "f0d1e9c5": { regelnInAlt: true, w248InAlt: true } });
  });
});
