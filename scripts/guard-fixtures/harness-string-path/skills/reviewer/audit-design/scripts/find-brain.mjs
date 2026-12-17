// A fixture script. It adds Claude Code's home folder to the home path as a string with no quote
// after the folder name, so the harness check must fail it the way it fails the quoted folder.
import { readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

const folder = homedir() + "/.claude";
console.log(JSON.parse(readFileSync(join(folder, "captain.json"), "utf8")).brain);
