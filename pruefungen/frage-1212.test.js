/* Vier Fehler der Rückfrage „Eingaben verwerfen?“, je ein Fall. Ohne DOM: die Regel der Personalakte als Funktion, die
   übrigen Verdrahtungen im Quelltext. */
import { describe, it, expect } from "vitest";
import { readFileSync, readdirSync } from "node:fs";
import { akteEntwurfOffen } from "../src/ansichten/personalakte.jsx";

const ORDNER = new URL("../src/ansichten/", import.meta.url);
const SRC = (name) => readFileSync(new URL(name, ORDNER), "utf8").replace(/\r\n/g, "\n");

describe("Rückfrage „Eingaben verwerfen?“: nur bei Ungespeichertem, und Verwerfen verwirft", () => {
  it("Notizen: nach „Hinzufügen“ ist das Feld leer und es wird nicht gefragt", () => {
    const q = SRC("notizen.jsx");
    expect(q).toContain("erledigt={!text.trim()}");
    expect(q).toContain('akt.neueNotiz(schluessel, text, einheitId); setText("");');
  });

  it("Personalakte: Abwesenheit, Versetzung und Eintritt gelten erst als Entwurf, solange sie nicht im Bestand stehen", () => {
    const d0 = "2026-12-12";
    const p = { id: "p1", eintritt: null, zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "a" }] };
    const m = { abwesenheiten: [] };
    const leer = { form: { art: "urlaub", von: d0, bis: d0 }, vers: { einheitId: "", ab: d0 }, eintrittRoh: "" };
    const offen = (teil, mm = m, pp = p) => akteEntwurfOffen(mm, pp, { ...leer, ...teil }, d0);
    expect(offen({})).toBe(false);

    const form = { art: "schulung", von: "2027-01-04", bis: "2027-01-08" };
    expect(offen({ form })).toBe(true);
    expect(offen({ form }, { abwesenheiten: [{ personId: "p2", ...form }] })).toBe(true);
    expect(offen({ form }, { abwesenheiten: [{ personId: "p1", ...form }] })).toBe(false);

    const vers = { einheitId: "b", ab: d0 };
    expect(offen({ vers })).toBe(true);
    expect(offen({ vers }, m, { ...p, zugehoerigkeit: [...p.zugehoerigkeit, { ab: d0, einheitId: "b" }] })).toBe(false);

    expect(offen({ eintrittRoh: "2027-02-01" })).toBe(true);
    expect(offen({ eintrittRoh: "2027-02-01" }, m, { ...p, eintritt: "2027-02-01" })).toBe(false);
    /* Ein gespeicherter Bereich verdeckt den Entwurf in einem anderen nicht. */
    expect(offen({ form, vers }, { abwesenheiten: [{ personId: "p1", ...form }] })).toBe(true);

    expect(SRC("personalakte.jsx")).toContain("erledigt={!akteEntwurfOffen(m, p, { form, vers, eintrittRoh, einw, wochenstundenEntwurf }, d0) && !urlaubOffen && !fristenOffen && !stammOffen && !verfOffen}");
  });

  it("Dateiimport: nach abgeschlossenem Import wird nicht gefragt", () => {
    expect(SRC("import-datei.jsx")).toContain('erledigt={z.schritt === "fertig"}');
  });

  it("Blätter, deren Formular außerhalb liegt: „Verwerfen“ setzt es zurück und schließt", () => {
    const BLAETTER = {
      "personal.jsx": "onVerwerfen={() => { leeren(); setNeu(false); setNeuFehler(null); }}",
      "einarbeitung.jsx": "onVerwerfen={() => { leeren(); setNeu(false); }}",
      "betriebsmittel.jsx": "onVerwerfen={() => { leeren(); setNeu(false); }}",
      "schwarzesbrett.jsx": "onVerwerfen={() => { leeren(); setNeu(false); }}",
      "tauschboerse.jsx": "onVerwerfen={() => { leeren(); setFehler(null); setNeu(false); }}",
      "selbstplanung.jsx": "onVerwerfen={() => { leereMonat(); leereTage(); setNeu(false); }}",
    };
    for (const [datei, verdrahtung] of Object.entries(BLAETTER)) {
      expect(SRC(datei), datei).toContain(verdrahtung);
      expect(SRC(datei), datei).toContain("useEntwurf(");
    }
    /* Neue Blätter, die eingehängt bleiben (open={…}), brauchen dieselbe Entscheidung. */
    const eingehaengt = readdirSync(ORDNER).filter((f) => f.endsWith(".jsx") && /<Sheet open=\{/.test(SRC(f))).sort();
    expect(eingehaengt).toEqual([...Object.keys(BLAETTER).filter((f) => f !== "selbstplanung.jsx"),
      "dienstarten.jsx",        // „oeffnen“ füllt das Formular bei jedem Öffnen neu
      "meineschichten.jsx",     // eigenes onVerwerfen bzw. Zustand endet beim Schließen
      "sicherungenverwalten.jsx"].sort());   // keine Eingabefelder
  });
});
