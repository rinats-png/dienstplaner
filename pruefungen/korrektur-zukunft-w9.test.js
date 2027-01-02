/* ==========================================================================
   KORREKTURANTRAG: „ENDE IN DER ZUKUNFT“ AM FELD (W9-B6, 2026-12-03)

   Befund W9-B6 (docs/acc45/W9-BEFUNDE-2026-12-03.md): Ein Antrag mit Ende nach
   „jetzt“ scheiterte am Server (422 „Das Ende liegt in der Zukunft …“), die
   Oberfläche zeigte das nur in der Statuszeile; das Formular blieb ohne
   Markierung offen. Jetzt:
     1. Die Prüfung vor dem Senden kennt die Regel des Servers (N3, WP-14b,
        server/lib/korrekturworkflow.mjs): Ende nach der Berliner Uhrzeit, Ende
        ≤ Beginn = Folgetag. Der Fehler steht am Feld „Ende“ (aria-invalid,
        aria-describedby, role="alert"), gesendet wird nichts.
     2. Lehnt der Server trotzdem ab (Uhr des Geräts, andere Gründe), steht
        seine Begründung im Formular; „Ende in der Zukunft“ wieder am Feld Ende.
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { readFileSync } from "node:fs";
import { berlinZeitpunkt } from "../server/lib/zeiterfassung.mjs";
import { antragStellen } from "../server/lib/korrekturworkflow.mjs";

const SP_ANTRAG = vi.fn();
vi.mock("../src/speicher.js", async (original) => ({ ...(await original()), korrekturAntrag: (...a) => SP_ANTRAG(...a) }));

const HEUTE = "2026-11-10";
const JETZT = new Date(berlinZeitpunkt(HEUTE, "11:00"));
let K, P;
beforeAll(async () => {
  K = await import("../src/ansichten/korrekturen.jsx");
  ({ aktionenPlan: P } = await import("../src/app/aktionen/plan.js"));
}, 120000);
afterAll(() => { vi.restoreAllMocks(); });

const lies = (d) => readFileSync(new URL(`../${d}`, import.meta.url), "utf8");
const GRUND = "Stempel vergessen am Morgen";

describe("W9-B6: Ende in der Zukunft — Prüfung vor dem Senden", () => {
  it("dieselbe Regel wie der Server: Ende nach jetzt (Berlin) → Fehlertext des Servers; vorbei → kein Fehler", () => {
    const kx = { datum: HEUTE, jetzt: JETZT };
    expect(K.zeitFormularFehler({ start: "06:00", ende: "14:00", grund: GRUND }, kx)).toBe(K.ENDE_ZUKUNFT);
    expect(K.zeitFormularFehler({ start: "06:00", ende: "10:59", grund: GRUND }, kx)).toBe(null);
    expect(K.zeitFormularFehler({ start: "06:00", ende: "11:00", grund: GRUND }, kx)).toBe(null);
    /* Nacht: Ende ≤ Beginn = Folgetag — gestern 22:00 bis heute 06:00 ist vorbei, heute 22:00 bis morgen 06:00 nicht. */
    expect(K.zeitFormularFehler({ start: "22:00", ende: "06:00", grund: GRUND }, { datum: "2026-11-09", jetzt: JETZT })).toBe(null);
    expect(K.zeitFormularFehler({ start: "22:00", ende: "06:00", grund: GRUND }, kx)).toBe(K.ENDE_ZUKUNFT);
    /* Ohne Tag (direkte Korrektur der Leitung) bleibt die Prüfung wie bisher. */
    expect(K.zeitFormularFehler({ start: "06:00", ende: "14:00", grund: GRUND })).toBe(null);
    /* Formfehler gehen vor. */
    expect(K.zeitFormularFehler({ start: "", ende: "14:00", grund: GRUND }, kx)).toBe("Bitte Beginn und Ende als Uhrzeit angeben.");
  });

  it("der Text ist wörtlich der des Servers, und der Server entscheidet für dieselben Fälle gleich", () => {
    const m = { personen: [{ id: "p1" }], einstempeln: { "p1|2026-11-10": { start: "06:02", ende: "14:01" }, "p1|2026-11-09": { start: "22:00", ende: "06:00" } } };
    const s = (datum, start, ende) => antragStellen(m, { personId: "p1" }, { datum, start, ende, grund: GRUND }, JETZT, "ka-1", HEUTE);
    expect(s(HEUTE, "06:00", "14:00")).toEqual({ status: 422, grund: K.ENDE_ZUKUNFT });
    expect(s(HEUTE, "22:00", "06:00").grund).toBe(K.ENDE_ZUKUNFT);
    expect(s(HEUTE, "06:00", "10:59").status).toBeUndefined();
    expect(s("2026-11-09", "22:00", "06:00").status).toBeUndefined();
  });

  it("Feldzuordnung: Ende in der Zukunft → Feld Ende; Formfehler → Beginn und Ende; Grund → Grund; sonst nur der Hinweis", () => {
    expect(K.fehlerFeld(K.ENDE_ZUKUNFT)).toBe("ende");
    expect(K.fehlerFeld("Bitte Beginn und Ende als Uhrzeit angeben.")).toBe("zeit");
    expect(K.fehlerFeld("Bitte einen Grund mit mindestens 10 Zeichen angeben.")).toBe("grund");
    expect(K.fehlerFeld("Für diesen Tag liegt schon ein offener Antrag vor.")).toBe(null);
  });

  it("das Formular markiert das Feld Ende (aria-invalid, aria-describedby → role=alert), Beginn bleibt unmarkiert", () => {
    const html = renderToStaticMarkup(h(K.ZeitFormular, { start: "06:00", ende: "14:00", knopf: "Antrag stellen", onSenden() {}, fehlerVorgabe: K.ENDE_ZUKUNFT }));
    const feld = (name) => (html.match(new RegExp(`<input[^>]*aria-label="${name}"[^>]*>`)) || [""])[0];
    expect(feld("Ende")).toContain('aria-invalid="true"');
    const id = /aria-describedby="([^"]+)"/.exec(feld("Ende"))[1];
    expect(html).toMatch(new RegExp(`<div id="${id}" role="alert"[^>]*>${K.ENDE_ZUKUNFT}</div>`));
    expect(feld("Beginn")).not.toContain("aria-invalid");
    expect(feld("Grund")).not.toContain("aria-invalid");
  });
});

