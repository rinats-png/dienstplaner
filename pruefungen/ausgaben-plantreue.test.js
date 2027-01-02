/* Ausgaben gegen den Plan: CSV trägt das Kürzel, die Datenmitnahme auch Einteilungen ohne Schichtdienst, der Aushang keine
   Entwurfstage für Beschäftigte, der Kalender-Feed behält den laufenden Nachtdienst. Feste Tage. */
import { describe, it, expect, vi } from "vitest";
import { aktionenAusgaben } from "../src/app/aktionen/ausgaben.js";
import { aushangHtml } from "../src/lib/aushang.js";
import { vollExport } from "../src/lib/fachlogik.js";
import { feedTermine } from "../server/lib/kalenderfeed.mjs";

const DOWNLOADS = [];
vi.mock("../src/lib/download.js", async (original) => ({ ...(await original()),
  lade: (name, inhalt) => { DOWNLOADS.push({ name, inhalt: String(inhalt) }); return true; } }));

const N = { id: "K3F9", name: "Nachtdienst", kurz: "N", start: "22:00", ende: "06:00" };
const person = (id, extra = {}) => ({ id, vorname: "V", nachname: id, eintritt: "2020-01-01", wochenstunden: 40, qualifikationen: [],
  status: "aktiv", rolle: "mitarbeiter", zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }], ...extra });
const betrieb = (extra = {}) => ({ id: "b1", name: "Betrieb", bundesland: "HE", einheitLabel: "Gruppe", dienstarten: [N],
  zyklus: { tage: ["K3F9"], wochen: 1 }, anker: "2026-01-05", einheiten: [{ id: "e1", name: "G1", versatzTage: 0, versatz: 0 }],
  personen: [person("p1")], abweichungen: {}, abwesenheiten: [], anfragen: [], erfassung: {}, einstellungen: {}, freigaben: {}, ...extra });

describe("Ausgaben zeigen den Plan", () => {
  it("Monatsplan-CSV: Kürzel statt interner Kennung der Dienstart", () => {
    const m = betrieb();
    aktionenAusgaben({ ym: "2026-12", ref: { current: { mandanten: [m], session: { mandantId: "b1" } } }, melde: () => {}, setAusgabe: () => {} }).exportCSV();
    const zeile = DOWNLOADS.at(-1).inhalt.split("\r\n")[1].split(";");
    expect(zeile.slice(3)).toEqual(Array(31).fill("N"));
  });

  it("Datenmitnahme: Einteilung ohne Schichtdienst fehlt nicht", () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-12-13T10:00:00Z"));
    try {
      const m = betrieb({ personen: [person("p1", { imSchichtdienst: false })], abweichungen: { "p1|2026-12-10": "K3F9" } });
      expect(vollExport(m).dienstplan.map((z) => `${z.datum} ${z.kurz}`)).toEqual(["2026-12-10 N"]);
    } finally { vi.useRealTimers(); }
  });

  it("Aushang: Entwurfstage bleiben für Beschäftigte leer, freigegebene und vergangene Tage nicht", () => {
    const m = betrieb({ einstellungen: { planFreigabePflicht: true }, sichtEntwuerfe: { heute: "2026-12-13" } });
    const dienste = (b, ym2) => (aushangHtml({ m: b, e: b.einheiten[0], ym2, einheitId: "e1", fg: null }).match(/class="d"/g) || []).length;
    expect(dienste(m, "2026-12")).toBe(13);
    expect(dienste(m, "2027-01")).toBe(0);
    expect(dienste({ ...m, freigaben: { "2027-01": { stand: 1 } } }, "2027-01")).toBe(31);
    expect(dienste({ ...m, sichtEntwuerfe: undefined }, "2027-01")).toBe(31);
  });

  it("Aushang: Dienst ohne Uhrzeit heißt so, kein nackter Strich", () => {
    const m = betrieb({ dienstarten: [{ ...N, start: "", ende: "" }] });
    const html = aushangHtml({ m, e: m.einheiten[0], ym2: "2026-12", einheitId: "e1", fg: null });
    expect(html).toContain('<div class="z">ohne Uhrzeit</div>');
  });

  it("Kalender-Feed: der Nachtdienst von gestern bleibt bis zu seinem Ende, andere vergangene Dienste nicht", () => {
    const nacht = feedTermine(betrieb(), "p1", "2026-12-13", 1);
    expect(nacht.map((t) => `${t.datum}>${t.endDatum}`)).toEqual(["2026-12-12>2026-12-13", "2026-12-13>2026-12-14", "2026-12-14>2026-12-15"]);
    const tag = feedTermine(betrieb({ dienstarten: [{ ...N, start: "06:00", ende: "14:00" }] }), "p1", "2026-12-13", 1);
    expect(tag.map((t) => t.datum)).toEqual(["2026-12-13", "2026-12-14"]);
  });
});
