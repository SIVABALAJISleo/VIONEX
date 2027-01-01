import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

const cwd = process.cwd();
const hasFile = (p) => fs.existsSync(path.join(cwd, p));

const findCmd = (name) => {
  try {
    execFileSync(process.platform === 'win32' ? 'where.exe' : 'which', [name], { stdio: 'ignore' });
    return true;
  } catch {
    return false;
  }
};

const playwrightFfmpeg = process.env.LOCALAPPDATA
  ? path.join(process.env.LOCALAPPDATA, 'ms-playwright', 'ffmpeg-1013', 'ffmpeg-win64.exe')
  : '';

const checks = {
  nodeVersion: process.version,
  envFilePresent: hasFile('.env'),
  gitignorePresent: hasFile('.gitignore'),
  dockerInstalled: findCmd('docker'),
  ffmpegOnPath: findCmd('ffmpeg'),
  cachedPlaywrightFfmpeg: playwrightFfmpeg ? fs.existsSync(playwrightFfmpeg) : false,
  dockerComposeValid: hasFile('docker-compose.yml'),
  apiDockerfile: hasFile('infra/docker/Dockerfile.api'),
  workerDockerfile: hasFile('infra/docker/Dockerfile.worker'),
  aiDockerfile: hasFile('infra/docker/Dockerfile.ai'),
  mobileAndroidManifest: hasFile('apps/mobile/android/app/src/main/AndroidManifest.xml'),
  mobileIosPlist: hasFile('apps/mobile/ios/App/App/Info.plist'),
  tvAndroidManifest: hasFile('apps/tv/android-tv/AndroidManifest.xml'),
  tvTizenConfig: hasFile('apps/tv/tizen/config.xml'),
  tvWebosManifest: hasFile('apps/tv/webos/appinfo.json'),
};

console.log(JSON.stringify(checks, null, 2));
