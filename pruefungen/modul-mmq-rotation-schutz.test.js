/* ==========================================================================
   M-MQ-1 UND LÖSCHSCHUTZ DER EINHEITEN BEI ROTATIONEN (Betreiberentscheidungen 2026-11-30)

   A  M-MQ-1: In der Matrix der Maschinenqualifikationen heißt ein fehlendes
      Feld `kompetenzNachweise` bei VOLLSTÄNDIGER Sicht (Planung, Leitung,
      Betriebsrat — der Server gibt ihnen die Nachweise jeder Person ungekürzt)
      „keine Nachweise“ (fehlt). Bei eingeschränkter Sicht (Beschäftigte,
      Schichtverantwortung, Kundenrolle, Unbekanntes) bleibt es „nicht
      bewertbar“. Keine unbelegte Qualifikationsbewertung, keine zusätzlichen
      Personendaten vom Server.
   B  Löschschutz: Eine Einheit, auf die noch Rotationseinträge verweisen,
      lässt sich nicht entfernen (Server, rotationEinheitenSchutz in
      zusammenfuehren; Grund ohne Person). Ohne Rotationsdaten unverändert.
      Der Ausnahmeweg (Art. 17) des Moduls bleibt unverändert.
   ========================================================================== */
import { describe, it, expect } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import {
  NACHWEISE_VOLLSTAENDIG_ROLLEN, nachweiseVollstaendigFuer, mitVollstaendigenNachweisen, qualifikationsMatrix,
} from "../server/lib/modul-maschinenqual.mjs";
import { rotationEinheitenSchutz, rotationVerweise } from "../server/lib/modul-rotation.mjs";
import { kompetenzStand } from "../server/lib/regelwerk.mjs";
import { bestandFuerRolle } from "../server/lib/rechte.mjs";
import { MODUL_OBERFLAECHEN } from "../src/module/index.js";
import { modulKontext } from "../src/module/zugriff.js";
import { branchenbestand, schreibeAls, SITZUNGEN, vorlaeufigListe, schalterAn } from "./hilfen/branchenbetrieb.mjs";

const MO = "2026-11-02";
const LAEUFT = { wochentage: [true, true, true, true, true, false, false] };
const PRESSE = { id: "bm1", art: "anlage", name: "Presse 1", personId: null, mindestBesetzung: { F: 1 }, laufzeit: LAEUFT };
const K_PRESSE = { id: "k1", name: "Bedienung Presse 1", art: "geraet", betriebsmittelId: "bm1", wiederholungMonate: 12, pflichtFuer: [], zugedacht: [] };

