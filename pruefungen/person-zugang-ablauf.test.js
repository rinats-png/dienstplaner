/* Zugang einer Person (Personalakte): Ablauf der Maske mit Daten — Zugangsstand dieser Person, Einladung ausstellen, offene
   Einladung widerrufen, entstandenen Zugang sperren. Kein jsdom im Repository: die echte Komponente läuft mit einem kleinen Ersatz
   für die Hooks (Muster e7w-aktionen-ui.test.js). Synthetische Daten, kein Netz, keine Uhr.
   zeit-ok: keine Uhr; die Daten tragen feste Zeitstempel. */
import { describe, it, expect, vi, afterEach } from "vitest";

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

import { Einladungen } from "../src/ansichten/einladungen.jsx";

/* Bausteine als Funktionen (Card, EinladungsListe, ZugangDerPerson, Btn …) werden ausgefaltet; die Hooks sind ersetzt.
   Lässt sich einer nicht ausfalten, zählen seine Kinder. */
const wesen = (n) => {
  if (typeof n.type === "function") { try { const k = n.type(n.props); if (k !== undefined) return k; } catch { /* Kinder */ } }
  return n.props.children;
};
const finde = (n, test, aus = []) => {
  if (!n || typeof n !== "object") return aus;
  if (Array.isArray(n)) { n.forEach((x) => finde(x, test, aus)); return aus; }
  if (n.props) { if (test(n)) aus.push(n); finde(wesen(n), test, aus); }
  return aus;
};
const textVon = (c) => {
  if (Array.isArray(c)) return c.map(textVon).join("");
  if (typeof c === "string" || typeof c === "number") return String(c);
  return c && c.props ? textVon(wesen(c)) : "";
};
const nachlauf = () => new Promise((r) => setTimeout(r, 0));

const person = (id, rolle) => ({ id, vorname: `Test${id}`, nachname: "Person", rolle, status: "aktiv" });
const m = { id: "m-a", personen: [person("al", "leitung"), person("a1", "mitarbeiter"), person("a2", "mitarbeiter")] };
const sitz = { rolle: "kunde", mandant: m, person: m.personen[0] };
const ZUGAENGE = [
  { art: "code", stand: "aktiv", rolle: "mitarbeiter", person: { id: "a1", name: "Testa1 Person" }, seit: "2026-01-02T08:00:00Z" },
  { art: "konto", stand: "gesperrt", rolle: "mitarbeiter", person: { id: "a1", name: "Testa1 Person" }, gesperrtAm: "2026-02-03T08:00:00Z" },
  { art: "code", stand: "aktiv", rolle: "mitarbeiter", person: { id: "a2", name: "Testa2 Person" } },
];
const EINLADUNGEN = [
  { id: "E1", person: { id: "a1", name: "Testa1 Person" }, rolle: "mitarbeiter", ausgestellt: "2026-03-01T08:00:00Z", bis: Date.parse("2026-03-08T08:00:00Z"), status: "eingeloest", am: "2026-03-02T08:00:00Z" },
  { id: "E2", person: { id: "a1", name: "Testa1 Person" }, rolle: "mitarbeiter", ausgestellt: "2026-04-01T08:00:00Z", bis: Date.parse("2099-04-08T08:00:00Z"), status: "offen" },
  { id: "E3", person: { id: "a2", name: "Testa2 Person" }, rolle: "mitarbeiter", ausgestellt: "2026-04-01T08:00:00Z", bis: Date.parse("2099-04-08T08:00:00Z"), status: "offen" },
];

function aufbau(api, props = { personId: "a1" }) {
  RT.slots = []; RT.wartend = [];
  const rendere = () => { RT.i = 0; let b = Einladungen({ sitz, api, ...props });
    /* Einladungen() schaltet seit 03.07 (Stapel an Betrieb/Rolle binden) eine Hülle mit key vor die Maske; die Hülle hat keine Hooks, die Maske wird hier direkt ausgefaltet. */
    if (b && typeof b.type === "function") b = b.type(b.props);
    RT.wartend.splice(0).forEach((f) => f()); return b; };
  const knopf = (name) => finde(rendere(), (n) => n.props.onClick && textVon(n.props.children) === name)[0];
  return { rendere, knopf, text: () => textVon(rendere()),
    klick: async (name) => { knopf(name).props.onClick(); for (let i = 0; i < 4; i++) await nachlauf(); } };
}

