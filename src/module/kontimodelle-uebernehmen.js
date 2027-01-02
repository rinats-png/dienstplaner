/* ==========================================================================
   KONTIMODELLE — „Übernehmen“ als neues Schichtmodell (WP-19.12)

   Kein JSX (createElement, wie posten-pflege.js): kontimodelle.jsx bleibt byte-gleich;
   diese Datei reicht dem Assistenten `onUebernehmen` und hängt sich über
   src/module/index.js ein. Form nur über das Token var(--v4-r-klein).

   Was „Übernehmen“ tut — und was nicht:
     - Es legt GENAU EIN neues Schichtmodell des Betriebs an (Name, Folge einer Gruppe)
       über den bestehenden Schreibweg der Schichtmodelle (akt.setzeSchichtmodelle →
       Server schichtzuordnungZusammen: Rechte, Form, Dienstarten, Protokoll).
     - Es ändert KEIN bestehendes Modell, KEINE Zuordnung einer Person, KEINE Schichtfolge
       des Betriebs. Ein neues Modell ohne Zuordnung wirkt an keinem Tag: keine Rückwirkung
       (Betreiberentscheidung 2026-11-13, IMP-6).
     - Die Gruppen werden zu Zuordnungen je Person in der Ansicht „Schichtmodelle“
       (frühestens ab morgen, keine stille Auflösung von Überschneidungen — dort geprüft).
       Diese Datei nennt dafür je Gruppe den Zyklustag (Versatz der Zuordnung) bei
       gemeinsamem Beginn.

   Sichtbar nur, wenn
     - das Modul wirkt (modulAktiv; ausgeschaltet: nur rechnen),
     - die Rolle Schichtmodelle pflegen darf wie am Server: (org.edit oder pattern.edit)
       und staff.edit,
     - die Pflege der Schichtmodelle angeboten wird (GET /api/bestand
       `schichtmodellPflege`, Schalter CENTRIC_SCHICHTMODELL_PFLEGE) — sonst gäbe es keinen
       Weg, das Modell Personen zuzuordnen; der Assistent rechnet dann nur.
   Maßgeblich bleibt der Server.
   ========================================================================== */
import { createElement as h, useState } from "react";
import { KontiAssistent } from "./kontimodelle.jsx";
import { BRANCHENMODULE, modulAktiv, modulParameter } from "../../server/lib/branchenmodule.mjs";
import { jahresabgleich } from "../../server/lib/modul-kontimodelle.mjs";
import { schichtmodellPflegeAn } from "../lib/schichtmodell-schalter.js";
import { SCHICHTMODELL_GRENZEN, BETRIEB_MODELL, neueKennung, entwurfPruefen, mitModellen, mitZuordnungen, modelleVon, plusTage,
  alleZuordnungsKennungen, zuordnungenDerPerson, personName } from "../lib/schichtmodelle-pflege.js";

const RAHMEN = { border: "1px solid currentColor", borderRadius: "var(--v4-r-klein)", padding: 12, overflowWrap: "anywhere", display: "grid", gap: 8 };
const mod = (a, n) => ((a % n) + n) % n;

/**
 * Zyklustag (Versatz der Zuordnung) je Gruppe bei gemeinsamem Beginn: Gruppe g steht am ersten Tag auf
 * tage[(−g·versatzTage) mod n] — dieselbe Lage wie kontiSchichtfolge (server/lib/modul-kontimodelle.mjs).
 * @param {{ tage: string[], gruppen: number, versatzTage: number }} modell
 * @returns {number[]}
 */
export function gruppenVersatz(modell) {
  const n = modell && Array.isArray(modell.tage) ? modell.tage.length : 0;
  if (!n || !Number.isInteger(modell.gruppen) || modell.gruppen < 1 || !Number.isInteger(modell.versatzTage)) return [];
  return Array.from({ length: modell.gruppen }, (_, g) => mod(-g * modell.versatzTage, n));
}

/** Vorschlag für den Namen (ohne Personenbezug, höchstens SCHICHTMODELL_GRENZEN.nameLaenge). */
export const kontiName = (modell) => `Kontischicht ${modell.gruppen} Gruppen, ${modell.tage.length} Tage`.slice(0, SCHICHTMODELL_GRENZEN.nameLaenge);

