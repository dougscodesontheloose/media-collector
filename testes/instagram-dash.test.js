const test = require('node:test');
const assert = require('node:assert/strict');
const C = require('../core.js');

const repr = (id, width, height, codec, extra = '') =>
  `<Representation id="${id}" width="${width}" height="${height}" bandwidth="2000" codecs="${codec}" ${extra}>
    <BaseURL>https://synthetic.cdninstagram.com/${id}.mp4?token=one&amp;token2=two</BaseURL>
    <SegmentBase indexRange="812-999"><Initialization range="0-811"/></SegmentBase>
  </Representation>`;
const audio = `<AdaptationSet mimeType="audio/mp4"><Representation id="audio" bandwidth="96000" codecs="mp4a.40.2">
  <BaseURL>https://synthetic.fbcdn.net/audio.mp4</BaseURL>
  <SegmentBase indexRange="400-499"><Initialization range="0-399"/></SegmentBase></Representation></AdaptationSet>`;
function manifest(video = repr('sd', 720, 1280, 'avc1.64001f') + repr('hd', 1080, 1920, 'vp09.00.40.08'), sound = audio) {
  return `<?xml version="1.0"?><MPD xmlns="urn:mpeg:dash:schema:mpd:2011" type="static" mediaPresentationDuration="PT176.25S"><Period start="PT0S"><AdaptationSet mimeType="video/mp4">${video}</AdaptationSet>${sound}</Period></MPD>`;
}

test('seleciona o MP4 de vídeo 1080p e a faixa AAC no manifesto DASH', () => {
  const result = C.instagramDashManifest(manifest());
  assert.equal(result.width, 1080);
  assert.equal(result.height, 1920);
  assert.equal(result.duration, 176.25);
  assert.equal(result.expectedAudio, true);
  assert.deepEqual(result.tracks, [
    {url: 'https://synthetic.cdninstagram.com/hd.mp4?token=one&token2=two', kind: 'video', width: 1080, height: 1920},
    {url: 'https://synthetic.fbcdn.net/audio.mp4', kind: 'audio'}
  ]);
});
test('a preferência de qualidade usa a dimensão curta para vídeo vertical', () => {
  assert.equal(C.instagramDashManifest(manifest(), '720').width, 720);
  assert.equal(C.instagramDashManifest(manifest(), '1080').width, 1080);
  assert.equal(C.instagramDashManifest(manifest(), '480').width, 720);
});
test('rejeita fontes incompletas, destinos estranhos e proteção', () => {
  const hd = repr('hd', 1080, 1920, 'vp09.00.40.08');
  for (const invalid of [
    hd.replace('synthetic.cdninstagram.com', 'cdninstagram.com.invalid.test'),
    hd.replace('https://', 'http://'),
    hd.replace('token=one', 'bytestart=0'),
    hd.replace('indexRange="812-999"', 'indexRange="999-812"'),
    hd.replace('range="0-811"', 'range="1-811"'),
    hd.replace('<Initialization', '<Initialization sourceURL="other.mp4"'),
    hd.replace('<SegmentBase', '<SegmentTemplate/><SegmentBase'),
    hd.replace('https://synthetic.', 'https://user@synthetic.'),
    hd.replace('token=one', 'RANGE=0'),
    hd.replace('</Representation>', '')
  ]) assert.equal(C.instagramDashManifest(manifest(invalid)), null);
  assert.deepEqual(C.instagramDashManifest(manifest(hd.replace('<SegmentBase', '<ContentProtection/><SegmentBase'))), {protected: true});
  assert.deepEqual(C.instagramDashManifest(manifest().replace('<Period', '<mpd:ContentProtection/><Period')), {protected: true});
  assert.equal(C.instagramDashManifest(manifest().replace('type="static"', 'type="dynamic"')), null);
  assert.equal(C.instagramDashManifest(manifest().replace('</Period>', '</Period><Period/>')), null);
  assert.equal(C.instagramDashManifest(manifest().replace('xmlns=', 'xlink:href="https://example.test" xmlns:xlink="http://www.w3.org/1999/xlink" xmlns=')), null);
  assert.equal(C.instagramDashManifest(manifest().replace('</Period>', '<!DOCTYPE foo></Period>')), null);
});
test('aceita vídeo sem áudio apenas quando não há apresentação de áudio declarada', () => {
  const silent = C.instagramDashManifest(manifest(undefined, ''));
  assert.equal(silent.expectedAudio, false);
  assert.equal(silent.tracks.length, 1);
  assert.equal(C.instagramDashManifest(manifest(undefined, audio.replace('synthetic.fbcdn.net', 'invalid.test'))), null);
});
