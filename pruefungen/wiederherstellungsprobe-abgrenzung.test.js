/* ==========================================================================
   Wiederherstellungsprobe: automatische Abgrenzung der acht erwarteten Abweichungen
   (Betreiberentscheidung 15.12.2026, Entscheidung 5 Option B)

   Die p0r-Variante der Probe ist die maßgebliche (55 von 55), die Originalprobe bleibt als Vergleichslauf und weicht auf dem
   Kandidaten in genau acht dokumentierten Punkten ab (N1, N1.feed, N1r, N1r.feed, N4, N4.feed, N4.l, N5). Das Auswertemodul
   werkzeug/wiederherstellungsprobe/abgrenzung.mjs vergleicht ein Ergebnis-JSON mit werkzeug/wiederherstellungsprobe/erwartete-abweichungen.json:
   jede zusätzliche, fehlende oder veränderte Abweichung ist rot („erneut untersuchen“).

   Ohne restic, ohne Server, ohne Netz: Eingaben sind zwei echte Ergebnisdateien (Lauf auf Kandidat 5b91f7ed, nur der Pfad des
   Arbeitsrepositorys durch einen Platzhalter ersetzt) und daraus künstlich veränderte Fassungen. Der echte Lauf braucht restic
   (werkzeug/wiederherstellungsprobe/starten.sh) und ist hier nicht Teil.

   Aufruf: npx vitest run pruefungen/wiederherstellungsprobe-abgrenzung.test.js
   ========================================================================== */
