/* ==========================================================================
   W12-KI-UI-CORE — Regressionsprüfungen für echte Laufzeit-/Fail-Closed-/Race-Bugs

   Geprüft werden:
   - useKiVorgang: Unmount-/Remount-Schutz (kein setState nach Unmount, keine Zähler-Kollision),
     Abbruch/Fehler/ungültiger Client fallen fail-closed auf zustand="fehler" (nie hängen auf "laedt").
   - kiClient: Deadline/AbortController bei hängendem Fetch/JSON, kein Poll nach Fristablauf,
     wechselnde auftragId wird abgewiesen, 3xx wird abgewiesen, fremde body.code-Strings werden
     nicht in den Zustand durchgereicht, 404/403/429/503 sauber behandelt.
   - Governance: Mandantenwechsel verwirft fremde Blätter sofort (kein Cross-Tenant-Flash),
     Reject/Sync-Throw setzt Blätter fail-closed auf null; Null-/Datums-Guards in GovernanceBlaetter.
   - KiSteuerung: unlesbarer Stand deaktiviert alle Leitungs-Bedienelemente, fehlende akt-Callbacks
     werfen nicht, Array in kiSteuerung aktiviert brPauseWirkt nicht, systemSperre zeigt Stempel,
     unbekannter pv.status erzeugt keinen Absturz.
   - KiGrundlagen: synchroner Doppelklick-Schutz (laeuftRef) verhindert doppelten Request im selben
     Render-Tick; leeres/ungültiges Aktionsergebnis fällt fail-closed auf ok:false.
   - KiGeminiStatusKarte: Nicht-Objekt status, fehlende region bei euDatenresidenz:true, null-Einträge
     in tarifDeckel/funktionen19, NaN-Credits, nicht-numerische aufrufeGesamt, nicht-String euHinweis.
   ========================================================================== */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";

const hooks = vi.hoisted(() => ({
  states: [],
  refs: [],
  effects: [],
  callbacks: [],
  stateIdx: 0,
  refIdx: 0,
  effectIdx: 0,
  callbackIdx: 0,
  setStateCalls: [],
  resetRender() {
    this.stateIdx = 0;
    this.refIdx = 0;
    this.effectIdx = 0;
    this.callbackIdx = 0;
  },
  resetAll() {
    this.states = [];
    this.refs = [];
    this.effects = [];
    this.callbacks = [];
    this.setStateCalls = [];
    this.resetRender();
  },
}));

vi.mock("react", async (importOriginal) => {
  /** @type {any} */
  const orig = await importOriginal();
  const useState = (init) => {
    const i = hooks.stateIdx++;
    if (!(i in hooks.states)) hooks.states[i] = typeof init === "function" ? init() : init;
    const set = (v) => {
      const next = typeof v === "function" ? v(hooks.states[i]) : v;
      hooks.states[i] = next;
      hooks.setStateCalls.push(next);
    };
    return [hooks.states[i], set];
  };
  const useRef = (init) => {
    const i = hooks.refIdx++;
    if (!(i in hooks.refs)) hooks.refs[i] = { current: init };
    return hooks.refs[i];
  };
  const useEffect = (fn, deps) => {
    const i = hooks.effectIdx++;
    hooks.effects[i] = { fn, deps };
  };
  const useCallback = (fn, _deps) => {
    const i = hooks.callbackIdx++;
    hooks.callbacks[i] = fn;
    return fn;
  };
  return { ...orig, useState, useRef, useEffect, useCallback, default: { ...orig, useState, useRef, useEffect, useCallback } };
});

const { useKiVorgang } = await import("../src/ansichten/intelligence/useKiVorgang.js");
const { kiClient, ABFRAGE_FRIST_MS, KI_PFADE } = await import("../src/ansichten/intelligence/ki-client.js");
const { Governance, GovernanceBlaetter } = await import("../src/ansichten/intelligence/Governance.jsx");
const { KiSteuerung, KI_STEUERUNG_TEXTE } = await import("../src/ansichten/ki-steuerung.jsx");
const { KiGrundlagen, KI_GRUNDLAGEN_TEXTE } = await import("../src/komponenten/ki-grundlagen.jsx");
const { KiGeminiStatusKarte } = await import("../src/komponenten/ki-gemini-status-karte.jsx");

