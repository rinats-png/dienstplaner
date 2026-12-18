/* ==========================================================================
   W9-B: Vier Bedien-/Interaktionskorrekturen aus der W8-B-Stichprobe.

   1. src/ansichten/preisgestaltung.jsx: `rollennamen` bewahrt Leerzeichen
      während `onChange` (mehrteilige Bezeichnungen tippbar), fällt bei reinem
      Whitespace auf die Vorgabe zurück und trimmt erst auf `onBlur`.
   2. src/ansichten/rueckmeldungen.jsx (`Bearbeiten`): `laeuft`-State sperrt
      den Speichern-Knopf (`disabled={laeuft}`) und verhindert Doppel-Submits;
      wird im `finally` auch bei Fehlern zurückgesetzt.
   3. src/komponenten/kontakt-eingang.jsx (`KontaktEintrag`): zeigt bei
      fehlgeschlagener Antwort (`r.status !== 200` aus `rueckmeldungSenden`)
      `r.daten.text || r.daten.fehler` statt den Servergrund zu verschlucken.
   4. src/app/aktionen/betreiber.js (`setzePilot`, `setzeGrundlage`): Abbrechen
      oder Escape (`window.prompt(...) === null`) bricht still mit `false` ab;
      eine Fehlermeldung erscheint nur bei aktiv bestätigtem leerem Text.

   Ohne DOM, ohne Netz, feste Uhr, rein synthetische Daten.
   ========================================================================== */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

const haken = vi.hoisted(() => ({ aktiv: false, werte: [], stelle: 0 }));
vi.mock("react", async (echt) => {
  const o = /** @type {any} */ (await echt());
  const useState = (start) => {
    if (!haken.aktiv) return o.useState(start);
    const i = haken.stelle++;
    if (!(i in haken.werte)) haken.werte[i] = typeof start === "function" ? start() : start;
    return [haken.werte[i], (x) => { haken.werte[i] = typeof x === "function" ? x(haken.werte[i]) : x; }];
  };
  return { ...o, useState, default: { ...o, useState } };
});

import { Preisgestaltung } from "../src/ansichten/preisgestaltung.jsx";
import { BetreiberListe } from "../src/ansichten/rueckmeldungen.jsx";
import { KontaktEintrag } from "../src/komponenten/kontakt-eingang.jsx";
import { aktionenBetreiber } from "../src/app/aktionen/betreiber.js";
import { ROLLEN_VORGABE, rollenName } from "../src/lib/rollen.js";
import { Inp, Btn } from "../src/ui/bausteine.jsx";

function findeAlle(knoten, bed, out = []) {
  if (!knoten || typeof knoten !== "object") return out;
  if (Array.isArray(knoten)) {
    for (const k of knoten) findeAlle(k, bed, out);
    return out;
  }
  if (bed(knoten)) out.push(knoten);
  if (knoten.props && knoten.props.children !== undefined) findeAlle(knoten.props.children, bed, out);
  return out;
}

const renderMitState = (fn, props) => {
  haken.aktiv = true;
  haken.stelle = 0;
  try { return fn(props); } finally { haken.aktiv = false; }
};

const zuruecksetzenHaken = () => {
  haken.aktiv = false;
  haken.werte = [];
  haken.stelle = 0;
};

beforeEach(() => {
  zuruecksetzenHaken();
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-12-18T10:00:00Z"));
});