import { describe, it, expect } from "vitest";
import { readFileSync, readdirSync } from "node:fs";
import { spawnSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { bewerte, lesenListe } from "../werkzeug/wiederherstellungsprobe/abgrenzung.mjs";

const wurzel = path.resolve(fileURLToPath(new URL("..", import.meta.url)));
/* Muster zerlegt (wie pruefungen/oeffentliche-angaben.test.js), damit diese Datei den Namen der vertraulichen Ablage nicht wörtlich enthält. */
const z = (...teile) => teile.join("");
const ABLAGE = z("centric", "-vertraulich");
const ordner = path.join(wurzel, "werkzeug", "wiederherstellungsprobe");
const fixtures = path.join(wurzel, "pruefungen", "hilfen", "wiederherstellungsprobe");
const laden = (n) => JSON.parse(readFileSync(path.join(fixtures, n), "utf8"));
const original = () => laden("lauf-original-5b91f7ed.json");
const p0r = () => laden("lauf-p0r-5b91f7ed.json");
const ACHT = ["N1", "N1.feed", "N1r", "N1r.feed", "N4", "N4.feed", "N4.l", "N5"];
const finde = (l, id) => l.pruefungen.find((p) => p.id === id);
const abweichend = (l) => l.pruefungen.filter((p) => !p.ok).map((p) => p.id);

describe("Fixtures sind die echten Läufe (Kandidat 5b91f7ed) und enthalten nichts Vertrauliches", () => {
  it("Original 52 Prüfungen mit genau den acht Abweichungen, p0r 55 Prüfungen ohne Abweichung", () => {
    expect(original().pruefungen).toHaveLength(52);
    expect(abweichend(original()).sort()).toEqual([...ACHT].sort());
    expect(original().pruefungen.filter((p) => !p.ok && !p.luecke).map((p) => p.id)).toEqual(["N1", "N1r", "N4"]);
    expect(p0r().pruefungen).toHaveLength(55);
    expect(abweichend(p0r())).toEqual([]);
    expect(original().commit).toBe("5b91f7eda6261f1ffb16340d6c98a2a62af3b50f");
    expect(p0r().commit).toBe(original().commit);
  });
  it("keine Heimat-, Temp- oder Ablagepfade, keine Zugangsdaten in den Fixtures und der Liste", () => {
    const dateien = readdirSync(fixtures).filter((f) => /^lauf-.*\.json$/.test(f)).map((f) => path.join(fixtures, f)).concat([path.join(ordner, "erwartete-abweichungen.json")]);
    expect(dateien).toHaveLength(3);
    for (const n of dateien) {
      const t = readFileSync(n, "utf8");
      expect(t, n).not.toMatch(new RegExp(`/home/|/tmp/|/Users/|${ABLAGE}|\\.local/share|BEGIN [A-Z ]*KEY`));
      expect(t, n).not.toMatch(/passwort["']?\s*:\s*["'][^"']{8,}/i);
    }
    expect(original().repo).toBe("<WH_REPO>");
  });
});

describe("Liste erwartete-abweichungen.json", () => {
  const liste = lesenListe();
  it("nennt genau die acht Abweichungen des Originals, die maßgebliche Probe hat keine", () => {
    expect(liste.vergleich.abweichungen.map((a) => a.kennung)).toEqual(ACHT);
    expect(liste.vergleich.pruefungen).toBe(52);
    expect(liste.massgeblich.pruefungen).toBe(55);
    expect(liste.massgeblich.abweichungen).toEqual([]);
    expect(liste.massgeblich.datei).toBe("wh-lauf-p0r.mjs");
    expect(liste.vergleich.datei).toBe("wh-lauf.mjs");
  });
  it("jede Abweichung ist einzeln erklärt (alte Erwartung, Geschehen, Grund, Entscheidungsbezug) und stimmt mit dem echten Lauf überein", () => {
    for (const a of liste.vergleich.abweichungen) {
      for (const feld of ["titel", "alteErwartung", "geschieht", "warum", "begruendung", "bewertung"]) expect(String(a[feld] || "").length, `${a.kennung}.${feld}`).toBeGreaterThan(20);
      expect(a.begruendung, a.kennung).toMatch(/15\.12\.2026/);
      expect(a.massgeblichePruefungen.length, a.kennung).toBeGreaterThan(0);
      const echt = finde(original(), a.kennung);
      expect(a.soll, a.kennung).toEqual(echt.soll);
      expect(a.ist, a.kennung).toEqual(echt.ist);
      expect(a.luecke, a.kennung).toBe(echt.luecke);
      // die maßgebliche Probe prüft die Gegenstücke und besteht sie
      for (const id of a.massgeblichePruefungen) expect(liste.massgeblich.kennungen.concat(liste.vergleich.kennungen), `${a.kennung} -> ${id}`).toContain(id);
    }
  });
  it("die Kennungsliste beider Proben stimmt mit den echten Läufen überein", () => {
    expect(liste.vergleich.kennungen).toEqual(original().pruefungen.map((p) => p.id));
    expect(liste.massgeblich.kennungen).toEqual(p0r().pruefungen.map((p) => p.id));
  });
  it("die Kennungen stehen in den Probe-Skripten (erzeugte Teilpunkte .feed/.einladung ausgenommen)", () => {
    for (const [feld, datei] of [["vergleich", "wh-lauf.mjs"], ["massgeblich", "wh-lauf-p0r.mjs"]]) {
      const text = readFileSync(path.join(ordner, datei), "utf8");
      for (const id of liste[feld].kennungen.filter((k) => !/\.(feed|einladung)$/.test(k))) expect(text, `${datei}: ${id}`).toContain(`"${id}"`);
    }
  });
});

describe("Original-Lauf: genau diese acht Abweichungen => wie dokumentiert", () => {
  it("echter Lauf ist grün mit Status „wie dokumentiert“", () => {
    const b = bewerte(original(), "original");
    expect(b.gruen).toBe(true);
    expect(b.status).toBe("wie dokumentiert");
    expect(b.pruefungen).toBe(52);
    expect(b.abweichungen).toBe(8);
    expect(b.zusaetzlich).toEqual([]);
    expect(b.fehlend).toEqual([]);
    expect(b.veraendert).toEqual([]);
    expect(b.meldungen.join("\n")).not.toMatch(/erneut untersuchen/);
  });
});

describe("p0r-Lauf: 0 Abweichungen (55/55)", () => {
  it("echter Lauf ist grün", () => {
    const b = bewerte(p0r(), "p0r");
    expect(b.gruen).toBe(true);
    expect(b.status).toBe("55/55");
    expect(b.pruefungen).toBe(55);
    expect(b.abweichungen).toBe(0);
  });
});

describe("jede zusätzliche, fehlende oder veränderte Abweichung ist rot", () => {
  const rot = (b, was) => {
    expect(b.gruen, was).toBe(false);
    expect(b.status, was).toBe("rot");
    expect(b.meldungen.join("\n"), was).toMatch(/erneut untersuchen/);
  };

  it("zusätzliche Abweichung im Original (N2 weicht ab)", () => {
    const l = original();
    const p = finde(l, "N2"); p.ist = [0, false, 0]; p.ok = false;
    const b = bewerte(l, "original");
    rot(b, "N2");
    expect(b.zusaetzlich).toEqual(["N2"]);
    expect(b.meldungen.join("\n")).toMatch(/N2/);
  });
  it("zusätzliche Abweichung im p0r-Lauf (schon eine einzige)", () => {
    const l = p0r();
    const p = finde(l, "N4"); p.ist = { ...p.ist, spaet: "offen" }; p.ok = false;
    const b = bewerte(l, "p0r");
    rot(b, "p0r N4");
    expect(b.zusaetzlich).toEqual(["N4"]);
  });
  it("zusätzliche Abweichung bei einer Lücken-Prüfung des p0r-Laufs (N8 nicht mehr offen)", () => {
    const l = p0r();
    const p = finde(l, "N8"); p.ist = { ...p.ist, code: "zu" }; p.ok = false;
    rot(bewerte(l, "p0r"), "p0r N8");
  });
  it("fehlende Abweichung im Original (N4.l stimmt plötzlich wieder)", () => {
    const l = original();
    const p = finde(l, "N4.l"); p.ist = p.soll; p.ok = true;
    const b = bewerte(l, "original");
    rot(b, "N4.l");
    expect(b.fehlend).toEqual(["N4.l"]);
  });
  it("fehlende Abweichung: alle acht behoben (Original = 52/52) ist ebenfalls rot", () => {
    const l = original();
    for (const id of ACHT) { const p = finde(l, id); p.ist = p.soll; p.ok = true; }
    const b = bewerte(l, "original");
    rot(b, "alle behoben");
    expect(b.fehlend.sort()).toEqual([...ACHT].sort());
  });
  it("veränderter Befund: ein Code, der in N1 offen ist, obwohl er zu sein müsste", () => {
    const l = original();
    const p = finde(l, "N1"); p.ist = { ...p.ist, code: "offen" };
    const b = bewerte(l, "original");
    rot(b, "N1 code");
    expect(b.veraendert.map((v) => v.kennung)).toEqual(["N1"]);
    expect(b.zusaetzlich).toEqual([]);
    expect(b.fehlend).toEqual([]);
  });
  it("veränderter Befund: Leitungen in N4 offen statt gesperrt", () => {
    const l = original();
    const p = finde(l, "N4"); p.ist = { ...p.ist, leitung: "offen", leitungB: "offen" };
    rot(bewerte(l, "original"), "N4 leitung");
  });
  it("veränderter Befund: N5 lebt teilweise auf (Konto offen)", () => {
    const l = original();
    const p = finde(l, "N5"); p.ist = { ...p.ist, konto: "offen" };
    const b = bewerte(l, "original");
    rot(b, "N5");
    expect(b.veraendert.map((v) => v.kennung)).toEqual(["N5"]);
  });
  it("veränderte Erwartung der Probe (soll) bei einer bekannten Abweichung", () => {
    const l = original();
    finde(l, "N1.feed").soll = "zu";
    rot(bewerte(l, "original"), "soll");
  });
  it("verändertes Lücken-Kennzeichen bei einer bekannten Abweichung", () => {
    const l = original();
    finde(l, "N1r").luecke = true;
    rot(bewerte(l, "original"), "luecke");
  });
  it("Ergebnis widerspricht sich (ok = true, aber soll ungleich ist) ist rot", () => {
    const l = original();
    const p = finde(l, "N2"); p.ist = [9, false, 9]; // ok bleibt true
    rot(bewerte(l, "original"), "inkonsistent");
  });
  it("Ergebnis widerspricht sich (ok = false, aber soll gleich ist) ist rot", () => {
    const l = p0r();
    finde(l, "N1").ok = false;
    rot(bewerte(l, "p0r"), "inkonsistent 2");
  });
  it("fehlende Prüfung (aus dem Ergebnis entfernt) ist rot, auch wenn alle übrigen grün sind", () => {
    const l = p0r();
    l.pruefungen = l.pruefungen.filter((p) => p.id !== "N5.f");
    const b = bewerte(l, "p0r");
    rot(b, "N5.f entfernt");
    expect(b.meldungen.join("\n")).toMatch(/N5\.f/);
    expect(b.pruefungen).toBe(54);
  });
  it("unbekannte zusätzliche Prüfung ist rot", () => {
    const l = p0r();
    l.pruefungen.push({ id: "N99", text: "neu", soll: 1, ist: 1, ok: true, luecke: false });
    const b = bewerte(l, "p0r");
    rot(b, "N99");
    expect(b.meldungen.join("\n")).toMatch(/N99/);
  });
  it("doppelte Kennung ist rot", () => {
    const l = p0r();
    l.pruefungen.push({ ...l.pruefungen[0] });
    rot(bewerte(l, "p0r"), "doppelt");
  });
  it("Original-Ergebnis gegen die p0r-Erwartung und umgekehrt ist rot (Verwechslung der Proben)", () => {
    rot(bewerte(original(), "p0r"), "original als p0r");
    rot(bewerte(p0r(), "original"), "p0r als original");
  });
  it("unlesbares oder unvollständiges Ergebnis ist rot, unbekannte Variante ein Aufruffehler", () => {
    for (const x of [null, {}, { pruefungen: "x" }, { pruefungen: [] }, { pruefungen: [{ id: "N1" }] }, []]) rot(bewerte(x, "original"), JSON.stringify(x));
    expect(() => bewerte(original(), "andere")).toThrow(/Variante/);
  });
  it("beschädigte Liste wird erkannt (nicht stillschweigend akzeptiert)", () => {
    const liste = lesenListe();
    liste.vergleich.abweichungen.pop();
    expect(() => bewerte(original(), "original", liste)).toThrow(/Liste/);
    const l2 = lesenListe();
    l2.massgeblich.abweichungen = [{ kennung: "N1" }];
    expect(() => bewerte(p0r(), "p0r", l2)).toThrow(/Liste/);
  });
});

describe("Aufruf auf der Kommandozeile (node abgrenzung.mjs <original|p0r> <Ergebnis.json>)", () => {
  const lauf = (...a) => spawnSync(process.execPath, [path.join(ordner, "abgrenzung.mjs"), ...a], { encoding: "utf8", timeout: 30000 });
  it("Exit 0 für die echten Läufe", () => {
    const o = lauf("original", path.join(fixtures, "lauf-original-5b91f7ed.json"));
    expect(o.status).toBe(0);
    expect(o.stdout).toMatch(/wie dokumentiert/);
    const p = lauf("p0r", path.join(fixtures, "lauf-p0r-5b91f7ed.json"));
    expect(p.status).toBe(0);
    expect(p.stdout).toMatch(/55\/55/);
  });
  it("Exit 1 bei Verwechslung, Exit 2 bei Aufruffehler", () => {
    const v = lauf("p0r", path.join(fixtures, "lauf-original-5b91f7ed.json"));
    expect(v.status).toBe(1);
    expect(v.stdout + v.stderr).toMatch(/erneut untersuchen/);
    expect(lauf().status).toBe(2);
    expect(lauf("original", path.join(fixtures, "gibt-es-nicht.json")).status).toBe(2);
    expect(lauf("unbekannt", path.join(fixtures, "lauf-p0r-5b91f7ed.json")).status).toBe(2);
  });
});

describe("Werkzeugordner: nichts fest verdrahtet", () => {
  const dateien = readdirSync(ordner).filter((f) => /\.(mjs|sh|json)$/.test(f));
  it("alle benötigten Dateien liegen im Ordner", () => {
    for (const f of ["wh-lauf.mjs", "wh-lauf-p0r.mjs", "wh-seed.mjs", "wh-server-phase.mjs", "wh-isoliert-phase.sh", "docker-shim.sh", "abgrenzung.mjs", "erwartete-abweichungen.json", "starten.sh"]) {
      expect(dateien, f).toContain(f);
    }
  });
  it("keine Heimat-, Ablage- oder feste Temp-Pfade in den Dateien", () => {
    for (const f of dateien) {
      const t = readFileSync(path.join(ordner, f), "utf8");
      expect(t, f).not.toMatch(new RegExp(`/home/|/Users/|${ABLAGE}|\\.local/share|/tmp/stabil|centric-sicherung-extern`));
      expect(t, f).not.toMatch(/(["'`])\/tmp\//);
    }
  });
  it("restic-Programmdatei nur über WH_RESTIC ohne Vorgabe, Arbeitsordner über WH_ARBEIT", () => {
    for (const f of ["wh-lauf.mjs", "wh-lauf-p0r.mjs"]) {
      const t = readFileSync(path.join(ordner, f), "utf8");
      expect(t, f).toMatch(/process\.env\.WH_RESTIC \|\| ""/);
      expect(t, f).toMatch(/process\.env\.WH_ARBEIT/);
      expect(t, f).toMatch(/process\.env\.WH_REPO/);
    }
    const s = readFileSync(path.join(ordner, "starten.sh"), "utf8");
    expect(s).toMatch(/WH_RESTIC/);
    expect(s).toMatch(/WH_ARBEIT/);
  });
  it("beide Läufe benutzen nur die isolierte Serverphase (werkzeug/isoliert.sh), kein Server außerhalb", () => {
    expect(readFileSync(path.join(ordner, "wh-isoliert-phase.sh"), "utf8")).toMatch(/werkzeug\/isoliert\.sh/);
    for (const f of ["wh-lauf.mjs", "wh-lauf-p0r.mjs"]) {
      const t = readFileSync(path.join(ordner, f), "utf8");
      expect(t, f).toMatch(/wh-isoliert-phase\.sh/);
      expect(t, f).not.toMatch(/spawn(Sync)?\([^)]*server\.mjs/);
    }
  });
});