const findeAlle = (n, test, aus = []) => {
  if (!n || typeof n !== "object") return aus;
  if (Array.isArray(n)) { n.forEach((x) => findeAlle(x, test, aus)); return aus; }
  if (n.props) { if (test(n)) aus.push(n); findeAlle(n.props.children, test, aus); }
  return aus;
};
const textVon = (c) => (Array.isArray(c) ? c.map(textVon).join("") : typeof c === "string" || typeof c === "number" ? String(c) : "");
const renderHook = (fn) => {
  hooks.resetRender();
  return fn();
};
const runEffects = () => hooks.effects.map((e) => (e && typeof e.fn === "function" ? e.fn() : undefined));

beforeEach(() => {
  hooks.resetAll();
  vi.useRealTimers();
});

describe("useKiVorgang", () => {
  it("fängt fehlenden Client, geworfenen/abgelehnten Aufruf und ungültige Rückgabe fail-closed ab", async () => {
    for (const bad of [
      null,
      { anfragen: async () => { throw new Error("boom"); } },
      { anfragen: () => { throw new Error("sync"); } },
      { anfragen: async () => null },
      { anfragen: async () => ({ ok: true }) },
    ]) {
      hooks.resetAll();
      const s = renderHook(() => useKiVorgang(bad));
      const cleanups = runEffects();
      await s.starten({ funktion: "F2" });
      expect(hooks.states[0]).toEqual({ zustand: "fehler", fehlercode: null });
      cleanups.forEach((c) => typeof c === "function" && c());
    }
  });

  it("setzt nach Unmount keinen Zustand mehr (weder späte Antwort noch starten noch zuruecksetzen) und kollidiert nach Remount nicht", async () => {
    const resolves = [];
    const client = { anfragen: () => new Promise((r) => { resolves.push(r); }) };
    const s1 = renderHook(() => useKiVorgang(client));
    const cleanups1 = runEffects();
    const p1 = s1.starten({ funktion: "F2" });
    cleanups1.forEach((c) => typeof c === "function" && c());
    const nachUnmount = hooks.setStateCalls.length;

    s1.zuruecksetzen();
    await s1.starten({ funktion: "F2" });
    resolves[0]({ zustand: "fertig", antwort: {} });
    await p1;
    expect(hooks.setStateCalls.length).toBe(nachUnmount);

    // Remount: alte Promise darf den neuen Lauf nicht überholen
    const s2 = renderHook(() => useKiVorgang(client));
    runEffects();
    const p2 = s2.starten({ funktion: "F2" });
    resolves[1]({ zustand: "fertig", antwort: { neu: true } });
    await p2;
    expect(hooks.states[0]).toEqual({ zustand: "fertig", antwort: { neu: true } });
  });
});

