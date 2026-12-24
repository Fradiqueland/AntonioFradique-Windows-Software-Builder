import base64
import hashlib
import json
import os
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch
import zipfile

import downloads as d


class DownloadTests(unittest.TestCase):
    def setUp(self):
        old = Path.cwd()
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.addCleanup(os.chdir, old)
        os.chdir(temp.name)

    def test_numeric_version_order_includes_previews(self):
        items = [dict(tag_name=t, draft=False, prerelease=True)
                 for t in ("downloads", "v2.6.10", "v2.6.9", "v2.5.99", "v2.7.0-alpha")]
        items.append(dict(tag_name="v2.7.0", draft=True))
        self.assertEqual(d.latest(items)["tag_name"], "v2.6.10")

    def test_zip_contains_one_original_file(self):
        pdf = Path("manual.pdf")
        pdf.write_bytes(b"%PDF-1.6 test")
        z = d.archive(pdf, "Tutorial.zip", b"%PDF-")
        with zipfile.ZipFile(z) as f:
            self.assertEqual(f.namelist(), [pdf.name])
            self.assertEqual(f.read(pdf.name), pdf.read_bytes())
        with self.assertRaises(ValueError):
            d.archive(pdf, "unexpected.zip", b"MZ")

    def test_release_tutorial_preserves_binary_data_and_checks_git_blob(self):
        data = b"%PDF-1.6\n\xff\xfe\x00\x1b[0m\x80" * 10
        sha = hashlib.sha1(b"blob %d\0" % len(data) + data).hexdigest()
        item = dict(type="file", size=len(data), sha=sha)
        encoded = dict(encoding="base64", content=base64.encodebytes(data).decode())
        with patch.object(d, "api", return_value={**item, **encoded}) as api:
            file = d.release_manual("tested")
            api.assert_called_once_with("/contents/" + d.MANUAL.as_posix() + "?ref=tested")
            self.assertEqual(file.read_bytes(), data)
            file.unlink()
        with patch.object(d, "api", side_effect=[item, encoded]) as api:
            self.assertEqual(d.release_manual("tested").read_bytes(), data)
            api.assert_called_with("/git/blobs/" + sha)
            file.unlink()
        with patch.object(d, "api", return_value={**item, **encoded, "sha": "0"*40}):
            with self.assertRaisesRegex(ValueError, "Tutorial download mismatch"):
                d.release_manual("tested")
            self.assertFalse(file.exists())

    def test_mismatched_installer_fails(self):
        proof = dict(repository=d.REPO, platform="Windows", version="2.6.12", sourceSha="ref",
                     files=[dict(name="app.exe", size=2, sha256="digest")])
        item = dict(name="app.exe", size=2, digest="sha256:digest")
        d.verify_proof(proof, "Windows", "2.6.12", "ref", item)
        for key, value in (("size", 3), ("digest", "wrong"), ("name", "other.exe")):
            with self.assertRaises(ValueError):
                d.verify_proof(proof, "Windows", "2.6.12", "ref", {**item, key: value})

    def test_rollback_on_rename_error(self):
        files = [Path("Windows-x64.zip"), Path("Mac-Universal.zip"), Path("Tutorial.zip")]
        assets = {}
        def add(name, data):
            i = len(assets) + 1
            assets[i] = dict(id=i, name=name, size=len(data), state="uploaded",
                             digest="sha256:" + hashlib.sha256(data).hexdigest())
        for file in files:
            file.write_bytes(b"new")
            add(file.name, b"old")

        def upload(*args):
            for name in args[3:-2]:
                add(name, Path(name).read_bytes())

        def api(endpoint, *args):
            if "assets?" in endpoint:
                return json.loads(json.dumps(list(assets.values())))
            i = int(endpoint.split("/")[-1])
            name = args[-1].split("=", 1)[1]
            if i == 5 and name == "Mac-Universal.zip":
                raise RuntimeError("interrupted")
            assets[i]["name"] = name

        with patch.object(d, "api", api), patch.object(d, "gh", upload), patch.dict(
                os.environ, GITHUB_RUN_ID="42", GITHUB_RUN_ATTEMPT="1"):
            with self.assertRaisesRegex(RuntimeError, "interrupted"):
                d.publish({"id": 10}, files, "Downloads", "")
        for i, f in enumerate(files, 1):
            self.assertEqual(assets[i]["name"], f.name)


if __name__ == "__main__":
    unittest.main()
