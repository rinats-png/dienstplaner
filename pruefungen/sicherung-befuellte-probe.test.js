/* ==========================================================================
   S-6 / Nr. 10: befüllte synthetische Wiederherstellungsprobe über den VERSCHLÜSSELTEN Weg
   (deploy/sicherung/ci/befuellte-probe.sh)

   Betreiberentscheidung 04.12. Nr. 10: „Vor der Aktivierung die Wiederherstellbarkeit einschließlich der relevanten
   Zustandsdateien nachweisen, zusätzlich mit einer befüllten synthetischen Testumgebung (0/0 Konten reicht nicht).“

   Kette (wie auf dem VPS mit LOKAL_VERSCHLUESSELN=ja und rueckweg-sichern.sh, nur synthetisch):
     Testdaten (3 Räume, 6 Konten, 6 Codezugänge, 5 aktive zweite Faktoren, Plan, Abwesenheiten, Schlüsselepoche und
     Konto-Widerrufbuch im Zustand) → ablage-sicherung sichern → .tar.gpg (Klartext weg) → entschlüsseln → pruefen →
     wiederherstellen in ein leeres Ziel → Manifest-Abgleich → Bestände zählen → Inhaltsabgleich (Prüfsummen,
     Faktoren mit frischem Code) → Rückwegsatz verschlüsselt → pruefen --gegen → entpacken → data/.env byte-gleich,
     Zustandsdateien byte-gleich als zustand.nur-ansehen.

   Hier läuft die Kette mit LAUFZEIT=node (Server-Code aus dem Checkout). Auf einem Rechner mit Docker läuft dasselbe
   Skript mit LAUFZEIT=docker BILD=<Bild> gegen das gebaute Bild (docs/acc45/S6-WIDERRUFBUCH-BETREIBERSCHRITTE.md).

     B1  Lauf grün, Zahlen nicht 0/0: Räume 3, Konten 6, Zugänge 6, Faktoren 5, Zustandsdateien ≥ 2.
     B2  Protokoll ohne Geheimnisse (Pfeffer, Kopienschlüssel, Admin-Wert) — geprüft gegen die Werte des Laufs.
     B3  Gegenproben: fehlt nach der Wiederherstellung ein Konto, weicht eine Zustandsdatei ab oder ist die
         verschlüsselte Kopie verändert, scheitert die Probe (Exit 1) — der Abgleich ist also nicht trivial grün.
     B4  Ablageorte und Rechte: Kopien 600, Arbeitsordner 700, kein Klartext neben den .tar.gpg, Schlüssel außerhalb.
   ========================================================================== */