describe("kiClient", () => {
  const validFertig = {
    status: "fertig",
    auftragId: "abcdefgh12",
    kennzeichnung: { kiGestuetzt: true, entwurf: true, veroeffentlicht: false, geprueft: true },
    ergebnis: { text: "OK" },
  };
  const wartet = (id = "abcdefgh12") => ({
    status: "wartet",
    auftragId: id,
    kennzeichnung: { kiGestuetzt: true, entwurf: true, veroeffentlicht: false, geprueft: false },
  });

  it("bricht hängenden POST per AbortController nach ABFRAGE_FRIST_MS ab und liefert fehler", async () => {
    vi.useFakeTimers();
    let aborted = false;
    const c = kiClient({
      fetchFn: (_url, init) => new Promise(() => {
        init.signal?.addEventListener("abort", () => { aborted = true; });
      }),
    });
    const p = c.anfragen({ funktion: "F2", eingabe: {} });
    await vi.advanceTimersByTimeAsync(ABFRAGE_FRIST_MS);
    expect(await p).toEqual({ zustand: "fehler", fehlercode: null });
    expect(aborted).toBe(true);
  });

  it("ruft nach Fristablauf während schlafen kein weiteres GET auf und begrenzt die Schlafdauer auf die Restfrist", async () => {
    let t = 0;
    const schlafDauern = [];
    const urls = [];
    const c = kiClient({
      fetchFn: async (url) => {
        urls.push(url);
        return { status: 202, json: async () => wartet() };
      },
      schlafen: async (ms) => {
        schlafDauern.push(ms);
        t += 129_500;
        if (schlafDauern.length >= 2) t += 1_000;
      },
      jetzt: () => t,
    });
    expect(await c.anfragen({ funktion: "F2", eingabe: {} })).toEqual({ zustand: "fehler", fehlercode: null });
    expect(schlafDauern).toEqual([1_500, 500]);
    expect(urls).toEqual([KI_PFADE.anfrage, KI_PFADE.auftrag("abcdefgh12")]);
  });

  it("weist wechselnde auftragId, 3xx-Antworten und fremde Fehlercodes fail-closed ab", async () => {
    const wechsel = [
      { status: 202, json: async () => wartet("abcdefgh12") },
      { status: 200, json: async () => wartet("ijklmnop34") },
    ];
    expect(await kiClient({
      fetchFn: async () => wechsel.shift(),
      schlafen: async () => {},
    }).anfragen({ funktion: "F2", eingabe: {} })).toEqual({ zustand: "fehler", fehlercode: null });

    expect(await kiClient({
      fetchFn: async () => ({ status: 302, json: async () => validFertig }),
    }).anfragen({ funktion: "F2", eingabe: {} })).toEqual({ zustand: "fehler", fehlercode: null });

    for (const status of [NaN, undefined, "200"]) {
      expect(await kiClient({
        fetchFn: async () => ({ status, json: async () => validFertig }),
      }).anfragen({ funktion: "F2", eingabe: {} }), String(status)).toEqual({ zustand: "fehler", fehlercode: null });
    }

    for (const status of [404, 403, 429, 503]) {
      expect(await kiClient({
        fetchFn: async () => ({ status, json: async () => ({ code: "Anna Weberknecht" }) }),
      }).anfragen({ funktion: "F2", eingabe: {} }), String(status)).toEqual({ zustand: "fehler", fehlercode: null });
      expect(await kiClient({
        fetchFn: async () => ({ status, json: async () => ({ code: "KI_LIMIT" }) }),
      }).anfragen({ funktion: "F2", eingabe: {} }), `${status}-KI_LIMIT`).toEqual({ zustand: "fehler", fehlercode: "KI_LIMIT" });
    }
  });
});

