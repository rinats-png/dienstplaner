/* ==========================================================================
   Betreiberentscheidung 8 (15.12.2026): Alarmierung bei Sicherungsfehlern (werkzeug/sicherung-alarm.mjs)

   Mit synthetischen Statusdateien (Formate wie auf dem Server unter ~/sicherung, nur gelesen) und eingespeisten Kanälen:
   - je Meldungsart: fehlgeschlagene Serversicherung, fehlgeschlagene Abholung, überfällige Stände, Integritätsfehler,
     Schlüssel (fehlend, bald ablaufend), fehlgeschlagene Wiederherstellungsprüfung, Rücksprung der Widerrufbücher,
   - Entprellung (neu sofort, Warnung nach zwei Beobachtungen, Erinnerung nach 24 h, Entwarnung einmal, Flattern begrenzt),
   - Kanalausfall (Meldung geht nicht verloren; Alarmweg selbst gestört wird erkannt und über den anderen Weg gemeldet),
   - Selbstüberwachung (ausbleibender Lagebericht meldet der Lenovo; Mailweg ohne Erfolg),
   - keine Geheimnisse, keine Adressen, kein Fremdtext in Meldungen und Lagebericht.

   Aufruf: npx vitest run pruefungen/sicherung-alarm.test.js
   ========================================================================== */
