/* ==========================================================================
   KI-HTTP-HÄRTUNG: RBAC, SUPPORT-/DEMO-SPERRE, GRÖSSENLIMIT, NOSNIFF &
   CONTENT-LENGTH-HÄRTUNG IN SERVER/FUNKTIONEN/* (OHNE GESPERRTE MODULE)

   Prüft gezielt (0 Live-Gemini-Calls, alle Locks unverändert):
     1. `s.support === true` wird strikt mit `403` abgewiesen auf:
        `mitbestimmung`, `altplan-zuordnungen`, `altplan-upload`,
        `planvorschlag-erklaerung`, `regel-erklaerer`, `personalansatz`,
        `schichtmodell-analyse`.
     2. `hilfe.mjs`:
        - `support: true` und `demo: true` erhalten auf `GET /api/hilfe/status`
          `modell: false` und rufen auf `POST /api/hilfe/frage` niemals das
          KI-Gateway auf (auch nicht bei `CENTRIC_HILFE_ASSISTENT=an`).
        - Handler-Größenlimit `4096` UTF-8 Bytes liefert `413`; `nosniff` gesetzt.
     3. `mitbestimmung.mjs`:
        - UTF-8-Bytegrenze statt UTF-16-Zeichenlänge (`"ä".repeat(10000)` -> `400`).
     4. `altplan-zuordnungen.mjs`:
        - `nosniff` gesetzt; Handler-Größenlimit `16384` UTF-8 Bytes -> `413`.
     5. `ki-loeschkontrolle.mjs`:
        - Ungültiger `Content-Length` (`"-5"`, `"abc"`, `"12.3"`) -> `400`;
          `> 4096` -> `413`; `nosniff` gesetzt.
     6. `x-content-type-options: nosniff` und Handler-UTF-8-Bytegrenzen (`413`)
        auf `erklaerer`, `fragendaten`, `gutachten`, `ausfallvorschlag`,
        `nachrichtenwerkstatt`, `planaenderungen` sowie `nosniff` auf `governance`.
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import { randomBytes } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

vi.setConfig({ testTimeout: 30000 });

const WIRT = "127.0.0.1:3000";
const AM = "2026-12-01T08:00:00.000Z";
const ENV_KEYS = [
  "CENTRIC_DATEN",
  "CENTRIC_ABLAGE",
  "CENTRIC_PFEFFER",
  "CENTRIC_MITBESTIMMUNG_WORKFLOW",
  "CENTRIC_ALTPLAN_VORSCHAU",
  "CENTRIC_ALTPLAN_UPLOAD_LOKAL",
  "CENTRIC_HILFE_ASSISTENT",
  "CENTRIC_GUTACHTEN",
];

let wurzel;
let altEnv = {};
let getStore;
let laden;
let B;
let kontoSchreiben;
let ablageSchluessel;
let daten;
let hilfeMod;
let hilfeGwMod;
let mitbestimmungMod;
let altplanZuordnungenMod;
let altplanUploadMod;
let planvorschlagMod;
let regelErklaererMod;
let personalansatzMod;
let schichtmodellMod;
let kiLoeschMod;
let governanceMod;
let erklaererMod;
let fragendatenMod;
let gutachtenMod;
let ausfallMod;
let nachrichtenMod;
let planaenderungenMod;
let tSupport;
let tDemo;
let tLt;
let tBetreiberSupport;
let tBetreiber2fa;
let nr = 0;

const P = (id, rolle) => ({
  id,
  vorname: `V_${id}`,
  nachname: `N_${id}`,
  rolle,
  bereich: "e1",
  wochenstunden: 38,
  imSchichtdienst: rolle === "mitarbeiter",
  qualifikationen: [],
  zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }],
});

async function anfrage(handler, pfad, { methode = "POST", rumpf, token, extraHeaders = {} } = {}) {
  nr += 1;
  const kopf = {
    host: WIRT,
    "x-forwarded-for": `10.94.${Math.floor(nr / 250) + 1}.${(nr % 250) + 1}`,
    ...extraHeaders,
  };
  if (methode !== "GET" && methode !== "OPTIONS") {
    kopf.origin = `http://${WIRT}`;
    if (!Object.hasOwn(extraHeaders, "content-type")) kopf["content-type"] = "application/json";
  }
  if (token) kopf.authorization = `Bearer ${token}`;
  const req = new Request(`http://${WIRT}${pfad}`, {
    method: methode,
    headers: kopf,
    ...(methode === "GET" || methode === "OPTIONS" ? {} : { body: typeof rumpf === "string" ? rumpf : JSON.stringify(rumpf ?? {}) }),
  });
  const res = await handler(req, {});
  const text = await res.text();
  let json = null;
  try { json = JSON.parse(text); } catch { /* leer */ }
  return { status: res.status, headers: res.headers, text, json };
}