describe("Governance", () => {
  const blatt = (stand) => ({
    stand,
    erklaerblatt: { grundsaetze: [], gewichtung: { stufen: [], hinweise: [] }, funktionen: [] },
    aenderungsblatt: [],
  });

  it("verwirft fremde Blätter sofort bei Mandantenwechsel und leert bei Fehler/Sync-Throw", async () => {
    let resolveA;
    const ladenA = () => new Promise((r) => { resolveA = r; });
    renderHook(() => Governance({ sitz: { rolle: "leitung", mandant: { id: "m-a", einstellungen: {} } }, laden: ladenA }));
    runEffects();
    resolveA(blatt("Mandant A"));
    await Promise.resolve();
    await Promise.resolve();

    const htmlA = renderToStaticMarkup(renderHook(() => Governance({ sitz: { rolle: "leitung", mandant: { id: "m-a", einstellungen: {} } }, laden: ladenA })));
    expect(htmlA).toContain("Mandant A");

    // Mandantenwechsel: selbst vor Effektlauf keine Daten von Mandant A sichtbar
    const htmlB = renderToStaticMarkup(renderHook(() => Governance({ sitz: { rolle: "leitung", mandant: { id: "m-b", einstellungen: {} } }, laden: async () => { throw new Error("403"); } })));
    expect(htmlB).not.toContain("Mandant A");
    expect(htmlB).toBe("");

    // Reject beim Nachladen desselben Mandanten setzt fail-closed auf null
    renderHook(() => Governance({ sitz: { rolle: "leitung", mandant: { id: "m-a", einstellungen: {} } }, laden: async () => { throw new Error("503"); } }));
    runEffects();
    await Promise.resolve();
    await Promise.resolve();
    const htmlANachReject = renderToStaticMarkup(renderHook(() => Governance({ sitz: { rolle: "leitung", mandant: { id: "m-a", einstellungen: {} } }, laden: async () => { throw new Error("503"); } })));
    expect(htmlANachReject).toBe("");

    // Sync-Throw beim Laden setzt fail-closed auf null
    renderHook(() => Governance({ sitz: { rolle: "leitung", mandant: { id: "m-a", einstellungen: {} } }, laden: () => { throw new Error("sync"); } }));
    runEffects();
    await Promise.resolve();
    const htmlNachFehler = renderToStaticMarkup(renderHook(() => Governance({ sitz: { rolle: "leitung", mandant: { id: "m-a", einstellungen: {} } }, laden: () => { throw new Error("sync"); } })));
    expect(htmlNachFehler).toBe("");
  });

  it("GovernanceBlaetter toleriert null-Einträge und nicht-String-Datum ohne Absturz", () => {
    const html = renderToStaticMarkup(h(GovernanceBlaetter, {
      blaetter: {
        stand: "Stand",
        erklaerblatt: { grundsaetze: [], gewichtung: { stufen: [], hinweise: [] }, funktionen: [null, undefined] },
        aenderungsblatt: [null, { am: 12345, vonRolle: "leitung", text: "Geändert" }],
      },
    }));
    expect(html).toContain("Geändert");
  });
});

describe("KiSteuerung", () => {
  it("deaktiviert bei unlesbarem Stand alle Leitungs-Schalter und Ja/Nein-Knöpfe", () => {
    const sitz = { rolle: "leitung", person: { rolle: "leitung" }, mandant: { id: "m1", einstellungen: { kiSteuerung: "kaputt" }, personen: [] } };
    const aufrufe = [];
    const akt = { setzeKiSteuerung: (a) => aufrufe.push(a), setzeKiPause: (a) => aufrufe.push(a), verlangeKiPause: (a) => aufrufe.push(a) };
    const baum = KiSteuerung({ sitz, akt, prozess: "an" });
    const switches = findeAlle(baum, (n) => n.props && typeof n.props.onChange === "function" && typeof n.props.an === "boolean");
    expect(switches.length).toBeGreaterThan(1);
    for (const s of switches) {
      expect(s.props.disabled).toBe(true);
      s.props.onChange(true);
    }
    const jaNein = findeAlle(baum, (n) => typeof n.props.onClick === "function" && (textVon(n.props.children) === KI_STEUERUNG_TEXTE.ja || textVon(n.props.children) === KI_STEUERUNG_TEXTE.nein));
    expect(jaNein).toHaveLength(2);
    for (const b of jaNein) {
      expect(b.props.disabled).toBe(true);
      b.props.onClick();
    }
    expect(aufrufe).toEqual([]);
  });

  it("wirft nicht bei fehlendem akt, weist Array-brPauseWirkt ab und zeigt systemSperre-Zeitstempel", () => {
    const arr = [];
    arr.brPauseWirkt = true;
    const htmlBr = renderToStaticMarkup(h(KiSteuerung, {
      sitz: { rolle: "betriebsrat", person: { rolle: "betriebsrat" }, mandant: { id: "m1", einstellungen: { kiSteuerung: arr }, personen: [] } },
      akt: null,
      prozess: "an",
    }));
    expect(htmlBr).not.toContain(KI_STEUERUNG_TEXTE.pauseSetzen);

    const sperre = { aktiv: true, nr: 1, am: "2026-12-01T08:00:00.000Z", vonRolle: "system", vonPerson: null };
    const baum = KiSteuerung({
      sitz: { rolle: "leitung", person: { rolle: "leitung" }, mandant: { id: "m1", einstellungen: { kiSteuerung: { systemSperre: sperre } }, personen: [] } },
      akt: null,
      prozess: "an",
    });
    const htmlLeitung = renderToStaticMarkup(baum);
    expect(htmlLeitung).toContain("(System)");
    expect(() => findeAlle(baum, (n) => typeof n.props.onClick === "function" && textVon(n.props.children) === KI_STEUERUNG_TEXTE.ja)[0].props.onClick()).not.toThrow();
  });
});

