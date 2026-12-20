/* ==========================================================================
   W68 — Unit-/Verhaltenstest für QaTestausgangKarte (ohne Browser, --maxWorkers=2)
   ========================================================================== */

import { describe, it, expect, vi, afterEach } from "vitest";

const hookZustand = { aktiv: false, werte: [], idx: 0, effekte: [] };
vi.mock("react", async (importOriginal) => {
  const real = await importOriginal();
  return {
    ...real,
    useState(init) {
      if (!hookZustand.aktiv) return real.useState(init);
      const i = hookZustand.idx++;
      if (!(i in hookZustand.werte)) hookZustand.werte[i] = typeof init === "function" ? init() : init;
      const set = (v) => { hookZustand.werte[i] = typeof v === "function" ? v(hookZustand.werte[i]) : v; };
      return [hookZustand.werte[i], set];
    },
    useCallback(fn, deps) {
      return hookZustand.aktiv ? fn : real.useCallback(fn, deps);
    },
    useEffect(fn, deps) {
      if (hookZustand.aktiv) hookZustand.effekte.push(fn);
      else return real.useEffect(fn, deps);
    },
  };
});

import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import {
  QaTestausgangKarte,
  qaTestausgangLaden,
  qaTestausgangErzeugen,
  qaTestausgangLeeren,
  QA_FILTER_OPTIONEN,
} from "../src/komponenten/qa-testausgang-karte.jsx";
import { BetreiberRechnungen } from "../src/ansichten/betreiberrechnungen.jsx";
import { auswertungSchalterSetzen, auswertungAn } from "../src/lib/auswertung-schalter.js";

const antwort = (status, body = {}) => ({
  status,
  ok: status >= 200 && status < 300,
  json: async () => body,
});

function effekteAusfuehren(fn) {
  hookZustand.aktiv = true;
  hookZustand.werte = [];
  hookZustand.idx = 0;
  hookZustand.effekte = [];
  try {
    const baum = fn();
    const liste = [...hookZustand.effekte];
    return { baum, liste };
  } finally {
    hookZustand.aktiv = false;
  }
}

function findeElement(node, typ) {
  if (!node || typeof node !== "object") return null;
  if (Array.isArray(node)) {
    for (const k of node) {
      const f = findeElement(k, typ);
      if (f) return f;
    }
    return null;
  }
  if (node.type === typ) return node;
  if (node.props?.children) return findeElement(node.props.children, typ);
  return null;
}

afterEach(() => {
  auswertungSchalterSetzen(null);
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

  it("FB6-15: feuert ohne Server-Flag qaTestausgang keinen Request (0 × 404/403) und lädt nur bei expliziter Freigabe", async () => {
    for (const antwortObj of [null, {}, { qaTestausgang: false }, { qaTestausgang: "1" }, { qaTestausgang: "true" }]) {
      auswertungSchalterSetzen(antwortObj);
      expect(auswertungAn("qaTestausgang")).toBe(false);

      const fetchMock = vi.fn();
      const { baum, liste } = effekteAusfuehren(() => QaTestausgangKarte({ fetchImpl: fetchMock }));
      for (const eff of liste) await eff();
      expect(baum).toBeNull();
      expect(fetchMock).not.toHaveBeenCalled();

      const rechnung = effekteAusfuehren(() => BetreiberRechnungen({
        db: { mandanten: [], rechnungen: [], betreiber: { steuersatz: 19, zahlungsziel: 14 } },
        akt: {},
      }));
      expect(findeElement(rechnung.baum, QaTestausgangKarte)).toBeNull();
    }

    const fetchAus = vi.fn();
    auswertungSchalterSetzen({ qaTestausgang: true });
    const deaktiviert = effekteAusfuehren(() => QaTestausgangKarte({ fetchImpl: fetchAus, aktiv: false }));
    for (const eff of deaktiviert.liste) await eff();
    expect(deaktiviert.baum).toBeNull();
    expect(fetchAus).not.toHaveBeenCalled();

    const fetchAn = vi.fn().mockResolvedValue(antwort(200, { ok: true, maxEintraege: 200, eintraege: [] }));
    const aktiviert = effekteAusfuehren(() => QaTestausgangKarte({ fetchImpl: fetchAn }));
    for (const eff of aktiviert.liste) await eff();
    expect(fetchAn).toHaveBeenCalledTimes(1);
    expect(fetchAn.mock.calls[0][0]).toBe("/api/qa/testausgang");

    const rechnungAn = effekteAusfuehren(() => BetreiberRechnungen({
      db: { mandanten: [], rechnungen: [], betreiber: { steuersatz: 19, zahlungsziel: 14 } },
      akt: {},
    }));
    const karte = findeElement(rechnungAn.baum, QaTestausgangKarte);
    expect(karte).not.toBeNull();
    expect(karte.props.aktiv).toBe(true);
  });
});