import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { mkdtemp, mkdir, readFile, readdir, rm, writeFile, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import * as A from "../werkzeug/sicherung-alarm.mjs";

const MIN = 60000, H = 3600000, TAG = 86400000;
const T = Date.parse("2026-12-15T07:00:00Z");
const iso = (ms) => new Date(ms).toISOString().replace(/\.\d{3}Z$/, "Z");
const vor = (ms) => iso(T - ms);
const HEX = (c) => c.repeat(64);

const ok = (daten) => ({ zustand: "ok", daten });
const fehlt = { zustand: "fehlt" };
const unlesbar = { zustand: "unlesbar" };

/* Formate wie auf dem Server (nur Lesen, 15.12.2026 06:43 UTC) */
const sicherung = (m = {}) => ok({ art: "sicherung", zeit: vor(5 * H), ergebnis: "ok", schritt: "fertig", sicherung: "centric-sicherung-20261215T023003Z",
  dateien: 1913, bytes: 1414758, snapshot_id: HEX("4"), daten_hinzugefuegt: 1210965, dauer_s: 12, bild: "sha256:" + HEX("5"), lokal: "klartext", rueckweg: "aus", ...m });
const letzte = (m = {}) => ok({ zeit: vor(5 * H), dateien: 1913, bytes: 1414758, snapshot_id: HEX("4"), ...m });
const widerrufbuch = (m = {}) => ok({ art: "widerrufbuch", zeit: vor(43 * MIN), ergebnis: "ok", schritt: "fertig", code: 0, host: "centric", letzte_erfolgreiche: vor(43 * MIN),
  snapshot_id: HEX("7"), snapshots: 13, buecher: 2, eintraege_codes: 38, eintraege_konten: 8, fehlend: 0, nachweis: "check+liste+rueckholung+siegel", dauer_s: 9, bild: "sha256:" + HEX("5"), ...m });
const probe = (m = {}) => ok({ art: "wiederherstellungsprobe", zeit: vor(20 * H), ergebnis: "ok", schritt: "fertig", snapshot_id: HEX("6"), manifest: 1912, gleich: 1912, abweichend: 0,
  fehlend: 0, ueberzaehlig: 0, bestaende_erwartet: 6, bestaende_lesbar: 6, konten: 0, zugaenge: 37, healthy: "ja", dauer_s: 15, bild: "sha256:" + HEX("5"), ...m });
const wbProbe = (m = {}) => ok({ art: "widerrufbuch-probe", zeit: vor(12 * H), ergebnis: "ok", schritt: "fertig", code: 0, snapshots: 1, neuester: HEX("9"), vergleich: HEX("9"),
  live_fehlend: 0, gegenprobe: "nicht-moeglich", gegenprobe_fehlend: 0, pruefsummen: "zugang-widerrufe.json=" + HEX("d"), dauer_s: 3, bild: "sha256:" + HEX("5"), ...m });
const gesund = () => ({ sicherung: sicherung(), letzte: letzte(), widerrufbuch: widerrufbuch(), probe: probe(), widerrufbuchProbe: wbProbe() });
const ids = (b) => b.map((x) => x.id).sort();
const mit = (b, id) => b.find((x) => x.id === id);

describe("Meldungsarten: Serversicherung", () => {
  it("alles in Ordnung: keine Befunde", () => {
    expect(A.serverBefunde(gesund(), T)).toEqual([]);
  });

  it("fehlgeschlagene Serversicherung: kritisch, mit Schrittname", () => {
    const b = A.serverBefunde({ ...gesund(), sicherung: sicherung({ ergebnis: "fehler", schritt: "restic-backup" }) }, T);
    expect(mit(b, "sicherung:fehlgeschlagen")).toMatchObject({ stufe: "kritisch" });
    expect(mit(b, "sicherung:fehlgeschlagen").text).toContain("restic-backup");
  });

  it("Warnung der Sicherung: Stufe Warnung (kein Fehler, zählt aber als Erfolg)", () => {
    const b = A.serverBefunde({ ...gesund(), sicherung: sicherung({ ergebnis: "warnung", schritt: "altersgrenzen" }) }, T);
    expect(ids(b)).toEqual(["sicherung:warnung"]);
    expect(b[0].stufe).toBe("warnung");
  });

  it("überfällig: nach 30 h, nicht bei 29 h; auch wenn der Zeitgeber still steht und der Status noch „ok“ sagt", () => {
    expect(A.serverBefunde({ ...gesund(), sicherung: sicherung({ zeit: vor(29 * H) }), letzte: letzte({ zeit: vor(29 * H) }) }, T)).toEqual([]);
    const b = A.serverBefunde({ ...gesund(), sicherung: sicherung({ zeit: vor(31 * H) }), letzte: letzte({ zeit: vor(31 * H) }) }, T);
    expect(ids(b)).toEqual(["sicherung:ueberfaellig"]);
    expect(b[0].stufe).toBe("kritisch");
  });

  it("Fehler und zugleich alter Erfolg: beide Meldungen, getrennt entprellbar", () => {
    const b = A.serverBefunde({ ...gesund(), sicherung: sicherung({ ergebnis: "fehler", schritt: "sichern", zeit: vor(1 * H) }), letzte: letzte({ zeit: vor(49 * H) }) }, T);
    expect(ids(b)).toEqual(["sicherung:fehlgeschlagen", "sicherung:ueberfaellig"]);
  });

  it("Fehler heute, aber letzter Erfolg gestern (jünger als 30 h): nur der Fehler", () => {
    const b = A.serverBefunde({ ...gesund(), sicherung: sicherung({ ergebnis: "fehler", schritt: "sichern", zeit: vor(1 * H) }), letzte: letzte({ zeit: vor(25 * H) }) }, T);
    expect(ids(b)).toEqual(["sicherung:fehlgeschlagen"]);
  });

  it("fehlende, unlesbare oder zeitlose Statusdatei ist selbst eine Meldung, nie „alles in Ordnung“", () => {
    expect(ids(A.serverBefunde({ ...gesund(), sicherung: fehlt, letzte: fehlt }, T))).toContain("sicherung:status-fehlt");
    expect(ids(A.serverBefunde({ ...gesund(), sicherung: unlesbar }, T))).toContain("sicherung:status-unlesbar");
    expect(ids(A.serverBefunde({ ...gesund(), sicherung: sicherung({ zeit: "gestern" }) }, T))).toContain("sicherung:status-zeit");
    expect(ids(A.serverBefunde({ ...gesund(), sicherung: sicherung({ zeit: iso(T + 3 * H) }) }, T))).toContain("sicherung:status-zeit");
    expect(ids(A.serverBefunde({ ...gesund(), widerrufbuch: fehlt }, T))).toEqual(["widerrufbuch:status-fehlt"]);
    expect(ids(A.serverBefunde({ ...gesund(), sicherung: sicherung({ ergebnis: "irgendwas" }) }, T))).toContain("sicherung:status-unbekannt");
  });

  it("Integritätsfehler: Erfolg ohne Dateien, Größe oder Sicherungskennung", () => {
    for (const m of [{ dateien: 0 }, { bytes: 0 }, { snapshot_id: "" }, { dateien: "viele" }]) {
      expect(ids(A.serverBefunde({ ...gesund(), sicherung: sicherung(m) }, T)), JSON.stringify(m)).toEqual(["sicherung:integritaet"]);
    }
  });
});

describe("Meldungsarten: Widerrufbuch-Sicherung (stündlich)", () => {
  it("Fehler, Rücksprung, fehlender Vergleich: je eigene kritische Meldung", () => {
    const f = A.serverBefunde({ ...gesund(), widerrufbuch: widerrufbuch({ ergebnis: "fehler", schritt: "restic-backup" }) }, T);
    expect(mit(f, "widerrufbuch:fehlgeschlagen")).toMatchObject({ stufe: "kritisch" });
    const r = A.serverBefunde({ ...gesund(), widerrufbuch: widerrufbuch({ ergebnis: "ruecksprung", schritt: "vergleich" }) }, T);
    expect(mit(r, "widerrufbuch:ruecksprung")).toMatchObject({ stufe: "kritisch" });
    expect(mit(r, "widerrufbuch:ruecksprung").text).toMatch(/pausiert/);
    const v = A.serverBefunde({ ...gesund(), widerrufbuch: widerrufbuch({ ergebnis: "vergleich-fehlt" }) }, T);
    expect(mit(v, "widerrufbuch:vergleich-fehlt")).toMatchObject({ stufe: "kritisch" });
  });

  it("überfällig nach 150 Minuten; bei Fehler zählt der letzte Erfolg aus der Datei", () => {
    expect(A.serverBefunde({ ...gesund(), widerrufbuch: widerrufbuch({ zeit: vor(149 * MIN), letzte_erfolgreiche: vor(149 * MIN) }) }, T)).toEqual([]);
    expect(ids(A.serverBefunde({ ...gesund(), widerrufbuch: widerrufbuch({ zeit: vor(151 * MIN), letzte_erfolgreiche: vor(151 * MIN) }) }, T))).toEqual(["widerrufbuch:ueberfaellig"]);
    const b = A.serverBefunde({ ...gesund(), widerrufbuch: widerrufbuch({ ergebnis: "fehler", schritt: "x", zeit: vor(10 * MIN), letzte_erfolgreiche: vor(5 * H) }) }, T);
    expect(ids(b)).toEqual(["widerrufbuch:fehlgeschlagen", "widerrufbuch:ueberfaellig"]);
    const o = A.serverBefunde({ ...gesund(), widerrufbuch: widerrufbuch({ ergebnis: "fehler", schritt: "x", zeit: vor(10 * MIN), letzte_erfolgreiche: "" }) }, T);
    expect(ids(o)).toEqual(["widerrufbuch:fehlgeschlagen", "widerrufbuch:ueberfaellig"]);
  });

  it("Integritätsfehler: fehlende Bücher oder unvollständiger Nachweis trotz „ok“", () => {
    for (const m of [{ fehlend: 1 }, { buecher: 0 }, { nachweis: "check" }, { snapshot_id: "" }, { fehlend: undefined }]) {
      expect(ids(A.serverBefunde({ ...gesund(), widerrufbuch: widerrufbuch(m) }, T)), JSON.stringify(m)).toEqual(["widerrufbuch:integritaet"]);
    }
  });
});

describe("Meldungsarten: Wiederherstellungsprüfung", () => {
  it("fehlgeschlagene Probe des Servers und der Widerrufbücher: kritisch", () => {
    const a = A.serverBefunde({ ...gesund(), probe: probe({ ergebnis: "fehler", schritt: "manifest-abgleich" }) }, T);
    expect(mit(a, "wiederherstellungsprobe:fehlgeschlagen")).toMatchObject({ stufe: "kritisch" });
    const b = A.serverBefunde({ ...gesund(), widerrufbuchProbe: wbProbe({ ergebnis: "fehler", schritt: "rueckholung" }) }, T);
    expect(mit(b, "widerrufbuch-probe:fehlgeschlagen")).toMatchObject({ stufe: "kritisch" });
    const r = A.serverBefunde({ ...gesund(), widerrufbuchProbe: wbProbe({ ergebnis: "ruecksprung" }) }, T);
    expect(mit(r, "widerrufbuch-probe:ruecksprung")).toMatchObject({ stufe: "kritisch" });
  });

  it("Probe „ok“ mit Abweichungen, fehlenden Dateien oder ohne Gesundheitsnachweis ist ein Integritätsfehler", () => {
    for (const m of [{ abweichend: 1 }, { fehlend: 2 }, { ueberzaehlig: 1 }, { healthy: "nein" }, { gleich: 1900 }, { bestaende_lesbar: 5 }]) {
      expect(ids(A.serverBefunde({ ...gesund(), probe: probe(m) }, T)), JSON.stringify(m)).toEqual(["wiederherstellungsprobe:integritaet"]);
    }
    for (const m of [{ live_fehlend: 1 }, { gegenprobe_fehlend: 1 }, { vergleich: HEX("8") }, { neuester: "" }]) {
      expect(ids(A.serverBefunde({ ...gesund(), widerrufbuchProbe: wbProbe(m) }, T)), JSON.stringify(m)).toEqual(["widerrufbuch-probe:integritaet"]);
    }
  });

  it("Widerrufbuch-Probe mit mehreren Snapshots: gültige Gegenprobe wird akzeptiert, widersprüchliche Kombinationen bleiben kritisch", () => {
    for (const m of [
      { vergleich: HEX("8"), gegenprobe: "erkannt", gegenprobe_fehlend: 20 },
      { vergleich: HEX("8"), gegenprobe: "nicht-aussagekraeftig", gegenprobe_fehlend: 0 },
    ]) {
      expect(A.serverBefunde({ ...gesund(), widerrufbuchProbe: wbProbe(m) }, T), JSON.stringify(m)).toEqual([]);
    }
    for (const m of [
      { vergleich: HEX("8"), gegenprobe: "erkannt", gegenprobe_fehlend: 0 },
      { vergleich: HEX("8"), gegenprobe: "nicht-aussagekraeftig", gegenprobe_fehlend: 1 },
      { vergleich: HEX("8"), gegenprobe: "unbekannt", gegenprobe_fehlend: 0 },
      { vergleich: "" },
      { gegenprobe: "erkannt", gegenprobe_fehlend: 1 },
    ]) {
      expect(ids(A.serverBefunde({ ...gesund(), widerrufbuchProbe: wbProbe(m) }, T)), JSON.stringify(m)).toEqual(["widerrufbuch-probe:integritaet"]);
    }
  });

  it("monatliche Proben: überfällig erst nach 35 Tagen (Warnung); fehlende Datei nur Warnung", () => {
    expect(A.serverBefunde({ ...gesund(), probe: probe({ zeit: vor(34 * TAG) }) }, T)).toEqual([]);
    const b = A.serverBefunde({ ...gesund(), probe: probe({ zeit: vor(36 * TAG) }), widerrufbuchProbe: wbProbe({ zeit: vor(36 * TAG) }) }, T);
    expect(ids(b)).toEqual(["widerrufbuch-probe:ueberfaellig", "wiederherstellungsprobe:ueberfaellig"]);
    expect(b.every((x) => x.stufe === "warnung")).toBe(true);
    const f = A.serverBefunde({ ...gesund(), probe: fehlt }, T);
    expect(f).toMatchObject([{ id: "wiederherstellungsprobe:status-fehlt", stufe: "warnung" }]);
  });
});

describe("Meldungsarten: Sicherungsschlüssel (nur lesend, über sicherungsschluesselAblauf)", () => {
  const meld = (m) => ({ id: "sk-ablauf|bald|raum-1|mandant-geheim|datensicherung|abcd1234", art: "sk-ablauf-bald", stufe: "bald", raum: "raum-1", mandantId: "mandant-geheim",
    zweck: "datensicherung", kennung: "abcd1234", tageBis: 20, grund: null, text: "Langer Text der Quelle mit raum-1 und mandant-geheim", ...m });
  const erg = (...m) => ({ ok: true, stufe: "bald", epoche: { ok: true }, betriebe: [], unlesbar: 0, meldungen: m });

  it("bald und dringend: Warnung bzw. kritisch; dieselbe Kennung bei Eskalation", () => {
    const bald = A.schluesselBefunde(erg(meld()));
    const dringend = A.schluesselBefunde(erg(meld({ art: "sk-ablauf-dringend", stufe: "dringend", tageBis: 5 })));
    expect(bald).toHaveLength(1);
    expect(bald[0].stufe).toBe("warnung");
    expect(dringend[0].stufe).toBe("kritisch");
    expect(dringend[0].id).toBe(bald[0].id);
    expect(bald[0].text).toContain("abcd1234");
    expect(bald[0].text).toContain("20 Tagen");
  });

  it("unterbrochene Kette („fehlender“ Schlüssel): kritisch; Erneuerung blockiert: Warnung; unbekannt: Warnung", () => {
    const u = A.schluesselBefunde(erg(meld({ art: "sk-kette-unterbrochen", stufe: "unterbrochen", kennung: "abcd1234", tageBis: null })));
    expect(u[0]).toMatchObject({ stufe: "kritisch" });
    expect(u[0].id).toMatch(/^sk:unterbrochen:b[0-9a-f]{8}:datensicherung$/);
    expect(A.schluesselBefunde(erg(meld({ art: "sk-erneuerung-blockiert" })))[0].stufe).toBe("warnung");
    expect(A.schluesselBefunde(erg(meld({ art: "sk-ablauf-unbekannt", stufe: "unbekannt" })))[0].stufe).toBe("warnung");
    expect(A.schluesselBefunde({ ok: false, stufe: "unbekannt", grund: "ablage-nicht-lesbar", meldungen: [] })[0]).toMatchObject({ id: "sk:ablage-unbekannt", stufe: "warnung" });
  });

  it("keine Betriebskennung, kein Raum, kein Text der Quelle in Kennung oder Text; unzulässige Kennung wird nicht übernommen", () => {
    const b = A.schluesselBefunde(erg(meld(), meld({ art: "sk-kette-unterbrochen", kennung: "<script>x" })));
    const alles = JSON.stringify(b);
    for (const geheim of ["raum-1", "mandant-geheim", "Langer Text", "<script>"]) expect(alles).not.toContain(geheim);
    expect(b[1].text).toContain("kein wirksamer Sicherungsschlüssel");
  });

  it("zwei Betriebe: zwei Kennungen (Betriebsverweis unterscheidet); gleicher Betrieb gleich bei jedem Lauf", () => {
    const a = A.schluesselBefunde(erg(meld(), meld({ mandantId: "anderer" })));
    expect(new Set(ids(a)).size).toBe(2);
    expect(A.schluesselBefunde(erg(meld()))[0].id).toBe(A.schluesselBefunde(erg(meld()))[0].id);
  });

  it("Modul fehlt: Hinweis (bzw. Warnung bei Pflicht); Prüfung wirft: Warnung; nie „alles in Ordnung“ durch Schweigen", async () => {
    expect(A.schluesselBefunde(null)).toMatchObject([{ id: "sk:pruefung-nicht-verfuegbar", stufe: "hinweis" }]);
    expect(A.schluesselBefunde(null, { pflicht: true })[0].stufe).toBe("warnung");
    expect(await A.schluesselPruefen("/nicht/da.mjs")).toBeNull();
    expect(await A.schluesselPruefen(null)).toBeNull();
    const w = await A.schluesselPruefen(null, async () => { throw new Error("kaputt"); });
    expect(w).toEqual({ fehler: true });
    expect(A.schluesselBefunde(w)[0]).toMatchObject({ id: "sk:pruefung-fehlgeschlagen", stufe: "warnung" });
  });
});

describe("Keine Geheimnisse und kein Fremdtext in Meldungen", () => {
  it("Schrittname aus Fremdtext wird nicht übernommen; Kennungen, Pfade, Bild und Sicherungskennungen kommen nie vor", () => {
    const geheim = "GEHEIMES-PASSWORT-xyz";
    const s = { ...gesund(),
      sicherung: sicherung({ ergebnis: "fehler", schritt: "x\n<b>" + geheim, repo: "/srv/konto/" + geheim }),
      widerrufbuch: widerrufbuch({ ergebnis: "fehler", schritt: "restic-backup", host: geheim, repo: geheim }),
      probe: probe({ ergebnis: "fehler", schritt: "A".repeat(500) }) };
    const b = A.serverBefunde(s, T);
    const alles = JSON.stringify(b);
    expect(alles).not.toContain(geheim);
    expect(alles).not.toContain(HEX("4"));
    expect(alles).not.toContain(HEX("5"));
    expect(alles).not.toContain("/srv/konto");
    expect(mit(b, "sicherung:fehlgeschlagen").text).toContain("unbekannt");
    expect(alles).not.toMatch(/[\n\r<>]/);
  });
});

describe("Kennungen sind stabil und passen in den Zustand", () => {
  it("jede Kennung aller Befunde (auch aus feindlichen Eingaben) erfüllt das Kennungsmuster; sonst ginge der Zustand beim Lesen verloren", () => {
    const alle = [];
    const schlecht = (id) => ({ ...gesund(), sicherung: sicherung({ ergebnis: "fehler", schritt: id }), widerrufbuch: widerrufbuch({ ergebnis: "ruecksprung" }), probe: probe({ ergebnis: "fehler" }), widerrufbuchProbe: wbProbe({ ergebnis: "fehler" }) });
    alle.push(...A.serverBefunde(schlecht("A B"), T));
    alle.push(...A.serverBefunde({ sicherung: fehlt, letzte: unlesbar, widerrufbuch: unlesbar, probe: fehlt, widerrufbuchProbe: fehlt }, T));
    alle.push(...A.serverBefunde({ sicherung: sicherung({ dateien: 0, zeit: vor(99 * H), ergebnis: "warnung" }), letzte: fehlt, widerrufbuch: widerrufbuch({ fehlend: 3, zeit: vor(9 * H), letzte_erfolgreiche: "x" }),
      probe: probe({ abweichend: 3, zeit: vor(99 * TAG) }), widerrufbuchProbe: wbProbe({ live_fehlend: 1, zeit: vor(99 * TAG) }) }, T));
    const meld = (art, mehr = {}) => ({ art, raum: "Räum/ \n<>", mandantId: "M\u0000ß", zweck: "unbekannt", kennung: "ZZZZZZZZ", tageBis: -5, ...mehr });
    alle.push(...A.schluesselBefunde({ ok: true, meldungen: ["sk-ablauf-bald", "sk-ablauf-dringend", "sk-kette-unterbrochen", "sk-erneuerung-blockiert", "sk-ablauf-unbekannt", "was-anderes"].map((a) => meld(a)) }));
    alle.push(...A.schluesselBefunde({ ok: false, meldungen: [] }), ...A.schluesselBefunde(null), ...A.schluesselBefunde({ fehler: true }));
    expect(alle.length).toBeGreaterThan(20);
    for (const b of alle) {
      expect(b.id, b.id).toMatch(A.ID_MUSTER);
      expect(b.text, b.id).not.toMatch(/[\u0000-\u001f<>`$]/);
      expect(["hinweis", "warnung", "kritisch"]).toContain(b.stufe);
    }
    expect(new Set(alle.filter((b) => b.id.startsWith("sk:")).map((b) => b.id)).size, "Kennungen der Schlüssel unterscheiden sich je Art").toBeGreaterThan(3);
  });
});

describe("Entprellung", () => {
  const g = A.GRENZEN;
  const kr = (id = "x:a", m = {}) => ({ id, stufe: "kritisch", text: "Text " + id, ...m });
  const wa = (id = "x:w", m = {}) => ({ id, stufe: "warnung", text: "Text " + id, ...m });
  /** Lauf: entprellen und, wenn zustellbar, als zugestellt vermerken. */
  const lauf = (z, befunde, t, { zustellen = true } = {}) => {
    const e = A.entprellen(befunde, z, t, g);
    return { faellig: e.faellig, offen: e.offen, z: zustellen ? A.zugestellt(e.zustand, e.faellig, t) : e.zustand };
  };

  it("kritisch: sofort beim ersten Lauf, danach still", () => {
    let r = lauf(A.leererZustand(), [kr()], T);
    expect(r.faellig).toMatchObject([{ id: "x:a", art: "neu" }]);
    r = lauf(r.z, [kr()], T + 15 * MIN);
    expect(r.faellig).toEqual([]);
    r = lauf(r.z, [kr()], T + 10 * H);
    expect(r.faellig).toEqual([]);
    expect(r.offen[0]).toMatchObject({ id: "x:a", gemeldet: true, meldbar: true });
  });

  it("Erinnerung erst nach 24 h, dann wieder erst nach 24 h; fortbestehende Störung bleibt im Lagebericht sichtbar", () => {
    let r = lauf(A.leererZustand(), [kr()], T);
    r = lauf(r.z, [kr()], T + 24 * H - MIN);
    expect(r.faellig).toEqual([]);
    r = lauf(r.z, [kr()], T + 24 * H);
    expect(r.faellig).toMatchObject([{ art: "erinnerung" }]);
    r = lauf(r.z, [kr()], T + 24 * H + 15 * MIN);
    expect(r.faellig).toEqual([]);
    r = lauf(r.z, [kr()], T + 48 * H);
    expect(r.faellig).toMatchObject([{ art: "erinnerung" }]);
    expect(r.offen).toHaveLength(1);
  });

  it("Warnung: erst nach zweiter Beobachtung; ein Hinweis nie einzeln", () => {
    let r = lauf(A.leererZustand(), [wa(), { id: "x:h", stufe: "hinweis", text: "h" }], T);
    expect(r.faellig).toEqual([]);
    r = lauf(r.z, [wa(), { id: "x:h", stufe: "hinweis", text: "h" }], T + 15 * MIN);
    expect(r.faellig.map((f) => f.id)).toEqual(["x:w"]);
    expect(r.offen.find((o) => o.id === "x:h")).toMatchObject({ meldbar: false });
  });

  it("derselbe Beleg zählt nicht doppelt (derselbe Fehlerstand der Abholung ist eine Beobachtung)", () => {
    const b = (beleg) => [wa("x:b", { beleg, bestaetigung: 2 })];
    let r = lauf(A.leererZustand(), b("2026-12-15T05:27:26Z"), T);
    r = lauf(r.z, b("2026-12-15T05:27:26Z"), T + 15 * MIN);
    r = lauf(r.z, b("2026-12-15T05:27:26Z"), T + 30 * MIN);
    expect(r.faellig).toEqual([]);
    r = lauf(r.z, b("2026-12-15T06:27:26Z"), T + 60 * MIN);
    expect(r.faellig).toMatchObject([{ art: "neu" }]);
  });

  it("Eskalation (Warnung -> kritisch) meldet sofort neu, ohne Erinnerungsfrist", () => {
    let r = lauf(A.leererZustand(), [wa("x:e")], T);
    r = lauf(r.z, [wa("x:e")], T + 15 * MIN);
    expect(r.faellig).toHaveLength(1);
    r = lauf(r.z, [kr("x:e")], T + 30 * MIN);
    expect(r.faellig).toMatchObject([{ id: "x:e", art: "eskaliert", stufe: "kritisch" }]);
    r = lauf(r.z, [kr("x:e")], T + 45 * MIN);
    expect(r.faellig).toEqual([]);
  });

  it("Entwarnung einmal nach zwei ruhigen Läufen; nie gemeldete Störung verschwindet ohne Entwarnung", () => {
    let r = lauf(A.leererZustand(), [kr()], T);
    r = lauf(r.z, [], T + 2 * H);
    expect(r.faellig).toEqual([]);
    r = lauf(r.z, [], T + 2 * H + 15 * MIN);
    expect(r.faellig).toMatchObject([{ id: "x:a", art: "behoben" }]);
    r = lauf(r.z, [], T + 2 * H + 30 * MIN);
    expect(r.faellig).toEqual([]);
    expect(Object.keys(r.z.befunde)).toEqual([]);
    // nie gemeldet (Warnung nur einmal gesehen)
    let w = lauf(A.leererZustand(), [wa()], T);
    w = lauf(w.z, [], T + 15 * MIN);
    w = lauf(w.z, [], T + 30 * MIN);
    expect(w.faellig).toEqual([]);
    expect(Object.keys(w.z.befunde)).toEqual([]);
  });

  it("Flattern: dieselbe Kennung höchstens einmal je Stunde (Meldung und Entwarnung zählen), die Störung bleibt sichtbar", () => {
    let r = lauf(A.leererZustand(), [kr()], T);                       // neu
    r = lauf(r.z, [], T + 15 * MIN);
    r = lauf(r.z, [], T + 30 * MIN);                                   // Entwarnung wartet (Sperre 1 h seit Meldung)
    expect(r.faellig).toEqual([]);
    r = lauf(r.z, [kr()], T + 45 * MIN);                               // kehrt zurück, bevor entwarnt wurde: gilt als fortbestehend
    expect(r.faellig).toEqual([]);
    expect(r.offen[0]).toMatchObject({ gemeldet: true });
    // entwarnt und sofort wieder da
    let f = lauf(A.leererZustand(), [kr("x:f")], T);
    f = lauf(f.z, [], T + 61 * MIN);
    f = lauf(f.z, [], T + 62 * MIN);
    expect(f.faellig).toMatchObject([{ art: "behoben" }]);
    f = lauf(f.z, [kr("x:f")], T + 63 * MIN);
    expect(f.faellig, "innerhalb einer Stunde nach der Entwarnung keine neue Meldung").toEqual([]);
    expect(f.offen[0]).toMatchObject({ id: "x:f", meldbar: true, gemeldet: false });
    f = lauf(f.z, [kr("x:f")], T + 62 * MIN + H + MIN);
    expect(f.faellig).toMatchObject([{ art: "neu" }]);
  });

  it("Zustellung gescheitert: nichts gilt als gemeldet, derselbe Lauf wiederholt die Meldung", () => {
    let r = lauf(A.leererZustand(), [kr()], T, { zustellen: false });
    expect(r.faellig).toHaveLength(1);
    r = lauf(r.z, [kr()], T + 15 * MIN, { zustellen: false });
    expect(r.faellig).toMatchObject([{ art: "neu" }]);
    r = lauf(r.z, [kr()], T + 30 * MIN);
    expect(r.faellig).toMatchObject([{ art: "neu" }]);
    r = lauf(r.z, [kr()], T + 45 * MIN);
    expect(r.faellig).toEqual([]);
  });

  it("Entwarnung, deren Zustellung scheitert, wird wiederholt (der Betreiber soll das Ende erfahren)", () => {
    let r = lauf(A.leererZustand(), [kr()], T);
    r = lauf(r.z, [], T + 2 * H);
    r = lauf(r.z, [], T + 3 * H, { zustellen: false });
    expect(r.faellig).toMatchObject([{ art: "behoben" }]);
    r = lauf(r.z, [], T + 4 * H);
    expect(r.faellig).toMatchObject([{ art: "behoben" }]);
  });

  it("Zustand aus Datei: Unbrauchbares wird verworfen und gemeldet, Brauchbares bleibt; Ids mit Zeichenmüll fallen heraus", () => {
    expect(A.zustandNormalisieren(undefined)).toMatchObject({ verworfen: false });
    expect(A.zustandNormalisieren("kaputt")).toMatchObject({ verworfen: true });
    expect(A.zustandNormalisieren({ version: 99 })).toMatchObject({ verworfen: true });
    const roh = { version: 1, lauf: 3, befunde: { "x:a": { stufe: "kritisch", text: "T", seit: 5, folge: 2, gemeldetAm: 7, gemeldetStufe: "kritisch" }, "BÖSE ID\n": { stufe: "kritisch" }, "x:b": { stufe: "gefaehrlich" } } };
    const n = A.zustandNormalisieren(roh);
    expect(n.verworfen).toBe(true);
    expect(Object.keys(n.zustand.befunde)).toEqual(["x:a"]);
    expect(n.zustand.befunde["x:a"]).toMatchObject({ folge: 2, gemeldetAm: 7 });
  });
});

describe("Nachricht", () => {
  const f = (art, id, stufe = "kritisch") => ({ id, art, stufe, text: "Text zu " + id, seit: T - H });
  it("Sammelnachricht je Lauf: neue, erinnerte und behobene getrennt; Betreff nennt Zahl und Kritisches", () => {
    const n = A.nachrichtBauen({ faellig: [f("neu", "a:1"), f("neu", "a:2", "warnung"), f("erinnerung", "a:3"), f("behoben", "a:4")], jetzt: T, quelle: "server", kanaele: { mail: { letzterErfolg: T - H, fehlerFolge: 0 } } });
    expect(n.betreff).toMatch(/^\[CENTRIC\] Sicherungsalarm \(Server\): 3 Meldungen \(2 kritisch\), 1 behoben$/);
    for (const abschnitt of ["NEU", "ERINNERUNG (besteht fort)", "BEHOBEN"]) expect(n.text).toContain(abschnitt);
    expect(n.text).toContain("Kennung: a:1");
    expect(n.text).toContain("Meldeweg mail: letzter Erfolg");
    expect(n.text).toContain("docs/BETRIEB-SICHERUNGSALARM.md");
  });

  it("Tageslagebericht nennt auch bereits gemeldete Störungen und „alles in Ordnung“", () => {
    const leer = A.nachrichtBauen({ faellig: [], offen: [], jetzt: T, quelle: "server", tagesbericht: true });
    expect(leer.betreff).toContain("Tageslagebericht: alles in Ordnung");
    const offen = [{ id: "a:1", stufe: "kritisch", text: "gemeldet und besteht fort", seit: T - 30 * H }];
    const n = A.nachrichtBauen({ faellig: [], offen, jetzt: T, quelle: "server", tagesbericht: true });
    expect(n.betreff).toContain("Tageslagebericht: 1 offen");
    expect(n.text).toContain("gemeldet und besteht fort");
  });

  it("Zahl der Zeilen ist begrenzt", () => {
    const viele = Array.from({ length: 50 }, (_, i) => f("neu", "v:" + i));
    const n = A.nachrichtBauen({ faellig: viele, jetzt: T, quelle: "server" });
    expect(n.text).toContain("... und 30 weitere");
    expect(n.text.split("\n").length).toBeLessThan(80);
  });
});

/* ------------------------------------------------------------ Läufe mit Dateien und Kanälen */

let dir;
beforeEach(async () => {
  dir = await mkdtemp(path.join(tmpdir(), "sicherung-alarm-"));
  await mkdir(path.join(dir, "status"));
  await mkdir(path.join(dir, "z"));
});
afterEach(async () => { await rm(dir, { recursive: true, force: true }); });

const schreibe = (name, daten) => writeFile(path.join(dir, "status", name), typeof daten === "string" ? daten : JSON.stringify(daten));
async function statusSchreiben(s = {}) {
  const alle = { ...gesund(), ...s };
  const dateien = { sicherung: "status.json", letzte: "letzte-erfolgreiche.json", widerrufbuch: "widerrufbuch-status.json", probe: "probe-status.json", widerrufbuchProbe: "widerrufbuch-probe-status.json" };
  for (const [k, name] of Object.entries(dateien)) {
    const v = alle[k];
    if (v.zustand === "ok") await schreibe(name, v.daten);
    else if (v.zustand === "unlesbar") await schreibe(name, "{kaputt");
    else await rm(path.join(dir, "status", name), { force: true });
  }
}
/** Kanal, der aufzeichnet; `ausfall` steuert Erfolg. */
function kanal(name, steuer = { aus: false }) {
  const k = { name, gesendet: [], async pruefen() { return steuer.aus ? { ok: false, klasse: "ausfall" } : { ok: true }; }, async senden(n) { if (steuer.aus) return { ok: false, klasse: "temporaer" }; k.gesendet.push(n); return { ok: true }; } };
  return k;
}
/* Der Tageslagebericht (ab 06:00 UTC) ist außer in seiner eigenen Prüfung ausgeschaltet, damit die Zählungen eindeutig sind. */
const OHNE_TAGESBERICHT = { ...A.GRENZEN, tagesberichtStundeUtc: 23 };
const sLauf = (mehr = {}) => A.serverLauf({ statusVerz: path.join(dir, "status"), zustandVerz: path.join(dir, "z"), jetzt: T, g: OHNE_TAGESBERICHT, ...mehr });
const lesen = async (n) => JSON.parse(await readFile(path.join(dir, "z", n), "utf8"));

describe("Serverlauf: Zustellung und Kanalausfall", () => {
  it("Störung wird einmal per Mail gemeldet, nicht bei jedem Lauf", async () => {
    await statusSchreiben({ sicherung: sicherung({ ergebnis: "fehler", schritt: "restic-backup", zeit: vor(10 * MIN) }) });
    const m = kanal("mail");
    const r1 = await sLauf({ kanaele: [m], senden: true });
    expect(r1.rc).toBe(0);
    expect(m.gesendet).toHaveLength(1);
    expect(m.gesendet[0].betreff).toContain("1 Meldung (1 kritisch)");
    expect((await lesen("lagebericht.json")).offen[0], "nach der Zustellung gilt sie als gemeldet").toMatchObject({ id: "sicherung:fehlgeschlagen", gemeldet: true });
    await sLauf({ kanaele: [m], senden: true, jetzt: T + 15 * MIN });
    await sLauf({ kanaele: [m], senden: true, jetzt: T + 30 * MIN });
    expect(m.gesendet).toHaveLength(1);
  });

  it("Mailausfall verliert nichts: ungemeldet, im Lagebericht, später zugestellt; Kanal wird als gestört erkannt", async () => {
    await statusSchreiben({ sicherung: sicherung({ ergebnis: "fehler", schritt: "restic-backup", zeit: vor(10 * MIN) }) });
    const GX = { ...OHNE_TAGESBERICHT, widerrufbuchMaxMin: 100000 }; // der Zeitablauf des Tests soll keine Überfälligkeit erzeugen
    const steuer = { aus: true };
    const m = kanal("mail", steuer);
    let t = T;
    for (let i = 0; i < 4; i++) {
      const r = await sLauf({ kanaele: [m], senden: true, jetzt: t, g: GX });
      expect(r.rc, "alle Kanäle ausgefallen: Rückgabe 3").toBe(3);
      t += 15 * MIN;
    }
    const lb = await lesen("lagebericht.json");
    expect(lb.ungemeldet).toContain("sicherung:fehlgeschlagen");
    expect(lb.kanaele.mail.fehlerFolge, "der vierte Lauf liegt im Rückzug (höchstens stündlich neu versuchen)").toBe(3);
    expect(lb.aeltesteUngemeldet).toBe(iso(T));
    expect(lb.offen.map((o) => o.id)).toContain("alarmweg:mail-gestoert");
    // Mail kommt zurück: die alte Störung geht hinaus, dazu der Hinweis auf den gestörten Weg
    steuer.aus = false;
    t += 40 * MIN;
    const r = await sLauf({ kanaele: [m], senden: true, jetzt: t, g: GX });
    expect(r.rc).toBe(0);
    expect(m.gesendet).toHaveLength(1);
    expect(m.gesendet[0].text).toContain("sicherung:fehlgeschlagen");
    expect(m.gesendet[0].text).toContain("alarmweg:mail-gestoert");
    expect((await lesen("lagebericht.json")).ungemeldet).toEqual([]);
    // danach: der Mailweg gilt als gesund, der Hinweis wird entwarnt
    await sLauf({ kanaele: [m], senden: true, jetzt: t + 15 * MIN, g: GX });
    expect(m.gesendet, "Flattergrenze: die Entwarnung wartet eine Stunde nach der Meldung").toHaveLength(1);
    await sLauf({ kanaele: [m], senden: true, jetzt: t + 62 * MIN, g: GX });
    await sLauf({ kanaele: [m], senden: true, jetzt: t + 77 * MIN, g: GX });
    const letzte = m.gesendet.at(-1);
    expect(letzte.text).toContain("BEHOBEN");
    expect(letzte.text).toContain("alarmweg:mail-gestoert");
  });

  it("Trockenlauf sendet nichts, schreibt aber Zustand und Lagebericht (modus trocken, nichts „gemeldet“)", async () => {
    await statusSchreiben({ sicherung: sicherung({ ergebnis: "fehler", schritt: "x", zeit: vor(10 * MIN) }) });
    const m = kanal("mail");
    await sLauf({ kanaele: [m], senden: false });
    expect(m.gesendet).toEqual([]);
    const lb = await lesen("lagebericht.json");
    expect(lb.modus).toBe("trocken");
    expect(lb.offen[0]).toMatchObject({ id: "sicherung:fehlgeschlagen", meldbar: true, gemeldet: false });
    expect(lb.ungemeldet).toEqual(["sicherung:fehlgeschlagen"]);
  });

  it("Tagesgrenze für Mails: darüber nichts mehr, nichts gilt als gemeldet, Lagebericht zeigt „begrenzt“", async () => {
    const m = kanal("mail");
    let t = T;
    // je Lauf eine neue Störung, jede einzeln meldbar
    const g = { ...A.GRENZEN, mailsProTag: 3, mailReserve: 0 };
    for (let i = 0; i < 4; i++) {
      await statusSchreiben({ sicherung: sicherung({ ergebnis: "fehler", schritt: "s" + i, zeit: vor(10 * MIN) }), widerrufbuch: widerrufbuch({ ergebnis: i % 2 ? "fehler" : "ruecksprung", schritt: "w" + i }) });
      await sLauf({ kanaele: [m], senden: true, jetzt: t, g });
      t += 15 * MIN;
      await statusSchreiben();
      await sLauf({ kanaele: [m], senden: true, jetzt: t, g });
      t += 15 * MIN;
    }
    expect(m.gesendet.length).toBeLessThanOrEqual(3);
    const lb = await lesen("lagebericht.json");
    expect(lb.kanaele.mail.begrenzt).toBe(true);
  });

  it("Tageslagebericht: einmal je Tag ab 06:00 UTC, auch bei Ruhe; bei Mailfehler am nächsten Lauf erneut", async () => {
    const steuer = { aus: true };
    const m = kanal("mail", steuer);
    const t0 = Date.parse("2026-12-15T05:50:00Z");
    // Die Statusdateien sind zu jedem Lauf frisch (sonst würden sie im Lauf der Zeit selbst überfällig).
    const lauf = async (t) => {
      const bei = (ms) => iso(t - ms);
      await statusSchreiben({ sicherung: sicherung({ zeit: bei(3 * H) }), letzte: letzte({ zeit: bei(3 * H) }), widerrufbuch: widerrufbuch({ zeit: bei(10 * MIN), letzte_erfolgreiche: bei(10 * MIN) }),
        probe: probe({ zeit: bei(2 * TAG) }), widerrufbuchProbe: wbProbe({ zeit: bei(2 * TAG) }) });
      return sLauf({ kanaele: [m], senden: true, jetzt: t, g: A.GRENZEN });
    };
    await lauf(t0);
    expect(m.gesendet, "vor 06:00 UTC nichts").toEqual([]);
    const r1 = await lauf(t0 + 15 * MIN);
    expect(r1.rc, "Mail gestört: Tageslagebericht gescheitert").toBe(3);
    steuer.aus = false;
    await lauf(t0 + 30 * MIN);
    expect(m.gesendet).toHaveLength(1);
    expect(m.gesendet[0].betreff).toContain("Tageslagebericht: ");
    expect(m.gesendet[0].betreff).toContain("alles in Ordnung");
    await lauf(t0 + 45 * MIN);
    await lauf(t0 + 10 * H);
    expect(m.gesendet, "am selben Tag nur einer").toHaveLength(1);
    await lauf(t0 + 24 * H + 15 * MIN);
    expect(m.gesendet).toHaveLength(2);
  });

  it("Probe: genau eine gekennzeichnete Mail, ändert keine Meldungslage", async () => {
    await statusSchreiben({ sicherung: sicherung({ ergebnis: "fehler", schritt: "x", zeit: vor(10 * MIN) }) });
    const m = kanal("mail");
    await sLauf({ kanaele: [m], senden: true, probe: true });
    expect(m.gesendet).toHaveLength(1);
    expect(m.gesendet[0].betreff).toContain("Probemeldung");
    expect(m.gesendet[0].text).toContain("Es liegt keine Störung vor");
    expect(m.gesendet[0].text).not.toContain("sicherung:fehlgeschlagen");
    const r = await sLauf({ kanaele: [m], senden: true, jetzt: T + 15 * MIN });
    expect(r.faellig.map((f) => f.id), "die echte Störung ist durch die Probe nicht als gemeldet verbucht").toEqual(["sicherung:fehlgeschlagen"]);
  });

  it("Zustand unlesbar: neu begonnen, gemeldet, Datei nicht still gelöscht", async () => {
    await statusSchreiben();
    await writeFile(path.join(dir, "z", "zustand.json"), "{kaputt");
    const r = await sLauf({ kanaele: [kanal("mail")], senden: true });
    expect(r.befunde.map((b) => b.id)).toContain("alarmweg:zustand-unlesbar");
    expect(JSON.parse(await readFile(path.join(dir, "z", "zustand.json"), "utf8")).version).toBe(1);
  });

  it("Schlüssel im Lauf: bald ablaufend wird als Warnung nach zwei Läufen gemeldet", async () => {
    await statusSchreiben();
    const m = kanal("mail");
    const ersatz = async () => ({ ok: true, epoche: { ok: true }, meldungen: [{ art: "sk-ablauf-bald", raum: "r", mandantId: "m", zweck: "datensicherung", kennung: "0a1b2c3d", tageBis: 12 }] });
    await sLauf({ kanaele: [m], senden: true, schluesselErsatz: ersatz });
    expect(m.gesendet).toEqual([]);
    await sLauf({ kanaele: [m], senden: true, schluesselErsatz: ersatz, jetzt: T + 15 * MIN });
    expect(m.gesendet).toHaveLength(1);
    expect(m.gesendet[0].text).toContain("0a1b2c3d");
    expect(m.gesendet[0].text).not.toMatch(/mandant|raum-/);
  });

  it("Lagebericht enthält keine Adresse, keinen Schlüssel, nichts aus der Statusdatei außer festen Feldern", async () => {
    await statusSchreiben({ sicherung: sicherung({ ergebnis: "fehler", schritt: "restic-backup", zeit: vor(10 * MIN), snapshot_id: HEX("a") }) });
    await sLauf({ kanaele: [kanal("mail")], senden: true });
    const roh = await readFile(path.join(dir, "z", "lagebericht.json"), "utf8");
    for (const s of [HEX("a"), HEX("5"), "sha256:", "betreiber@", "centric-sicherung-2026"]) expect(roh).not.toContain(s);
    const p = A.lageberichtPruefen(JSON.parse(roh));
    expect(p.ok).toBe(true);
  });
});

/* ------------------------------------------------------------ Lenovo */

const bericht = (m = {}) => ({ version: 1, art: "sicherung-lagebericht", zeit: vor(5 * MIN), lauf: 7, modus: "scharf", offen: [],
  kanaele: { mail: { letzterErfolg: vor(3 * H), fehlerFolge: 0, begrenzt: false } }, ungemeldet: [], aeltesteUngemeldet: null, ...m });
const abholung = (m = {}) => ({ zeit: vor(20 * MIN), ergebnis: "ok", meldung: "neueste Sicherung 10 Minuten alt", letzte_erfolgreiche: vor(20 * MIN), sicherungen: 13, ...m });
const lb = (b) => ok(b);
const lBef = (o = {}, t = T) => A.lenovoBefunde({ abholung: ok(abholung()), lagebericht: lb(bericht()), abruf: "ok", timer: "aktiv", erwartet: true, ...o }, t);

describe("Lenovo: eigene Abholung", () => {
  it("alles in Ordnung: keine Befunde", () => { expect(lBef()).toEqual([]); });

  it("fehlgeschlagene Abholung: Meldung erst nach zwei verschiedenen Läufen (Beleg), Integritätsfehler sofort", () => {
    const f = lBef({ abholung: ok(abholung({ ergebnis: "fehler", meldung: "Abruf fehlgeschlagen" })) });
    expect(mit(f, "abholung:fehlgeschlagen")).toMatchObject({ stufe: "kritisch", beleg: vor(20 * MIN), bestaetigung: 2 });
    const i = lBef({ abholung: ok(abholung({ ergebnis: "fehler", meldung: "2 Dateien mit falscher Prüfsumme" })) });
    expect(mit(i, "abholung:integritaet")).toMatchObject({ stufe: "kritisch" });
    expect(mit(i, "abholung:integritaet").bestaetigung).toBeUndefined();
    const w = lBef({ abholung: ok(abholung({ ergebnis: "fehler", meldung: "1 Dateien auf dem Server weichen von der geholten Fassung ab" })) });
    expect(ids(w)).toContain("abholung:integritaet");
  });

  it("veraltete Sicherung, überfällige Abholung (6 h), fehlende oder unlesbare Statusdatei, Zeitgeber aus", () => {
    expect(ids(lBef({ abholung: ok(abholung({ ergebnis: "veraltet", meldung: "neueste Sicherung ist 200 Minuten alt" })) }))).toContain("abholung:veraltet");
    expect(lBef({ abholung: ok(abholung({ zeit: vor(359 * MIN), letzte_erfolgreiche: vor(359 * MIN) })) })).toEqual([]);
    expect(ids(lBef({ abholung: ok(abholung({ zeit: vor(361 * MIN), letzte_erfolgreiche: vor(361 * MIN) })) }))).toEqual(["abholung:ueberfaellig"]);
    expect(ids(lBef({ abholung: fehlt }))).toEqual(["abholung:status-fehlt"]);
    expect(ids(lBef({ abholung: unlesbar }))).toEqual(["abholung:status-unlesbar"]);
    expect(ids(lBef({ timer: "aus" }))).toEqual(["abholung:timer-aus"]);
    expect(lBef({ timer: "unbekannt" })).toEqual([]);
  });
});

describe("Lenovo: Toter-Mann und „Alarmweg selbst gestört“", () => {
  it("Lagebericht frisch: ruhig; nach 45 Minuten ohne neuen Bericht: ausgeblieben", () => {
    expect(lBef({ lagebericht: lb(bericht({ zeit: vor(44 * MIN) })) })).toEqual([]);
    const b = lBef({ lagebericht: lb(bericht({ zeit: vor(46 * MIN) })) });
    expect(mit(b, "lagebericht:ausgeblieben")).toMatchObject({ stufe: "kritisch", bestaetigung: 2 });
  });

  it("Abruf scheitert: kritisch (nach zwei Läufen); bei noch nicht eingerichtetem Bericht nur Hinweis", () => {
    expect(mit(lBef({ abruf: "fehler" }), "lagebericht:abruf-fehlgeschlagen")).toMatchObject({ stufe: "kritisch", bestaetigung: 2 });
    expect(mit(lBef({ abruf: "fehler", erwartet: false }), "lagebericht:abruf-fehlgeschlagen").stufe).toBe("hinweis");
    expect(mit(lBef({ lagebericht: fehlt, abruf: "ok" }), "lagebericht:fehlt").stufe).toBe("kritisch");
    expect(mit(lBef({ lagebericht: fehlt, abruf: "ok", erwartet: false }), "lagebericht:fehlt").stufe).toBe("hinweis");
  });

  it("Lagebericht manipuliert oder kaputt: ungültig, kritisch; nichts aus ihm wird gespiegelt", () => {
    for (const roh of [{ ...bericht(), version: 2 }, { ...bericht(), zeit: "heute" }, { ...bericht(), zeit: iso(T + 5 * H) }, { ...bericht(), offen: "x" },
      { ...bericht(), offen: [{ id: "A B", stufe: "kritisch", text: "x" }] }, { ...bericht(), offen: [{ id: "a:b", stufe: "schlimm", text: "x" }] }, "text", null]) {
      const b = lBef({ lagebericht: lb(roh) });
      expect(ids(b), JSON.stringify(roh)).toEqual(["lagebericht:ungueltig"]);
    }
    expect(ids(lBef({ lagebericht: unlesbar }))).toEqual(["lagebericht:ungueltig"]);
  });

  it("Befunde des Servers werden gespiegelt (zweiter Weg), Texte bereinigt: keine Steuerzeichen, kein Befehlsmüll, begrenzt", () => {
    const boese = "Störung $(rm -rf ~) `x` \n\u001b[31m <script>alert(1)</script> " + "A".repeat(1000);
    const b = lBef({ lagebericht: lb(bericht({ offen: [
      { id: "sicherung:fehlgeschlagen", stufe: "kritisch", text: boese, seit: vor(H), meldbar: true, gemeldet: true },
      { id: "sicherung:warnung", stufe: "warnung", text: "noch nicht bestätigt", seit: vor(H), meldbar: false, gemeldet: false }] })) });
    expect(ids(b)).toEqual(["server/sicherung:fehlgeschlagen"]);
    const t = b[0].text;
    expect(t.length).toBeLessThanOrEqual(240);
    expect(t).not.toMatch(/[$`<>\u001b\n]/);
    expect(b[0].stufe).toBe("kritisch");
  });

  it("Mailweg gestört (Fehler in Folge oder lange Ungemeldetes): kritisch; ohne Erfolg seit 26 h: Warnung; im Trockenlauf nur Hinweis", () => {
    const gest = lBef({ lagebericht: lb(bericht({ kanaele: { mail: { letzterErfolg: vor(3 * H), fehlerFolge: 3, begrenzt: false } } })) });
    expect(mit(gest, "alarmweg:mail-gestoert")).toMatchObject({ stufe: "kritisch" });
    const lang = lBef({ lagebericht: lb(bericht({ ungemeldet: ["sicherung:fehlgeschlagen"], aeltesteUngemeldet: vor(45 * MIN) })) });
    expect(ids(lang)).toContain("alarmweg:mail-gestoert");
    const kurz = lBef({ lagebericht: lb(bericht({ ungemeldet: ["sicherung:fehlgeschlagen"], aeltesteUngemeldet: vor(10 * MIN) })) });
    expect(ids(kurz)).toEqual([]);
    expect(mit(lBef({ lagebericht: lb(bericht({ kanaele: { mail: { letzterErfolg: vor(27 * H), fehlerFolge: 0, begrenzt: false } } })) }), "alarmweg:mail-ohne-erfolg")).toMatchObject({ stufe: "warnung", bestaetigung: 4 });
    expect(ids(lBef({ lagebericht: lb(bericht({ kanaele: { mail: { letzterErfolg: null, fehlerFolge: 0, begrenzt: false } } })) }))).toEqual(["alarmweg:mail-ohne-erfolg"]);
    expect(ids(lBef({ lagebericht: lb(bericht({ modus: "trocken", kanaele: { mail: { letzterErfolg: null, fehlerFolge: 9, begrenzt: false } } })) }))).toEqual(["alarmweg:server-trockenlauf"]);
    expect(mit(lBef({ lagebericht: lb(bericht({ kanaele: { mail: { letzterErfolg: vor(H), fehlerFolge: 0, begrenzt: true } } })) }), "alarmweg:mail-begrenzt").stufe).toBe("warnung");
  });

  it("der gestörte Mailweg wird nicht doppelt gemeldet (Lenovo spiegelt die Meldung des Servers dazu nicht noch einmal)", () => {
    const b = lBef({ lagebericht: lb(bericht({ kanaele: { mail: { letzterErfolg: vor(H), fehlerFolge: 5, begrenzt: false } },
      offen: [{ id: "alarmweg:mail-gestoert", stufe: "kritisch", text: "Mailweg gestört", seit: vor(H), meldbar: true, gemeldet: false }] })) });
    expect(ids(b)).toEqual(["alarmweg:mail-gestoert"]);
  });
});

describe("Lenovolauf: lokale Kanäle", () => {
  const lLauf = async (mehr = {}) => {
    await writeFile(path.join(dir, "abholung.json"), JSON.stringify(abholung()));
    await writeFile(path.join(dir, "lagebericht.json"), JSON.stringify(bericht()));
    return A.lenovoLauf({ abholungStatus: path.join(dir, "abholung.json"), lageberichtDatei: path.join(dir, "lagebericht.json"), zustandVerz: path.join(dir, "l"), abruf: "ok", timer: "aktiv", erwartet: true, jetzt: T, senden: true, ...mehr });
  };

  it("Ruhe: nichts gesendet, Betriebsstatus und Offen-Datei werden geschrieben", async () => {
    const k = [kanal("datei"), kanal("fenster")];
    const r = await lLauf({ kanaele: k });
    expect(r.rc).toBe(0);
    expect(k[0].gesendet).toEqual([]);
    expect(await readFile(path.join(dir, "l", "OFFEN.md"), "utf8")).toContain("Keine offenen Störungen");
    expect(JSON.parse(await readFile(path.join(dir, "l", "betriebsstatus.json"), "utf8"))).toMatchObject({ rolle: "lenovo", offen: [] });
  });

  it("Der Server meldet nicht mehr: beide lokalen Kanäle bekommen die Meldung, ohne dass der Mailweg beteiligt ist", async () => {
    await writeFile(path.join(dir, "abholung.json"), JSON.stringify(abholung()));
    await writeFile(path.join(dir, "lagebericht.json"), JSON.stringify(bericht({ zeit: vor(2 * H) })));
    const k = [kanal("datei"), kanal("fenster")];
    const arg = { abholungStatus: path.join(dir, "abholung.json"), lageberichtDatei: path.join(dir, "lagebericht.json"), zustandVerz: path.join(dir, "l"), abruf: "ok", timer: "aktiv", erwartet: true, senden: true, kanaele: k };
    await A.lenovoLauf({ ...arg, jetzt: T });          // erste Beobachtung (zwei nötig)
    expect(k[1].gesendet).toEqual([]);
    const r = await A.lenovoLauf({ ...arg, jetzt: T + 15 * MIN });
    expect(r.zugestellt).toBe(true);
    for (const kk of k) expect(kk.gesendet).toHaveLength(1);
    expect(k[1].gesendet[0].text).toContain("lagebericht:ausgeblieben");
    // und keine weitere Meldung bei unverändertem Zustand
    await A.lenovoLauf({ ...arg, jetzt: T + 30 * MIN });
    expect(k[1].gesendet).toHaveLength(1);
    expect(await readFile(path.join(dir, "l", "OFFEN.md"), "utf8")).toContain("lagebericht:ausgeblieben");
  });

  it("Ein lokaler Kanal fällt aus: der andere trägt; nach drei Fehlern wird der Ausfall selbst gemeldet", async () => {
    await writeFile(path.join(dir, "abholung.json"), JSON.stringify(abholung({ ergebnis: "fehler", meldung: "1 Dateien mit falscher Prüfsumme" })));
    await writeFile(path.join(dir, "lagebericht.json"), JSON.stringify(bericht()));
    const aus = { aus: true };
    const datei = kanal("datei");
    const fenster = kanal("fenster", aus);
    const arg = { abholungStatus: path.join(dir, "abholung.json"), lageberichtDatei: path.join(dir, "lagebericht.json"), zustandVerz: path.join(dir, "l"), abruf: "ok", timer: "aktiv", erwartet: true, senden: true, kanaele: [datei, fenster] };
    let r = await A.lenovoLauf({ ...arg, jetzt: T });
    expect(r.zugestellt, "ein Kanal reicht").toBe(true);
    expect(datei.gesendet).toHaveLength(1);
    for (let i = 1; i <= 3; i++) r = await A.lenovoLauf({ ...arg, jetzt: T + i * 15 * MIN });
    expect(r.offen.map((o) => o.id)).toContain("alarmweg:fenster-gestoert");
    expect(datei.gesendet.at(-1).text).toContain("alarmweg:fenster-gestoert");
  });

  it("Alle lokalen Kanäle fallen aus: Rückgabe 3, nichts als gemeldet verbucht, nächster Lauf versucht es erneut", async () => {
    await writeFile(path.join(dir, "abholung.json"), JSON.stringify(abholung({ ergebnis: "fehler", meldung: "1 Dateien mit falscher Prüfsumme" })));
    await writeFile(path.join(dir, "lagebericht.json"), JSON.stringify(bericht()));
    const aus = { aus: true };
    const k = [kanal("datei", aus), kanal("fenster", aus)];
    const arg = { abholungStatus: path.join(dir, "abholung.json"), lageberichtDatei: path.join(dir, "lagebericht.json"), zustandVerz: path.join(dir, "l"), abruf: "ok", timer: "aktiv", erwartet: true, senden: true, kanaele: k };
    expect((await A.lenovoLauf({ ...arg, jetzt: T })).rc).toBe(3);
    aus.aus = false;
    const r = await A.lenovoLauf({ ...arg, jetzt: T + 15 * MIN });
    expect(r.rc).toBe(0);
    expect(k[0].gesendet[0].text).toContain("abholung:integritaet");
    expect(await readFile(path.join(dir, "l", "OFFEN.md"), "utf8")).toContain("abholung:integritaet");
  });

  it("Die Meldungsdatei bekommt Zeilen ohne Befehlszeichen; das Fenster setzt Titel und Text nie in die Befehlszeile", async () => {
    const d = A.dateiKanal({ verz: path.join(dir, "m") });
    expect((await d.senden({ betreff: "[CENTRIC] Test", text: "a\nb\n" }, T)).ok).toBe(true);
    expect(await readFile(path.join(dir, "m", "meldungen.log"), "utf8")).toContain("[CENTRIC] Test");
    expect((await stat(path.join(dir, "m", "meldungen.log"))).mode & 0o777).toBe(0o600);
    const aufrufe = [];
    const f = A.fensterKanal({ programm: "ps-attrappe", ausfuehren: async (p, args, env) => { aufrufe.push({ p, args, env }); } });
    const r = await f.senden({ betreff: "[CENTRIC] Sicherungsalarm (Lenovo): 1 Meldung", text: "x\ny\nz\n$(böse) `x` Störung\n", kurz: "Störung $(böse) `x`; \"q\"" });
    expect(r.ok).toBe(true);
    expect(aufrufe[0].args.join(" ")).not.toMatch(/böse|Störung/);
    expect(aufrufe[0].env.CENTRIC_ALARM_TEXT).not.toMatch(/[$`"]/);
    expect(aufrufe[0].env.WSLENV).toContain("CENTRIC_ALARM_TEXT/u");
    const kaputt = A.fensterKanal({ programm: "x", ausfuehren: async () => { throw new Error("weg"); } });
    expect(await kaputt.senden({ betreff: "b", text: "t" })).toMatchObject({ ok: false });
  });

  it("Tagesbericht-Zeilen aus dem Betriebsstatus; ohne Datei ein deutlicher Hinweis statt Schweigen", async () => {
    expect((await A.tagesberichtZeilen(path.join(dir, "gibt-es-nicht")))[0]).toMatch(/nicht lesbar oder noch nie geschrieben/);
    await lLauf({ kanaele: [kanal("datei")] });
    const z = await A.tagesberichtZeilen(path.join(dir, "l"));
    expect(z[0]).toMatch(/^Sicherungsalarm \(lenovo\): Stand 2026-12-15T07:00:00Z, Modus scharf, 0 offen\.$/);
  });
});

describe("Mailkanal über den vorhandenen Versandweg", () => {
  it("nutzt die eingespeiste Sendefunktion; ok nur bei ok:true; Fehlerklasse wird behalten, Fehlertext nicht", async () => {
    const k = A.mailKanal({ an: "betreiber@beispiel.test", sende: async (an, b, t) => ({ ok: true, an, b, t }) });
    expect(await k.senden({ betreff: "b", text: "t" })).toEqual({ ok: true });
    const f = A.mailKanal({ an: "x@beispiel.test", sende: async () => ({ ok: false, klasse: "konfiguration", fehler: "AUTH-Passwort geheim" }) });
    const r = await f.senden({ betreff: "b", text: "t" });
    expect(r).toEqual({ ok: false, klasse: "konfiguration" });
    const w = A.mailKanal({ an: "x@beispiel.test", sende: async () => { throw new Error("Passwort geheim"); } });
    expect(await w.senden({ betreff: "b", text: "t" })).toEqual({ ok: false, klasse: "fehler" });
    const t = A.mailKanal({ an: "x@beispiel.test", sende: async () => ({ ok: true, trocken: true }) });
    expect((await t.senden({ betreff: "b", text: "t" })).ok, "ein Trockenlauf des Versandwegs ist kein Versand").toBe(true);
  });

  it("ohne SMTP-Konfiguration (CENTRIC_MAIL_WEG nicht smtp) schlägt der echte Versandweg fehl, statt als Trockenlauf zu gelingen", async () => {
    const alt = { ...process.env };
    for (const k of Object.keys(process.env)) if (/^(CENTRIC_(MAIL_WEG|SMTP_)|RESEND_)/.test(k)) delete process.env[k];
    try {
      const k = A.mailKanal({ an: "betreiber@beispiel.test" });
      expect(await k.senden({ betreff: "b", text: "t" })).toMatchObject({ ok: false, klasse: "konfiguration" });
    } finally { Object.assign(process.env, alt); }
  });

  it("reicht Crystal-1.5-HTML/CID über vorlagenModul optional weiter und fällt bei fehlendem Modul auf Klartext zurück", async () => {
    const gesendet = [];
    const kFallback = A.mailKanal({
      an: "betreiber@beispiel.test",
      vorlagenModul: path.join(dir, "gibt-es-nicht.mjs"),
      sende: async (an, b, t, opt) => { gesendet.push({ an, b, t, opt }); return { ok: true }; },
    });
    expect(await kFallback.senden({ betreff: "[CENTRIC] Sicherungsalarm (Server): 1 Meldung", text: "Details", kritisch: 1 })).toEqual({ ok: true });
    expect(gesendet[0].opt).toBeUndefined();

    const stubPfad = path.join(dir, "betrieb-vorlagen-stub.mjs");
    await writeFile(stubPfad, [
      "export const BETRIEB_VORLAGEN = {",
      '  sicherung_status: (d) => ({ html: "<p>status:" + d.ergebnis + "</p>", inlineBilder: [{ cid: "centric-logo@centric-dienstplanung.de" }] }),',
      '  betrieb_hinweis: (d) => ({ html: "<p>hinweis:" + d.bereich + "</p>", inlineBilder: [] }),',
      "};",
    ].join("\n"), "utf8");
    const kCrystal = A.mailKanal({
      an: "betreiber@beispiel.test",
      vorlagenModul: stubPfad,
      sende: async (an, b, t, opt) => { gesendet.push({ an, b, t, opt }); return { ok: true }; },
    });
    expect(await kCrystal.senden({ betreff: "[CENTRIC] Sicherungsalarm (Server): 1 Meldung (1 kritisch)", text: "Details", kritisch: 1 })).toEqual({ ok: true });
    expect(gesendet[1].opt.html).toContain("status:fehler");
    expect(gesendet[1].opt.inlineBilder).toHaveLength(1);
    expect(await kCrystal.senden({ betreff: "[CENTRIC] Sicherungsalarm: Probemeldung (Server), kein Störfall", text: "Probe", kritisch: 0 })).toEqual({ ok: true });
    expect(gesendet[2].opt.html).toContain("hinweis:Sicherungsalarm");
    expect(await kCrystal.senden({ betreff: "[CENTRIC] Sicherungsalarm: Problem noch nicht behoben (1 kritisch)", text: "Details", kritisch: 1 })).toEqual({ ok: true });
    expect(gesendet[3].opt.html).toContain("status:fehler");
    expect(gesendet[3].opt.html).not.toContain("hinweis:");
    expect(await kCrystal.senden({ betreff: "[CENTRIC] Sicherungsalarm: Lagebericht — kritisch", text: "Details", kritisch: 0 })).toEqual({ ok: true });
    expect(gesendet[4].opt.html).toContain("status:fehler");
    expect(gesendet[4].opt.html).not.toContain("hinweis:");
    for (const [idx, subj] of [
      [5, "[CENTRIC] Sicherungsalarm: Tageslagebericht: 2 offen"],
      [6, "[CENTRIC] Sicherungsalarm: 1 Meldung, 1 behoben"],
      [7, "[CENTRIC] Sicherungsalarm: Problem noch nicht behoben"],
    ]) {
      expect(await kCrystal.senden({ betreff: subj, text: "Details", kritisch: 0 })).toEqual({ ok: true });
      expect(gesendet[idx].opt.html).toContain("status:warnung");
      expect(gesendet[idx].opt.html).not.toContain("hinweis:");
    }
    expect(await kCrystal.senden({ betreff: "[CENTRIC] Sicherungsalarm (Server): 1 behoben", text: "Info", kritisch: 0 })).toEqual({ ok: true });
    expect(gesendet[8].opt.html).toContain("hinweis:Sicherungsalarm");
    expect(await kCrystal.senden({ betreff: "[CENTRIC] Sicherungsalarm: Lagebericht", text: "Info", kritisch: 0 })).toEqual({ ok: true });
    expect(gesendet[9].opt.html).toContain("hinweis:Sicherungsalarm");
  });
});

describe("Kommandozeile", () => {
  const cli = (args, env = {}) => spawnSync(process.execPath, [path.resolve("werkzeug/sicherung-alarm.mjs"), ...args], { encoding: "utf8", env: { PATH: process.env.PATH, ...env } });

  it("Aufruffehler enden mit 2 und senden nichts", () => {
    expect(cli([]).status).toBe(2);
    expect(cli(["unbekannt"]).status).toBe(2);
    expect(cli(["server"]).status).toBe(2);
    expect(cli(["server", "--status-verz", "/tmp", "--zustand-verz", "/tmp/x", "--wirklich"]).status).toBe(2);
    expect(cli(["server", "--status-verz", "/tmp", "--zustand-verz", "/tmp/x", "--senden"]).status).toBe(2);
    expect(cli(["server", "--status-verz", "/tmp", "--zustand-verz", "/tmp/x", "--senden", "--an", "kein-at"]).status).toBe(2);
    expect(cli(["lenovo", "--abholung-status", "/tmp/a"]).status).toBe(2);
    expect(cli(["lenovo", "--abholung-status", "/tmp/a", "--lagebericht", "/tmp/b", "--zustand-verz", "/tmp/c", "--abruf", "vielleicht"]).status).toBe(2);
  });

  it("Trockenlauf mit synthetischen Dateien: Rückgabe 0, schreibt nur in das Zustandsverzeichnis", async () => {
    await statusSchreiben({ sicherung: sicherung({ ergebnis: "fehler", schritt: "x", zeit: vor(10 * MIN) }) });
    const r = cli(["server", "--status-verz", path.join(dir, "status"), "--zustand-verz", path.join(dir, "z"), "--jetzt", iso(T)]);
    expect(r.status, r.stderr).toBe(0);
    expect(r.stdout).toMatch(/2 offen, 1 fällig, Trockenlauf/);
    expect((await readdir(path.join(dir, "z"))).sort()).toEqual(["betriebsstatus.json", "lagebericht.json", "zustand.json"]);
    const t = cli(["tagesbericht", "--zustand-verz", path.join(dir, "z")]);
    expect(t.stdout).toContain("2 offen");
  });

  it("echter Versandweg ohne Zugangsdaten: Rückgabe 3, Meldung bleibt ungemeldet; Passwort aus der Umgebung erscheint nirgends", async () => {
    await statusSchreiben({ sicherung: sicherung({ ergebnis: "fehler", schritt: "x", zeit: vor(10 * MIN) }) });
    const PW = "Pa$$wort-GEHEIM-4711";
    const r = cli(["server", "--status-verz", path.join(dir, "status"), "--zustand-verz", path.join(dir, "z"), "--senden", "--an", "betreiber@beispiel.test", "--jetzt", iso(T)],
      { CENTRIC_MAIL_WEG: "smtp", CENTRIC_SMTP_HOST: "smtp.nicht-vorhanden.invalid", CENTRIC_SMTP_BENUTZER: "dienst@beispiel.test", CENTRIC_SMTP_PASSWORT: PW, CENTRIC_SMTP_ABSENDER: "dienst@beispiel.test" });
    expect(r.status).toBe(3);
    let alles = r.stdout + r.stderr;
    for (const n of await readdir(path.join(dir, "z"))) alles += await readFile(path.join(dir, "z", n), "utf8");
    expect(alles).not.toContain(PW);
    expect(alles).not.toContain("betreiber@beispiel.test");
    expect((await lesen("lagebericht.json")).ungemeldet).toEqual(["sicherung:fehlgeschlagen"]);
  });
});

/* ------------------------------------------------------------ Echter Versandweg gegen einen lokalen TLS-Mailserver */

describe("Echter Versandweg (server/lib/post-smtp.mjs) gegen einen lokalen SMTP-Server mit TLS", () => {
  const hatOpenssl = spawnSync("openssl", ["version"]).status === 0;
  it.skipIf(!hatOpenssl)("Meldung kommt über Implicit-TLS mit geprüftem Zertifikat und Anmeldung an; Passwort nur in der Anmeldung, nicht in Nachricht, Ausgabe oder Dateien", async () => {
    const net = await import("node:net");
    const tls = await import("node:tls");
    const PW = "Pa$$wort-GEHEIM-4711";
    const cert = path.join(dir, "cert.pem"), key = path.join(dir, "key.pem");
    const o = spawnSync("openssl", ["req", "-x509", "-newkey", "rsa:2048", "-nodes", "-keyout", key, "-out", cert, "-days", "2", "-subj", "/CN=localhost", "-addext", "subjectAltName=DNS:localhost"], { encoding: "utf8" });
    expect(o.status, o.stderr).toBe(0);
    const empfangen = { auth: "", rcpt: [], daten: "" };
    const server = tls.createServer({ key: await readFile(key), cert: await readFile(cert) }, (s) => {
      let puffer = ""; let inDaten = false;
      s.on("error", () => {});
      s.write("220 fake ESMTP\r\n");
      s.on("data", (d) => {
        puffer += d.toString("utf8");
        for (;;) {
          if (inDaten) {
            const ende = puffer.indexOf("\r\n.\r\n");
            if (ende < 0) return;
            empfangen.daten = puffer.slice(0, ende); puffer = puffer.slice(ende + 5); inDaten = false;
            s.write("250 2.0.0 queued\r\n");
            continue;
          }
          const i = puffer.indexOf("\r\n");
          if (i < 0) return;
          const z = puffer.slice(0, i); puffer = puffer.slice(i + 2);
          const k = z.split(" ")[0].toUpperCase();
          if (k === "EHLO") s.write("250-fake\r\n250-AUTH PLAIN\r\n250 8BITMIME\r\n");
          else if (k === "AUTH") { empfangen.auth = Buffer.from(z.split(" ")[2], "base64").toString("utf8"); s.write("235 ok\r\n"); }
          else if (k === "MAIL") s.write("250 ok\r\n");
          else if (k === "RCPT") { empfangen.rcpt.push(z); s.write("250 ok\r\n"); }
          else if (k === "DATA") { s.write("354 go\r\n"); inDaten = true; }
          else if (k === "QUIT") s.end("221 bye\r\n");
          else s.write("250 ok\r\n");
        }
      });
    });
    await new Promise((ok) => server.listen(0, "127.0.0.1", ok));
    const port = server.address().port;
    try {
      await statusSchreiben({ sicherung: sicherung({ ergebnis: "fehler", schritt: "restic-backup", zeit: vor(10 * MIN) }) });
      const env = { CENTRIC_MAIL_WEG: "smtp", CENTRIC_SMTP_HOST: "localhost", CENTRIC_SMTP_PORT: String(port), CENTRIC_SMTP_SICHER: "tls", CENTRIC_SMTP_BENUTZER: "dienst@beispiel.test",
        CENTRIC_SMTP_PASSWORT: PW, CENTRIC_SMTP_ABSENDER: "CENTRIC Sicherungsalarm <dienst@beispiel.test>", NODE_EXTRA_CA_CERTS: cert };
      const args = ["server", "--status-verz", path.join(dir, "status"), "--zustand-verz", path.join(dir, "z"), "--senden", "--an", "betreiber@beispiel.test", "--jetzt", iso(T)];
      const r = await new Promise((ok) => {
        // asynchron starten: der Server im selben Prozess muss währenddessen antworten können
        import("node:child_process").then(({ execFile }) => execFile(process.execPath, [path.resolve("werkzeug/sicherung-alarm.mjs"), ...args], { env: { PATH: process.env.PATH, ...env }, encoding: "utf8" },
          (e, stdout, stderr) => ok({ status: e ? e.code : 0, stdout, stderr })));
      });
      expect(r.status, r.stdout + r.stderr).toBe(0);
      expect(r.stdout).toMatch(/zugestellt/);
      expect(empfangen.auth).toBe(`\0dienst@beispiel.test\0${PW}`);
      expect(empfangen.rcpt).toEqual(["RCPT TO:<betreiber@beispiel.test>"]);
      const kopf = empfangen.daten.split("\r\n\r\n")[0].replace(/\r\n[ \t]+/g, " ");
      const betreff = /^Subject: (.*)$/m.exec(kopf)[1].replace(/=\?UTF-8\?B\?([^?]*)\?=\s*/g, (_, b) => Buffer.from(b, "base64").toString("utf8"));
      expect(betreff).toBe("[CENTRIC] Sicherungsalarm (Server): Tageslagebericht: 1 offen, 1 Meldung (1 kritisch)");
      const rumpf = empfangen.daten.split("\r\n\r\n").slice(1).join("\r\n\r\n");
      const lesbar = /quoted-printable/i.test(kopf) ? rumpf.replace(/=\r\n/g, "").replace(/=([0-9A-F]{2})/g, (_, h) => String.fromCharCode(parseInt(h, 16))) : rumpf;
      expect(lesbar).toContain("Kennung: sicherung:fehlgeschlagen");
      expect(lesbar).toContain("Schritt: restic-backup");
      expect(empfangen.daten).not.toContain(PW);
      expect(empfangen.daten).not.toContain(Buffer.from(PW).toString("base64"));
      let alles = r.stdout + r.stderr;
      for (const n of await readdir(path.join(dir, "z"))) alles += await readFile(path.join(dir, "z", n), "utf8");
      expect(alles).not.toContain(PW);
      expect((await lesen("lagebericht.json")).offen[0]).toMatchObject({ id: "sicherung:fehlgeschlagen", gemeldet: true });
      expect((await lesen("lagebericht.json")).kanaele.mail).toMatchObject({ fehlerFolge: 0 });
    } finally { await new Promise((ok) => server.close(ok)); }
  }, 30000);

  it.skipIf(!hatOpenssl)("nicht vertrautes Zertifikat: kein Versand, Rückgabe 3, Meldung bleibt ungemeldet (Zertifikatsprüfung ist nicht abschaltbar)", async () => {
    const tls = await import("node:tls");
    const cert = path.join(dir, "cert2.pem"), key = path.join(dir, "key2.pem");
    spawnSync("openssl", ["req", "-x509", "-newkey", "rsa:2048", "-nodes", "-keyout", key, "-out", cert, "-days", "2", "-subj", "/CN=localhost", "-addext", "subjectAltName=DNS:localhost"]);
    let verbunden = 0;
    const server = tls.createServer({ key: await readFile(key), cert: await readFile(cert) }, (s) => { verbunden++; s.on("error", () => {}); s.end("220 x\r\n"); });
    server.on("tlsClientError", () => {});
    await new Promise((ok) => server.listen(0, "127.0.0.1", ok));
    try {
      await statusSchreiben({ sicherung: sicherung({ ergebnis: "fehler", schritt: "x", zeit: vor(10 * MIN) }) });
      const { execFile } = await import("node:child_process");
      const r = await new Promise((ok) => execFile(process.execPath, [path.resolve("werkzeug/sicherung-alarm.mjs"), "server", "--status-verz", path.join(dir, "status"), "--zustand-verz", path.join(dir, "z"),
        "--senden", "--an", "betreiber@beispiel.test", "--jetzt", iso(T)], { env: { PATH: process.env.PATH, CENTRIC_MAIL_WEG: "smtp", CENTRIC_SMTP_HOST: "localhost", CENTRIC_SMTP_PORT: String(server.address().port),
          CENTRIC_SMTP_BENUTZER: "d@beispiel.test", CENTRIC_SMTP_PASSWORT: "x", CENTRIC_SMTP_ABSENDER: "d@beispiel.test" }, encoding: "utf8" }, (e, stdout) => ok({ status: e ? e.code : 0, stdout })));
      expect(r.status).toBe(3);
      expect(r.stdout).toMatch(/NICHT zugestellt/);
      expect((await lesen("lagebericht.json")).ungemeldet).toEqual(["sicherung:fehlgeschlagen"]);
      expect((await lesen("lagebericht.json")).kanaele.mail.fehlerFolge).toBe(1);
    } finally { await new Promise((ok) => server.close(ok)); }
  }, 30000);
});

/* ==========================================================================
   Nacharbeit nach dem unabhängigen Review (15.12.2026)
   ========================================================================== */

describe("Stufen und Meldbarkeit der Statusdatei-Befunde sind festgenagelt (ein Wechsel auf „hinweis“ machte sie stumm)", () => {
  const meldbarNach = (befunde, id, laeufe) => {
    let z = A.leererZustand();
    let meldbar = false;
    for (let i = 0; i < laeufe; i++) {
      const e = A.entprellen(befunde.filter((b) => b.id === id), z, T + i * 15 * MIN);
      z = e.zustand;
      meldbar = e.offen.length === 1 && e.offen[0].meldbar;
    }
    return meldbar;
  };

  it("Server: fehlende und unlesbare Statusdatei sind kritisch und beim ersten Lauf meldbar (Proben: fehlend nur Warnung, nach zwei Läufen)", () => {
    for (const [feld, kopf] of [["sicherung", "sicherung"], ["widerrufbuch", "widerrufbuch"]]) {
      const f = A.serverBefunde({ ...gesund(), [feld]: fehlt, ...(feld === "sicherung" ? { letzte: fehlt } : {}) }, T);
      expect(mit(f, `${kopf}:status-fehlt`), kopf).toMatchObject({ stufe: "kritisch" });
      expect(meldbarNach(f, `${kopf}:status-fehlt`, 1), `${kopf} fehlt sofort meldbar`).toBe(true);
      const u = A.serverBefunde({ ...gesund(), [feld]: unlesbar }, T);
      expect(mit(u, `${kopf}:status-unlesbar`), kopf).toMatchObject({ stufe: "kritisch" });
      expect(meldbarNach(u, `${kopf}:status-unlesbar`, 1)).toBe(true);
    }
    for (const [feld, kopf] of [["probe", "wiederherstellungsprobe"], ["widerrufbuchProbe", "widerrufbuch-probe"]]) {
      const f = A.serverBefunde({ ...gesund(), [feld]: fehlt }, T);
      expect(mit(f, `${kopf}:status-fehlt`), kopf).toMatchObject({ stufe: "warnung" });
      expect(meldbarNach(f, `${kopf}:status-fehlt`, 1)).toBe(false);
      expect(meldbarNach(f, `${kopf}:status-fehlt`, 2), `${kopf} fehlt nach zwei Läufen meldbar`).toBe(true);
      const u = A.serverBefunde({ ...gesund(), [feld]: unlesbar }, T);
      expect(mit(u, `${kopf}:status-unlesbar`), kopf).toMatchObject({ stufe: "kritisch" });
      expect(meldbarNach(u, `${kopf}:status-unlesbar`, 1)).toBe(true);
    }
  });

  it("Server: ungültige oder zukünftige Zeit ist kritisch und wird erst bei der zweiten Beobachtung gemeldet (Uhrabweichung ist kein Sofortalarm)", () => {
    for (const [feld, kopf] of [["sicherung", "sicherung"], ["widerrufbuch", "widerrufbuch"], ["probe", "wiederherstellungsprobe"], ["widerrufbuchProbe", "widerrufbuch-probe"]]) {
      const mach = feld === "sicherung" ? sicherung : feld === "widerrufbuch" ? widerrufbuch : feld === "probe" ? probe : wbProbe;
      for (const zeit of ["gestern", iso(T + 3 * H)]) {
        const f = A.serverBefunde({ ...gesund(), [feld]: mach({ zeit }) }, T);
        expect(mit(f, `${kopf}:status-zeit`), `${kopf} ${zeit}`).toMatchObject({ stufe: "kritisch", bestaetigung: 2 });
        expect(meldbarNach(f, `${kopf}:status-zeit`, 1)).toBe(false);
        expect(meldbarNach(f, `${kopf}:status-zeit`, 2)).toBe(true);
      }
    }
  });

  it("Server: unbekanntes Ergebnis bleibt Warnung", () => {
    expect(mit(A.serverBefunde({ ...gesund(), sicherung: sicherung({ ergebnis: "seltsam" }) }, T), "sicherung:status-unbekannt")).toMatchObject({ stufe: "warnung" });
  });

  it("Lenovo: Abholung fehlt oder unlesbar ist kritisch und sofort meldbar; ungültige Zeit kritisch nach zweiter Beobachtung", () => {
    const f = lBef({ abholung: fehlt });
    expect(mit(f, "abholung:status-fehlt")).toMatchObject({ stufe: "kritisch" });
    expect(meldbarNach(f, "abholung:status-fehlt", 1)).toBe(true);
    const u = lBef({ abholung: unlesbar });
    expect(mit(u, "abholung:status-unlesbar")).toMatchObject({ stufe: "kritisch" });
    expect(meldbarNach(u, "abholung:status-unlesbar", 1)).toBe(true);
    for (const zeit of ["gestern", iso(T + 3 * H)]) {
      const z = lBef({ abholung: ok(abholung({ zeit })) });
      expect(mit(z, "abholung:status-zeit"), zeit).toMatchObject({ stufe: "kritisch", bestaetigung: 2 });
      expect(meldbarNach(z, "abholung:status-zeit", 1)).toBe(false);
      expect(meldbarNach(z, "abholung:status-zeit", 2)).toBe(true);
    }
  });

  it("Lenovo: unbrauchbarer Lagebericht ist kritisch und sofort meldbar; nur die zukünftige Zeit wartet auf die zweite Beobachtung", () => {
    for (const roh of [{ ...bericht(), version: 2 }, { ...bericht(), offen: "x" }]) {
      const f = lBef({ lagebericht: lb(roh) });
      expect(mit(f, "lagebericht:ungueltig"), JSON.stringify(roh)).toMatchObject({ stufe: "kritisch" });
      expect(meldbarNach(f, "lagebericht:ungueltig", 1)).toBe(true);
    }
    const u = lBef({ lagebericht: unlesbar });
    expect(mit(u, "lagebericht:ungueltig")).toMatchObject({ stufe: "kritisch" });
    expect(meldbarNach(u, "lagebericht:ungueltig", 1)).toBe(true);
    const z = lBef({ lagebericht: lb(bericht({ zeit: iso(T + 5 * H) })) });
    expect(mit(z, "lagebericht:ungueltig")).toMatchObject({ stufe: "kritisch", bestaetigung: 2 });
    expect(meldbarNach(z, "lagebericht:ungueltig", 1)).toBe(false);
    expect(meldbarNach(z, "lagebericht:ungueltig", 2)).toBe(true);
  });
});

describe("Schlüsselprüfung: fehlendes Prüfmodul bleibt nicht still (bekannte Einschränkung bis zum Bild mit Modul)", () => {
  it("mit Pflicht: Warnung, einmalig und als bekannte Einschränkung gekennzeichnet; war das Modul schon einmal da, ist das Fehlen eine gewöhnliche Warnung", () => {
    const erst = A.schluesselBefunde(null, { pflicht: true });
    expect(erst).toMatchObject([{ id: "sk:pruefung-nicht-verfuegbar", stufe: "warnung", bekannt: true }]);
    expect(erst[0].text).toMatch(/Bekannte Einschr/);
    const spaeter = A.schluesselBefunde(null, { pflicht: true, gesehen: true });
    expect(spaeter).toMatchObject([{ id: "sk:pruefung-nicht-verfuegbar", stufe: "warnung" }]);
    expect(spaeter[0].bekannt).toBeUndefined();
    expect(A.schluesselBefunde(null)[0]).toMatchObject({ stufe: "hinweis" });
  });

  it("Entprellung: eine bekannte Einschränkung wird einmal gemeldet (nach zwei Beobachtungen), danach nie erinnert; eine gewöhnliche Warnung wird nach 24 h erinnert", () => {
    const f = (bekannt) => [{ id: "sk:pruefung-nicht-verfuegbar", stufe: "warnung", text: "x", ...(bekannt ? { bekannt: true } : {}) }];
    for (const bekannt of [true, false]) {
      let z = A.leererZustand();
      const meldungen = [];
      for (let i = 0; i < 4 * 24 * 3; i++) { // drei Tage, alle 15 Minuten
        const t = T + i * 15 * MIN;
        const e = A.entprellen(f(bekannt), z, t);
        z = A.zugestellt(e.zustand, e.faellig, t);
        for (const x of e.faellig) meldungen.push(x.art);
      }
      expect(meldungen, bekannt ? "bekannt" : "gewöhnlich").toEqual(bekannt ? ["neu"] : ["neu", "erinnerung", "erinnerung"]);
    }
    const e = A.entprellen(f(true), A.leererZustand(), T);
    expect(e.offen[0]).toMatchObject({ bekannt: true });
  });

  it("Tageslagebericht führt die bekannte Einschränkung in eigenem Abschnitt, zählt sie nicht als offene Störung und nennt sie jeden Tag", () => {
    const offen = [{ id: "sk:pruefung-nicht-verfuegbar", stufe: "warnung", text: "Prüfung der Schlüssel nicht verfügbar", seit: T, bekannt: true, gemeldet: true, meldbar: true }];
    const n = A.nachrichtBauen({ faellig: [], offen, kanaele: {}, jetzt: T, quelle: "server", tagesbericht: true });
    expect(n.betreff).toContain("Tageslagebericht: alles in Ordnung");
    expect(n.text).toContain("BEKANNTE EINSCHRÄNKUNGEN");
    expect(n.text).toContain("sk:pruefung-nicht-verfuegbar");
    expect(n.text).not.toContain("OFFENE STÖRUNGEN");
  });

  it("Serverlauf: Modul fehlt von Anfang an: genau eine Mail über viele Tage; danach Modul da: keine Meldung; später wieder weg: Warnung mit Erinnerung", async () => {
    await statusSchreiben();
    const m = kanal("mail");
    const nicht = path.join(dir, "gibt-es-nicht.mjs");
    let t = T;
    const lauf = async (mehr = {}) => { const r = await sLauf({ kanaele: [m], senden: true, jetzt: t, schluesselModul: nicht, schluesselPflicht: true, g: { ...A.GRENZEN, tagesberichtStundeUtc: 99 }, ...mehr }); t += 60 * MIN; return r; };
    for (let i = 0; i < 24 * 3; i++) await lauf();
    const vonSk = () => m.gesendet.filter((x) => x.text.includes("sk:pruefung-nicht-verfuegbar"));
    expect(vonSk(), "ein Hinweis auf die Einschränkung, keine Dauermeldung").toHaveLength(1);
    expect((await lesen("zustand.json")).schluesselModulGesehen).toBe(false);
    // das Bild mit Modul wird ausgeliefert
    const da = async () => ({ ok: true, epoche: { ok: true }, meldungen: [] });
    await lauf({ schluesselErsatz: da });
    expect((await lesen("zustand.json")).schluesselModulGesehen).toBe(true);
    // Rückweg auf ein Bild ohne Modul: jetzt eine gewöhnliche Warnung, die erinnert wird
    const vorher = vonSk().length;
    for (let i = 0; i < 24 * 3; i++) await lauf();
    expect(vonSk().length - vorher, "Entwarnung, neue Warnung und Erinnerungen").toBeGreaterThanOrEqual(3);
    expect(vonSk().at(-1).text).toContain("ERINNERUNG");
  }, 30000);

  it("Prüfmodul vorhanden, aber ein Untermodul fehlt: Fehler der Prüfung (Warnung), nicht „Modul fehlt“", async () => {
    const modul = path.join(dir, "ablauf.mjs");
    await writeFile(modul, `import "./fehlt-ganz.mjs";\nexport async function sicherungsschluesselAblauf() { return { ok: true, meldungen: [] }; }\n`);
    expect(await A.schluesselPruefen(modul)).toEqual({ fehler: true });
    const heil = path.join(dir, "ablauf-heil.mjs");
    await writeFile(heil, `export async function sicherungsschluesselAblauf() { return { ok: true, meldungen: [] }; }\n`);
    expect(await A.schluesselPruefen(heil)).toMatchObject({ ok: true });
    expect(await A.schluesselPruefen(path.join(dir, "weg.mjs"))).toBeNull();
  });

  it("Zustand: schluesselModulGesehen übersteht das Lesen, Unsinn wird zu false", () => {
    const z = A.leererZustand();
    expect(z.schluesselModulGesehen).toBe(false);
    expect(A.zustandNormalisieren({ ...z, schluesselModulGesehen: true }).zustand.schluesselModulGesehen).toBe(true);
    expect(A.zustandNormalisieren({ ...z, schluesselModulGesehen: "ja" }).zustand.schluesselModulGesehen).toBe(false);
  });
});

describe("Mailkontingent: Reserve für neue kritische Meldungen", () => {
  const g = { ...A.GRENZEN, mailsProTag: 6, mailReserve: 2, tagesberichtStundeUtc: 23 };
  const zustandMitMails = async (n) => {
    const z = A.leererZustand();
    z.mails = { tag: "2026-12-15", n };
    await writeFile(path.join(dir, "z", "zustand.json"), JSON.stringify(z));
  };

  it("in der Reserve gehen nur neue oder verschärfte kritische Meldungen hinaus, Warnungen und Erinnerungen nicht", async () => {
    await zustandMitMails(4);
    await statusSchreiben({ probe: probe({ zeit: vor(40 * TAG) }) });
    const m = kanal("mail");
    await sLauf({ kanaele: [m], senden: true, g });
    await sLauf({ kanaele: [m], senden: true, g, jetzt: T + 15 * MIN });
    expect(m.gesendet, "Warnung (Probe überfällig) bleibt in der Reserve zurück").toHaveLength(0);
    expect((await lesen("lagebericht.json")).ungemeldet).toContain("wiederherstellungsprobe:ueberfaellig");
    await statusSchreiben({ probe: probe({ zeit: vor(40 * TAG) }), sicherung: sicherung({ ergebnis: "fehler", schritt: "restic-backup", zeit: vor(5 * MIN) }) });
    await sLauf({ kanaele: [m], senden: true, g, jetzt: T + 30 * MIN });
    expect(m.gesendet, "die neue kritische Störung geht trotzdem hinaus").toHaveLength(1);
    expect(m.gesendet[0].text).toContain("sicherung:fehlgeschlagen");
    expect((await lesen("zustand.json")).mails.n).toBe(5);
  });

  it("ist das Tageslimit ganz erreicht, geht auch nichts Kritisches mehr hinaus, und der Lagebericht zeigt es", async () => {
    await zustandMitMails(6);
    await statusSchreiben({ sicherung: sicherung({ ergebnis: "fehler", schritt: "x", zeit: vor(5 * MIN) }) });
    const m = kanal("mail");
    await sLauf({ kanaele: [m], senden: true, g });
    expect(m.gesendet).toHaveLength(0);
    expect((await lesen("lagebericht.json")).kanaele.mail.begrenzt).toBe(true);
  });
});

describe("Mailweg dauerhaft defekt: Rückzug statt Anmeldeversuch alle 15 Minuten", () => {
  it("nach drei Fehlschlägen wird höchstens stündlich neu versucht; die Meldung bleibt ungemeldet und im Lagebericht; die Probe umgeht den Rückzug", async () => {
    await statusSchreiben({ sicherung: sicherung({ ergebnis: "fehler", schritt: "restic-backup", zeit: vor(10 * MIN) }) });
    let versuche = 0;
    const steuer = { aus: true };
    const k = { name: "mail", async pruefen() { return { ok: true }; }, async senden() { versuche += 1; return steuer.aus ? { ok: false, klasse: "anmeldung" } : { ok: true }; } };
    let t = T;
    for (let i = 0; i < 3; i++) { await sLauf({ kanaele: [k], senden: true, jetzt: t }); t += 15 * MIN; }
    expect(versuche).toBe(3);
    // 3 Stunden lang alle 15 Minuten: Rückzug, höchstens stündlich
    for (let i = 0; i < 12; i++) { const r = await sLauf({ kanaele: [k], senden: true, jetzt: t }); expect(r.rc).toBe(3); t += 15 * MIN; }
    expect(versuche, "3 + höchstens vier Wiederholungen in drei Stunden").toBeLessThanOrEqual(7);
    expect(versuche).toBeGreaterThanOrEqual(5);
    const lb2 = await lesen("lagebericht.json");
    expect(lb2.ungemeldet).toContain("sicherung:fehlgeschlagen");
    expect(lb2.kanaele.mail.fehlerFolge).toBeGreaterThanOrEqual(3);
    // Erholung: der nächste Versuch gelingt, danach wieder normal
    steuer.aus = false;
    t += 70 * MIN;
    const ende = await sLauf({ kanaele: [k], senden: true, jetzt: t });
    expect(ende.rc).toBe(0);
    expect((await lesen("zustand.json")).kanaele.mail.fehlerFolge).toBe(0);
  });

  it("die Probemeldung wird auch im Rückzug versucht", async () => {
    await statusSchreiben();
    const k = kanal("mail", { aus: true });
    let t = T;
    for (let i = 0; i < 3; i++) { await sLauf({ kanaele: [k], senden: true, jetzt: t }); t += 1 * MIN; }
    const steuer = { aus: false };
    const k2 = kanal("mail", steuer);
    const r = await sLauf({ kanaele: [k2], probe: true, senden: true, jetzt: t });
    expect(r.rc).toBe(0);
    expect(k2.gesendet).toHaveLength(1);
  });
});

describe("Lagebericht bleibt klein und lesbar", () => {
  it("viele offene Meldungen: das Wichtigste zuerst, begrenzt, Rest als Zahl; unter der Lesegrenze des Lenovo; vom Lenovo als gekürzt gemeldet", async () => {
    await statusSchreiben();
    const viele = async () => ({ ok: true, epoche: { ok: true }, meldungen: Array.from({ length: 150 }, (_, i) => ({ art: i < 100 ? "sk-kette-unterbrochen" : "sk-ablauf-bald", raum: "r" + i, mandantId: "m" + i, zweck: "datensicherung", kennung: "0a1b2c3d", tageBis: 20 })) });
    const m = kanal("mail");
    await sLauf({ kanaele: [m], senden: true, schluesselErsatz: viele });
    await sLauf({ kanaele: [m], senden: true, schluesselErsatz: viele, jetzt: T + 15 * MIN });
    const datei = path.join(dir, "z", "lagebericht.json");
    const groesse = (await stat(datei)).size;
    expect(groesse).toBeLessThan(60 * 1024);
    const lb2 = await lesen("lagebericht.json");
    expect(lb2.offen.length).toBeLessThanOrEqual(60);
    expect(lb2.weitere).toBe(150 - lb2.offen.length);
    expect(lb2.ungemeldet.length).toBeLessThanOrEqual(60);
    expect(lb2.offen.every((o) => o.stufe === "kritisch")).toBe(true);
    const p = A.lageberichtPruefen(lb2);
    expect(p.ok).toBe(true);
    const f = A.lenovoBefunde({ abholung: ok(abholung()), lagebericht: ok({ ...lb2, zeit: iso(T) }), abruf: "ok", timer: "aktiv", erwartet: true }, T);
    expect(mit(f, "lagebericht:gekuerzt")).toMatchObject({ stufe: "warnung" });
    expect(mit(f, "lagebericht:gekuerzt").text).toContain(String(lb2.weitere));
  });

  it("ohne Kürzung kein Hinweis; ungültige Zahl für „weitere“ macht den Bericht nicht ungültig, wird aber nicht übernommen", () => {
    expect(mit(lBef(), "lagebericht:gekuerzt")).toBeUndefined();
    const p = A.lageberichtPruefen({ ...bericht(), weitere: "viele" });
    expect(p.ok).toBe(true);
    expect(p.bericht.weitere).toBe(0);
  });
});

/* ==========================================================================
   Gegenreview 15.12.2026 (R1 bis R4)
   ========================================================================== */

describe("R1: Schlüsselepoche nicht lesbar: das Prüfmodul meldet „ok“, ist aber blind", () => {
  const ohneDaten = () => ({ ok: true, stufe: "ok", erhoben: "2026-12-15T07:00:00Z", epoche: { ok: false, grund: "keine-epoche" }, betriebe: [], meldungen: [], unlesbar: 0 });

  it("epoche.ok=false: Warnung sk:epoche-nicht-lesbar, gewöhnlich (nicht „bekannt“), ohne Grundtext der Quelle", () => {
    const b = A.schluesselBefunde(ohneDaten(), { pflicht: true, gesehen: true });
    expect(b).toMatchObject([{ id: "sk:epoche-nicht-lesbar", stufe: "warnung" }]);
    expect(b[0].bekannt).toBeUndefined();
    expect(b[0].text).toMatch(/Daten|Zustand/);
    expect(b[0].text).not.toContain("keine-epoche");
  });

  it("Epoche fehlt in der Antwort ganz oder ist kein Objekt: derselbe Befund; nur epoche.ok=true ist in Ordnung", () => {
    const basis = { ok: true, stufe: "ok", betriebe: [], meldungen: [], unlesbar: 0 };
    expect(A.schluesselBefunde(basis).map((x) => x.id)).toEqual(["sk:epoche-nicht-lesbar"]);
    expect(A.schluesselBefunde({ ...basis, epoche: "ok" }).map((x) => x.id)).toEqual(["sk:epoche-nicht-lesbar"]);
    expect(A.schluesselBefunde({ ...basis, epoche: { ok: true } })).toEqual([]);
  });

  it("neben echten Meldungen: beides; bei nicht lesbarer Ablage nur der Ablagebefund (keine Doppelung)", () => {
    const m = { art: "sk-kette-unterbrochen", raum: "r", mandantId: "m", zweck: "datensicherung", kennung: "0a1b2c3d", tageBis: null };
    const b = A.schluesselBefunde({ ...ohneDaten(), meldungen: [m] });
    expect(b.map((x) => x.id).sort()).toEqual([expect.stringMatching(/^sk:unterbrochen:/), "sk:epoche-nicht-lesbar"].sort((x, y) => String(x).localeCompare(String(y))));
    const a = A.schluesselBefunde({ ok: false, stufe: "unbekannt", grund: "ablage-nicht-lesbar", epoche: { ok: false, grund: "x" } });
    expect(a.map((x) => x.id)).toEqual(["sk:ablage-unbekannt"]);
  });

  it("wird erinnert (gewöhnliche Warnung), nicht als bekannte Einschränkung nur einmal", () => {
    let z = A.leererZustand();
    const art = [];
    for (let i = 0; i < 24 * 3; i++) {
      const t = T + i * H;
      const e = A.entprellen(A.schluesselBefunde(ohneDaten()), z, t);
      z = A.zugestellt(e.zustand, e.faellig, t);
      art.push(...e.faellig.map((x) => x.art));
    }
    expect(art).toEqual(["neu", "erinnerung", "erinnerung"]);
  });

  it("Serverlauf: Modul vorhanden, aber ohne Daten (Epoche nicht lesbar): Mail nach zwei Läufen, Gesehen-Merker gesetzt", async () => {
    await statusSchreiben();
    const m = kanal("mail");
    const ersatz = async () => ohneDaten();
    await sLauf({ kanaele: [m], senden: true, schluesselErsatz: ersatz, schluesselPflicht: true });
    await sLauf({ kanaele: [m], senden: true, schluesselErsatz: ersatz, schluesselPflicht: true, jetzt: T + 15 * MIN });
    expect(m.gesendet).toHaveLength(1);
    expect(m.gesendet[0].text).toContain("sk:epoche-nicht-lesbar");
    expect((await lesen("zustand.json")).schluesselModulGesehen).toBe(true);
  });
});

describe("R2: Reserve gilt auch für verschärfte Meldungen", () => {
  it("bei 21 von 24 Mails geht die Verschärfung Warnung -> kritisch hinaus, eine gleichbleibende Warnung nicht", async () => {
    await statusSchreiben();
    const g = { ...A.GRENZEN, tagesberichtStundeUtc: 23 };
    const m = kanal("mail");
    const bald = async () => ({ ok: true, epoche: { ok: true }, meldungen: [{ art: "sk-ablauf-bald", raum: "r", mandantId: "m", zweck: "datensicherung", kennung: "0a1b2c3d", tageBis: 20 }] });
    const dringend = async () => ({ ok: true, epoche: { ok: true }, meldungen: [{ art: "sk-ablauf-dringend", raum: "r", mandantId: "m", zweck: "datensicherung", kennung: "0a1b2c3d", tageBis: 5 }] });
    await sLauf({ kanaele: [m], senden: true, schluesselErsatz: bald, g });
    await sLauf({ kanaele: [m], senden: true, schluesselErsatz: bald, g, jetzt: T + 15 * MIN });
    expect(m.gesendet).toHaveLength(1);
    const z = await lesen("zustand.json");
    z.mails = { tag: "2026-12-15", n: 21 };
    await writeFile(path.join(dir, "z", "zustand.json"), JSON.stringify(z));
    const r = await sLauf({ kanaele: [m], senden: true, schluesselErsatz: dringend, g, jetzt: T + 30 * MIN });
    expect(r.rc).toBe(0);
    expect(m.gesendet, "Verschärfung geht in der Reserve hinaus").toHaveLength(2);
    expect(m.gesendet[1].text).toContain("VERSCHÄRFT");
  });
});

describe("R3: Ausfall des Serverlaufs wird nicht als „Mailweg gestört“ ausgegeben", () => {
  it("Lagebericht mit serverlauf:bild und älterer ungemeldeter Meldung: nur die Ursache, kein Mailwegbefund", () => {
    const b = bericht({ offen: [{ id: "serverlauf:bild", stufe: "kritisch", text: "Der Alarmlauf auf dem Server findet kein Anwendungsbild.", seit: vor(40 * MIN), meldbar: true, gemeldet: false }],
      ungemeldet: ["serverlauf:bild"], aeltesteUngemeldet: vor(40 * MIN) });
    const f = lBef({ lagebericht: lb(b) });
    expect(ids(f)).toEqual(["server/serverlauf:bild"]);
  });

  it("andere ungemeldete Meldungen neben dem Ausfall: der Mailwegbefund bleibt (er ist dann auch wahr)", () => {
    const b = bericht({ offen: [{ id: "serverlauf:bild", stufe: "kritisch", text: "x", seit: vor(40 * MIN), meldbar: true, gemeldet: false }, { id: "sicherung:fehlgeschlagen", stufe: "kritisch", text: "y", seit: vor(50 * MIN), meldbar: true, gemeldet: false }],
      ungemeldet: ["serverlauf:bild", "sicherung:fehlgeschlagen"], aeltesteUngemeldet: vor(50 * MIN) });
    expect(ids(lBef({ lagebericht: lb(b) }))).toContain("alarmweg:mail-gestoert");
  });
});

describe("R4: „begrenzt“ im Lagebericht bildet die Reservezone ab und der Lenovo benennt den Zustand genau", () => {
  const g = { ...A.GRENZEN, mailsProTag: 10, mailReserve: 2, tagesberichtStundeUtc: 23 };
  const mitMails = async (n) => { const z = A.leererZustand(); z.mails = { tag: "2026-12-15", n }; await writeFile(path.join(dir, "z", "zustand.json"), JSON.stringify(z)); };

  it("Reservezone: begrenzt=true, erschoepft=false; Tagesgrenze ganz erreicht: beides true; darunter beides false", async () => {
    await statusSchreiben();
    await mitMails(7);
    await sLauf({ kanaele: [kanal("mail")], senden: true, g });
    expect((await lesen("lagebericht.json")).kanaele.mail).toMatchObject({ begrenzt: false, erschoepft: false });
    await mitMails(8);
    await sLauf({ kanaele: [kanal("mail")], senden: true, g });
    expect((await lesen("lagebericht.json")).kanaele.mail).toMatchObject({ begrenzt: true, erschoepft: false });
    await mitMails(10);
    await sLauf({ kanaele: [kanal("mail")], senden: true, g });
    expect((await lesen("lagebericht.json")).kanaele.mail).toMatchObject({ begrenzt: true, erschoepft: true });
  });

  it("Lenovo: Text unterscheidet „fast erreicht“ (nur noch neue kritische Meldungen) und „erreicht“", () => {
    const mail = (m) => bericht({ kanaele: { mail: { letzterErfolg: vor(3 * H), fehlerFolge: 0, begrenzt: true, ...m } } });
    const reserve = mit(lBef({ lagebericht: lb(mail({ erschoepft: false })) }), "alarmweg:mail-begrenzt");
    expect(reserve.text).toMatch(/fast erreicht/);
    expect(reserve.text).toMatch(/neue oder versch/);
    const voll = mit(lBef({ lagebericht: lb(mail({ erschoepft: true })) }), "alarmweg:mail-begrenzt");
    expect(voll.text).toMatch(/erreicht/);
    expect(voll.text).not.toMatch(/fast erreicht/);
    expect(A.lageberichtPruefen(bericht({ kanaele: { mail: { begrenzt: true, erschoepft: "ja" } } })).bericht.kanaele.mail.erschoepft).toBe(false);
  });

  it("schreibeAtomar schreibt mit Modus 0600, räumt temporäre Dateien auf und nutzt exklusive Tempnamen", async () => {
    const ziel = path.join(dir, "z", "atomar.json");
    await A.schreibeAtomar(ziel, '{"ok":true}\n', 0o600);
    expect(await readFile(ziel, "utf8")).toBe('{"ok":true}\n');
    expect((await stat(ziel)).mode & 0o777).toBe(0o600);
    expect((await readdir(path.join(dir, "z"))).filter((f) => f.includes(".neu-"))).toEqual([]);
    const fehltDir = path.join(dir, "z", "nicht-da", "x.json");
    await expect(A.schreibeAtomar(fehltDir, "x\n")).rejects.toThrow();
    expect((await readdir(path.join(dir, "z"))).filter((f) => f.includes(".neu-"))).toEqual([]);
    const src = await readFile(path.join(import.meta.dirname, "..", "werkzeug", "sicherung-alarm.mjs"), "utf8");
    expect(src).toMatch(/open\(tmp,\s*"wx",\s*modus\)/);
  });
});

describe("Dual-/Mehrfachempfänger (OP-05/14)", () => {
  it("empfaengerListe: Reihenfolge, Dedup ohne Groß-/Kleinschreibung und fail-closed bei ungültigen Listen", () => {
    expect(A.empfaengerListe("primaer@beispiel.test")).toEqual(["primaer@beispiel.test"]);
    expect(A.empfaengerListe("primaer@beispiel.test, sekundaer@beispiel.test")).toEqual(["primaer@beispiel.test", "sekundaer@beispiel.test"]);
    expect(A.empfaengerListe("primaer@beispiel.test, PRIMAER@BEISPIEL.TEST, sekundaer@beispiel.test")).toEqual(["primaer@beispiel.test", "sekundaer@beispiel.test"]);
    expect(A.empfaengerListe(["a@beispiel.test", "b@beispiel.test", "A@beispiel.test"])).toEqual(["a@beispiel.test", "b@beispiel.test"]);
    for (const schlecht of [
      "",
      "   ",
      ",a@beispiel.test",
      "a@beispiel.test,",
      "a@beispiel.test,,b@beispiel.test",
      "a@beispiel.test, ,b@beispiel.test",
      "a@beispiel.test,kein-at",
      "a@beispiel.test\nb@beispiel.test",
      "a@beispiel.test\rb@beispiel.test",
      "a@beispiel.test,b@beispiel.test,c@beispiel.test,d@beispiel.test,e@beispiel.test,f@beispiel.test",
      `${"a".repeat(250)}@b.test`,
      null,
    ]) {
      expect(A.empfaengerListe(schlecht), String(schlecht)).toBeNull();
    }
  });

  it("mailKanal sendet getrennt je dedupliziertem Empfänger und zählt reale Einzelmails", async () => {
    const ziele = [];
    const k = A.mailKanal({
      an: "prim@beispiel.test, sek@beispiel.test, PRIM@beispiel.test",
      vorlagenModul: path.join(dir, "fehlt.mjs"),
      sende: async (an, b, t) => { ziele.push({ an, b, t }); return { ok: true }; },
    });
    const r = await k.senden({ betreff: "Alarm", text: "Details", kritisch: 1 });
    expect(r.ok).toBe(true);
    expect(r.gesendet).toBe(2);
    expect(r.zugestelltHashes).toHaveLength(2);
    expect(ziele.map((x) => x.an)).toEqual(["prim@beispiel.test", "sek@beispiel.test"]);
    expect(await A.mailKanal({ an: "prim@beispiel.test," }).senden({ betreff: "b", text: "t" })).toEqual({ ok: false, klasse: "konfiguration" });
  });

  it("serverLauf: Teilausfall beim Zweitempfänger vermeidet Dublette beim Primärempfänger und legt keine Klartextadressen ab", async () => {
    await statusSchreiben({ sicherung: sicherung({ zeit: vor(10 * MIN), ergebnis: "fehler", schritt: "restic-backup" }) });
    const gesendet = [];
    let sekOk = false;
    const k = A.mailKanal({
      an: "prim@beispiel.test,sek@beispiel.test",
      vorlagenModul: path.join(dir, "fehlt.mjs"),
      sende: async (an) => {
        gesendet.push(an);
        if (an === "sek@beispiel.test" && !sekOk) return { ok: false, klasse: "temporaer" };
        return { ok: true };
      },
    });
    // Lauf 1: prim ok, sek temporaer fehlgeschlagen
    const r1 = await sLauf({ kanaele: [k], senden: true });
    expect(r1.rc).toBe(3);
    expect(gesendet).toEqual(["prim@beispiel.test", "sek@beispiel.test"]);
    const z1 = await lesen("zustand.json");
    expect(z1.mails.n).toBe(1);
    expect(z1.kanaele.mail.fehlerFolge).toBe(1);
    expect(z1.mailTeil?.hashes).toHaveLength(1);
    expect(JSON.stringify(z1)).not.toContain("prim@beispiel.test");
    expect(JSON.stringify(z1)).not.toContain("sek@beispiel.test");
    const lb1 = await lesen("lagebericht.json");
    expect(lb1).not.toHaveProperty("mailTeil");
    expect(JSON.stringify(lb1)).not.toContain("prim@beispiel.test");
    expect(JSON.stringify(lb1)).not.toContain("sek@beispiel.test");

    // Lauf 2: derselbe Satz -> prim wird übersprungen, sek erhält einmalig
    sekOk = true;
    const r2 = await sLauf({ kanaele: [k], senden: true, jetzt: T + 15 * MIN });
    expect(r2.rc).toBe(0);
    expect(gesendet).toEqual(["prim@beispiel.test", "sek@beispiel.test", "sek@beispiel.test"]);
    const z2 = await lesen("zustand.json");
    expect(z2.mails.n).toBe(2);
    expect(z2.kanaele.mail.fehlerFolge).toBe(0);
    expect(z2.mailTeil).toBeNull();
    expect(z2.befunde["sicherung:fehlgeschlagen"].gemeldetAm).toBeGreaterThan(0);

    // Probe nutzt mailTeil nicht und sendet immer an beide
    gesendet.length = 0;
    const r3 = await sLauf({ kanaele: [k], senden: true, probe: true, jetzt: T + 30 * MIN });
    expect(r3.rc).toBe(0);
    expect(gesendet).toEqual(["prim@beispiel.test", "sek@beispiel.test"]);
  });

  it("serverLauf: geänderter Meldungssatz verwirft veraltetes mailTeil und benachrichtigt beide Empfänger", async () => {
    await statusSchreiben({ sicherung: sicherung({ zeit: vor(10 * MIN), ergebnis: "fehler", schritt: "restic-backup" }) });
    const gesendet = [];
    let sekOk = false;
    const k = A.mailKanal({
      an: "prim@beispiel.test,sek@beispiel.test",
      vorlagenModul: path.join(dir, "fehlt.mjs"),
      sende: async (an) => {
        gesendet.push(an);
        if (an === "sek@beispiel.test" && !sekOk) return { ok: false, klasse: "temporaer" };
        return { ok: true };
      },
    });
    expect((await sLauf({ kanaele: [k], senden: true })).rc).toBe(3);
    expect((await lesen("zustand.json")).mailTeil?.hashes).toHaveLength(1);
    // Neue kritische Störung kommt hinzu -> anderer Batch-Schlüssel -> beide erhalten die neue Sammelmail
    await statusSchreiben({
      sicherung: sicherung({ zeit: vor(10 * MIN), ergebnis: "fehler", schritt: "restic-backup" }),
      widerrufbuch: widerrufbuch({ zeit: vor(5 * MIN), ergebnis: "fehler", schritt: "wb", letzte_erfolgreiche: vor(10 * MIN) }),
    });
    sekOk = true;
    gesendet.length = 0;
    expect((await sLauf({ kanaele: [k], senden: true, jetzt: T + 15 * MIN })).rc).toBe(0);
    expect(gesendet).toEqual(["prim@beispiel.test", "sek@beispiel.test"]);
    expect((await lesen("zustand.json")).mailTeil).toBeNull();
  });

  it("zustandNormalisieren prüft mailTeil streng und CLI akzeptiert/blockiert Mehrfachempfänger", async () => {
    const zOk = A.zustandNormalisieren({ version: 1, mailTeil: { schluessel: "a".repeat(16), hashes: ["r" + "1".repeat(12), "ungueltig"] } });
    expect(zOk.verworfen).toBe(false);
    expect(zOk.zustand.mailTeil).toEqual({ schluessel: "a".repeat(16), hashes: ["r" + "1".repeat(12)] });
    const zBad = A.zustandNormalisieren({ version: 1, mailTeil: { schluessel: "falsch", hashes: ["r" + "1".repeat(12)] } });
    expect(zBad.verworfen).toBe(false);
    expect(zBad.zustand.mailTeil).toBeNull();

    await statusSchreiben();
    let empfangen = "";
    const out = [];
    const rcOk = await A.haupt(
      ["server", "--status-verz", path.join(dir, "status"), "--zustand-verz", path.join(dir, "z-cli"), "--an", "prim@beispiel.test, sek@beispiel.test", "--senden", "--jetzt", iso(T)],
      {
        ausgabe: (z) => out.push(z),
        kanalfabrik: { server: (an) => { empfangen = an; return [kanal("mail")]; } },
      },
    );
    expect(rcOk).toBe(0);
    expect(empfangen).toBe("prim@beispiel.test,sek@beispiel.test");
    for (const schlecht of ["prim@beispiel.test,", "prim@beispiel.test,kein-at", "a@b.test,b@b.test,c@b.test,d@b.test,e@b.test,f@b.test"]) {
      const rcBad = await A.haupt(
        ["server", "--status-verz", path.join(dir, "status"), "--zustand-verz", path.join(dir, "z-cli"), "--an", schlecht, "--senden"],
        { ausgabe: () => {} },
      );
      expect(rcBad, schlecht).toBe(2);
    }
  });
});