afterEach(() => {
  zuruecksetzenHaken();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("1. Rollennamen-Eingabe in Preisgestaltung", () => {
  const preisDummy = {
    brutto: 0, netto: 0, gesamt: 0, rabatt: 0,
    gestaltung: { herkunft: "tarif", effektiverPreis: 0, gratis: false, ausgesetzt: false },
  };
  const baueEingabe = (rollennamen, onSetze) => {
    const m = { id: "m1", name: "Haus Test", tarif: "basis", preisgestaltung: {}, rollennamen };
    const baum = renderMitState(Preisgestaltung, { m, p: preisDummy, akt: { setzeMandantFeld: onSetze } });
    const [inp] = findeAlle(baum, (el) => el.type === Inp && el.props.placeholder === ROLLEN_VORGABE.subplaner);
    expect(inp).toBeDefined();
    return { inp, m };
  };

  it("bewahrt Leerzeichen beim Tippen, trimmt auf onBlur und fällt bei Whitespace auf die Vorgabe zurück", () => {
    const aufrufe = [];
    const setze = (id, feld, wert) => aufrufe.push({ id, feld, wert });

    const { inp: inp1 } = baueEingabe({}, setze);
    inp1.props.onChange({ target: { value: "Leitende " } });
    expect(aufrufe.at(-1)).toEqual({ id: "m1", feld: "rollennamen", wert: { subplaner: "Leitende " } });

    const { inp: inp2 } = baueEingabe({ subplaner: "Leitende " }, setze);
    inp2.props.onChange({ target: { value: "Leitende Pflegekraft" } });
    expect(aufrufe.at(-1)).toEqual({ id: "m1", feld: "rollennamen", wert: { subplaner: "Leitende Pflegekraft" } });
    expect(rollenName({ rollennamen: aufrufe.at(-1).wert }, "subplaner")).toBe("Leitende Pflegekraft");

    /* onBlur trimmt führende/nachgestellte Leerzeichen; bereits getrimmter Wert löst kein unnötiges Schreiben aus. */
    const anzahlVorher = aufrufe.length;
    inp2.props.onBlur({ target: { value: "Leitende Pflegekraft" } });
    expect(aufrufe).toHaveLength(anzahlVorher);
    inp2.props.onBlur({ target: { value: "  Leitende Pflegekraft  " } });
    expect(aufrufe.at(-1)).toEqual({ id: "m1", feld: "rollennamen", wert: { subplaner: "Leitende Pflegekraft" } });

    /* Reiner Whitespace löscht den Eintrag; rollenName fällt auf den Vorgabenamen zurück. */
    inp2.props.onChange({ target: { value: "   " } });
    expect(aufrufe.at(-1)).toEqual({ id: "m1", feld: "rollennamen", wert: {} });
    expect(rollenName({ rollennamen: { subplaner: "   " } }, "subplaner")).toBe(ROLLEN_VORGABE.subplaner);
    expect(rollenName({ rollennamen: { subplaner: "  Stationsleitung  " } }, "subplaner")).toBe("Stationsleitung");

    /* onBlur mit reinem Whitespace entfernt den Schlüssel ebenfalls. */
    inp2.props.onBlur({ target: { value: "   " } });
    expect(aufrufe.at(-1)).toEqual({ id: "m1", feld: "rollennamen", wert: {} });
  });
});

describe("2. Bearbeiten in Rueckmeldungen: Doppel-Submit-Schutz", () => {
  const holeBearbeiten = (senden, neu) => {
    const d = {
      verfuegbar: true,
      betriebe: [{
        raum: "r1", mandantId: "m1", betrieb: "Haus Test",
        eintraege: [{ id: "e1", art: "fehler", status: "offen", text: "Testfehler", am: "2026-12-18T08:00:00Z" }],
      }],
    };
    const liste = BetreiberListe({ d, senden, neu });
    const [bearbeitenEl] = findeAlle(liste, (el) => typeof el.type === "function" && el.type.name === "Bearbeiten");
    expect(bearbeitenEl).toBeDefined();
    return bearbeitenEl;
  };

  it("sperrt den Speichern-Knopf während des Sendens, blockt zweiten Submit und entsperrt im finally", async () => {
    let loesen;
    const senden = vi.fn(() => new Promise((res) => { loesen = res; }));
    const neu = vi.fn(async () => {});
    const el = holeBearbeiten(senden, neu);

    const baum1 = renderMitState(el.type, el.props);
    const [form1] = findeAlle(baum1, (x) => x.type === "form");
    const [btn1] = findeAlle(baum1, (x) => x.type === Btn && x.props.type === "submit");
    expect(btn1.props.disabled).toBe(false);

    const erster = form1.props.onSubmit({ preventDefault() {} });
    const baumLauf = renderMitState(el.type, el.props);
    const [formLauf] = findeAlle(baumLauf, (x) => x.type === "form");
    const [btnLauf] = findeAlle(baumLauf, (x) => x.type === Btn && x.props.type === "submit");
    expect(btnLauf.props.disabled).toBe(true);

    await formLauf.props.onSubmit({ preventDefault() {} });
    expect(senden).toHaveBeenCalledTimes(1);

    loesen({ status: 200, daten: { ok: true } });
    await erster;
    expect(neu).toHaveBeenCalledTimes(1);

    const baumEnde = renderMitState(el.type, el.props);
    const [btnEnde] = findeAlle(baumEnde, (x) => x.type === Btn && x.props.type === "submit");
    expect(btnEnde.props.disabled).toBe(false);
  });

  it("setzt disabled auch bei fehlgeschlagenem Request im finally zurück", async () => {
    const senden = vi.fn(async () => { throw new Error("Netzwerkfehler"); });
    const neu = vi.fn(async () => {});
    const el = holeBearbeiten(senden, neu);

    const baum1 = renderMitState(el.type, el.props);
    const [form1] = findeAlle(baum1, (x) => x.type === "form");
    await form1.props.onSubmit({ preventDefault() {} });

    const baumDanach = renderMitState(el.type, el.props);
    const [btn] = findeAlle(baumDanach, (x) => x.type === Btn && x.props.type === "submit");
    const [alert] = findeAlle(baumDanach, (x) => x.props && x.props.role === "alert");
    expect(btn.props.disabled).toBe(false);
    expect(alert.props.children).toBe("Nicht gespeichert.");
    expect(neu).not.toHaveBeenCalled();
  });
});

describe("3. KontaktEintrag: Serverfehler aus der Antwort anzeigen", () => {
  const eintrag = {
    id: "a".repeat(24), am: "2026-12-18T09:00:00Z", status: "neu",
    anliegen: "kontakt", name: "Rina Probe", mail: "rina@example.org",
  };
  const klickErledigt = async (senden) => {
    zuruecksetzenHaken();
    const neu = vi.fn(async () => {});
    const baum1 = renderMitState(KontaktEintrag, { e: eintrag, senden, neu });
    const [btn] = findeAlle(baum1, (x) => x.type === Btn && x.props.children === "Als erledigt markieren");
    await btn.props.onClick();
    const baum2 = renderMitState(KontaktEintrag, { e: eintrag, senden, neu });
    const [alert] = findeAlle(baum2, (x) => x.props && x.props.role === "alert");
    return { alertText: alert ? alert.props.children : null, neu };
  };

  it("bevorzugt daten.text, nutzt daten.fehler und fällt ohne Angabe auf 'Nicht gespeichert.' zurück", async () => {
    const mitText = await klickErledigt(async () => ({ status: 429, daten: { text: "Zu viele Anfragen.", fehler: "Takt" } }));
    expect(mitText.alertText).toBe("Zu viele Anfragen.");
    expect(mitText.neu).not.toHaveBeenCalled();

    const mitFehler = await klickErledigt(async () => ({ status: 404, daten: { fehler: "Gibt es nicht." } }));
    expect(mitFehler.alertText).toBe("Gibt es nicht.");
    expect(mitFehler.neu).not.toHaveBeenCalled();

    const ohneText = await klickErledigt(async () => ({ status: 500, daten: null }));
    expect(ohneText.alertText).toBe("Nicht gespeichert.");
    expect(ohneText.neu).not.toHaveBeenCalled();

    const ausnahme = await klickErledigt(async () => { throw new Error("offline"); });
    expect(ausnahme.alertText).toBe("Nicht gespeichert.");
    expect(ausnahme.neu).not.toHaveBeenCalled();

    const erfolg = await klickErledigt(async () => ({ status: 200, daten: { ok: true } }));
    expect(erfolg.alertText).toBeNull();
    expect(erfolg.neu).toHaveBeenCalledTimes(1);
  });
});

describe("4. aktionenBetreiber: Abbruch bei window.prompt === null", () => {
  const erstelle = (mandantExtra = {}) => {
    const anfang = {
      mandanten: [{ id: "m1", name: "Haus Test", status: "aktiv", preisgestaltung: {}, pakete: ["pflege"], ...mandantExtra }],
      rechnungen: [], protokoll: [],
    };
    let s = anfang;
    const meldungen = [];
    const upd = vi.fn((fn) => { s = fn(s); });
    const akt = aktionenBetreiber({
      db: s, ym: "2026-12", melde: (t) => meldungen.push(t),
      setAusgabe() {}, setDetail() {}, bLog: (x) => x, upd,
    });
    return { akt, meldungen, upd, anfang, stand: () => s };
  };

  it("setzePilot: Abbrechen/Escape liefert false ohne Fehlermeldung; leer bestätigt meldet 'Ohne Grund…'", () => {
    const confirm = vi.fn(() => true);
    vi.stubGlobal("window", { prompt: vi.fn(() => null), confirm });
    const a = erstelle();
    expect(a.akt.setzePilot("m1", true)).toBe(false);
    expect(a.meldungen).toEqual([]);
    expect(a.upd).not.toHaveBeenCalled();
    expect(a.stand()).toBe(a.anfang);

    vi.stubGlobal("window", { prompt: vi.fn(() => "   "), confirm });
    const b = erstelle();
    b.akt.setzePilot("m1", true);
    expect(b.meldungen).toEqual(["Ohne Grund kein Pilotbetrieb."]);
    expect(b.stand().mandanten[0].preisgestaltung.pilot).toBeUndefined();

    vi.stubGlobal("window", { prompt: vi.fn(() => "  Erprobung  "), confirm });
    const c = erstelle();
    c.akt.setzePilot("m1", true);
    expect(c.meldungen).toEqual([]);
    expect(c.stand().mandanten[0].preisgestaltung.pilot).toMatchObject({ grund: "Erprobung", seit: "2026-12-18" });
  });

  it("setzePilot(false) fragt keinen Grund ab und beendet einen laufenden Pilot", () => {
    const prompt = vi.fn(() => null);
    vi.stubGlobal("window", { prompt, confirm: vi.fn(() => true) });
    const a = erstelle({ preisgestaltung: { pilot: { seit: "2026-12-01", von: "Betreiber", grund: "Test" } } });
    a.akt.setzePilot("m1", false);
    expect(prompt).not.toHaveBeenCalled();
    expect(a.stand().mandanten[0].preisgestaltung.pilot).toBeUndefined();
    expect(a.stand().mandanten[0].preisgestaltung.pilotHistorie).toHaveLength(1);
  });

  it("setzeGrundlage: Abbrechen/Escape liefert false ohne Fehlermeldung oder confirm; leer bestätigt meldet", () => {
    const confirm = vi.fn(() => true);
    vi.stubGlobal("window", { prompt: vi.fn(() => null), confirm });
    const a = erstelle();
    expect(a.akt.setzeGrundlage("m1", "pflege")).toBe(false);
    expect(a.meldungen).toEqual([]);
    expect(a.upd).not.toHaveBeenCalled();
    expect(confirm).not.toHaveBeenCalled();

    vi.stubGlobal("window", { prompt: vi.fn(() => ""), confirm });
    const b = erstelle();
    b.akt.setzeGrundlage("m1", "pflege");
    expect(b.meldungen).toHaveLength(1);
    expect(confirm).not.toHaveBeenCalled();
  });
});
