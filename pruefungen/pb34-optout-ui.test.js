/* ==========================================================================
   PB-34 / FEHL-01 — Bereitschafts-Opt-out-Oberfläche in personalakte.jsx
   (§ 7 Abs. 2a, Abs. 7 ArbZG: 5 freitextfreie Felder, 6 Monate Widerrufsfrist, max. 60 h/Woche).
   ========================================================================== */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { BereitschaftOptOutKarte } from "../src/ansichten/personalakte.jsx";
import { pruefeBereitschaftOptOut } from "../server/lib/modul-bereitschaftsdienst.mjs";

const basisPerson = (optOut = null) => ({
  id: "person-optout-beispiel",
  vorname: "Anna",
  nachname: "Muster",
  bereitschaftOptOut: optOut,
});

const aktStub = (calls) => ({
  setzePerson: (pid, feld, wert) => calls.push({ pid, feld, wert }),
});

/** Sammelt alle React-Elemente mit bestimmtem Typ/Text aus einem gerenderten Elementbaum. */
function findeKnopf(node, text) {
  if (!node || typeof node !== "object") return null;
  if (Array.isArray(node)) {
    for (const c of node) { const r = findeKnopf(c, text); if (r) return r; }
    return null;
  }
  if (node.props && node.props.children === text && typeof node.props.onClick === "function") return node;
  return node.props ? findeKnopf(node.props.children, text) : null;
}

