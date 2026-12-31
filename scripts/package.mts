#!/usr/bin/env bun

import path from 'node:path';
import { $, semver } from 'bun';

interface VersionInfo {
  desc: string;
  minBobVersion: string;
  sha256: string;
  timestamp: number;
  url: string;
  version: string;
}

interface Appcast {
  identifier: string;
  versions: VersionInfo[];
}

const rootDir = path.resolve(import.meta.dir, '..');
const distDir = path.resolve(rootDir, 'dist');
const STABLE_VERSION = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/;

const assertStableVersion = (version: string): void => {
  if (!STABLE_VERSION.test(version)) {
    throw new Error(`Invalid semantic version: ${version}`);
  }
};

export const validateReleaseVersion = (
  target: string,
  projectVersion: string,
  releasedVersions: readonly string[],
): void => {
  assertStableVersion(target);
  assertStableVersion(projectVersion);
  for (const version of releasedVersions) assertStableVersion(version);

  if (semver.order(target, projectVersion) < 0) {
    throw new Error(
      `Release version ${target} is older than project version ${projectVersion}`,
    );
  }

  const latestRelease = releasedVersions.reduce<string | undefined>(
    (latest, version) =>
      !latest || semver.order(version, latest) > 0 ? version : latest,
    undefined,
  );
  if (latestRelease && semver.order(target, latestRelease) < 0) {
    throw new Error(
      `Release version ${target} is older than latest Appcast version ${latestRelease}`,
    );
  }
};

// A release pull request may not repeat a listed version or start before the previous release reaches the Appcast.
export const validateNewRelease = (
  target: string,
  projectVersion: string,
  releasedVersions: readonly string[],
): void => {
  if (releasedVersions.includes(target)) {
    throw new Error(`Version ${target} is already in the Appcast`);
  }
  if (
    target !== projectVersion &&
    releasedVersions.length > 0 &&
    !releasedVersions.includes(projectVersion)
  ) {
    throw new Error(
      `Release ${projectVersion} has not reached the Appcast; merge its Appcast pull request first`,
    );
  }
};

export const formatDevelopmentVersion = (
  releaseVersion: string,
  build: number,
): string => {
  assertStableVersion(releaseVersion);
  if (!Number.isSafeInteger(build) || build < 0) {
    throw new Error(`Invalid development build: ${build}`);
  }
  return `${releaseVersion}dev${build}`;
};

