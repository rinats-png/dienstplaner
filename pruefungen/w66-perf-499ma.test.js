import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { pflegeVerteilung, pflegequalBefunde, istBetreuungsQualifikation } from "../server/lib/modul-pflegequal.mjs";
import { geteilterdienstBefunde } from "../server/lib/modul-geteilterdienst.mjs";
import { maschinenqualBefunde } from "../server/lib/modul-maschinenqual.mjs";
import { pruefeRegel } from "../server/lib/regelbaukasten.mjs";
import { kompetenzStand } from "../server/lib/regelwerk.mjs";
import { baueQaBestand } from "../werkzeug/qa-abnahme/seed-qa.mjs";

const WURZEL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

/* Referenz-Implementierung (identische Logik wie vor W66, nur für Differenzialparität). */
function refPflegeVerteilung(m, personenImDienst, { qualGueltig, heute }) {
  const niveaus = Array.isArray(m && m.pflegeNiveaus) ? m.pflegeNiveaus.filter((x) => x && typeof x === "object" && !Array.isArray(x)) : [];
  const rang = { fachkraft: 0, assistenz: 1, betreuung: 2, sonstige: 3 };
  const zaehl = new Map(niveaus.map((n) => [n.id, 0]));
  const quals = Array.isArray(m && m.qualifikationen) ? m.qualifikationen : [];
  const betreuungsQ = new Set(quals.filter(istBetreuungsQualifikation).map((q) => q.id));
  const fehl = (n, q) => n.gruppe !== "betreuung" && betreuungsQ.has(q);
  let ohne = 0;
  for (const p of Array.isArray(personenImDienst) ? personenImDienst : []) {
    const passend = niveaus
      .filter((n) => n.qualifikationen.some((q) => !fehl(n, q) && (p.qualifikationen || []).includes(q) && qualGueltig(m, p, q, heute)))
      .sort((a, b) => rang[a.gruppe] - rang[b.gruppe] || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
    if (passend.length) zaehl.set(passend[0].id, zaehl.get(passend[0].id) + 1);
    else ohne++;
  }
  const niveauListe = niveaus.map((n) => ({ id: n.id, name: n.name, gruppe: n.gruppe, versorgung: n.versorgung ?? null, anzahl: zaehl.get(n.id) }))
    .sort((a, b) => rang[a.gruppe] - rang[b.gruppe] || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  const summe = (g) => niveauListe.filter((n) => n.gruppe === g).reduce((s, n) => s + n.anzahl, 0);
  const normal = (s) => s.normalize("NFKC").toLowerCase().replace(/\s+/gu, " ").replace(/paragra(?:ph|f)(?:en)?\.?/g, "§").replace(/§(?:\s*§)+/g, "§").trim();
  const erkannt = (s) => typeof s === "string" && (/§\s*(?:43|87)\s*b(?![a-z0-9])/.test(normal(s))
    || /(?<![a-z0-9§])(?:43|87)\s*b(?:\s*abs\.?\s*\d+)?\s*sgb\s*xi(?![a-z0-9])/.test(normal(s))
    || /betreuungs(?:kr(?:a|ä|ae)ft|assist)|alltagsbegleit/.test(normal(s)));
  const flagGegenName = new Set(quals.filter((q) => q && typeof q === "object" && q.fachkraft === true && !istBetreuungsQualifikation(q)
    && (erkannt(q.grundlage) || erkannt(q.name))).map((q) => q.id));
  const qName = (id) => { const q = quals.find((x) => x && typeof x === "object" && x.id === id); return String((q && q.name) || id).slice(0, 40); };
  const hinweise = niveauListe.flatMap((nl) => {
    const n = niveaus.find((x) => x.id === nl.id);
    const liste = n && Array.isArray(n.qualifikationen) ? n.qualifikationen : [];
    const falsch = liste.filter((q) => fehl(n, q));
    const flag = liste.filter((q) => flagGegenName.has(q));
    return [
      ...(falsch.length ? [{ niveau: n.id, name: n.name, gruppe: n.gruppe, qualifikationen: falsch,
        text: `Niveau „${String(n.name).slice(0, 60)}“ enthält eine Betreuungsqualifikation (§ 43b SGB XI) außerhalb der Gruppe Betreuung. Sie zählt hier nicht und nie als Pflegekraft — bitte das Niveau berichtigen.` }] : []),
      ...(flag.length ? [{ niveau: n.id, name: n.name, gruppe: n.gruppe, art: "fachkraftflag", qualifikationen: flag,
        text: `Niveau „${String(n.name).slice(0, 60)}“: ${flag.map((q) => `„${qName(q)}“`).join(", ")} trägt das Fachkraft-Kennzeichen, Name oder Grundlage deuten aber auf eine Betreuungskraft (§ 43b SGB XI). Sie zählt als Fachkraft — bitte die Einordnung der Qualifikation prüfen.` }] : []),
    ];
  });
  return {
    niveaus: niveauListe,
    fachkraefte: summe("fachkraft"),
    pflegekraefte: summe("fachkraft") + summe("assistenz"),
    betreuung: summe("betreuung"),
    ohneNiveau: ohne,
    ...(hinweise.length ? { hinweise } : {}),
  };
}

describe("W66 Performance & Ergebnisparität (499 MA, 12 Module)", () => {
  it("liefert byte-identische Ergebnisse für pflegeVerteilung und pflegequalBefunde auf Grenz- & Fehlkonfigurationsfällen", () => {
    const m = {
      pakete: ["pflege"],
      einstellungen: {
        branchenmodule: {
          pflegequal: { an: true, parameter: { mindestFachkraefte: 2, mindestPflegekraefte: 3 } },
        },
      },
      qualifikationen: [
        { id: "q-fk", name: "Pflegefachkraft", fachkraft: true },
        { id: "q-as", name: "Pflegeassistenz", fachkraft: false },
        { id: "q-bt", name: "Betreuungskraft § 43b SGB XI", fachkraft: false },
        { id: "q-flag", name: "Pflegefachkraft Anleitung Betreuungskräfte", fachkraft: true },
        { id: "q-sonst", name: "Erste Hilfe", fachkraft: false },
      ],
      pflegeNiveaus: [
        /* absichtlich unsortiert + § 43b fälschlich in assistenz */
        { id: "pn-bt", name: "Betreuung", gruppe: "betreuung", qualifikationen: ["q-bt"] },
        { id: "pn-as", name: "AssistenzAlt", gruppe: "assistenz", qualifikationen: ["q-as", "q-bt"] },
        { id: "pn-fk", name: "Fachkraft", gruppe: "fachkraft", qualifikationen: ["q-fk", "q-flag"] },
        { id: "pn-so", name: "Sonstige", gruppe: "sonstige", qualifikationen: ["q-sonst"] },
      ],
    };
    const personen = [
      { id: "p1", qualifikationen: ["q-fk", "q-as"] },
      { id: "p2", qualifikationen: ["q-bt"] },
      { id: "p3", qualifikationen: ["q-flag"] },
      { id: "p4", qualifikationen: ["q-as", "q-sonst"] },
      { id: "p5", qualifikationen: ["q-sonst"] },
      { id: "p6", qualifikationen: [] },
      { id: "p1", qualifikationen: ["q-fk", "q-as"] }, // Dublette
    ];
    const qualGueltig = (_m, p, q) => !(p.id === "p4" && q === "q-as");
    const heute = "2026-12-20";

    const neuV = pflegeVerteilung(m, personen, { qualGueltig, heute });
    const altV = refPflegeVerteilung(m, personen, { qualGueltig, heute });
    expect(neuV).toEqual(altV);

    const neuB = pflegequalBefunde(m, { id: "F", name: "Früh" }, heute, { id: "p7", qualifikationen: ["q-fk"] }, personen, {
      auswerten: pruefeRegel,
      qualGueltig,
      heute,
    });
    const refFach = [];
    const refPfleg = [];
    const gesehen = new Set();
    for (const p of [...personen, { id: "p7", qualifikationen: ["q-fk"] }]) {
      if (gesehen.has(p.id)) continue;
      gesehen.add(p.id);
      const v = refPflegeVerteilung(m, [p], { qualGueltig, heute });
      if (v.fachkraefte > 0) refFach.push({ id: p.id });
      if (v.pflegekraefte > 0) refPfleg.push({ id: p.id });
    }
    expect(refFach).toHaveLength(3);
    expect(refPfleg).toHaveLength(3);
    expect(neuB).toEqual([]);

    const mKurz = structuredClone(m);
    mKurz.einstellungen.branchenmodule.pflegequal.parameter.mindestFachkraefte = 4;
    const kurzB = pflegequalBefunde(mKurz, { id: "F", name: "Früh" }, heute, { id: "p7", qualifikationen: ["q-fk"] }, personen, {
      auswerten: pruefeRegel,
      qualGueltig,
      heute,
    });
    expect(kurzB).toHaveLength(1);
    expect(kurzB[0].text).toContain("3 von 4 Fachkräften");
  });

  it("hält Laufzeitbudget für 499 MA × 1 Tag (< 500 ms) und prüft geteilterdienst-/maschinenqual-Ergebnisse", () => {
    const b = baueQaBestand({ stichtag: "2026-12-20" });
    const m = b.mandanten.find((x) => x.id === "qa-klinik-499");
    expect(m).toBeTruthy();
    expect(m.personen).toHaveLength(499);
    const da = m.dienstarten[0];
    const gd = m.dienstarten.find((x) => x.id === "GD");
    expect(gd).toBeTruthy();
    const d = "2026-12-20";
    const qualGueltig = (_m, p, qid) => (p.qualifikationen || []).includes(qid);

    const t0 = performance.now();
    for (let i = 0; i < m.personen.length; i += 1) {
      pflegequalBefunde(m, da, d, m.personen[i], m.personen, {
        auswerten: pruefeRegel,
        qualGueltig,
        heute: d,
      });
    }
    const dauerMs = performance.now() - t0;
    expect(dauerMs).toBeLessThan(500);

    const gdBef = geteilterdienstBefunde(m, gd, d, {
      person: m.personen[10],
      dienstAm: (_p, tag) => (tag === "2026-12-21" ? "F" : null),
      auswerten: pruefeRegel,
    });
    expect(gdBef.some((x) => x.regelId === "GETEILT-RUHE-01")).toBe(true);

    const mqBef = maschinenqualBefunde(m, d, da.id, m.personen.slice(0, 20), {
      auswerten: pruefeRegel,
      stand: kompetenzStand,
    });
    expect(Array.isArray(mqBef)).toBe(true);
  });

  it("Mandantenrechner platziert den Stufe-Regler außerhalb des schmalen 230px-Ring-Grids", () => {
    const quelle = readFileSync(path.join(WURZEL, "src", "ansichten", "mandantenrechner.jsx"), "utf8");
    expect(quelle).toContain('overflowX: "auto"');
    const stufePos = quelle.indexOf("<Lab style={{ marginBottom: 9 }}>Stufe</Lab>");
    const gridPos = quelle.indexOf("gridTemplateColumns:");
    expect(stufePos).toBeGreaterThan(0);
    expect(gridPos).toBeGreaterThan(stufePos);
  });
});
