/* E7-W Oberfläche: Ablauf der Aktionen in der Karte „Benennungen der Vertretung“ (Bestätigung nachfragen, Code einmal zeigen,
   Widerspruch nachholen). Kein jsdom im Repository: die echte Komponente läuft mit einem kleinen Ersatz für die Hooks
   (Muster intelligence-planer-lauf-ui.test.js). Synthetische Daten, kein Netz, keine Uhr. */
import { describe, it, expect, vi } from "vitest";

const RT = vi.hoisted(() => ({ i: 0, slots: [], wartend: [] }));
vi.mock("react", async (original) => {
  const R = /** @type {any} */ (await original());
  const slot = (neu) => { const i = RT.i++; if (!(i in RT.slots)) RT.slots[i] = neu(); return RT.slots[i]; };
  const useState = (init) => {
    const s = slot(() => ({ w: typeof init === "function" ? init() : init }));
    return [s.w, (x) => { s.w = typeof x === "function" ? x(s.w) : x; }];
  };
  const useRef = (init) => slot(() => ({ current: init }));
  const useEffect = (fn) => { slot(() => { RT.wartend.push(fn); return true; }); };
  return { ...R, useState, useRef, useEffect };
});

import { VertretungBenennungen } from "../src/ansichten/zugangsuebergang.jsx";

const finde = (n, test, aus = []) => {
  if (!n || typeof n !== "object") return aus;
  if (Array.isArray(n)) { n.forEach((x) => finde(x, test, aus)); return aus; }
  if (n.props) { if (test(n)) aus.push(n); finde(n.props.children, test, aus); }
  return aus;
};
const textVon = (c) => (Array.isArray(c) ? c.map(textVon).join("") : typeof c === "string" || typeof c === "number" ? String(c)
  : c && c.props ? textVon(c.props.children) : "");
const nachlauf = () => new Promise((r) => setTimeout(r, 0));

function aufbau(api) {
  RT.slots = []; RT.wartend = [];
  const rendere = () => { RT.i = 0; const b = VertretungBenennungen({ api }); RT.wartend.splice(0).forEach((f) => f()); return b; };
  const knopf = (name) => finde(rendere(), (n) => n.props.onClick && (n.props["aria-label"] === name || textVon(n.props.children) === name))[0];
  return {
    rendere, knopf,
    text: () => textVon(rendere()),
    feld: () => { const f = finde(rendere(), (n) => n.props.onChange && n.props["aria-label"]);
      return f.find((n) => n.props["aria-label"] !== "Kennung des Rückrufwegs") || f[0]; },
    klick: async (name) => { knopf(name).props.onClick(); for (let i = 0; i < 4; i++) await nachlauf(); },
    klickBestaetigen: async (name) => {
      const btn = finde(rendere(), (n) => n.props && n.props.onClick && n.props.kind === "danger" && textVon(n.props.children) === name)[0];
      btn.props.onClick();
      for (let i = 0; i < 4; i++) await nachlauf();
    },
  };
}
const nein = (text, extra) => Object.assign(new Error(text), extra);
const eintrag = (stand) => ({ id: "B-1", stand, benannt: null, wirksamFruehestens: null, widersprochen: null, vonMir: false });

