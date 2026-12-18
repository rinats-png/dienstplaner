/* Browserdurchsicht der neuen Masken (12.12.2026): Beschriftungen der Einwilligungen und Innenabstand der Karte „Eigenen Zugang sperren“. */
import { describe, it, expect } from "vitest";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { Einwilligungen } from "../src/ansichten/einwilligungen.jsx";
import { EigenenZugangSperren } from "../src/ansichten/eigenzugang.jsx";

describe("Einwilligungen in der Personalakte", () => {
  const html = renderToStaticMarkup(h(Einwilligungen, { akt: {}, setEntwurf: () => {},
    p: { id: "p1", mutterschutzEinwilligungen: [{ art: "nacht", ab: "2026-12-01", bis: "2026-12-31" }] } }));

  it("die Artauswahl hat einen Namen", () => {
    expect(html).toMatch(/<select[^>]*aria-label="Art der Einwilligung"/);
  });

  it("beide Datumsfelder sind sichtbar beschriftet", () => {
    for (const t of ["gültig ab", "gültig bis"]) expect(html, t).toMatch(new RegExp(`<label>${t} (<!-- -->)?<input[^>]*type="date"`));
  });
});

describe("Karte „Eigenen Zugang sperren“", () => {
  it("Inhalt hat Innenabstand zum Kartenrand", () => {
    for (const vorgabeOffen of [false, true])
      expect(renderToStaticMarkup(h(EigenenZugangSperren, { vorgabeOffen }))).toContain("padding:18px 24px");
  });
});
