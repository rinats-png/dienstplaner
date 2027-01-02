/* ==========================================================================
   TAGESGRENZE DES ÖFFENTLICHEN SELBSTSTARTS (SELBSTSTART-1, Option B)

   Höchstzahl öffentlicher Selbststarts (POST /starten) je UTC-Tag insgesamt. Der Wert 50 ist ein Platzhalter bis zur
   Betreiberentscheidung SELBSTSTART-R3. Er steht im Code, nicht in der Umgebung: kein neuer Umgebungsname vor der
   Freigabe (deploy/ und die Vorlagen bleiben unberührt); eine Änderung kommt mit der Entscheidung per Commit.
   Eigenes Modul ohne Abhängigkeiten, damit der Vorlauf der Prüfungen es laden kann, ohne Ablage oder Umgebung zu berühren.
   ========================================================================== */
export const SELBSTSTART_JE_TAG = 50;

let wirksam = SELBSTSTART_JE_TAG;
/** Die geltende Tagesgrenze. */
export const selbststartJeTag = () => wirksam;
/** NUR FÜR PRÜFUNGEN (wirft außerhalb von vitest): Tagesgrenze im laufenden Prozess setzen; ohne Wert die Vorgabe. */
export function selbststartGrenzeFuerPruefungen(n = SELBSTSTART_JE_TAG) {
  if (!process.env.VITEST) throw new Error("selbststartGrenzeFuerPruefungen: nur unter vitest");
  wirksam = n;
}