/**
 * Die neue Modellliste des Betriebs mit genau einem angehängten Modell — geprüft wie am Server (entwurfPruefen).
 * Bestehende Modelle und alle Personen bleiben unverändert.
 * @param {any} m Betrieb
 * @param {{ tage: string[] }} modell
 * @param {string} name
 * @param {string} heute JJJJ-MM-TT
 * @param {() => number} [zufall] für Prüfungen ersetzbar
 * @returns {{ liste: any[], neu: any } | { fehler: string }}
 */
export function kontiAlsSchichtmodell(m, modell, name, heute, zufall) {
  const alt = modelleVon(m);
  if (alt.length >= SCHICHTMODELL_GRENZEN.modelle) return { fehler: `Höchstens ${SCHICHTMODELL_GRENZEN.modelle} Schichtmodelle je Betrieb.` };
  const n = typeof name === "string" ? name.trim() : "";
  if (!n) return { fehler: "Bitte einen Namen für das Schichtmodell angeben." };
  const neu = { id: neueKennung("sm", alt.map((x) => x.id), zufall), name: n, tage: [...modell.tage] };
  const liste = [...alt, neu];
  const f = entwurfPruefen(m, mitModellen(m, liste), heute);
  return f ? { fehler: f.text } : { liste, neu };
}

/**
 * Gruppen den Personen zuordnen: je Person eine Zuordnung zum Kontimodell mit dem Versatz ihrer Gruppe (gruppenVersatz),
 * gültig ab `ab` (frühestens morgen — nie rückwirkend). Hat eine Person noch keine eigene Zuordnung, gilt bisher das
 * Betriebsmodell unbefristet; es bleibt bis zum Vortag von `ab` erhalten (sichtbar, nichts rückwirkend). Geprüft wie am
 * Server über die ganze Änderung (entwurfPruefen, auch Überschneidungen mit bestehenden Zuordnungen: keine stille Auflösung).
 * @param {any} m Betrieb @param {{ id: string }} modellRef Kennung des angelegten Modells
 * @param {{ gruppen: number, versatzTage: number }} vorlage
 * @param {string[][]} personenJeGruppe Personenkennungen je Gruppe (Index = Gruppe − 1)
 * @param {string} ab JJJJ-MM-TT @param {string} heute JJJJ-MM-TT @param {() => number} [zufall]
 * @returns {{ aenderungen: { pid: string, liste: any[] }[], zahl: number } | { fehler: string }}
 */
export function kontiGruppenZuordnen(m, modellRef, vorlage, personenJeGruppe, ab, heute, zufall) {
  const modell = modelleVon(m).find((x) => x && x.id === (modellRef && modellRef.id));
  if (!modell) return { fehler: "Das Schichtmodell ist noch nicht gespeichert oder wurde entfernt." };
  if (typeof ab !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(ab) || ab < plusTage(heute, 1))
    return { fehler: "Der Beginn liegt frühestens morgen (keine rückwirkende Zuordnung)." };
  const versatz = gruppenVersatz({ tage: modell.tage, gruppen: vorlage.gruppen, versatzTage: vorlage.versatzTage });
  if (!versatz.length) return { fehler: "Gruppen und Versatz passen nicht zum Schichtmodell." };
  const gewaehlt = new Map();
  for (let g = 0; g < personenJeGruppe.length && g < versatz.length; g++)
    for (const pid of personenJeGruppe[g] || []) {
      if (gewaehlt.has(pid)) return { fehler: "Eine Person kann nur in einer Gruppe sein." };
      if (!(m.personen || []).some((p) => p && p.id === pid)) return { fehler: "Eine gewählte Person gibt es nicht." };
      gewaehlt.set(pid, g);
    }
  if (!gewaehlt.size) return { fehler: "Bitte mindestens eine Person einer Gruppe zuordnen." };
  const ids = new Set(alleZuordnungsKennungen(m));
  let stand = m;
  /** @type {{ pid: string, liste: any[] }[]} */
  const aenderungen = [];
  for (const [pid, g] of gewaehlt) {
    const person = (m.personen || []).find((p) => p && p.id === pid);
    const bisher = zuordnungenDerPerson(person).map((z) => ({ ...z }));
    const liste = [...bisher];
    if (!bisher.length) {
      const f = { id: neueKennung("sz", ids, zufall), modellId: BETRIEB_MODELL, gueltigAb: null, gueltigBis: plusTage(ab, -1) };
      ids.add(f.id); liste.push(f);
    }
    const z = { id: neueKennung("sz", ids, zufall), modellId: modell.id, gueltigAb: ab, gueltigBis: null, versatz: versatz[g] };
    ids.add(z.id); liste.push(z);
    stand = mitZuordnungen(stand, pid, liste);
    aenderungen.push({ pid, liste });
  }
  const f = entwurfPruefen(m, stand, heute);
  return f ? { fehler: `${f.text} Es wurde nichts geändert.` } : { aenderungen, zahl: aenderungen.length };
}

