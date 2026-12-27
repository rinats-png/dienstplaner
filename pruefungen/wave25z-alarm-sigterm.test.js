/* ==========================================================================
   WAVE 25Z — PROD-42 P1/P2: Alarm-Probe SSRF-Angleichung & Scheduler-Drain

   Prüft:
     1. werkzeug/alarm-probe.mjs nutzt alarmWebhookUrlPruefen() aus
        server/lib/gesund.mjs, blockiert IPv6 0100::/64, 64:ff9b::, 2002::,
        ::ffff:127.0.0.1, Zugangsdaten, Abfrage/Hash, private IPv4/IPv6 und
        Nicht-HTTPS ohne URL-Leak und bricht den Antwortkörper via body.cancel() ab.
     2. planerAutoSchedulerStoppen / planerAutoSchedulerDrain,
        tarifRabattTaktStoppen / tarifRabattTaktDrain und
        batchNachtlaufTaktStoppen / batchNachtlaufTaktDrain (+ Instanz-drain)
        stoppen synchron neue Ticks und warten sauber auf einen laufenden Durchgang.
   ========================================================================== */
import { describe, it, expect, vi, afterEach } from "vitest";
import { readFileSync } from "node:fs";
import { probeLauf } from "../werkzeug/alarm-probe.mjs";
import {
  planerAutoSchedulerStarten,
  planerAutoSchedulerStoppen,
  planerAutoSchedulerDrain,
} from "../server/lib/planer-auto.mjs";
import {
  tarifRabattTaktStarten,
  tarifRabattTaktStoppen,
  tarifRabattTaktDrain,
} from "../server/lib/tarif-rabatt-takt.mjs";
import {
  erzeugeBatchNachtlaufTakt,
  batchNachtlaufTaktStarten,
  batchNachtlaufTaktStoppen,
  batchNachtlaufTaktDrain,
  KI_NACHTLAUF_SCHALTER_NAME,
} from "../server/lib/intelligence/transport/batch-nachtlauf-takt.mjs";

