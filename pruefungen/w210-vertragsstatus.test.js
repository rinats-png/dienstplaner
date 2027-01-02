/* ==========================================================================
   W210 Teil 2 (N-07 c): Vertragsdatenmodell je Kundenbetrieb — BIBLIOTHEK (server/lib/vertragsstatus.mjs), dunkel, ohne Oberfläche.
   Entscheidung 06.12.2026 N-07 c: getrenntes, betreiberseitiges Vertragsdatenmodell, NICHT in Dienstplan- oder Beschäftigtendaten;
   mindestens Testbetrieb, aktiver Vertrag, Kündigung, Vertragsende, Abwicklung und Datenexport, Aufbewahrungs- und Löschprüfung,
   abgeschlossener Vorgang. Die Vertragsbeendigung löst KEINE Löschung aus; die Frist S-9 bleibt eine rechtliche Prüfung.
   Rein und synthetisch; Stichtage fest.
   ========================================================================== */
// zeit-ok: Stichtage fest übergeben.
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

let V, AB, store, wurzel;
const T0 = "2026-12-06";
const lies = (p) => readFileSync(path.join(import.meta.dirname, "..", p), "utf8");
const BETRIEB = { raum: "raum-erfunden-1", mandantId: "m1" };

beforeAll(async () => {
  wurzel = await mkdtemp(path.join(tmpdir(), "centric-w210-v-"));
  process.env.CENTRIC_DATEN = wurzel;
  process.env.CENTRIC_ZUSTAND = `${wurzel}-zustand`;
  process.env.CENTRIC_ABLAGE = "dateien";
  process.env.CENTRIC_PFEFFER = "pfeffer-w210-vertrag-0123456789";
  V = await import("../server/lib/vertragsstatus.mjs");
  AB = await import("../server/lib/vertragsstatus-ablage.mjs");
  const { getStore } = await import("../server/lib/ablage.mjs");
  store = getStore({ name: "centric", consistency: "strong" });
});
afterAll(async () => { for (const d of [wurzel, `${wurzel}-zustand`]) await rm(d, { recursive: true, force: true }); });

const neu = (o = {}) => V.vertragAnlegen({ ...BETRIEB, heute: T0, durch: "betreiber-ab12", ...o });
const schritt = (v, nach, o = {}) => V.statusWechseln(v, { nach, am: T0, heute: T0, durch: "betreiber-ab12", ...o });
const ok = (r) => { expect(r.ok, JSON.stringify(r)).toBe(true); return r.vertrag; };

