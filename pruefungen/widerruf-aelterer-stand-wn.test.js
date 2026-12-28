/* ==========================================================================
   ÄLTERE SICHERUNG GEGEN NEUEREN WIDERRUF (Betreiberentscheidung 1, 14.12.2026)
   Nachweis mit echten Serverprozessen und dem echten Werkzeug (ablage-sicherung.mjs), nur synthetische Daten.
   Geprüft wird, was IST: auch die Fälle, in denen ein älterer Stand etwas wieder öffnet (Grenzen der Vorkehrungen),
   stehen hier als Erwartung. Ändert eine Korrektur einen solchen Fall, ist die Erwartung bewusst nachzuziehen.
   Die Datei läuft auf beiden Ständen: mit und ohne Widerrufstand je Person (server/lib/widerrufstand.mjs, STABIL).
   ========================================================================== */
// zeit-ok: echte Serverprozesse und Sicherungsstempel laufen auf der echten Uhr; alle fachlichen Daten sind davon unabhängig.
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { cp, mkdir, mkdtemp, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { aufbauen, adresse, GUT } from "./hilfen/szenario.mjs";
import { serverStarten } from "./hilfen/port.mjs";
import { statusAblegen } from "./hilfen/sicherungsstatus-ablegen.mjs";

const LIMIT = 240000;
const WURZEL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const STABIL = existsSync(path.join(WURZEL, "server/lib/widerrufstand.mjs"));
const BUECHER = ["zugang-widerrufe.json", "konto-widerrufe.json"];

/* Ergebnis je Probe: HTTP-Status. */
const OFFEN = { code: 200, sitzung: 200, konto: 200, person: 200, feed: 200, einladung: 200 };
/* Nach den Widerrufen, mit aktuellem Stand: alles zu. */
const ZU = { code: 403, sitzung: 401, konto: 403, person: 403, feed: 404, einladung: 410 };
/* Buch nicht prüfbar (fail-closed). Die widerrufene Sitzung ist in diesen Daten schon beendet (401). */
const UNPRUEFBAR = { code: 503, sitzung: 401, konto: 503, person: 503 };
const GESUND_OK = { status: "ok", widerrufbuch: "ok", kontowiderrufbuch: "ok", widerrufbuchsicherung: "ok" };
/* P0 (Betreiberentscheidung 3, 15.12.2026): Rücksprung erkannt oder nicht ausgeschlossen — nichts gilt (503), bis der
   Betreiber mit `widerrufstand-freigeben` freigibt (pruefungen/widerrufstand-ruecksprung-p0r.test.js). Was die Ablage schon
   beendet hat (Sitzung, Feed, Einladung), bleibt beendet. */
const RUECKSPRUNG = { code: 503, konto: 503, person: 503 };
const GESUND_RUECKSPRUNG = { status: "warnung", widerrufbuch: "warnung", kontowiderrufbuch: "warnung" };
/* Nach Serververlust (neuer Zustand, Sicherung von vor dem ersten Höchststand) fehlt der Höchststand an beiden Orten:
   die Freigabe nur bewusst mit --ohne-hoechststand (Review B1). */
const freigeben = (zustand, daten, kopie, ...mehr) => werkzeug("widerrufstand-freigeben", "--zustand", zustand, "--daten", daten,
  "--aktenzeichen", "PRUEF-WN-P0R", "--ohne-serverpruefung", "--kopie", kopie, ...mehr);

let Z, T;
const L = {};
let naechste = 0;
const neuerOrdner = async (was) => { const d = path.join(T, `${was}-${++naechste}`); await mkdir(d, { recursive: true }); return d; };
const kopieVon = async (von, was) => { const d = await neuerOrdner(was); await cp(von, d, { recursive: true }); return d; };
const kopie = (x) => JSON.parse(JSON.stringify(x));

/** Nur die Widerrufbücher (das, was der stündliche Job sichert). */
async function buecherKopie(von, was = "buecher") {
  const d = await neuerOrdner(was);
  for (const b of BUECHER) await cp(path.join(von, b), path.join(d, b));
  return d;
}

/** Das echte Werkzeug als eigener Prozess. */
function werkzeug(...args) {
  const r = spawnSync(process.execPath, ["werkzeug/ablage-sicherung.mjs", ...args], { cwd: WURZEL, encoding: "utf8",
    env: { ...process.env, CENTRIC_DATEN: "", CENTRIC_ZUSTAND: "" }, timeout: 60000 });
  return { code: r.status, text: `${r.stdout}${r.stderr}` };
}

async function mitServer(daten, zustand, arbeit, env = {}) {
  const sicherungStatus = path.join(daten, "..", path.basename(daten) + "-sicherung-status.json");
  await writeFile(sicherungStatus, JSON.stringify({ zeit: new Date().toISOString() }));
  const s = await serverStarten({ cwd: WURZEL, wartenMs: 60000, env: { CENTRIC_DATEN: daten, CENTRIC_ZUSTAND: zustand,
    NODE_ENV: "production", CENTRIC_ADMIN: "wn-nachweis-geheim", CENTRIC_AUFRAEUMEN: "aus", CENTRIC_UEBERWACHUNG: "aus",
    CENTRIC_ZUSTELL_TAKT: "aus", CENTRIC_WIDERRUFBUCH_SICHERUNG_STATUS: undefined, CENTRIC_SICHERUNG_STATUS: sicherungStatus, ...env } });
  try { return await arbeit(s); }
  finally {
    const aus = new Promise((ok) => (s.kind.exitCode !== null ? ok(undefined) : s.kind.once("exit", ok)));
    s.kind.kill("SIGTERM");
    await aus;
    await rm(sicherungStatus, { force: true }).catch(() => {});
  }
}

async function ruf(s, pfad, { rumpf = null, token = null, keks = null } = {}) {
  const kopf = {};
  if (rumpf) Object.assign(kopf, { "content-type": "application/json", origin: s.basis });
  if (token) kopf.authorization = `Bearer ${token}`;
  if (keks) kopf.cookie = keks;
  const r = await fetch(`${s.basis}${pfad}`, { method: rumpf ? "POST" : "GET", headers: kopf, ...(rumpf ? { body: JSON.stringify(rumpf) } : {}) });
  const text = await r.text();
  let daten = null;
  try { daten = JSON.parse(text); } catch { /* der Feed ist kein JSON */ }
  return { status: r.status, daten, keks: String(r.headers.get("set-cookie") || "").split(";")[0] };
}

/** /gesund: nach außen die Stufe, von der eigenen Maschine die drei Prüfungen. */
async function gesund(s) {
  const aussen = await ruf(s, "/gesund");
  const d = (await ruf(s, "/gesund?detail=1")).daten.pruefungen;
  return { status: aussen.daten.status, widerrufbuch: d.widerrufbuch.stufe, kontowiderrufbuch: d.kontowiderrufbuch.stufe,
    widerrufbuchsicherung: d.widerrufbuchsicherung.stufe };
}

async function konto(s) {
  const a = await ruf(s, "/api/account/anmelden", { rumpf: { email: L.email, passwort: GUT } });
  if (a.status !== 200) return a.status;
  return (await ruf(s, "/api/account/betrieb", { rumpf: { raum: L.raum }, keks: a.keks })).status;
}

/** Der Code der ausgeschiedenen Person: Anmeldung UND was er danach sieht. */
async function ausgeschieden(s) {
  const a = await ruf(s, "/api/anmelden", { rumpf: { zugangscode: L.ausgeschieden } });
  const st = a.status !== 200 ? a.status : (await ruf(s, "/api/bestand", { token: a.daten.token })).status;
  /* „zu“ ist zu, ob schon die Anmeldung (403) oder erst der Datenzugriff (401) abweist. */
  return st === 401 ? 403 : st;
}

/** Jeder widerrufene Zugang einmal. Die Einladung zuletzt (Einlösen verbraucht sie). `L.leitung` ist die Gegenprobe. */
async function proben(s) {
  const r = {
    code: (await ruf(s, "/api/anmelden", { rumpf: { zugangscode: L.widerrufen } })).status,
    sitzung: (await ruf(s, "/api/bestand", { token: L.sitzung })).status,
    konto: await konto(s),
    person: await ausgeschieden(s),
    feed: (await ruf(s, `/kalender/feed/${L.feed}.ics`)).status,
    einladung: (await ruf(s, "/api/einladung/annehmen", { rumpf: { einladung: L.einladung } })).status,
  };
  return r;
}
const leitung = async (s) => (await ruf(s, "/api/anmelden", { rumpf: { zugangscode: L.leitung } })).status;

/** Die Statuskopie des Jobs, wie der Host sie im Zustandsverzeichnis ablegt (gesiegelte Projektion, Kopien beglaubigt). */
async function statusMount(buecher) {
  const d = await neuerOrdner("status");
  return { CENTRIC_WIDERRUFBUCH_SICHERUNG_STATUS: await statusAblegen({ ziel: d, buecher, namen: BUECHER }) };
}

/** Serververlust: neue Verzeichnisse, Zurückspielen mit dem Werkzeug. */
async function neuerServer(sicherung, buecher, ...mehr) {
  const daten = await neuerOrdner("neu-daten"), zustand = await neuerOrdner("neu-zustand");
  const r = werkzeug("wiederherstellen", "--sicherung", sicherung, "--ziel", daten, "--zustand", zustand,
    "--ohne-serverpruefung", ...(buecher ? ["--widerrufbuch-kopie", buecher] : []), ...mehr);
  return { ...r, daten, zustand };
}
const marke = (zustand) => /marke=([0-9a-f]{24})/.exec(werkzeug("widerrufstand", "--zustand", zustand).text)?.[1];

beforeAll(async () => {
  Z = await aufbauen("wn");
  T = await mkdtemp(path.join(tmpdir(), "centric-wn-pruefung-"));
  const S = await import("../server/lib/widerrufbuch.mjs");
  const KB = await import("../server/lib/kontowiderrufbuch.mjs");
  const einladung = (await import("../server/funktionen/einladung.mjs")).default;
  const { kontoSchreiben } = await import("../server/lib/konten.mjs");
  const { ablageSchluessel } = await import("../server/lib/codes.mjs");
  const zustand = `${Z.wurzel}-zustand`;

  const l = await Z.arbeitsbereich("wn", { rolle: "leitung" });
  L.raum = l.raum;
  const speichern = async (aendern) => {
    const g = await Z.bearer(Z.daten, "/api/bestand", l.token);
    const b = kopie(g.daten.bestand);
    aendern(b.mandanten[0]);
    const w = await Z.bearer(Z.daten, "/api/bestand", l.token, { methode: "PUT", rumpf: { bestand: b, etag: g.daten.etag } });
    expect(w.status, JSON.stringify(w.daten)).toBe(200);
  };
  await speichern((m) => {
    for (const [id, vorname] of [["p_3", "Kim"], ["p_4", "Ali"], ["p_5", "Mia"]])
      m.personen.push({ ...kopie(m.personen.find((p) => p.id === "p_2")), id, vorname, nachname: "Probe" });
  });
  const code = async (name, felder) => {
    const c = `wn-nachweis-${name}-code-1846`;
    await kontoSchreiben(Z.laden(), ablageSchluessel(c), { name, bestand: l.raum, betrieb: 0, mandantId: "m1", ...felder });
    return c;
  };
  L.leitung = await code("leitung", { rolle: "leitung", person: "p_1" });
  L.widerrufen = await code("widerrufen", { rolle: "mitarbeiter", person: "p_2" });
  L.ausgeschieden = await code("ausgeschieden", { rolle: "mitarbeiter", person: "p_3" });
  L.email = adresse("wn-ma");
  const k = await Z.kontoAnlegen(L.email);
  await Z.mitgliedAnlegen(k.id, l.raum, "mitarbeiter", "p_4");
  await S.widerrufbuchStart(Z.laden());
  await KB.kontobuchStart(Z.laden());

  const anmelden = await Z.bearer(Z.daten, "/api/anmelden", null, { methode: "POST", rumpf: { zugangscode: L.widerrufen } });
  expect(anmelden.status, JSON.stringify(anmelden.daten)).toBe(200);
  L.sitzung = anmelden.daten.token;
  const feed = async () => {
    const f = await Z.bearer(Z.kalender, "/kalender/einrichten", l.token, { methode: "POST" });
    expect(f.status, JSON.stringify(f.daten)).toBe(200);
    return f.daten.geheim;
  };
  L.feed = await feed();
  const e = await Z.bearer(einladung, "/api/einladung", l.token, { methode: "POST", rumpf: { personId: "p_5", bestaetigung: { passwort: GUT } } });
  expect(e.status, JSON.stringify(e.daten)).toBe(200);
  L.einladung = e.daten.einladung;

  /* Stand 0 — VOR den Widerrufen: Datenstand als Kopie (Schnappschuss), Sicherung der Ablage, Sicherung der Bücher. */
  L.daten0 = await kopieVon(Z.wurzel, "daten0");
  L.buecher0 = await buecherKopie(zustand, "buecher0");
  const sichern = async () => {
    const ziel = await neuerOrdner("sicherungen");
    const r = werkzeug("sichern", "--quelle", Z.wurzel, "--ziel", ziel, "--ruhe", "0");
    expect(r.code, r.text).toBe(0);
    return path.join(ziel, (await readdir(ziel)).filter((n) => !n.startsWith("."))[0]);
  };
  L.sicherung0 = await sichern();
  if (STABIL) L.marke0 = marke(zustand);

  /* Die Widerrufe über die echten Wege. */
  const sperren = await Z.bearer(Z.daten, "/api/zugang-sperren", l.token, { methode: "POST", rumpf: { code: L.widerrufen } });
  expect(sperren.status, JSON.stringify(sperren.daten)).toBe(200);
  const entzug = await Z.A.mitgliedschaftEntziehen(Z.laden(), k.id, l.raum);
  expect(entzug.ok).toBe(true);
  await speichern((m) => { m.personen.find((p) => p.id === "p_3").austritt = "2024-03-31"; });
  await feed();                                                  // neuer Feed: der alte ist damit widerrufen
  const w = await Z.bearer(einladung, "/api/einladung/widerrufen", l.token, { methode: "POST", rumpf: { id: e.daten.id } });
  expect(w.status, JSON.stringify(w.daten)).toBe(200);

  /* Stand 1 — NACH den Widerrufen. */
  L.daten1 = await kopieVon(Z.wurzel, "daten1");
  L.buecher1 = await buecherKopie(zustand, "buecher1");
  L.sicherung1 = await sichern();
  if (STABIL) L.marke1 = marke(zustand);
}, LIMIT);
afterAll(async () => {
  await Z.abbauen();
  await rm(T, { recursive: true, force: true });
});

/** Aktuelle Daten bzw. Bücher als frische Arbeitskopie. */
const lage = async (daten, buecher) => [await kopieVon(daten, "daten"), await kopieVon(buecher, "zustand")];
const pruefen = (zustand, vorher) => werkzeug("widerrufbuch-pruefen", "--zustand", zustand, "--vorher", vorher);
const fehlend = (r) => Number(/fehlend=(\d+)/.exec(r.text)?.[1]);

describe("Kontrollen (die Proben greifen)", () => {
  it("Stand vor den Widerrufen: alles offen", async () => {
    const [d, z] = await lage(L.daten0, L.buecher0);
    await mitServer(d, z, async (s) => {
      expect(await proben(s), s.log()).toEqual(OFFEN);
      expect(await gesund(s)).toEqual(GESUND_OK);
    });
  }, LIMIT);

  it("aktueller Stand: alles zu, die Leitung kommt hinein", async () => {
    const [d, z] = await lage(L.daten1, L.buecher1);
    await mitServer(d, z, async (s) => {
      expect(await proben(s), s.log()).toEqual(ZU);
      expect(await leitung(s)).toBe(200);
      expect(await gesund(s)).toEqual(GESUND_OK);
    });
  }, LIMIT);
});

describe("Fall 1: älteres Buch über das neuere kopiert (Daten aktuell)", () => {
  it("im laufenden Server: " + (STABIL ? "erkannt, nichts gilt mehr (503), /gesund warnt" : "nichts lebt auf (die Ablage sperrt), /gesund bleibt ok") + "; das Werkzeug erkennt es", async () => {
    const [d, z] = await lage(L.daten1, L.buecher1);
    await mitServer(d, z, async (s) => {
      for (const b of BUECHER) await cp(path.join(L.buecher0, b), path.join(z, b));
      if (STABIL) {
        expect(await proben(s), s.log()).toEqual({ ...ZU, ...RUECKSPRUNG });
        await expect.poll(() => gesund(s), { timeout: 90000, interval: 1000 }).toMatchObject(GESUND_RUECKSPRUNG);
      } else {
        expect(await proben(s), s.log()).toEqual(ZU);
        expect(await gesund(s)).toEqual(GESUND_OK);
      }
      const r = pruefen(z, L.buecher1);
      expect([r.code, fehlend(r) > 0], r.text).toEqual([3, true]);
    });
  }, LIMIT);

  it("nach dem Neustart: der Start sammelt aus der Ablage nach, danach fehlt dem Buch nichts", async () => {
    const [d, z] = await lage(L.daten1, L.buecher0);
    await mitServer(d, z, async (s) => {
      expect(await proben(s), s.log()).toEqual(ZU);
      expect(await gesund(s)).toEqual(GESUND_OK);
    });
    const r = pruefen(z, L.buecher1);
    /* Mit Widerrufstand je Person trägt jede nachgetragene Zeile eine neue Zufallskennung: Die alte Zeile fehlt
       weiter, der Job meldet „Rücksprung“ (und sichert nicht), bis vereinigt wurde. */
    expect([r.code, fehlend(r)], r.text).toEqual(STABIL ? [3, 1] : [0, 0]);
  }, LIMIT);
});

describe("Fall 2: älteres Buch UND älterer Datenstand (Schnappschuss, Handkopie)", () => {
  it("Server allein: ALLES Widerrufene lebt auf, /gesund ok, kein Protokollhinweis", async () => {
    const [d, z] = await lage(L.daten0, L.buecher0);
    await mitServer(d, z, async (s) => {
      expect(await proben(s), s.log()).toEqual(OFFEN);
      expect(await gesund(s)).toEqual(GESUND_OK);
      expect(s.log()).not.toMatch(/(FEHLER|WARNUNG) (Rücksprung|Widerrufstand|Konto-Widerrufbuch|Widerrufbuch)/);
    });
  }, LIMIT);

  it("mit eingehängter Statuskopie (in Produktion NICHT eingehängt): /gesund warnt — " + (STABIL ? "die Zugänge sind zu (503)" : "die Zugänge bleiben trotzdem offen"), async () => {
    const [d, z] = await lage(L.daten0, L.buecher0);
    await mitServer(d, z, async (s) => {
      expect(s.log()).toMatch(/FEHLER Rücksprung des Zustands/);
      if (STABIL) {
        expect(await gesund(s)).toMatchObject({ ...GESUND_RUECKSPRUNG, widerrufbuchsicherung: "warnung" });
        expect(await proben(s), s.log()).toEqual({ ...RUECKSPRUNG, sitzung: 503, feed: 503, einladung: 503 });
      } else {
        expect(await gesund(s)).toEqual({ ...GESUND_OK, status: "warnung", widerrufbuchsicherung: "warnung" });
        expect(await proben(s), s.log()).toEqual(OFFEN);
      }
    }, await statusMount(L.buecher1));
  }, LIMIT);

  it("der stündliche Job erkennt es (widerrufbuch-pruefen, Exit 3)", async () => {
    const r = pruefen(await kopieVon(L.buecher0, "zustand"), L.buecher1);
    expect([r.code, fehlend(r) > 0], r.text).toEqual([3, true]);
  }, LIMIT);

  it("widerrufbuch-vereinen mit der letzten Buchsicherung: Code und Konto wieder zu; Feed und Einladung nicht", async () => {
    const [d, z] = await lage(L.daten0, L.buecher0);
    const r = werkzeug("widerrufbuch-vereinen", "--zustand", z, "--kopie", L.buecher1, "--daten", d, "--ohne-serverpruefung");
    expect(r.code, r.text).toBe(0);
    await mitServer(d, z, async (s) => {
      expect(await proben(s), s.log()).toEqual({ ...ZU,
        sitzung: ZU.sitzung,
        person: STABIL ? 403 : 200,                 // ohne Widerrufstand je Person steht die Deaktivierung nur in den Daten
        feed: 200, einladung: 200 });               // stehen in keinem Buch
      expect(await gesund(s)).toEqual(GESUND_OK);
    });
  }, LIMIT);

  it("neuere Bücher, ältere Daten von Hand zurückgelegt: das Buch schrumpft nicht, Code und Konto bleiben zu", async () => {
    const [d, z] = await lage(L.daten0, L.buecher1);
    await mitServer(d, z, async (s) => {
      const p = await proben(s);
      expect([p.code, p.konto, p.person], s.log()).toEqual([403, 403, STABIL ? 403 : 200]);
    });
    const r = pruefen(z, L.buecher1);
    expect([r.code, fehlend(r)], r.text).toEqual([0, 0]);
  }, LIMIT);
});

describe("Fall 3: Buch fehlt", () => {
  it("Start ohne Bücher: kein Code, kein Konto (503); /gesund warnt", async () => {
    const d = await kopieVon(L.daten1, "daten");
    await mitServer(d, await neuerOrdner("zustand-leer"), async (s) => {
      const p = await proben(s);
      expect(p, s.log()).toMatchObject(UNPRUEFBAR);
      expect(await gesund(s)).toMatchObject({ status: "warnung", widerrufbuch: "warnung", kontowiderrufbuch: "warnung" });
    });
  }, LIMIT);

  it("im laufenden Betrieb gelöscht: /gesund meldet es erst nach dem ersten Zugriff", async () => {
    const [d, z] = await lage(L.daten1, L.buecher1);
    await mitServer(d, z, async (s) => {
      for (const b of BUECHER) await rm(path.join(z, b));
      expect(await gesund(s)).toMatchObject({ widerrufbuch: "ok", kontowiderrufbuch: "ok" });
      expect(await leitung(s)).toBe(503);
      expect(await konto(s)).toBe(503);
      /* /gesund hält sein Ergebnis kurz vor. */
      await expect.poll(async () => (await gesund(s)).widerrufbuch, { timeout: 90000, interval: 1000 }).toBe("warnung");
    });
  }, LIMIT);

  it("ältere Daten, Bücher weg, widerrufbuch-neu: " + (STABIL ? "verlangt eine Entscheidung" : "legt ohne Rückfrage leere Bücher an — alles lebt auf"), async () => {
    const d = await kopieVon(L.daten0, "daten"), z = await neuerOrdner("zustand-neu");
    const neu = (...mehr) => ["widerrufbuch-neu", "kontowiderrufbuch-neu"].map((b) =>
      werkzeug(b, "--zustand", z, "--daten", d, "--ohne-serverpruefung", ...mehr));
    if (STABIL) {
      for (const r of neu()) expect([r.code, /--ohne-widerrufstand/.test(r.text)], r.text).toEqual([2, true]);
      for (const r of neu("--alte-zugaenge-freigeben", "PRUEF-WN-1")) expect(r.code, r.text).toBe(0);
    } else {
      for (const r of neu()) expect(r.code, r.text).toBe(0);
    }
    await mitServer(d, z, async (s) => {
      expect(await proben(s), s.log()).toEqual(OFFEN);
      expect(await gesund(s)).toEqual(GESUND_OK);
    });
  }, LIMIT);
});

describe("Fall 4: Serververlust", () => {
  it("nur Sicherungen von VOR den Widerrufen (Ablage und Bücher): " + (STABIL ? "Abbruch ohne Entscheidung" : "das Werkzeug spielt zurück, alles lebt auf"), async () => {
    const n = await neuerServer(L.sicherung0, L.buecher0);
    if (STABIL) {
      expect([n.code, /--ohne-widerrufstand/.test(n.text)], n.text).toEqual([2, true]);
      return;
    }
    expect(n.code, n.text).toBe(0);
    await mitServer(n.daten, n.zustand, async (s) => {
      /* Sitzungen und Einladungs-Token sind nie in der Ablagesicherung. */
      expect(await proben(s), s.log()).toEqual({ ...OFFEN, sitzung: 401, einladung: 410 });
      expect(await gesund(s)).toEqual(GESUND_OK);
    });
  }, LIMIT);

  it.runIf(STABIL)("dieselbe Lage mit einer VOR den Widerrufen festgehaltenen Marke: gesperrt; die jüngere Kopie verhindert die Freigabe — nur wer die alte Kopie als jüngste vorlegt, öffnet alles", async () => {
    const n = await neuerServer(L.sicherung0, L.buecher0, "--widerrufstand", L.marke0);
    expect(n.code, n.text).toBe(0);
    await mitServer(n.daten, n.zustand, async (s) => {
      expect(await proben(s), s.log()).toEqual({ ...OFFEN, ...RUECKSPRUNG, feed: 503, sitzung: 401, einladung: 410 });
    });
    expect(freigeben(n.zustand, n.daten, L.buecher1).code).toBe(2);
    /* Restrisiko: Ob die vorgelegte Kopie die jüngste ist, bestätigt der Betreiber. */
    expect(freigeben(n.zustand, n.daten, L.buecher0, "--ohne-hoechststand").code).toBe(0);
    await mitServer(n.daten, n.zustand, async (s) => {
      expect(await proben(s), s.log()).toEqual({ ...OFFEN, sitzung: 401, einladung: 410 });
      expect(await gesund(s)).toEqual(GESUND_OK);
    });
  }, LIMIT);

  it.runIf(STABIL)("dieselbe Lage mit der NACH den Widerrufen festgehaltenen Marke: Abbruch", async () => {
    const n = await neuerServer(L.sicherung0, L.buecher0, "--widerrufstand", L.marke1);
    expect([n.code, /Widerrufstand stimmt nicht/.test(n.text)], n.text).toEqual([2, true]);
  }, LIMIT);

  it.runIf(STABIL)("--ohne-widerrufstand: alles zu — entsperren weist ab, der widerrufene Code bleibt draußen", async () => {
    const n = await neuerServer(L.sicherung0, L.buecher0, "--ohne-widerrufstand", "PRUEF-WN-2");
    expect(n.code, n.text).toBe(0);
    await mitServer(n.daten, n.zustand, async (s) => {
      const p = await proben(s);
      expect([p.code, p.konto, p.person, p.einladung], s.log()).toEqual([403, 403, 403, 410]);
    });
    /* Ob der Code inzwischen widerrufen war, weiß nach diesem Lauf niemand: Das Betreiberwerkzeug entsperrt nicht. */
    const vorher = { d: process.env.CENTRIC_DATEN, z: process.env.CENTRIC_ZUSTAND };
    Object.assign(process.env, { CENTRIC_DATEN: n.daten, CENTRIC_ZUSTAND: n.zustand });
    try {
      const { planErmitteln } = await import("../server/lib/betreiber-wiedererteilung.mjs");
      await expect(planErmitteln(Z.laden(), { raum: L.raum, mandantId: "m1", personId: "p_2", art: "entsperren",
        anfrageAm: new Date().toISOString().slice(0, 10) })).rejects.toThrow(/ohne verlässlichen Widerrufstand/);
    } finally {
      process.env.CENTRIC_DATEN = vorher.d;
      if (vorher.z === undefined) delete process.env.CENTRIC_ZUSTAND; else process.env.CENTRIC_ZUSTAND = vorher.z;
    }
    await mitServer(n.daten, n.zustand, async (s) => {
      expect((await ruf(s, "/api/anmelden", { rumpf: { zugangscode: L.widerrufen } })).status, s.log()).toBe(403);
    });
  }, LIMIT);

  it("ältere Ablage, AKTUELLE Buchkopie: Code und Konto bleiben zu; der alte Kalenderfeed lebt auf", async () => {
    const n = await neuerServer(L.sicherung0, L.buecher1, ...(STABIL ? ["--widerrufstand", L.marke1] : []));
    expect(n.code, n.text).toBe(0);
    if (STABIL) {
      await mitServer(n.daten, n.zustand, async (s) => {
        expect(await proben(s), s.log()).toEqual({ ...ZU, ...RUECKSPRUNG, feed: 503 });
      });
      expect(freigeben(n.zustand, n.daten, L.buecher1, "--ohne-hoechststand").code).toBe(0);
    }
    await mitServer(n.daten, n.zustand, async (s) => {
      expect(await proben(s), s.log()).toEqual({ ...ZU, person: STABIL ? 403 : 200, feed: 200 });
      expect(await gesund(s)).toEqual(GESUND_OK);
    });
  }, LIMIT);

  it("AKTUELLE Ablage, ältere Buchkopie: alles bleibt zu (die Ablage trägt die Sperren)", async () => {
    const n = await neuerServer(L.sicherung1, L.buecher0, ...(STABIL ? ["--widerrufstand", L.marke0] : []));
    expect(n.code, n.text).toBe(0);
    if (STABIL) {
      await mitServer(n.daten, n.zustand, async (s) => {
        expect(await proben(s), s.log()).toEqual({ ...ZU, ...RUECKSPRUNG });
      });
      /* Die Zeile zur ausgeschiedenen Person trägt im neuen Buch eine neue Kennung: erst vereinigen, dann freigeben. */
      expect(freigeben(n.zustand, n.daten, L.buecher1).code).toBe(2);
      const v = werkzeug("widerrufbuch-vereinen", "--zustand", n.zustand, "--kopie", L.buecher1, "--daten", n.daten, "--ohne-serverpruefung");
      expect(v.code, v.text).toBe(0);
      const r = freigeben(n.zustand, n.daten, L.buecher1, "--ohne-hoechststand");
      expect(r.code, r.text).toBe(0);
    }
    await mitServer(n.daten, n.zustand, async (s) => {
      expect(await proben(s), s.log()).toEqual(ZU);
      expect(await gesund(s)).toEqual(GESUND_OK);
    });
    /* Code und Konto stehen danach auch im Buch des neuen Servers (mit Widerrufstand je Person fehlt nur die alte
       Zufallskennung der Zeile zur ausgeschiedenen Person). */
    const r = pruefen(n.zustand, L.buecher1);
    expect([r.code, fehlend(r)], r.text).toEqual([0, 0]);
  }, LIMIT);
});
