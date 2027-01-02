/* ==========================================================================
   W70-Audit: Team, Standorte, Qualifikationen/Kompetenzen, Nachrichten
   Gezielte Regressionsprüfungen für die minimalen Fixes (0 neue Inline-Stile,
   Doppel-Submit-Schutz, Mobile-320-px-Umbruch, A11y).
   ========================================================================== */
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { NachweisPflege } from "../src/ansichten/nachweispflege.jsx";
import { GeoZahl } from "../src/ansichten/einsatzorte.jsx";

const WURZEL = path.resolve(import.meta.dirname, "..");
const lies = (d) => readFileSync(path.join(WURZEL, d), "utf8").replace(/\r\n/g, "\n");

describe("W70 Team/Standorte/Nachrichten-Audit", () => {
  it("nachrichten.jsx: Doppel-Submit-Sperre (Ref + disabled + try/catch/finally) und 320-px-Umbruch", () => {
    const q = lies("src/ansichten/nachrichten.jsx");
    expect(q).toContain("useRef(null)");
    expect(q).toContain("entscheideRef.current !== null");
    expect(q).toContain("} catch {");
    expect(q).toContain("} finally {");
    expect(q).toContain("disabled={entscheideId !== null}");
    expect(q).toContain('akt.planMitteilungEntscheiden(n.id, "bestaetigen")');
    expect(q).toContain('akt.planMitteilungEntscheiden(n.id, "verwerfen")');
    expect(q).toMatch(/justifyContent:\s*"space-between",\s*gap:\s*10,\s*alignItems:\s*"flex-start",\s*flexWrap:\s*"wrap"/);
  });

  it("personal.jsx: scope=\"col\" an Tabellenköpfen und umbrechendes Formularraster im Dialog", () => {
    const q = lies("src/ansichten/personal.jsx");
    expect(q).toContain('<th key={i} scope="col"');
    expect(q).not.toContain('gridTemplateColumns: "1fr 1fr"');
    expect(q.match(/gridTemplateColumns: "repeat\(auto-fit, minmax\(140px, 1fr\)\)"/g)).toHaveLength(2);
  });

  it("nachweispflege.jsx: aria-pressed bei nurStatus, flexWrap und role=\"alert\" bei abgelaufenem Nachweis", () => {
    const q = lies("src/ansichten/nachweispflege.jsx");
    expect(q).toContain('display: "flex", gap: 8, flexWrap: "wrap"');
    expect(q).toContain("aria-pressed={vorhanden}");
    expect(q).toContain("aria-pressed={!vorhanden}");
    expect(q).toContain('<div role="alert"');

    const mNurStatus = {
      personen: [{ id: "p1", vorname: "Ada", nachname: "Lovelace", qualifikationen: ["q1"], qualNachweise: [] }],
      qualifikationen: [{ id: "q1", name: "Belehrung", nurStatus: true }],
    };
    const htmlStatus = renderToStaticMarkup(h(NachweisPflege, {
      sitz: { mandant: mNurStatus }, akt: { setzeNachweis() {} }, personId: "p1", qualId: "q1", onClose() {},
    }));
    expect(htmlStatus).toContain('aria-pressed="false"');
    expect(htmlStatus).toContain('aria-pressed="true"');

    const mAbgelaufen = {
      personen: [{ id: "p1", vorname: "Ada", nachname: "Lovelace", qualifikationen: ["q2"], qualNachweise: [{ qualId: "q2", ablauf: "2020-01-01" }] }],
      qualifikationen: [{ id: "q2", name: "Erste Hilfe", gueltigMonate: 24 }],
    };
    const htmlAblauf = renderToStaticMarkup(h(NachweisPflege, {
      sitz: { mandant: mAbgelaufen }, akt: { setzeNachweis() {} }, personId: "p1", qualId: "q2", onClose() {},
    }));
    expect(htmlAblauf).toContain('role="alert"');
  });

  it("standorte.jsx: Geolocation-Abfrage sperrt alle Standorte während laufender Ortung (Ref + disabled)", () => {
    const q = lies("src/ansichten/standorte.jsx");
    expect(q).toContain("const ortungRef = useRef(null);");
    expect(q).toContain("if (ortungRef.current !== null) return;");
    expect(q).toContain("disabled={ortung !== null}");
    expect(q.match(/ortungRef\.current = null;/g)).toHaveLength(2);
  });

  it("schwarzesbrett.jsx, notizen.jsx, kompetenzen.jsx: 320-px-Umbruch ohne starre Zwei-Spalten-Raster", () => {
    const sb = lies("src/ansichten/schwarzesbrett.jsx");
    expect(sb).toMatch(/justifyContent:\s*"space-between",\s*gap:\s*12,\s*alignItems:\s*"center",\s*flexWrap:\s*"wrap"/);
    expect(sb).not.toContain('gridTemplateColumns: "1fr 1fr"');

    const nt = lies("src/ansichten/notizen.jsx");
    expect(nt).toMatch(/justifyContent:\s*"space-between",\s*alignItems:\s*"center",\s*gap:\s*8,\s*flexWrap:\s*"wrap"/);
    expect(nt).toMatch(/justifyContent:\s*"flex-end",\s*flexWrap:\s*"wrap",\s*marginTop:\s*16/);

    const kp = lies("src/ansichten/kompetenzen.jsx");
    expect(kp).not.toContain('gridTemplateColumns: "2fr 1fr"');
    expect(kp).not.toContain('gridTemplateColumns: "1fr 1fr"');
    expect(kp).toMatch(/justifyContent:\s*"space-between",\s*flexWrap:\s*"wrap",\s*marginTop:\s*6/);
  });

  it("einsatzorte.jsx: GeoZahl setzt aria-invalid bei ungültigem Wert", () => {
    const htmlBad = renderToStaticMarkup(h(GeoZahl, {
      label: "Breitengrad", wert: 999, hinweis: "−90 bis 90", gueltig: (x) => x >= -90 && x <= 90, onCommit() {},
    }));
    expect(htmlBad).toContain('aria-invalid="true"');

    const htmlGood = renderToStaticMarkup(h(GeoZahl, {
      label: "Breitengrad", wert: 50.11, hinweis: "−90 bis 90", gueltig: (x) => x >= -90 && x <= 90, onCommit() {},
    }));
    expect(htmlGood).not.toContain("aria-invalid=");
  });
});
