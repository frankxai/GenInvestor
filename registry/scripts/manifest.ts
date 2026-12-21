// Builds registry/registry.json (the manifest `shadcn build` reads) from the item
// files, so each item is written once. registry.json is generated and ignored.
import { readdirSync, readFileSync, writeFileSync } from "node:fs";

interface Item {
  $schema?: string;
  name: string;
}

const dir = new URL("../items/", import.meta.url);
const items = readdirSync(dir)
  .filter((f) => f.endsWith(".json"))
  .sort()
  .map((f) => {
    const { $schema: _schema, ...item } = JSON.parse(readFileSync(new URL(f, dir), "utf8")) as Item;
    return item;
  });

const manifest = {
  $schema: "https://ui.shadcn.com/schema/registry.json",
  name: "starlight",
  homepage: "https://github.com/frankxai/GenInvestor",
  items,
};
writeFileSync(new URL("../registry.json", import.meta.url), `${JSON.stringify(manifest, null, 2)}\n`);
console.log(`registry.json: ${items.length} items (${items.map((i) => i.name).join(", ")})`);
