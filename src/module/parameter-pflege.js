/* ==========================================================================
   MODULEINSTELLUNGEN — generische Parametermaske der Branchenmodule (E-6 E6-3, Q-E)

   Kein JSX (createElement, wie modul-pflege.js): kern.jsx bleibt byte-gleich (gepinnt); die Maske
   hängt sich über src/module/index.js an die Oberfläche des Moduls.

   Felder kommen aus der Registry (`parameter` in server/lib/branchenmodule.mjs: Typ, Grenzen, Vorgabe,
   Erläuterung). Gespeichert wird über den Schreibweg der Schalter (akt.branchenmoduleSetzen →
   Server branchenmoduleZusammen): nur mit org.edit, Typ und Bereich prüft der Server (pruefeModulEinstellung),
   Wann/Wer und das Modulprotokoll („parameter“) setzt er selbst. Andere Rollen sehen nur die wirksamen Werte;
   was sie schicken, verwirft der Server.

   Für `kontimodelle`, das Kontrollintervall des Wachbuchs (W56, W5-b), die Mindestbesetzung der Pflegequalifikation
   (W21-P) und die Ruhezeit nach Inanspruchnahme im Bereitschaftsdienst (W32-SK-Z5) — siehe PARAMETER_MASKE.
   Parameter mit `grundlage` (E-3) haben eigene Masken in `src/module/kern.jsx` und werden hier herausgefiltert.
   ========================================================================== */
import { createElement as h, useState } from "react";
import { BRANCHENMODULE, modulVon, modulAktiv, modulParameter, pruefeModulEinstellung } from "../../server/lib/branchenmodule.mjs";
import { RAHMEN, FELD, EINGABE, ZEILE, UEBERSCHRIFT, istObjekt, knopf, meldungZeile, statusZeile, useEntwurf, useSpeicherStatus, VERALTET, konfliktAktiv, KONFLIKT_OFFEN } from "./modul-pflege.js";

/** Module mit Parametermaske (Freigabe des Koordinators 03.12.2026: zuerst nur Kontimodelle; W56 04.12.2026: das
    Kontrollintervall des Wachbuchs, W5-b — ganze Minuten, Vorgabe 0 = aus; W21-P: die Mindestbesetzung
    der Pflegequalifikation, Q3 b — Vorgabe 0 = keine Prüfung; W32-SK-Z5: Ruhezeit nach Inanspruchnahme
    im Bereitschaftsdienst, ohne E-3-Grundlagenpflicht). */
export const PARAMETER_MASKE = Object.freeze(["kontimodelle", "wachbuch", "pflegequal", "bereitschaftsdienst"]);

/** Bezeichnungen der Felder; die Erläuterung kommt aus der Registry (`text`). */
const NAMEN = Object.freeze({
  kontimodelle: Object.freeze({
    sollWochenstunden: "Vertragliche Wochenarbeitszeit (Stunden)",
    stundenJeFreischicht: "Dauer einer Freischicht (Stunden)",
  }),
  pflegequal: Object.freeze({
    mindestFachkraefte: "Mindestzahl Fachkräfte je Dienst (0 = keine Prüfung)",
    mindestPflegekraefte: "Mindestzahl Pflegekräfte je Dienst (0 = keine Prüfung)",
  }),
  wachbuch: Object.freeze({
    kontrollIntervallMinuten: "Längste Zeit zwischen zwei Kontrollgängen (Minuten, 0 = keine Meldung)",
  }),
  bereitschaftsdienst: Object.freeze({
    ruhezeitNachEinsatzStunden: "Ruhezeit nach Inanspruchnahme (Stunden, 0 = keine Prüfung)",
  }),
});

/**
 * Die Felder der Maske eines Moduls, in der Reihenfolge der Registry. Leer für Module ohne Maske.
 * @param {string} id
 * @param {readonly any[]} [liste]
 * @returns {{ schluessel: string, schema: any, name: string }[]}
 */
