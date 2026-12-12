/* mUpd (App.jsx) schreibt den Protokolleintrag nur, wenn die Aktion den Betrieb geändert hat. Abgewiesen oder
   abgebrochen heißt: dieselbe Referenz zurück — kein „Datensatz anonymisiert“ nach Abbrechen. */
import { describe, it, expect, vi, afterEach } from "vitest";
import { readFileSync } from "node:fs";
import { aktionenAusgaben } from "../src/app/aktionen/ausgaben.js";

/* Die echte Funktion aus App.jsx, ohne die Oberfläche zu laden. */
const quelle = readFileSync(new URL("../src/App.jsx", import.meta.url), "utf8");
const rumpf = quelle.slice(quelle.indexOf("    const mUpd = (fn, text) => upd("), quelle.indexOf("    const bLog = (s, text)"));
function aufbau() {
  let stand = { session: { mandantId: "m1" }, mandanten: [{ id: "m1", protokoll: [], nachrichten: [],
    personen: [{ id: "p1", vorname: "Alex", nachname: "Muster" }] }] };
  const upd = (fn) => { stand = fn(stand); };
  const mUpd = new Function("upd", "uid", `${rumpf}\n return mUpd;`)(upd, () => "l1");
  return { mUpd, betrieb: () => stand.mandanten[0], texte: () => stand.mandanten[0].protokoll.map((e) => e.text) };
}

describe("mUpd protokolliert nur Änderungen", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("unveränderter Stand: kein Eintrag, Betrieb bleibt dieselbe Referenz", () => {
    const a = aufbau(), vorher = a.betrieb();
    a.mUpd((m) => m, "Einheit gelöscht");
    expect(a.betrieb()).toBe(vorher);
    expect(a.texte()).toEqual([]);
  });

  it("neuer Stand: genau ein Eintrag", () => {
    const a = aufbau();
    a.mUpd((m) => ({ ...m, personen: [] }), "Person gelöscht");
    expect(a.texte()).toEqual(["Person gelöscht"]);
  });

  it.each([[false, []], [true, ["Datensatz anonymisiert"]]])("Anonymisieren, Rückfrage %s", (antwort, erwartet) => {
    vi.stubGlobal("window", { confirm: () => antwort });
    const a = aufbau();
    aktionenAusgaben({ mUpd: a.mUpd, melde: () => {} }).anonymisiere("p1");
    expect(a.texte()).toEqual(erwartet);
  });
});
