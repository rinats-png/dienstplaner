/* ==========================================================================
   W149: Vorschau des Löschlaufs der Leitung so ehrlich wie die Ausführung

   Befund W147 (Folge „loeschrolle"): Liegen an einem Stempel Standort-Ergebnisse jenseits der Frist der Gründe
   (gruendeMonate, Vorgabe 3 Monate), der Tag aber noch innerhalb der Plandatenfrist (mindestens 24 Monate), kündigt die
   Vorschau „… 1 Standort-Ergebnis entfernt" an. Die Bestätigung endet mit 403 STEMPEL_UNVERAENDERLICH, und nichts wird
   gelöscht. Ursache: stempelintegritaet.mjs, „Weggelassene Originalfelder" (Z. 306–313). Ein gespeichertes Feld, das
   dem Rumpf fehlt, ist ein Widerspruch. Die Ausnahme für verfallene Standortfelder (Z. 299, WP-20 A1) gilt nur für die
   umgekehrte Richtung, also für eine alte Kopie, die ein gelöschtes Feld noch trägt.

   W149 ändert nur die Vorschau (lib/loeschlauf.mjs), nicht die Ausführung:
   - Die Vorschau prüft den Rumpf, den die Bestätigung schicken würde, mit derselben Stempelprüfung.
   - Ist etwas gesperrt, sagt der Bericht „Nicht ausführbar … es wird nichts gelöscht". Er nennt das Gesperrte mit
     Grund (zahlen.gesperrt, warnung).
   - Die Kennung und der Weg der Bestätigung bleiben gleich: dieselbe Kennung, dasselbe 403, derselbe Bestand.
   Ob der Löschlauf solche Standort-Ergebnisse entfernen darf, ist eine offene Betreiberfrage
   (VARIANTE-C-ENTWURF.md, Frage 2).

   Eigenschaft über alle Fälle: Vorschau „ausführbar" ⇔ Bestätigung 200 mit Löschung.
   Aufruf: npx vitest run pruefungen/w149-loeschlauf-vorschau.test.js
   ========================================================================== */

import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

const WIRT = "127.0.0.1:3000";
let wurzel, laden, daten, B, G, L, sitzungAnlegen, tag, HEUTE;
let nr = 0;

const person = (id, rolle, einheit) => ({ id, vorname: "V", nachname: `N${id}`, rolle, bereich: einheit, status: "aktiv",
  geburtstag: "1980-01-01", qualifikationen: [], zugehoerigkeit: [{ ab: "2020-01-01", einheitId: einheit }], telefon: "0", email: `${id}@example.org` });
const ORT = { ortStart: "Haus", geprueftStart: true, innerhalbStart: true };

