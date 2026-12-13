import { register } from 'node:module';

const hooksSource = `
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const rootDir = ${JSON.stringify(process.cwd())};

function resolveAppBaseDir() {
  const candidates = [
    rootDir,
    path.join(rootDir, 'apps/admin'),
  ];
  for (const dir of candidates) {
    if (fs.existsSync(path.join(dir, 'lib')) && fs.existsSync(path.join(dir, 'src'))) {
      return dir;
    }
  }
  return rootDir;
}

const appDir = resolveAppBaseDir();

function tryResolveFile(basePath) {
  const candidates = [
    basePath,
    basePath + '.ts',
    basePath + '.tsx',
    basePath + '.js',
    basePath + '.mjs',
    path.join(basePath, 'index.ts'),
    path.join(basePath, 'index.tsx'),
    path.join(basePath, 'index.js'),
  ];
  for (const candidate of candidates) {
    if (fs.existsSync(candidate) && fs.statSync(candidate).isFile()) {
      return pathToFileURL(candidate).href;
    }
  }
  return null;
}

export async function resolve(specifier, context, nextResolve) {
  if (specifier === 'server-only') {
    return {
      shortCircuit: true,
      url: 'data:text/javascript,export default {};',
    };
  }

  if (specifier.startsWith('@/')) {
    const sub = specifier.slice(2);
    const resolved =
      tryResolveFile(path.join(appDir, sub)) ??
      tryResolveFile(path.join(appDir, 'src', sub));
    if (resolved) {
      return { shortCircuit: true, url: resolved };
    }
  }

  if (specifier.startsWith('@buildx/')) {
    const sub = specifier.slice('@buildx/'.length);
    const resolved = tryResolveFile(path.join(appDir, 'src/adapters', sub));
    if (resolved) {
      return { shortCircuit: true, url: resolved };
    }
  }

  if ((specifier.startsWith('./') || specifier.startsWith('../')) && context.parentURL?.startsWith('file:')) {
    const parentDir = path.dirname(fileURLToPath(context.parentURL));
    const resolved = tryResolveFile(path.resolve(parentDir, specifier));
    if (resolved) {
      return { shortCircuit: true, url: resolved };
    }
  }

  if ((specifier === 'next/headers' || specifier === 'next/server') && !specifier.endsWith('.js')) {
    return nextResolve(specifier + '.js', context);
  }

  return nextResolve(specifier, context);
}
`;

register('data:text/javascript;base64,' + Buffer.from(hooksSource, 'utf8').toString('base64'));
