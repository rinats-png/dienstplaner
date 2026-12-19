/* ==========================================================================
   W68 — Unit-/Verhaltenstest für QaTestausgangKarte (ohne Browser, --maxWorkers=2)
   ========================================================================== */

import { describe, it, expect, vi } from "vitest";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import {
  QaTestausgangKarte,
  qaTestausgangLaden,
  qaTestausgangErzeugen,
  qaTestausgangLeeren,
  QA_FILTER_OPTIONEN,
} from "../src/komponenten/qa-testausgang-karte.jsx";

const antwort = (status, body = {}) => ({
  status,
  ok: status >= 200 && status < 300,
  json: async () => body,
});

describe("W68 QaTestausgangKarte", () => {
  it("rendert bei 404 oder 403 exakt nichts (sichtbar: false → null)", async () => {
    for (const status of [404, 403]) {
      const fetchMock = vi.fn().mockResolvedValue(antwort(status, { fehler: "aus" }));
      const erg = await qaTestausgangLaden({ fetchImpl: fetchMock, headers: {} });
      expect(erg.sichtbar).toBe(false);
      expect(erg.eintraege).toEqual([]);
      expect(fetchMock).toHaveBeenCalledWith("/api/qa/testausgang", { method: "GET", headers: {} });

      const html = renderToStaticMarkup(
        React.createElement(QaTestausgangKarte, { initialState: erg, fetchImpl: fetchMock })
      );
      expect(html).toBe("");
    }
  });

  it("lädt und rendert bei 200 den Hinweis, alle 5 Filter, Einträge und Aktionsknöpfe", async () => {
    const eintraege = [
      {
        id: "qa-1",
        zeitpunkt: "2026-12-19T12:00:00.000Z",
        art: "mail",
        raum: "qa-raum",
        empfaenger: "test@example.invalid",
        betreff: "Willkommen QA",
      },
      {
        id: "qa-2",
        zeitpunkt: "2026-12-19T12:05:00.000Z",
        art: "rechnung",
        raum: "qa-raum",
        empfaenger: "buchhaltung@example.invalid",
        betreff: "Rechnung #1001",
      },
    ];
    const fetchMock = vi.fn().mockResolvedValue(antwort(200, { ok: true, maxEintraege: 200, eintraege }));
    const erg = await qaTestausgangLaden({ art: "mail", fetchImpl: fetchMock, headers: {} });

    expect(fetchMock).toHaveBeenCalledWith("/api/qa/testausgang?art=mail", { method: "GET", headers: {} });
    expect(erg.sichtbar).toBe(true);
    expect(erg.eintraege).toHaveLength(2);

    const html = renderToStaticMarkup(
      React.createElement(QaTestausgangKarte, { initialState: { ...erg, filter: "alle" }, fetchImpl: fetchMock })
    );
    expect(html).toContain("Isolierter QA-Testausgang — kein realer Versand");
    for (const opt of QA_FILTER_OPTIONEN) expect(html).toContain(`>${opt}<`);
    expect(html).toContain("Aktualisieren");
    expect(html).toContain("Test-Eintrag erzeugen");
    expect(html).toContain("Testausgang leeren");
    expect(html).toContain("Willkommen QA");
    expect(html).toContain("Rechnung #1001");
  });

  it("ruft POST /test-eintrag und POST /leeren korrekt auf", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(antwort(201, { ok: true, eintrag: { id: "qa-neu" } }))
      .mockResolvedValueOnce(antwort(200, { ok: true, entfernt: 2, verbleibend: 0 }));

    const neu = await qaTestausgangErzeugen({ art: "zahlung", fetchImpl: fetchMock, headers: { "content-type": "application/json" } });
    expect(neu.ok).toBe(true);
    expect(fetchMock.mock.calls[0][0]).toBe("/api/qa/testausgang/test-eintrag");
    expect(JSON.parse(fetchMock.mock.calls[0][1].body).art).toBe("zahlung");

    const clr = await qaTestausgangLeeren({ fetchImpl: fetchMock, headers: { "content-type": "application/json" } });
    expect(clr.entfernt).toBe(2);
    expect(fetchMock.mock.calls[1][0]).toBe("/api/qa/testausgang/leeren");
  });
});
