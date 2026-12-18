/* ==========================================================================
   Ansichtenliste für den Oberflächenvergleich (pruefungen/vergleich.mjs), aus dem Quelltext gelesen.

   W158: Seit WP-39 (f6ef7f2c, 2026-11-09) stehen BEREICHE und NAV_BETREIBER in src/app/navigation.js und M_TABS in
   src/ansichten/mobil.jsx. Das Skript suchte sie weiter in src/App.jsx und brach ab, bevor es einen Browser startete.
   Es hängt bewusst nicht in `npm run pruefung`, weil es einen Browser braucht, deshalb fiel das nicht auf. Das Lesen
   steht jetzt hier, ohne Browser, und wird von pruefungen/w158-vergleich-quelltext.test.js in der Sammelprüfung
   gehalten.

   Rot wird es weiterhin (Fehler mit Ausnahme), wenn
     - ein Block (BEREICHE, NAV_BETREIBER, M_TABS) nicht zu finden ist;
     - die Liste offensichtlich unvollständig ist (weniger als zehn Ansichten);
     - ein Bereich nicht gelesen werden konnte (Zahl der Bereichsköpfe ≠ Zahl der gelesenen Bereiche);
     - eine Ansicht keinem Bereich zugeordnet ist.
   Dazu meldet `fehltGegenBasis`, welche Ansichten der Basis im Quelltext nicht mehr stehen. Fehlt ein ganzer
   Bereich, wird das Skript damit rot, bevor ein Browser startet.
   ========================================================================== */
import { readFileSync } from "node:fs";
import { join } from "node:path";

