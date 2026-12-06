import { isIOS } from "@/lib/install";
import { canShareFiles, exportWays } from "./rollExport";

let ways = null;
/** How roll photos leave on this device (exportWays in rollExport.js), worked out once. */
export const rollExportWays = () => (ways ||= exportWays({ ios: isIOS(), canShare: canShareFiles() }));
