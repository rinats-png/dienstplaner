/* Postfach: Zustellstatus unter jeder Mitteilung (Rechner und Telefon). Der Server-Weg GET /zustellung/status bestand schon;
   hier: Sätze, Zuordnung je Mitteilung, Abruf mit Merkfrist, Darstellung und dass jeder Grund, den der Versand für „übersprungen“
   vergibt, einen Satz hat. Kein Netz, keine Uhr. */
import React from "react";
import { describe, it, expect, beforeEach } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { readFileSync } from "node:fs";
import { statusSatz, statusJeMitteilung, zustellProblem, GRUND } from "../src/lib/zustellstatus.js";
import { ZustellStatusText, ZustellStatus, zustellStandLaden, zustellStandVergessen } from "../src/komponenten/zustellstatus.jsx";
import { ohnePostfachStatus } from "./postfach-status-nachtrag.mjs";

const e = (kanal, stand, extra = {}) => ({ nachricht: "n-1", kanal, stand, versuche: 1, zeit: "2026-12-17T08:00:00.000Z", ...extra });

describe("Sätze", () => {
  it("jeder Stand hat einen Satz; Unbekanntes bleibt stumm", () => {
    expect(statusSatz(e("mail", "zugestellt"))).toBe("E-Mail: zugestellt");
    expect(statusSatz(e("push", "laeuft"))).toBe("Gerät: wird zugestellt");
    expect(statusSatz(e("mail", "zurueckgestellt"))).toBe("E-Mail: noch nicht zugestellt, neuer Versuch folgt");
    expect(statusSatz(e("push", "fehlgeschlagen"))).toBe("Gerät: nicht zugestellt");
    expect(statusSatz(e("mail", "uebersprungen", { grund: "aus" }))).toBe("E-Mail: nicht gesendet — von dir abgeschaltet");
    expect(statusSatz(e("mail", "uebersprungen", { grund: "irgendwas" }))).toBe("E-Mail: nicht gesendet — übersprungen");
    expect(statusSatz(e("mail", "zugestellt", { trocken: true }))).toBe("E-Mail: Probelauf, nichts versendet");
    expect(statusSatz(e("mail", "unbekannt"))).toBeNull();
    expect(statusSatz(e("sms", "zugestellt"))).toBeNull();
    expect(statusSatz(null)).toBeNull();
  });

  it("jeder Grund, den der Versand für „übersprungen“ vergibt, hat einen Satz", () => {
    const quelle = readFileSync(new URL("../server/lib/versand.mjs", import.meta.url), "utf8");
    const gruende = new Set([...quelle.matchAll(/uebersprungen[^\n]*?grund: "([A-Za-z-]+)"/g)].map((m) => m[1]));
    expect(gruende.size).toBeGreaterThanOrEqual(10);
    for (const g of gruende) expect(GRUND[g], `Grund „${g}“ ohne Satz`).toBeTypeOf("string");
  });

  it("ordnet je Mitteilung zu, Mail vor Gerät; Probleme werden erkannt", () => {
    const m = statusJeMitteilung([e("push", "zugestellt"), e("mail", "fehlgeschlagen"), { ...e("mail", "zugestellt"), nachricht: "n-2" }, e("sms", "x"), null]);
    expect([...m.keys()]).toEqual(["n-1", "n-2"]);
    expect(m.get("n-1").map((x) => x.kanal)).toEqual(["mail", "push"]);
    expect(zustellProblem(m.get("n-1"))).toBe(true);
    expect(zustellProblem(m.get("n-2"))).toBe(false);
    expect(statusJeMitteilung(undefined).size).toBe(0);
  });
});

describe("Abruf und Darstellung", () => {
  beforeEach(() => zustellStandVergessen());

  it("ein Abruf für alle Zeilen, nach der Merkfrist ein neuer; ein Fehler ergibt nichts", async () => {
    let n = 0;
    const laden = async () => { n += 1; return [e("mail", "zugestellt")]; };
    const [a, b] = await Promise.all([zustellStandLaden(laden, 1000), zustellStandLaden(laden, 1500)]);
    expect(n).toBe(1);
    expect(a.get("n-1")).toHaveLength(1);
    expect(b).toBe(a);
    await zustellStandLaden(laden, 1000 + 20000);
    expect(n).toBe(2);
    zustellStandVergessen();
    expect((await zustellStandLaden(async () => { throw new Error("weg"); }, 5)).size).toBe(0);
  });

  it("Zeile: nichts ohne Einträge, sonst je Weg ein Satz; Probleme in Warnfarbe", () => {
    expect(renderToStaticMarkup(React.createElement(ZustellStatusText, { eintraege: null }))).toBe("");
    expect(renderToStaticMarkup(React.createElement(ZustellStatusText, { eintraege: [] }))).toBe("");
    const m = statusJeMitteilung([e("mail", "zugestellt"), e("push", "uebersprungen", { grund: "keinWeg" })]);
    const bild = renderToStaticMarkup(React.createElement(ZustellStatusText, { eintraege: m.get("n-1") }));
    expect(bild).toContain("E-Mail: zugestellt");
    expect(bild).toContain("Gerät: nicht gesendet — kein Weg eingerichtet (Adresse oder Gerät fehlt)");
    expect(bild).not.toContain("@");   // kollision-ok: nur das Zeichen für eine Adresse ist gemeint
    // Ohne Browser (Server-Rendering) lädt die Komponente nicht und zeichnet nichts: die bisherigen Ansichten bleiben unverändert.
    expect(renderToStaticMarkup(React.createElement(ZustellStatus, { id: "n-1", laden: async () => [] }))).toBe("");
  });
});

describe("Telefon: Rückrechnung der Einbindung", () => {
  it("nimmt genau die zwei Stellen in mobil.jsx zurück und fasst andere Dateien nicht an", () => {
    const heute = readFileSync(new URL("../src/ansichten/mobil.jsx", import.meta.url), "utf8");
    const alt = ohnePostfachStatus("src/ansichten/mobil.jsx", heute);
    expect(alt).not.toContain("ZustellStatus");
    expect(heute.length - alt.length).toBeGreaterThan(60);
    expect(ohnePostfachStatus("src/App.jsx", "x")).toBe("x");
    expect(() => ohnePostfachStatus("src/ansichten/mobil.jsx", "ohne die Stellen")).toThrow(/nicht genau einmal/);
  });
});
