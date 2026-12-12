/* ==========================================================================
   STÖRUNGEN beim Entscheiden, Freigeben und bei der Tauschanfrage: „genehmigt“, „abgelehnt“, „freigegeben“ erst nach
   bestätigtem Speichern; das Tauschformular schließt erst dann und behält bei einem Fehlschlag die Eingaben.
   ========================================================================== */
import { describe, it, expect, vi, afterEach } from "vitest";

/* Die Ansicht wird ohne DOM als Elementbaum gelesen: useState behält seine Werte je Stelle über die Aufrufe hinweg. */
const haken = vi.hoisted(() => ({ werte: [], stelle: 0 }));
vi.mock("react", async (echt) => ({ ...(await echt()), useState: (start) => {
  const i = haken.stelle++;
  if (!(i in haken.werte)) haken.werte[i] = typeof start === "function" ? start() : start;
  return [haken.werte[i], (x) => { haken.werte[i] = typeof x === "function" ? x(haken.werte[i]) : x; }];
} }));

import * as SP from "../src/speicher.js";
import { aktionenPlan } from "../src/app/aktionen/plan.js";
import { aktionenBegleitung } from "../src/app/aktionen/begleitung.js";
import { MeineSchichten } from "../src/ansichten/meineschichten.jsx";
import { heute } from "../src/lib/datum.js";

const antwort = (status, d) => ({ ok: status < 300, status, json: async () => d });
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); SP.ausstehendVerwerfen(); haken.werte = []; haken.stelle = 0; });

/* Der Server: erst nicht erreichbar, nach `da()` nimmt er an. */
const server = () => {
  let geht = false;
  const rumpfe = [];
  vi.stubGlobal("fetch", async (_u, o = {}) => {
    if (o.method !== "PUT") return antwort(200, {});
    if (!geht) throw new TypeError("Failed to fetch");
    rumpfe.push(o.body);
    return { ...antwort(200, { etag: "2" }), headers: { get: () => null }, text: async () => "" };
  });
  return { rumpfe, da: () => { geht = true; } };
};

/* Der Zustand der Anwendung im Kleinen: mUpd ändert ihn und speichert wie App.jsx über SP.schreib. */
const anwendung = (mandant, person, rolle) => {
  const lagen = [];
  const sitz = { rolle, person, mandant };
  const k = { sitz, melde: vi.fn(), jetzt: () => "", wer: () => ({}), setEinteilungsfragen: vi.fn(),
    ref: { current: { session: { mandantId: mandant.id }, mandanten: [mandant] } } };
  k.mUpd = (fn) => {
    k.ref.current = { ...k.ref.current, mandanten: k.ref.current.mandanten.map(fn) };
    k.sitz.mandant = k.ref.current.mandanten[0];
    SP.schreib(k.ref.current, { durch: "Prüfung", onFehler: (l) => lagen.push(l) });
  };
  k.akt = aktionenPlan(k);
  return { k, lagen, stand: () => k.ref.current.mandanten[0] };
};

const person = (id, x) => ({ id, vorname: "A", nachname: "B", rolle: "mitarbeiter", qualifikationen: [],
  zugehoerigkeit: [{ ab: null, einheitId: "e1" }], ...x });
const betrieb = (x) => ({ id: "m1", name: "P", einheiten: [{ id: "e1", name: "A" }], dienstarten: [], abwesenheiten: [],
  nachrichten: [], abweichungen: {}, anfragen: [], qualifikationen: [], einstellungen: {}, freigaben: {},
  personen: [person("p1"), person("p2")], ...x });
const antrag = (x) => ({ id: "r1", personId: "p1", typ: "abwesenheit", art: "urlaub", status: "offen",
  von: "2027-03-01", bis: "2027-03-02", text: "", erstellt: "", ...x });

