/* Nur bewerben, was nachgewiesen ist (Koordinator 03.12.2026 zu W8, TARIFZUORDNUNG-VORSCHLAG Regel 6): Kalender-Feed
   (P20, Blocker WP-24b) und Mobile Ansicht (D11, Blocker WP-21) bleiben Basis zugeordnet, tragen aber „– in Vorbereitung“
   — in App, Rechner und der Website-Ableitung. Die Tabelle in server/lib/leistungen.mjs folgt funktionen.json. */
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { LEISTUNG_FUNKTION, WERBEFAEHIG, IN_VORBEREITUNG, leistungsZeile, leistungWerbefaehig, leistungFuerWebsite, tarifLeistungen }
  from "../server/lib/leistungen.mjs";
import { STUFEN, stufenFuer, leistungenAnzeige } from "../src/stufen.js";
import { ALTE_PREISVERSION, websitePreise } from "../server/lib/preise.mjs";

const FUNKTIONEN = JSON.parse(readFileSync(new URL("../docs/kennzahlen/funktionen.json", import.meta.url), "utf8")).funktionen;
const werbefaehigLaut = (nr) => {
  const f = FUNKTIONEN.find((x) => x.nr === nr);
  return Boolean(f) && f.entwickelt === "ja" && f.live === "ja" && !String(f.blocker || "").trim();
};
const UNBELEGT = ["Kalender-Feed und Weckzeiten", "Mobile Ansicht"];

describe("Leistungen: Werbefähigkeit aus funktionen.json", () => {
  it("die feste Tabelle stimmt mit docs/kennzahlen/funktionen.json überein (entwickelt, live, kein Blocker)", () => {
    for (const nr of Object.values(LEISTUNG_FUNKTION)) {
      expect(FUNKTIONEN.some((x) => x.nr === nr), `${nr} in funktionen.json`).toBe(true);
      expect(WERBEFAEHIG[nr], `${nr}: Tabelle = funktionen.json`).toBe(werbefaehigLaut(nr));
    }
    expect(Object.keys(WERBEFAEHIG).sort()).toEqual(Object.values(LEISTUNG_FUNKTION).sort());
  });

  it("Stand 03.12.: Kalender-Feed und Mobile Ansicht sind nicht werbefähig", () => {
    for (const t of UNBELEGT) expect(leistungWerbefaehig(t), t).toBe(false);
    expect(leistungWerbefaehig("Dienstplanung mit Rotationsmodellen")).toBe(true);
  });

  it("Kennzeichnung: „– in Vorbereitung“, nie doppelt; nach Aufhebung des Blockers ohne Zusatz", () => {
    expect(leistungsZeile("Mobile Ansicht")).toBe("Mobile Ansicht – in Vorbereitung");
    expect(leistungsZeile("Mobile Ansicht – in Vorbereitung")).toBe("Mobile Ansicht – in Vorbereitung");
    expect(leistungsZeile("Mobile Ansicht", { P20: false, D11: true })).toBe("Mobile Ansicht");
    expect(leistungsZeile("Anträge und Tauschbörse")).toBe("Anträge und Tauschbörse");
  });
});

