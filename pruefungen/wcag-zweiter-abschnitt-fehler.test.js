/*
  WP-40 (3.3.1): Die Meldung zum halb ausgefüllten zweiten Abschnitt ist mit seinen Feldern verbunden.
*/
import { describe, it, expect } from "vitest";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { ZeitFormular, fehlerFeld, zweiterAusFormular, ZWEITER_UNVOLLSTAENDIG } from "../src/ansichten/korrekturen.jsx";

const felder = (fehlerVorgabe) => {
  const html = renderToStaticMarkup(React.createElement(ZeitFormular, {
    datum: "2026-12-01", knopf: "Senden", onSenden: () => null, fehlerVorgabe,
    zweiter: { start: "16:00", ende: "" },
  }));
  const feld = (name) => html.match(new RegExp(`<input[^>]*aria-label="${name}"[^>]*>`))[0];
  return { html, beginn: feld("2. Abschnitt Beginn"), ende: feld("2. Abschnitt Ende") };
};

describe("Zweiter Abschnitt unvollständig", () => {
  it("die Prüfung liefert die Meldung, die dem zweiten Abschnitt zugeordnet ist", () => {
    const r = zweiterAusFormular({ z2start: "16:00", z2ende: "" }, true);
    expect(r).toEqual({ fehler: ZWEITER_UNVOLLSTAENDIG });
    expect(fehlerFeld(r.fehler)).toBe("zweiter");
  });
  it("beide Felder verweisen auf die Meldung, nur das leere gilt als ungültig", () => {
    const { html, beginn, ende } = felder(ZWEITER_UNVOLLSTAENDIG);
    const id = html.match(/id="([^"]+)" role="alert"/)[1];
    expect(beginn).toContain(`aria-describedby="${id}"`);
    expect(ende).toContain(`aria-describedby="${id}"`);
    expect(ende).toContain('aria-invalid="true"');
    expect(beginn).not.toContain("aria-invalid");
  });
  it("ohne Fehler bleiben die Felder ohne Zusatzattribute", () => {
    const { beginn, ende } = felder(null);
    expect(beginn + ende).not.toMatch(/aria-(invalid|describedby)/);
  });
});
