/* RECHT-1: Zugesagt ist, dass Freitextgründe zu Abwesenheiten nach der Frist der Gründe entfernt werden
   (Datenschutzerklärung Abschnitt 8). Der Freitext eines Abwesenheitsantrags (anfragen[].text) wurde bei der
   Genehmigung in die Abwesenheit kopiert, blieb aber am Antrag selbst stehen. */
import { describe, it, expect } from "vitest";
import { raeumen, vorschau } from "../server/lib/aufbewahrung.mjs";
import { zusammenfuehren } from "../server/lib/rechte.mjs";

const HEUTE = "2026-08-14";
const antrag = (id, zusatz) => ({ id, personId: "p1", typ: "abwesenheit", art: "krank", status: "genehmigt",
  von: "2026-01-05", bis: "2026-01-12", text: "Bandscheibe", antwort: "", ...zusatz });

const betrieb = () => ({ id: "m1", personen: [{ id: "p1", vorname: "A", nachname: "B", rolle: "mitarbeiter" }],
  abwesenheiten: [],
  anfragen: [
    antrag("alt"),
    antrag("ohneTyp", { typ: undefined, status: "abgelehnt" }),
    antrag("jung", { von: "2026-08-03", bis: "2026-08-07" }),
    antrag("tausch", { typ: "tausch" }),
    antrag("leer", { text: "" }),
  ],
  aufbewahrung: { plandatenMonate: 24, stammdatenMonate: 6, gruendeMonate: 3 } });

const texte = (m) => Object.fromEntries(m.anfragen.map((a) => [a.id, a.text]));

describe("Freitext am Abwesenheitsantrag folgt der Frist der Gründe", () => {
  it("leert den Text abgelaufener Abwesenheitsanträge, der Antrag selbst bleibt", () => {
    const { mandant, bericht } = raeumen(betrieb(), HEUTE);
    expect(texte(mandant)).toEqual({ alt: "", ohneTyp: "", jung: "Bandscheibe", tausch: "Bandscheibe", leer: "" });
    expect(mandant.anfragen[0]).toMatchObject({ art: "krank", von: "2026-01-05", status: "genehmigt", grundGeloescht: HEUTE });
    expect(mandant.anfragen.map((a) => a.id)).toHaveLength(5);
    expect(bericht.gruende).toBe(2);
    expect(vorschau(mandant, HEUTE).gruende).toBe(0);
  });

  it("zählt in der Vorschau und lässt bei gesperrter Gründe-Regel alles stehen", () => {
    expect(vorschau(betrieb(), HEUTE).gruende).toBe(2);
    const { mandant } = raeumen(betrieb(), HEUTE, { gesperrt: new Set(["grund"]) });
    expect(texte(mandant).alt).toBe("Bandscheibe");
  });

  it("legt ohne Anträge kein Feld an", () => {
    const m = betrieb();
    delete m.anfragen;
    expect("anfragen" in raeumen(m, HEUTE).mandant).toBe(false);
  });

  it("der Löschlauf der Leitung über das Speichern behält die Leerung", () => {
    const g = { mandanten: [betrieb()] };
    const neu = { mandanten: [raeumen(betrieb(), HEUTE).mandant] };
    const e = zusammenfuehren(g, neu, { rolle: "leitung", betrieb: "m1", person: null }, { loeschlauf: true });
    expect(e.verweigert).toBeUndefined();
    expect(texte((e.bestand || e).mandanten[0]).alt).toBe("");
  });
});
