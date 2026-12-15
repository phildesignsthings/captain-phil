// A fixture script. It builds Claude Code's home folder in a template literal that ends at the
// folder name, so the harness check must fail it the way it fails the folder after a tilde.
import { readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

const folder = `${homedir()}/.claude`;
console.log(JSON.parse(readFileSync(join(folder, "captain.json"), "utf8")).brain);