/** Darf die Rolle Schichtmodelle schreiben? Wie der Server (rechte.mjs): (org.edit oder pattern.edit) und staff.edit. */
export const darfKontiUebernehmen = (darf) => typeof darf === "function" && (darf("org.edit") || darf("pattern.edit")) && darf("staff.edit");

/**
 * K2 c: Hinweistext zu den Parametern, für die der Betrieb keinen eigenen Wert gespeichert hat — die vorläufige Vorgabe
 * der Registry darf nicht unbemerkt gelten. Leer, wenn beide Werte vom Betrieb stammen.
 * @param {any} m Betrieb
 * @param {Record<string, any>} p wirksame Werte (modulParameter)
 */
export function vorlaeufigeVorgaben(m, p) {
  const e = m && m.einstellungen && m.einstellungen.branchenmodule && m.einstellungen.branchenmodule.kontimodelle;
  const eigene = (e && e.parameter) || {};
  const offen = [["sollWochenstunden", "Stunden je Woche"], ["stundenJeFreischicht", "Stunden je Freischicht"]]
    .filter(([k]) => eigene[k] !== p[k]).map(([k, einheit]) => `${String(p[k]).replace(".", ",")} ${einheit}`);
  return offen.length ? `Vorläufige Vorgabe, nicht vom Betrieb eingetragen: ${offen.join(" und ")}. Das ist keine allgemeingültige Vorgabe; `
    + "Jahresarbeitszeit und Freischichtvorschlag stehen unter diesem Vorbehalt. Maßgeblich ist das geltende Arbeitszeit- oder Tarifmodell." : "";
}

/**
 * FB3-09: Echter 12-Monats-Ausgleichszeitraum ab `stichtag` (Schaltjahr, Monatsgrenzen,
 * Jahreswechsel, Sommer-/Winterzeit exakt je Übergang; ohne Tarifwerte zu erfinden).
 * @param {{ tage: string[], gruppen: number, versatzTage: number, vollkonti?: boolean, dienste?: string[] } | null} modell
 * @param {Record<string, { start: string, ende: string }>} dienstarten
 * @param {{ sollWochenstunden?: number, stundenJeFreischicht?: number }} p
 * @param {string | undefined} stichtag
 * @returns {string | null}
 */
export function kontiAusgleichsHinweis(modell, dienstarten, p, stichtag) {
  if (!modell || !Array.isArray(modell.tage) || !modell.tage.length || typeof stichtag !== "string" || !stichtag) return null;
  const r = jahresabgleich({ wochenstunden: 0 }, p && p.sollWochenstunden, p && p.stundenJeFreischicht,
    { stichtag, monate: 12, modell, dienstzeiten: dienstarten });
  if (r.offen) return r.text;
  const fmt = (x) => String(x).replace(".", ",");
  const vz = (x) => (x > 0 ? `+${fmt(x)}` : fmt(x));
  return `Ausgleichszeitraum ${r.von} bis ${r.bis} (${r.tageImJahr} Tage inkl. Zeitumstellung, DST-Versatz ${vz(r.dstVersatzStunden || 0)} h) `
    + `gegenüber ${fmt(p.sollWochenstunden)} Wochenstunden: ${vz(r.differenzJahr)} Stunden. `
    + `Freischichten zum Ausgleich (Vorschlag, nicht eingetragen): ${r.freischichtenVorschlag}.`;
}

/**
 * Die Oberfläche am Ort „betrieb“: Assistent, bei Recht und wirkendem Modul mit „Übernehmen“.
 * @param {{ k: any, dienstarten: Record<string, { start: string, ende: string }>, pflegeAn?: boolean, liste?: readonly any[] }} props
 *   liste: die Registry (nur Prüfungen übergeben eine Kopie im Prüfmodus)
 */
