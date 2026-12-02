const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const test = require('node:test');

const root = join(__dirname, '..', '..');
const readJson = (path) => JSON.parse(readFileSync(join(root, path), 'utf8'));

test('Release B verification runs on Node.js 22.x', () => {
  assert.equal(process.versions.node.split('.')[0], '22');
  assert.equal(readJson('package.json').engines.node, '22.x');
  assert.equal(readJson('apps/web/package.json').engines.node, '22.x');

  const workflow = readFileSync(join(root, '.github/workflows/ci.yml'), 'utf8');
  assert.match(workflow, /node-version:\s*22\b/);

  const dockerfile = readFileSync(join(root, 'Dockerfile'), 'utf8');
  assert.match(dockerfile, /^FROM node:22-/m);
});

test('Vercel remains two standalone projects with no configured Cron', () => {
  const api = readJson('vercel.json');
  const web = readJson('apps/web/vercel.json');

  assert.equal(api.crons, undefined);
  assert.equal(web.crons, undefined);
  assert.ok(api.builds.some((build) => build.src === 'api/index.ts'));
  assert.equal(web.framework, 'nextjs');
});