describe("KiGrundlagen", () => {
  it("sperrt Doppelklicks im selben Render-Tick synchron und behandelt ungültiges Aktionsergebnis fail-closed", async () => {
    let resolve;
    const sitz = { rolle: "kunde", zugangRolle: "leitung", person: { rolle: "leitung" }, mandant: { id: "m1", einstellungen: {}, personen: [] } };
    for (const schlecht of [undefined, {}, [], { ok: false }, { ok: true, text: 123 }]) {
      hooks.resetAll();
      const akt = { setzeKiGrundsteuerung: vi.fn(() => new Promise((r) => { resolve = r; })) };
      const baum = renderHook(() => KiGrundlagen({ sitz, akt }));
      runEffects();
      const p1 = baum.props.onFrage("ja");
      const p2 = baum.props.onFrage("ja");
      expect(akt.setzeKiGrundsteuerung).toHaveBeenCalledTimes(1);
      resolve(schlecht);
      await Promise.all([p1, p2]);
      expect(hooks.states[0], JSON.stringify(schlecht)).toEqual({ ok: false, text: "Die Änderung konnte nicht gespeichert werden." });
      expect(hooks.states[1]).toBe(false);
    }
    expect(KI_GRUNDLAGEN_TEXTE.ja).toBe("Ja");
  });
});

describe("KiGeminiStatusKarte", () => {
  it("fängt Nicht-Objekt status, fehlende EU-Region, null-Einträge, NaN-Credits, ungültige Aufrufzahl und nicht-String euHinweis ab", () => {
    expect(renderToStaticMarkup(h(KiGeminiStatusKarte, { uebersicht: { status: true } }))).toBe("");
    const html = renderToStaticMarkup(h(KiGeminiStatusKarte, {
      uebersicht: {
        status: { bereit: false, protokoll: "vertex_gemini", euDatenresidenz: true, region: "", fehlend: [], modelle: null },
        auslastung: { aufrufeGesamt: NaN },
        euHinweis: { falsch: true },
        tarifDeckel: { kaputt: null, basis: { credits: NaN, preisNettoEuro: 19, apiBudgetEuro: 8 } },
        funktionen19: [null, { id: "F1", code: "F1", titel: "Erklärer", stufe: 1, modell: "m1" }],
      },
    }));
    expect(html).toContain(">EU<");
    expect(html).not.toContain("undefined");
    expect(html).not.toContain("NaN"); // kollision-ok: prueft explizit fehlenden JS-Fehlerwert NaN in gerenderter Statuskarte
    expect(html).toContain("basis (individuell)");
    expect(html).toContain("F1 · F1 Erklärer");

    const htmlArr = renderToStaticMarkup(h(KiGeminiStatusKarte, {
      uebersicht: {
        status: { bereit: false, protokoll: "vertex_gemini", euDatenresidenz: true, region: "europe-west3", fehlend: [], modelle: [] },
        auslastung: [],
        tarifDeckel: [],
        budgetSchutz: [],
        funktionen19: [],
      },
    }));
    expect(htmlArr).not.toContain('data-testid="ki-gemini-budgetschutz"');
    expect(htmlArr).not.toContain("Tarifdeckel");
  });
});