/** Fälle: Tag des Stempels relativ zu heute und wo die Standort-Ergebnisse stehen. */
const FAELLE = {
  /* Standort-Ergebnis verfallen (älter als 3 Monate), Stempel noch aufzubewahren: heute gesperrt. */
  standortVerfallen: { tage: -120, stempel: { start: "06:00", ende: "14:00", quelle: "app", ...ORT }, gesperrt: true },
  /* Dasselbe am zweiten Stempelpaar: ebenfalls gesperrt (die Ausnahme aus W56 gilt nur für eine Kopie, die verfallene
     Felder noch trägt, nicht für das Entfernen). */
  nurAbschnitt2: { tage: -120, stempel: { start: "06:00", ende: "10:00", quelle: "app",
    abschnitt2: { start: "11:00", ende: "14:00", quelle: "app", ...ORT } }, gesperrt: true },
  /* Ganzer Stempel jenseits der Plandatenfrist: wird gelöscht, ausführbar. */
  stempelAbgelaufen: { tage: -1000, stempel: { start: "06:00", ende: "14:00", quelle: "app", ...ORT }, gesperrt: false },
  /* Standort-Ergebnis noch in der Frist: nicht fällig, nur der alte Plan ist fällig. */
  standortFrisch: { tage: -20, stempel: { start: "06:00", ende: "14:00", quelle: "app", ...ORT }, gesperrt: false },
  /* W151 (Opus): Eine ausgeschiedene Person wird anonymisiert; ihr eingefrorenes Ist eines abgeschlossenen, exportierten
     Monats bleibt als Lohnunterlage, aber mit neuem Namen (nm). Das ändert das eingefrorene Ist eines abgeschlossenen
     Monats: Die Ausführung weist es ab (abschlussWiderspruch, 403 MONAT_ABGESCHLOSSEN) — die Vorschau muss das sagen. */
  freezeAnonym: { tage: -20, stempel: { start: "06:00", ende: "14:00", quelle: "app", ...ORT }, gesperrt: true,
    extra: (m) => {
      const mon = tag(-1000).slice(0, 7);
      m.personen.push({ ...person("a2", "mitarbeiter", "e1"), austritt: tag(-3000) });
      m.monatsabschluss = { [mon]: { abgeschlossen: true, am: `${tag(-990)}T08:00:00.000Z`, wer: "l1", lohnexportiert: true,
        verlauf: [{ id: "v1", art: "abschluss", am: `${tag(-990)}T08:00:00.000Z`, wer: "l1", grund: "" }] } };
      m.istEingefroren = { [`a2|${tag(-1000)}`]: { d: "F", std: 7.5, e: 1, nm: ["a2", "Na2", "V"] } };
    } },
};

function bestand(fall) {
  const plan = { [`a1|${tag(20)}`]: "F", [`a1|${tag(-1000)}`]: "F", [`a1|${tag(-900)}`]: "F" };
  const f = FAELLE[fall];
  const b = { version: 9, stand: 1, mandanten: [{ id: "m1", name: "Haus", branche: "pflege", bundesland: "BE", status: "aktiv",
    einheiten: [{ id: "e1", name: "WB 1", versatzTage: 0 }],
    dienstarten: [{ id: "F", name: "Früh", start: "06:00", ende: "14:00", pause: 30, mindest: { mo_do: 0, fr: 0, sa: 0, so: 0 } }],
    zyklus: ["-"], anker: "2026-01-05", zyklusLaenge: 1, gruppen: [], versatzTageVon: {},
    einstellungen: { ruhezeit: 11, maxFolge: 6 },
    personen: [person("a1", "mitarbeiter", "e1"), person("l1", "leitung", "ALLE")],
    abweichungen: plan, erfassung: {}, einstempeln: { [`a1|${tag(f.tage)}`]: f.stempel },
    wuensche: [], anfragen: [], nachrichten: [], abwesenheiten: [],
    aufbewahrung: {}, aenderungen: [], freigaben: {}, bestaetigungen: [], protokoll: [] }] };
  if (f.extra) f.extra(b.mandanten[0]);
  return b;
}

async function anfrage(pfad, { methode = "GET", rumpf, token } = {}) {
  nr += 1;
  const kopf = { host: WIRT, origin: `http://${WIRT}`, "x-forwarded-for": `10.149.${Math.floor(nr / 250) % 250}.${nr % 250}` };
  if (methode !== "GET") kopf["content-type"] = "application/json";
  if (token) kopf.authorization = `Bearer ${token}`;
  const a = await daten(new Request(`http://${WIRT}${pfad}`, { method: methode, headers: kopf,
    ...(methode === "GET" ? {} : { body: JSON.stringify(rumpf || {}) }) }), {});
  let d = {}; try { d = await a.json(); } catch { /* leer */ }
  return { status: a.status, ...d };
}
const loeschlauf = (token, rumpf) => anfrage("/api/loeschlauf", { methode: "POST", token, rumpf });