async function neueSitzung(code, extra = {}) {
  await kontoSchreiben(laden(), ablageSchluessel(code), {
    name: `Konto ${code}`,
    bestand: "kihttp",
    rolle: extra.rolle || "leitung",
    person: extra.rolle === "betreiber" ? null : "lt",
    betrieb: extra.rolle === "betreiber" ? null : 0,
    mandantId: extra.rolle === "betreiber" ? null : "m-kihttp",
    angelegt: "2026-01-01T00:00:00.000Z",
    ...extra,
  });
  const res = await anfrage(daten, "/api/anmelden", { rumpf: { zugangscode: code } });
  expect(res.status, code).toBe(200);
  return res.json.token;
}

beforeAll(async () => {
  for (const k of ENV_KEYS) altEnv[k] = process.env[k];
  wurzel = await mkdtemp(path.join(tmpdir(), "ki-http-rbac-"));
  process.env.CENTRIC_DATEN = wurzel;
  process.env.CENTRIC_ABLAGE = "dateien";
  process.env.CENTRIC_PFEFFER = randomBytes(24).toString("hex");
  process.env.CENTRIC_MITBESTIMMUNG_WORKFLOW = "true";
  process.env.CENTRIC_ALTPLAN_VORSCHAU = "true";
  process.env.CENTRIC_ALTPLAN_UPLOAD_LOKAL = "true";
  process.env.CENTRIC_HILFE_ASSISTENT = "an";
  process.env.CENTRIC_GUTACHTEN = "true";

  ({ getStore } = await import("../server/lib/ablage.mjs"));
  laden = () => getStore({ name: "centric", consistency: "strong" });
  B = await import("../server/lib/bestand.mjs");
  ({ kontoSchreiben } = await import("../server/lib/konten.mjs"));
  ({ ablageSchluessel } = await import("../server/lib/codes.mjs"));
  daten = (await import("../server/funktionen/daten.mjs")).default;
  hilfeMod = await import("../server/funktionen/hilfe.mjs");
  hilfeGwMod = await import("../server/lib/intelligence/hilfe/gateway.mjs");
  mitbestimmungMod = await import("../server/funktionen/mitbestimmung.mjs");
  altplanZuordnungenMod = await import("../server/funktionen/altplan-zuordnungen.mjs");
  altplanUploadMod = await import("../server/funktionen/altplan-upload.mjs");
  planvorschlagMod = await import("../server/funktionen/planvorschlag-erklaerung.mjs");
  regelErklaererMod = await import("../server/funktionen/regel-erklaerer.mjs");
  personalansatzMod = await import("../server/funktionen/personalansatz.mjs");
  schichtmodellMod = await import("../server/funktionen/schichtmodell-analyse.mjs");
  kiLoeschMod = await import("../server/funktionen/ki-loeschkontrolle.mjs");
  governanceMod = await import("../server/funktionen/governance.mjs");
  erklaererMod = await import("../server/funktionen/erklaerer.mjs");
  fragendatenMod = await import("../server/funktionen/fragendaten.mjs");
  gutachtenMod = await import("../server/funktionen/gutachten.mjs");
  ausfallMod = await import("../server/funktionen/ausfallvorschlag.mjs");
  nachrichtenMod = await import("../server/funktionen/nachrichtenwerkstatt.mjs");
  planaenderungenMod = await import("../server/funktionen/planaenderungen.mjs");

  const kiAlle = {
    betrieb: { an: true, am: AM },
    funktionen: Object.fromEntries(
      ["F1", "F2", "F3", "F5", "F6", "F8", "F9", "F10", "F13", "F14", "F15", "F16", "F17", "F18"].map((f) => [f, { an: true, am: AM }]),
    ),
    betriebsratFrage: { antwort: "nein", am: AM, vonRolle: "leitung" },
  };

  await B.bestandSchreiben(laden(), "kihttp", {
    version: 9,
    mandanten: [{
      id: "m-kihttp",
      name: "Musterbetrieb KI-HTTP",
      bundesland: "HB",
      einheiten: [{ id: "e1", name: "Station Eins" }],
      dienstarten: [{ id: "F", kurz: "F", name: "Frueh", start: "06:00", ende: "14:00" }],
      qualifikationen: [],
      personen: [P("lt", "leitung"), P("pl", "planer"), P("ma", "mitarbeiter")],
      abweichungen: {},
      abwesenheiten: [],
      krankmeldungen: [],
      nachrichten: [],
      notrufe: [],
      anfragen: [],
      einstellungen: { ruhezeit: 11, maxFolge: 6, kiSteuerung: kiAlle },
    }],
  }, { durch: "Pruefung" });

  const { sitzungAnlegen } = await import("../server/lib/sitzungen.mjs");
  tLt = await neueSitzung("KIHT-LTTT-0001");
  tSupport = (await sitzungAnlegen({
    bestand: "kihttp",
    rolle: "leitung",
    person: "lt",
    betrieb: 0,
    mandantId: "m-kihttp",
    support: true,
    zweifaktor: true,
  }, 60 * 60_000)).token;
  tDemo = (await sitzungAnlegen({
    bestand: "kihttp",
    rolle: "leitung",
    person: "lt",
    betrieb: 0,
    mandantId: "m-kihttp",
    demo: true,
    zweifaktor: true,
  }, 60 * 60_000)).token;
  tBetreiberSupport = (await sitzungAnlegen({
    rolle: "betreiber",
    zweifaktor: true,
    person: "betreiber-sup",
    support: true,
  }, 60 * 60_000)).token;
  tBetreiber2fa = (await sitzungAnlegen({
    rolle: "betreiber",
    zweifaktor: true,
    person: "betreiber-1",
  }, 60 * 60_000)).token;
});