describe("Leistungen: App und Rechner", () => {
  const alleZeilen = (stufen) => stufen.flatMap((s) => s.leistungen);

  it("Basis bewirbt Kalender-Feed und Mobile Ansicht nur gekennzeichnet — aktuelle und alte Version", () => {
    for (const stufen of [STUFEN, stufenFuer(ALTE_PREISVERSION)]) {
      const basis = stufen.find((s) => s.id === "basis").leistungen;
      for (const t of UNBELEGT) {
        expect(basis).toContain(t + IN_VORBEREITUNG);
        expect(basis).not.toContain(t);
      }
      for (const z of alleZeilen(stufen))
        if (/Kalender-Feed|Mobile Ansicht/.test(z)) expect(z.endsWith(IN_VORBEREITUNG), z).toBe(true);
    }
  });

  it("keine Zusagen vor der Markteinführung (CP-717-C2, wie pruefungen/website-quelle.test.js): kein Rückruf, keine Export-Zusage", () => {
    const zeilen = [...alleZeilen(STUFEN), ...alleZeilen(stufenFuer(ALTE_PREISVERSION)),
      ...Object.values(websitePreise().leistungen).flat().map((z) => z.text)];
    for (const z of zeilen) expect(z, z).not.toMatch(/[Bb]evorzugte[rn]?\s+Rückruf|[Dd]atenmitnahme\s+jederzeit|[Vv]ollständige[rn]?\s+Export/);
    expect(alleZeilen(STUFEN)).toContain("Export in offenen Formaten");
    expect(alleZeilen(STUFEN)).toContain("Supportleistungen nach Vereinbarung");
  });

  it("die Anzeige kennzeichnet auch eine gespeicherte ältere Tarifkopie (db.tarife)", () => {
    const kopie = ["Dienstplanung mit Rotationsmodellen", "Kalender-Feed und Weckzeiten", "Mobile Ansicht"];
    expect(leistungenAnzeige(kopie)).toEqual(["Dienstplanung mit Rotationsmodellen",
      "Kalender-Feed und Weckzeiten – in Vorbereitung", "Mobile Ansicht – in Vorbereitung"]);
  });

  it("übrige Zeilen bleiben (Arbeitszeit- und Ruhezeitgrundprüfung, AVV ab Basis; Enterprise ein Paket)", () => {
    const basis = tarifLeistungen("basis", 0, false);
    expect(basis).toContain("Arbeitszeit- und Ruhezeitgrundprüfung");
    expect(basis).toContain("Auftragsverarbeitungsvertrag nach Art. 28 DSGVO");
    expect(tarifLeistungen("enterprise", 1, false)).toContain("Ein Branchenpaket nach Wahl inklusive – sobald buchbar");
    expect(tarifLeistungen("enterprise", 1, true)).toContain("Ein Branchenpaket nach Wahl inklusive");
    expect(tarifLeistungen("unbekannt", 1, true)).toEqual([]);
  });
});

describe("Leistungen: Ableitung für die Website", () => {
  it("je Tarif { text, inVorbereitung }; Kalender-Feed und Mobile Ansicht gekennzeichnet, Text ohne Zusatz", () => {
    const w = websitePreise();
    expect(Object.keys(w.leistungen).sort()).toEqual(["basis", "corporate", "enterprise", "pro"]);
    for (const t of UNBELEGT) expect(w.leistungen.basis).toContainEqual({ text: t, inVorbereitung: true });
    expect(w.leistungen.basis).toContainEqual({ text: "Dienstplanung mit Rotationsmodellen", inVorbereitung: false });
    for (const z of Object.values(w.leistungen).flat()) expect(z.text.endsWith(IN_VORBEREITUNG), z.text).toBe(false);
    expect(leistungFuerWebsite("Mobile Ansicht – in Vorbereitung")).toEqual({ text: "Mobile Ansicht", inVorbereitung: true });
  });

  it("die Paketzeile folgt dem Paketzustand (erst ab Zustand 5 „inklusive“)", () => {
    const zeile = (w) => w.leistungen.enterprise[1].text;
    expect(zeile(websitePreise())).toBe("Zwei Branchenpakete nach Wahl inklusive");
    expect(zeile(websitePreise({}, () => 3))).toBe("Zwei Branchenpakete nach Wahl inklusive – sobald buchbar");
    expect(zeile(websitePreise({}, (id) => (id === "pflege" ? 5 : 3)))).toBe("Zwei Branchenpakete nach Wahl inklusive");
    expect(zeile(websitePreise({}, () => 4))).toBe("Zwei Branchenpakete nach Wahl inklusive – sobald buchbar");
  });
});
