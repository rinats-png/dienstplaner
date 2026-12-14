/* ==========================================================================
   N04-UI (N-04 b): Oberfläche „Zuständigkeiten der Vertretung vorbereiten“ in der Zugangsverwaltung der Leitung.
   Dunkel: Die Karte erscheint nur, wenn GET /api/zugaenge-gemeinsam `vertretung` liefert (CENTRIC_BR_ZUSTAENDIGKEIT_VORBEREITUNG);
   Rechte und Werteprüfung liegen beim Server (w213-vorbereitung.test.js). Hier: Rendern, Anbindung an die echte Inventur
   (Feldnamen) und der Aufruf des Clients. Synthetische Daten.
   ========================================================================== */
import { describe, it, expect, afterEach, vi } from "vitest";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { ZugangsUebergang } from "../src/ansichten/zugangsuebergang.jsx";
import { brZustaendigkeitSetzen } from "../src/speicher.js";
import { vertretungInventur } from "../server/lib/br-inventur.mjs";

const betrieb = { id: "m-a", einheiten: [{ id: "e1", name: "Station Eins" }, { id: "e2", name: "Station Zwei" }], personen: [], dienstarten: [],
  einstellungen: {}, abweichungen: {}, anfragen: [], nachrichten: [], abwesenheiten: [] };
const konto = (extra = {}) => ({ bestand: "n04", rolle: "betriebsrat", person: null, betrieb: 0, mandantId: "m-a", demo: false,
  angelegt: "2026-12-01T10:00:00.000Z", ...extra });
const sitz = { person: { id: "l1", rolle: "leitung" }, mandant: { personen: [], einheiten: betrieb.einheiten } };
const inventur = (konten) => vertretungInventur(konten, "n04", { betrieb, index: 0 }, Date.parse("2026-12-07T10:00:00Z"));
const rendern = (vertretung) => renderToStaticMarkup(h(ZugangsUebergang, { sitz, api: {},
  vorgabe: { ok: true, codes: [], uebergang: null, ...(vertretung ? { vertretung } : {}) } }));

describe("N04-UI Oberfläche", () => {
  it("dunkel: ohne `vertretung` vom Server oder ohne Zugang ohne Person erscheint nichts", () => {
    expect(rendern(null)).toBe("");
    expect(rendern(inventur({}))).toBe("");
  });

  it("zeigt Einräumung, Vorbereitung, Abweichung und beschriftete Bedienelemente aus der echten Inventur", () => {
    const html = rendern(inventur({
      "p1:aaaa00000001": konto({ gruppe: "e1", zustaendigkeitVorbereitet: { einheit: "e2" } }),
      "p1:aaaa00000002": konto(),
    }));
    expect(html).toContain("data-br-vorbereitung");
    expect(html).toContain("ändert heute weder Rechte noch Sicht");
    const zeile = (k) => html.split("<tr").find((s) => s.includes(`data-kennung="${k}"`));
    expect(zeile("00000001")).toMatch(/Heute eingeräumt">Station Eins</);
    expect(zeile("00000001")).toContain("weicht von der Einräumung ab");
    expect(zeile("00000001")).toMatch(/<option value="e2" selected="">Station Zwei/);
    expect(zeile("00000002")).toContain("nicht festgelegt");
    expect(zeile("00000002")).toContain("nicht vorbereitet");
    expect(html).toContain('aria-label="Vorbereitete Zuständigkeit …00000002"');
    expect(html).toContain('aria-label="Speichern: Zuständigkeit …00000002"');
    /* Unverändert: der Knopf ist gesperrt (gespeichert wird nie schon mit der Auswahl). */
    expect(zeile("00000002")).toMatch(/<button[^>]*disabled=""/);
    expect(html).toContain('role="status"');
    /* Einzige erlaubte Inline-Angabe: der seitliche Innenabstand der Kartentexte (keine Farben, wegen der dunklen Ansicht). */
    expect(html.replaceAll('style="padding:0 var(--pad-x)"', "").slice(html.indexOf("<p class="))).not.toContain("style=");
  });

  it("veraltete Einheit und älterer Code: benannt, kein Bedienelement für den älteren Code", () => {
    const html = rendern(inventur({
      "p1:aaaa00000003": konto({ zustaendigkeitVorbereitet: { einheit: "weg" } }),
      "bbbb00000004": konto(),
    }));
    expect(html).toContain("nicht mehr gültig, bitte neu wählen");
    expect(html).toContain('<option value="weg" disabled="" selected="">unbekannte Einheit');
    expect(html).toContain("älterer Code: erst nach seiner nächsten Anmeldung");
    expect(html).not.toContain('aria-label="Vorbereitete Zuständigkeit …00000004"');
  });
});

describe("N04-UI Client", () => {
  afterEach(() => vi.unstubAllGlobals());
  const antwort = (status, d) => vi.fn(async () => new Response(JSON.stringify(d), { status }));

  it("sendet Kennung und Einheit (null entfernt) an den Vorbereitungsweg", async () => {
    const f = antwort(200, { ok: true });
    vi.stubGlobal("fetch", f);
    await brZustaendigkeitSetzen({ kennung: "00000001", einheit: null });
    expect(f.mock.calls[0][0]).toBe("/api/zugang-br-zustaendigkeit");
    expect(f.mock.calls[0][1].method).toBe("POST");
    expect(JSON.parse(f.mock.calls[0][1].body)).toEqual({ kennung: "00000001", einheit: null });
  });

  it("reicht den erklärenden Satz des Servers und den Status weiter", async () => {
    vi.stubGlobal("fetch", antwort(403, { fehler: "Bitte neu anmelden.", text: "Die Anmeldung muss jünger sein." }));
    await expect(brZustaendigkeitSetzen({ kennung: "00000001", einheit: "e1" }))
      .rejects.toMatchObject({ message: "Die Anmeldung muss jünger sein.", status: 403 });
  });
});
