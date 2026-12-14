// A website that runs the tool and keeps the exercises itself (the NetClassics pages of the University of Zurich, with a
// database) connects to it through window.SyntaxStudioHost, without changing index.html. That only works as long as the
// names and the behaviour stay the same: these tests fail if an edit of index.html breaks the connection.
// If one of them fails after a change, please restore the part it names (README, "Connecting the tool to a website").
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8').replace(/\r\n/g, '\n');

// A top-level function of index.html, as text
function source(name) {
    const start = html.indexOf(`\nfunction ${name}(`);
    assert.ok(start !== -1, `function ${name} is in index.html`);
    return html.slice(start, html.indexOf('\n}\n', start) + 3);
}

// The three functions of the connection, run with stand-ins for the rest of the tool
function connection(host, studentPage = '<!DOCTYPE html>page') {
    const log = [];
    const context = vm.createContext({
        window: { SyntaxStudioHost: host },
        AppState: { lang: 'de', dirty: true },
        DOM: { btnHostSave: { style: { display: 'none' }, textContent: '' } },
        StorageManager: { restoreData: (data) => log.push(['open', data]), snapshot: () => ({ title: 'Caelio' }) },
        exportToStudent: (mode) => { log.push(['export', mode]); return studentPage; }
    });
    vm.runInContext(['openFromHost', 'updateHostButton', 'saveToHost'].map(source).join('\n'), context);
    return { context, log, call: (name) => vm.runInContext(name + '()', context) };
}

test('an exercise set by the site is opened in the editor', () => {
    const exercise = { title: 'Caelio', words: [] };
    const c = connection({ exercise, save: null });
    assert.equal(c.call('openFromHost'), true);
    assert.deepEqual(c.log, [['open', exercise]]);
    assert.equal(c.context.AppState.dirty, false);
});

test('without a site, or without an exercise, the tool starts as usual', () => {
    for (const host of [undefined, { exercise: null, save: null }]) {
        const c = connection(host);
        assert.equal(c.call('openFromHost'), false);
        assert.deepEqual(c.log, []);
    }
});

test('the extra button appears only when the site offers saving, in the language of the tool', () => {
    const c = connection({ exercise: null, save: { label: { de: 'Speichern bei uns', en: 'Save with us' }, run() {} } });
    c.call('updateHostButton');
    assert.deepEqual({ ...c.context.DOM.btnHostSave }, { style: { display: '' }, textContent: 'Speichern bei uns' });
    c.context.AppState.lang = 'en'; c.call('updateHostButton');
    assert.equal(c.context.DOM.btnHostSave.textContent, 'Save with us');

    const none = connection(undefined); none.call('updateHostButton');
    assert.equal(none.context.DOM.btnHostSave.style.display, 'none');
});

test('the button hands over the project and the finished student page', () => {
    const got = [];
    const c = connection({ save: { label: {}, run: (...args) => got.push([...args, c.context.AppState.dirty]) } });
    c.call('saveToHost');
    assert.deepEqual(c.log, [['export', 'host']]);
    assert.deepEqual(JSON.parse(JSON.stringify(got)), [[{ title: 'Caelio' }, '<!DOCTYPE html>page', false]]);
});

test('nothing is handed over when the teacher cancels to check the word information', () => {
    const c = connection({ save: { label: {}, run: () => assert.fail('must not be called') } }, undefined);
    vm.runInContext('exportToStudent = () => undefined', c.context);
    c.call('saveToHost');
    assert.equal(c.context.AppState.dirty, true);
});

test('index.html uses the connection: at the start, for the button and for the student page', () => {
    assert.match(source('initApp'), /if \(!openFromHost\(\) && !openProjectFromLink\(\)\) StorageManager\.checkAutoSaveOnLoad\(\);/);
    assert.match(html, /<button [^>]*data-ref="btnHostSave"[^>]*><\/button>/);
    assert.match(html, /DOM\.btnHostSave\.addEventListener\('click', saveToHost\)/);
    assert.match(source('changeLanguage'), /updateHostButton\(\)/);
    assert.match(html, /const page = generateStudentHTML\([^\n]*\n    if \(forHost\) return page;/);
});

test('the page can be served from another address: own files are relative, help links follow <base>', () => {
    const head = html.slice(html.indexOf('<head>'), html.indexOf('</head>'));
    assert.ok(head.includes('<title id="page-title"'), 'the first <head> ... </head> is the one of the tool itself (the site adds its script there)');
    const own = [...head.matchAll(/<script src="([^"]+)"/g)].map(m => m[1]).filter(src => !/^https:/.test(src));
    assert.ok(own.length > 0 && own.every(src => src.startsWith('src/')), own.join(', '));
    assert.match(html, /const HELP_BASE = \$\{forScript\([^\n]*new URL\('\.', document\.baseURI\)/);
});