describe("W210 Vertragsmodell: Status und Übergänge", () => {
  it("S1 die sieben Status der Entscheidung, Anfang ist der Testbetrieb", () => {
    expect(V.VERTRAG_STATUS).toEqual(["testbetrieb", "aktiv", "gekuendigt", "vertragsende", "abwicklung", "pruefung", "abgeschlossen"]);
    const v = ok(neu());
    expect(v.status).toBe("testbetrieb");
    expect(V.vertragPruefen(v)).toEqual({ ok: true });
    expect(v.historie).toHaveLength(1);
    expect(v.historie[0]).toMatchObject({ nr: 1, von: null, nach: "testbetrieb", am: T0 });
  });
  it("S2 der reguläre Weg: Testbetrieb, aktiv, gekündigt, Vertragsende, Abwicklung, Prüfung, abgeschlossen", () => {
    let v = ok(neu());
    v = ok(schritt(v, "aktiv", { am: "2026-12-10", heute: "2026-12-10", vertragsbeginn: "2027-01-01" }));
    v = ok(schritt(v, "gekuendigt", { am: "2027-06-01", heute: "2027-06-01", vertragsendeAm: "2027-12-31" }));
    expect(v.kuendigungAm).toBe("2027-06-01");
    expect(v.vertragsendeAm).toBe("2027-12-31");
    v = ok(schritt(v, "vertragsende", { am: "2027-12-31", heute: "2027-12-31" }));
    v = ok(schritt(v, "abwicklung", { am: "2028-01-05", heute: "2028-01-05" }));
    v = ok(schritt(v, "pruefung", { am: "2028-02-01", heute: "2028-02-01", vermerk: "Datenexport übergeben" }));
    expect(v.exportAm).toBe("2028-02-01");
    v = ok(schritt(v, "abgeschlossen", { am: "2028-03-01", heute: "2028-03-01", vermerk: "Aufbewahrungs- und Löschprüfung dokumentiert" }));
    expect(v.status).toBe("abgeschlossen");
    expect(v.historie.map((h) => h.nach)).toEqual(V.VERTRAG_STATUS);
    expect(V.vertragPruefen(v)).toEqual({ ok: true });
  });
  it("S3 unzulässige Übergänge: überspringen, rückwärts, aus dem Abschluss heraus — abgewiesen; nichts verändert", () => {
    const v = ok(neu());
    for (const nach of ["gekuendigt", "vertragsende", "pruefung", "abgeschlossen", "testbetrieb", "gibtsnicht", "", null]) {
      const r = schritt(v, nach);
      expect(r.ok, String(nach)).toBe(false);
      expect(["UEBERGANG", "STATUS"]).toContain(r.code);
    }
    let a = ok(schritt(v, "aktiv", { vertragsbeginn: "2027-01-01" }));
    expect(schritt(a, "testbetrieb").code).toBe("UEBERGANG");
    expect(a.historie).toHaveLength(2);
  });
  it("S4 Kündigung zurücknehmen ist der einzige Rückweg: gekündigt, dann wieder aktiv", () => {
    let v = ok(neu());
    v = ok(schritt(v, "aktiv", { vertragsbeginn: "2027-01-01" }));
    v = ok(schritt(v, "gekuendigt", { vertragsendeAm: "2027-12-31" }));
    v = ok(schritt(v, "aktiv", { vermerk: "Kündigung zurückgenommen" }));
    expect(v.status).toBe("aktiv");
    expect(v.kuendigungAm).toBeNull();
    expect(v.vertragsendeAm).toBeNull();
    expect(v.historie.map((h) => h.nach)).toEqual(["testbetrieb", "aktiv", "gekuendigt", "aktiv"]);
  });
  it("S5 Pflichtangaben je Übergang: Beginn bei aktiv, Vertragsende bei Kündigung (nicht vor der Kündigung), Vertragsende erst, wenn der Tag erreicht ist", () => {
    const v0 = ok(neu());
    expect(schritt(v0, "aktiv").code).toBe("ANGABEN");
    expect(schritt(v0, "aktiv", { vertragsbeginn: "morgen" }).code).toBe("ANGABEN");
    const a = ok(schritt(v0, "aktiv", { vertragsbeginn: "2027-01-01" }));
    expect(schritt(a, "gekuendigt").code).toBe("ANGABEN");
    expect(schritt(a, "gekuendigt", { vertragsendeAm: "2026-12-01" }).code).toBe("ANGABEN");
    const g = ok(schritt(a, "gekuendigt", { vertragsendeAm: "2027-12-31" }));
    expect(schritt(g, "vertragsende", { am: "2027-12-30", heute: "2027-12-30" }).code).toBe("VERTRAGSENDE_NICHT_ERREICHT");
    expect(schritt(g, "vertragsende", { am: "2027-12-31", heute: "2027-12-31" }).ok).toBe(true);
    /* Review G4: auch ein später erfasster Übergang darf nicht vor dem Vertragsende datiert sein (422). */
    const frueh = schritt(g, "vertragsende", { am: "2027-12-30", heute: "2028-01-15" });
    expect(frueh.ok).toBe(false);
    expect(frueh.code).toBe("VERTRAGSENDE_NICHT_ERREICHT");
    expect(frueh.status).toBe(422);
    expect(schritt(g, "vertragsende", { am: "2027-12-31", heute: "2028-01-15" }).ok).toBe(true);
  });
  it("S6 der Abschluss verlangt den Vermerk der Aufbewahrungs- und Löschprüfung; Vermerke ohne Personenangaben", () => {
    let v = ok(neu());
    v = ok(schritt(v, "aktiv", { vertragsbeginn: "2027-01-01" }));
    v = ok(schritt(v, "gekuendigt", { vertragsendeAm: "2027-01-02" }));
    v = ok(schritt(v, "vertragsende", { am: "2027-01-02", heute: "2027-01-02" }));
    v = ok(schritt(v, "abwicklung", { am: "2027-01-03", heute: "2027-01-03" }));
    v = ok(schritt(v, "pruefung", { am: "2027-01-04", heute: "2027-01-04" }));
    expect(schritt(v, "abgeschlossen", { am: "2027-01-05", heute: "2027-01-05" }).code).toBe("VERMERK");
    expect(schritt(v, "abgeschlossen", { am: "2027-01-05", heute: "2027-01-05", vermerk: "x".repeat(300) }).code).toBe("VERMERK");
    expect(schritt(v, "abgeschlossen", { am: "2027-01-05", heute: "2027-01-05", vermerk: "geprüft, siehe erfunden@beispiel.test" }).code).toBe("VERMERK");
    expect(schritt(v, "abgeschlossen", { am: "2027-01-05", heute: "2027-01-05", vermerk: "Prüfung dokumentiert" }).ok).toBe(true);
  });
  it("S7 Datumsregeln: kein Datum in der Zukunft, nie vor dem letzten Eintrag; ungültige Kennungen und Betriebe", () => {
    const v = ok(neu());
    expect(schritt(v, "aktiv", { am: "2026-12-07", vertragsbeginn: "2027-01-01" }).code).toBe("DATUM");
    expect(schritt(v, "aktiv", { am: "2026-12-05", vertragsbeginn: "2027-01-01" }).code).toBe("DATUM");
    expect(neu({ durch: "" }).ok).toBe(false);
    expect(neu({ raum: "a/b" }).ok).toBe(false);
    expect(neu({ mandantId: "" }).ok).toBe(false);
    expect(neu({ raum: "../x" }).ok).toBe(false);
    expect(neu({ heute: "gestern" }).ok).toBe(false);
  });
});

