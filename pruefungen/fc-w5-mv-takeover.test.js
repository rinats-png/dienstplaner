/* Regressionstest W5-MV-TAKEOVER (BUG-TAB-MV-HASH & Tablet-Bestands-Aktualisierung):
   - Desktop-Modellvergleich wird bereits durch pruefungen/modellvergleich-uebernahme.test.js abgedeckt (PR #767).
   - TabletModellvergleich: sendet vorschauHash exakt im POST-Rumpf mit, bricht ohne vorschauHash fail-closed
     ohne POST ab und aktualisiert nach Erfolg den Bestand (serverstandNachladen / onUebernommen).
   Kein Netz, keine Uhr, synthetische Daten, Hook-Ersatz wie e7w-aktionen-ui.test.js. */
import { describe, it, expect, vi, afterEach } from "vitest";

const RT = vi.hoisted(() => ({ i: 0, slots: [] }));
vi.mock("react", async (original) => {
  const R = /** @type {any} */ (await original());
  const slot = (neu) => {
    const idx = RT.i++;
    if (!(idx in RT.slots)) RT.slots[idx] = neu();
    return RT.slots[idx];
  };
  const useState = (init) => {
    const s = slot(() => ({ w: typeof init === "function" ? init() : init }));
    return [s.w, (x) => { s.w = typeof x === "function" ? x(s.w) : x; }];
  };
  const useMemo = (fn, deps) => {
    const s = slot(() => ({ deps: undefined, w: undefined }));
    const gleich = Array.isArray(s.deps) && Array.isArray(deps)
      && s.deps.length === deps.length && s.deps.every((v, idx) => Object.is(v, deps[idx]));
    if (!gleich) { s.w = fn(); s.deps = deps; }
    return s.w;
  };
  const useCallback = (fn, deps) => useMemo(() => fn, deps);
  const useRef = (init) => slot(() => ({ current: init }));
  const useEffect = () => {};
  return { ...R, useState, useMemo, useCallback, useRef, useEffect };
});

vi.mock("../src/speicher.js", () => ({
  sitzungsKopf: () => ({ "content-type": "application/json" }),
  zugangsdaten: () => null,
}));

import { TabletModellvergleich, naechsterTagIso } from "../src/tablet/TabletModellvergleich.jsx";
import { heute as heuteTag } from "../src/lib/datum.js";

const finde = (node, test, aus = []) => {
  if (!node || typeof node !== "object") return aus;
  if (Array.isArray(node)) { node.forEach((x) => finde(x, test, aus)); return aus; }
  if (node.props) {
    if (test(node)) aus.push(node);
    finde(node.props.children, test, aus);
  }
  return aus;
};
const textVon = (c) => (Array.isArray(c) ? c.map(textVon).join("")
  : typeof c === "string" || typeof c === "number" ? String(c)
    : c && c.props ? textVon(c.props.children) : "");
const warten = () => new Promise((resolve) => setTimeout(resolve, 0));

function aufbau(Komponente, props) {
  RT.slots = [];
  const rendere = () => { RT.i = 0; return Komponente(props); };
  const knopf = (label) => finde(rendere(), (n) => n.props.onClick && textVon(n.props.children).trim() === label)[0];
  const checkbox = () => finde(rendere(), (n) => n.type === "input" && n.props.type === "checkbox")[0];
  return {
    rendere,
    knopf,
    checkbox,
    text: () => textVon(rendere()),
    klick: async (label) => {
      const k = knopf(label);
      expect(k, `Knopf "${label}" fehlt`).toBeTruthy();
      await k.props.onClick();
      for (let idx = 0; idx < 3; idx++) await warten();
    },
    checke: () => {
      const cb = checkbox();
      expect(cb, "Checklisten-Checkbox fehlt").toBeTruthy();
      cb.props.onChange({ target: { checked: true } });
    },
  };
}

function testSitz() {
  const mandant = {
    id: "mandant-test-01",
    name: "Testbetrieb",
    einheiten: [{ id: "e-a", name: "Gruppe Alpha", pool: false }],
    dienstarten: [{ id: "F", kurz: "F", name: "Früh" }],
    personen: [{ id: "p-leit-01", name: "Leitung Test", rolle: "leitung" }],
    zyklus: { wochen: 1, tage: ["F", "-", "-", "-", "-", "-", "-"] },
  };
  return {
    mandant,
    rolle: "leitung",
    zugangRolle: "leitung",
    person: { id: "p-leit-01", rolle: "leitung" },
  };
}

function testRangfolge() {
  return [
    {
      modellId: "fuenf-schicht",
      modellName: "5-Schicht-System",
      rang: 1,
      status: "empfohlen",
      gesamtScore: 88,
      harteBlocker: [],
      erklaerSaetze: ["Bewertbares Testmodell."],
      kategorien: { rechtskonformitaet: { status: "gemessen", score: 92 } },
      simulation: {
        tageFolge: ["F", "-", "-", "-", "-", "-", "-"],
        besetzung: { status: "gemessen", slotsGesamt: 28, deckungsgradPct: 95, unterdeckteSchichten: 1, leereSchichten: 0, qualifikationsLuecken: 0 },
        zuordnung: { gruppenAnzahl: 5, regulaerAnzahl: 20, reserveAnzahl: 2 },
        legalitaet: { wochenstunden: 38.5, ruhezeitVerletzungen: 0 },
        sollzeit: { modellWochenstunden: 38.5, sollWochenstunden: 38.0, abweichungWochenstunden: 0.5 },
        stresstest: [{ modus: "gleichmaessig", anteil: 0, haltbar: true, unterdeckteSchichten: 1, leereSchichten: 0, qualLuecken: 0 }],
        abbildung: { aufBetriebAbbildbar: true, betriebsFehlend: [] },
      },
    },
  ];
}

