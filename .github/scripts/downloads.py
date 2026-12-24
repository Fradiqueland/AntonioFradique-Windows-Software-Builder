"""Maintain fixed ZIP links without moving any version tag or promoting a pre-release."""
import base64
import hashlib
import json
import os
from pathlib import Path
import re
import shutil
import subprocess
import tempfile
import zipfile

REPO = "Fradiqueland/AntonioFradique-Windows-Software-Builder"
BASE = "repos/" + REPO
CHANNEL = "downloads"
PREFIX = "Windows-Mac-Software-Builder-"
MANUAL = Path("Windows-Mac-Software-Builder/docs/" + PREFIX + "User-Manual-10-Languages.pdf")
TARGETS = {"Windows": ("windows-x64-setup.exe", "Windows-x64.zip", b"MZ"),
           "macOS": ("mac-universal.pkg", "Mac-Universal.zip", b"xar!")}
VERSION = re.compile(r"v(\d+)\.(\d+)\.(\d+)")
MARKER = "<!-- builder-downloads-v1 "


def require(ok, message):
    if not ok:
        raise ValueError(message)


def gh(*args, output=subprocess.PIPE):
    return subprocess.run(["gh", *args], stdout=output, check=True, timeout=600).stdout


def api(endpoint, *args):
    raw = gh("api", BASE + endpoint, *args)
    return json.loads(raw) if raw else None


def releases():
    return [r for page in api("/releases?per_page=100", "--paginate", "--slurp") for r in page]


def latest(items):
    return max((r for r in items if not r["draft"] and VERSION.fullmatch(r["tag_name"])),
               key=lambda r: tuple(map(int, VERSION.fullmatch(r["tag_name"]).groups())))


def sha(file):
    with file.open("rb") as stream:
        return hashlib.file_digest(stream, "sha256").hexdigest()


def asset_ok(asset, file):
    return (asset["state"] == "uploaded" and asset["size"] == file.stat().st_size
            and asset["digest"] == "sha256:" + sha(file))


def archive(file, name, magic):
    with file.open("rb") as stream:
        require(stream.read(len(magic)) == magic, "Unexpected file format: " + file.name)
    output = Path(name)
    info = zipfile.ZipInfo(file.name, (2020, 1, 1, 0, 0, 0))
    info.external_attr = 0o100644 << 16
    info.file_size = file.stat().st_size
    with zipfile.ZipFile(output, "x") as z, file.open("rb") as src, z.open(info, "w") as dst:
        shutil.copyfileobj(src, dst, 1024 * 1024)
    with zipfile.ZipFile(output) as z:
        require(z.namelist() == [file.name], "Unexpected ZIP entries")
        with z.open(file.name) as src:
            require(hashlib.file_digest(src, "sha256").hexdigest() == sha(file), "ZIP mismatch")
    return output


def download(assets, name):
    item = assets[name]
    file = Path(name)
    with file.open("xb") as out:
        gh("api", BASE + "/releases/assets/" + str(item["id"]), "-H",
           "Accept: application/octet-stream", output=out)
    require(asset_ok(item, file), "GitHub digest mismatch: " + name)
    return file


def release_manual(commit):
    # Keep arbitrary PDF bytes out of gh's text output transformations.
    # The Contents API omits data for larger files. In that case read the
    # Git blob by its object ID, still pinned to the tested release commit.
    item = api("/contents/" + MANUAL.as_posix() + "?ref=" + commit)
    require(item["type"] == "file" and re.fullmatch(r"[a-f0-9]{40}", item["sha"]),
            "Unexpected tutorial entry")
    blob = item if item.get("encoding") == "base64" else api("/git/blobs/" + item["sha"])
    require(blob["encoding"] == "base64", "Missing PDF data")
    data = base64.b64decode("".join(blob["content"].split()), validate=True)
    header = b"blob %d\0" % len(data)
    require(data.startswith(b"%PDF-") and len(data) == item["size"] and
            hashlib.sha1(header + data).hexdigest() == item["sha"], "Tutorial download mismatch")
    file = Path.cwd() / MANUAL.name
    with file.open("xb") as out:
        out.write(data)
    return file


def verify_proof(proof, platform, version, commit, asset):
    require(proof["repository"] == REPO and proof["platform"] == platform
            and proof["sourceSha"] == commit and proof["version"] == version,
            "Unexpected native build proof")
    entries = [f for f in proof["files"] if f["name"] == asset["name"]]
    require(len(entries) == 1 and entries[0]["size"] == asset["size"]
            and "sha256:" + entries[0]["sha256"] == asset["digest"],
            "Installer differs from the native test output")


def files_for(source, commit, manual):
    version = source["tag_name"][1:]
    assets = {a["name"]: a for a in source["assets"]}
    files, builds = [], set()
    for platform, (suffix, name, magic) in TARGETS.items():
        installer = PREFIX + version + "-" + suffix
        proof = json.loads(download(assets, platform + "-build-proof.json").read_bytes())
        verify_proof(proof, platform, version, commit, assets[installer])
        builds.add((proof["runId"], proof["runAttempt"], proof["testedSourceSha"]))
        files.append(archive(download(assets, installer), name, magic))
    require(len(builds) == 1, "The installers came from different builds")
    files.append(archive(manual, "Tutorial.zip", b"%PDF-"))
    sums = Path("SHA256SUMS.txt")
    sums.write_text("".join(sha(f) + "  " + f.name + "\n" for f in files), encoding="utf-8")
    return files + [sums]


