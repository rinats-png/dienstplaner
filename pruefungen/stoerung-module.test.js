/* ==========================================================================
   STÖRUNGEN an den Masken der Branchenmodule: „Gespeichert“ bzw. „ausgeführt“ erst nach bestätigtem Speichern; bei Netzfehler,
   403, 409, 500 und 2xx ohne Inhalt „Noch nicht gespeichert“; ein Wachbucheintrag ohne Antwort hängt nicht und behält den Text.
   ========================================================================== */
import { describe, it, expect, vi, afterEach } from "vitest";

/* Die Masken werden ohne DOM als Elementbaum gelesen: useState behält seine Werte je Stelle über die Aufrufe hinweg. */
const haken = vi.hoisted(() => ({ werte: [], stelle: 0 }));
vi.mock("react", async (echt) => ({ ...(await echt()), useState: (start) => {
  const i = haken.stelle++;
  if (!(i in haken.werte)) haken.werte[i] = typeof start === "function" ? start() : start;
  return [haken.werte[i], (x) => { haken.werte[i] = typeof x === "function" ? x(haken.werte[i]) : x; }];
} }));

import * as SP from "../src/speicher.js";
import { useSpeicherStatus, NICHT_GESPEICHERT } from "../src/module/modul-pflege.js";
import { RotationPflege } from "../src/module/rotation-pflege.js";
import { PostenPflege } from "../src/module/posten-pflege.js";
import { AnlagenPflege } from "../src/module/anlagen-pflege.js";
import { AusnahmewegKarte } from "../src/module/kern.jsx";
import { WachbuchEintrag, wachbuchFehlertext } from "../src/module/wachbuch-eintrag.js";
import { modulVon } from "../server/lib/branchenmodule.mjs";

afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); SP.ausstehendVerwerfen(); SP.konfliktLoesen(); haken.werte = []; haken.stelle = 0; });

const antwort = (status, d) => ({ ok: status < 300, status, headers: { get: () => null }, json: async () => { if (d === undefined) throw new Error("leer"); return d; } });
const gut = () => antwort(200, { etag: "2" });
const STOERUNGEN = [
  ["Netzfehler", () => { throw new TypeError("Failed to fetch"); }],
  ["403", () => antwort(403, { fehler: "Keine Berechtigung." })],
  ["500", () => antwort(500, { fehler: "Serverfehler." })],
  ["2xx ohne Inhalt", () => antwort(200, undefined)],
  ["409", () => antwort(409, { fehler: "Gleichzeitig bearbeitet.", etag: "9" })],
];

/** Elemente des Baums, Kindkomponenten nicht ausgeführt. */
const elemente = (e) => (Array.isArray(e) ? e.flatMap(elemente) : e && e.props ? [e, ...elemente(e.props.children)] : []);
const texte = (e) => (Array.isArray(e) ? e.map(texte).join("") : typeof e === "string" || typeof e === "number" ? String(e)
  : e && e.props ? texte(e.props.children) : "");

/* Betrieb mit dem Schreibweg der App im Kleinen: Feld setzen und über SP.schreib speichern. `statusZeile` wird als <p> gelesen. */
const maske = (m, ansicht) => {
  const lage = { m, lagen: [] };
  const schreibe = (feld, wert) => {
    lage.m = { ...lage.m, [feld]: wert };
    SP.schreib({ session: { mandantId: lage.m.id }, mandanten: [lage.m] }, { durch: "Prüfung", onFehler: (l) => lage.lagen.push(l) });
  };
  const baum = () => { haken.stelle = 0; return elemente(ansicht(lage.m, schreibe)); };
  const knopf = (text) => baum().find((e) => e.type === "button" && texte(e) === text);
  const status = () => baum().filter((e) => e.props.role === "status").map(texte).join("|");
  return { lage, baum, knopf, status };
};

const feld = (baum, name) => baum.find((e) => e.props["aria-label"] === name && e.props.onChange);
const rotation = () => {
  const a = maske({ id: "m1", einheiten: [{ id: "e1", name: "A" }], personen: [{ id: "p1", vorname: "A", nachname: "B" }], rotationen: {} },
    (m, schreibe) => RotationPflege({ m, heute: "2027-03-01", schreibe }));
  const eingeben = (name, value) => feld(a.baum(), name).props.onChange({ target: { value } });
  eingeben("Person", "p1"); eingeben("Bis", "2027-03-31");
  return a;
};