describe("E7-W Aktionen", () => {
  it("Benennen: erst die verlangte Bestätigung, dann der Code; ein Widerspruch nimmt ihn wieder weg", async () => {
    const benennen = vi.fn()
      .mockRejectedValueOnce(nein("Bitte bestätigen.", { status: 403, bestaetigung: "zweifaktor" }))
      .mockResolvedValueOnce({ id: "B-1", zugangscode: "CODE-SYNTH", hinweis: "Erscheint einmal." });
    const u = aufbau({ vertretungListe: async () => ({ benennungen: [eintrag("wartet-auf-rueckruf")] }),
      vertretungBenennen: benennen, vertretungWidersprechen: async () => ({ ok: true }) });
    u.rendere(); await nachlauf();
    await u.klick("Vertretung benennen");
    expect(benennen).toHaveBeenLastCalledWith(undefined);
    expect(u.text()).toContain("Bitte bestätigen.");
    u.feld().props.onChange({ target: { value: " 123456 " } });
    await u.klick("Bestätigen und benennen");
    expect(benennen).toHaveBeenLastCalledWith({ zweifaktor: "123456" });
    expect(u.text()).toContain("CODE-SYNTH");
    expect(u.feld().props["aria-label"]).toBe("Kennung des Rückrufwegs");
    await u.klick("Widersprechen: B-1");
    expect(u.text()).toContain("Der Benennung B-1 widersprechen?");
    await u.klickBestaetigen("Widersprechen");
    expect(u.text()).not.toContain("CODE-SYNTH");
  });

  it("Absage ohne Rückrufweg steht als Text da, ohne Code", async () => {
    const u = aufbau({ vertretungListe: async () => ({ benennungen: [] }),
      vertretungBenennen: async () => { throw nein("Kein Rückrufweg hinterlegt.", { status: 409 }); } });
    u.rendere(); await nachlauf();
    await u.klick("Vertretung benennen");
    expect(u.text()).toContain("Kein Rückrufweg hinterlegt.");
    expect(u.feld().props["aria-label"]).toBe("Kennung des Rückrufwegs");
  });

  it("Widersprochen, aber Zugang nicht gesperrt (503): der Knopf bleibt zum Nachholen", async () => {
    let stand = "wirksam";
    const widersprechen = vi.fn().mockImplementationOnce(async () => { stand = "widersprochen"; throw nein("Bitte erneut widersprechen.", { status: 503 }); })
      .mockResolvedValueOnce({ ok: true });
    const u = aufbau({ vertretungListe: async () => ({ benennungen: [eintrag(stand)] }), vertretungWidersprechen: widersprechen });
    u.rendere(); await nachlauf();
    await u.klick("Widersprechen: B-1");
    await u.klickBestaetigen("Widersprechen");
    expect(u.knopf("Widersprechen: B-1")).toBeTruthy();
    await u.klick("Widersprechen: B-1");
    await u.klickBestaetigen("Widersprechen");
    expect(widersprechen).toHaveBeenCalledTimes(2);
    expect(u.knopf("Widersprechen: B-1")).toBeUndefined();
  });

  it("Rückrufweg bestätigen: Kennung aus dem Feld, mit der verlangten Bestätigung", async () => {
    const bestaetigen = vi.fn()
      .mockRejectedValueOnce(nein("Bitte bestätigen.", { status: 403, bestaetigung: "zweifaktor" }))
      .mockResolvedValueOnce({ ok: true });
    const u = aufbau({ vertretungListe: async () => ({ benennungen: [] }), vertretungWegBestaetigen: bestaetigen });
    u.rendere(); await nachlauf();
    expect(u.knopf("Rückrufweg bestätigen").props.disabled).toBe(true);
    u.feld().props.onChange({ target: { value: " R-synth " } });
    await u.klick("Rückrufweg bestätigen");
    finde(u.rendere(), (n) => n.props["aria-label"] === "Code aus der App")[0].props.onChange({ target: { value: "654321" } });
    await u.klick("Bestätigen und Weg übernehmen");
    expect(bestaetigen).toHaveBeenLastCalledWith("R-synth", { zweifaktor: "654321" });
    expect(u.text()).toContain("sieben Tage");
  });

  it("Gegenzeichnen schickt Kennung und Bestätigung", async () => {
    const zeichnen = vi.fn()
      .mockRejectedValueOnce(nein("Bitte bestätigen.", { status: 403, bestaetigung: "passwort" }))
      .mockResolvedValueOnce({ ok: true });
    const u = aufbau({ vertretungListe: async () => ({ benennungen: [eintrag("wartet-auf-gegenzeichnung")] }), vertretungGegenzeichnen: zeichnen });
    u.rendere(); await nachlauf();
    await u.klick("Gegenzeichnen: B-1");
    u.feld().props.onChange({ target: { value: "synthetisch" } });
    await u.klick("Bestätigen und gegenzeichnen");
    expect(zeichnen).toHaveBeenLastCalledWith("B-1", { passwort: "synthetisch" });
    expect(u.text()).toContain("gegengezeichnet");
  });
});
