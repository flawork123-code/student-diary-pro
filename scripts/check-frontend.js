const fs = require('node:fs');
const vm = require('node:vm');
const html = fs.readFileSync('public/index.html', 'utf8');
const scripts = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].filter((match) => match[1].trim());
if (!scripts.length) throw new Error('Inline application scripts were not found.');
scripts.forEach((match, index) => {
  new vm.Script(match[1], { filename: `public/index.html:inline-script-${index + 1}` });
});
console.log(`Frontend inline JavaScript syntax: OK (${scripts.length} scripts)`);