def asset_path(item):
    return "/releases/assets/" + str(item["id"])


def rename(item, name):
    api(asset_path(item), "-X", "PATCH", "-f", "name=" + name)


def publish(channel, files, title, notes):
    endpoint = "/releases/" + str(channel["id"])
    current = {a["name"]: a for a in api(endpoint + "/assets?per_page=100")}
    # Upload and verify all new bytes before touching a live URL. Keep old files
    # available for rollback until all replacements and their checksums match.
    changed = [f for f in files if f.name not in current or not asset_ok(current[f.name], f)]
    stamp = os.environ["GITHUB_RUN_ID"] + "-" + os.environ["GITHUB_RUN_ATTEMPT"] + "-"
    stage = {}
    for file in changed:
        tmp = Path("pending-" + stamp + file.name)
        shutil.copyfile(file, tmp)
        stage[file.name] = tmp.name
    if stage:
        gh("release", "upload", CHANNEL, *stage.values(), "--repo", REPO)
    uploaded = {a["name"]: a for a in api(endpoint + "/assets?per_page=100")}
    for file in changed:
        require(asset_ok(uploaded[stage[file.name]], file), "Staging verification failed")
    undo, previous = [], []
    try:
        for file in changed:
            name = file.name
            if name in current:
                rename(current[name], "previous-" + stamp + name)
                previous.append(current[name])
                undo.append((current[name], name))
            new = uploaded[stage[name]]
            rename(new, name)
            undo.append((new, stage[name]))
        live = {a["name"]: a for a in api(endpoint + "/assets?per_page=100")}
        for file in files:
            require(asset_ok(live[file.name], file), "Published ZIP mismatch")
        api(endpoint, "-X", "PATCH", "-f", "name=" + title, "-f", "body=" + notes,
            "-F", "draft=false", "-F", "prerelease=true", "-f", "make_latest=false")
    except Exception:
        for item, name in reversed(undo):
            rename(item, name)
        raise
    for old in previous:
        api(asset_path(old), "-X", "DELETE")


def main():
    items = releases()
    source = latest(items)
    version = source["tag_name"]
    commit = api("/git/ref/tags/" + version)["object"]["sha"]
    channel = next((r for r in items if r["tag_name"] == CHANNEL), None)
    # Use the manual at the release commit for a version ahead of main.
    # After merge, main may carry a newer standalone tutorial revision.
    package = json.loads((MANUAL.parents[1] / "package.json").read_bytes())
    manual = MANUAL.resolve()
    if tuple(map(int, package["version"].split("."))) < tuple(map(int, version[1:].split("."))):
        manual = release_manual(commit)
    signature = MARKER + version + " " + commit + " " + sha(manual) + " -->"
    names = {x[1] for x in TARGETS.values()} | {"Tutorial.zip", "SHA256SUMS.txt"}
    if channel:
        body = channel["body"] or ""
        require(body.startswith(MARKER) and channel["prerelease"], "Unmanaged downloads release")
        old_version = body.split()[2]
        require(VERSION.fullmatch(old_version) and latest([source, dict(tag_name=old_version, draft=False)]) == source,
                "Refusing to downgrade the downloads")
        if (not channel["draft"] and body.startswith(signature) and
                names <= {a["name"] for a in channel["assets"] if a["state"] == "uploaded"}):
            print("Already published", version)
            return
    title = "Windows & Mac Software Builder · ZIP downloads · " + version
    base = "https://github.com/" + REPO + "/releases/"
    notes = signature + "\n\n" + "These links follow the newest verified build, including pre-releases. " + (
        "[View the original " + version + " release](" + base + "tag/" + version + ").\n\n")
    for name in ("Windows-x64.zip", "Mac-Universal.zip", "Tutorial.zip", "SHA256SUMS.txt"):
        notes += "- [" + name + "](" + base + "download/downloads/" + name + ")\n"
    notes += "\nExtract the ZIP before opening the installer or PDF. The source archives below are not installers."
    with tempfile.TemporaryDirectory() as work:
        initial = Path.cwd()
        try:
            os.chdir(work)
            files = files_for(source, commit, manual)
            require(latest(releases())["id"] == source["id"], "A newer release appeared")
            if not channel:
                channel = api("/releases", "-X", "POST", "-f", "tag_name=" + CHANNEL,
                              "-f", "target_commitish=" + commit, "-f", "name=" + title,
                              "-f", "body=" + notes, "-F", "draft=true", "-F", "prerelease=true")
            publish(channel, files, title, notes)
            print(version, Path("SHA256SUMS.txt").read_text())
        finally:
            os.chdir(initial)


if __name__ == "__main__":
    main()
