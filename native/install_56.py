#!/usr/bin/env python3
"""Register the Media Collector 6.1 host without replacing the shared host."""
import argparse
import json
import pathlib
import re
import tempfile

HOST = "com.media_collector.processor56"

def replace_file(target, content, mode):
    with tempfile.NamedTemporaryFile(dir=target.parent, delete=False) as temp:
        path = pathlib.Path(temp.name)
        try:
            temp.write(content)
            temp.flush()
            path.chmod(mode)
            path.replace(target)
        finally:
            path.unlink(missing_ok=True)

def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--extension-id", required=True)
    parser.add_argument("--browser", required=True, choices=["brave", "chrome", "comet"])
    args = parser.parse_args()
    if not re.fullmatch(r"[a-p]{32}", args.extension_id):
        parser.error("O ID da extensão deve conter 32 letras entre a e p.")
    folder = pathlib.Path.home() / "Library/Application Support/Google/Chrome/NativeMessagingHosts"
    folder.mkdir(parents=True, exist_ok=True)
    source = pathlib.Path(__file__).resolve().with_name("host_56.py")
    target_host = folder / "media_collector_host_56.py"
    target_manifest = folder / (HOST + ".json")
    origin = f"chrome-extension://{args.extension_id}/"
    origins = {origin}
    if target_manifest.exists():
        old = json.loads(target_manifest.read_text(encoding="utf-8"))
        origins.update(v for v in old.get("allowed_origins", []) if isinstance(v, str) and re.fullmatch(r"chrome-extension://[a-p]{32}/", v))
    replace_file(target_host, source.read_bytes(), 0o700)
    manifest = {"name": HOST, "description": "Processador local do Media Collector 6.1", "path": str(target_host), "type": "stdio", "allowed_origins": sorted(origins)}
    replace_file(target_manifest, (json.dumps(manifest, indent=2) + "\n").encode("utf-8"), 0o600)
    print("Registro:", target_manifest)

if __name__ == "__main__":
    main()