async function updateProjectVersion(version: string): Promise<void> {
  const projectFiles = await Promise.all(
    ['package.json', 'public/info.json'].map(async (relativePath) => {
      const filePath = path.resolve(rootDir, relativePath);
      const source = await Bun.file(filePath).text();
      const data = JSON.parse(source) as Record<string, unknown>;
      if (typeof data.version !== 'string') {
        throw new Error(`${relativePath} has no string version field`);
      }
      return { filePath, source, version: data.version };
    }),
  );
  const projectVersions = new Set(projectFiles.map((file) => file.version));
  if (projectVersions.size !== 1) {
    throw new Error('package.json and public/info.json versions do not match');
  }

  const appcastFile = Bun.file(path.resolve(rootDir, 'appcast.json'));
  const releasedVersions = (await appcastFile.exists())
    ? ((await appcastFile.json()) as Appcast).versions.map(
        (release) => release.version,
      )
    : [];
  validateReleaseVersion(version, projectFiles[0].version, releasedVersions);
  validateNewRelease(version, projectFiles[0].version, releasedVersions);

  for (const { filePath, source } of projectFiles) {
    await Bun.write(
      filePath,
      source.replace(/("version"\s*:\s*")[^"]*(")/, `$1${version}$2`),
    );
  }
}

async function buildAndCheck() {
  console.log('Building plugin...');
  await $`bun run build`.cwd(rootDir);
  await $`bun run check:runtime`.cwd(rootDir);
}

async function packagePlugin(archiveVersion: string): Promise<string> {
  const packageName = `openai-translator-${archiveVersion}.bobplugin`;
  const packagePath = path.join(distDir, packageName);
  let info: Bun.BunFile | string = Bun.file(path.join(distDir, 'info.json'));

  if (archiveVersion === 'dev') {
    const metadata = (await info.json()) as Record<string, unknown>;
    if (typeof metadata.version !== 'string') {
      throw new Error('dist/info.json has no string version field');
    }
    metadata.version = formatDevelopmentVersion(metadata.version, Date.now());
    info = `${JSON.stringify(metadata, null, 2)}\n`;
  }

  console.log(`Creating package: ${packageName}...`);
  await Bun.Archive.write(
    packagePath,
    {
      'main.js': Bun.file(path.join(distDir, 'main.js')),
      'info.json': info,
      'icon.png': Bun.file(path.join(distDir, 'icon.png')),
    },
    { format: 'zip' },
  );
  return packagePath;
}

async function updateAppcast(
  version: string,
  desc: string,
  packagePath: string,
): Promise<void> {
  const packageFile = Bun.file(packagePath);
  if (!(await packageFile.exists())) {
    throw new Error(`Release file does not exist: ${packagePath}`);
  }

  const fileContent = await packageFile.arrayBuffer();
  const hasher = new Bun.CryptoHasher('sha256');
  hasher.update(fileContent);
  const fileHash = hasher.digest('hex');

  const pluginInfo = (await Bun.file(
    path.resolve(rootDir, 'public/info.json'),
  ).json()) as {
    identifier: string;
    minBobVersion: string;
    version: string;
  };
  const packageInfo = (await Bun.file(
    path.resolve(rootDir, 'package.json'),
  ).json()) as { version: string };
  if (pluginInfo.version !== version || packageInfo.version !== version) {
    throw new Error(
      `Release package version ${version} does not match project metadata`,
    );
  }
  const appcastPath = path.resolve(rootDir, 'appcast.json');
  const appcastFile = Bun.file(appcastPath);
  let appcast: Appcast;

  if (await appcastFile.exists()) {
    const content = await appcastFile.text();
    appcast = JSON.parse(content);
  } else {
    appcast = {
      identifier: pluginInfo.identifier,
      versions: [],
    };
  }
  validateReleaseVersion(
    version,
    pluginInfo.version,
    appcast.versions.map((release) => release.version),
  );
  appcast.identifier = pluginInfo.identifier;

  const existingRelease = appcast.versions.find(
    (release) => release.version === version,
  );
  const versionInfo: VersionInfo = {
    version,
    desc: desc.trim(),
    sha256: fileHash,
    url: `https://github.com/nextai-translator/bob-plugin-openai-translator/releases/download/v${version}/openai-translator-${version}.bobplugin`,
    minBobVersion: pluginInfo.minBobVersion,
    timestamp: existingRelease?.timestamp ?? Date.now(),
  };
  appcast.versions = [
    versionInfo,
    ...appcast.versions.filter((release) => release.version !== version),
  ];

  await Bun.write(appcastPath, `${JSON.stringify(appcast, null, 2)}\n`);

  console.log(`Appcast updated for version ${version}`);
}

if (import.meta.main) {
  const command = process.argv[2];

  try {
    switch (command) {
      case 'release': {
        const version = process.argv[3];
        const notes = process.argv[4];

        if (!version || !notes?.trim()) {
          console.error('Usage: bun run release <version> <notes>');
          process.exit(1);
        }

        await updateProjectVersion(version);
        await Bun.write(
          path.resolve(rootDir, 'release-notes.json'),
          `${JSON.stringify({ version, notes: notes.trim() }, null, 2)}\n`,
        );
        await buildAndCheck();
        const packagePath = await packagePlugin(version);
        console.log(`Release package created: ${packagePath}`);
        break;
      }
      case 'appcast': {
        const version = process.argv[3];
        const desc = process.argv[4];

        if (!version || !desc?.trim()) {
          console.error(
            'Usage: bun scripts/package.mts appcast <version> <description>',
          );
          process.exit(1);
        }

        await updateAppcast(
          version,
          desc,
          path.join(distDir, `openai-translator-${version}.bobplugin`),
        );
        break;
      }
      case undefined: {
        await buildAndCheck();
        const packagePath = await packagePlugin('dev');
        console.log(`Development package created: ${packagePath}`);
        await $`open -R ${packagePath}`;
        break;
      }
      default:
        console.error(`Unknown command: ${command}`);
        process.exit(1);
    }
  } catch (error) {
    console.error('Error:', (error as Error).message);
    process.exit(1);
  }
}
