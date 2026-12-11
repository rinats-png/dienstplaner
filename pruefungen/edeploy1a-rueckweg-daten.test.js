/* ==========================================================================
   E-DEPLOY-1a, ED-7 A: deploy/rueckweg-daten.py — Erklärung zur Datenverträglichkeit des Rückwegs.
   Das Hilfsprogramm beurteilt eine Datei mit genau fünf Zeilen und entscheidet fail-closed, ob nach einem
   gescheiterten Wechsel automatisch zurückgegangen werden darf. Hier: das Programm allein (die Einbindung in
   vps-deploy.sh deckt pruefungen/w226-autonomes-deploy.test.js ab). Nur synthetische Werte.
   ========================================================================== */

import { describe, it, expect } from "vitest";
import { spawnSync } from "node:child_process";
import { readFileSync, existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const WURZEL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const PROGRAMM = path.join(WURZEL, "deploy/rueckweg-daten.py");
const LAUFENDE = "d".repeat(40);

const py = (args, eingabe = "") => {
  const r = spawnSync("python3", ["-I", "-S", PROGRAMM, ...args], { input: Buffer.from(eingabe, "latin1"), encoding: "utf8" });
  return { code: r.status, aus: r.stdout.trim(), fehler: r.stderr };
};
const schreiben = (o = {}) => py(["schreiben", "--gegen", o.gegen ?? LAUFENDE, "--datenumstellung", o.umstellung ?? "keine",
  "--vertraeglich", o.vertraeglich ?? "ja", "--nachweis", o.nachweis ?? "docs/acc45/nachweis.md"]).aus + "\n";
const gueltig = (o) => schreiben(o);

describe("rueckweg-daten.py: gültige Erklärung", () => {
  it("schreiben liefert genau die kanonische Fassung, und prüfen nimmt sie an", () => {
    const d = gueltig();
    expect(d).toBe(`CENTRIC-RUECKWEG-DATEN 1\ngegenueber=${LAUFENDE}\ndatenumstellung=keine\nrueckweg-datenvertraeglich=ja\nnachweis=docs/acc45/nachweis.md\n`);
    expect(py(["pruefen", "--gegen", LAUFENDE], d)).toEqual({ code: 0, aus: "RUECKWEG-AUTO ja datenumstellung=keine nachweis=docs/acc45/nachweis.md", fehler: "" });
  });
  it("auch mit Datenumstellung, wenn der Rückweg sie verträgt", () => {
    const r = py(["pruefen", "--gegen", LAUFENDE], gueltig({ umstellung: "ja", vertraeglich: "ja" }));
    expect(r.code).toBe(0);
    expect(r.aus).toContain("datenumstellung=ja");
  });
  it.each([["8 Zeichen (Tag)", "d".repeat(8)], ["7 Zeichen", "d".repeat(7)], ["volle Kennung", LAUFENDE]])("laufende Revision als Anfang: %s", (_n, g) => {
    expect(py(["pruefen", "--gegen", g], gueltig()).code).toBe(0);
  });
  it("ohne --gegen wird nur die Erklärung beurteilt und die erklärte Basis genannt", () => {
    expect(py(["pruefen"], gueltig())).toEqual({ code: 0, aus: `RUECKWEG-ERKLAERUNG gueltig gegenueber=${LAUFENDE} datenumstellung=keine nachweis=docs/acc45/nachweis.md`, fehler: "" });
  });
});

describe("rueckweg-daten.py: fail-closed", () => {
  const zeilen = () => gueltig().split("\n");
  const aendere = (n, neu) => { const z = zeilen(); z[n] = neu; return z.join("\n"); };
  const faelle = [
    ["leer", "", "fehlt"],
    ["andere Basis", gueltig({ gegen: "e".repeat(40) }), "andere-basis"],
    ["Rückweg nicht verträglich", gueltig({ umstellung: "ja", vertraeglich: "nein" }), "nicht-vertraeglich"],
    ["Widerspruch: keine Umstellung, aber unverträglich", aendere(3, "rueckweg-datenvertraeglich=nein"), "widerspruch"],
    ["zusätzliche Zeile", gueltig() + "x=y\n", "ungueltig"],
    ["fehlende Zeile", zeilen().slice(0, 4).join("\n") + "\n", "ungueltig"],
    ["Leerzeile am Ende", gueltig() + "\n", "ungueltig"],
    ["kein Endzeilenumbruch", gueltig().slice(0, -1), "ungueltig"],
    ["CR LF", gueltig().replaceAll("\n", "\r\n"), "ungueltig"],
    ["Leerzeichen am Zeilenende", aendere(2, "datenumstellung=keine "), "ungueltig"],
    ["Leerzeichen um das Gleichheitszeichen", aendere(2, "datenumstellung = keine"), "ungueltig"],
    ["Großbuchstaben", aendere(1, "gegenueber=" + "D".repeat(40)), "ungueltig"],
    ["Revision zu kurz", aendere(1, "gegenueber=" + "d".repeat(39)), "ungueltig"],
    ["Revision zu lang", aendere(1, "gegenueber=" + "d".repeat(41)), "ungueltig"],
    ["Wert unbekannt", aendere(2, "datenumstellung=vielleicht"), "ungueltig"],
    ["Wert unbekannt (Verträglichkeit)", aendere(3, "rueckweg-datenvertraeglich=eventuell"), "ungueltig"],
    ["Reihenfolge vertauscht", (() => { const z = zeilen(); [z[1], z[2]] = [z[2], z[1]]; return z.join("\n"); })(), "ungueltig"],
    ["doppelter Schlüssel", aendere(3, "datenumstellung=keine"), "ungueltig"],
    ["Kopf fremd", aendere(0, "CENTRIC-RUECKWEG-DATEN 2"), "ungueltig"],
    ["Kopf mit Rest", aendere(0, "CENTRIC-RUECKWEG-DATEN 1 x"), "ungueltig"],
    ["NUL-Byte", gueltig().slice(0, 40) + "\u0000" + gueltig().slice(40), "ungueltig"],
    ["Nicht-ASCII", aendere(4, "nachweis=docs/ä.md"), "ungueltig"],
    ["Nachweis leer", aendere(4, "nachweis="), "ungueltig"],
    ["Nachweis absolut", aendere(4, "nachweis=/etc/passwd"), "ungueltig"],
    ["Nachweis mit ..", aendere(4, "nachweis=docs/../x"), "ungueltig"],
    ["Nachweis nur ..", aendere(4, "nachweis=.."), "ungueltig"],
    ["Nachweis mit Leerzeichen", aendere(4, "nachweis=docs/a b.md"), "ungueltig"],
    ["Nachweis zu lang", aendere(4, "nachweis=" + "a".repeat(121)), "ungueltig"],
    ["über einem Kilobyte", gueltig() + "#".repeat(1100) + "\n", "ungueltig"],
    ["genau über der Grenze (1025 Byte)", gueltig().slice(0, -1) + "a".repeat(1025 - gueltig().length + 1) + "\n", "ungueltig"],
  ];
  it.each(faelle)("%s ⇒ nein", (_n, d, grund) => {
    expect(py(["pruefen", "--gegen", LAUFENDE], d)).toEqual({ code: 1, aus: `RUECKWEG-AUTO nein ${grund}`, fehler: "" });
  });
  it.each([["unbekannt"], ["abc"], ["d".repeat(6)], ["D".repeat(8)], ["d".repeat(41)], [""], ["d".repeat(8) + "\n"], ["d".repeat(40) + "\n"], ["\n"]])("laufende Revision %j ist keine Grundlage ⇒ nein (basis-unbekannt)", (g) => {
    expect(py(["pruefen", "--gegen", g], gueltig())).toEqual({ code: 1, aus: "RUECKWEG-AUTO nein basis-unbekannt", fehler: "" });
  });
  it("Teilkennung, die nicht der Anfang ist ⇒ nein", () => {
    expect(py(["pruefen", "--gegen", "e" + "d".repeat(7)], gueltig()).aus).toBe("RUECKWEG-AUTO nein andere-basis");
  });
  it("ohne --gegen werden dieselben Fehler benannt (Erklärung)", () => {
    expect(py(["pruefen"], "").aus).toBe("RUECKWEG-ERKLAERUNG fehlt");
    expect(py(["pruefen"], gueltig() + "x\n").aus).toBe("RUECKWEG-ERKLAERUNG ungueltig");
    expect(py(["pruefen"], gueltig({ umstellung: "ja", vertraeglich: "nein" })).aus).toBe("RUECKWEG-ERKLAERUNG nicht-vertraeglich");
  });
  it("die Ausgabe nennt nie Eingabewerte außer den geprüften Feldern", () => {
    const r = py(["pruefen", "--gegen", LAUFENDE], gueltig() + "GEHEIMWERT=abc\n");
    expect(r.aus).toBe("RUECKWEG-AUTO nein ungueltig");
    expect(r.aus + r.fehler).not.toContain("GEHEIMWERT");
  });
});

describe("rueckweg-daten.py: Aufruf", () => {
  it.each([
    [[]], [["unbekannt"]], [["pruefen", "--gegen"]], [["pruefen", "--andere", "x"]], [["pruefen", "--gegen", "a", "--gegen", "b"]], [["pruefen", "gegen", "a"]],
    [["schreiben"]], [["schreiben", "--gegen", LAUFENDE]],
    [["schreiben", "--gegen", "d".repeat(39), "--datenumstellung", "keine", "--vertraeglich", "ja", "--nachweis", "a.md"]],
    [["schreiben", "--gegen", LAUFENDE, "--datenumstellung", "vielleicht", "--vertraeglich", "ja", "--nachweis", "a.md"]],
    [["schreiben", "--gegen", LAUFENDE, "--datenumstellung", "keine", "--vertraeglich", "ja", "--nachweis", "../a.md"]],
    [["schreiben", "--gegen", LAUFENDE + "\n", "--datenumstellung", "keine", "--vertraeglich", "ja", "--nachweis", "a.md"]],
    [["schreiben", "--gegen", LAUFENDE, "--datenumstellung", "keine", "--vertraeglich", "ja", "--nachweis", "a.md\n"]],
    [["schreiben", "--gegen", LAUFENDE, "--datenumstellung", "keine\n", "--vertraeglich", "ja", "--nachweis", "a.md"]],
    [["schreiben", "--gegen", LAUFENDE, "--datenumstellung", "keine", "--vertraeglich", "ja", "--nachweis", "a.md", "--zusatz", "x"]],
  ])("%j ⇒ 2", (args) => {
    expect(py(args).code).toBe(2);
  });
  it("unter python3 -I -S ohne weitere Module (nur Standardbibliothek: re, sys)", () => {
    const q = readFileSync(PROGRAMM, "utf8");
    expect([...q.matchAll(/^import (\w+)/gm)].map((m) => m[1]).sort()).toEqual(["re", "sys"]);
  });
});

describe("Erklärung im Repository", () => {
  it("falls deploy/rueckweg-datenstand besteht, ist sie gültig, und ihr Nachweis liegt im Baum", () => {
    const datei = path.join(WURZEL, "deploy/rueckweg-datenstand");
    if (!existsSync(datei)) return;
    const d = readFileSync(datei, "latin1");
    const r = py(["pruefen"], d);
    expect(r.code, r.aus).toBe(0);
    const nachweis = /nachweis=(\S+)$/.exec(r.aus)[1];
    expect(existsSync(path.join(WURZEL, nachweis)), nachweis).toBe(true);
  });
});