describe("W9-B6: Senden — vorab abgefangen oder Begründung des Servers im Formular", () => {
  it("sendenGeprueft: Vorabfehler sendet nichts; Serverfehler kommt zurück; Erfolg → null", async () => {
    const onSenden = vi.fn();
    expect(await K.sendenGeprueft({ start: "06:00", ende: "14:00", grund: GRUND }, onSenden, { datum: HEUTE, jetzt: JETZT })).toBe(K.ENDE_ZUKUNFT);
    expect(onSenden).not.toHaveBeenCalled();
    onSenden.mockResolvedValueOnce({ fehler: K.ENDE_ZUKUNFT });
    expect(await K.sendenGeprueft({ start: "06:00", ende: "10:00", grund: GRUND }, onSenden, { datum: HEUTE, jetzt: JETZT })).toBe(K.ENDE_ZUKUNFT);
    onSenden.mockResolvedValueOnce(undefined);
    expect(await K.sendenGeprueft({ start: "06:00", ende: "10:00", grund: GRUND }, onSenden, { datum: HEUTE, jetzt: JETZT })).toBe(null);
    expect(onSenden).toHaveBeenCalledTimes(2);
  });

  it("korrekturBeantragen gibt die Begründung des Servers zurück (statt nur false); Erfolg bleibt true", async () => {
    const meldungen = [];
    const k = { melde: (t) => meldungen.push(t), serverstandNachladen: async () => {}, sitz: { person: { id: "p1" } } };
    SP_ANTRAG.mockRejectedValueOnce(new Error(K.ENDE_ZUKUNFT));
    expect(await P(k).korrekturBeantragen(HEUTE, "06:00", "14:00", "", GRUND)).toEqual({ fehler: K.ENDE_ZUKUNFT });
    expect(meldungen).toEqual([K.ENDE_ZUKUNFT]);
    SP_ANTRAG.mockResolvedValueOnce({ eintrag: {} });
    expect(await P(k).korrekturBeantragen(HEUTE, "06:00", "10:00", "", GRUND)).toBe(true);
  });

  it("die Karte reicht den Tag an das Formular und den Serverfehler zurück ins Formular", () => {
    const q = lies("src/ansichten/korrekturen.jsx");
    expect(q).toMatch(/<ZeitFormular datum=\{datum\} start=/);
    expect(q).toContain("const r = await akt.korrekturBeantragen(datum, v.start, v.ende, v.pause, v.grund); if (r === true) setOffen(null); else return r;");
  });
});
