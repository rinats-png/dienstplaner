/* ==========================================================================
   TESTHILFE STUNDENKONTO: synthetische Bestandsbetriebe und der Abgleich gegen den Stand VOR E-KONTO-1 C / E-KONTO-2 B.

   `bestandsbetriebe()` baut erfundene Betriebe (keine echten Daten). `abgleich(M)` rechnet mit den übergebenen Modulen
   (Stand vor oder nach der Änderung) Konten, Monatsabschlüsse und den Rundweg über den Schreibweg und liefert reine Daten.
   Die Datei pruefungen/fixtures/e-konto-bestand-golden.json wurde mit dem Stand origin/acc45/steuerung-archiv (e2eef53d und
   Nachträge, vor E-KONTO-1 C und E-KONTO-2 B) erzeugt:

     node pruefungen/hilfen/e-konto-golden-erzeugen.mjs <Quellbaum dieses Stands> > pruefungen/fixtures/e-konto-bestand-golden.json

   pruefungen/e-konto-bestand-golden.test.js verlangt, dass der heutige Code genau diese Zahlen und Bytes liefert (Betriebe ohne
   Startsaldo ändern sich nicht).
   ========================================================================== */
import { createHash } from "node:crypto";
const sha = (x) => createHash("sha256").update(JSON.stringify(x)).digest("hex");
/** Freeze ohne die Felder von Rechenstand 5 (Betreiberentscheidung 13.12. Nr. 5B): rv 5 → 4, ohne zh. Reihenfolge der Schlüssel bleibt. */
export const ohne5B = (w) => Object.fromEntries(Object.entries(w || {}).map(([k, v]) => {
  if (!v || typeof v !== "object" || Array.isArray(v)) return [k, v];
  if (k.startsWith("*|") && v.rv === 5) return [k, { ...v, rv: 4 }];
  if ("zh" in v) { const { zh: _zh, ...rest } = v; return [k, rest]; } // eslint-disable-line no-unused-vars
  return [k, v];
}));
export const person = (id, extra = {}) => ({ id, vorname: "V", nachname: `N-${id}`, rolle: "mitarbeiter", bereich: "e1", status: "aktiv",
  eintritt: "2020-01-01", austritt: null, wochenstunden: 40, stundenuebertrag: 0, qualifikationen: [],
  zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }], ...extra });
export const leitungsPerson = { id: "l1", vorname: "L", nachname: "L", rolle: "leitung", bereich: "ALLE", status: "aktiv", eintritt: "2020-01-01",
  qualifikationen: [], zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }] };
export const betrieb = (einst = {}, abweichungen = {}, personen = [person("a1")], extra = {}) => ({ id: "m1", name: "Haus", branche: "pflege",
  bundesland: "BE", status: "aktiv", einheiten: [{ id: "e1", name: "WB 1", versatzTage: 0 }],
  dienstarten: [{ id: "F", name: "Früh", start: "06:00", ende: "14:00", pause: 30 }],
  zyklus: ["-"], anker: "2026-01-05", zyklusLaenge: 1, gruppen: [], einstellungen: { ruhezeit: 11, maxFolge: 6, ...einst },
  personen, abweichungen, erfassung: {}, einstempeln: {}, wuensche: [], anfragen: [], nachrichten: [], abwesenheiten: [],
  freigaben: {}, bestaetigungen: [], protokoll: [], ...extra });
export const plan = (tage, pid = "a1") => Object.fromEntries(tage.map((d) => [`${pid}|${d}`, "F"]));
/** Alle Werktage eines Monats JJJJ-MM (Mo–Fr). */
export const werktage = (ym) => {
  const [j, mo] = ym.split("-").map(Number); const n = new Date(Date.UTC(j, mo, 0)).getUTCDate(); const aus = [];
  for (let i = 1; i <= n; i++) { const d = `${ym}-${String(i).padStart(2, "0")}`; const w = new Date(`${d}T12:00:00Z`).getUTCDay(); if (w > 0 && w < 6) aus.push(d); }
  return aus;
};
export const monate = (von, bis) => {
  const aus = []; let [j, m] = von.split("-").map(Number); const [bj, bm] = bis.split("-").map(Number);
  while (j < bj || (j === bj && m <= bm)) { aus.push(`${j}-${String(m).padStart(2, "0")}`); m++; if (m > 12) { m = 1; j++; } }
  return aus;
};

/** Die Prüfbetriebe: Bestand ohne Kontobeginn, Kontobeginn 2026, Kontobeginn 2027, mit Abschlüssen. */
export function bestandsbetriebe() {
  const tage = (...mm) => mm.flatMap((x) => werktage(x));
  const p3 = () => [person("a1", { stundenuebertrag: 10 }), person("a2", { stundenuebertrag: -5 }),
    person("a3", { stundenuebertrag: 0, eintritt: "2026-03-02", zugehoerigkeit: [{ ab: "2026-03-02", einheitId: "e1" }] })];
  const abw = (ms) => ({ ...plan(tage(...ms), "a1"), ...plan(tage(...ms).filter((_, i) => i % 3 !== 0), "a2"), ...plan(tage(...ms), "a3") });
  const ms = monate("2026-03", "2027-06");
  return {
    "ohne-kontobeginn": betrieb({}, abw(ms), p3()),
    "kontobeginn-2026": betrieb({ kontobeginn: "2026-11-01", kontobeginnGeaendertAm: "2026-12-01T08:00:00.000Z", kontobeginnGeaendertVon: "l1" },
      abw(ms), p3()),
    "kontobeginn-2027": betrieb({ kontobeginn: "2027-02-01" }, abw(ms), p3()),
    "kontobeginn-mitte-monat": betrieb({ kontobeginn: "2026-10-15" }, abw(ms), p3()),
    "mit-regel-2027": betrieb({ kontobeginn: "2026-06-01", stundenkontoUebertrag: { 2027: { art: "grenzen", plus: 40, minus: 20, am: "2026-12-01T08:00:00.000Z", von: "l1" } } }, abw(ms), p3()),
  };
}

