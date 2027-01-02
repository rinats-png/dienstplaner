/* ==========================================================================
   W193 Nacharbeit (Opus, Lücken 2 und 3) — Oberfläche des Klärungswegs (F12 Variante C, dunkel hinter
   CENTRIC_KORREKTUR_KLAERUNGSFRIST; die Oberfläche reagiert nur auf Antworten des Servers, die es ohne Schalter nicht gibt).

   L2  Meldet der Server KLAERUNGSFRIST_ABGELAUFEN, bietet die Oberfläche der entscheidenden Person die nachträgliche Klärung
       mit Begründungsfeld an und schickt `nachklaerung` (Korrekturanträge und Selbstauskünfte). Bestehende Bausteine (Inp, Btn).
       speicher.js: `nachklaerung` nur, wenn gegeben (sonst derselbe Rumpf wie bisher); der Fehler trägt den Code.
   L3  Beim Antrag zeigt die Meldung `erg.hinweis` des Servers statt des festen Texts (fester Text nur ohne Hinweis).
   Kein DOM in den Prüfungen: Rumpf und Fehler über einen Stellvertreter für fetch, Darstellung serverseitig gerendert,
   die Verdrahtung als Quelltext-Pins (Nachtrag-Muster).
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import { readFileSync } from "node:fs";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";

const lies = (d) => readFileSync(new URL(`../${d}`, import.meta.url), "utf8").replace(/\r\n/g, "\n");
let SP, KA;
const gesendet = [];
let antwort = { status: 200, rumpf: { ok: true } };
beforeAll(async () => {
  vi.stubGlobal("fetch", async (url, init) => {
    gesendet.push({ url, rumpf: JSON.parse(init.body) });
    return new Response(JSON.stringify(antwort.rumpf), { status: antwort.status, headers: { "content-type": "application/json" } });
  });
  SP = await import("../src/speicher.js");
  KA = await import("../src/ansichten/korrekturantraege.jsx");
}, 60000);
afterAll(() => { vi.unstubAllGlobals(); });

describe("L2 speicher.js: nachklaerung und Fehlercode", () => {
  it("korrekturEntscheiden: ohne nachklaerung derselbe Rumpf wie bisher; mit nachklaerung gesendet; Fehler trägt code", async () => {
    antwort = { status: 200, rumpf: { ok: true } };
    await SP.korrekturEntscheiden("l9", "2026-11-20", "ka-1", "genehmigt");
    expect(gesendet.at(-1)).toEqual({ url: "/api/korrektur-entscheiden",
      rumpf: { personId: "l9", datum: "2026-11-20", antragId: "ka-1", entscheidung: "genehmigt", begruendung: "" } });
    await SP.korrekturEntscheiden("l9", "2026-11-20", "ka-1", "genehmigt", "", "Nachträgliche Klärung, Dienstbuch belegt");
    expect(gesendet.at(-1).rumpf.nachklaerung).toBe("Nachträgliche Klärung, Dienstbuch belegt");
    antwort = { status: 409, rumpf: { fehler: "Die Klärungsfrist dieses Antrags ist abgelaufen.", code: "KLAERUNGSFRIST_ABGELAUFEN" } };
    await expect(SP.korrekturEntscheiden("l9", "2026-11-20", "ka-1", "genehmigt")).rejects.toMatchObject({
      message: "Die Klärungsfrist dieses Antrags ist abgelaufen.", code: "KLAERUNGSFRIST_ABGELAUFEN" });
    antwort = { status: 403, rumpf: { fehler: "Keine Schreibberechtigung." } };
    const e = await SP.korrekturEntscheiden("l9", "2026-11-20", "ka-1", "genehmigt").catch((x) => x);
    expect(e).not.toHaveProperty("code");
  });
  it("selbstauskunftEntscheiden: ebenso", async () => {
    antwort = { status: 200, rumpf: { ok: true } };
    await SP.selbstauskunftEntscheiden("l9", "2026-11-25", "sa-1", "genehmigt");
    expect(gesendet.at(-1).rumpf).not.toHaveProperty("nachklaerung");
    await SP.selbstauskunftEntscheiden("l9", "2026-11-25", "sa-1", "genehmigt", "", "Nachträgliche Klärung, Dienstbuch belegt");
    expect(gesendet.at(-1)).toMatchObject({ url: "/api/selbstauskunft-entscheiden", rumpf: { nachklaerung: "Nachträgliche Klärung, Dienstbuch belegt" } });
    antwort = { status: 409, rumpf: { fehler: "abgelaufen", code: "KLAERUNGSFRIST_ABGELAUFEN" } };
    await expect(SP.selbstauskunftEntscheiden("l9", "2026-11-25", "sa-1", "genehmigt")).rejects.toMatchObject({ code: "KLAERUNGSFRIST_ABGELAUFEN" });
  });
});

describe("L2 Verdrahtung (Pins)", () => {
  it("plan.js: bei KLAERUNGSFRIST_ABGELAUFEN { nachklaerung: true } statt false; nachklaerung wird durchgereicht", () => {
    const q = lies("src/app/aktionen/plan.js");
    expect(q).toContain(`return e && e.code === "KLAERUNGSFRIST_ABGELAUFEN" ? { nachklaerung: true } : false;`);
    expect(q).toContain("korrekturEntscheiden: async (pid, datum, antragId, entscheidung, begruendung, nachklaerung) => {");
    expect(q).toContain("await SP.korrekturEntscheiden(pid, datum, antragId, entscheidung, begruendung, nachklaerung);");
  });
  it("Korrekturanträge: Begründungsfeld der nachträglichen Klärung, schickt nachklaerung, Erfolg nur bei true", () => {
    const q = lies("src/ansichten/korrekturantraege.jsx");
    expect(q).toContain(`if (r && r.nachklaerung) { setNach({ id: a.id, entscheidung, begruendung }); setNachText(""); return false; }`);
    expect(q).toContain("return r === true;");
    expect(q).toContain(`aria-label="Begründung der nachträglichen Klärung"`);
    expect(q).toContain("disabled={entscheidet || nachText.trim().length < 20}");
    expect(q).toContain("entscheiden(pid, datum, a, nach.entscheidung, nach.begruendung, nachText.trim())");
    expect(q).not.toContain("akt.korrekturEntscheiden(pid, datum, a.id, \"genehmigt\")");
  });
  it("Selbstauskünfte: derselbe Weg in der Freigabeliste", () => {
    const q = lies("src/ansichten/selbstauskunft.jsx");
    expect(q).toContain(`return e && e.code === "KLAERUNGSFRIST_ABGELAUFEN" ? { nachklaerung: true } : false;`);
    expect(q).toContain(`aria-label="Begründung der nachträglichen Klärung"`);
    expect(q).toContain("klaeren(p, k, nach.entscheidung, nach.begruendung, nach.text.trim())");
  });
});

describe("L2 Darstellung", () => {
  const sitz = (antrag) => ({ rolle: "kunde", person: { id: "p30", rolle: "planer" },
    mandant: { personen: [{ id: "l9", vorname: "Testperson", nachname: "L9", rolle: "leitung" }],
      einstempeln: { "l9|2026-11-20": { start: "06:02", ende: "14:01", antraege: [antrag] } },
      erfassung: { "l9|2026-11-20": { start: "06:02", ende: "14:01", bestaetigt: true } } } });
  const A = (extra = {}) => ({ id: "ka-1", von: { personId: "l9" }, gestellt: "2026-11-21T08:00:00.000Z", grund: "Übergabe dauerte länger",
    vorschlag: { start: "05:55", ende: "14:30", pause: 30 }, original: { start: "06:02", ende: "14:01" },
    ist: { start: "06:02", ende: "14:01", bestaetigt: true }, status: "offen", entschieden: null, ...extra });
  const text = (el) => renderToStaticMarkup(el).replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
  const akt = new Proxy({}, { get: () => async () => true });
  it("Klärungsfall mit Frist und Datenrettungsvermerk sichtbar; ohne klaerungBis wie bisher", () => {
    const mit = text(h(KA.KorrekturAntraege, { sitz: sitz(A({ selbstKlaerung: true, klaerungBis: "2027-01", datenrettung: { kriterium: "auftrag" } })), akt }));
    expect(mit).toContain("Klärungsfall: Es zählt der Originalwert. Klärungsfrist bis zum Monatsabschluss 2027-01");
    expect(mit).toContain("Datenrettung durch den Betreiber vermerkt (keine Entscheidung).");
    const ohne = text(h(KA.KorrekturAntraege, { sitz: sitz(A({ selbstKlaerung: true })), akt }));
    expect(ohne).not.toContain("Klärungsfall");
    expect(ohne).not.toContain("nachträgliche");
  });
});

describe("L3 Hinweis beim Antrag", () => {
  it("plan.js meldet erg.hinweis, den festen Text nur ohne Hinweis", () => {
    const q = lies("src/app/aktionen/plan.js");
    expect(q).toContain(`melde(erg && typeof erg.hinweis === "string" && erg.hinweis ? erg.hinweis : "Antrag gestellt — die Leitung entscheidet. Dein Stempel bleibt unverändert.");`);
  });
  it("plan.js meldet auch bei der Selbstauskunft erg.hinweis, den festen Text nur ohne Hinweis", () => {
    const q = lies("src/app/aktionen/plan.js");
    expect(q).toContain(`melde(erg && typeof erg.hinweis === "string" && erg.hinweis ? erg.hinweis : "Zeit beantragt — sie zählt nach der Freigabe durch die Leitung.");`);
  });
});
