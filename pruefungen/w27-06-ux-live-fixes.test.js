/* ==========================================================================
   W27-06 — Regressionstests für die echten Live-E2E-Befunde aus W26-07:
   1. Abrechnungsdaten → Zuschläge: Leitraster stapelt unter 1640 px, Scrollhinweis sichtbar
   2. Website preise.html#rechner: >= 501 MA mit €-Zeichen + kaufmännische Rundung (398/80 -> 4,98 €)
   3. Krankmeldung-Dialog: widerspruchsfreier Rollenhinweis + keine doppelten Schließen-Knöpfe
   4. BranchenregelwerkeEditor: Stichtag deutsch (31.12.2026) + kundentaugliche Blockierer-Texte
   5. Ctrl+K Suchsynonyme: Ausfall, Ersatz, Konto, Zeitkonten, Priorität, Nachricht
   6. Start-Tageslage: +N-Überlaufbadge bei >5 eingeteilten Personen
   ========================================================================== */
import { describe, it, expect } from "vitest";
import { readFileSync, rmSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { pythonFinden, bauModus, websiteBauen } from "../e2e/website.mjs";
import { kommandoSuche, demobestand } from "../src/lib/fachlogik.js";
import { regelwerkFreigabeBereitschaft, regelwerkWirkungStatus, vorlageFuerBranchenpaket } from "../server/lib/branchenregelwerke.mjs";
import { BranchenregelwerkeEditor } from "../src/ansichten/BranchenregelwerkeEditor.jsx";
import { Krankmeldung } from "../src/ansichten/krankmeldung.jsx";
import { Sheet } from "../src/ui/leisten.jsx";
import { HeuteImDienst } from "../src/komponenten/startkacheln.jsx";

const lindenhof = () => demobestand().mandanten.find((m) => m.id === "m-lindenhof");
const sitzVon = (m, rolle) => ({ rolle: "kunde", mandant: m,
  person: m.personen.find((p) => p.rolle === rolle) || { ...m.personen[0], rolle, bereich: "ALLE" } });

const WURZEL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const lies = (rel) => readFileSync(path.join(WURZEL, rel), "utf8");
const bauprobe = bauModus(pythonFinden()) === "lauf" ? it : it.skip;

describe("W27-06 Live-E2E-Fixes", () => {
  it("1. Abrechnungsdaten stapelt Leitraster unter 1640 px und zeigt Scrollhinweis auch auf Desktop", () => {
    const css = lies("src/v4/app-stil.js");
    expect(css).toMatch(/@media \(max-width: 1640px\)\{\s*:root\[data-v4-app\] main\[data-ansicht="abrechnung"\] \.leitraster\{grid-template-columns:minmax\(0, 1fr\);\}/);
    expect(css).toContain(':root[data-v4-app] main[data-ansicht="abrechnung"] .scrollhinweis{display:block;}');
  });

  bauprobe("2. Website-Rechner: €-Zeichen ab 501 MA und kaufmännische half-up Rundung (398/80 -> 4,98 €)", () => {
    const out = websiteBauen(pythonFinden());
    try {
      const js = readFileSync(path.join(out, "assets/site.js"), "utf8");
      expect(js).toContain('"ab "+eur(INDIVIDUAL_AB)+String.fromCharCode(160,8364)');
      const mCent = /function cent\(n\)\s*\{[^}]+\}/.exec(js);
      expect(mCent).not.toBeNull();
      const centFn = new Function(`${mCent[0]}; return cent;`)();
      expect(centFn(398 / 80)).toBe(498);
      expect(centFn(1.005)).toBe(101);
      expect(centFn(0.145)).toBe(15);
      expect(centFn(-4.975)).toBe(-498);
      expect(Object.is(centFn(-0.0001), 0)).toBe(true);
      expect(centFn(249 / 80)).toBe(311);
    } finally {
      rmSync(out, { recursive: true, force: true });
    }
  });

  it("3. Krankmeldung: konsistenter Hinweis und keine konkurrierenden Schließen-Knöpfe", () => {
    const m = lindenhof();
    const sitzL = sitzVon(m, "leitung");
    const htmlL = renderToStaticMarkup(h(Krankmeldung, { sitz: sitzL, akt: { krankmelden: async () => true }, onClose: () => {} }));
    expect(htmlL).toContain("Die Meldung wirkt sofort (Planung und Leitung bestätigen damit endgültig).");
    expect(htmlL).toContain(">Abbrechen<");
    expect(htmlL).not.toContain(">Fertig<");

    const sitzMa = sitzVon(m, "mitarbeiter");
    const htmlMa = renderToStaticMarkup(h(Krankmeldung, { sitz: sitzMa, akt: { krankmelden: async () => true }, onClose: () => {} }));
    expect(htmlMa).toContain("Wirksam wird sie mit deren endgültiger Bestätigung; bis dahin bleibt der Plan unverändert.");
    expect(htmlMa).toContain(">Abbrechen<");
    expect(htmlMa).not.toContain(">Fertig<");

    // Standard-Sheet behält „Fertig“ als Vorgabe
    const sheetStd = renderToStaticMarkup(h(Sheet, { open: true, onClose: () => {}, titel: "Standard" }, h("p", null, "Test")));
    expect(sheetStd).toContain(">Fertig<");
  });

  it("4. BranchenregelwerkeEditor: deutsches Stichtagsformat und kundentaugliche Blockierer-Texte", () => {
    const rw = vorlageFuerBranchenpaket("pflege");
    const html = renderToStaticMarkup(h(BranchenregelwerkeEditor, {
      sitz: { rolle: "leitung", person: { id: "l1", rolle: "leitung" }, mandant: { id: "m1", branche: "pflege", pakete: ["pflege"] } },
      initialRegelwerk: rw,
      stichtag: "2026-12-31",
      eingebettet: true,
    }));
    expect(html).toContain("Stichtag: 31.12.2026");
    expect(html).not.toContain("Stichtag: 2026-12-31");
    expect(html).not.toContain("im Build noch gesperrt");
    expect(html).not.toContain("Externer Hash-Anker des Regelregisters");

    const b = regelwerkFreigabeBereitschaft(rw, { regelregisterWirksam: false, ankerVorhanden: false });
    expect(b.bereitZurAktivierung).toBe(false);
    expect(b.blockierer.some((x) => x.includes("noch nicht freigegeben"))).toBe(true);
    expect(b.blockierer.some((x) => /Hash-Anker/.test(x) && x.includes("Prüfsicherung"))).toBe(true);
    const w = regelwerkWirkungStatus(rw, { regelregisterWirksam: false });
    expect(w.darfProduktivAktivieren).toBe(false);
    expect(w.grund).not.toContain("Regelregister-Überlagerung");
  });

  it("5. Ctrl+K Suchsynonyme: Ausfall, Ersatz, Konto, Zeitkonten, Priorität, Nachricht", () => {
    const sitz = sitzVon(lindenhof(), "leitung");
    const nav = [
      ["start", "Start"],
      ["offene", "Offene Schichten"],
      ["abrechnung", "Abrechnungsdaten"],
      ["meine", "Meine Schichten"],
    ];
    const ziele = (q) => kommandoSuche(sitz, nav, q).filter((t) => t.art === "ansicht").map((t) => t.id);
    expect(ziele("Ausfall")).toContain("offene");
    expect(ziele("Ersatz")).toContain("offene");
    expect(ziele("Konto")).toContain("abrechnung");
    expect(ziele("Zeitkonten")).toContain("abrechnung");
    expect(ziele("Priorität")).toContain("start");
    expect(ziele("Nachricht")).toContain("start");
  });

  it("6. Start: +N-Überlaufbadge bei mehr als 5 eingeteilten Personen", () => {
    const personen = Array.from({ length: 6 }, (_, i) => ({
      id: `p${i + 1}`, vorname: `Vor${i + 1}`, nachname: `Nach${i + 1}`, rolle: "mitarbeiter",
    }));
    const lage = {
      soll: 1, ist: 1, luecken: [], offen: 0, eingeteilt: 6, eingestempelt: 0, stempelSicht: false,
      abwesend: 0, kommend: 0, kommendOhneBedarf: 0, ohneBedarf: 0,
      zeilen: [{ da: { id: "S", name: "Spätdienst", start: "14:00", ende: "22:00", farbe: "#0a84ff" }, personen, anzahl: 6, soll: 1, diff: 5, bedarfOffen: false }],
    };
    const sitz = sitzVon(lindenhof(), "leitung");
    const html = renderToStaticMarkup(h(HeuteImDienst, {
      sitz, d0: "2026-12-31", lage, gehZu: () => {}, oeffneTag: () => {}, zeigeStandorte: false, standorte: [],
    }));
    expect(html).toContain('aria-label="1 weitere eingeteilt"');
    expect(html).toContain("+1");
    expect(html).toContain("st-ava-mehr");
  });
});