afterAll(async () => {
  for (const k of ENV_KEYS) {
    if (altEnv[k] === undefined) delete process.env[k];
    else process.env[k] = altEnv[k];
  }
  await rm(wurzel, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });
});

describe("KI-HTTP: Support-Sitzungssperre (403) über alle gehärteten Handler", () => {
  it("weist s.support === true strikt mit 403 ab (inkl. nosniff)", async () => {
    const ziele = [
      ["mitbestimmung GET", mitbestimmungMod.default, "/api/mitbestimmung", "GET"],
      ["mitbestimmung POST", mitbestimmungMod.default, "/api/mitbestimmung", "POST"],
      ["altplan-zuordnungen GET", altplanZuordnungenMod.default, "/api/altplan/zuordnungen", "GET"],
      ["altplan-zuordnungen POST", altplanZuordnungenMod.default, "/api/altplan/zuordnungen", "POST"],
      ["altplan-upload status", altplanUploadMod.default, "/api/altplan-upload/status", "GET"],
      ["planvorschlag-erklaerung", (r) => planvorschlagMod.planvorschlagErklaerungBehandeln(r, true), "/api/planvorschlag-erklaerung", "POST"],
      ["regel-uebersetzen", regelErklaererMod.default, "/api/regel-uebersetzen", "POST"],
      ["personalansatz", (r) => personalansatzMod.personalansatzBehandeln(r, true), "/api/personalansatz", "POST"],
      ["schichtmodell-analyse", schichtmodellMod.default, "/api/schichtmodell-analyse", "POST"],
    ];
    for (const [label, handler, pfad, methode] of ziele) {
      const res = await anfrage(handler, pfad, { methode, token: tSupport, rumpf: {} });
      expect(res.status, label).toBe(403);
      expect(res.headers.get("x-content-type-options"), `${label} nosniff`).toBe("nosniff");
    }
  });
});

describe("KI-HTTP: hilfe.mjs Support-/Demo-Gateway-Sperre, UTF-8-Limit & nosniff", () => {
  it("ruft für support und demo niemals hilfeGateway() auf und gibt nosniff + 413 zurück", async () => {
    const ausfuehrenSpy = vi.fn(async () => ({ status: "fertig", ergebnis: { text: "soll nie laufen" } }));
    const gwSpy = vi.spyOn(hilfeGwMod, "hilfeGateway").mockReturnValue({ ausfuehren: ausfuehrenSpy });
    try {
      for (const [label, tok] of [["support", tSupport], ["demo", tDemo]]) {
        const st = await anfrage(hilfeMod.default, "/api/hilfe/status", { methode: "GET", token: tok });
        expect(st.status, `${label} status`).toBe(200);
        expect(st.json.modell, `${label} modell`).toBe(false);
        expect(st.headers.get("x-content-type-options"), `${label} status nosniff`).toBe("nosniff");

        const fr = await anfrage(hilfeMod.default, "/api/hilfe/frage", { token: tok, rumpf: { frage: "Wie plane ich eine Schicht?" } });
        expect(fr.status, `${label} frage`).toBe(200);
        expect(fr.headers.get("x-content-type-options"), `${label} frage nosniff`).toBe("nosniff");
        expect(fr.json.modell.status, `${label} kein modell`).not.toBe("fertig");
      }
      expect(ausfuehrenSpy).not.toHaveBeenCalled();

      const zuGross = await anfrage(hilfeMod.default, "/api/hilfe/frage", {
        token: tLt,
        rumpf: JSON.stringify({ frage: "ä".repeat(2500) }), // > 4096 UTF-8 Bytes
      });
      expect(zuGross.status).toBe(413);
      expect(zuGross.headers.get("x-content-type-options")).toBe("nosniff");
    } finally {
      gwSpy.mockRestore();
    }
  });
});