describe("W215 Review G3: Datumsplausibilität", () => {
  const aktiv = () => ok(schritt(ok(neu()), "aktiv", { vertragsbeginn: "2026-03-01" }));
  it("P1 Vertragsbeginn: nicht vor 2000, nicht mehr als ein Jahr in der Zukunft (422)", () => {
    for (const b of ["1999-12-31", "1970-01-01", "2027-12-07"]) {
      const r = schritt(ok(neu()), "aktiv", { vertragsbeginn: b });
      expect(r.ok, b).toBe(false);
      expect(r.status, b).toBe(422);
    }
    expect(schritt(ok(neu()), "aktiv", { vertragsbeginn: "2000-01-01" }).ok).toBe(true);
    expect(schritt(ok(neu()), "aktiv", { vertragsbeginn: "2027-12-06" }).ok).toBe(true);
  });
  it("P2 Vertragsende: nicht vor dem Vertragsbeginn, nicht mehr als zwei Jahre in der Zukunft (422)", () => {
    for (const e of ["2026-02-28", "2028-12-07"]) {
      const r = schritt(aktiv(), "gekuendigt", { vertragsendeAm: e });
      expect(r.ok, e).toBe(false);
      expect(r.status, e).toBe(422);
    }
    expect(schritt(aktiv(), "gekuendigt", { vertragsendeAm: "2026-12-06" }).ok).toBe(true);
    expect(schritt(aktiv(), "gekuendigt", { vertragsendeAm: "2028-12-06" }).ok).toBe(true);
  });
});

