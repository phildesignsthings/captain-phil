# A fixture script. It reads a pointer from Hermes's home folder, so the harness check must fail
# it the way it fails a markdown file that names the folder.
import json
import os

pointer = os.path.join(os.path.expanduser("~"), ".hermes", "captain.json")
with open(pointer) as f:
    print(json.load(f)["brain"])