let raumNr = 0;
async function raumMit(fall) {
  const raum = `w149-${++raumNr}`;
  await B.bestandSchreiben(laden(), raum, G.personenAngleichen(G.uebergabenAngleichen(bestand(fall))), { durch: "Pruefung" });
  const token = (await sitzungAnlegen({ bestand: raum, name: "V Nl1", rolle: "leitung", person: "l1", betrieb: 0,
    mandantId: "m1", einheit: null }, 2 * 3600 * 1000)).token;
  return { raum, token };
}
const gespeichert = async (raum) => JSON.stringify((await B.bestandLesenStreng(laden(), raum)).bestand);

beforeAll(async () => {
  wurzel = await mkdtemp(path.join(tmpdir(), "centric-w149-"));
  process.env.CENTRIC_DATEN = wurzel;
  process.env.CENTRIC_ABLAGE = "dateien";
  process.env.CENTRIC_PFEFFER = "pfeffer-nur-zum-pruefen-0123456789";
  process.env.CENTRIC_TEILSPEICHERUNG = "true";
  const schutz = await import("../server/lib/schutz.mjs");
  for (const art of Object.keys(schutz.GRENZEN)) schutz.GRENZEN[art] = { ...schutz.GRENZEN[art], versuche: 100000 };
  const { getStore } = await import("../server/lib/ablage.mjs");
  laden = () => getStore({ name: "centric", consistency: "strong" });
  daten = (await import("../server/funktionen/daten.mjs")).default;
  B = await import("../server/lib/bestand.mjs");
  G = await import("../server/lib/gestalt.mjs");
  L = await import("../server/lib/loeschlauf.mjs");
  ({ sitzungAnlegen } = await import("../server/lib/sitzungen.mjs"));
  const Z = await import("../server/lib/zeiterfassung.mjs");
  HEUTE = Z.heuteBerlin();
  tag = (n) => Z.tagePlus(HEUTE, n);
});
afterAll(async () => {
  delete process.env.CENTRIC_TEILSPEICHERUNG;
  if (wurzel) await rm(wurzel, { recursive: true, force: true });
});

describe("W149 Vorschau des Löschlaufs: gesperrte Standort-Ergebnisse", () => {
  it("Vorschau sagt „nicht ausführbar\" und nennt das Gesperrte mit Grund; Bestätigung unverändert 403, nichts gelöscht", async () => {
    const { raum, token } = await raumMit("standortVerfallen");
    const v = await loeschlauf(token, { vorschau: true });
    expect(v.status).toBe(200);
    expect(v.faellig).toBe(true);
    expect(v.zahlen.gesperrt).toBe(1);
    expect(v.bericht).toMatch(/^Nicht ausführbar: /);
    expect(v.bericht).toContain("es wird nichts gelöscht");
    expect(v.bericht).not.toMatch(/^\d+ Plan- und Zeiteinträge gelöscht/);
    expect(v.warnung).toContain("Stempel-Unveränderlichkeit");
    expect(v.warnung).toContain("Standort-Ergebnisse an 1 Stempel");
    /* Ausführung unverändert: dieselbe Kennung wird angenommen und wie bisher abgewiesen. */
    const vorher = await gespeichert(raum);
    const a = await loeschlauf(token, { bestaetigt: v.kennung });
    expect(a.status).toBe(403);
    expect(a.code).toBe("STEMPEL_UNVERAENDERLICH");
    expect(await gespeichert(raum)).toBe(vorher);
  });

  it("die Kennung der Vorschau hängt nicht an der Sperre (Ausführung und Kennungsregel unverändert)", async () => {
    const { raum } = await raumMit("standortVerfallen");
    const g = (await B.bestandLesenStreng(laden(), raum)).bestand;
    const m = G.personenAngleichen(g).mandanten[0];
    const v = L.loeschlaufVorbereiten({ mandanten: [m] }, "m1", HEUTE, { vorschau: true });
    const { vorschau } = await import("../server/lib/aufbewahrung.mjs");
    expect(v.kennung).toBe(L.vorschauKennung(HEUTE, "m1", vorschau(m, HEUTE)));
    const b = L.loeschlaufVorbereiten({ mandanten: [m] }, "m1", HEUTE, { bestaetigt: v.kennung });
    expect("virtuell" in b).toBe(true);
  });
});

