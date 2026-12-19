/* ==========================================================================
   PERSONAL: Antragsvorschau, Anmerkung zur Entscheidung, Nachweis-Erinnerung (17.12.2026)

   (1) Vorschau zum Abwesenheitsantrag (src/lib/antragvorschau.js, komponenten/antragsvorschau.jsx)
   (2) Anmerkung der Leitung an die Person: Aktion, Mitteilung, Ansicht, Schreibrecht
   (3) Erinnerung der Planung an die Person bei abgelaufenem oder fehlendem Nachweis
       (src/lib/nachweiserinnerung.js, akt.erinnereNachweis), samt Mandantengrenze und Serverregeln
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { readFileSync } from "node:fs";

const lies = (d) => readFileSync(new URL(`../${d}`, import.meta.url), "utf8");
const text = (html) => html.replace(/<[^>]+>/g, " ").replace(/&quot;/g, '"').replace(/\s+/g, " ");

let F, V, E, Z, Mi, R, P, zeitplan, demo;
beforeAll(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-12-17T10:00:00Z"));
  F = await import("../src/lib/fachlogik.js");
  V = await import("../src/lib/antragvorschau.js");
  E = await import("../src/lib/nachweiserinnerung.js");
  Z = await import("../src/komponenten/antragsvorschau.jsx");
  Mi = await import("../server/lib/mitteilungen.mjs");
  R = await import("../server/lib/rechte.mjs");
  ({ aktionenPlan: P } = await import("../src/app/aktionen/plan.js"));
  ({ aktionenZeiterfassung: zeitplan } = await import("../src/app/aktionen/zeiterfassung.js"));
  demo = () => structuredClone(F.demobestand().mandanten.find((x) => x.id === "m-lindenhof"));
}, 120000);
afterAll(() => { vi.useRealTimers(); });

const schicht = (m) => m.personen.find((p) => p.rolle === "mitarbeiter" && p.imSchichtdienst !== false);

describe("(1) Antragsvorschau", () => {
  it("rechnet die Urlaubstage wie das Urlaubskonto und lässt den Betrieb unverändert", () => {
    const m = demo(), p = schicht(m);
    const vorher = JSON.stringify(m.abwesenheiten);
    const v = V.antragVorschau(m, p, { art: "urlaub", von: "2027-03-01", bis: "2027-03-12" });
    expect(v.tage).toBe(12);
    expect(v.urlaub.jahre).toHaveLength(1);
    const j = v.urlaub.jahre[0];
    expect(j.tage).toBeGreaterThan(0);
    expect(j.tage).toBeLessThanOrEqual(12);
    expect(j.rest).toBe(F.urlaubskonto(m, p, 2027).rest - j.tage);
    expect(v.urlaub.zuViel).toBe(0);
    expect(JSON.stringify(m.abwesenheiten)).toBe(vorher);
  });

  it("über den Jahreswechsel eine Zeile je Jahr; Krankheit und Ungültiges: keine Urlaubsrechnung bzw. nichts", () => {
    const m = demo(), p = schicht(m);
    const v = V.antragVorschau(m, p, { art: "urlaub", von: "2027-12-20", bis: "2028-01-10" });
    expect(v.urlaub.jahre.map((x) => x.jahr)).toEqual([2027, 2028]);
    expect(V.antragVorschau(m, p, { art: "krank", von: "2027-03-01", bis: "2027-03-03" }).urlaub).toBeNull();
    expect(V.antragVorschau(m, p, { art: "urlaub", von: "2027-03-05", bis: "2027-03-01" })).toBeNull();
    expect(V.antragVorschau(m, p, { art: "urlaub", von: "", bis: "2027-03-01" })).toBeNull();
    expect(V.antragVorschau(m, p, { art: "urlaub", von: "2027-01-01", bis: "2028-12-31" })).toBeNull();
  });

  it("warnt, wenn der Antrag mehr Tage kostet, als das Konto hergibt (Mehrbedarf, nicht der Altbestand)", () => {
    const m = demo(), p = schicht(m);
    m.abwesenheiten.push({ id: "gross", personId: p.id, art: "urlaub", von: "2027-04-01", bis: "2027-08-31" });
    const v = V.antragVorschau(m, p, { art: "urlaub", von: "2027-09-06", bis: "2027-09-10" });
    expect(v.urlaub.jahre[0].rest).toBeLessThan(0);
    expect(v.urlaub.zuViel).toBeGreaterThan(0);
    expect(v.urlaub.zuViel).toBeLessThanOrEqual(v.urlaub.jahre[0].tage);
  });

  it("Team: zählt nur andere Personen der eigenen Einheit, nur als Zahl; eng ab mehr als der Hälfte", () => {
    let m = demo(); const p = schicht(m);
    /* Der Betrieb ist unveränderlich: jeder Stand ein neues Objekt (die Auswertungen merken sich je Objekt). */
    const mit = (x) => { m = { ...m, abwesenheiten: [...m.abwesenheiten, ...x] }; };
    const eid = p.zugehoerigkeit[0].einheitId;
    const kollegen = m.personen.filter((x) => x.id !== p.id && x.imSchichtdienst !== false
      && (x.zugehoerigkeit || []).some((z) => z.einheitId === eid));
    expect(kollegen.length).toBeGreaterThan(6);
    const leer = V.antragVorschau(m, p, { art: "urlaub", von: "2027-03-01", bis: "2027-03-05" }).team;
    expect(leer.hoechstens).toBe(0);
    expect(V.teamEng(leer)).toBe(false);
    mit(kollegen.slice(0, 3).map((k) => ({ id: `t-${k.id}`, personId: k.id, art: "urlaub", von: "2027-03-03", bis: "2027-03-04" })));
    const drei = V.antragVorschau(m, p, { art: "urlaub", von: "2027-03-01", bis: "2027-03-05" }).team;
    expect(drei).toMatchObject({ hoechstens: 3, datum: "2027-03-03", gesamt: kollegen.length });
    expect(Object.keys(drei).sort()).toEqual(["datum", "einheit", "gesamt", "hoechstens"]);   // keine Namen, keine Kennungen
    expect(V.teamEng(drei)).toBe(false);
    mit(kollegen.slice(3, 8).map((k) => ({ id: `t-${k.id}`, personId: k.id, art: "urlaub", von: "2027-03-03", bis: "2027-03-04" })));
    expect(V.teamEng(V.antragVorschau(m, p, { art: "urlaub", von: "2027-03-01", bis: "2027-03-05" }).team)).toBe(true);
    /* Der eigene Eintrag zählt nicht mit. */
    const m2 = demo(); const p2 = schicht(m2);
    const m3 = { ...m2, abwesenheiten: [...m2.abwesenheiten, { id: "ich", personId: p2.id, art: "urlaub", von: "2027-03-03", bis: "2027-03-04" }] };
    expect(V.antragVorschau(m3, p2, { art: "urlaub", von: "2027-03-01", bis: "2027-03-05" }).team.hoechstens).toBe(0);
  });

  it("Ansicht: nennt Tage, Rest und Team in Worten; ohne Zeitraum nichts; Rechner und Telefon binden sie ein", () => {
    const m = demo(), p = schicht(m);
    const t = text(renderToStaticMarkup(h(Z.Antragsvorschau, { m, person: p, antrag: { art: "urlaub", von: "2027-03-01", bis: "2027-03-12" } })));
    expect(t).toMatch(/Was dieser Antrag bewirkt/);
    expect(t).toMatch(/Kostet \d+(,\d+)? Tage? Urlaub; danach bleiben \d+(,\d+)? Tage?\./);
    expect(t).toMatch(/ist im Zeitraum bisher niemand abwesend eingetragen/);
    expect(t).toMatch(/offene Anträge anderer sind nicht eingerechnet/);
    expect(renderToStaticMarkup(h(Z.Antragsvorschau, { m, person: p, antrag: { art: "urlaub", von: "2027-03-05", bis: "2027-03-01" } }))).toBe("");
    expect(lies("src/ansichten/meineschichten.jsx")).toContain("<Antragsvorschau m={m} person={ich} antrag={form} />");
    expect(lies("src/ansichten/mobil.jsx")).toContain("<Antragsvorschau m={m} person={p} antrag={antrag} />");
  });
});