export function KontiErgaenzung({ k, dienstarten, pflegeAn = schichtmodellPflegeAn(), liste = BRANCHENMODULE }) {
  const [vorlage, setVorlage] = useState(/** @type {any} */ (null));
  const [name, setName] = useState("");
  const [meldung, setMeldung] = useState(/** @type {null | { art: string, text: string, versatz?: number[] }} */ (null));
  const [angelegt, setAngelegt] = useState(/** @type {null | { id: string, gruppen: number, versatzTage: number }} */ (null));
  const p = modulParameter(k.m, "kontimodelle", liste);
  const kann = modulAktiv(k.m, "kontimodelle", liste) && darfKontiUebernehmen(k.darf) && pflegeAn === true
    && !!k.akt && typeof k.akt.setzeSchichtmodelle === "function";
  const vorbehalt = vorlaeufigeVorgaben(k.m, p);
  const rechner = h(KontiAssistent, { dienstarten, sollWochenstunden: p.sollWochenstunden, stundenJeFreischicht: p.stundenJeFreischicht,
    stichtag: k && k.heute,
    onUebernehmen: kann ? (x) => { setVorlage(x); setName(kontiName(x)); setMeldung(null); } : undefined });
  const ausgleichHinweis = vorlage ? kontiAusgleichsHinweis(vorlage, dienstarten, p, k && k.heute) : null;
  const assistent = vorbehalt ? h("div", { style: { display: "grid", gap: 8 } },
    h("p", { role: "note", style: { margin: 0, fontWeight: 600 } }, vorbehalt), rechner) : rechner;
  if (!kann) return assistent;
  const speichern = () => {
    const r = kontiAlsSchichtmodell(k.m, vorlage, name, k.heute);
    if ("fehler" in r) { setMeldung({ art: "fehler", text: r.fehler }); return; }
    k.akt.setzeSchichtmodelle(r.liste, `Schichtmodell „${r.neu.name}“ aus dem Kontischicht-Assistenten angelegt`);
    /* Review #726: keine Erfolgsmeldung vor der Serverantwort. Gespeichert wird über den gewöhnlichen Speicherweg (src/speicher.js);
       eine Absage zeigt dort „Nicht gespeichert“ mit dem Text des Servers (Lage „schichtmodell“). */
    setMeldung({ art: "ok", text: `Schichtmodell „${r.neu.name}“ wird gespeichert. Ob der Server es übernommen hat, zeigt die Speicheranzeige; eine Absage erscheint dort als „Nicht gespeichert“. Das Modell gilt für niemanden, bis du Personen in „Schichtmodelle“ zuordnest (frühestens ab morgen).`,
      versatz: gruppenVersatz(vorlage) });
    setAngelegt({ id: r.neu.id, gruppen: vorlage.gruppen, versatzTage: vorlage.versatzTage });
    setVorlage(null);
  };
  return h("div", { style: { display: "grid", gap: 12 } },
    assistent,
    vorlage && h("div", { style: RAHMEN, "data-testid": "konti-uebernehmen" },
      h("p", { style: { margin: 0 } }, "Neues Schichtmodell aus der Folge einer Gruppe. Bestehende Modelle, Zuordnungen und Pläne bleiben unverändert."),
      ausgleichHinweis && h("p", { role: "note", style: { margin: 0 } }, ausgleichHinweis),
      h("label", { style: { display: "grid", gap: 4 } }, "Name des Schichtmodells",
        h("input", { value: name, maxLength: SCHICHTMODELL_GRENZEN.nameLaenge, onChange: (e) => { setName(e.target.value); setMeldung(null); },
          style: { width: "100%", boxSizing: "border-box" } })),
      h("div", { style: { display: "flex", gap: 8, flexWrap: "wrap" } },
        h("button", { type: "button", onClick: speichern }, "Schichtmodell anlegen"),
        h("button", { type: "button", onClick: () => { setVorlage(null); setMeldung(null); } }, "Abbrechen"))),
    meldung && h("div", { role: meldung.art === "fehler" ? "alert" : "status", style: RAHMEN },
      h("p", { style: { margin: 0 } }, meldung.text),
      meldung.versatz && meldung.versatz.length > 0 && h("ul", { style: { margin: 0, paddingLeft: 18 } },
        meldung.versatz.map((v, g) => h("li", { key: g }, `Gruppe ${g + 1}: Versatz ${v} (Zyklustag ${v + 1}) bei gemeinsamem Beginn`)))),
    angelegt && h(KontiGruppenZuordnung, { k, angelegt, onFertig: (text) => { setAngelegt(null); setMeldung({ art: "ok", text }); } }));
}

