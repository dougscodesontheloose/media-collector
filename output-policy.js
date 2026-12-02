/* Output choices shared by the browser processor and deterministic tests. */
(function(root){
 'use strict';
 const audioOutputs=new Set(['mp3','m4a','audio-original']);
 function validateAudioPresence(item,streams,audioOnly=false){
  if(item?.format==='mse'&&typeof item?.expectedAudio!=='boolean')throw Error('A presença ou ausência de áudio não foi confirmada antes da captura MSE.');
  const audio=(streams||[]).some(stream=>stream.codec_type==='audio');
  if(item?.expectedAudio===true&&!audio)throw Error('A faixa de áudio esperada não foi encontrada.');
  if(item?.expectedAudio===false&&audio)throw Error('A fonte foi marcada sem áudio, mas contém uma faixa de áudio. Atualize a mídia e tente novamente.');
  if(audioOnly)return true;
  return true;
 }
 function outputSpec(task,inputs){
  const mode=task.item.output||'compatible',audioOnly=audioOutputs.has(mode),streams=inputs.flatMap(input=>input.streams||[]);
  const video=streams.find(stream=>stream.codec_type==='video'),audio=streams.find(stream=>stream.codec_type==='audio');
  if(audioOnly&&!audio)throw Error('Nenhuma faixa de áudio foi identificada na mídia.');
  if(!audioOnly&&!video)throw Error('Nenhuma faixa de vídeo foi identificada na mídia.');
  if(mode==='mp3')return {extension:'mp3',mime:'audio/mpeg',audioOnly,codec:['-c:a','libmp3lame','-b:a','192k']};
  if(mode==='m4a')return {extension:'m4a',mime:'audio/mp4',audioOnly,codec:['-c:a','aac','-b:a','192k']};
  if(mode==='audio-original'){
   const formats={aac:['m4a','audio/mp4'],mp3:['mp3','audio/mpeg'],opus:['ogg','audio/ogg'],vorbis:['ogg','audio/ogg'],flac:['flac','audio/flac'],pcm_s16le:['wav','audio/wav']},selected=formats[audio.codec_name];
   if(!selected)throw Error('O formato original do áudio não pode ser salvo com segurança. Escolha MP3 ou M4A.');
   return {extension:selected[0],mime:selected[1],audioOnly,codec:['-c:a','copy']};
  }
  if(mode==='webm')return {extension:'webm',mime:'video/webm',audioOnly:false,codec:['-c:v','libvpx','-deadline','realtime','-cpu-used','8','-c:a','libvorbis']};
  if(mode==='compatible'){
   const input=inputs[0]||{},format=String(input.format?.format_name||''),sourceVideo=input.streams?.find(stream=>stream.codec_type==='video'),sourceAudio=input.streams?.find(stream=>stream.codec_type==='audio');
   const videoCodec=sourceVideo?.codec_name||'',audioCodec=sourceAudio?.codec_name||'';
   const mp4Codecs=['h264','hevc','mpeg4','av1'],mp4Audio=['aac','mp3','alac','ac3','eac3'];
   const mkvAudio=['aac','mp3','alac','ac3','eac3','dts','dca','truehd','flac','opus','vorbis','pcm_s16le','pcm_s24le','pcm_s32le'];
   const mp4Safe=mp4Codecs.includes(videoCodec)&&(!sourceAudio||mp4Audio.includes(audioCodec));
   const mp4=()=>({extension:'mp4',mime:'video/mp4',audioOnly:false,codec:videoCodec==='h264'&&sourceVideo?.pix_fmt==='yuv420p'&&(!sourceAudio||audioCodec==='aac')?['-c','copy']:['-c:v','libx264','-preset','ultrafast','-c:a','aac']});
   if(['hls','dash','mse'].includes(task.item.format)||inputs.length>1)return mp4();
   if(/(?:^|,)webm(?:,|$)/.test(format)&&['vp8','vp9','av1'].includes(videoCodec)&&(!sourceAudio||['opus','vorbis'].includes(audioCodec)))
    return {extension:'webm',mime:'video/webm',audioOnly:false,codec:['-c','copy']};
   if(/(?:^|,)matroska(?:,|$)/.test(format)&&['h264','hevc','mpeg4','av1','vp8','vp9','mpeg2video'].includes(videoCodec)&&(!sourceAudio||mkvAudio.includes(audioCodec)))
    return {extension:'mkv',mime:'video/x-matroska',audioOnly:false,codec:['-c','copy']};
   if(/(?:^|,)(?:mov|mp4)(?:,|$)/.test(format)&&mp4Safe)return {extension:'mp4',mime:'video/mp4',audioOnly:false,codec:['-c','copy']};
   return mp4();
  }
  if(mode==='original'){
   const format=String(inputs[0]?.format?.format_name||'');
   if(/(?:^|,)(?:mov|mp4)(?:,|$)/.test(format))return {extension:'mp4',mime:'video/mp4',audioOnly:false,codec:['-c','copy']};
   if(/(?:^|,)webm(?:,|$)/.test(format))return {extension:'webm',mime:'video/webm',audioOnly:false,codec:['-c','copy']};
   if(/(?:^|,)matroska(?:,|$)/.test(format))return {extension:'mkv',mime:'video/x-matroska',audioOnly:false,codec:['-c','copy']};
   return mp4Fallback();
  }
  if(video.codec_name==='h264'&&video.pix_fmt==='yuv420p'&&(!audio||audio.codec_name==='aac'))return {extension:'mp4',mime:'video/mp4',audioOnly:false,codec:['-c','copy']};
  return mp4Fallback();
  function mp4Fallback(){return {extension:'mp4',mime:'video/mp4',audioOnly:false,codec:['-c:v','libx264','-preset','ultrafast','-c:a','aac']};}
 }
 root.MediaOutputPolicy={outputSpec,validateAudioPresence};
 if(typeof module!=='undefined')module.exports=root.MediaOutputPolicy;
})(globalThis);
