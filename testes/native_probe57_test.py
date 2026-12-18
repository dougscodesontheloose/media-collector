import importlib.util
from pathlib import Path
import tempfile
import unittest
from unittest import mock
import uuid

spec = importlib.util.spec_from_file_location("host57", Path(__file__).resolve().parents[1] / "native/host_56.py")
host = importlib.util.module_from_spec(spec)
spec.loader.exec_module(host)


class ProbeTests(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root = Path(tmp.name).resolve()
        home = mock.patch.object(Path, "home", return_value=self.root)
        home.start()
        self.addCleanup(home.stop)

    def request(self, action, **params):
        with mock.patch.object(host, "send") as send, mock.patch.object(
            host, "read_message", side_effect=[dict(action=action, id="probe", **params), None]
        ):
            host.main()
            send.assert_called_once()
            return send.call_args.args[0]

    def test_handshake(self):
        result = self.request("ping")
        self.assertEqual(result["protocol"], 57)
        self.assertEqual(result["version"], 2)
        self.assertIsInstance(result["ffmpeg"], bool)

    def test_custom_folder(self):
        folder = self.root / "Mídia local"
        folder.mkdir()
        with mock.patch.object(host.subprocess, "run", return_value=mock.Mock(returncode=0, stdout=str(folder)+"\n")) as run:
            chosen = self.request("destination-choose", remember=True)
            args = run.call_args.args[0]
            self.assertTrue(any('Finder" to activate' in arg for arg in args))
        result = self.request("destination-test", destination=chosen["destination"])
        self.assertEqual(result["folder"], str(folder))
        self.assertGreater(result["freeBytes"], 0)
        self.assertEqual(list(folder.iterdir()), [])

    def test_cancel_retains_destination(self):
        with mock.patch.object(host.subprocess, "run", return_value=mock.Mock(returncode=0, stdout=str(self.root))):
            selected = self.request("destination-choose", remember=True)
        for code, stderr in [(1, "User canceled. (-128)"), (0, "")]:
            with mock.patch.object(host.subprocess, "run", return_value=mock.Mock(returncode=code, stderr=stderr, stdout="")):
                self.assertEqual(self.request("destination-choose", remember=True)["event"], "cancelled")
            self.assertEqual(self.request("destination-get")["destination"], selected["destination"])

    def test_unauthorized(self):
        for token in [None, "documents", str(uuid.uuid4()), "../folder"]:
            self.assertEqual(self.request("destination-test", destination=token)["event"], "error")
        self.assertFalse(host.default_destination().exists())

    def test_cleanup_on_failure(self):
        selected = self.request("destination-downloads")
        with mock.patch.object(host.os, "fsync", side_effect=OSError("disk full")):
            self.assertEqual(self.request("destination-test", destination=selected["destination"])["event"], "error")
        self.assertEqual(list(Path(selected["folder"]).iterdir()), [])

    def test_changed_symlink_is_rejected_before_writing(self):
        dest = self.request("destination-downloads")
        original = Path(dest["folder"])
        other = self.root / "another"
        original.rename(other)
        original.symlink_to(other, target_is_directory=True)
        with mock.patch.object(host.tempfile, "NamedTemporaryFile") as temp:
            self.assertEqual(self.request("destination-test", destination=dest["destination"])["event"], "error")
            temp.assert_not_called()
