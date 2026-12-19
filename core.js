/* Funções puras compartilhadas entre a extensão e os testes. */
(function (root) {
  function absolute(raw, base) {
    try { if (typeof raw !== 'string' || !raw.trim()) return null; const u = new URL(raw, base); return ['http:', 'https:'].includes(u.protocol) ? u.href : null; } catch { return null; }
  }
  function candidates(srcset, base) {
    if (!srcset) return [];
    return srcset.split(',').map(part => {
      const match = part.trim().match(/^(\S+)(?:\s+(\d+(?:\.\d+)?)(w|x))?$/);
      if (!match) return null;
      const url = absolute(match[1], base);
      return url ? {url, score: Number(match[2] || 1), unit: match[3] || 'x'} : null;
    }).filter(Boolean);
  }
  function bestSource(src, srcset, base) {
    const list = candidates(srcset, base);
    const widths = list.filter(x => x.unit === 'w');
    const chosen = (widths.length ? widths : list).sort((a,b) => b.score - a.score)[0];
    return chosen?.url || absolute(src, base);
  }
  function responsiveCandidates(srcset, base) {
    const urls = [];
    let rest = srcset || '';
    while ((rest = rest.replace(/^[,\t\n\f\r ]+/, ''))) {
      const token = rest.match(/^[^\t\n\f\r ]+/)[0];
      rest = rest.slice(token.length);
      const url = absolute(token.replace(/,+$/, ''), base);
      if (token.endsWith(',')) {
        if (url) urls.push(url);
        continue;
      }
      const separator = rest.indexOf(',');
      const descriptor = (separator < 0 ? rest : rest.slice(0, separator)).trim();
      rest = separator < 0 ? '' : rest.slice(separator + 1);
      if (url && (!descriptor || /^(?:[1-9]\d*w|(?:\d+(?:\.\d+)?|\.\d+)x)$/.test(descriptor))) urls.push(url);
    }
    return urls;
  }
  function imageExtension(mime) {
    return ({
      'image/jpeg':'jpg','image/png':'png','image/apng':'png','image/webp':'webp','image/avif':'avif',
      'image/gif':'gif','image/svg+xml':'svg','image/bmp':'bmp','image/x-icon':'ico',
      'image/vnd.microsoft.icon':'ico','image/tiff':'tiff','image/jxl':'jxl'
    })[String(mime||'').split(';')[0].toLowerCase()];
  }
  function responseExtension(mime) {
    const type = String(mime || '').split(';')[0].trim().toLowerCase();
    return imageExtension(type) || ({
      'video/mp4':'mp4', 'video/x-m4v':'m4v', 'video/webm':'webm',
      'video/quicktime':'mov', 'video/ogg':'ogv', 'video/x-matroska':'mkv',
      'audio/mpeg':'mp3', 'audio/mp3':'mp3', 'audio/mp4':'m4a',
      'audio/aac':'aac', 'audio/wav':'wav', 'audio/x-wav':'wav',
      'audio/ogg':'ogg', 'audio/opus':'opus', 'audio/flac':'flac',
      'audio/webm':'webm'
    })[type];
  }
  function key(url) { try { const u = new URL(url); u.hash = ''; return u.href; } catch { return String(url); } }
  function clean(value, fallback = 'pagina') {
    const s = String(value || '').normalize('NFKC').replace(/[\\/:*?"<>|\x00-\x1f]/g, '_').replace(/\s+/g,' ').trim().replace(/^\.+|\.+$/g, '').slice(0, 70);
    return s || fallback;
  }
  function extension(item) {
    if (item.forceExtension) return item.forceExtension;
    const sourceExt = String(item.sourceFilename || '').match(/\.([a-zA-Z0-9]{2,5})$/)?.[1];
    if (sourceExt && /^(jpe?g|png|gif|webp|avif|mp4|m4v|webm|mov|ogv|mkv|mp3|m4a|aac|wav|wave|ogg|oga|opus|flac|aiff?|wma)$/i.test(sourceExt)) return sourceExt.toLowerCase();
    try {
      const u = new URL(item.url);
      const m = u.pathname.match(/\.([a-zA-Z0-9]{2,5})$/);
      const format = m?.[1] || u.searchParams.get('format');
      if (format && /^(jpe?g|png|gif|webp|avif|mp4|m4v|webm|mov|ogv|mkv|mp3|m4a|aac|wav|wave|ogg|oga|opus|flac|aiff?|wma)$/i.test(format)) return format.toLowerCase();
    } catch {}
    if (item.kind === 'audio') {
      const mime = String(item.mime || '').split(';')[0].trim().toLowerCase();
      return ({
        'audio/mpeg':'mp3','audio/mp3':'mp3','audio/x-mpeg':'mp3',
        'audio/mp4':'m4a','audio/x-m4a':'m4a','audio/aac':'aac',
        'audio/wav':'wav','audio/x-wav':'wav','audio/wave':'wav','audio/vnd.wave':'wav',
        'audio/ogg':'ogg','application/ogg':'ogg','audio/opus':'opus',
        'audio/flac':'flac','audio/x-flac':'flac','audio/aiff':'aiff','audio/x-aiff':'aiff',
        'audio/webm':'webm','audio/x-ms-wma':'wma'
      })[mime] || 'bin';
    }
    return item.kind === 'video' ? 'mp4' : 'jpg';
  }
  function sourceFolder(host) {
    if (/(^|\.)instagram\.com$/i.test(host || '')) return 'Instagram';
    if (/(^|\.)(x\.com|twitter\.com)$/i.test(host || '')) return 'X.com';
    if (/(^|\.)reddit\.com$/i.test(host || '')) return 'Reddit';
    if (/(^|\.)facebook\.com$/i.test(host || '')) return 'Facebook';
    if (/(^|\.)linkedin\.com$/i.test(host || '')) return 'LinkedIn';
    return 'Web geral';
  }
  function filenamePart(value, fallback, limit) {
    const safe = String(value || '').normalize('NFKD').replace(/[\u0300-\u036f]/g, '')
      .replace(/[^A-Za-z0-9_.-]+/g, '-').replace(/^[.-]+|[.-]+$/g, '').slice(0, limit);
    return safe || fallback;
  }
  function resourceId(item) {
    let resource = '';
    for (const value of [item.url, item.postUrl]) {
      if (!absolute(value)) continue;
      const url = new URL(value);
      resource = url.hostname + url.pathname;
      break;
    }
    let hash = 2166136261;
    for (let index = 0; index < resource.length; index++) {
      hash = Math.imul(hash ^ resource.charCodeAt(index), 16777619);
    }
    return (hash >>> 0).toString(16).padStart(8, '0');
  }
  function basename(item) {
    const ext = filenamePart(extension(item), 'jpg', 6).toLowerCase();
    // Only use URL paths that actually carry a media filename. Endpoints and
    // playlists are not meaningful names for the resulting media.
    let original = item.sourceFilename || '';
    if (!original) {
      try { original = decodeURIComponent(new URL(item.url).pathname.split('/').pop()); } catch {}
    }
    const match = String(original).match(/^(.+)\.([A-Za-z0-9]{2,5})$/);
    if (match && /^(jpe?g|png|gif|webp|avif|mp4|m4v|webm|mov|ogv|mkv|mp3|m4a|aac|wav|wave|ogg|oga|opus|flac|aiff?|wma)$/i.test(match[2])) {
      // Preserve the original spelling and spacing, changing only characters
      // that cannot safely be used as a single filename on supported systems.
      let base = match[1].replace(/[\\/:*?"<>|\x00-\x1f\x7f]/g, '_').replace(/^\.+|[. ]+$/g, '');
      while (base && new TextEncoder().encode(`${base}.${ext}`).length > 240) base = Array.from(base).slice(0, -1).join('');
      if (base) return `${base}.${ext}`;
    }
    const site = sourceFolder(item.site);
    const domain = String(item.site || '').toLowerCase().replace(/^www\./, '');
    const host = filenamePart(domain, 'pagina', 38);
    const profile = /^[A-Za-z0-9_.-]{1,64}$/.test(item.page || '') ? item.page : '';
    const owner = site === 'Web geral' ? host : filenamePart(profile, host, 38);
    const identity = /^[A-Za-z0-9_-]{1,40}$/.test(item.post || '') ? item.post : resourceId(item);
    const position = Number.isSafeInteger(item.mediaPosition) && item.mediaPosition > 0 && item.mediaPosition <= 99999 ? '-' + item.mediaPosition : '';
    const kind = item.kind === 'image' ? (ext === 'gif' ? 'gif' : 'foto') : item.kind === 'audio' ? 'audio' : 'video';
    return `${owner}-${kind}-${identity}${position}.${ext}`;
  }
  function filename(item) {
    return `Media Collector/${sourceFolder(item.site)}/${basename(item)}`;
  }
  function responseFilename(item, fallback, suppliedName, mime, processed) {
    if (processed) return fallback;
    const actualExtension = responseExtension(mime);
    if (!suppliedName && !actualExtension) return fallback;
    return filename({...item, sourceFilename: suppliedName || item.sourceFilename,
      forceExtension: actualExtension || undefined});
  }
  function visible(item, filter) {
    if (filter.kind && filter.kind !== 'all' && item.kind !== filter.kind) return false;
    if (item.kind !== 'image') return true;
    if ((filter.minWidth || filter.minHeight) && (!item.width || !item.height)) return false;
    return item.width >= (Number(filter.minWidth) || 0) && item.height >= (Number(filter.minHeight) || 0);
  }
  function webEligible(item, imageMin = 0) {
    if (item.kind === 'audio' || item.kind === 'video') return true;
    return item.kind === 'image' && (!imageMin ||
      (Number(item.width) >= imageMin && Number(item.height) >= imageMin));
  }
  function isYouTubePreview(pageHost, source, context = '') {
    let mediaHost = '';
    try { mediaHost = new URL(source).hostname.toLowerCase(); } catch {}
    if (/(^|\.)ytimg\.com$/i.test(mediaHost) || mediaHost === 'img.youtube.com') return true;
    const evidence = `${source || ''} ${context || ''}`;
    const videoLink = /(?:https?:\/\/)?(?:www\.)?(?:youtube\.com\/(?:watch|shorts|live)(?:[/?#]|$)|youtu\.be\/)/i.test(evidence);
    const playerCard = /\b(?:ytd-thumbnail|ytd-video-renderer|ytd-compact-video-renderer|ytd-rich-grid-media|yt-lockup(?:-thumbnail|-view-model)?|youtube[-_ ]video[-_ ](?:thumbnail|preview))\b/i.test(evidence);
    const onYouTube = /(^|\.)youtube\.com$/i.test(String(pageHost || '').toLowerCase());
    return videoLink || (playerCard && onYouTube);
  }
  function preferredQuality(options, preference) {
    if (!options.length) return null;
    const limit = Number(preference);
    const known = options.filter(option => Number(option.height) > 0);
    if (!known.length) return options[0];
    if (!Number.isFinite(limit) || limit <= 0) return [...known].sort((a,b) => Number(b.height)-Number(a.height))[0];
    const within = known.filter(option => Number(option.height) <= limit);
    return [...(within.length ? within : known)].sort((a,b) => within.length ? Number(b.height)-Number(a.height) : Number(a.height)-Number(b.height))[0];
  }
  // Instagram embeds a static, single-period MPD in the selected publication.
  // Only accept complete CDN file representations, never reinterpret segment URLs.
  function instagramDashManifest(xml, preference = 'max') {
    if (typeof xml !== 'string' || !xml || xml.length > 2 * 1024 * 1024) return null;
    if (/<(?:[\w.-]+:)?(?:ContentProtection|pssh)\b/i.test(xml)) return {protected: true};
    if (/<!DOCTYPE|<!ENTITY/i.test(xml)) return null;
    let Parser = root.DOMParser;
    if (!Parser && typeof require === 'function') {
      try { Parser = require('@xmldom/xmldom').DOMParser; } catch { return null; }
    }
    if (!Parser) return null;
    let malformed = false, document;
    try {
      const parser = root.DOMParser ? new Parser() : new Parser({errorHandler: {
        warning() { malformed = true; }, error() { malformed = true; }, fatalError() { malformed = true; }
      }});
      document = parser.parseFromString(xml, 'application/xml');
    } catch { return null; }
    const mpd = document?.documentElement;
    if (malformed || mpd?.localName !== 'MPD' || !['', 'urn:mpeg:dash:schema:mpd:2011'].includes(mpd.namespaceURI || '')) return null;
    const attr = (node, key) => node?.getAttribute(key) || '';
    const children = (node, name) => Array.from(node?.childNodes || []).filter(child =>
      child.nodeType === 1 && child.localName === name && child.namespaceURI === mpd.namespaceURI);
    const single = (node, name) => {
      const matches = children(node, name);
      return matches.length === 1 ? matches[0] : null;
    };
    const elements = Array.from(document.getElementsByTagName('*'));
    if (elements.some(element => ['parsererror', 'SegmentTemplate', 'SegmentList'].includes(element.localName) ||
      Array.from(element.attributes || []).some(attribute => ['href', 'base'].includes(attribute.localName) &&
        ['http://www.w3.org/1999/xlink', 'http://www.w3.org/XML/1998/namespace'].includes(attribute.namespaceURI)))) return null;
    if (attr(mpd, 'type') && attr(mpd, 'type') !== 'static') return null;
    const period = single(mpd, 'Period');
    if (!period) return null;
    // An absent start means zero in a single static period.
    const start = attr(period, 'start');
    if (start && !/^PT(?:0H)?(?:0M)?(?:0(?:\.0+)?S)?$/.test(start)) return null;
    const rawDuration = attr(mpd, 'mediaPresentationDuration') || attr(period, 'duration');
    const durationMatch = /^PT(?:(\d+(?:\.\d+)?)H)?(?:(\d+(?:\.\d+)?)M)?(?:(\d+(?:\.\d+)?)S)?$/.exec(rawDuration);
    const duration = durationMatch && Number(durationMatch[1] || 0) * 3600 +
      Number(durationMatch[2] || 0) * 60 + Number(durationMatch[3] || 0);
    if (!Number.isFinite(duration) || duration <= 0) return null;
    if ([mpd, period].some(node => children(node, 'BaseURL').length || children(node, 'SegmentBase').length)) return null;

    const validRange = range => {
      const match = /^(\d+)-(\d+)$/.exec(range);
      return !!match && match.slice(1).every(value => Number.isSafeInteger(Number(value))) && Number(match[1]) <= Number(match[2]);
    };
    const safeTrackUrl = value => {
      let url;
      try { url = new URL(value); } catch { return null; }
      if (url.protocol !== 'https:' || url.username || url.password || url.port || url.hash ||
        !/(^|\.)(?:cdninstagram\.com|fbcdn\.net)$/i.test(url.hostname) ||
        !/\.mp4$/i.test(url.pathname) || Array.from(url.searchParams.keys()).some(key => /^(?:range|bytestart|byteend)$/i.test(key))) return null;
      return url.href;
    };
    const positive = (value, max = Number.MAX_SAFE_INTEGER) => {
      const number = Number(value);
      return Number.isSafeInteger(number) && number > 0 && number <= max ? number : 0;
    };
    const videos = [], audios = [];
    const sets = children(period, 'AdaptationSet');
    if (!sets.length || sets.length > 16 ||
      elements.filter(element => element.localName === 'Period').length !== 1 ||
      elements.filter(element => element.localName === 'AdaptationSet').length !== sets.length ||
      elements.filter(element => element.localName === 'Representation').length !==
        sets.reduce((count, set) => count + children(set, 'Representation').length, 0)) return null;
    for (const set of sets) {
      const representations = children(set, 'Representation');
      if (representations.length > 32 || children(set, 'BaseURL').length) return null;
      for (const representation of representations) {
        const mime = attr(representation, 'mimeType') || attr(set, 'mimeType');
        if (!['video/mp4', 'audio/mp4'].includes(mime)) continue;
        const kind = mime.split('/')[0];
        const declaredKind = attr(representation, 'contentType') || attr(set, 'contentType');
        if (declaredKind && declaredKind !== kind) return null;
        const baseUrl = single(representation, 'BaseURL');
        if (!baseUrl || Array.from(baseUrl.childNodes || []).some(child => child.nodeType === 1)) continue;
        const url = safeTrackUrl(baseUrl.textContent.trim());
        if (children(representation, 'SegmentBase').length > 1 || children(set, 'SegmentBase').length > 1) continue;
        const segmentBase = single(representation, 'SegmentBase') || single(set, 'SegmentBase');
        const initialization = single(segmentBase, 'Initialization');
        if (!url || !segmentBase || !validRange(attr(segmentBase, 'indexRange')) ||
          !initialization || attr(initialization, 'sourceURL') || !validRange(attr(initialization, 'range')) ||
          !attr(initialization, 'range').startsWith('0-')) continue;
        const codec = attr(representation, 'codecs') || attr(set, 'codecs');
        if (kind === 'video' ? !/^(?:avc[13]|hev1|hvc1|vp0?[89]|av01)(?:\.|$)/i.test(codec) : !/^mp4a(?:\.|$)/i.test(codec)) continue;
        const bandwidth = positive(attr(representation, 'bandwidth')) || positive(attr(set, 'bandwidth'));
        if (kind === 'video') {
          const width = positive(attr(representation, 'width') || attr(set, 'width'), 8192);
          const height = positive(attr(representation, 'height') || attr(set, 'height'), 8192);
          if (width && height) videos.push({url, kind, width, height, bandwidth});
        } else {
          audios.push({url, kind, bandwidth});
        }
      }
    }
    if (!videos.length) return null;
    const hasAudio = sets.some(set => attr(set, 'mimeType') === 'audio/mp4' || attr(set, 'contentType') === 'audio' ||
      children(set, 'Representation').some(rep => /^audio\//i.test(attr(rep, 'mimeType')) || attr(rep, 'contentType') === 'audio'));
    if (hasAudio && !audios.length) return null;
    const shortEdge = track => Math.min(track.width, track.height);
    const limit = Number(preference);
    const suitable = Number.isFinite(limit) && limit > 0 ? videos.filter(track => shortEdge(track) <= limit) : videos;
    const descending = suitable.length > 0;
    const candidates = descending ? suitable : videos;
    const video = [...candidates].sort((a,b) =>
      (descending ? shortEdge(b) - shortEdge(a) : shortEdge(a) - shortEdge(b)) ||
      (b.width * b.height - a.width * a.height) || b.bandwidth - a.bandwidth)[0];
    const audio = [...audios].sort((a,b) => b.bandwidth - a.bandwidth)[0];
    const {bandwidth: _videoBandwidth, ...videoTrack} = video;
    const tracks = [videoTrack];
    if (audio) {
      const {bandwidth: _audioBandwidth, ...audioTrack} = audio;
      if (audioTrack.url === videoTrack.url) return null;
      tracks.push(audioTrack);
    }
    return {tracks, width: video.width, height: video.height, expectedAudio: !!audio, duration};
  }
  root.MediaCore = {absolute, candidates, bestSource, responsiveCandidates, imageExtension, responseExtension, responseFilename, key, clean, extension, sourceFolder, basename, filename, visible, webEligible, isYouTubePreview, preferredQuality, instagramDashManifest};
  if (typeof module !== 'undefined') module.exports = root.MediaCore;
})(globalThis);
