"""End-to-end native protocol with a disposable HOME and real media."""
import base64
import hashlib
import json
import os
from pathlib import Path
import shutil
import struct
import subprocess
import sys
import tempfile
import unittest
import uuid

HOST = Path(__file__).resolve().parents[1] / 'native/host_56.py'


@unittest.skipUnless(shutil.which('ffmpeg') and shutil.which('ffprobe'), 'FFmpeg and FFprobe required')
class MixedBatch(unittest.TestCase):
    def test_persisted_custom_destination(self):
        with tempfile.TemporaryDirectory() as home:
            root = Path(home).resolve()
            folder = root / 'Minha pasta'
            folder.mkdir()
            token = str(uuid.uuid4())
            state = root / 'Library/Application Support/Media Collector 5.6'
            state.mkdir(parents=True)
            (state / 'destinations.json').write_text(json.dumps({'current':token,'folders':{token:str(folder)}}))
            image = root / 'foto.png'
            video = root / 'vídeo.mp4'
            cmd = ['ffmpeg','-v','error','-f','lavfi','-i','color=blue:s=320x240:d=1']
            subprocess.run(cmd + ['-frames:v','1',str(image)],check=True,timeout=10)
            subprocess.run(cmd + ['-f','lavfi','-i','sine=duration=1','-c:v','mpeg4','-c:a','aac',str(video)],check=True,timeout=10)
            for i in range(20):
                source = video if i%4==3 else image
                name = f'{i:02}-{source.name}'
                raw = source.read_bytes()
                task = str(uuid.uuid4())
                with subprocess.Popen([sys.executable,'-B',str(HOST)],stdin=subprocess.PIPE,stdout=subprocess.PIPE,
                                      env=dict(os.environ,HOME=home)) as proc:
                    def ask(action,**params):
                        data = json.dumps(dict(id=task,action=action,**params)).encode()
                        proc.stdin.write(struct.pack('=I',len(data))+data)
                        proc.stdin.flush()
                        result = json.loads(proc.stdout.read(struct.unpack('=I',proc.stdout.read(4))[0]))
                        self.assertNotEqual(result['event'],'error',result)
                        return result
                    self.assertEqual(ask('destination-get')['destination'],token)
                    ask('stream-start',filename=name,destination=token,category='Web geral',
                        kind='video' if source==video else 'image',expectedBytes=len(raw))
                    ask('stream-append',offset=0,data=base64.b64encode(raw).decode())
                    result=ask('stream-finish',expectedBytes=len(raw),sha256=hashlib.sha256(raw).hexdigest())
                    self.assertEqual(result['event'],'done')
                    self.assertEqual((folder/name).read_bytes(),raw)
                    proc.stdin.close()
                    proc.wait(timeout=5)
            self.assertEqual(len(list(folder.iterdir())),20)
            streams = subprocess.check_output(['ffprobe','-v','error','-show_entries','stream=codec_type','-of','csv=p=0',str(folder/('03-'+video.name))])
            self.assertEqual(set(streams.splitlines()),{b'video',b'audio'})
