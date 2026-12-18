"""Regression tests for the isolated 5.6 native host and installer."""
import importlib.util
import json
import os
from pathlib import Path
import subprocess
import tempfile
import unittest
import uuid
from unittest import mock

ROOT = Path(__file__).resolve().parents[1]

def load(name, path):
    spec = importlib.util.spec_from_file_location(name, path)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module

host = load('media_collector_host56', ROOT / 'native/host_56.py')
legacy_tests = load('destination_suite_host56', ROOT / 'testes/native_destination56_fixture.py')
legacy_tests.host = host
legacy_tests.HOST = ROOT / 'native/host_56.py'

class InstallerIsolationTests(unittest.TestCase):
    def test_destination_migration_copies_tokens_without_changing_shared_state(self):
        with tempfile.TemporaryDirectory() as tmp, mock.patch.object(Path, 'home', return_value=Path(tmp)):
            home = Path(tmp)
            legacy = home / 'Library/Application Support/Media Collector'
            legacy.mkdir(parents=True)
            previous = home / 'Previous'
            previous.mkdir()
            token = str(uuid.uuid4())
            raw = json.dumps({'current': token, 'folders': {token: str(previous)}}).encode()
            (legacy / 'destinations.json').write_bytes(raw)
            (legacy / 'destinations.lock').touch()
            self.assertEqual(host.get_destination()['destination'], token)
            self.assertEqual(host.destination_folder(token, 'X.com'), previous.resolve())
            new = home / 'New'
            new.mkdir()
            result = subprocess.CompletedProcess([], 0, stdout=str(new) + '\n', stderr='')
            with mock.patch.object(host.subprocess, 'run', return_value=result):
                selected = host.choose_destination(True)
            self.assertEqual(host.get_destination(), selected)
            self.assertEqual((legacy / 'destinations.json').read_bytes(), raw)
            self.assertEqual(json.loads((legacy / 'destinations.json').read_bytes())['current'], token)

    def test_registration_preserves_shared_files_and_other_origins(self):
        with tempfile.TemporaryDirectory() as tmp:
            home = Path(tmp)
            folder = home / 'Library/Application Support/Google/Chrome/NativeMessagingHosts'
            folder.mkdir(parents=True)
            shared = folder / 'com.media_collector.processor.json'
            shared_host = folder / 'media_collector_host.py'
            shared.write_bytes(b'shared manifest')
            shared_host.write_bytes(b'shared executable')
            env = {**os.environ, 'HOME': str(home), 'PYTHONDONTWRITEBYTECODE': '1'}
            script = ROOT / 'native/install_56.py'
            for extension in ('a' * 32, 'b' * 32):
                subprocess.run(['python3', '-B', str(script), '--browser', 'brave', '--extension-id', extension], env=env, check=True, capture_output=True)
            config = json.loads((folder / 'com.media_collector.processor56.json').read_text())
            self.assertEqual(config['name'], 'com.media_collector.processor56')
            self.assertEqual(set(config['allowed_origins']), {f'chrome-extension://{c * 32}/' for c in 'ab'})
            self.assertEqual(Path(config['path']).read_bytes(), (ROOT / 'native/host_56.py').read_bytes())
            self.assertEqual(shared.read_bytes(), b'shared manifest')
            self.assertEqual(shared_host.read_bytes(), b'shared executable')

def load_tests(loader, tests, pattern):
    tests.addTests(loader.loadTestsFromTestCase(legacy_tests.NativeDestinationTests))
    return tests
