/* ==========================================================================
   PUSH-1 (Betreiberbeschluss 11.12.2026, Option C): zwei serverseitige Sperren für Web Push, drei Betriebszustände.
   zeit-ok: echte Uhr nur für Zeitstempel in synthetischen Testdaten (Mitteilungen, Protokollsuche); keine Zeitlogik unter Test.

   Geprüft über die echten Handler (zustellung.mjs, daten.mjs) und die echte Zustellkette (versand.mjs, webpush.mjs);
   Mail und der Versand an die Push-Dienste sind ersetzt (kein Netz). Nur synthetische Daten.
   - Standardwerte: ohne Angabe, leer, false = Normalbetrieb (heutiges Verhalten); jede andere Angabe sperrt.
   - Zustandsmatrix 3 Zustände × Anmelden / Abmelden / Schlüsselabfrage / Zustellen (Push, Mail).
   - Rechte: keine Selbstbedienung (kein Weg, kein Rumpf, keine Rolle setzt eine Sperre).
   - Protokoll: Zustandsänderung einmal, ohne Werte, Geheimnisse, Endpunkte oder Personenkennungen.
   - Betreiberalarmierung (Webhook) unabhängig von beiden Sperren.
   Offen und hier NICHT belegt: Zustellung auf echten Geräten (Android, iOS-Startbildschirm-App), docs/acc45/PUSH-1-NACHWEIS.md.
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll, beforeEach, afterEach, vi } from "vitest";
import { mkdtemp, rm, readFile } from "node:fs/promises";
import { readFileSync, readdirSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

const post = vi.hoisted(() => ({ mails: [], pushes: [] }));
vi.mock("../server/lib/post.mjs", async (original) => ({
  ...(await original()),
  sendeMail: async (an, betreff, text) => { post.mails.push({ an, betreff, text }); return { ok: true }; },
}));
/* Die echte sendePush (mit Sperre) läuft; ersetzt ist nur die Bibliothek dahinter, die sonst ins Netz ginge. */
vi.mock("web-push", () => ({
  setVapidDetails: () => {},
  sendNotification: async (anmeldung) => { post.pushes.push(anmeldung && anmeldung.endpoint); return { statusCode: 201 }; },
}));

const WURZEL = path.resolve(import.meta.dirname, "..");
const WIRT = "127.0.0.1:3000";
const SPERREN = ["CENTRIC_PUSH_ANMELDUNG_SPERRE", "CENTRIC_PUSH_ZUSTELLUNG_SPERRE"];
const ZUSTAENDE = {
  normal: {},
  eingeschraenkt: { CENTRIC_PUSH_ANMELDUNG_SPERRE: "true" },
  sicherheitsabschaltung: { CENTRIC_PUSH_ANMELDUNG_SPERRE: "true", CENTRIC_PUSH_ZUSTELLUNG_SPERRE: "true" },
};
const setzen = (belegung) => { for (const n of SPERREN) delete process.env[n]; Object.assign(process.env, belegung); };

let wurzel, laden, daten, zustellung, kontoSchreiben, ablageSchluessel, B, V, PB, SC;
let nr = 0;
const anfrage = async (handler, pfad, { methode = "POST", rumpf, token } = {}) => {
  nr += 1;
  const kopf = { host: WIRT, origin: `http://${WIRT}`, "x-forwarded-for": `10.9.${Math.floor(nr / 250)}.${nr % 250}` };
  if (methode !== "GET") kopf["content-type"] = "application/json";
  if (token) kopf.authorization = `Bearer ${token}`;
  const a = await handler(new Request(`http://${WIRT}${pfad}`, { method: methode, headers: kopf,
    ...(methode === "GET" ? {} : { body: JSON.stringify(rumpf || {}) }) }), {});
  const text = await a.text();
  let d = {}; try { d = JSON.parse(text); } catch { /* leer */ }
  return { status: a.status, text, ...d };
};
const ANM = (e) => ({ anmeldung: { endpoint: `https://fcm.googleapis.com/push/${e}`, keys: { p256dh: "BAbc_-12=", auth: "xy_-9" } } });
const person = (id, rolle, extra = {}) => ({ id, vorname: `V${id}`, nachname: `N${id}`, rolle, bereich: "e1",
  zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }], email: `${id}@kunde.example`, ...extra });
