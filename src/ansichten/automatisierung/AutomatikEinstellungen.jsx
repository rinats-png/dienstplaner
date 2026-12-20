/* Crystal 1.5 — AutomatikEinstellungen (P0-A § 4.3, P0-C § 6.6)
   Gebündelter Opt-in-Bereich in verwaltung -> einstellungen.
   Nur org.edit darf ändern; Planung liest; andere Rollen erhalten null. */
import { useState } from "react";
import { CrystalKarte, CrystalHinweisKompakt } from "../../crystal15/CrystalFormen.jsx";
import { Seg, Schalter, Pill } from "../../ui/bausteine.jsx";
import { darf } from "../../lib/berechtigung.js";
import "../../crystal15/automatisierung-ui.css";

const MODI = [
  { id: "deaktiviert", label: "Deaktiviert" },
  { id: "manuell", label: "Manuell" },
  { id: "automatisch", label: "Automatisch" },
];

export function AutomatikEinstellungen({ sitz, akt }) {
  const m = sitz && sitz.mandant;
  const darfBearbeiten = darf(sitz, "org.edit");
  const darfLesen = darfBearbeiten || (sitz && sitz.person && sitz.person.rolle === "planer");
  const gespeichert = (m && m.einstellungen && m.einstellungen.automatisierung) || {};
  const [modus, setModus] = useState(gespeichert.modus || "deaktiviert");
  const [notfallParallel, setNotfallParallel] = useState(!!gespeichert.notfallParallel);
  const [hinweis, setHinweis] = useState("");

  if (!m || !darfLesen) return null;

  const speichern = (teil) => {
    if (!darfBearbeiten) return;
    const neu = { modus, notfallParallel, ...teil };
    if (akt && typeof akt.setzeAutomatisierung === "function") {
      akt.setzeAutomatisierung(neu);
      setHinweis("Änderung an den Server übergeben.");
    } else {
      setHinweis("Vorgemerkt (wird erst nach Server-Freigabe der Automatisierung wirksam).");
    }
  };

  return (
    <CrystalKarte className="p0-karte" aria-label="Automatisierungseinstellungen">
      <div className="p0-kopf">
        <div className="p0-titelgruppe">
          <h2 className="p0-titel">Automatisierung (Opt-in)</h2>
          <p className="p0-unter">
            Steuert autonome Dienstplanung und Ausfall-Nachbesetzung. Bestehende Betriebe bleiben bis zur ausdrücklichen Freigabe deaktiviert.
          </p>
        </div>
        <Pill tone={modus === "automatisch" ? "accent" : modus === "manuell" ? "warn" : "neutral"} size="sm">
          {modus === "automatisch" ? "Automatisch" : modus === "manuell" ? "Manuell" : "Deaktiviert"}
        </Pill>
      </div>

      <div className="p0-einlass">
        <div style={{ fontSize: 13.5, fontWeight: 600, marginBottom: 8 }}>Planungsmodus</div>
        <Seg
          value={modus}
          options={MODI}
          onChange={(v) => {
            if (!darfBearbeiten) return;
            setModus(v);
            speichern({ modus: v });
          }}
        />
        {!darfBearbeiten && (
          <p className="p0-hinweis" style={{ marginTop: 8 }}>Nur die Leitung darf diesen Modus ändern.</p>
        )}
      </div>

      <div className="p0-zeile">
        <div className="p0-zeile-text">
          <b>Notfall-Parallelausschreibung</b>
          <small>
            Sendet bei dringenden Lücken zeitgleich mehrere Anfragen. Ohne diesen Schalter wird strikt nacheinander angefragt.
          </small>
        </div>
        <Schalter
          an={notfallParallel}
          label="Notfall-Parallelausschreibung erlauben"
          onChange={() => {
            if (!darfBearbeiten) return;
            const naechst = !notfallParallel;
            setNotfallParallel(naechst);
            speichern({ notfallParallel: naechst });
          }}
        />
      </div>

      <CrystalHinweisKompakt titel="Schutz veröffentlichter Pläne & Datenschutz" detailsLabel="Mehr erfahren">
        Automatische Läufe erzeugen ausschließlich Entwürfe und verändern keine veröffentlichten Pläne oder manuellen Fixierungen.
        Anfragen an Beschäftigte enthalten weder Namen noch Grund einer ausgefallenen Person.
      </CrystalHinweisKompakt>

      {hinweis && (
        <p className="p0-hinweis" role="status" aria-live="polite">{hinweis}</p>
      )}
    </CrystalKarte>
  );
}