/** Betrieb mit zwei Einheiten; „x1“ ist eine Person der Einheit e2 ohne Feld kompetenzNachweise, „a1“ und „y1“ haben einen gültigen Nachweis. */
function industrie() {
  const g = branchenbestand({ pakete: ["industrie"], branchenmodule: schalterAn("anlagen", "maschinenqual") });
  const m = g.mandanten[0];
  m.einheiten = [{ id: "e1", versatzTage: 0 }, { id: "e2", versatzTage: 0 }];
  m.betriebsmittel = [PRESSE];
  m.kompetenzen = [K_PRESSE];
  for (const p of m.personen) p.kompetenzNachweise = p.id === "a1" ? [{ kompetenzId: "k1", ab: "2026-06-01" }] : [];
  m.personen.push({ id: "x1", vorname: "Xaver", nachname: "Ohnefeld", rolle: "mitarbeiter", bereich: "e2", status: "aktiv",
    zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e2" }] });
  /* „y1“: Einheit e2, mit Nachweisen — außerhalb des Bereichs der Schichtverantwortung (e1), die sie deshalb nicht bekommt. */
  m.personen.push({ id: "y1", vorname: "Yvonne", nachname: "Anderswo", rolle: "mitarbeiter", bereich: "e2", status: "aktiv",
    zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e2" }], kompetenzNachweise: [{ kompetenzId: "k1", ab: "2026-06-01" }] });
  return g;
}

/** Die Matrix, wie kern.jsx sie für die Sitzung einhängt (Eintrag aus MODUL_OBERFLAECHEN, Basiskontext modulKontext). */
function matrixHtml(m, sitz) {
  const eintrag = MODUL_OBERFLAECHEN.find((x) => x.modul === "maschinenqual");
  return renderToStaticMarkup(eintrag.ansicht({ m, heute: MO, ...modulKontext({ sitz: { ...sitz, mandant: m } }) }));
}
/** Zelle der Person in der gerenderten Tabelle (Zeilenkopf = Name). */
const zelle = (html, name) => {
  /* Nur bis zum Zeilenende: Seit der Maske (M-UI-4) steht unter der Tabelle weiterer Text derselben Oberfläche. */
  const z = html.split("<tr>").map((r) => r.split("</tr>")[0]).find((r) => r.includes(`>${name}</th>`));
  return z ? z.replace(/<[^>]+>/g, "|").split("|").filter(Boolean).slice(1).join(" ") : null;
};

describe("A  M-MQ-1: fehlende Nachweise bei vollständiger Sicht", () => {
  it("die Liste der vollständigen Sicht stimmt mit dem, was der Server je Rolle ausliefert", () => {
    const g = industrie();
    const gespeichert = new Map(g.mandanten[0].personen.map((p) => [p.id, p]));
    for (const [kurz, sitzung] of Object.entries(SITZUNGEN)) {
      const s = bestandFuerRolle(g, sitzung);
      const personen = s && s.mandanten && s.mandanten[0] ? s.mandanten[0].personen || [] : [];
      const fremdMitFeld = [...gespeichert.values()].filter((p) => p.id !== sitzung.person && Array.isArray(p.kompetenzNachweise));
      /* vollständig: jede fremde Person mit Feld kommt mit genau ihren Nachweisen an */
      const voll = fremdMitFeld.every((p) => {
        const q = personen.find((x) => x.id === p.id);
        return !!q && JSON.stringify(q.kompetenzNachweise) === JSON.stringify(p.kompetenzNachweise);
      });
      /* Kundenrolle: Der Server liefert ihr vollständig (betriebSichtVoll), die Moduloberflächen geben der abgelösten Rolle aber
         keinen Zugriff (zugriff.js, fail-closed) — sie bleibt bewusst außen vor (vorsichtig: „nicht bewertbar“ statt „fehlt“). */
      if (kurz === "KD") { expect(voll, kurz).toBe(true); expect(nachweiseVollstaendigFuer(sitzung.rolle), kurz).toBe(false); continue; }
      expect(nachweiseVollstaendigFuer(sitzung.rolle), kurz).toBe(voll);
      /* der Server liefert für die Person ohne Feld nichts dazu — auch keine leere Liste */
      const x = personen.find((p) => p.id === "x1");
      if (x) expect(Object.prototype.hasOwnProperty.call(x, "kompetenzNachweise"), kurz).toBe(false);
    }
    expect([...NACHWEISE_VOLLSTAENDIG_ROLLEN].sort()).toEqual(["betriebsrat", "leitung", "planer"]);
    for (const r of ["kunde", "subplaner", "mitarbeiter", "betreiber", "", null, undefined, 1]) expect(nachweiseVollstaendigFuer(r), String(r)).toBe(false);
  });

  it("Leitung und Planung: Person ohne Feld steht als „fehlt“, nicht „nicht bewertbar“; gültiger Nachweis bleibt „gültig“", () => {
    const g = industrie();
    for (const kurz of ["LT", "PL"]) {
      const sitzung = SITZUNGEN[kurz];
      const m = bestandFuerRolle(g, sitzung).mandanten[0];
      const html = matrixHtml(m, { zugangRolle: sitzung.rolle, rolle: "kunde", person: { id: sitzung.person, bereich: "ALLE" } });
      expect(zelle(html, "Xaver Ohnefeld"), kurz).toBe("fehlt");
      expect(zelle(html, "V Na1"), kurz).toMatch(/^gültig/);
      expect(html, kurz).not.toContain("nicht bewertbar");
    }
  });

  it("eingeschränkte Sicht (Beschäftigte, Schichtverantwortung, Kundenrolle): fremde Person ohne ausgelieferte Nachweise bleibt „nicht bewertbar“", () => {
    const g = industrie();
    for (const kurz of ["MA", "SV", "KD"]) {
      const sitzung = SITZUNGEN[kurz];
      const s = bestandFuerRolle(g, sitzung);
      const m = s.mandanten[0];
      const html = matrixHtml(m, { zugangRolle: sitzung.rolle, rolle: "kunde", person: { id: sitzung.person, bereich: "e1" } });
      const x = zelle(html, "Xaver Ohnefeld");
      if (x !== null) expect(x, kurz).toBe("nicht bewertbar");
      if (kurz === "MA") expect(zelle(html, "V Nl1"), kurz).toBe("nicht bewertbar");   // fremde Person: Feld nicht ausgeliefert
      /* „fehlt“ nur, wo das Feld ausgeliefert ist (etwa Bereich der Schichtverantwortung mit leerer Liste) — nie für eine
         Person, deren Nachweise die Rolle nicht bekommt. */
      for (const p of m.personen.filter((q) => !Array.isArray(q.kompetenzNachweise)))
        expect(zelle(html, `${p.vorname} ${p.nachname}`), `${kurz} ${p.id}`).toBe("nicht bewertbar");
      expect(m.personen.filter((q) => !Array.isArray(q.kompetenzNachweise)).length, kurz).toBeGreaterThan(0);
    }
  });

  it("die Normalisierung: nur bei true, nur fehlendes Feld, nur die leere Liste — sonst unverändert", () => {
    const m = { personen: [{ id: "x", vorname: "V" }, { id: "y", kompetenzNachweise: "kaputt" }, { id: "z", kompetenzNachweise: [{ kompetenzId: "k1" }] }] };
    expect(mitVollstaendigenNachweisen(m, false)).toBe(m);
    expect(mitVollstaendigenNachweisen(m, "ja")).toBe(m);
    expect(mitVollstaendigenNachweisen(null, true)).toBe(null);
    const v = mitVollstaendigenNachweisen(m, true);
    expect(v.personen[0]).toEqual({ id: "x", vorname: "V", kompetenzNachweise: [] });
    expect(v.personen[1]).toBe(m.personen[1]);                // unlesbar bleibt unbekannt
    expect(v.personen[2]).toBe(m.personen[2]);
    expect(m.personen[0].kompetenzNachweise).toBeUndefined();  // Eingabe unverändert
    const mx = qualifikationsMatrix({ ...industrie().mandanten[0], personen: v.personen.slice(0, 2).map((p) => ({ ...p, status: "aktiv" })) }, MO, kompetenzStand);
    expect(mx.zeilen.map((z) => z.zellen.bm1.stand)).toEqual(["fehlt", "unbekannt"]);
  });
});

/* ======================================================================== */
const ROT = (id, einheitId, extra = {}) => ({ id, personId: "a1", art: "einsatz", einheitId, von: "2026-11-02", bis: "2026-11-10", ...extra });
const K = (liste) => Object.fromEntries(liste.map((e) => [`${e.id}|${e.von}`, e]));

/** Klinikbetrieb mit drei Einheiten; Rotationseinträge nach Wahl. `an`: Modul im Betrieb eingeschaltet. */
function klinik({ rot = [], an = false } = {}) {
  const g = branchenbestand({ pakete: ["klinik"], branchenmodule: an ? schalterAn("rotation") : {} });
  const m = g.mandanten[0];
  m.einheiten = [{ id: "e1", name: "Chirurgie", versatzTage: 0 }, { id: "e2", name: "Innere", versatzTage: 0 }, { id: "e3", name: "Notaufnahme", versatzTage: 0 }];
  if (rot.length) m.rotationen = K(rot);
  return g;
}
const ohneEinheit = (id) => (m) => { m.einheiten = m.einheiten.filter((e) => e.id !== id); };

describe("B  Löschschutz: Einheit mit Rotationsverweisen", () => {
  it("Leitung entfernt eine Einheit, auf die Rotationen verweisen: abgewiesen, Grund ohne Person, nichts gespeichert", () => {
    for (const art of [ROT("r1", "e2"), ROT("z1", "e2", { art: "zugehoerigkeit", bis: null }), ROT("ziel1", "e2", { art: "ziel", bis: undefined, pflicht: true })]) {
      for (const an of [false, true]) {
        const g = klinik({ rot: [art, ROT("r2", "e3", { von: "2026-12-01", bis: "2026-12-05" })], an });
        const r = schreibeAls(g, "LT", ohneEinheit("e2"), an ? { liste: vorlaeufigListe("rotation") } : {});
        expect(r.verweigert, `${art.art} an=${an}`).toMatch(/^Einheit Innere: Es verweisen noch ein Rotationseintrag darauf — erst die Rotationen lösen\.$/);
        expect(r.verweigert).not.toMatch(/a1|Na1|V /);
        expect(g.mandanten[0].einheiten.map((e) => e.id)).toEqual(["e1", "e2", "e3"]);
      }
    }
  });

  it("mehrere Einträge: Zahl im Grund; Planung ebenso abgewiesen", () => {
    const g = klinik({ rot: [ROT("r1", "e2"), ROT("r2", "e2", { von: "2026-12-01", bis: "2026-12-05" })] });
    expect(schreibeAls(g, "LT", ohneEinheit("e2")).verweigert).toMatch(/2 Rotationseinträge/);
    expect(schreibeAls(g, "PL", ohneEinheit("e2")).verweigert).toMatch(/2 Rotationseinträge/);
  });

  it("ohne Rotationsdaten oder ohne Verweis auf diese Einheit: Löschen bleibt möglich (unverändertes Verhalten)", () => {
    const leer = schreibeAls(klinik(), "LT", ohneEinheit("e2"));
    expect(leer.verweigert).toBeUndefined();
    expect(leer.mandanten[0].einheiten.map((e) => e.id)).toEqual(["e1", "e3"]);
    const andere = schreibeAls(klinik({ rot: [ROT("r1", "e3")] }), "LT", ohneEinheit("e2"));
    expect(andere.verweigert).toBeUndefined();
    expect(andere.mandanten[0].einheiten.map((e) => e.id)).toEqual(["e1", "e3"]);
  });

  it("wirkendes Modul: Rotationen im selben Speichern gelöst, dann darf die Einheit weg; Umbenennen sperrt nie", () => {
    const g = klinik({ rot: [ROT("r1", "e2"), ROT("r2", "e3", { von: "2026-12-01", bis: "2026-12-05" })], an: true });
    const liste = vorlaeufigListe("rotation");
    const r = schreibeAls(g, "LT", (m) => { ohneEinheit("e2")(m); delete m.rotationen["r1|2026-11-02"]; }, { liste });
    expect(r.verweigert).toBeUndefined();
    expect(Object.keys(r.mandanten[0].rotationen)).toEqual(["r2|2026-12-01"]);
    const umbenannt = schreibeAls(g, "LT", (m) => { m.einheiten[1] = { ...m.einheiten[1], name: "Innere Medizin" }; }, { liste });
    expect(umbenannt.verweigert).toBeUndefined();
  });

  it("Altbestand: Verweise auf eine längst entfernte Einheit sperren das Speichern nicht", () => {
    const g = klinik({ rot: [ROT("r1", "e9")] });
    const r = schreibeAls(g, "LT", (m) => { m.einheiten[0] = { ...m.einheiten[0], name: "Chirurgie 2" }; });
    expect(r.verweigert).toBeUndefined();
  });

  it("Funktion: nur bei mitgeschickten Einheiten; Rotationen aus der Übermittlung, sonst gespeichert; Zählung ohne Person", () => {
    const alt = { einheiten: [{ id: "e1" }, { id: "e2", name: "Innere" }], rotationen: K([ROT("r1", "e2")]) };
    expect(rotationEinheitenSchutz({ name: "nur Name" }, alt)).toEqual({});
    expect(rotationEinheitenSchutz({ einheiten: [{ id: "e1" }] }, alt).grund).toMatch(/Innere/);
    expect(rotationEinheitenSchutz({ einheiten: [{ id: "e1" }], rotationen: {} }, alt)).toEqual({});
    expect(rotationEinheitenSchutz({ einheiten: [{ id: "e1" }, { id: "e2" }] }, alt)).toEqual({});
    expect(rotationEinheitenSchutz({ einheiten: [{ id: "e1" }] }, { ...alt, rotationen: undefined })).toEqual({});
    expect(rotationEinheitenSchutz(null, alt)).toEqual({});
    expect(rotationVerweise(alt.rotationen, "e2")).toBe(1);
    expect(rotationVerweise(alt.rotationen, "e1")).toBe(0);
    expect(rotationVerweise(undefined, "e1")).toBe(0);
  });
});
