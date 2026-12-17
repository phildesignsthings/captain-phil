// A fixture script. It reads a pointer from Claude Code's home folder, so the harness check must
// fail it the way it fails a markdown file that names the folder.
import { readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

const pointer = join(homedir(), ".claude", "captain.json");
console.log(JSON.parse(readFileSync(pointer, "utf8")).brain);