const teil = (q, datei, von, bis) => {
  const a = q.indexOf(von); const b = a < 0 ? -1 : q.indexOf(bis, a);
  if (a < 0 || b < 0) throw new Error(`Im Quelltext fehlt ${von} (${datei})`);
  return q.slice(a, b);
};
const paare = (t) => [...t.matchAll(/\["([a-z0-9]+)",\s*"([^"]+)"/g)].map((m) => [m[1], m[2]]);

/** Aus dem Text von navigation.js und mobil.jsx; ohne Dateizugriff, damit es sich prüfen lässt. */
export function ansichtenAusQuelltext({ navigation, mobil }) {
  const NAV = "src/app/navigation.js", MOBIL = "src/ansichten/mobil.jsx";
  const bereicheText = teil(navigation, NAV, "export const BEREICHE = [", "export const NAV_KUNDE");
  const kunde = paare(bereicheText);
  const betreiber = paare(teil(navigation, NAV, "export const NAV_BETREIBER = [", "];"));
  const tabs = [...teil(mobil, MOBIL, "export const M_TABS = [", "];").matchAll(/id:\s*"(\w+)",\s*label:\s*"([^"]+)"/g)]
    .map((m) => [m[1], m[2]]);
  if (kunde.length < 10 || !betreiber.length || !tabs.length)
    throw new Error("Ansichtenliste im Quelltext nicht lesbar");
  /* Zu jeder Ansicht der Bereich, in dem sie in der Kopfzeile steht. */
  const bereichVon = {};
  const koepfe = (bereicheText.match(/\{ id: "\w+", label: "[^"]+", views: \[/g) || []).length;
  let gelesen = 0;
  for (const m of bereicheText.matchAll(/\{ id: "\w+", label: "([^"]+)", views: \[([\s\S]*?)\n {2}\]\}/g)) {
    gelesen++;
    for (const v of m[2].matchAll(/\["([a-z0-9]+)",/g)) bereichVon[v[1]] = m[1];
  }
  if (!koepfe || gelesen !== koepfe)
    throw new Error(`Bereiche im Quelltext nicht vollständig lesbar (${gelesen} von ${koepfe})`);
  const ohne = kunde.filter(([id]) => !bereichVon[id]).map(([id]) => id);
  if (ohne.length) throw new Error(`Ansicht ohne Bereich: ${ohne.join(", ")}`);
  for (const [id] of betreiber) bereichVon[id] = "Betreiberkonsole";
  return { kunde, betreiber, tabs, bereichVon, bereiche: [...new Set(Object.values(bereichVon))] };
}

export function ansichtenLesen(wurzel) {
  return ansichtenAusQuelltext({
    navigation: readFileSync(join(wurzel, "src", "app", "navigation.js"), "utf8"),
    mobil: readFileSync(join(wurzel, "src", "ansichten", "mobil.jsx"), "utf8"),
  });
}

/* --------------------------------------------------------------------------
   W219 (N-14): zweiter Rollensatz für die ADDITIVE Basis basis/vergleich-n14-2026-12-07.json
   (`pruefungen/vergleich.mjs --satz=n14`). Er ergänzt die Rollen, die die Basis aus F33 nicht erfasst. Die Personen
   und die Einheit werden wie im serverseitigen Orakel (w216-orakel.test.js) aus dem Beispielbetrieb gewählt: erste
   aktive Person der Rolle, Einheit = einheiten[1]. Die Mitarbeitervertretung ist technisch die Rolle `betriebsrat`.
   -------------------------------------------------------------------------- */
export const ROLLENSATZ_N14 = Object.freeze([
  Object.freeze({ name: "planung", rolle: "planer", mitPerson: true, mitEinheit: false }),
  Object.freeze({ name: "schichtverantwortung", rolle: "subplaner", mitPerson: true, mitEinheit: false }),
  Object.freeze({ name: "betriebsrat-person", rolle: "betriebsrat", mitPerson: true, mitEinheit: true }),
  Object.freeze({ name: "mav-einheit", rolle: "betriebsrat", mitPerson: false, mitEinheit: true }),
]);

/** Rumpfangaben für POST /einrichten je Rolle des Satzes; `gruppe` ist die Einheit, die die Anmeldung übernimmt. */
export function n14Zugaenge(betrieb) {
  const einheit = ((betrieb && betrieb.einheiten) || [])[1];
  return ROLLENSATZ_N14.map(({ name, rolle, mitPerson, mitEinheit }) => {
    const p = mitPerson ? betrieb.personen.find((x) => x.rolle === rolle && x.status === "aktiv") : null;
    if (mitPerson && !p) throw new Error(`Im Beispielbetrieb gibt es keine aktive Person der Rolle ${rolle}.`);
    if (mitEinheit && !einheit) throw new Error("Im Beispielbetrieb gibt es keine zweite Einheit.");
    return { name, rolle, person: p ? p.id : null, gruppe: mitEinheit ? einheit.id : null };
  });
}

/** Ansichten, die in der Basis erfasst sind, im Quelltext aber fehlen (je Rolle). Detailblätter („a›b“) zählen nicht. */
export function fehltGegenBasis(ans, basis) {
  const ziele = { leitung: ans.kunde, betriebsrat: ans.kunde, mitarbeiter: ans.tabs, betreiber: ans.betreiber,
    ...Object.fromEntries(ROLLENSATZ_N14.map((r) => [r.name, ans.kunde])) };
  const fehlt = [];
  for (const [rolle, r] of Object.entries((basis && basis.rollen) || {})) {
    const da = new Set((ziele[rolle] || []).map(([id]) => id));
    for (const id of Object.keys(r.ansichten || {}))
      if (!id.includes("›") && !da.has(id)) fehlt.push(`${rolle}: ${id}`);
  }
  return fehlt;
}

/* --------------------------------------------------------------------------
   Masken: Was sich je Lauf ändert und nicht fixieren lässt, wird im Auszug durch <Maske> ersetzt und gezählt.
   W160: dazu der Raumname (vergleich-<Zeit>) und die gekürzte Kontokennung in „Demozugänge“ (Hash eines
   zufälligen Codes). Beides ist Laufaufbau, nicht Oberfläche; die Wörter darum bleiben im Vergleich.
   -------------------------------------------------------------------------- */
export const MASKEN = [
  [/\b20\d\d-\d\d-\d\dT\d\d:\d\d:\d\d(\.\d+)?Z\b/g, "<ZEITSTEMPEL>"],
  [/\bvergleich-[a-z0-9]{6,}\b/g, "<RAUM>"],
  [/\bKennung [0-9a-f]{8}\b/g, "Kennung <KENNUNG>"],
  /* W182 (F28): Berechnungszeitpunkt der BR-Auswertung — echte Laufzeit, nicht die Festzeit. Nur hinter „Berechnet am“. */
  [/\bBerechnet am \d{1,2}\.\d{1,2}\.\d{4}, \d\d:\d\d:\d\d/g, "Berechnet am <BERECHNET>"],
];

/** Ein Text mit allen Masken; `zaehler[<Maske>]` zählt Treffer (gewichtet mit `n`). */
export function maskieren(text, zaehler = {}, n = 1) {
  let t = text;
  for (const [re, ers] of MASKEN) {
    re.lastIndex = 0;
    if (re.test(t)) { const name = ers.match(/<[A-Z]+>/)[0]; zaehler[name] = (zaehler[name] || 0) + n; }
    re.lastIndex = 0;
    t = t.replace(re, ers);
  }
  return t;
}