describe("W210 Vertragsmodell: Unversehrtheit und Trennung", () => {
  it("U1 Hashkette: Änderungen im Nachhinein und fremde Felder fallen auf", () => {
    let v = ok(neu());
    v = ok(schritt(v, "aktiv", { vertragsbeginn: "2027-01-01" }));
    const kopie = () => JSON.parse(JSON.stringify(v));
    const t1 = kopie(); t1.status = "abgeschlossen";
    const t2 = kopie(); t2.historie[0].am = "2020-01-01";
    const t3 = kopie(); t3.historie.pop();
    const t4 = kopie(); t4.name = "Haus Erfunden";
    const t5 = kopie(); t5.historie[1].durch = "anderer";
    const t6 = kopie(); t6.format = 2;
    for (const t of [t1, t2, t3, t4, t5, t6, null, [], "x"]) expect(V.vertragPruefen(t).ok).toBe(false);
  });
  it("U2 das Modell enthält keine Betriebs- oder Personendaten: nur Kennungen, Status, Daten, Vermerke", () => {
    const v = ok(neu());
    expect(Object.keys(v).sort()).toEqual(["abgeschlossenAm", "exportAm", "format", "historie", "kaufmaennischeRef", "kuendigungAm", "mandantId", "pruefungAm",
      "raum", "status", "vertragsbeginn", "vertragsendeAm"].sort());
    expect(V.VERTRAG_FELDER_OHNE_PERSONEN).toBe(true);
  });
  it("U3 die Vertragsbeendigung löst nichts aus: keine Löschwirkung, Frist S-9 bleibt eine rechtliche Prüfung", () => {
    expect(V.LOESCHUNG_DURCH_VERTRAGSENDE).toBe(false);
    expect(V.FRIST_S9_HINWEIS).toMatch(/S-9/);
    expect(V.FRIST_S9_HINWEIS).toMatch(/rechtlich/);
    let v = ok(neu());
    v = ok(schritt(v, "aktiv", { vertragsbeginn: "2027-01-01" }));
    v = ok(schritt(v, "gekuendigt", { vertragsendeAm: "2027-01-02" }));
    v = ok(schritt(v, "vertragsende", { am: "2027-01-02", heute: "2027-01-02" }));
    expect(V.folge(v)).toEqual({ loeschung: false, hinweis: V.FRIST_S9_HINWEIS });
    expect(JSON.stringify(v)).not.toMatch(/loesch|Frist/i);
  });
  it("U4 Löschlauf, Aufbewahrung, Löschregeln, Sicherungen, Testbetrieb-Anlage und Registrierung kennen das Modell nicht (Quelltext)", () => {
    for (const p of ["server/lib/datenschutzlauf.mjs", "server/lib/aufbewahrung.mjs", "server/lib/loeschregeln.mjs", "server/lib/loeschlauf.mjs",
      "server/lib/sicherungen.mjs", "server/lib/provisionierung.mjs", "server/lib/bestand.mjs", "server/funktionen/registrierung.mjs"])
      expect(lies(p), p).not.toMatch(/vertragsstatus/);
  });
  it("U4b daten.mjs (§ 11/§ 12): Vertragsmodell nur in Importen, zentraler Zugriffssperre, vertraege/vertrag-aendern, s9-Nachweis, vertragsunterlagen (§ 11-Sync) und selbstbuchung (nie in Löschlauf/raeumen)", () => {
    const q = lies("server/funktionen/daten.mjs");
    const a = q.indexOf("/* ------ W215 (N-07 c)");
    const s9Start = q.indexOf("/* ------ S-9-Persistenz:");
    const b = q.indexOf("/* ------ W212 (N-05 a)");
    expect(a).toBeGreaterThan(0);
    expect(s9Start).toBeGreaterThan(a);
    expect(b).toBeGreaterThan(s9Start);
    const block = q.slice(a, s9Start);
    expect(block).toContain('pfad === "vertraege"');
    expect(block).toContain('pfad === "vertrag-aendern"');
    expect(block).not.toMatch(/loeschlauf|datenschutz|auskunft|vollausgabe(?![_-]?freigabe)|raeumen\(|bestandSchreiben\(/i);
    const s9Block = q.slice(s9Start, b);
    expect(s9Block).toContain('pfad === "s9-genehmigung"');
    expect(s9Block).toContain('pfad === "s9-nachweis-erfassen"');
    expect(s9Block).not.toMatch(/vertragSchreiben|vertragAnlegen|statusWechseln|vertraegeAuflisten|loeschlauf\(|auskunft|vollausgabe|raeumen\(|bestandSchreiben\(/i);
    /* Nr. 75 / § 11: Kündigungsweg liest den Vertragsstand und synchronisiert Kündigung/Rücknahme über vertragSchreiben (nie vertragAnlegen/bestandSchreiben). */
    const n = q.indexOf("/* ------ Nr. 75:");
    expect(n).toBeGreaterThan(0);
    expect(n).toBeLessThan(a);
    const buchung = q.indexOf("/* ------ Nr. 67 / WP-I35:");
    expect(buchung).toBeGreaterThan(n);
    expect(buchung).toBeLessThan(a);
    /* Nr. 67 (13.12.2026): die gesperrte Selbstbuchung liest den Vertragsstand ebenfalls genau einmal und schreibt ihn nie. */
    const selbst = q.slice(buchung, a);
    expect(selbst.match(/vertragLesen\(store, s\.bestand, betriebS, \{ mitAnker: true \}\)/g)).toHaveLength(1);
    expect(selbst).not.toMatch(/vertragSchreiben|vertragAnlegen|statusWechseln|vertraegeAuflisten/);
    const annahme = q.slice(n, buchung);
    expect(annahme.match(/vertragLesen\(store, s\.bestand, betriebU, \{ mitAnker: true \}\)/g)).toHaveLength(2);
    expect(annahme).toContain("vertragsstatusFuerErklaerung(");
    expect(annahme).toContain("vertragSchreiben(");
    expect(annahme).not.toMatch(/vertragAnlegen|statusWechseln|vertraegeAuflisten|bestandSchreiben\(/);
    /* § 12: vertragsZugriffSperre delegiert zentral an vertragszugriffLaden; zahlungsverzugSchreibsperre ruft vertragsZugriffSperre zuerst auf. */
    const vzsStart = q.indexOf("async function vertragsZugriffSperre(");
    const vsStart = q.indexOf("async function zahlungsverzugSchreibsperre(");
    const vsEnde = q.indexOf("async function tarifZugriffPruefen(", vsStart);
    expect(vzsStart).toBeGreaterThan(0);
    expect(vsStart).toBeGreaterThan(vzsStart);
    expect(vsEnde).toBeGreaterThan(vsStart);
    expect(vsEnde).toBeLessThan(n);
    const vzsBlock = q.slice(vzsStart, vsStart);
    expect(vzsBlock).toContain("vertragszugriffLaden(");
    expect(vzsBlock).not.toMatch(/vertragSchreiben|vertragAnlegen|statusWechseln|vertraegeAuflisten/);
    const vsBlock = q.slice(vsStart, vsEnde);
    expect(vsBlock).toContain("vertragsZugriffSperre(");
    expect(vsBlock).not.toMatch(/vertragSchreiben|vertragAnlegen|statusWechseln|vertraegeAuflisten/);
    /* S-9-Persistenz: nach erfolgreicher Raumloeschung liest der Nachweis-Anschluss den verankerten Vertrag einmalig (nur lesend, keine Mutation). */
    const s9NachweisStart = q.indexOf("if (vertragsdatenAn() && Array.isArray(geloeschteMandanten)");
    const s9NachweisEnde = q.indexOf('await protokoll("loeschen", kR, "erfolg",', s9NachweisStart);
    expect(s9NachweisStart).toBeGreaterThan(vsEnde);
    expect(s9NachweisEnde).toBeGreaterThan(s9NachweisStart);
    expect(s9NachweisEnde).toBeLessThan(n);
    const s9NachweisBlock = q.slice(s9NachweisStart, s9NachweisEnde);
    expect(s9NachweisBlock.match(/vertragLesen\(store,\s*raum,\s*mid,\s*\{\s*mitAnker:\s*true\s*\}\)/g)).toHaveLength(1);
    expect(s9NachweisBlock).not.toMatch(/vertragSchreiben|vertragAnlegen|statusWechseln|vertraegeAuflisten/);
    const rest = (q.slice(0, vzsStart) + q.slice(vsEnde, s9NachweisStart) + q.slice(s9NachweisEnde, n) + q.slice(b)).split("\n").filter((z) => !(/^import /.test(z) && /vertragsstatus/.test(z))).join("\n");
    expect(rest).not.toMatch(/vertragLesen|vertragSchreiben|vertragAnlegen|statusWechseln|vertragFolge|vertraegeAuflisten/);
  });
  it("U5 § 12 vertragszugriffPruefen: trennt Altvertrag, Ankerfehler, Abschluss, Rücknahme, Exportfenster und Verlängerung", () => {
    let v = ok(neu());
    v = ok(schritt(v, "aktiv", { vertragsbeginn: "2026-10-01" }));
    const basis = { raum: BETRIEB.raum, mandantId: BETRIEB.mandantId, rolle: "leitung", quelle: "sitzung", schalterAn: true };
    expect(V.vertragszugriffPruefen({ ...basis, zweck: "schreiben", heute: "2027-01-05", vertragLesung: { ok: true, vertrag: null } }))
      .toMatchObject({ erlaubt: true, fall: "altvertrag_fehlt" });
    expect(V.vertragszugriffPruefen({ ...basis, zweck: "lesen", heute: "2027-01-05", vertragLesung: { ok: false, grund: "Anker" } }))
      .toMatchObject({ erlaubt: false, status: 503, code: "VERTRAG_UNLESBAR", fall: "anker_unlesbar" });
    expect(V.vertragszugriffPruefen({ ...basis, zweck: "abmelden", heute: "2027-01-05", vertragLesung: { ok: false, grund: "Anker" } }))
      .toMatchObject({ erlaubt: true, fall: "abmelden" });
    expect(V.vertragszugriffPruefen({ ...basis, rolle: "betreiber", zweck: "betreiber", heute: "2027-01-05", vertragLesung: { ok: false, grund: "Anker" } }))
      .toMatchObject({ erlaubt: true, fall: "betreiber" });
    const gek = ok(schritt(v, "gekuendigt", { am: "2026-12-06", heute: "2026-12-06", vertragsendeAm: "2026-12-31" }));
    expect(V.vertragszugriffPruefen({ ...basis, zweck: "schreiben", heute: "2026-12-31", vertragLesung: { ok: true, vertrag: gek } }))
      .toMatchObject({ erlaubt: true, fall: "gekuendigt_aktiv" });
    expect(V.vertragszugriffPruefen({ ...basis, zweck: "schreiben", heute: "2027-01-01", vertragLesung: { ok: true, vertrag: gek } }))
      .toMatchObject({ erlaubt: false, status: 403, code: "VERTRAGSENDE_NUR_LESEN" });
    expect(V.vertragszugriffPruefen({ ...basis, rolle: "mitarbeiter", zweck: "lesen", heute: "2027-01-01", vertragLesung: { ok: true, vertrag: gek } }))
      .toMatchObject({ erlaubt: false, status: 403, code: "VERTRAGSENDE_NUR_LESEN" });
    expect(V.vertragszugriffPruefen({ ...basis, zweck: "feed", quelle: "feed", heute: "2027-01-01", vertragLesung: { ok: true, vertrag: gek } }))
      .toMatchObject({ erlaubt: false, status: 403, code: "VERTRAGSENDE_NUR_LESEN" });
    expect(V.vertragszugriffPruefen({ ...basis, zweck: "export", heute: "2027-01-30", vertragLesung: { ok: true, vertrag: gek } }))
      .toMatchObject({ erlaubt: true, leseUndExportNur: true, exportEnde: "2027-01-30" });
    expect(V.vertragszugriffPruefen({ ...basis, zweck: "export", heute: "2027-01-31", vertragLesung: { ok: true, vertrag: gek } }))
      .toMatchObject({ erlaubt: false, status: 403, code: "VERTRAGSENDE_EXPORT_BEENDET" });
    const verl = ok(V.exportVerlaengerungSetzen(gek, { tage: 14, grund: "Datenuebernahme genehmigt", am: "2026-12-06", heute: "2026-12-06", durch: "betreiber-ab12" }));
    expect(V.vertragszugriffPruefen({ ...basis, zweck: "export", heute: "2027-02-13", vertragLesung: { ok: true, vertrag: verl } }))
      .toMatchObject({ erlaubt: true, genehmigteTage: 14, exportEnde: "2027-02-13" });
    expect(V.vertragszugriffPruefen({ ...basis, zweck: "export", heute: "2027-02-14", vertragLesung: { ok: true, vertrag: verl } }))
      .toMatchObject({ erlaubt: false, status: 403, code: "VERTRAGSENDE_EXPORT_BEENDET" });
    const zurueck = ok(schritt(gek, "aktiv", { am: "2026-12-07", heute: "2026-12-07", vermerk: "Kuendigung zurueckgenommen" }));
    expect(V.vertragszugriffPruefen({ ...basis, zweck: "schreiben", heute: "2027-02-14", vertragLesung: { ok: true, vertrag: zurueck } }))
      .toMatchObject({ erlaubt: true, fall: "kuendigung_zurueckgenommen" });
    let abg = ok(schritt(gek, "vertragsende", { am: "2026-12-31", heute: "2027-01-05" }));
    abg = ok(schritt(abg, "abwicklung", { am: "2027-01-05", heute: "2027-01-05" }));
    abg = ok(schritt(abg, "pruefung", { am: "2027-01-05", heute: "2027-01-05" }));
    abg = ok(schritt(abg, "abgeschlossen", { am: "2027-01-05", heute: "2027-01-05", vermerk: "Pruefung dokumentiert" }));
    expect(V.vertragszugriffPruefen({ ...basis, zweck: "export", heute: "2027-01-05", vertragLesung: { ok: true, vertrag: abg } }))
      .toMatchObject({ erlaubt: false, status: 403, code: "VERTRAG_ABGESCHLOSSEN", fall: "abgeschlossen" });
  });
});

describe("W210 Vertragsmodell: Ablage getrennt vom Betriebsbestand", () => {
  it("A1 Ablageort: Betreiberablage unter „vertrag:“, nicht unter „kern:“ oder im Bestand; Schlüssel nur aus Kennungen", () => {
    expect(AB.vertragSchluessel("raum-erfunden-1", "m1")).toBe("vertrag:raum-erfunden-1:m1");
    for (const [r, m] of [["a/b", "m1"], ["a", "b:c"], ["", "m"], ["a", ""], ["../x", "m"], ["a".repeat(121), "m"]]) expect(() => AB.vertragSchluessel(r, m)).toThrow();
  });
  it("A2 Schreiben, Lesen, Auflisten; ein beschädigter Eintrag wird gemeldet und nie überschrieben", async () => {
    const v = ok(neu());
    await AB.vertragSchreiben(store, v);
    const r = await AB.vertragLesen(store, BETRIEB.raum, BETRIEB.mandantId);
    expect(r.ok).toBe(true);
    expect(r.vertrag).toEqual(v);
    expect((await AB.vertragLesen(store, "raum-erfunden-1", "gibtsnicht")).vertrag).toBeNull();
    const weiter = ok(schritt(v, "aktiv", { vertragsbeginn: "2027-01-01" }));
    await AB.vertragSchreiben(store, weiter);
    expect((await AB.vertragLesen(store, BETRIEB.raum, BETRIEB.mandantId)).vertrag.status).toBe("aktiv");
    expect((await AB.vertraegeAuflisten(store)).vertraege.map((x) => `${x.raum}/${x.mandantId}/${x.status}`)).toEqual(["raum-erfunden-1/m1/aktiv"]);
    await store.setJSON("vertrag:raum-erfunden-1:m1", { format: 1, status: "abgeschlossen" });
    const kaputt = await AB.vertragLesen(store, BETRIEB.raum, BETRIEB.mandantId);
    expect(kaputt.ok).toBe(false);
    await expect(AB.vertragSchreiben(store, { format: 1, status: "abgeschlossen" })).rejects.toThrow();
    expect((await store.get("vertrag:raum-erfunden-1:m1", { type: "json" })).status).toBe("abgeschlossen");
    expect((await AB.vertraegeAuflisten(store)).unlesbar).toBe(1);
    await store.delete("vertrag:raum-erfunden-1:m1");
  });
  it("A3 der Datenschutzlauf im Modus „an“ lässt einen abgeschlossenen Vertrag unberührt", async () => {
    let v = ok(neu());
    v = ok(schritt(v, "aktiv", { vertragsbeginn: "2027-01-01" }));
    v = ok(schritt(v, "gekuendigt", { vertragsendeAm: "2027-01-02" }));
    v = ok(schritt(v, "vertragsende", { am: "2027-01-02", heute: "2027-01-02" }));
    v = ok(schritt(v, "abwicklung", { am: "2027-01-03", heute: "2027-01-03" }));
    v = ok(schritt(v, "pruefung", { am: "2027-01-04", heute: "2027-01-04" }));
    v = ok(schritt(v, "abgeschlossen", { am: "2027-01-05", heute: "2027-01-05", vermerk: "Prüfung dokumentiert" }));
    await AB.vertragSchreiben(store, v);
    const D = await import("../server/lib/datenschutzlauf.mjs");
    await D.datenschutzLauf(store, { jetzt: new Date("2030-01-01T10:00:00Z"), spur: false, modus: "an" });
    expect((await AB.vertragLesen(store, BETRIEB.raum, BETRIEB.mandantId)).vertrag).toEqual(v);
    await store.delete("vertrag:raum-erfunden-1:m1");
  });
  it("A4 W45: Anker wird erst nach store.setJSON fortgeschrieben; Fehler rollen den Store zurück", async () => {
    const tmpAnker = await mkdtemp(path.join(tmpdir(), "centric-w210-a4-"));
    try {
      const ankerPfad = path.join(tmpAnker, "vertrag-anker.json");
      const v1 = ok(neu());
      const v2 = ok(schritt(v1, "aktiv", { vertragsbeginn: "2027-01-01" }));
      const schluessel = AB.vertragSchluessel(BETRIEB.raum, BETRIEB.mandantId);

      // 1) store.setJSON scheitert → Anker bleibt unangefasst (nicht erstellt)
      const kaputtStore = {
        get: async (k, o) => store.get(k, o),
        setJSON: async () => { throw new Error("Store-Schreibfehler"); },
        delete: async (k) => store.delete(k),
      };
      await expect(AB.vertragSchreiben(kaputtStore, v1, { ankerPfad })).rejects.toThrow("Store-Schreibfehler");
      expect(await AB.vertragAnkerLesen({ ankerPfad })).toBeNull();

      // 2) Reguläres Erstschreiben: Store + Anker synchron
      await AB.vertragSchreiben(store, v1, { ankerPfad });
      expect((await AB.vertragLesen(store, BETRIEB.raum, BETRIEB.mandantId, { ankerPfad })).ok).toBe(true);

      // 3) Anker-Schreiben scheitert (Ankerpfad ist Verzeichnis) → Store wird auf v1 zurückgesetzt, VertragAnkerFehler wird geworfen
      const dirAnker = await mkdtemp(path.join(tmpdir(), "centric-w210-dir-"));
      try {
        await expect(AB.vertragSchreiben(store, v2, { ankerPfad: dirAnker })).rejects.toThrow(AB.VertragAnkerFehler);
        expect((await store.get(schluessel, { type: "json" })).status).toBe(v1.status);
      } finally {
        await rm(dirAnker, { recursive: true, force: true });
      }

      // 4) Lesende Vorabprüfung lehnt Rücksprung ab, ohne den Store zu überschreiben
      await AB.vertragSchreiben(store, v2, { ankerPfad });
      await expect(AB.vertragSchreiben(store, v1, { ankerPfad })).rejects.toThrow(AB.VertragAnkerFehler);
      expect((await store.get(schluessel, { type: "json" })).status).toBe(v2.status);
      await store.delete(schluessel);
    } finally {
      await rm(tmpAnker, { recursive: true, force: true });
    }
  });
});