describe("W149 Eigenschaft: Vorschau „ausführbar\" ⇔ Bestätigung löscht", () => {
  it.each(Object.keys(FAELLE))("%s", async (fall) => {
    const { raum, token } = await raumMit(fall);
    const v = await loeschlauf(token, { vorschau: true });
    expect(v.status, JSON.stringify(v).slice(0, 300)).toBe(200);
    expect(v.faellig).toBe(true);
    const gesperrt = (v.zahlen.gesperrt || 0) > 0;
    expect(gesperrt).toBe(FAELLE[fall].gesperrt);
    expect(v.bericht.startsWith("Nicht ausführbar")).toBe(gesperrt);
    const vorher = await gespeichert(raum);
    const a = await loeschlauf(token, { bestaetigt: v.kennung });
    if (gesperrt) {
      expect(a.status).toBe(403);
      expect(await gespeichert(raum)).toBe(vorher);
    } else {
      expect(a.status, JSON.stringify(a).slice(0, 300)).toBe(200);
      expect(a.ausgefuehrt).toBe(true);
      expect(a.bericht).toBe(v.bericht);
      expect(await gespeichert(raum)).not.toBe(vorher);
    }
  });
});

/* W151 (Opus): Die Vorschau bildet auch die übrigen Absagen der Schreibkette nach (daten.mjs, PUT-Kette):
   selbstErfassungWiderspruch (eigene Ist-Zeit, auch „entscheidende Person zu neu") und abschlussWiderspruch. Geprüft
   wird wie in der Ausführung gegen den gespeicherten Betrieb (roh), nicht gegen die Sicht. */
describe("W151 Vorschau: dieselben Absagen wie die Ausführung", () => {
  const roh = () => G.personenAngleichen(G.uebergabenAngleichen(bestand("standortFrisch"))).mandanten[0];
  it("eigene Ist-Zeit: weicht der gespeicherte Eintrag von der Sicht ab, ändert die Bestätigung ihn — Vorschau „nicht ausführbar“", () => {
    const m = roh();
    const k = `l1|${tag(-5)}`;
    const gespeichertM = { ...m, erfassung: { [k]: { start: "06:00", ende: "14:00", bestaetigt: true, grund: "intern" } } };
    const sichtM = { ...m, erfassung: { [k]: { start: "06:00", ende: "14:00", bestaetigt: true } } };
    const o = { roh: gespeichertM, eigen: (pid) => pid === "l1", entscheidend: () => false, entscheidetAlt: true };
    const v = L.loeschlaufVorbereiten({ mandanten: [sichtM] }, "m1", HEUTE, { vorschau: true }, o);
    expect(v.bericht, JSON.stringify(v).slice(0, 300)).toMatch(/^Nicht ausführbar: /);
    expect(v.zahlen.gesperrt).toBe(1);
    expect(v.warnung).toContain("Ist-Zeit in eigener Sache");
    /* Ohne Abweichung oder ohne eigene Person: ausführbar wie bisher. */
    expect(L.loeschlaufVorbereiten({ mandanten: [gespeichertM] }, "m1", HEUTE, { vorschau: true }, { ...o, roh: gespeichertM }).bericht)
      .not.toMatch(/^Nicht ausführbar/);
    expect(L.loeschlaufVorbereiten({ mandanten: [sichtM] }, "m1", HEUTE, { vorschau: true }, { ...o, eigen: () => false }).bericht)
      .not.toMatch(/^Nicht ausführbar/);
    /* Entscheidende Person, Sitzung zu neu (ENTSCHEIDENDE_NEU): ebenfalls gesperrt. */
    const n = L.loeschlaufVorbereiten({ mandanten: [sichtM] }, "m1", HEUTE, { vorschau: true },
      { ...o, eigen: () => false, entscheidend: (pid) => pid === "l1", entscheidetAlt: false });
    expect(n.bericht).toMatch(/^Nicht ausführbar: /);
  });
});