export const STICHTAGE = ["2026-12-09", "2027-01-20", "2027-06-15"];
export const MONATE = monate("2026-09", "2027-06");

/**
 * Rechnet mit den Modulen eines Stands. `M`: { plan, zeit, frieren, abschluss, rechte, kontostand, leitung }.
 * Ergebnis: reine JSON-Daten (Konten je Stichtag, Standtexte, Freeze, Abschlussergebnis, Rundweg über den Schreibweg).
 */
export function abgleich(M) {
  const aus = {};
  const WER = { rolle: "leitung", person: "l1", name: "L" };
  for (const [name, m0] of Object.entries(bestandsbetriebe())) {
    const m = structuredClone(m0), e = {};
    e.konten = {};
    for (const st of STICHTAGE) {
      M.zeit.mitTagesdatum(st, () => {
        for (const p of m.personen) for (const mon of MONATE) {
          e.konten[`${st}|${p.id}|${mon}`] = [M.plan.stundenkonto(m, p, mon), M.plan.kontoPrognose(m, p, mon)];
        }
        e.konten[`${st}|text|a1|2026-12`] = M.kontostand.kontoStandText(m, m.personen[0], "2026-12");
        e.konten[`${st}|text|a1|2027-01`] = M.kontostand.kontoStandText(m, m.personen[0], "2027-01");
        e.konten[`${st}|zeitraum|a1|2027-01`] = M.plan.kontoZeitraum(m, m.personen[0], "2027-01");
      });
    }
    /* Freeze, Abschluss und Rundweg stehen als Prüfsumme der genauen Bytes (JSON in Einfügereihenfolge) und mit einer kleinen Stichprobe. */
    /* 5B (Rechenstand 5, nach dem Golden): rv 5 und die Herkunft zh sind gewollt neu; für den Byte-Vergleich auf den Stand davor
       zurückgeführt (ohne5B). Konten und alle übrigen Bytes bleiben verglichen. Die Prüfsummen der Abschlüsse (abschluss.*.sha)
       enthalten den Abdruck über den Freeze und wurden mit Rechenstand 5 neu erhoben (nur diese 20 Werte). */
    const fr = (mon) => ohne5B(M.frieren.istEinfrieren(m, mon));
    e.freeze = Object.fromEntries(["2026-11", "2026-12", "2027-01"].map((mon) => [mon, { sha: sha(fr(mon)), a1: fr(mon)[`a1|${mon}`] }]));
    /* Abschluss Oktober bis Dezember 2026, dann Januar 2027 (ein Monat vor dem Kontobeginn bekommt kein Konto). */
    let x = m;
    e.abschluss = {};
    for (const [monat, heute] of [["2026-10", "2026-11-04"], ["2026-11", "2026-12-04"], ["2026-12", "2027-01-04"], ["2027-01", "2027-02-03"]]) {
      const r = M.abschluss.abschliessen(x, { monat }, WER, new Date(`${heute}T10:00:00Z`), `ma-${name}-${monat}`, heute);
      e.abschluss[monat] = r.status === undefined
        ? { ok: true, sha: sha([Object.entries(ohne5B(r.mandant.istEingefroren)).filter(([k]) => k.includes(monat)), r.mandant.monatsabschluss[monat]]),
          a1: ohne5B(r.mandant.istEingefroren)[`a1|${monat}`] }
        : { status: r.status, grund: r.grund };
      if (r.status === undefined) x = r.mandant;
    }
    e.nachAbschluss = {};
    M.zeit.mitTagesdatum("2027-02-03", () => {
      for (const p of x.personen) for (const mon of MONATE) e.nachAbschluss[`${p.id}|${mon}`] = [M.plan.stundenkonto(x, p, mon), M.plan.kontoPrognose(x, p, mon)];
    });
    /* Rundweg über den Schreibweg der Leitung: unverändert zurückgeschrieben, nichts ändert sich (Migration ohne Wertänderung). */
    const gesamt = { version: 9, stand: 1, mandanten: [{ ...structuredClone(m0), personen: [{ ...person("l1"), ...M.leitung }, ...structuredClone(m0.personen)] }] };
    const rund = M.rechte.zusammenfuehren(gesamt, structuredClone(gesamt), { rolle: "leitung", person: "l1", betrieb: 0 });
    e.rundweg = rund.verweigert ? { verweigert: rund.verweigert } : { sha: sha(rund.mandanten) };
    e.rundwegGleich = !rund.verweigert && JSON.stringify(rund.mandanten) === JSON.stringify(gesamt.mandanten);
    aus[name] = e;
  }
  return aus;
}