/**
 * Zweiter Schritt nach „Schichtmodell anlegen“: die Gruppen den Personen zuordnen (Versatz je Gruppe, gültig ab einem Tag
 * frühestens morgen). Schreibt über den gewöhnlichen Zuordnungsweg (akt.setzeSchichtmodellZuordnungen); der Server bleibt maßgeblich.
 * @param {{ k: any, angelegt: { id: string, gruppen: number, versatzTage: number }, onFertig: (text: string) => void }} props
 */
export function KontiGruppenZuordnung({ k, angelegt, onFertig }) {
  const m = k.m;
  const morgen = plusTage(k.heute, 1);
  const [ab, setAb] = useState(morgen);
  const [wahl, setWahl] = useState(/** @type {string[][]} */ (Array.from({ length: angelegt.gruppen }, () => [])));
  const [fehler, setFehler] = useState(/** @type {string | null} */ (null));
  const personen = (m.personen || []).filter((p) => p && p.id);
  const schalten = (g, pid) => { setFehler(null); setWahl(wahl.map((l, i) => (i !== g ? l.filter((x) => x !== pid) : l.includes(pid) ? l.filter((x) => x !== pid) : [...l, pid]))); };
  const versatz = gruppenVersatz({ tage: (modelleVon(m).find((x) => x.id === angelegt.id) || { tage: [] }).tage, gruppen: angelegt.gruppen, versatzTage: angelegt.versatzTage });
  const zuordnen = () => {
    const r = kontiGruppenZuordnen(m, angelegt, angelegt, wahl, ab, k.heute);
    if ("fehler" in r) { setFehler(r.fehler); return; }
    for (const a of r.aenderungen) k.akt.setzeSchichtmodellZuordnungen(a.pid, a.liste, `Kontischicht-Gruppe zugeordnet (${personName(personen.find((p) => p.id === a.pid))})`);
    onFertig(`${r.zahl} Zuordnung${r.zahl === 1 ? "" : "en"} ab ${ab} wird gespeichert. Ob der Server sie übernommen hat, zeigt die Speicheranzeige.`);
  };
  return h("div", { style: RAHMEN, "data-testid": "konti-gruppen" },
    h("p", { style: { margin: 0, fontWeight: 600 } }, "Gruppen zuordnen"),
    h("p", { style: { margin: 0 } }, "Wähle je Gruppe die Personen. Jede Gruppe startet mit ihrem Versatz im Zyklus; vorher gilt weiter das bisherige Modell. Nichts gilt rückwirkend."),
    h("label", { style: { display: "grid", gap: 4 } }, "Gilt ab (frühestens morgen)",
      h("input", { type: "date", value: ab, min: morgen, onChange: (e) => { setAb(e.target.value); setFehler(null); } })),
    wahl.map((l, g) => h("fieldset", { key: g, style: { margin: 0, minWidth: 0, display: "grid", gap: 4 } },
      h("legend", null, `Gruppe ${g + 1} (Versatz ${versatz[g] === undefined ? "?" : versatz[g]})`),
      personen.map((p) => h("label", { key: p.id, style: { display: "flex", gap: 6, alignItems: "center", minHeight: 44 } },
        h("input", { type: "checkbox", checked: l.includes(p.id), onChange: () => schalten(g, p.id) }), personName(p))))),
    fehler && h("p", { role: "alert", style: { margin: 0 } }, fehler),
    h("div", { style: { display: "flex", gap: 8, flexWrap: "wrap" } },
      h("button", { type: "button", onClick: zuordnen }, "Gruppen zuordnen"),
      h("button", { type: "button", onClick: () => onFertig("Die Zuordnung der Gruppen bleibt offen; du kannst sie jederzeit in „Schichtmodelle“ vornehmen.") }, "Später in „Schichtmodelle“")));
}