describe("PB-34 BereitschaftOptOutKarte (SSR & Zustände)", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-24T12:00:00Z"));
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it("ohne Opt-out: neutraler Zustand, 60-h- und 6-Monats-Hinweis, keine Freitext-Eingabe", () => {
    const html = renderToStaticMarkup(h(BereitschaftOptOutKarte, { p: basisPerson(null), akt: aktStub([]), darfBearbeiten: true }));
    expect(html).toContain("Kein Opt-out");
    expect(html).toContain("60 h/Woche");
    expect(html).toContain("6 Monate");
    expect(html).toContain("Opt-out speichern");
    expect(html).not.toContain("Opt-out entfernen");
    expect(html).not.toContain("<textarea");
    expect(html).not.toContain('type="text"');
  });

  it("aktives schriftliches Opt-out zeigt Status Wirksam und Entfernen-Knopf", () => {
    const html = renderToStaticMarkup(h(BereitschaftOptOutKarte, {
      p: basisPerson({ erteilt: true, schriftlich: true, seit: "2026-01-01" }),
      akt: aktStub([]),
      darfBearbeiten: true,
    }));
    expect(html).toContain("Wirksam");
    expect(html).toContain("Opt-out entfernen");
  });

  it("widerrufen innerhalb der 6-Monats-Frist zeigt Fristlauf mit Enddatum", () => {
    const html = renderToStaticMarkup(h(BereitschaftOptOutKarte, {
      p: basisPerson({ erteilt: true, schriftlich: true, seit: "2026-01-01", widerrufenAm: "2026-10-01" }),
      akt: aktStub([]),
      darfBearbeiten: true,
    }));
    expect(html).toContain("Widerrufen (Frist läuft)");
    expect(html).toContain("01.04.2027");
  });

  it("abgelaufener Widerruf und abgelaufene Befristung werden korrekt ausgewiesen", () => {
    const widerrufen = renderToStaticMarkup(h(BereitschaftOptOutKarte, {
      p: basisPerson({ erteilt: true, schriftlich: true, seit: "2025-01-01", widerrufenAm: "2026-01-01" }),
      akt: aktStub([]),
      darfBearbeiten: false,
    }));
    expect(widerrufen).toContain("Widerrufen (abgelaufen)");
    expect(widerrufen).not.toContain("Opt-out speichern");

    const befristet = renderToStaticMarkup(h(BereitschaftOptOutKarte, {
      p: basisPerson({ erteilt: true, schriftlich: true, seit: "2025-01-01", wirksamBis: "2026-06-30" }),
      akt: aktStub([]),
      darfBearbeiten: false,
    }));
    expect(befristet).toContain("Befristung abgelaufen");
  });

  it("Leserolle ohne staff.edit sieht keine Speicher- oder Entfernen-Schaltfläche", () => {
    const html = renderToStaticMarkup(h(BereitschaftOptOutKarte, {
      p: basisPerson({ erteilt: true, schriftlich: true, seit: "2026-03-01" }),
      akt: aktStub([]),
      darfBearbeiten: false,
    }));
    expect(html).toContain("01.03.2026");
    expect(html).not.toContain("Opt-out speichern");
    expect(html).not.toContain("Opt-out entfernen");
  });

  it("prüft die 5 fail-closed Felder (nicht schriftlich, fehlendes seit, widerrufenAm vor seit)", () => {
    expect(pruefeBereitschaftOptOut({ erteilt: true, schriftlich: false, seit: "2026-01-01" })).toMatch(/schriftliche Einwilligung/i);
    expect(pruefeBereitschaftOptOut({ erteilt: true, schriftlich: true })).toMatch(/gültiges Datum/i);
    expect(pruefeBereitschaftOptOut({ erteilt: true, schriftlich: true, seit: "2026-05-01", widerrufenAm: "2026-04-01" })).toMatch(/darf nicht vor/i);
    expect(pruefeBereitschaftOptOut({ erteilt: true, schriftlich: true, seit: "2026-01-01", notiz: "unzulässig" })).toMatch(/unbekannte Felder/i);
    expect(pruefeBereitschaftOptOut({ erteilt: true, schriftlich: true, seit: "2026-01-01" })).toBeNull();
  });

  it("speichert nur gültige Einträge und setzt beim Entfernen sauber auf null zurück", async () => {
    const { renderToStaticMarkup: _unused } = await import("react-dom/server");
    expect(_unused).toBeTypeOf("function");
    expect(findeKnopf(null, "Opt-out speichern")).toBeNull();

    // Direktes Verifizieren über React-Hooks-Dispatcher (ohne DOM-Abhängigkeit).
    const calls = [];
    const React = await import("react");
    const states = [true, true, "2026-02-01", "", "", null];
    let idx = 0;
    const prev = React.__CLIENT_INTERNALS_DO_NOT_USE_OR_WARN_USERS_THEY_CANNOT_UPGRADE.H;
    const dispatcher = {
      useState: (init) => {
        const i = idx++;
        const val = i < states.length ? states[i] : (typeof init === "function" ? init() : init);
        return [val, (next) => { states[i] = typeof next === "function" ? next(val) : next; }];
      },
    };
    React.__CLIENT_INTERNALS_DO_NOT_USE_OR_WARN_USERS_THEY_CANNOT_UPGRADE.H = dispatcher;
    try {
      const p = basisPerson({ erteilt: true, schriftlich: true, seit: "2026-02-01" });
      const tree = BereitschaftOptOutKarte({ p, akt: aktStub(calls), darfBearbeiten: true });
      findeKnopf(tree, "Opt-out speichern").props.onClick();
      expect(calls).toEqual([{
        pid: "person-optout-beispiel",
        feld: "bereitschaftOptOut",
        wert: { erteilt: true, schriftlich: true, seit: "2026-02-01" },
      }]);

      // Entfernen setzt auf null zurück.
      idx = 0;
      const tree2 = BereitschaftOptOutKarte({ p, akt: aktStub(calls), darfBearbeiten: true });
      findeKnopf(tree2, "Opt-out entfernen").props.onClick();
      expect(calls[1]).toEqual({ pid: "person-optout-beispiel", feld: "bereitschaftOptOut", wert: null });

      // Nicht-schriftliche Einwilligung wird fail-closed abgewiesen (kein Schreibaufruf).
      states[0] = true; states[1] = false; states[2] = "2026-02-01"; states[3] = ""; states[4] = ""; states[5] = null;
      idx = 0;
      const tree3 = BereitschaftOptOutKarte({ p, akt: aktStub(calls), darfBearbeiten: true });
      findeKnopf(tree3, "Opt-out speichern").props.onClick();
      expect(calls).toHaveLength(2);
      expect(states[5]).toMatch(/schriftliche Einwilligung/i);
    } finally {
      React.__CLIENT_INTERNALS_DO_NOT_USE_OR_WARN_USERS_THEY_CANNOT_UPGRADE.H = prev;
    }
  });
});
