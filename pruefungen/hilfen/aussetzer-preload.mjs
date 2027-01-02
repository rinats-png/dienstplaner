/* Nachgestellter Aussetzer für Prüfungen mit echtem Serverprozess (node --import): Die ersten PRUEF_AUSSETZER_MAL
   Umbenennungen auf ein Ziel, das PRUEF_AUSSETZER_ZIEL enthält, scheitern (atomarer Schreibvorgang der Ablage). */
import fs from "node:fs/promises";
import { syncBuiltinESMExports } from "node:module";

const ziel = process.env.PRUEF_AUSSETZER_ZIEL;
let rest = Number(process.env.PRUEF_AUSSETZER_MAL || 0);
if (ziel && rest > 0) {
  const echt = fs.rename;
  fs.rename = async (von, nach) => {
    if (rest > 0 && String(nach).includes(ziel)) {
      rest--;
      throw Object.assign(new Error("Aussetzer (nachgestellt)"), { code: "EIO" });
    }
    return echt(von, nach);
  };
  syncBuiltinESMExports();
}
