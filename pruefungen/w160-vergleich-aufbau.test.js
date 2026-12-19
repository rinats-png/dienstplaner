/* ==========================================================================
   W160 Laufaufbau des Oberflächenvergleichs (pruefungen/vergleich.mjs): Die Vorbereitung soll keine eigenen
   Unterschiede zur Basis erzeugen.
   - Planwechsel des Seeds über den erlaubten Weg: Ein Wechsel, den der Server sperrt (WP-11 B2, REGEL_SPERRE),
     wird durch den nächsten zulässigen ersetzt. Anzahl und Art der Wechsel bleiben gleich (3 geändert,
     2 gestrichen, 2 hinzugefügt). Ohne Ausnahme bleibt der Seed genau wie bisher (Bildersatz).
   - Paket „pflege“ über den erlaubten Weg gebucht: Zustand 3 ist nur im Pilotbetrieb zubuchbar (G9,
     paketstand.mjs). Die Serverregel behält das Paket.
   - Laufabhängige Kennungen (Raumname, gekürzte Kontokennung) werden maskiert wie Zeitstempel.
   ========================================================================== */
import { describe, it, expect, vi, beforeAll, afterAll } from "vitest";
import { beispieleSaeen, paketeSaeen } from "./testdaten.mjs";
import { demobestand } from "../src/lib/fachlogik.js";
import { paketfelderGeprueft, paketeNachServerregel, pilotAktiv } from "../server/lib/paketstand.mjs";
import { kannMerkmal } from "../server/lib/paketliste.mjs";
import { maskieren, MASKEN } from "./vergleich-quelltext.mjs";

const FEST = new Date("2026-09-29T07:00:00Z");
beforeAll(() => { vi.useFakeTimers({ toFake: ["Date"] }); vi.setSystemTime(FEST); });
afterAll(() => { vi.useRealTimers(); });

/* Der Demo-Bestand vergibt zufällige Kennungen: einmal erzeugen, je Fall kopieren. */
let vorlage = null;
const betrieb = () => JSON.parse(JSON.stringify(vorlage || (vorlage = demobestand().mandanten[0])));
const wechsel = (vorher, nachher) => Object.keys({ ...vorher, ...nachher })
  .filter((k) => k.split("|")[1].startsWith("2026-09") && vorher[k] !== nachher[k]).sort();
const arten = (vorher, nachher, ks) => ({
  geaendert: ks.filter((k) => vorher[k] && vorher[k] !== "-" && nachher[k] && nachher[k] !== "-").length,
  gestrichen: ks.filter((k) => vorher[k] && vorher[k] !== "-" && nachher[k] === "-").length,
  dazu: ks.filter((k) => !(k in vorher) && nachher[k] && nachher[k] !== "-").length,
});

describe("W160 Laufaufbau: Planwechsel des Seeds", () => {
  it("ohne Ausnahme dieselben Wechsel wie bisher (Aufruf ohne zweites Argument)", () => {
    const a = betrieb(); const b = betrieb();
    const vorher = { ...a.abweichungen };
    beispieleSaeen(a);
    beispieleSaeen(b, { auslassen: [] });
    expect(b.abweichungen).toEqual(a.abweichungen);
    expect(arten(vorher, a.abweichungen, wechsel(vorher, a.abweichungen))).toEqual({ geaendert: 3, gestrichen: 2, dazu: 2 });
  });

  it("ein gesperrter Wechsel wird durch den nächsten ersetzt, Anzahl und Art bleiben", () => {
    const a = betrieb(); const vorher = { ...a.abweichungen };
    beispieleSaeen(a);
    const erst = wechsel(vorher, a.abweichungen);
    const gesperrt = erst.find((k) => vorher[k] && a.abweichungen[k] !== "-");
    const b = betrieb();
    beispieleSaeen(b, { auslassen: [gesperrt] });
    const neu = wechsel(vorher, b.abweichungen);
    expect(neu).not.toContain(gesperrt);
    expect(b.abweichungen[gesperrt]).toBe(vorher[gesperrt]);
    expect(arten(vorher, b.abweichungen, neu)).toEqual({ geaendert: 3, gestrichen: 2, dazu: 2 });
    /* Das Planstand-Abbild bleibt der Stand vor den Wechseln. */
    expect(b.planstaende["2026-09"][gesperrt]).toBe(vorher[gesperrt]);
  });
});

describe("W160 Laufaufbau: Paket „pflege“", () => {
  it("bleibt nach der Serverregel gebucht (Pilot), Übergabe ist nutzbar", () => {
    const alt = betrieb();
    expect(alt.pakete || []).not.toContain("pflege");
    const neu = JSON.parse(JSON.stringify(alt));
    paketeSaeen(neu);
    const geprueft = paketfelderGeprueft(neu, alt, "2026-09-29");
    expect(geprueft.pakete).toContain("pflege");
    expect(pilotAktiv(geprueft)).toBe(true);
    expect(kannMerkmal(geprueft, "uebergabe")).toBe(true);
  });
  it("Mutant: ohne Pilot verwirft die Serverregel jedes nicht-Z5-Paket (Gegenprobe {} für sicherheit und pflege)", () => {
    const alt = betrieb();
    const altOhneSicherheit = { ...alt, pakete: (alt.pakete || []).filter((p) => p !== "sicherheit") };
    const mitSicherheit = { ...JSON.parse(JSON.stringify(altOhneSicherheit)), pakete: [...altOhneSicherheit.pakete, "sicherheit"] };
    /* Seit 2026-12-19 ist sicherheit Zustand 5 (ohne Pilot buchbar); mit leerer Freigabeliste {} wird es verworfen. */
    expect(paketfelderGeprueft(mitSicherheit, altOhneSicherheit, "2026-09-29").pakete).toContain("sicherheit");
    expect(paketeNachServerregel(altOhneSicherheit.pakete, mitSicherheit.pakete, false, undefined, {})).not.toContain("sicherheit");
    expect(paketeNachServerregel(alt.pakete || [], [...(alt.pakete || []), "pflege"], false, undefined, {})).not.toContain("pflege");
  });
});

describe("W160 Laufaufbau: laufabhängige Kennungen", () => {
  it("Raumname und gekürzte Kontokennung werden maskiert, Zeitstempel weiter", () => {
    const zaehler = {};
    expect(maskieren("4 Konten · Raum vergleich-mx9tvj73", zaehler)).toBe("4 Konten · Raum <RAUM>");
    expect(maskieren("Kennung 63c261c0 · Betrieb 0 · angelegt 29.09.", zaehler)).toBe("Kennung <KENNUNG> · Betrieb 0 · angelegt 29.09.");
    expect(maskieren("am 2026-09-29T07:00:00Z", zaehler)).toBe("am <ZEITSTEMPEL>");
    expect(Object.keys(zaehler).sort()).toEqual(["<KENNUNG>", "<RAUM>", "<ZEITSTEMPEL>"]);
  });
  it("nur diese Formen: Wörter und andere Kennungen bleiben", () => {
    expect(maskieren("Vergleichsbetrieb · Kennung fehlt · Raum Nord", {})).toBe("Vergleichsbetrieb · Kennung fehlt · Raum Nord");
    expect(MASKEN.length).toBe(4);   // W182: dazu <BERECHNET> (pruefungen/w182-vergleich-maske.test.js)
  });
});
