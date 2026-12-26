"""Packt das Plugin und trägt die Version in manifest.json ein."""
import datetime, hashlib, json, os, pathlib, sys, zipfile

version, repo = sys.argv[1], os.environ["GITHUB_REPOSITORY"]
changelog = pathlib.Path("CHANGELOG.md").read_text("utf-8").split("\n## ")[1].split("\n", 1)[1].strip()
info = {
    "guid": "b7a4f0de-2c51-4d0e-8f3a-6e19c5d27b48",
    "name": "Hörspiele",
    "overview": "Hörspiele weiterhören, richtig sortieren und bequemer abspielen",
    "description": "Merkt sich Folge, Stück und Stelle, sortiert Folgen nach Nummer, spielt die nächste Folge ab und ergänzt den Player um Einschlaf-Timer, Tempo und 30-Sekunden-Sprünge.",
    "owner": repo.split("/")[0],
    "category": "Music",
}
target = "12.4.0.0"
now = datetime.datetime.now(datetime.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
meta = {**info, "version": version, "targetAbi": target, "changelog": changelog, "timestamp": now, "status": "Active", "autoUpdate": True, "assemblies": []}

out = pathlib.Path(os.environ.get("AUSGABE", "."))
(out / "dist").mkdir(parents=True, exist_ok=True)
name = f"hoerspiele_{version}.zip"
package = out / "dist" / name
with zipfile.ZipFile(package, "w", zipfile.ZIP_DEFLATED) as z:
    z.write("Jellyfin.Plugin.Hoerspiele/bin/Release/net10.0/Jellyfin.Plugin.Hoerspiele.dll", "Jellyfin.Plugin.Hoerspiele.dll")
    z.writestr("meta.json", json.dumps(meta, ensure_ascii=False, indent=2))

path = pathlib.Path("manifest.json")
old = json.loads(path.read_text("utf-8"))[0]["versions"] if path.exists() else []
entry = {
    "version": version, "changelog": changelog, "targetAbi": target,
    "sourceUrl": f"https://github.com/{repo}/releases/download/v{version}/{name}",
    "checksum": hashlib.md5(package.read_bytes()).hexdigest(), "timestamp": now,
}
(out / "manifest.json").write_text(json.dumps([{**info, "versions": [entry] + [v for v in old if v["version"] != version]}], ensure_ascii=False, indent=2) + "\n", "utf-8")