afterEach(() => vi.unstubAllGlobals());

describe("Maske für eine Person: Daten", () => {
  const api = (extra = {}) => ({ zugangsliste: vi.fn(async () => ({ zugaenge: ZUGAENGE })),
    einladungenListe: vi.fn(async () => ({ einladungen: EINLADUNGEN, neuEingeloest: 1 })), ...extra });

  it("zeigt nur den Zugangsstand und die Einladungen dieser Person", async () => {
    const u = aufbau(api());
    u.rendere(); await nachlauf(); await nachlauf();
    const t = u.text();
    expect(t).toContain("Zugangscode · aktiv");
    expect(t).toContain("E-Mail-Konto · gesperrt");
    expect(t).toContain("eingelöst");
    expect(t).not.toContain("Testa2");
    expect(t).not.toContain("seit deinem letzten Blick");   // der Sammelhinweis gehört nicht in die Akte
    expect(finde(u.rendere(), (n) => n.props["data-stand"] !== undefined)).toHaveLength(2);   // je Eintrag der Person einer
  });

  it("ohne Zugang: sagt es und verweist auf die Einladung", async () => {
    const u = aufbau(api({ zugangsliste: async () => ({ zugaenge: ZUGAENGE.slice(2) }), einladungenListe: async () => ({ einladungen: [], neuEingeloest: 0 }) }));
    u.rendere(); await nachlauf(); await nachlauf();
    expect(u.text()).toContain("Diese Person hat noch keinen Zugang. Eine Einladung stellt ihn aus.");
  });

  it("Einladung ausstellen für diese Person: Code einmal zeigen, Stand neu laden", async () => {
    const a = api({ einladungAusstellen: vi.fn(async () => ({ einladung: "EINL-SYNTH", bis: Date.parse("2099-01-08T08:00:00Z"), rolle: "mitarbeiter", person: { id: "a1", name: "Testa1 Person" } })) });
    const u = aufbau(a);
    u.rendere(); await nachlauf(); await nachlauf();
    const vorher = a.zugangsliste.mock.calls.length;
    await u.klick("Einladung ausstellen");
    expect(a.einladungAusstellen).toHaveBeenCalledWith("a1", undefined, undefined);
    expect(u.text()).toContain("EINL-SYNTH");
    expect(a.zugangsliste.mock.calls.length).toBe(vorher + 1);
  });

  it("offene Einladung widerrufen und den entstandenen Zugang sperren; beides lädt neu", async () => {
    vi.stubGlobal("window", { confirm: () => true, location: { origin: "http://x" } });
    const a = api({ einladungWiderrufen: vi.fn(async () => ({ ok: true })), zugangSperren: vi.fn(async () => ({ gesperrt: true })) });
    const u = aufbau(a);
    u.rendere(); await nachlauf(); await nachlauf();
    await u.klick("Widerrufen");
    expect(a.einladungWiderrufen).toHaveBeenCalledWith("E2");
    const n1 = a.zugangsliste.mock.calls.length;
    await u.klick("Zugang sperren");
    expect(a.zugangSperren).toHaveBeenCalledWith({ einladung: "E1" });
    expect(u.text()).toContain("Zugang gesperrt. Du kannst die Person jetzt neu einladen.");
    expect(a.zugangsliste.mock.calls.length).toBeGreaterThan(n1);
  });

  it("die Absage des Servers steht an der Maske, nichts wird angezeigt, was nicht ausgestellt wurde", async () => {
    const a = api({ einladungAusstellen: vi.fn(async () => { throw Object.assign(new Error("Einladungen verwaltet die Organisationsleitung."), { status: 403 }); }) });
    const u = aufbau(a);
    u.rendere(); await nachlauf(); await nachlauf();
    await u.klick("Einladung ausstellen");
    expect(u.text()).toContain("Einladungen verwaltet die Organisationsleitung.");
    expect(u.text()).not.toContain("EINL-");
  });
});