export function parameterFelder(id, liste = BRANCHENMODULE) {
  const mod = PARAMETER_MASKE.includes(id) ? modulVon(id, liste) : null;
  if (!mod || !istObjekt(mod.parameter)) return [];
  return Object.entries(mod.parameter)
    .filter(([, schema]) => schema && !schema.grundlage)
    .map(([schluessel, schema]) => ({
      schluessel, schema, name: (NAMEN[id] && NAMEN[id][schluessel]) || schluessel }));
}

/** Eine Eingabe als Zahl („38,5“ wie „38.5“); sonst NaN. */
const alsZahl = (t) => {
  const s = String(t ?? "").trim().replace(",", ".");
  return s && /^-?\d+(\.\d+)?$/.test(s) ? Number(s) : Number.NaN;
};

/**
 * Die neuen Schalter des Betriebs mit geänderten Parametern eines Moduls — geprüft wie am Server
 * (pruefeModulEinstellung). Übrige Module und Felder des Moduls bleiben, wie sie sind.
 * @param {any} m Betrieb
 * @param {string} id Modul
 * @param {Record<string, string>} eingaben Werte der Felder (Text)
 * @param {readonly any[]} [liste]
 * @returns {{ branchenmodule: Record<string, any>, fehler?: undefined } | { fehler: string, branchenmodule?: undefined }}
 */
export function parameterEntwurf(m, id, eingaben, liste = BRANCHENMODULE) {
  const felder = parameterFelder(id, liste);
  if (!felder.length) return { fehler: `Für dieses Modul gibt es keine Maske der Moduleinstellungen.` };
  const alle = m && istObjekt(m.einstellungen) && istObjekt(m.einstellungen.branchenmodule) ? m.einstellungen.branchenmodule : {};
  const vorher = istObjekt(alle[id]) ? alle[id] : null;
  if (!vorher || vorher.an !== true) return { fehler: "Das Modul ist nicht eingeschaltet; Einstellungen sind erst danach änderbar." };
  /** @type {Record<string, any>} */
  const parameter = { ...(istObjekt(vorher.parameter) ? vorher.parameter : {}) };
  for (const f of felder) {
    const w = alsZahl(eingaben && eingaben[f.schluessel]);
    if (!Number.isFinite(w)) return { fehler: `${f.name}: Bitte eine Zahl angeben.` };
    parameter[f.schluessel] = w;
  }
  const wert = { ...vorher, parameter };
  const fehler = pruefeModulEinstellung(id, wert, liste, vorher);
  return fehler ? { fehler } : { branchenmodule: { ...alle, [id]: wert } };
}

/**
 * Darf die Rolle die Einstellungen hier ändern? Wie der Server: org.edit; dazu nur bei wirkendem Modul mit Maske
 * und wenn der Schreibweg angeboten wird. Maßgeblich bleibt der Server.
 * @param {any} k Kontext der Moduloberflächen
 * @param {string} id
 * @param {readonly any[]} [liste]
 */
export function darfParameter(k, id, liste = BRANCHENMODULE) {
  return !!k && typeof k.darf === "function" && k.darf("org.edit") === true && PARAMETER_MASKE.includes(id)
    && modulAktiv(k.m, id, liste) && !!k.akt && typeof k.akt.branchenmoduleSetzen === "function";
}

const anzeige = (w) => String(w).replace(".", ",");

/**
 * Die Maske: Leitung mit Feldern und Speichern, alle anderen nur die wirksamen Werte.
 * @param {{ k: any, modul: string, liste?: readonly any[] }} props
 */