import { describe, it, expect, afterAll } from "vitest";
import { mkdtempSync, readFileSync, readdirSync, statSync, rmSync, existsSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { tmpdir } from "node:os";
import path from "node:path";

const SKRIPT = path.resolve("deploy/sicherung/ci/befuellte-probe.sh");
const ohneGpg = spawnSync("gpg", ["--version"]).status !== 0;
const ordner = [];
const lauf = (stoerung = "") => {
  const arbeit = mkdtempSync(path.join(tmpdir(), "centric-befuellt-"));
  ordner.push(arbeit);
  const r = spawnSync("bash", [SKRIPT], { encoding: "utf8", timeout: 240000,
    env: { ...process.env, LAUFZEIT: "node", PROBE_ARBEIT: arbeit, PROBE_AUFHEBEN: "1", PROBE_STOERUNG: stoerung, NODE_OPTIONS: "" } });
  const aus = `${r.stdout}${r.stderr}`;
  let json = null;
  try { json = JSON.parse(r.stdout.trim().split("\n").pop() || ""); } catch { /* null */ }
  return { code: r.status, aus, json, arbeit };
};
afterAll(() => { for (const o of ordner) rmSync(o, { recursive: true, force: true }); });

describe.skipIf(ohneGpg)("befüllte Wiederherstellungsprobe (verschlüsselter Weg)", { timeout: 300000 }, () => {
  let gut;
  it("B1: grün und befüllt — nicht 0/0", () => {
    gut = lauf();
    expect(gut.code, gut.aus).toBe(0);
    expect(gut.json, gut.aus).toMatchObject({ art: "befuellte-probe", ergebnis: "bestanden", raeume: 3, konten: 6,
      gesperrt: 1, zugaenge: 6, zweifaktor: 5, abweichend: 0, fehlend: 0, ueberzaehlig: 0, rueckweg_teile: 4 });
    expect(gut.json.manifest).toBeGreaterThan(20);
    expect(gut.json.gleich).toBe(gut.json.manifest);
    expect(gut.json.zustand_dateien).toBeGreaterThanOrEqual(2);
    expect(gut.json.abwesenheiten).toBe(6);
    expect(gut.json.planeintraege).toBe(60);
    for (const z of ["verschlüsselt", "entschlüsselt", "Manifest-Abgleich", "Bestände lesbar: 3 von 3", "Konten: 6",
      "zweite Faktoren: 5 von 5", "Rückwegsatz", "zustand.nur-ansehen byte-gleich", "Probe bestanden"])
      expect(gut.aus, z).toContain(z);
  });

  it("B2: Protokoll ohne Geheimnisse des Laufs", () => {
    expect(gut?.code).toBe(0);
    const env = readFileSync(path.join(gut.arbeit, "app", ".env"), "utf8");
    const werte = env.split("\n").filter(Boolean).map((z) => z.slice(z.indexOf("=") + 1).replace(/^"|"$/g, ""));
    expect(werte.length).toBeGreaterThanOrEqual(2);
    const schluessel = readFileSync(path.join(gut.arbeit, "konfig", "kopien.schluessel"), "utf8").trim();
    expect(schluessel.length).toBeGreaterThanOrEqual(32);
    const protokoll = readFileSync(path.join(gut.arbeit, "aus", "protokoll.txt"), "utf8");
    for (const g of [...werte, schluessel]) {
      expect(gut.aus.includes(g), "Geheimnis in der Ausgabe").toBe(false);
      expect(protokoll.includes(g), "Geheimnis im Protokoll").toBe(false);
    }
    expect(gut.aus).not.toMatch(/PRB-[0-9A-F]{12}/);          // kein Zugangscode
    expect(gut.aus).not.toMatch(/otpauth:|"geheimnis":/);
  });

  it("B4: Ablageorte und Rechte", () => {
    const lokal = path.join(gut.arbeit, "lokal");
    const gpg = readdirSync(lokal);
    expect(gpg.length).toBe(1);
    expect(gpg[0]).toMatch(/^centric-sicherung-[0-9TZ]+\.tar\.gpg$/);
    expect(statSync(path.join(lokal, gpg[0])).mode & 0o777).toBe(0o600);
    const app = path.join(gut.arbeit, "app");
    const teile = readdirSync(app).filter((n) => n.endsWith(".tar.gpg"));
    expect(teile).toHaveLength(4);
    for (const t of teile) expect(statSync(path.join(app, t)).mode & 0o777).toBe(0o600);
    expect(statSync(gut.arbeit).mode & 0o777).toBe(0o700);
    expect(statSync(path.join(gut.arbeit, "konfig", "kopien.schluessel")).mode & 0o777).toBe(0o600);
    expect(existsSync(path.join(gut.arbeit, "zurueck")), "entschlüsselte Zwischenstände sind entfernt").toBe(false);
  });

  it.each([
    ["konto-weg", /Konten|konten/],
    ["zustand-anders", /zustand/],
    ["kopie-veraendert", /entschlüssel|nicht lesbar|gpg/i],
  ])("B3: Gegenprobe %s → Exit 1", (stoerung, grund) => {
    const r = lauf(stoerung);
    expect(r.code, r.aus).toBe(1);
    expect(r.aus).toMatch(/Probe GESCHEITERT/);
    expect(r.aus).toMatch(grund);
    expect(r.json?.ergebnis).toBe("gescheitert");
  });
});