describe("(2) Anmerkung zur Entscheidung über einen Antrag", () => {
  const lauf = (ja, anmerkung) => {
    const b = demo();
    const leitung = b.personen.find((p) => p.rolle === "leitung");
    const ma = schicht(b);
    b.anfragen = [{ id: "a1", typ: "abwesenheit", art: "urlaub", personId: ma.id, von: "2027-03-01", bis: "2027-03-02", status: "offen" }];
    b.nachrichten = [];
    let neu = null;
    const k = { mUpd: (f) => { neu = f(b); }, melde: () => {}, sitz: { person: leitung, mandant: b }, akt: {} };
    P(k).entscheideAntrag("a1", ja, anmerkung);
    return { neu, ma };
  };

  it("Genehmigung: die Anmerkung steht am Antrag und in der Mitteilung an die Person", () => {
    const { neu, ma } = lauf(true, "Vertretung ist abgesprochen.");
    expect(neu.anfragen[0]).toMatchObject({ status: "genehmigt", antwort: "Vertretung ist abgesprochen." });
    const n = neu.nachrichten.find((x) => x.personId === ma.id && x.titel === "Antrag genehmigt");
    expect(n.art).toBe("antragEntschieden");
    expect(n.text).toContain("wurde genehmigt. Vertretung ist abgesprochen.");
  });

  it("Genehmigung ohne Anmerkung: Text unverändert", () => {
    const { neu, ma } = lauf(true, undefined);
    expect(neu.nachrichten.find((x) => x.personId === ma.id && x.titel === "Antrag genehmigt").text).toMatch(/wurde genehmigt\.$/);
  });

  it("Ansicht: Anmerkungsfeld am markierten Antrag, Entscheidung ohne Anmerkung ruft die Aktion wie bisher, mit Anmerkung dreistellig", () => {
    const q = lies("src/ansichten/antraegegeteilt.jsx");
    expect(q).toContain('label="Anmerkung an die Person (freiwillig)"');
    expect(q).toContain("if (t) akt.entscheideAntrag(id, ja, t); else akt.entscheideAntrag(id, ja);");
    expect(q).toContain("Entschieden von ${a.durch}");
    expect(q).not.toMatch(/forEach\(\(id\) => akt\.entscheideAntrag/);
  });

  it("Server: Beschäftigte können weder den Status noch die Antwort an ihrem Antrag setzen", () => {
    const alt = { anfragen: [{ id: "a1", typ: "abwesenheit", art: "urlaub", personId: "p9", von: "2027-03-01", bis: "2027-03-02", status: "offen", antwort: "" }] };
    const aus = R.eigenesZusammen(alt, { anfragen: [{ ...alt.anfragen[0], status: "genehmigt", antwort: "ja, genehmigt", durch: "Ich" }] }, "p9");
    expect(aus.anfragen[0].status).toBe("offen");
    expect(aus.anfragen[0].antwort).toBe("");
    expect(aus.anfragen[0].durch).toBeUndefined();
  });
});

describe("(3) Nachweis-Erinnerung", () => {
  /* Eine Person mit befristeter Qualifikation, deren Nachweis abgelaufen ist. */
  const vorbereitet = () => {
    const m = demo();
    const q = m.qualifikationen.find((x) => x.gueltigMonate && !x.nurStatus);
    const p = m.personen.find((x) => x.rolle === "mitarbeiter");
    p.qualifikationen = [...new Set([...(p.qualifikationen || []), q.id])];
    p.qualNachweise = [{ qualId: q.id, ablauf: "2026-11-30", datei: "x.pdf" }];
    m.nachrichten = [];
    return { m, q, p };
  };

  it("abgelaufen: Mitteilung nur an die Person, neutraler Text ohne Fundstelle, Art nachweisLaeuftAb", () => {
    const { m, q, p } = vorbereitet();
    const r = E.nachweisErinnerung(m, p.id, q.id);
    expect(r.ok).toBe(true);
    expect(r.nachricht).toMatchObject({ personId: p.id, art: "nachweisLaeuftAb", ziel: "meine", gelesen: false, bezug: `${p.id}|${q.id}` });
    expect(r.nachricht.text).toContain(`„${q.name}“ ist seit 30.11.2026 abgelaufen`);
    expect(r.nachricht.text).not.toContain("x.pdf");
    expect(r.nachricht.text.length).toBeLessThanOrEqual(500);
  });

  it("läuft bald ab, fehlt: eigener Text; gültig: keine Erinnerung", () => {
    const { m, q, p } = vorbereitet();
    p.qualNachweise = [{ qualId: q.id, ablauf: "2027-01-15", datei: null }];
    expect(E.nachweisErinnerung(m, p.id, q.id).nachricht.text).toMatch(/läuft am 15\.01\.2027 ab \(noch 29 Tage\)/);
    p.qualNachweise = [];
    expect(E.nachweisErinnerung(m, p.id, q.id).nachricht.text).toMatch(/liegt noch kein Nachweis vor/);
    p.qualNachweise = [{ qualId: q.id, ablauf: "2030-01-01", datei: null }];
    expect(E.nachweisErinnerung(m, p.id, q.id)).toMatchObject({ ok: false });
  });

  it("höchstens eine Erinnerung je Person und Nachweis in sieben Tagen", () => {
    const { m, q, p } = vorbereitet();
    const erste = E.nachweisErinnerung(m, p.id, q.id);
    m.nachrichten = [erste.nachricht];
    const zweite = E.nachweisErinnerung(m, p.id, q.id);
    expect(zweite.ok).toBe(false);
    expect(zweite.grund).toMatch(/erst nach 7 Tagen möglich/);
    expect(E.nachweisErinnerung(m, p.id, q.id, { jetzt: Date.now() + 8 * 86400000 }).ok).toBe(true);   // zeit-ok: Uhr der Prüfung ist festgesetzt
    /* andere Qualifikation derselben Person ist davon unberührt */
    const q2 = m.qualifikationen.find((x) => x.id !== q.id && x.gueltigMonate && !x.nurStatus);
    p.qualifikationen = [...p.qualifikationen, q2.id];
    expect(E.nachweisErinnerung(m, p.id, q2.id).ok).toBe(true);
  });

  it("Mandantengrenze: Personen und Nachweise anderer Betriebe gibt es im Betrieb nicht", () => {
    const { m, q, p } = vorbereitet();
    const fremd = demo();
    fremd.personen = fremd.personen.map((x) => ({ ...x, id: `fremd-${x.id}` }));
    expect(E.nachweisErinnerung(m, `fremd-${p.id}`, q.id).ok).toBe(false);
    expect(E.nachweisErinnerung(m, p.id, "gibt-es-nicht").ok).toBe(false);
  });

  it("Aktion: legt genau eine Mitteilung vorn an, meldet die Sperre bei der zweiten", () => {
    const { m, q, p } = vorbereitet();
    let stand = m; const meldungen = [];
    const k = { mUpd: (f) => { stand = f(stand); }, melde: (t) => meldungen.push(t), sitz: { mandant: m, person: m.personen.find((x) => x.rolle === "leitung") },
      ref: { current: { session: { mandantId: m.id }, get mandanten() { return [stand]; } } } };
    const akt = zeitplan(k);
    akt.erinnereNachweis(p.id, q.id);
    expect(stand.nachrichten).toHaveLength(1);
    expect(stand.nachrichten[0].art).toBe("nachweisLaeuftAb");
    akt.erinnereNachweis(p.id, q.id);
    expect(stand.nachrichten).toHaveLength(1);
    expect(meldungen.at(-1)).toMatch(/Die letzte Erinnerung ging am/);
  });

  it("Server: die Mitteilung der Planung kommt unverändert durch (mit Bezug); Beschäftigte legen keine an", () => {
    const { m, q, p } = vorbereitet();
    const n = E.nachweisErinnerung(m, p.id, q.id).nachricht;
    const durch = Mi.mitteilungenVorfiltern({ nachrichten: [] }, { nachrichten: [n] });
    expect(durch.grund).toBeUndefined();
    expect(durch.mandant.nachrichten).toHaveLength(1);
    expect(durch.mandant.nachrichten[0]).toMatchObject({ id: n.id, art: "nachweisLaeuftAb", personId: p.id, bezug: n.bezug });
    expect(Mi.nurVomServer(n)).toBe(false);
    const ma = R.eigenesZusammen({ nachrichten: [] }, { nachrichten: [n] }, p.id);
    expect(ma.nachrichten).toEqual([]);
    const fremd = R.eigenesZusammen({ nachrichten: [] }, { nachrichten: [{ ...n, id: "n-f", personId: "anderer" }] }, "dritter");
    expect(fremd.nachrichten).toEqual([]);
  });

  it("Liste Nachweise: Erinnern nur mit staff.edit, nie für die eigene Zeile und nicht für gültige Nachweise", () => {
    const q = lies("src/ansichten/nachweise.jsx");
    expect(q).toContain('darf(sitz, "staff.edit") && x.stand !== "gueltig" && !(sitz.person && x.person.id === sitz.person.id)');
    expect(q).toContain("akt.erinnereNachweis(x.person.id, x.qual.id)");
  });
});
