// A fixture script. It adds Hermes's home folder to the home path as a string that starts with a
// slash, so the harness check must fail it the way it fails the quoted folder.
import { readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

const folder = homedir() + "/.hermes";
console.log(JSON.parse(readFileSync(join(folder, "captain.json"), "utf8")).brain);