function verzoegert() {
  let resolve;
  let reject;
  const promise = new Promise((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

async function mikroTakt() {
  await Promise.resolve();
  await Promise.resolve();
  await Promise.resolve();
}

afterEach(async () => {
  await Promise.all([
    planerAutoSchedulerStoppen(),
    tarifRabattTaktStoppen(),
    batchNachtlaufTaktStoppen(),
  ]);
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("PROD-42: werkzeug/alarm-probe.mjs SSRF-Parität & body.cancel()", () => {
  it("reuse alarmWebhookUrlPruefen() ohne dupliziertes istPrivatesAlarmZiel()", () => {
    const quelle = readFileSync(new URL("../werkzeug/alarm-probe.mjs", import.meta.url), "utf8");
    expect(quelle).toContain("alarmWebhookUrlPruefen");
    expect(quelle).toContain("../server/lib/gesund.mjs");
    expect(quelle).not.toContain("istPrivatesAlarmZiel");
    expect(quelle).not.toContain("istGesperrteIpv4");
  });

  it("blockiert 0100::/64, 64:ff9b::, 2002::, ::ffff:127.0.0.1, Zugangsdaten, Query/Hash, private Netze & Nicht-HTTPS", async () => {
    const geblockt = [
      // IPv6 discard-only 0100::/64
      "https://[0100::1]/geheim-pfad",
      "https://[0100:0:0:0::ffff]/geheim-pfad",
      // NAT64 64:ff9b:: / 64:ff9b:1::
      "https://[64:ff9b::127.0.0.1]/geheim-pfad",
      "https://[64:ff9b::10.0.0.5]/geheim-pfad",
      "https://[64:ff9b:1::1]/geheim-pfad",
      // 6to4 2002::
      "https://[2002:7f00:0001::1]/geheim-pfad",
      "https://[2002:c0a8:0001::1]/geheim-pfad",
      "https://[2002:a9fe:a9fe::1]/geheim-pfad",
      // IPv4-mapped IPv6
      "https://[::ffff:127.0.0.1]/geheim-pfad",
      "https://[::ffff:0:127.0.0.1]/geheim-pfad",
      // Credentials (inkl. leere Credentials)
      "https://user:geheim-pass@alarm.example.org/geheim-pfad",
      "https://user:@alarm.example.org/geheim-pfad",
      "https://@alarm.example.org/geheim-pfad",
      // Query / Hash (inkl. leerem Delimiter)
      "https://alarm.example.org/geheim-pfad?token=geheim-tok",
      "https://alarm.example.org/geheim-pfad#geheim-frag",
      "https://alarm.example.org/geheim-pfad?",
      "https://alarm.example.org/geheim-pfad#",
      // Private / reservierte IPv4 & IPv6 & localhost
      "https://localhost/geheim-pfad",
      "https://127.0.0.1/geheim-pfad",
      "https://10.0.0.1/geheim-pfad",
      "https://172.16.0.1/geheim-pfad",
      "https://192.168.1.1/geheim-pfad",
      "https://169.254.169.254/latest/meta-data",
      "https://100.64.0.1/geheim-pfad",
      "https://0.0.0.0/geheim-pfad",
      "https://2130706433/geheim-pfad",
      "https://0x7f000001/geheim-pfad",
      "https://[::1]/geheim-pfad",
      "https://[fd00::1]/geheim-pfad",
      "https://[fe80::1]/geheim-pfad",
      "https://[ff02::1]/geheim-pfad",
      // Nicht-HTTPS
      "http://alarm.example.org/geheim-pfad",
      "ftp://alarm.example.org/geheim-pfad",
    ];

    for (const url of geblockt) {
      const holen = vi.fn();
      const zeilen = [];
      const code = await probeLauf({
        argv: ["--senden"],
        env: { CENTRIC_ALARM_WEBHOOK: url },
        holen,
        ausgabe: (z) => zeilen.push(String(z)),
      });
      const text = zeilen.join("\n");
      expect(code, url).toBe(2);
      expect(holen, url).not.toHaveBeenCalled();
      expect(text, url).not.toContain("geheim-pfad");
      expect(text, url).not.toContain("geheim-pass");
      expect(text, url).not.toContain("geheim-tok");
      expect(text, url).not.toContain("geheim-frag");
      expect(text, url).not.toContain("meta-data");
    }
  });

  it("ruft r.body.cancel() bei Erfolg und Fehlerstatus auf und übersteht synchron/asynchron fehlendes oder fehlschlagendes cancel()", async () => {
    for (const [ok, status, cancelFactory, erwartetCode] of [
      [true, 200, () => vi.fn(async () => {}), 0],
      [false, 502, () => vi.fn(async () => {}), 1],
      [true, 200, () => vi.fn(() => undefined), 0],
      [true, 200, () => vi.fn(async () => { throw new Error("cancel-fail"); }), 0],
    ]) {
      const cancel = cancelFactory();
      const holen = vi.fn(async () => ({ ok, status, body: { cancel } }));
      const zeilen = [];
      const code = await probeLauf({
        argv: ["--senden"],
        env: { CENTRIC_ALARM_WEBHOOK: "https://alarm.example.org/hooks/centric" },
        holen,
        ausgabe: (z) => zeilen.push(String(z)),
      });
      expect(code).toBe(erwartetCode);
      expect(cancel).toHaveBeenCalledOnce();
      expect(zeilen.join("\n")).toContain(String(status));
    }
  });
});

describe("PROD-42: Scheduler-Drain bei SIGTERM (planer-auto, tarif-rabatt-takt, batch-nachtlauf-takt)", () => {
  it("planerAutoSchedulerStoppen() stoppt neue Ticks synchron und wartet auf den laufenden Durchgang", async () => {
    vi.useFakeTimers();
    const haupt = verzoegert();
    let getAufrufe = 0;
    const listSpy = vi.fn(async () => ({ blobs: [] }));
    const store = {
      get: vi.fn(async () => {
        getAufrufe += 1;
        await haupt.promise;
        return null;
      }),
      setJSON: vi.fn(async () => {}),
      list: listSpy,
    };

    expect(planerAutoSchedulerStarten(store, {
      taktMs: 200,
      sweepTaktMs: 200,
      env: { CENTRIC_PLANER_AUTO_SCHEDULER: "an" },
    })).toBe(true);

    await vi.advanceTimersByTimeAsync(200);
    expect(getAufrufe).toBe(1);

    let fertig = false;
    const drain = planerAutoSchedulerStoppen().then(() => { fertig = true; });
    const drain2 = planerAutoSchedulerDrain();

    await mikroTakt();
    expect(fertig).toBe(false);

    await vi.advanceTimersByTimeAsync(2000);
    expect(getAufrufe).toBe(1);

    haupt.resolve();
    await Promise.all([drain, drain2]);
    expect(fertig).toBe(true);
    expect(listSpy).not.toHaveBeenCalled();

    await vi.advanceTimersByTimeAsync(2000);
    expect(getAufrufe).toBe(1);
    await expect(planerAutoSchedulerDrain()).resolves.toBeUndefined();
  });

  it("tarifRabattTaktStoppen() stoppt neue Ticks synchron, überspringt Folgeschritt und wartet idempotent auf den laufenden Durchgang", async () => {
    vi.useFakeTimers();
    const lauf = verzoegert();
    const ablauf = vi.fn(() => lauf.promise);
    const stichtag = vi.fn(async () => ({ ok: true, angewendet: [], klaerungErforderlich: [], verworfen: [], unveraendert: [] }));

    expect(tarifRabattTaktStarten({ get: async () => null, setJSON: async () => {} }, {
      env: { CENTRIC_AUFRAEUMEN: "an" },
      startMs: 50,
      taktMs: 100,
      ablaufPruefenFn: ablauf,
      stichtagPruefenFn: stichtag,
      logger: { log: vi.fn(), error: vi.fn() },
    })).toBe(true);

    await vi.advanceTimersByTimeAsync(50);
    expect(ablauf).toHaveBeenCalledOnce();

    let fertig1 = false;
    let fertig2 = false;
    const drain1 = tarifRabattTaktStoppen().then(() => { fertig1 = true; });
    const drain2 = tarifRabattTaktStoppen().then(() => { fertig2 = true; });

    await mikroTakt();
    expect(fertig1).toBe(false);
    expect(fertig2).toBe(false);

    await vi.advanceTimersByTimeAsync(1000);
    expect(ablauf).toHaveBeenCalledOnce();

    lauf.resolve({ ok: true, neuErzeugt: 0, gesamt: 0 });
    await Promise.all([drain1, drain2]);
    expect(fertig1).toBe(true);
    expect(fertig2).toBe(true);
    expect(stichtag).not.toHaveBeenCalled();

    await vi.advanceTimersByTimeAsync(1000);
    expect(ablauf).toHaveBeenCalledOnce();
    await expect(tarifRabattTaktDrain()).resolves.toBeUndefined();
  });

  it("batchNachtlaufTaktStoppen() drain't den laufenden globalen Tick idempotent (auch bei zweitem Stopp-Aufruf)", async () => {
    vi.useFakeTimers();
    const lauf = verzoegert();
    const laufen = vi.fn(() => lauf.promise);
    const env = { [KI_NACHTLAUF_SCHALTER_NAME]: "1", CENTRIC_KI_MODUS: "an" };

    expect(batchNachtlaufTaktStarten({
      env,
      gatePruefenFn: () => ({ offen: true }),
      betriebe: () => [],
      nachtlauf: { laufen },
      startMs: 50,
      taktMs: 100,
      logger: { log: vi.fn(), error: vi.fn() },
    })).toBe(true);

    await vi.advanceTimersByTimeAsync(50);
    expect(laufen).toHaveBeenCalledOnce();

    let fertig1 = false;
    let fertig2 = false;
    const drain1 = batchNachtlaufTaktStoppen().then(() => { fertig1 = true; });
    const drain2 = batchNachtlaufTaktStoppen().then(() => { fertig2 = true; });

    await mikroTakt();
    expect(fertig1).toBe(false);
    expect(fertig2).toBe(false);

    await vi.advanceTimersByTimeAsync(1000);
    expect(laufen).toHaveBeenCalledOnce();

    lauf.resolve({ eingeplant: 0, uebersprungen: 0, fertig: 0, offen: 0, aufgegeben: 0, entfallen: 0, abbruch: null });
    await Promise.all([drain1, drain2]);
    expect(fertig1).toBe(true);
    expect(fertig2).toBe(true);

    await vi.advanceTimersByTimeAsync(1000);
    expect(laufen).toHaveBeenCalledOnce();
    await expect(batchNachtlaufTaktDrain()).resolves.toBeUndefined();
  });

  it("erzeugeBatchNachtlaufTakt().drain() wartet auch nach maxLaufzeitMs und schluckt Rejections sauber", async () => {
    vi.useFakeTimers();
    const lauf = verzoegert();
    const takt = erzeugeBatchNachtlaufTakt({
      env: { [KI_NACHTLAUF_SCHALTER_NAME]: "1", CENTRIC_KI_MODUS: "an" },
      gatePruefenFn: () => ({ offen: true }),
      betriebe: () => [],
      nachtlauf: { laufen: () => lauf.promise },
      maxLaufzeitMs: 50,
      logger: { log: vi.fn(), error: vi.fn() },
    });

    const pEinmal = takt.einmal();
    await vi.advanceTimersByTimeAsync(50);
    expect(await pEinmal).toMatchObject({ ok: false, grund: "max_laufzeit", zeitUeberschritten: true });

    let fertig = false;
    const drain = takt.stoppen().then(() => { fertig = true; });
    await mikroTakt();
    expect(fertig).toBe(false);

    lauf.reject(new Error("später Fehler"));
    await expect(drain).resolves.toBeUndefined();
    expect(fertig).toBe(true);
    expect(takt.status().laeuft).toBe(false);
  });
});
