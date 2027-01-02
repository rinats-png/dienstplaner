import { readFileSync } from "node:fs";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { betreiberZugangPruefen } from "../src/lib/betreiber-zugang.js";
import { WARUM, WARUM_NACH_ART, warumTexte } from "../src/lib/faktor-assistent.js";
import { FaktorEinfuehrung } from "../src/komponenten/faktor-assistent.jsx";
import { BetreiberKiLoeschkontrolle } from "../src/ansichten/betreiber-ki-loeschkontrolle.jsx";

const F = { text: "#111", dim: "#555", line: "#ccc", bg: "#fff", accent: "#007070", ok: "#060", danger: "#b00" };

describe("Wave 13B P1 — Betreiber-Sitz reicht zweifaktor und Sperrflags durch", () => {
  const appQuelle = readFileSync("src/App.jsx", "utf8");

  it("src/App.jsx baut den Betreiber-Sitz mit zweifaktor und allen vier Sperrflags aus SP.zugangsdaten()", () => {
    const start = appQuelle.indexOf('if (db.session.rolle === "betreiber")');
    expect(start).toBeGreaterThan(-1);
    const block = appQuelle.slice(start, start + 520);
    expect(block).toContain("SP.zugangsdaten()");
    expect(block).toContain('typeof zg.zweifaktor === "boolean" ? { zweifaktor: zg.zweifaktor } : {}');
    for (const flag of ["demo", "nurSicherung", "intelligence", "platzhalter"]) {
      expect(block).toContain(`zg.${flag} === true ? { ${flag}: true } : {}`);
    }
  });

  it("betreiberZugangPruefen lässt 2FA-Betreiber durch und blockiert fehlendes/falsches 2FA sowie Sperrflags fail-closed", () => {
    expect(betreiberZugangPruefen({ rolle: "betreiber", zweifaktor: true }, { streng2fa: true })).toEqual({ ok: true });
    expect(betreiberZugangPruefen({ rolle: "betreiber", zweifaktor: true }, { streng2fa: false })).toEqual({ ok: true });

    expect(betreiberZugangPruefen({ rolle: "betreiber" }, { streng2fa: true })).toMatchObject({ ok: false, grund: "zweifaktor" });
    expect(betreiberZugangPruefen({ rolle: "betreiber", zweifaktor: false }, { streng2fa: true })).toMatchObject({ ok: false, grund: "zweifaktor" });
    expect(betreiberZugangPruefen({ rolle: "betreiber", zweifaktor: false }, { streng2fa: false })).toMatchObject({ ok: false, grund: "zweifaktor" });

    for (const flag of ["demo", "nurSicherung", "intelligence", "platzhalter"]) {
      expect(betreiberZugangPruefen({ rolle: "betreiber", zweifaktor: true, [flag]: true }, { streng2fa: true }))
        .toMatchObject({ ok: false, grund: "rolle" });
    }
  });

  it("BetreiberKiLoeschkontrolle öffnet sich bei zweifaktor: true und sperrt ohne zweifaktor oder mit Sperrflag", () => {
    const vorgabeDaten = {
      ok: true,
      ampel: "gruen",
      zusammenfassung: { gesamt: 0, offen: 0, angefragt: 0, fehlgeschlagen: 0, tag6: 0, tag7Ueberfaellig: 0, bestaetigt: 0, pausierteScopes: 0, lesefehler: false },
      sperren: [],
      vorgaenge: [],
    };
    const offenHtml = renderToStaticMarkup(h(BetreiberKiLoeschkontrolle, {
      sitz: { rolle: "betreiber", zweifaktor: true },
      vorgabeDaten,
    }));
    expect(offenHtml).toContain('data-testid="ki-loeschkontrolle"');
    expect(offenHtml).not.toContain("ist ein zweiter Faktor (2FA) Pflicht");

    const ohne2faHtml = renderToStaticMarkup(h(BetreiberKiLoeschkontrolle, {
      sitz: { rolle: "betreiber" },
      vorgabeDaten,
    }));
    expect(ohne2faHtml).not.toContain('data-testid="ki-loeschkontrolle"');
    expect(ohne2faHtml).toContain("ist ein zweiter Faktor (2FA) Pflicht");

    const demoHtml = renderToStaticMarkup(h(BetreiberKiLoeschkontrolle, {
      sitz: { rolle: "betreiber", zweifaktor: true, demo: true },
      vorgabeDaten,
    }));
    expect(demoHtml).not.toContain('data-testid="ki-loeschkontrolle"');
    expect(demoHtml).toContain("Zugriff verweigert");
  });
});

describe("Wave 13B P2 — Rollengetreuer 2FA-Hilfetext für Betreiber und Verwalter", () => {
  it("warumTexte liefert für betreiber/verwalter Betreiber-Grenzen ohne Dienstplan-/Personaldaten-Behauptung", () => {
    for (const art of ["betreiber", "verwalter"]) {
      const texte = warumTexte(art);
      expect(texte).toBe(WARUM_NACH_ART[art]);
      const gesamt = texte.join(" ");
      expect(gesamt).toContain("ohne Zugriff auf Dienstpläne, Abwesenheiten oder Personaldaten der Betriebe");
      expect(gesamt).not.toContain("Mit deinem Zugang kommst du an Dienstpläne");
      expect(gesamt).toContain(WARUM[1]);
      expect(gesamt).toContain("Mitarbeiter-Zugänge brauchen keine zusätzliche App");
    }
    expect(warumTexte("betreiber").join(" ")).toContain("Betreibercode");
    expect(warumTexte("betreiber").join(" ")).toContain("Mandanten, Abrechnung, Tarife");
    expect(warumTexte("verwalter").join(" ")).toContain("Verwalterschlüssel");
    expect(warumTexte("verwalter").join(" ")).toContain("/einrichten");
  });

  it("warumTexte belässt Kunden-/Mitarbeiter-/Unbekannt-Fälle unverändert bei WARUM", () => {
    expect(warumTexte(undefined)).toBe(WARUM);
    expect(warumTexte("konto")).toBe(WARUM);
    expect(warumTexte("zugang")).toBe(WARUM);
    expect(warumTexte("unbekannt")).toBe(WARUM);
  });

  it("FaktorEinfuehrung rendert den rollenspezifischen Text und src/betreiber-2fa.jsx übergibt art", () => {
    const bHtml = renderToStaticMarkup(h(FaktorEinfuehrung, { F, art: "betreiber" }));
    expect(bHtml).toContain("Betreibercode");
    expect(bHtml).toContain("ohne Zugriff auf Dienstpläne, Abwesenheiten oder Personaldaten der Betriebe");
    expect(bHtml).not.toContain("Mit deinem Zugang kommst du an Dienstpläne");

    const vHtml = renderToStaticMarkup(h(FaktorEinfuehrung, { F, art: "verwalter" }));
    expect(vHtml).toContain("Verwalterschlüssel");
    expect(vHtml).toContain("/einrichten");
    expect(vHtml).not.toContain("Mit deinem Zugang kommst du an Dienstpläne");

    const kHtml = renderToStaticMarkup(h(FaktorEinfuehrung, { F }));
    expect(kHtml).toContain("Mit deinem Zugang kommst du an Dienstpläne");

    const b2faQuelle = readFileSync("src/betreiber-2fa.jsx", "utf8");
    expect(b2faQuelle).toContain("<FaktorEinfuehrung F={F} offen={!!stand} art={art} />");
  });
});