export function ModulParameterPflege({ k, modul, liste = BRANCHENMODULE }) {
  const felder = parameterFelder(modul, liste);
  const wirksam = modulParameter(k && k.m, modul, liste);
  const basis = Object.fromEntries(felder.map((f) => [f.schluessel, String(wirksam[f.schluessel])]));
  const [eingaben, setEingaben, veraltet, verwerfen] = useEntwurf(basis);
  const [fehler, setFehler] = useState("");
  const [status, setStatus, warte] = useSpeicherStatus();
  if (!felder.length) return null;
  const kann = darfParameter(k, modul, liste);
  const konflikt = konfliktAktiv();
  const geaendert = JSON.stringify(eingaben) !== JSON.stringify(basis);
  const kopf = h("h4", { style: UEBERSCHRIFT }, "Moduleinstellungen");
  if (!kann) {
    return h("div", { style: RAHMEN, role: "group", "aria-label": "Moduleinstellungen (nur lesen)" },
      kopf,
      h("dl", { style: { margin: "4px 0 0", display: "grid", gap: 4 } },
        felder.flatMap((f) => [h("dt", { key: `t-${f.schluessel}` }, f.name),
          h("dd", { key: `d-${f.schluessel}`, style: { margin: 0 } }, anzeige(wirksam[f.schluessel]))])),
      h("p", { style: { margin: "4px 0 0" } }, "Ändern kann nur die Organisationsleitung (Recht „Betrieb verwalten“), solange das Modul wirkt."));
  }
  const speichern = () => {
    if (konflikt) { setFehler(KONFLIKT_OFFEN); setStatus(""); return; }
    if (veraltet) { setFehler(VERALTET); setStatus(""); return; }
    const r = parameterEntwurf(k.m, modul, eingaben, liste);
    if (r.fehler !== undefined) { setFehler(r.fehler); setStatus(""); return; }
    setFehler("");
    const soll = JSON.stringify(r.branchenmodule);
    const gespeichertWerte = Object.fromEntries(felder.map((f) => [f.schluessel, String(r.branchenmodule[modul].parameter[f.schluessel])]));
    setEingaben(gespeichertWerte);
    /* Keine Erfolgsmeldung vor der Serverantwort (wie kontimodelle-uebernehmen.js, Review #726);
       Bestätigung/409-Konflikt meldet useSpeicherStatus über SP.bestaetigungErwarten. */
    warte("Einstellungen werden gespeichert. Ob der Server sie übernommen hat, zeigt die Speicheranzeige.",
      k.m, "einstellungen", null, (x) => JSON.stringify(x.einstellungen && x.einstellungen.branchenmodule) === soll);
    k.akt.branchenmoduleSetzen(r.branchenmodule);
  };
  return h("div", { style: RAHMEN, role: "group", "aria-label": "Moduleinstellungen" },
    kopf,
    h("div", { style: { display: "grid", gap: 8, marginTop: 4 } },
      felder.map((f) => h("label", { key: f.schluessel, style: FELD },
        h("span", null, f.name),
        h("input", { type: "number", inputMode: f.schema.ganzzahl === false ? "decimal" : "numeric", value: eingaben[f.schluessel] ?? "",
          min: f.schema.min, max: f.schema.max, step: f.schema.ganzzahl === false ? "any" : 1, style: EINGABE,
          onChange: (e) => { const v = e.target.value; setEingaben((x) => ({ ...x, [f.schluessel]: v })); setFehler(""); setStatus(""); } }),
        f.schema.text ? h("small", null, `${f.schema.text} Vorgabe ${anzeige(f.schema.standard)}, erlaubt ${anzeige(f.schema.min)} bis ${anzeige(f.schema.max)}.`) : null)),
      h("div", { style: ZEILE },
        knopf("Einstellungen speichern", speichern, { disabled: !geaendert || veraltet || konflikt }),
        knopf("Verwerfen", () => { verwerfen(); setFehler(""); setStatus(""); }, { disabled: !geaendert && !veraltet })),
      meldungZeile(konflikt ? KONFLIKT_OFFEN : veraltet ? VERALTET : fehler),
      statusZeile(status)));
}