const nachricht = (id, personId) => ({ id, personId, art: "planFreigegeben", titel: "T", text: "X", ziel: "meine", zeit: "x",
  erstellt: new Date().toISOString(), gelesen: false, dringend: false });
const T = {};
async function sitzung(code, rolle, personId, mandantId) {
  await kontoSchreiben(laden(), ablageSchluessel(code), { name: `${rolle} ${personId}`, bestand: "ph1", rolle, person: personId,
    betrieb: 0, ...(mandantId ? { mandantId } : {}), angelegt: "2026-01-01T00:00:00.000Z" });
  const a = await anfrage(daten, "/api/anmelden", { rumpf: { zugangscode: code } });
  expect(a.token, JSON.stringify(a)).toBeTruthy();
  return a.token;
}
const pushStand = async (id) => await laden().get(V.statusSchluessel("ph1", "m-a", id, "push"), { type: "json" });

beforeAll(async () => {
  wurzel = await mkdtemp(path.join(tmpdir(), "centric-push1-"));
  process.env.CENTRIC_DATEN = wurzel;
  process.env.CENTRIC_ABLAGE = "dateien";
  process.env.CENTRIC_PFEFFER = "pfeffer-nur-zum-pruefen-0123456789";
  process.env.CENTRIC_ZUSTELL_BACKOFF = "0,0";
  process.env.VAPID_PUBLIC = "synthetisch-oeffentlich";
  process.env.VAPID_PRIVATE = "synthetisch-privat";
  const { getStore } = await import("../server/lib/ablage.mjs");
  laden = () => getStore({ name: "centric", consistency: "strong" });
  SC = await import("../server/lib/schutz.mjs");
  for (const art of ["zustellen", "schreiben", "anmelden"]) SC.GRENZEN[art] = { ...SC.GRENZEN[art], versuche: 100000 };
  daten = (await import("../server/funktionen/daten.mjs")).default;
  zustellung = (await import("../server/funktionen/zustellung.mjs")).default;
  ({ kontoSchreiben } = await import("../server/lib/konten.mjs"));
  ({ ablageSchluessel } = await import("../server/lib/codes.mjs"));
  B = await import("../server/lib/bestand.mjs");
  V = await import("../server/lib/versand.mjs");
  PB = await import("../server/lib/push-betrieb.mjs");
  const nachrichten = [];
  for (const z of Object.keys(ZUSTAENDE)) for (const k of ["push", "alt"]) nachrichten.push(nachricht(`n-${z}-${k}`, "a1"));
  await B.bestandSchreiben(laden(), "ph1", { version: 9, mandanten: [
    { id: "m-a", name: "A", einheiten: [{ id: "e1" }], personen: [person("a1", "mitarbeiter"), person("p1", "planer", { bereich: "ALLE" }),
      person("l1", "leitung", { bereich: "ALLE" }), person("r1", "betriebsrat", { bereich: "ALLE" })],
    abweichungen: {}, notrufe: [], anfragen: [], nachrichten }] }, { durch: "Pruefung" });
  T.a1 = await sitzung("PH1A-AAAA-0001", "mitarbeiter", "a1", "m-a");
  T.p1 = await sitzung("PH1P-PPPP-0002", "planer", "p1", "m-a");
  T.l1 = await sitzung("PH1L-LLLL-0003", "leitung", "l1", "m-a");
  T.r1 = await sitzung("PH1R-RRRR-0004", "betriebsrat", "r1", "m-a");
  T.betr = await sitzung("PH1B-BTRB-0005", "betreiber", null, null);
});
afterAll(async () => {
  setzen({});
  /* Nachlaufende Spureinträge dürfen das Aufräumen nicht scheitern lassen (ENOTEMPTY in der CI). */
  await rm(wurzel, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
});
beforeEach(() => { post.mails.length = 0; post.pushes.length = 0; setzen({}); PB.pushBetriebZuruecksetzenFuerPruefungen(); });
afterEach(() => { setzen({}); });

describe("Standardwerte: fehlende oder unbekannte Angabe", () => {
  it("ohne Angabe, leer, false (getrimmt, beliebige Schreibweise) = Normalbetrieb wie heute", () => {
    for (const w of [undefined, "", "  ", "false", "FALSE", " False "]) {
      setzen(w === undefined ? {} : { CENTRIC_PUSH_ANMELDUNG_SPERRE: w, CENTRIC_PUSH_ZUSTELLUNG_SPERRE: w });
      expect(PB.pushBetrieb(), JSON.stringify(w)).toEqual({ zustand: "normal", anmeldungGesperrt: false, zustellungGesperrt: false });
    }
  });
  it("jede andere Angabe sperrt (sicherer Zustand): true, Tippfehler, 1, ja, 0, nein, Unsinn", () => {
    for (const w of ["true", "TRUE", "True", "1", "0", "ja", "nein", "an", "aus", "wahr", "false1", "unsinn"]) {
      setzen({ CENTRIC_PUSH_ANMELDUNG_SPERRE: w });
      expect(PB.pushBetrieb().zustand, w).toBe("eingeschraenkt");
      setzen({ CENTRIC_PUSH_ZUSTELLUNG_SPERRE: w });
      expect(PB.pushBetrieb().zustand, w).toBe("sicherheitsabschaltung");
    }
  });
  it("Zustellung gesperrt, Anmeldung frei: gilt als Sicherheitsabschaltung (neue Anmeldungen ebenfalls gesperrt)", () => {
    setzen({ CENTRIC_PUSH_ZUSTELLUNG_SPERRE: "true", CENTRIC_PUSH_ANMELDUNG_SPERRE: "false" });
    expect(PB.pushBetrieb()).toEqual({ zustand: "sicherheitsabschaltung", anmeldungGesperrt: true, zustellungGesperrt: true });
  });
  it("die drei Zustände entsprechen dem Beschluss", () => {
    const erwartet = { normal: [false, false], eingeschraenkt: [true, false], sicherheitsabschaltung: [true, true] };
    for (const [z, belegung] of Object.entries(ZUSTAENDE)) {
      setzen(belegung);
      const b = PB.pushBetrieb();
      expect(b.zustand).toBe(z);
      expect([b.anmeldungGesperrt, b.zustellungGesperrt]).toEqual(erwartet[z]);
    }
  });
  it("der Server liest bei jeder Anfrage, nicht beim Laden (Wechsel wirkt sofort, auch zurück)", () => {
    setzen({ CENTRIC_PUSH_ANMELDUNG_SPERRE: "true" });
    expect(PB.pushBetrieb().zustand).toBe("eingeschraenkt");
    setzen({});
    expect(PB.pushBetrieb().zustand).toBe("normal");
  });
  it("Schalter sind als Ausnahmen von „nur genau true“ geführt (Liste, Register, Handbuch)", async () => {
    const { NICHT_BOOLESCHE_SCHALTER } = await import("../server/lib/schalter.mjs");
    const reg = JSON.parse(readFileSync(path.join(WURZEL, "docs/acc45/RELEASE-SCHALTER.json"), "utf8")).variablen;
    for (const n of SPERREN) {
      expect(NICHT_BOOLESCHE_SCHALTER[n]).toMatch(/jede andere Angabe sperrt/);
      expect(reg[n]).toMatchObject({ klasse: "standard-an", sicherWerte: ["false"], werteform: NICHT_BOOLESCHE_SCHALTER[n] });
    }
    const soll = JSON.parse(readFileSync(path.join(WURZEL, "deploy/haertung-soll.json"), "utf8"));
    for (const n of SPERREN) expect(soll.umgebung).toContain(n);
    // keine Vorbelegung in Betriebsvorlagen: Normalbetrieb braucht keine neue Angabe in der .env
    const compose = readFileSync(path.join(WURZEL, "deploy/compose.yml"), "utf8");
    for (const n of SPERREN) expect(compose).not.toContain(n);
    const beispiel = readFileSync(path.join(WURZEL, ".env.example"), "utf8");
    for (const n of SPERREN) expect(beispiel).toMatch(new RegExp(`^# ${n}=false`, "m"));   // nur auskommentiert, nie aktiv
  });
});

describe("Zustandsmatrix über die echten Handler", () => {
  for (const [zustand, belegung] of Object.entries(ZUSTAENDE)) {
    const anmeldungOffen = zustand === "normal";
    const zustellungAktiv = zustand !== "sicherheitsabschaltung";

    describe(zustand, () => {
      beforeEach(() => setzen(belegung));

      it(`Anmelden: ${anmeldungOffen ? "200, gespeichert" : "423 mit Nutzerhinweis (kein 5xx), nichts gespeichert, Bestehendes unverändert"}`, async () => {
        const schluessel = "push:ph1:m-a:a1";
        await laden().delete(schluessel).catch(() => {});
        setzen({}); // bestehende Anmeldung im Normalbetrieb anlegen
        expect((await anfrage(zustellung, "/zustellung/anmelden", { token: T.a1, rumpf: ANM("bestehend") })).status).toBe(200);
        setzen(belegung);
        const r = await anfrage(zustellung, "/zustellung/anmelden", { token: T.a1, rumpf: ANM("neu") });
        const gespeichert = await laden().get(schluessel, { type: "json" });
        if (anmeldungOffen) {
          expect(r.status, r.text).toBe(200);
          expect(gespeichert.endpoint).toMatch(/\/neu$/);
        } else {
          expect(r.status, r.text).toBe(423);
          expect(r.status).toBeLessThan(500);   // server.mjs zählt nur Status >= 500 als 5xx (Fehlerwarnung, Betreiberalarm)
          expect(r.grund).toBe("push-anmeldung-gesperrt");
          expect(r.text).toContain("nicht neu einschalten");
          expect(r.text).not.toMatch(/CENTRIC_|SPERRE|Sicherheitsabschaltung|true/);   // kollision-ok: Meldung nennt weder Schalter noch Betriebszustand
          expect(gespeichert.endpoint).toMatch(/\/bestehend$/);
        }
      });

      it("Anmelden ohne Sitzung bleibt 401 (die Sperre ersetzt keine Prüfung)", async () => {
        expect((await anfrage(zustellung, "/zustellung/anmelden", { rumpf: ANM("x") })).status).toBe(401);
      });

      it("Abmelden ist in jedem Zustand möglich und entfernt die Anmeldung dieses Geräts", async () => {
        setzen({});
        await anfrage(zustellung, "/zustellung/anmelden", { token: T.a1, rumpf: ANM(`ab-${zustand}`) });
        setzen(belegung);
        const r = await anfrage(zustellung, "/zustellung/abmelden", { token: T.a1, rumpf: { geraet: { endpoint: `https://fcm.googleapis.com/push/ab-${zustand}` } } });
        expect(r.status, r.text).toBe(200);
        expect(await laden().get("push:ph1:m-a:a1", { type: "json" })).toBeNull();
      });

      it(`Schlüsselabfrage meldet pushAnmeldung=${anmeldungOffen}`, async () => {
        const r = await anfrage(zustellung, "/zustellung/schluessel", { methode: "GET", token: T.a1 });
        expect(r.status).toBe(200);
        expect(r.pushAnmeldung).toBe(anmeldungOffen);
        expect(r.vapid).toBe("synthetisch-oeffentlich");
        const { status: _s, text: _t, ...inhalt } = r;
        expect(Object.keys(inhalt).sort()).toEqual(["mail", "mailbestaetigung", "pushAnmeldung", "vapid"]);   // kein Zustand, keine Schalternamen
      });

      it(`Zustellen: Push ${zustellungAktiv ? "geht hinaus" : "geht nicht hinaus (übersprungen, kein Versuch)"}, Mail und App unberührt`, async () => {
        setzen({});
        await anfrage(zustellung, "/zustellung/anmelden", { token: T.a1, rumpf: ANM(`z-${zustand}`) });
        setzen(belegung);
        const id = `n-${zustand}-push`;
        const r = await anfrage(zustellung, "/zustellung/senden", { token: T.p1, rumpf: { nachrichten: [id] } });
        expect(r.status, r.text).toBe(200);
        const stand = await pushStand(id);
        if (zustellungAktiv) {
          expect(post.pushes).toEqual([`https://fcm.googleapis.com/push/z-${zustand}`]);
          expect(stand.status).toBe("gesendet");
        } else {
          expect(post.pushes).toEqual([]);
          expect(stand).toMatchObject({ status: "uebersprungen", grund: "push-gesperrt" });
          expect(await laden().get("push:ph1:m-a:a1", { type: "json" })).not.toBeNull();   // Anmeldung bleibt stehen
        }
        expect(post.mails.map((m) => m.an)).toEqual(["a1@kunde.example"]);   // Mail geht in jedem Zustand hinaus
        const m = (await B.bestandLesen(laden(), "ph1")).bestand.mandanten[0];
        expect(m.nachrichten.some((n) => n.id === id)).toBe(true);           // Mitteilung in der Anwendung bleibt
      });

      it("kein Nachholen: nach der Aufhebung bleibt die gesperrte Zustellung endgültig übersprungen", async () => {
        if (zustellungAktiv) return;
        setzen({});
        await anfrage(zustellung, "/zustellung/anmelden", { token: T.a1, rumpf: ANM("nachholen") });
        setzen(belegung);
        const id = "n-sicherheitsabschaltung-alt";
        await anfrage(zustellung, "/zustellung/senden", { token: T.p1, rumpf: { nachrichten: [id] } });
        setzen({});
        post.pushes.length = 0;
        await V.nachfassen(laden(), {});
        await anfrage(zustellung, "/zustellung/senden", { token: T.p1, rumpf: { nachrichten: [id] } });
        expect(post.pushes).toEqual([]);
        expect((await pushStand(id)).grund).toBe("push-gesperrt");
      });

      it("sendePush direkt (jeder Aufrufer, auch die Verlustfall-Benachrichtigung): nur bei aktiver Zustellung", async () => {
        const { sendePush } = await import("../server/lib/webpush.mjs");
        const r = await sendePush({ endpoint: "https://fcm.googleapis.com/push/direkt", keys: {} }, "T", "X", null, { dringend: true });
        if (zustellungAktiv) expect(r.ok).toBe(true);
        else expect(r).toEqual({ ok: false, erloschen: false, klasse: "gesperrt", fehler: "push-gesperrt" });
        expect(post.pushes.length).toBe(zustellungAktiv ? 1 : 0);
      });
    });
  }
});

describe("Rechte: keine Selbstbedienung durch Mandanten", () => {
  it("kein Weg unter /zustellung/ und /api/ setzt oder meldet eine Sperre; keine Rolle, kein Rumpf, kein Kopf wirkt", async () => {
    await laden().delete("push:ph1:m-a:a1").catch(() => {});
    setzen(ZUSTAENDE.eingeschraenkt);
    const gegeben = { CENTRIC_PUSH_ANMELDUNG_SPERRE: "false", sperre: false, pushAnmeldungSperre: "false", zustand: "normal" };
    for (const [rolle, token] of Object.entries({ mitarbeiter: T.a1, planer: T.p1, leitung: T.l1, betriebsrat: T.r1, betreiber: T.betr })) {
      for (const pfad of ["/zustellung/push-betrieb", "/zustellung/sperre", "/zustellung/betrieb", "/zustellung/push/sperre"]) {
        for (const methode of ["GET", "POST", "PUT"]) {
          const r = await anfrage(zustellung, pfad, { methode, token, rumpf: gegeben });
          expect(r.status, `${rolle} ${methode} ${pfad}`).toBe(404);
        }
      }
      const a = await anfrage(zustellung, "/zustellung/anmelden", { token, rumpf: { ...gegeben, ...ANM(`recht-${rolle}`) } });
      expect([423, 400], `${rolle}: ${a.text}`).toContain(a.status);   // gesperrt (423) bzw. ohne Person abgewiesen, nie 200
      expect(process.env.CENTRIC_PUSH_ANMELDUNG_SPERRE).toBe("true");
    }
    const k = await laden().list({ prefix: "push:ph1:" });
    expect(k.blobs).toEqual([]);
  });
  it("die Namen der Sperren kommen im Server nur dort vor, wo sie gelesen und als Schalter geführt werden; nirgends wird eine gesetzt", () => {
    const dateien = [];
    const geh = (d) => { for (const e of readdirSync(d, { withFileTypes: true })) {
      const p = path.join(d, e.name);
      if (e.isDirectory()) geh(p); else if (e.name.endsWith(".mjs")) dateien.push(p);
    } };
    geh(path.join(WURZEL, "server"));
    dateien.push(path.join(WURZEL, "server.mjs"));
    const treffer = [];
    for (const d of dateien) {
      const text = readFileSync(d, "utf8");
      if (/CENTRIC_PUSH_(ANMELDUNG|ZUSTELLUNG)_SPERRE/.test(text)) treffer.push(path.relative(WURZEL, d));
      expect(text, d).not.toMatch(/process\.env\[?\.?["']?CENTRIC_PUSH_(ANMELDUNG|ZUSTELLUNG)_SPERRE["']?\]?\s*=[^=]/);
      expect(text, d).not.toMatch(/PUSH_(ANMELDUNG|ZUSTELLUNG)_SPERRE\]\s*=[^=]/);
    }
    expect(treffer.sort()).toEqual(["server/lib/push-betrieb.mjs", "server/lib/schalter.mjs"]);
  });
});

describe("Protokoll: Zustandsänderung einmal, ohne Geheimnisse und Empfängerdaten", () => {
  it("meldet nur Änderungen: Normalbetrieb beim Start still, danach je Wechsel genau eine Meldung", () => {
    const meldungen = [];
    const melder = (z, von) => { meldungen.push([z, von]); };
    PB.pushBetriebBeobachten(melder);
    PB.pushBetriebBeobachten(melder);
    expect(meldungen).toEqual([]);
    setzen(ZUSTAENDE.eingeschraenkt);
    PB.pushBetriebBeobachten(melder); PB.pushBetriebBeobachten(melder);
    setzen(ZUSTAENDE.sicherheitsabschaltung);
    PB.pushBetriebBeobachten(melder);
    setzen({});
    PB.pushBetriebBeobachten(melder);
    expect(meldungen).toEqual([["eingeschraenkt", "normal"], ["sicherheitsabschaltung", "eingeschraenkt"], ["normal", "sicherheitsabschaltung"]]);
  });
  it("ein beim Start schon gesperrter Zustand wird einmal gemeldet (ohne Vorzustand)", () => {
    const meldungen = [];
    setzen(ZUSTAENDE.sicherheitsabschaltung);
    PB.pushBetriebBeobachten((z, von) => meldungen.push([z, von]));
    PB.pushBetriebBeobachten((z, von) => meldungen.push([z, von]));
    expect(meldungen).toEqual([["sicherheitsabschaltung", null]]);
  });
  it("die echte Protokollzeile (Art zustellen) enthält Zustand und Vorzustand, keine Werte, Endpunkte, Personen oder Schlüssel", async () => {
    const log = vi.spyOn(console, "warn").mockImplementation(() => {});
    try {
      PB.pushBetriebBeobachten();
      setzen({ CENTRIC_PUSH_ANMELDUNG_SPERRE: "geheimer-wert-hp1-7d41", CENTRIC_PUSH_ZUSTELLUNG_SPERRE: "true" });
      await anfrage(zustellung, "/zustellung/anmelden", { token: T.a1, rumpf: ANM("protokoll-endpunkt-7d41") });
      let zeile;
      for (let i = 0; i < 100 && !zeile; i++) {
        zeile = (await SC.spurLesen(1)).find((z) => z.ausgang === "push-betrieb-sicherheitsabschaltung" && z.zusatz === "vorher normal");
        if (!zeile) await new Promise((r) => setImmediate(r));
      }
      expect(zeile, "Protokollzeile fehlt").toBeTruthy();
      expect(zeile).toMatchObject({ art: "zustellen", kennung: "server", zusatz: "vorher normal" });
      const alles = JSON.stringify(zeile) + JSON.stringify(log.mock.calls);
      for (const geheim of ["geheimer-wert-hp1-7d41", "protokoll-endpunkt-7d41", "synthetisch-privat", "pfeffer-nur-zum-pruefen", "a1@kunde.example"])
        expect(alles).not.toContain(geheim);   // kollision-ok: lange synthetische Zeichenketten
      expect(Object.keys(zeile).sort()).toEqual(["art", "ausgang", "kennung", "zeit", "zusatz"]);   // keine Person, kein Betrieb
      expect(log).toHaveBeenCalledTimes(1);
    } finally { log.mockRestore(); }
  });
  it("jede Sperrentscheidung im Handler löst bei Wechsel genau eine Meldung aus, nicht je Anfrage", async () => {
    const meldungen = [];
    setzen(ZUSTAENDE.eingeschraenkt);
    PB.pushBetriebBeobachten((z, v) => meldungen.push([z, v]));
    for (let i = 0; i < 3; i++) await anfrage(zustellung, "/zustellung/anmelden", { token: T.a1, rumpf: ANM(`wdh-${i}`) });
    expect(meldungen.length).toBe(1);
  });
});

describe("Betreiberalarmierung (kritische Alarme) ist unabhängig von beiden Sperren", () => {
  it("der Webhook-Alarm geht unter Sicherheitsabschaltung hinaus (Zustandsmaschine und Sender, ersetztes fetch)", async () => {
    setzen(ZUSTAENDE.sicherheitsabschaltung);
    const { alarmGeber, webhookSender } = await import("../server/lib/gesund.mjs");
    const aufrufe = [];
    const fetchAlt = globalThis.fetch;
    globalThis.fetch = async (url, opt) => { aufrufe.push({ url, body: JSON.parse(opt.body) }); return { ok: true, status: 200 }; };
    try {
      const geber = alarmGeber({ entprellungMs: 0, wiederholungMs: 3600_000, senden: webhookSender("https://alarm.example.invalid/hook") });
      const ergebnis = await geber.beobachten({ stufe: "kritisch", pruefungen: { platz: { stufe: "kritisch" } } }, 1_000_000);
      expect(ergebnis).toBe("alarm");
      expect(aufrufe).toHaveLength(1);
      expect(aufrufe[0].url).toBe("https://alarm.example.invalid/hook");
      expect(aufrufe[0].body).toMatchObject({ dienst: "CENTRIC", art: "alarm", stufe: "kritisch", betroffen: ["platz"] });
      expect(post.pushes).toEqual([]);
    } finally { globalThis.fetch = fetchAlt; }
  });
  it("Alarmweg in lib/gesund.mjs (Zustandsmaschine, Sender, Start) kennt weder Push-Versand noch die Sperren; nur das Betreiberdetail zeigt den Zustand", () => {
    const text = readFileSync(path.join(WURZEL, "server/lib/gesund.mjs"), "utf8");
    const alarm = text.slice(text.indexOf("export function alarmEinstellungen"));
    expect(alarm).toMatch(/export function webhookSender/);
    expect(alarm).not.toMatch(/pushBetrieb|push-betrieb|webpush|sendePush|PUSH_(ANMELDUNG|ZUSTELLUNG)_SPERRE/);
    expect(text).not.toMatch(/webpush\.mjs|sendePush|PUSH_(ANMELDUNG|ZUSTELLUNG)_SPERRE/);
  });
  it("Betreiberdetail von /gesund zeigt den Push-Zustand (ohne Werte); die öffentliche Antwort bleibt bei der Stufe; die Stufe ändert sich nicht", async () => {
    const { zustand, oeffentlich } = await import("../server/lib/gesund.mjs");
    for (const [z, belegung] of Object.entries(ZUSTAENDE)) {
      setzen({ ...belegung, CENTRIC_PUSH_ANMELDUNG_SPERRE: belegung.CENTRIC_PUSH_ANMELDUNG_SPERRE ?? "false" });
      if (!belegung.CENTRIC_PUSH_ANMELDUNG_SPERRE) delete process.env.CENTRIC_PUSH_ANMELDUNG_SPERRE;
      const e = await zustand({ frisch: true });
      expect(e.pruefungen.zustellung.pushBetrieb, z).toBe(z);
      expect(e.pruefungen.zustellung.stufe, z).toBe("ok");
      expect(JSON.stringify(oeffentlich(e).inhalt)).not.toMatch(/push|sperre|abschaltung/i);
    }
  });
  it("die Verlustfall-Benachrichtigung bleibt in der Hand von sendePush: gesperrte Zustellung = nicht zugestellt, Mail geht hinaus", async () => {
    setzen(ZUSTAENDE.sicherheitsabschaltung);
    const { verlustBenachrichtigen } = await import("../server/lib/verlustbenachrichtigung.mjs");
    const zugestellt = [];
    verlustBenachrichtigen({ mail: ["traeger@kunde.example"], push: { endpoint: "https://fcm.googleapis.com/push/verlust", keys: {} } }, "eroeffnet", "F-1",
      { zugestellt: async (k) => { zugestellt.push(...k); } });
    for (let i = 0; i < 50; i++) await new Promise((r) => setImmediate(r));
    expect(post.pushes).toEqual([]);
    expect(zugestellt).toEqual(["mail"]);
    expect(post.mails.map((m) => m.an)).toEqual(["traeger@kunde.example"]);
  });
});
