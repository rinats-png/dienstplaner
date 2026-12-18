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
import { schichtmodellPflegeAn } from "../lib/schichtmodell-schalter.js";
import { SCHICHTMODELL_GRENZEN, neueKennung, entwurfPruefen, mitModellen, modelleVon } from "../lib/schichtmodelle-pflege.js";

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
 * Die Oberfläche am Ort „betrieb“: Assistent, bei Recht und wirkendem Modul mit „Übernehmen“.
 * @param {{ k: any, dienstarten: Record<string, { start: string, ende: string }>, pflegeAn?: boolean, liste?: readonly any[] }} props
 *   liste: die Registry (nur Prüfungen übergeben eine Kopie im Prüfmodus)
 */
export function KontiErgaenzung({ k, dienstarten, pflegeAn = schichtmodellPflegeAn(), liste = BRANCHENMODULE }) {
  const [vorlage, setVorlage] = useState(/** @type {any} */ (null));
  const [name, setName] = useState("");
  const [meldung, setMeldung] = useState(/** @type {null | { art: string, text: string, versatz?: number[] }} */ (null));
  const p = modulParameter(k.m, "kontimodelle", liste);
  const kann = modulAktiv(k.m, "kontimodelle", liste) && darfKontiUebernehmen(k.darf) && pflegeAn === true
    && !!k.akt && typeof k.akt.setzeSchichtmodelle === "function";
  const vorbehalt = vorlaeufigeVorgaben(k.m, p);
  const rechner = h(KontiAssistent, { dienstarten, sollWochenstunden: p.sollWochenstunden, stundenJeFreischicht: p.stundenJeFreischicht,
    onUebernehmen: kann ? (x) => { setVorlage(x); setName(kontiName(x)); setMeldung(null); } : undefined });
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
    setVorlage(null);
  };
  return h("div", { style: { display: "grid", gap: 12 } },
    assistent,
    vorlage && h("div", { style: RAHMEN, "data-testid": "konti-uebernehmen" },
      h("p", { style: { margin: 0 } }, "Neues Schichtmodell aus der Folge einer Gruppe. Bestehende Modelle, Zuordnungen und Pläne bleiben unverändert."),
      h("label", { style: { display: "grid", gap: 4 } }, "Name des Schichtmodells",
        h("input", { value: name, maxLength: SCHICHTMODELL_GRENZEN.nameLaenge, onChange: (e) => { setName(e.target.value); setMeldung(null); },
          style: { width: "100%", boxSizing: "border-box" } })),
      h("div", { style: { display: "flex", gap: 8, flexWrap: "wrap" } },
        h("button", { type: "button", onClick: speichern }, "Schichtmodell anlegen"),
        h("button", { type: "button", onClick: () => { setVorlage(null); setMeldung(null); } }, "Abbrechen"))),
    meldung && h("div", { role: meldung.art === "fehler" ? "alert" : "status", style: RAHMEN },
      h("p", { style: { margin: 0 } }, meldung.text),
      meldung.versatz && meldung.versatz.length > 0 && h("ul", { style: { margin: 0, paddingLeft: 18 } },
        meldung.versatz.map((v, g) => h("li", { key: g }, `Gruppe ${g + 1}: Versatz ${v} (Zyklustag ${v + 1}) bei gemeinsamem Beginn`)))));
}
