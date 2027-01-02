/* ==========================================================================
   SPERRE JE RAUM: Ließ sich der Widerrufstand in EINEM Raum beim Start nicht anwenden, ist nur dieser Raum zu (503) —
   bis zum nächsten Start, auch wenn er zwischendurch wieder lesbar wird. In ihm wird nichts entfernt. Andere Räume und
   der eigene Betreiberzugang gelten weiter. Zugriffsmatrix gegen echte Serverprozesse, die zentralen Prüfstellen dazu
   in diesem Prozess. Nur synthetische Daten.
   ========================================================================== */
// zeit-ok: echte Serverprozesse laufen auf der echten Uhr; alle fachlichen Daten sind davon unabhängig.
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { cp, mkdir, mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { createHash } from "node:crypto";
import { fileURLToPath } from "node:url";
import { aufbauen, adresse, GUT } from "./hilfen/szenario.mjs";
import { serverStarten } from "./hilfen/port.mjs";
import { hotp, base32Dekodieren, schrittZu } from "../server/lib/zweifaktor.mjs";

const LIMIT = 240000;
const WURZEL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const hash = (s) => createHash("sha256").update(String(s)).digest("hex");
const kopie = (x) => JSON.parse(JSON.stringify(x));

let Z, T, einladung;
const L = { a: {}, b: {} };
let naechste = 0;
const neuerOrdner = async (was) => { const d = path.join(T, `${was}-${++naechste}`); await mkdir(d, { recursive: true }); return d; };
const kopieVon = async (von, was) => { const d = await neuerOrdner(was); await cp(von, d, { recursive: true }); return d; };

/** Eine Ablage in diesem Prozess ansehen. */
async function inAblage(daten, arbeit) {
  const vorher = process.env.CENTRIC_DATEN;
  process.env.CENTRIC_DATEN = daten;
  try { return await arbeit(); } finally { process.env.CENTRIC_DATEN = vorher; }
}

const starten = (daten, zustand) => serverStarten({ cwd: WURZEL, wartenMs: 90000, env: { CENTRIC_DATEN: daten,
  CENTRIC_ZUSTAND: zustand, NODE_ENV: "production", CENTRIC_ADMIN: "widerrufstand-sm-geheim", CENTRIC_AUFRAEUMEN: "aus",
  CENTRIC_UEBERWACHUNG: "aus", CENTRIC_ZUSTELL_TAKT: "aus" } });
async function anhalten(s) {
  const aus = new Promise((ok) => (s.kind.exitCode !== null ? ok(undefined) : s.kind.once("exit", ok)));
  s.kind.kill("SIGTERM");
  await aus;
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
  return { status: r.status, daten, keks: (r.headers.get("set-cookie") || "").split(";")[0] };
}

/** Jeder Zugriffsweg eines Raums einmal. */
async function zugaenge(s, R) {
  const konto = await ruf(s, "/api/account/anmelden", { rumpf: { email: R.email, passwort: GUT } });
  expect(konto.status, `Kontoanmeldung (kein Raum): ${JSON.stringify(konto.daten)}`).toBe(200);
  return {
    codeAnmeldung: (await ruf(s, "/api/anmelden", { rumpf: { zugangscode: R.code } })).status,
    codeSitzung: (await ruf(s, "/api/bestand", { token: R.codeToken })).status,
    codeFeed: (await ruf(s, `/kalender/feed/${R.codeGeheim}.ics`)).status,
    betriebsauswahl: (await ruf(s, "/api/account/betrieb", { rumpf: { raum: R.raum }, keks: konto.keks })).status,
    kontoSitzung: (await ruf(s, "/api/bestand", { token: R.kontoToken })).status,
    kontoFeed: (await ruf(s, `/kalender/feed/${R.kontoGeheim}.ics`)).status,
    sicherungsschluessel: (await ruf(s, "/api/vollausgabe", { token: R.sk })).status,
  };
}
const alle = (status) => ({ codeAnmeldung: status, codeSitzung: status, codeFeed: status, betriebsauswahl: status,
  kontoSitzung: status, kontoFeed: status, sicherungsschluessel: status });

const einloesen = async (s, R) => (await ruf(s, "/api/einladung/annehmen", { rumpf: { einladung: R.einladung } })).status;

/** Der eigene Zugang des Betreibers — er liegt hier im Raum a. */
async function betreiber(s) {
  const naechsterSchritt = Math.max(L.betreiberLetzterSchritt + 1, schrittZu(Date.now())); // zeit-ok: unbenutzt in jeder Kopie der Ablage und innerhalb ±1
  return {
    anmeldung: await ruf(s, "/api/anmelden", { rumpf: { zugangscode: L.betreiber, zweifaktor: hotp(base32Dekodieren(L.betreiberGeheimnis), naechsterSchritt) } })
      .then((r) => (r.status === 200 ? 200 : `${r.status} ${JSON.stringify(r.daten)}`)),
    sitzung: (await ruf(s, `/api/zugaenge-uebersicht?bestand=${L.b.raum}`, { token: L.betreiberToken })).status,
  };
}

/** Die Fallen in Raum a: Jeder dieser Zugriffe entfernt etwas, sobald er bis zu seiner Prüfung kommt. */
const fallen = async (s) => ({
  feed: (await ruf(s, `/kalender/feed/${L.falle.geheim}.ics`)).status,
  sitzung: (await ruf(s, "/api/bestand", { token: L.falle.token })).status,
  sicherungsschluessel: (await ruf(s, "/api/vollausgabe", { token: L.falle.sk })).status,
});
const vorhanden = (daten) => inAblage(daten, async () => {
  const sitzungen = Z.ablageArbeit();
  return {
    feed: !!(await Z.laden().get(`feed:${hash(L.falle.geheim)}`, { type: "json" })),
    sitzung: !!(await sitzungen.get(`t:${hash(L.falle.token)}`, { type: "json" })),
    sicherungsschluessel: !!(await sitzungen.get(`sk:${hash(L.falle.sk)}`, { type: "json" })),
  };
});
const ALLES_DA = { feed: true, sitzung: true, sicherungsschluessel: true };

/** Die Kern-Dateien eines Raums in einer Ablage. */
async function kernDateien(verzeichnis, raum) {
  const aus = [];
  for (const e of await readdir(verzeichnis, { withFileTypes: true, recursive: true }))
    if (e.isFile() && decodeURIComponent(e.name).startsWith(`kern:${raum}`)) aus.push(path.join(e.parentPath, e.name));
  return aus;
}

beforeAll(async () => {
  Z = await aufbauen("widerrufstand-raumsperre");
  T = await mkdtemp(path.join(tmpdir(), "centric-widerrufstand-raumsperre-pruefung-"));
  einladung = (await import("../server/funktionen/einladung.mjs")).default;
  const S = await import("../server/lib/widerrufbuch.mjs");
  const KB = await import("../server/lib/kontowiderrufbuch.mjs");
  const { kontoSchreiben, kontoAendern } = await import("../server/lib/konten.mjs");
  const { ablageSchluessel } = await import("../server/lib/codes.mjs");
  const zustand = `${Z.wurzel}-zustand`;
  const code = async (name, felder) => {
    const c = `widerrufstand-sm-${name}-1846`;
    await kontoSchreiben(Z.laden(), ablageSchluessel(c), { name, betrieb: 0, mandantId: "m1", ...felder });
    return c;
  };
  const anmelden = async (rumpf) => {
    const a = await Z.bearer(Z.daten, "/api/anmelden", null, { methode: "POST", rumpf });
    expect(a.status, JSON.stringify(a.daten)).toBe(200);
    return a.daten;
  };
  const feed = async (token) => {
    const f = await Z.bearer(Z.kalender, "/kalender/einrichten", token, { methode: "POST" });
    expect(f.status, JSON.stringify(f.daten)).toBe(200);
    return f.daten.geheim;
  };
  const schluessel = async (token) => {
    const s = await Z.bearer(Z.daten, "/api/sicherungsschluessel", token, { methode: "POST", rumpf: { tage: 30 } });
    expect(s.status, JSON.stringify(s.daten)).toBe(200);
    return s.daten.schluessel;
  };
  const personenAendern = async (token, aendern) => {
    const g = await Z.bearer(Z.daten, "/api/bestand", token);
    const neu = kopie(g.daten.bestand);
    aendern(neu.mandanten[0].personen);
    const w = await Z.bearer(Z.daten, "/api/bestand", token, { methode: "PUT", rumpf: { bestand: neu, etag: g.daten.etag } });
    expect(w.status, JSON.stringify(w.daten)).toBe(200);
  };

  for (const x of ["a", "b"]) {
    await Z.taktLeeren();
    const w = await Z.arbeitsbereich(`sm-${x}`, { rolle: "leitung" });
    const R = L[x];
    R.raum = w.raum;
    R.email = w.k.email;
    R.kontoToken = w.token;
    await personenAendern(w.token, (p) => p.push({ ...p[1], id: "p_3", vorname: "Ada", nachname: "Probe" }));
    const e = await Z.bearer(einladung, "/api/einladung", w.token,
      { methode: "POST", rumpf: { personId: "p_3", bestaetigung: { passwort: GUT } } });
    expect(e.status, JSON.stringify(e.daten)).toBe(200);
    R.einladung = e.daten.einladung;
    R.sk = await schluessel(w.token);
    R.kontoGeheim = await feed(w.token);
    R.code = await code(`${x}-ma`, { bestand: w.raum, rolle: "mitarbeiter", person: "p_2" });
    R.codeToken = (await anmelden({ zugangscode: R.code })).token;
    R.codeGeheim = await feed(R.codeToken);
  }

  /* Die Fallen in Raum a. */
  L.falle = {};
  const l3 = await code("falle-sitzung", { bestand: L.a.raum, rolle: "leitung", person: "p_1" });
  L.falle.token = (await anmelden({ zugangscode: l3 })).token;
  const l4 = await code("falle-schluessel", { bestand: L.a.raum, rolle: "leitung", person: "p_1" });
  L.falle.sk = await schluessel((await anmelden({ zugangscode: l4 })).token);
  for (const c of [l3, l4])
    await kontoAendern(Z.laden(), ablageSchluessel(c), (f) => ({ ...f, gesperrt: true }));
  L.falle.geheim = "falle-feed-ohne-betrieb-1846-0123456789";
  await Z.laden().setJSON(`feed:${hash(L.falle.geheim)}`, { bestand: L.a.raum, personId: "p_1", seit: "2026-01-01T00:00:00.000Z" });

  /* Betreiber mit zweitem Faktor, sein Zugang liegt in Raum a. */
  await Z.taktLeeren();
  L.betreiber = await code("Betreiber", { bestand: L.a.raum, rolle: "betreiber", person: null });
  const g = await Z.bearer(Z.daten, "/api/anmelden", null, { methode: "POST", rumpf: { zugangscode: L.betreiber, zweifaktorAktion: "beginnen" } });
  expect(g.status, JSON.stringify(g.daten)).toBe(200);
  L.betreiberGeheimnis = g.daten.geheimnis;
  if (30_000 - (Date.now() % 30_000) < 3_000) await new Promise((r) => setTimeout(r, 3_200)); // zeit-ok: verhindert -2-Sprung bei 30s-Taktwechsel
  const startSchritt = schrittZu(Date.now()); // zeit-ok: gemeinsamer Startschritt gegen Serveruhr
  await anmelden({ zugangscode: L.betreiber, zweifaktorAktion: "bestaetigen", zweifaktor: hotp(base32Dekodieren(L.betreiberGeheimnis), startSchritt - 1) });
  const loginSchritt = Math.max(startSchritt, schrittZu(Date.now())); // zeit-ok: unbenutzt und innerhalb ±1
  L.betreiberLetzterSchritt = loginSchritt;
  L.betreiberToken = (await anmelden({ zugangscode: L.betreiber, zweifaktor: hotp(base32Dekodieren(L.betreiberGeheimnis), loginSchritt) })).token;

  await S.widerrufbuchStart(Z.laden());
  await KB.kontobuchStart(Z.laden());

  /* Eine offene Einschränkung im Buch (dritter Raum), damit der Start die Räume abgleicht. */
  await Z.taktLeeren();
  const c = await Z.arbeitsbereich("sm-c", { rolle: "leitung" });
  await personenAendern(c.token, (p) => { p.find((x) => x.id === "p_2").status = "inaktiv"; });
  await Z.taktLeeren();

  L.ablage = await kopieVon(Z.wurzel, "ablage");
  L.zustand = await kopieVon(zustand, "zustand");
}, LIMIT);
afterAll(async () => {
  await Z.abbauen();
  await rm(T, { recursive: true, force: true });
});

describe("Zugriffsmatrix: ein beim Start unlesbarer Raum", () => {
  it("lesbar: alle Wege beider Räume gelten (die Proben greifen)", async () => {
    const s = await starten(await kopieVon(L.ablage, "daten"), await kopieVon(L.zustand, "zustand"));
    try {
      expect(await zugaenge(s, L.a), s.log()).toEqual(alle(200));
      expect(await zugaenge(s, L.b), s.log()).toEqual(alle(200));
      expect(await einloesen(s, L.a)).toBe(200);
      expect(await betreiber(s)).toEqual({ anmeldung: 200, sitzung: 200 });
      expect(s.log()).not.toMatch(/(FEHLER|WARNUNG) Widerrufstand/);
    } finally { await anhalten(s); }
  }, LIMIT);

  it("unlesbar: nur dieser Raum ist zu, nichts wird entfernt, auch wieder lesbar erst nach dem Neustart", async () => {
    const daten = await kopieVon(L.ablage, "daten"), zustand = await kopieVon(L.zustand, "zustand");
    const dateien = await kernDateien(daten, L.a.raum);
    expect(dateien.length, "Kern-Datei des Raums").toBeGreaterThan(0);
    const inhalt = await Promise.all(dateien.map((d) => readFile(d)));
    await Promise.all(dateien.map((d) => writeFile(d, "{kaputt")));

    let s = await starten(daten, zustand);
    try {
      expect(await zugaenge(s, L.b), s.log()).toEqual(alle(200));
      expect(await zugaenge(s, L.a), s.log()).toEqual(alle(503));
      expect(s.log()).toMatch(/FEHLER Widerrufstand: 1 Raum\/Räume .*gesperrt.*neu starten/);
      expect(await betreiber(s), "eigener Zugang des Betreibers").toEqual({ anmeldung: 200, sitzung: 200 });
      expect(await einloesen(s, L.a), "Einladung im gesperrten Raum").toBe(503);
      expect(await einloesen(s, L.b)).toBe(200);
      /* Öffentlich nur die Stufe; die Anzahl steht in der Lage dahinter (unten geprüft). */
      expect((await ruf(s, "/gesund")).daten).toEqual({ status: "warnung" });
      expect(await fallen(s), s.log()).toEqual({ feed: 503, sitzung: 503, sicherungsschluessel: 503 });
      expect(await vorhanden(daten)).toEqual(ALLES_DA);

      /* Wieder lesbar im laufenden Betrieb: Der Abgleich hat nicht stattgefunden, also weiter zu. */
      await Promise.all(dateien.map((d, i) => writeFile(d, inhalt[i])));
      expect(await zugaenge(s, L.a), s.log()).toEqual(alle(503));
      expect(await fallen(s)).toEqual({ feed: 503, sitzung: 503, sicherungsschluessel: 503 });
      expect(await vorhanden(daten)).toEqual(ALLES_DA);
    } finally { await anhalten(s); }

    s = await starten(daten, zustand);
    try {
      expect(s.log()).not.toMatch(/FEHLER Widerrufstand/);
      expect(await zugaenge(s, L.a), s.log()).toEqual(alle(200));
      expect(await einloesen(s, L.a), "die Einladung war nicht verbraucht").toBe(200);
      /* Gegenprobe: Ohne Sperre entfernen dieselben Zugriffe wirklich etwas. */
      expect(await fallen(s), s.log()).toEqual({ feed: 404, sitzung: 401, sicherungsschluessel: 401 });
      expect(await vorhanden(daten)).toEqual({ feed: false, sitzung: false, sicherungsschluessel: false });
    } finally { await anhalten(s); }
  }, LIMIT);
});

describe("Zentrale Prüfstellen (in diesem Prozess)", () => {
  let tor, S, KB, AS, ZE, V;
  const ZU = "raum-gesperrt-sm", OFFEN = "raum-offen-sm";
  beforeAll(async () => {
    tor = await import("../server/lib/widerrufstand-tor.mjs");
    S = await import("../server/lib/widerrufbuch.mjs");
    KB = await import("../server/lib/kontowiderrufbuch.mjs");
    AS = await import("../server/lib/arbeitssitzung.mjs");
    ZE = await import("../server/lib/zugangscode-ersteinrichtung.mjs");
    V = await import("../server/lib/versand.mjs");
    process.env.CENTRIC_DATEN = Z.wurzel;
    S.widerrufbuchVergessen(); KB.kontowiderrufbuchVergessen();
  }, LIMIT);

  it("ohne gesperrten Raum braucht niemand eine Raumangabe", async () => {
    expect(tor.widerrufstandZuFuer(undefined)).toBe(false);
    expect(await S.istWiderrufen(Z.laden(), ["x"])).toBe(false);
    expect(await KB.kontoZugangImBuch(Z.laden(), "a_x")).toBe(null);
  });

  it("mit gesperrtem Raum: er selbst und eine fehlende Angabe sind zu, andere offen", async () => {
    tor.widerrufstandRaeumeSperren([ZU]);
    expect(tor.widerrufstandTorZu(), "das gemeinsame Tor bleibt offen").toBe(false);
    expect(tor.widerrufstandRaeumeZahl()).toBe(1);
    const lage = KB.kontoWiderrufbuchLage();
    expect(lage.stufe).toBe("warnung");
    expect(lage.text).toMatch(/1 Raum\/Räume gesperrt/);
    expect(lage.text, "nur die Anzahl, keine Raumkennung").not.toContain(ZU);
    for (const raum of [ZU, undefined, ""]) {
      await expect(S.istWiderrufen(Z.laden(), ["x"], { raum }), String(raum)).rejects.toThrow(/nicht angewandt/);
      await expect(KB.kontoZugangImBuch(Z.laden(), "a_x", { raum }), String(raum)).rejects.toThrow(/nicht angewandt/);
    }
    expect(await S.istWiderrufen(Z.laden(), ["x"], { raum: OFFEN })).toBe(false);
    expect(await KB.kontoZugangImBuch(Z.laden(), "a_x", { raum: OFFEN })).toBe(null);
    expect(await S.istWiderrufen(Z.laden(), ["x"], { raum: ZU, betreiber: true }), "eigener Zugang").toBe(false);
  });

  it("reine Kontowege, die keinen Raum öffnen, bleiben offen", async () => {
    expect(await KB.kontoZugangImBuch(Z.laden(), "a_x", { ohneRaum: true })).toBe(null);
    expect(await KB.kontoFaktorPflichtImBuch(Z.laden(), "a_x")).toBe(false);
    expect(await KB.passwortAbgeloestImBuch(Z.laden(), "a_x", "pruefwert")).toBe(false);
  });

  it("Sicherungsschlüssel im gesperrten Raum: abgewiesen, nie endgültig", async () => {
    for (const bestand of [ZU, undefined]) {
      for (const ersteller of [null, { art: "konto", accountId: "a_fort", epoche: 1, generation: 1, person: "p_1" }])
        expect(await AS.sicherungsschluesselPruefen(Z.laden(), { bestand, ersteller }))
          .toEqual({ ok: false, grund: "sk-widerrufstand", endgueltig: false });
    }
  });

  it("Ersteinrichtung: im gesperrten Raum weder geprüft noch verbraucht, im anderen gültig", async () => {
    const eins = async (raum) => {
      await Z.betriebAnlegen(raum);
      const konto = await Z.kontoAnlegen(adresse("sm-ee"));
      await Z.mitgliedAnlegen(konto.id, raum);
      const e = await ZE.ersteinrichtungscodeAnlegen(Z.laden(),
        { raum, mandantId: "m1", person: "p_1", name: "Probe", accountId: konto.id });
      expect(e.ok, JSON.stringify(e)).toBe(true);
      const { neuHash } = await import("../server/lib/codes.mjs");
      return { code: e.code, accountId: konto.id, schluessel: neuHash(e.code) };
    };
    const zu = await eins(ZU), offen = await eins(OFFEN);
    expect(await ZE.ersteinrichtungFuerKonto(Z.laden(), zu)).toEqual({ ok: false, grund: "lesen" });
    let gerufen = 0;
    expect(await ZE.ersteinrichtungEinloesen(Z.laden(), [zu.schluessel], async () => { gerufen++; return { ok: true }; }))
      .toEqual({ ok: false, grund: "lesen" });
    expect(gerufen).toBe(0);
    expect((await ZE.ersteinrichtungFuerKonto(Z.laden(), offen)).ok).toBe(true);
    expect((await ZE.ersteinrichtungEinloesen(Z.laden(), [offen.schluessel], async () => ({ ok: true }))).ok).toBe(true);
  }, LIMIT);

  it("ein Schreibvorgang im gesperrten Raum hebt im Buch nichts auf", async () => {
    const WS = await import("../server/lib/widerrufstand.mjs");
    const wer = KB.personKennung(ZU, "m1", "p_2");
    await WS.einschraenkungenNachtragen(Z.laden(), [{ wer, soll: [{ art: "ruht", ab: "" }] }]);
    const kern = (mehr) => ({ mandanten: [{ id: "m1", personen: [{ id: "p_2", ...mehr }] }] });
    /* Die Ruhe fehlt in der Ablage, weil sie nicht angewandt ist; der neue Stand trägt nur einen Austritt. */
    await WS.einschraenkungenFesthalten(Z.laden(), ZU, kern({}), kern({ austritt: "2030-01-01" }));
    const { zustandsVerzeichnis } = await import("../server/lib/schluesselepoche.mjs");
    const offen = WS.offeneEinschraenkungen(await KB.kontobuchLesen(zustandsVerzeichnis()));
    expect((offen.get(wer) || []).map((e) => e.art).sort()).toEqual(["austritt", "ruht"]);
  });

  it("Zustell-Warteschlange: ein gesperrter Raum wird zurückgestellt, nichts entfällt", async () => {
    const satz = (raum) => ({ raum, mandantId: "m1", nid: "n-gibt-es-nicht", kanal: "mail", naechster: "2026-01-01T00:00:00.000Z" });
    await Z.laden().setJSON("zustellwarte:sm-zu", satz(ZU));
    await Z.laden().setJSON("zustellwarte:sm-offen", satz(OFFEN));
    await V.nachfassen(Z.laden());
    expect(await Z.laden().get("zustellwarte:sm-zu", { type: "json" }), "bleibt liegen").toBeTruthy();
    expect(await Z.laden().get("zustellwarte:sm-offen", { type: "json" }), "Gegenprobe: entfallen").toBeFalsy();
  });
});