describe("Rotation eintragen", () => {
  it.each(STOERUNGEN)("%s: nie „Gespeichert.“, der Eintrag bleibt einmal erhalten", async (_, stoerung) => {
    vi.useFakeTimers();
    vi.stubGlobal("fetch", async (_u, o = {}) => (o.method === "PUT" ? stoerung() : antwort(200, {})));
    const a = rotation();
    a.knopf("Rotation eintragen").props.onClick();
    expect(a.status()).toContain("wird gespeichert");
    expect(a.knopf("Rotation eintragen").props.disabled).toBe(true);
    await vi.advanceTimersByTimeAsync(2000);
    expect(a.status()).toContain(NICHT_GESPEICHERT);
    expect(a.status()).not.toContain("Gespeichert.");
    expect(Object.keys(a.lage.m.rotationen)).toHaveLength(1);
  });

  it("angenommen: erst dann „Gespeichert.“", async () => {
    vi.useFakeTimers();
    vi.stubGlobal("fetch", async () => gut());
    const a = rotation();
    a.knopf("Rotation eintragen").props.onClick();
    expect(a.status()).not.toContain("Gespeichert.");
    await vi.advanceTimersByTimeAsync(2000);
    expect(a.status()).toContain("Gespeichert.");
  });
});

describe.each([
  ["Objekte und Posten", { id: "m1", objekte: [] }, (m, schreibe) => PostenPflege({ m, schreibe }),
    ["Objekt hinzufügen"], "Änderungen übernehmen", (b) => b.find((e) => e.type === "input").props.onChange({ target: { value: "Nord" } })],
  ["Anlagen", { id: "m1", betriebsmittel: [] }, (m, schreibe) => AnlagenPflege({ m, datum: "2027-03-01", schreibe }),
    ["Anlage hinzufügen"], "Anlagen übernehmen", null],
])("%s", (name, m, ansicht, vorher, uebernehmen, benennen) => {
  it("Netzfehler: „Noch nicht gespeichert“; nach erneutem Senden „Gespeichert.“", async () => {
    vi.useFakeTimers();
    let geht = false;
    vi.stubGlobal("fetch", async () => { if (!geht) throw new TypeError("Failed to fetch"); return gut(); });
    const a = maske(m, ansicht);
    for (const t of vorher) a.knopf(t).props.onClick();
    if (benennen) benennen(a.baum());
    if (name === "Anlagen") {
      /* Der Name steht in der Kindkomponente: den Entwurf über ihre Eigenschaft setzen. */
      a.baum().find((e) => e.props.a && e.props.setze).props.setze({ name: "Presse" });
    }
    a.knopf(uebernehmen).props.onClick();
    await vi.advanceTimersByTimeAsync(2000);
    expect(a.status()).toContain(NICHT_GESPEICHERT);
    geht = true;
    await SP.nochmalSchreiben();
    expect(a.status()).toContain("Gespeichert.");
  });
});

describe("useSpeicherStatus", () => {
  it("nur die jüngste Bedienung meldet; eine spätere Absage der Maske bleibt nicht von „Gespeichert.“ überschrieben", async () => {
    vi.useFakeTimers();
    vi.stubGlobal("fetch", async () => gut());
    let hook;
    const a = maske({ id: "m1", x: [] }, () => { hook = useSpeicherStatus(); return null; });
    a.baum();
    hook[2]("wird gespeichert", a.lage.m, "x", [1]);
    a.baum();
    hook[1]("");
    SP.schreib({ session: { mandantId: "m1" }, mandanten: [{ id: "m1", x: [1] }] }, {});
    await vi.advanceTimersByTimeAsync(2000);
    a.baum();
    expect(hook[0]).toBe("");
  });
});

describe("Ausnahmeweg", () => {
  const m = { id: "m1", personen: [], postenPlan: { "p1|2027-03-01": "po1" }, objekte: [] };
  const karte = () => {
    const a = maske(m, () => AusnahmewegKarte({ m, mod: modulVon("posten"), onAusfuehren: (_x, aendern) => {
      SP.schreib({ session: { mandantId: "m1" }, mandanten: [aendern(m)] }, {});
    }, anfang: { art: "loeschung", grund: "art17", aktenzeichen: "", auswahl: { postenPlan: { "p1|2027-03-01": true } }, schritt: "bestaetigen" } }));
    a.knopf("Löschen bestätigen").props.onClick();
    return a;
  };
  it.each(STOERUNGEN)("%s: nicht „ausgeführt“ als Erfolg", async (_, stoerung) => {
    vi.useFakeTimers();
    vi.stubGlobal("fetch", async () => stoerung());
    const a = karte();
    expect(a.status()).not.toContain("ausgeführt");
    await vi.advanceTimersByTimeAsync(2000);
    expect(a.status()).toContain("Ausnahmeweg nicht ausgeführt");
  });
  it("angenommen: erst dann „ausgeführt und gespeichert“", async () => {
    vi.useFakeTimers();
    vi.stubGlobal("fetch", async () => gut());
    const a = karte();
    await vi.advanceTimersByTimeAsync(2000);
    expect(a.status()).toBe("Ausnahmeweg ausgeführt und gespeichert.");
  });
});

