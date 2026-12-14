const fs = require('fs');
const path = require('path');
const manifest = require('../manifest.json');

const exists = (file) => fs.existsSync(path.join(__dirname, '..', file));

test('every file the manifest points to exists', () => {
  const files = [
    manifest.background.service_worker,
    manifest.options_page,
    ...manifest.content_scripts.flatMap((c) => [...(c.js || []), ...(c.css || [])]),
    ...Object.values(manifest.icons),
    ...Object.values(manifest.action.default_icon),
  ];
  files.forEach((file) => expect([file, exists(file)]).toEqual([file, true]));
});

test('the service worker does not need a config.js file anymore', () => {
  expect(fs.readFileSync(path.join(__dirname, '..', 'background.js'), 'utf8')).not.toMatch(/importScripts/);
});

test('no stylesheet is injected into every website', () => {
  manifest.content_scripts.forEach((c) => expect(c.css || []).toEqual([]));
});
