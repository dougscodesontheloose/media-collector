from pathlib import Path
import importlib.util
import shutil
import subprocess
import tempfile
import unittest

spec = importlib.util.spec_from_file_location("host60", Path(__file__).resolve().parents[1] / "native/host_56.py")
host = importlib.util.module_from_spec(spec)
spec.loader.exec_module(host)


class QuickTimeTests(unittest.TestCase):
    def test_copy_only_compatible_tracks(self):
        video = dict(codec_type="video", codec_name="h264", pix_fmt="yuv420p")
        audio = dict(codec_type="audio", codec_name="opus")
        self.assertEqual(host.quicktime_args([video, audio])[:4], ["-c:v", "copy", "-c:a", "aac"])
        self.assertNotIn("-c:a", host.quicktime_args([video]))
        video["pix_fmt"] = "yuv444p"
        audio["codec_name"] = "aac"
        args = host.quicktime_args([video, audio])
        self.assertIn("libx264", args)
        self.assertEqual(args[args.index("-c:a")+1], "copy")
        self.assertRaises(ValueError, host.quicktime_args, [audio])

    @unittest.skipUnless(shutil.which("ffmpeg") and shutil.which("ffprobe"), "FFmpeg required")
    def test_playable_faststart(self):
        with tempfile.TemporaryDirectory() as root:
            source = Path(root)/"a.mkv"
            target = Path(root)/"b.mp4"
            cmd = ["ffmpeg", "-loglevel", "error"]
            subprocess.run(cmd + ["-f", "lavfi", "-i", "testsrc=size=128x96:rate=24:duration=1",
                                 "-f", "lavfi", "-i", "sine=duration=1", "-c:v", "libx264",
                                 "-pix_fmt", "yuv444p", "-c:a", "libopus", str(source)], check=True)
            args = host.quicktime_args(host.probe("ffprobe",source)["streams"])
            subprocess.run(cmd + ["-i", str(source)] + args + [str(target)], check=True)
            data = target.read_bytes()
            self.assertTrue(0 < data.find(b"moov") < data.find(b"mdat"))
            info = host.probe("ffprobe",target)
            self.assertEqual([s["codec_name"] for s in info["streams"]], ["h264", "aac"])
            self.assertEqual(info["streams"][0]["pix_fmt"], "yuv420p")
            self.assertAlmostEqual(float(info["format"]["duration"]), 1, delta=.1)
            subprocess.run(cmd + ["-xerror", "-i", str(target), "-f", "null", "-"], check=True)


class BrowserReceiptTests(unittest.TestCase):
    def test_only_recent_owned_file_in_downloads(self):
        from unittest.mock import patch
        import time
        with tempfile.TemporaryDirectory() as root, patch.object(Path, 'home', return_value=Path(root).resolve()):
            folder = Path.home() / 'Downloads'
            folder.mkdir()
            file = folder / 'photo.png'
            file.write_bytes(b'png')
            now = int(time.time()*1000)
            receipt = dict(id=4, size=3, started=now-100, ended=now)
            self.assertEqual(host.browser_receipt_source(str(file), receipt)[0],file)
            for bad in [dict(size=2),dict(started=now-99999999),dict(ended=now+99999),dict(id=False)]:
                self.assertRaises(host.InvalidMedia,host.browser_receipt_source,str(file),{**receipt,**bad})
            link = folder/'link.png'
            link.symlink_to(file)
            self.assertRaises(host.InvalidMedia,host.browser_receipt_source,str(link),receipt)
            other = Path.home()/'other.png'
            other.write_bytes(b'png')
            self.assertRaises(host.InvalidMedia,host.browser_receipt_source,str(other),receipt)
