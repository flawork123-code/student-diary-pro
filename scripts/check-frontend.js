const fs = require('node:fs');
const vm = require('node:vm');
const html = fs.readFileSync('public/index.html', 'utf8');
const scriptTags = [...html.matchAll(/<script([^>]*)>([\s\S]*?)<\/script>/g)];
const checked = [];
for (const [index, match] of scriptTags.entries()) {
  const source = /src="([^"]+)"/.exec(match[1]);
  if (source) {
    if (!source[1].startsWith('/js/')) continue;
    const file = `public${source[1]}`;
    if (!fs.existsSync(file)) throw new Error(`Frontend module was not found: ${file}`);
    new vm.Script(fs.readFileSync(file, 'utf8'), { filename: file });
    checked.push(file);
  } else if (match[2].trim()) {
    new vm.Script(match[2], { filename: `public/index.html:inline-script-${index + 1}` });
    checked.push(`index.html:inline-script-${index + 1}`);
  }
}
if (!checked.length) throw new Error('Frontend scripts were not found.');
for (const file of fs.readdirSync('public/js').filter(name => name.endsWith('.js'))) {
  const path = `public/js/${file}`;
  if (!checked.includes(path)) {
    new vm.Script(fs.readFileSync(path, 'utf8'), { filename: path });
    checked.push(path);
  }
}
for (const style of [...html.matchAll(/<link[^>]+href="(\/css\/[^"]+)"/g)].map(match => `public${match[1]}`)) {
  if (!fs.existsSync(style)) throw new Error(`Frontend stylesheet was not found: ${style}`);
}
if (html.includes('<style')) throw new Error('Inline styles were found in index.html.');
if (/<script>\s*'use strict';/.test(html)) throw new Error('Inline application script was found in index.html.');
console.log(`Frontend JavaScript syntax: OK (${checked.length} files)`);
for (const file of checked) console.log(`  ${file}`);