function antwort(status, daten) {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => daten,
  };
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("BUG-TAB-MV-HASH: TabletModellvergleich vorschauHash & Aktualisierung", () => {
  it("sendet vorschauHash exakt mit und aktualisiert nach Erfolg Bestand und Callback", async () => {
    const vorschauHash = "hash-tablet-vorschau-01";
    const fetchMock = vi.fn(async (url) => {
      if (url === "/api/dienstmodell/uebernehmen-vorschau") {
        return antwort(200, {
          ok: true,
          vorschau: {
            vorschauHash,
            betroffenePersonen: 20,
            reservePoolUnveraendert: 2,
            deckungsgradVorher: 90,
            deckungsgradNachher: 95,
          },
        });
      }
      if (url === "/api/dienstmodell/uebernehmen") {
        return antwort(200, {
          ok: true,
          uebernommen: { id: "dm-tab-01", name: "5-Schicht-System" },
          rueckweg: { modellId: "dm-tab-01", beendenAb: naechsterTagIso(heuteTag()) },
        });
      }
      throw new Error(`Unerwartete URL: ${url}`);
    });
    vi.stubGlobal("fetch", fetchMock);

    const serverstandNachladen = vi.fn(async () => true);
    const onUebernommen = vi.fn();
    const akt = { entwurfKontext: () => ({ serverstandNachladen }) };
    const ui = aufbau(TabletModellvergleich, {
      sitz: testSitz(),
      akt,
      initialRangfolge: testRangfolge(),
      onUebernommen,
    });

    await ui.klick("Modell übernehmen");
    ui.checke();
    expect(ui.knopf("Verbindlich übernehmen").props.disabled).toBe(false);
    await ui.klick("Verbindlich übernehmen");

    const postCall = fetchMock.mock.calls.find(([url]) => url === "/api/dienstmodell/uebernehmen");
    expect(postCall).toBeTruthy();
    const body = JSON.parse(postCall[1].body);
    expect(body.vorschauHash).toBe(vorschauHash);
    expect(body.checklisteBestaetigt).toBe(true);
    expect(serverstandNachladen).toHaveBeenCalledTimes(1);
    expect(serverstandNachladen).toHaveBeenCalledWith(null);
    expect(onUebernommen).toHaveBeenCalledTimes(1);
    expect(ui.text()).toContain("dm-tab-01");
    expect(ui.knopf("Verbindlich übernehmen").props.disabled).toBe(true);
  });

  it("bricht ohne vorschauHash fail-closed ohne POST ab und deaktiviert den Übernahme-Knopf", async () => {
    const fetchMock = vi.fn(async (url) => {
      if (url === "/api/dienstmodell/uebernehmen-vorschau") {
        return antwort(200, {
          ok: true,
          vorschau: {
            betroffenePersonen: 20,
            reservePoolUnveraendert: 2,
            deckungsgradVorher: 90,
            deckungsgradNachher: 95,
          },
        });
      }
      throw new Error(`Darf ohne vorschauHash nicht aufgerufen werden: ${url}`);
    });
    vi.stubGlobal("fetch", fetchMock);

    const serverstandNachladen = vi.fn(async () => true);
    const onUebernommen = vi.fn();
    const akt = { entwurfKontext: () => ({ serverstandNachladen }) };
    const ui = aufbau(TabletModellvergleich, {
      sitz: testSitz(),
      akt,
      initialRangfolge: testRangfolge(),
      onUebernommen,
    });

    await ui.klick("Modell übernehmen");
    ui.checke();
    expect(ui.knopf("Verbindlich übernehmen").props.disabled).toBe(true);
    await ui.klick("Verbindlich übernehmen");

    const uebernahmeAufrufe = fetchMock.mock.calls.filter(([url]) => url === "/api/dienstmodell/uebernehmen");
    expect(uebernahmeAufrufe).toHaveLength(0);
    expect(serverstandNachladen).not.toHaveBeenCalled();
    expect(onUebernommen).not.toHaveBeenCalled();
    expect(ui.text()).toContain("Auswirkungsvorschau vom Server laden");
  });

  it("ruft bei 422-Antwort im Tablet weder serverstandNachladen noch onUebernommen auf", async () => {
    const fetchMock = vi.fn(async (url) => {
      if (url === "/api/dienstmodell/uebernehmen-vorschau") {
        return antwort(200, {
          ok: true,
          vorschau: {
            vorschauHash: "hash-tablet-422-02",
            betroffenePersonen: 20,
            reservePoolUnveraendert: 2,
            deckungsgradVorher: 90,
            deckungsgradNachher: 95,
          },
        });
      }
      return antwort(422, { fehler: "Vorschau veraltet.", code: "VORSCHAU_VERALTET" });
    });
    vi.stubGlobal("fetch", fetchMock);

    const serverstandNachladen = vi.fn(async () => true);
    const onUebernommen = vi.fn();
    const akt = { entwurfKontext: () => ({ serverstandNachladen }) };
    const ui = aufbau(TabletModellvergleich, {
      sitz: testSitz(),
      akt,
      initialRangfolge: testRangfolge(),
      onUebernommen,
    });

    await ui.klick("Modell übernehmen");
    ui.checke();
    await ui.klick("Verbindlich übernehmen");

    expect(serverstandNachladen).not.toHaveBeenCalled();
    expect(onUebernommen).not.toHaveBeenCalled();
    expect(ui.text()).toContain("Vorschau veraltet.");
  });
});
