/* S1: Wer einen beendeten Zugang neu vergeben kann, je Rolle und Zugangsart. Spiegelt den Server: Eingeladen werden nur
   Rollen unterhalb der eigenen (server/lib/rollenvergabe.mjs); den Zugang einer Leitung und eine Konto-Zuordnung erteilt
   nur der Betreiber außerhalb der Anwendung neu (server/lib/betreiber-wiedererteilung.mjs), mit Zustimmung über einen
   vorher hinterlegten Kontaktweg. */
export const NEU_VERGEBEN_LEITUNG = "Den Zugang einer Leitung kann in der Anwendung niemand neu vergeben. "
  + "Der Betreiber erteilt ihn nur, wenn sich die Zustimmung über einen vorher hinterlegten Kontaktweg einholen lässt.";

export const neuVergebenText = (rolle) => rolle === "leitung" ? NEU_VERGEBEN_LEITUNG
  : "Neu vergeben kann die Leitung einen Zugangscode unter Personal, „Zugang einladen“. "
    + "Eine Zuordnung über ein E-Mail-Konto lässt sich in der Anwendung nicht erneuern (nur über den Betreiber).";