describe.each([
  ["Genehmigung", {}, (a) => a.entscheideAntrag("r1", true), "Antrag genehmigt."],
  ["Mitzeichnung", { art: "sonder" }, (a) => a.entscheideAntrag("r1", true), expect.stringMatching(/^Mitgezeichnet\./)],
  ["Ablehnung", {}, (a) => a.entscheideAntrag("r1", false), "Antrag abgelehnt."],
  ["Planfreigabe", {}, (a) => a.freigeben("2027-03"), "Plan freigegeben · Stand 1."],
  ["Tausch per Klick", {}, (_, k) => aktionenBegleitung(k).tauschAusPlan("2027-03-05"), "Tauschgesuch eingestellt. Alle im Betrieb sehen es."],
])("%s: Meldung erst nach bestätigtem Speichern", (_, x, tun, text) => {
  it("Netzfehler: keine Meldung; nach gelungenem erneutem Senden genau eine", async () => {
    vi.useFakeTimers();
    const s = server();
    const { k, lagen } = anwendung(betrieb({ anfragen: [antrag(x)] }), person("l1", { rolle: "leitung" }), "leitung");
    tun(k.akt, k);
    expect(k.melde).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(2000);
    expect(lagen).toHaveLength(1);
    expect(k.melde).not.toHaveBeenCalled();
    s.da();
    await SP.nochmalSchreiben();
    expect(s.rumpfe).toHaveLength(1);
    expect(k.melde.mock.calls).toEqual([[text]]);
  });
});

/** Alle Elemente des Baums (ohne Kindkomponenten auszuführen). */
const elemente = (e) => (Array.isArray(e) ? e.flatMap(elemente)
  : e && e.props ? [e, ...elemente(e.props.children)] : []);

describe("Tauschanfrage", () => {
  const start = () => {
    const app = anwendung(betrieb(), person("p1"), "mitarbeiter");
    const baum = () => { haken.stelle = 0; return elemente(MeineSchichten({ sitz: app.k.sitz, akt: app.k.akt, ym: heute().slice(0, 7) })); };
    const oeffner = () => elemente(baum().flatMap((e) => (e.props.right ? [e.props.right] : [])));
    oeffner().find((e) => e.props.children === "Tausch anfragen").props.onClick();
    const blatt = () => baum().find((e) => e.props.titel === "Tausch anfragen" && "open" in e.props);
    const felder = () => baum().filter((e) => typeof e.props.onChange === "function");
    const knopf = () => baum().find((e) => e.props.children === "Absenden");
    const [dienst, partner, text] = [0, 1, 2];
    const eingeben = (i, value) => felder()[i].props.onChange({ target: { value } });
    eingeben(dienst, "2027-03-01"); eingeben(partner, "p2"); eingeben(text, "Arzttermin");
    const werte = () => felder().map((e) => e.props.value);
    return { ...app, baum, blatt, knopf, werte };
  };

  it("Netzfehler: Blatt und Eingaben bleiben, Knopf gesperrt nur während des Sendens, kein zweites Gesuch", async () => {
    vi.useFakeTimers();
    const s = server();
    const a = start();
    const erst = a.knopf().props.onClick();
    expect(a.knopf().props.disabled).toBe(true);
    expect(a.blatt()).toBeDefined();
    await vi.advanceTimersByTimeAsync(2000);
    await erst;
    expect(a.blatt().props.open).toBe(true);
    expect(a.werte()).toEqual(["2027-03-01", "p2", "Arzttermin"]);
    expect(a.knopf().props.disabled).toBe(false);
    expect(a.baum().some((e) => String(e.props.children).includes("Noch nicht gespeichert"))).toBe(true);
    expect(a.k.melde).not.toHaveBeenCalled();
    s.da();
    const zweit = a.knopf().props.onClick();
    await vi.advanceTimersByTimeAsync(2000);
    await zweit;
    expect(a.stand().anfragen).toHaveLength(1);
    expect(s.rumpfe).toHaveLength(1);
    expect(a.k.melde.mock.calls).toEqual([["Antrag abgesendet."]]);
    expect(a.baum().find((e) => "open" in e.props && e.props.titel === "Antrag stellen").props.open).toBe(false);
  });
});