describe("Wachbuch", () => {
  const HEUTE = "2026-11-30";
  const formular = (wachbuchEintragen) => {
    const k = { m: { objekte: [{ id: "o1", name: "Nord", posten: [{ id: "po1" }] }], postenPlan: { [`a1|${HEUTE}`]: "po1" }, wachbuch: {} },
      datum: HEUTE, heute: HEUTE, person: "a1", wachbuchEintragen: true, akt: { wachbuchEintragen } };
    const baum = () => { haken.stelle = 0; return elemente(WachbuchEintrag({ k })); };
    const eingeben = (typ, value) => baum().find((e) => (typ === "textarea" ? e.type === typ : e.props.type === typ) && e.props.onChange)
      .props.onChange({ target: { value } });
    eingeben("time", "08:00"); eingeben("textarea", "Tor offen");
    const knopf = () => baum().find((e) => e.props.type === "submit");
    const senden = () => baum().find((e) => e.type === "form").props.onSubmit({ preventDefault() {} });
    const text = () => baum().find((e) => e.type === "textarea").props.value;
    const meldung = (rolle) => baum().filter((e) => e.props.role === rolle).map(texte).join("|");
    return { eingeben, knopf, senden, text, meldung };
  };

  it("keine Antwort: nach der Zeitgrenze frei, Text bleibt, verständliche Meldung, Wiederholung mit derselben Kennung", async () => {
    vi.useFakeTimers();
    const rumpfe = [];
    vi.stubGlobal("fetch", (_u, o) => new Promise((_, nein) => {
      rumpfe.push(JSON.parse(o.body));
      if (o.signal) o.signal.addEventListener("abort", () => nein(Object.assign(new Error("aborted"), { name: "AbortError" })));
    }));
    const f = formular((a) => SP.wachbuchEintragen(a));
    f.senden();
    expect(f.knopf().props.disabled).toBe(true);
    await vi.advanceTimersByTimeAsync(SP.SCHREIBEN_ZEITGRENZE + 10);
    expect(f.knopf().props.disabled).toBe(false);
    expect(f.text()).toBe("Tor offen");
    expect(f.meldung("alert")).toContain("Keine Antwort vom Server");
    expect(f.meldung("status")).toBe("");
    f.senden();
    expect(rumpfe.map((r) => r.id)).toEqual([rumpfe[0].id, rumpfe[0].id]);
    await vi.advanceTimersByTimeAsync(SP.SCHREIBEN_ZEITGRENZE + 10);
  });

  it.each([["403", 403, { text: "Nicht eingeteilt." }], ["409", 409, { text: "Kennung vergeben." }], ["500", 500, undefined], ["2xx ohne Inhalt", 200, undefined]])(
    "%s: Text bleibt, keine Erfolgsmeldung, Knopf frei", async (_, status, daten) => {
      vi.stubGlobal("fetch", async () => antwort(status, daten));
      const f = formular((a) => SP.wachbuchEintragen(a));
      await f.senden(); await new Promise((r) => setTimeout(r, 0));
      expect(f.text()).toBe("Tor offen");
      expect(f.meldung("status")).toBe("");
      expect(f.meldung("alert")).not.toBe("");
      expect(f.knopf().props.disabled).toBe(false);
    });

  it("was während des Sendens neu getippt wurde, bleibt nach dem Erfolg stehen", async () => {
    let fertig;
    const f = formular(() => new Promise((r) => { fertig = r; }));
    f.senden();
    f.eingeben("textarea", "Licht defekt");
    fertig({ eintrag: { uhrzeit: "08:00", erfasst: "2026-11-30T07:00:00.000Z" } });
    await new Promise((r) => setTimeout(r, 0));
    expect(f.meldung("status")).toContain("Eingetragen");
    expect(f.text()).toBe("Licht defekt");
  });

  it("401: kein interner Code als Meldung", () => {
    expect(wachbuchFehlertext(new Error("nicht-angemeldet"))).toContain("Anmeldung ist abgelaufen");
  });
});

describe("Berichtigung Art. 16 (Nachtrag)", () => {
  it.each([["2xx ohne Inhalt", () => antwort(200, undefined)], ["500", () => antwort(500, undefined)], ["Netzfehler", STOERUNGEN[0][1]]])(
    "%s: kein Erfolg", async (_, stoerung) => {
      vi.stubGlobal("fetch", async () => stoerung());
      expect(await SP.modulBerichtigung({})).toMatchObject({ ok: false, fehler: expect.any(String) });
    });
  it("bestätigt: Erfolg", async () => {
    vi.stubGlobal("fetch", async () => antwort(200, { ok: true }));
    expect(await SP.modulBerichtigung({})).toMatchObject({ ok: true });
  });
});