describe("KI-HTTP: UTF-8-Bytegrenzen, Content-Length-Härtung & nosniff", () => {
  it("erzwingt UTF-8-Bytegrenze in mitbestimmung (400) und altplan-zuordnungen (413)", async () => {
    const mbRes = await anfrage(mitbestimmungMod.default, "/api/mitbestimmung", {
      token: tLt,
      rumpf: JSON.stringify({ text: "ä".repeat(10_000) }), // 10k Zeichen, > 16k UTF-8 Bytes
    });
    expect(mbRes.status).toBe(400);
    expect(mbRes.headers.get("x-content-type-options")).toBe("nosniff");

    const azRes = await anfrage(altplanZuordnungenMod.default, "/api/altplan/zuordnungen", {
      token: tLt,
      rumpf: JSON.stringify({ rohCode: "ä".repeat(10_000) }),
    });
    expect(azRes.status).toBe(413);
    expect(azRes.headers.get("x-content-type-options")).toBe("nosniff");
  });

  it("härtet Content-Length und Support-Sperre in ki-loeschkontrolle.mjs", async () => {
    const suppRes = await anfrage(kiLoeschMod.default, "/api/betreiber/ki-loeschkontrolle", {
      methode: "GET",
      token: tBetreiberSupport,
    });
    expect(suppRes.status).toBe(403);
    expect(suppRes.headers.get("x-content-type-options")).toBe("nosniff");

    for (const badCl of ["-5", "abc", "12.3"]) {
      const r = await anfrage(kiLoeschMod.default, "/api/betreiber/ki-loeschkontrolle/anfrage-dokumentieren", {
        token: tBetreiber2fa,
        rumpf: "{}",
        extraHeaders: { "content-length": badCl },
      });
      expect(r.status, badCl).toBe(400);
      expect(r.headers.get("x-content-type-options")).toBe("nosniff");
    }

    const tooBig = await anfrage(kiLoeschMod.default, "/api/betreiber/ki-loeschkontrolle/anfrage-dokumentieren", {
      token: tBetreiber2fa,
      rumpf: "{}",
      extraHeaders: { "content-length": "99999" },
    });
    expect(tooBig.status).toBe(413);
  });

  it("setzt nosniff und erzwingt UTF-8-Bytegrenzen (413) auf governance & 6 KI-Endpunkten", async () => {
    const gov = await anfrage(governanceMod.default, "/api/governance", { methode: "GET", token: tLt });
    expect(gov.status).toBe(200);
    expect(gov.headers.get("x-content-type-options")).toBe("nosniff");

    const postRouten = [
      ["erklaerer", (r) => erklaererMod.erklaererBehandeln(r, true), "/api/erklaerer", 1024],
      ["fragendaten", (r) => fragendatenMod.fragendatenBehandeln(r, true), "/api/fragendaten", 2048],
      ["gutachten", (r) => gutachtenMod.gutachtenBehandeln(r, true), "/api/gutachten", 1024],
      ["ausfallvorschlag", (r) => ausfallMod.ausfallvorschlagBehandeln(r, true), "/api/ausfallvorschlag", 4096],
      ["nachrichtenwerkstatt", (r) => nachrichtenMod.nachrichtenwerkstattBehandeln(r, true), "/api/nachrichtenwerkstatt", 2048],
      ["planaenderungen", (r) => planaenderungenMod.planaenderungenBehandeln(r, true), "/api/planaenderungen", 1024],
    ];
    for (const [label, handler, pfad, limit] of postRouten) {
      const r = await anfrage(handler, pfad, {
        token: tLt,
        rumpf: JSON.stringify({ x: "ä".repeat(Math.ceil(limit / 2) + 10) }),
      });
      expect(r.status, label).toBe(413);
      expect(r.headers.get("x-content-type-options"), `${label} nosniff`).toBe("nosniff");
    }
  });
});
