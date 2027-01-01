export interface CencPackageOptions {
  inputVideoPath: string;
  outputDir: string;
  keyIdHex: string;
  keyHex: string;
  scheme: 'cenc' | 'cbcs';
  widevineLicenseUrl?: string;
  fairplayLicenseUrl?: string;
}

/**
 * Generates Shaka Packager arguments for Multi-DRM CENC (Widevine/PlayReady/ClearKey)
 * or CBCS (FairPlay/modern Android/Web) DASH + HLS packaging.
 */
export function buildShakaCencArgs(opts: CencPackageOptions): string[] {
  const args = [
    `in=${opts.inputVideoPath},stream=video,output=${opts.outputDir}/video_enc.mp4,playlist_name=video.m3u8`,
    `in=${opts.inputVideoPath},stream=audio,output=${opts.outputDir}/audio_enc.mp4,playlist_name=audio.m3u8`,
    '--enable_raw_key_encryption',
    '--protection_scheme', opts.scheme,
    '--keys', `label=:key_id=${opts.keyIdHex}:key=${opts.keyHex}`,
    '--mpd_output', `${opts.outputDir}/manifest.mpd`,
    '--hls_master_playlist_output', `${opts.outputDir}/master.m3u8`,
    '--segment_duration', '4',
  ];

  if (opts.widevineLicenseUrl) {
    args.push('--pssh', opts.widevineLicenseUrl);
  }
  return args;
}
