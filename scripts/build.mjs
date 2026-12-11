import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const rootDir = path.resolve(__dirname, '..');
const publicDir = path.join(rootDir, 'public');
const distDir = path.join(rootDir, 'dist');

const rootFiles = ['index.html', 'styles.css', 'game.js'];

fs.rmSync(distDir, { recursive: true, force: true });
fs.mkdirSync(distDir, { recursive: true });

for (const file of rootFiles) {
  const src = path.join(rootDir, file);
  const dest = path.join(distDir, file);
  if (!fs.existsSync(src)) {
    throw new Error(`Missing required source file: ${file}`);
  }
  fs.copyFileSync(src, dest);
}

if (fs.existsSync(publicDir)) {
  fs.cpSync(publicDir, distDir, { recursive: true, force: true });
}

const requiredOutputs = [
  'index.html',
  'styles.css',
  'game.js',
  'manifest.webmanifest',
  'sw.js',
  'icon.svg',
  'pwa-192x192.png',
  'pwa-512x512.png',
  'pwa-maskable-512x512.png',
  'apple-touch-icon.png'
];

const missing = requiredOutputs.filter((file) => !fs.existsSync(path.join(distDir, file)));
if (missing.length > 0) {
  throw new Error(`Build output incomplete. Missing: ${missing.join(', ')}`);
}

console.log(`Built Stick Duel static bundle into dist/ (${requiredOutputs.length} core files).`);
