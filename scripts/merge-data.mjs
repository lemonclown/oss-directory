// Joins data/tools.final.part*.json into data/tools.final.json (run automatically by npm run build)
import fs from "node:fs"; import path from "node:path"; import { fileURLToPath } from "node:url";
const d = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "data");
const parts = fs.readdirSync(d).filter((f) => /^tools\.final\.part\d+\.json$/.test(f)).sort();
fs.writeFileSync(path.join(d, "tools.final.json"), JSON.stringify(parts.flatMap((f) => JSON.parse(fs.readFileSync(path.join(d, f), "utf8")))));
console.log("merged", parts.length, "parts");
