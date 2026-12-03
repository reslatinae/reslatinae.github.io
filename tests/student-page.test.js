// The student page must show an exercise's text as text. A word, a label, a hint, a colour or a link id that contains
// markup ("<img ...>", "</script>") must never be read as markup or code - neither in the page the tool builds
// (generateStudentHTML in index.html) nor in the page's own script, which sits in index.html as a template.
// Three guards, none of which needs a browser:
//   1. LatinCore.jsonForScript(): the form in which values are written into the page's <script> block.
//   2. A look at the source: that <script> block is filled with nothing but jsonForScript(...) values. If you add a
//      value there, write it as ${forScript(value)}; this test fails for anything else.
//   3. The parts of the student page that turn exercise text into HTML (planEsc, teacherMd, gWords, the answer menu,
//      the chips of the translation plan) are taken out of the template and run here, with stand-ins for the page.
//      If one of these functions is renamed, the test says so: then update the name below.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const L = require('../src/latin-core.js');

const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
const LS = String.fromCharCode(0x2028), PS = String.fromCharCode(0x2029); // the two "line separator" characters

// --- 1. jsonForScript ---------------------------------------------------------
test('jsonForScript leaves no "<" in its output, so nothing can end the script block or open a comment', () => {
    for (const value of ['</script><script>alert(1)</script>', '<!--<script>', { 'K</script>': '#fff' }, ['a<b', { deep: ['<'] }]]) {
        assert.ok(!L.jsonForScript(value).includes('<'), JSON.stringify(value));
    }
    assert.equal(L.jsonForScript('</script>'), '"\\u003c/script>"');
});
test('jsonForScript escapes the two line separators', () => {
    const out = L.jsonForScript('a' + LS + 'b' + PS + 'c');
    assert.ok(!out.includes(LS) && !out.includes(PS));
    assert.equal(out, '"a\\u2028b\\u2029c"');
});
test('jsonForScript gives back exactly the same value, read as JSON or run as JavaScript', () => {
    const value = { 'Subjekt': '#4ade80', 'K</script><!--': 'x' + LS + PS, list: [1, 2.5, true, null, '<b>fett</b>'], nested: { de: { instr: 'Text <br><strong>wichtig</strong>' } } };
    const out = L.jsonForScript(value);
    assert.deepEqual(JSON.parse(out), value);
    assert.deepEqual(new Function('return ' + out)(), value);
});
test('jsonForScript is plain JSON when there is nothing to escape, and handles values that are not objects', () => {
    const value = { a: 1, b: ['x', 'ā ē', "it's"], c: { d: null } };
    assert.equal(L.jsonForScript(value), JSON.stringify(value));
    assert.equal(L.jsonForScript('de'), '"de"');
    assert.equal(L.jsonForScript(true), 'true');
    assert.equal(L.jsonForScript(undefined), 'undefined');
});

// --- 2. the <script> block of the exported page --------------------------------
// The text of ${...} expressions in a piece of a template string (braces are counted, so objects inside are fine).
function interpolations(text) {
    const out = [];
    for (let i = text.indexOf('${'); i !== -1; i = text.indexOf('${', i)) {
        let depth = 1, j = i + 2;
        while (j < text.length && depth > 0) { if (text[j] === '{') depth++; else if (text[j] === '}') depth--; j++; }
        out.push(text.slice(i + 2, j - 1).trim()); i = j;
    }
    return out;
}
test('generateStudentHTML writes values into the page\'s script block only through jsonForScript', () => {
    const start = html.indexOf('function generateStudentHTML('), end = html.indexOf('function generateExerciseHTML(');
    assert.ok(start !== -1 && end > start, 'generateStudentHTML found in index.html');
    const fn = html.slice(start, end);
    assert.match(fn, /const forScript = LatinCore\.jsonForScript;/);
    // inside the template string the closing tag is written "<\/script>", so the tool's own script does not end there
    const blocks = [...fn.matchAll(/<script>([\s\S]*?)<\\\/script>/g)].map(m => m[1]);
    assert.equal(blocks.length, 2, 'two script blocks: the values, then the page\'s own script');
    const found = blocks.flatMap(interpolations);
    assert.ok(found.length >= 12, 'the values of the page are there (' + found.length + ' found)');
    // the page's own script (a fixed template) and one fixed piece of code; everything else is a value
    const fixed = ['STUDENT_PAGE_JS', 'PREVIEW_BUILD ? " + \'_preview\'" : \'\''];
    const unsafe = found.filter(x => !fixed.includes(x) && !/^forScript\([\s\S]*\)$/.test(x));
    assert.deepEqual(unsafe, []);
});

// --- 3. the student page's own helpers ------------------------------------------
const tplStart = html.indexOf('id="template-student-js"');
const template = html.slice(tplStart, html.indexOf('</script>', tplStart));
// The source of a function of the template, from "function name(" to its closing brace.
function pick(name) {
    const at = template.indexOf('function ' + name + '(');
    assert.ok(at !== -1, 'the student page template has a function ' + name + '() (renamed? then update tests/student-page.test.js)');
    let j = template.indexOf('{', at), depth = 0;
    do { if (template[j] === '{') depth++; else if (template[j] === '}') depth--; j++; } while (depth > 0 && j < template.length);
    return template.slice(at, j);
}
const page = vm.runInNewContext([pick('planEsc'), pick('teacherMd'), pick('gWordsText'), pick('gWords')].join('\n') + '\n({ planEsc, teacherMd, gWordsText, gWords })');
// A stand-in for a block of the exercise: all gWords() needs is the text of its words.
const block = (words) => ({ classList: { contains: () => false }, querySelectorAll: () => words.map(w => ({ textContent: w })) });
const MARKUP = '<img src=x onerror=alert(1)>';

test('planEsc turns text into HTML that shows the same text', () => {
    assert.equal(page.planEsc('a < b & "c" > d'), 'a &lt; b &amp; &quot;c&quot; &gt; d');
    assert.equal(page.planEsc(null), '');
    assert.equal(page.planEsc('Präpositionale Bestimmung'), 'Präpositionale Bestimmung');
});
test('a teacher\'s hint or explanation is shown as text; *word* still becomes italics', () => {
    const out = page.teacherMd('Achte auf *hostes*: ' + MARKUP + ' und "Anführungszeichen"');
    assert.ok(!out.includes('<img'), out);
    assert.ok(out.includes('<i class="la">hostes</i>'), out);
    assert.ok(out.includes('&lt;img src=x onerror=alert(1)&gt;') && out.includes('&quot;Anführungszeichen&quot;'), out);
    assert.equal(page.teacherMd('Der Akkusativ weist auf *videt* voraus.'), 'Der Akkusativ weist auf <i class="la">videt</i> voraus.');
});
test('the words of a block are escaped for the hint texts, and plain for the translation plan', () => {
    const b = block(['arma', MARKUP, 'virum"que', ',', 'cano']);
    assert.equal(page.gWordsText(b, 5), 'arma ' + MARKUP + ' virum"que cano');
    assert.equal(page.gWords(b, 5), 'arma &lt;img src=x onerror=alert(1)&gt; virum&quot;que cano');
    assert.equal(page.gWords(block(['arma', 'virumque', 'cano', 'Troiae']), 2), 'arma virumque …');
});
test('the answer menu shows a label as text, with its shortcut letter underlined', () => {
    // stand-ins for the menu buttons; updateStudentShortcuts() writes their innerHTML
    const menu = (labels) => {
        const btns = labels.map(l => ({ dataset: { val: l }, innerHTML: '' }));
        vm.runInNewContext('let labelShortcuts = {}; const SHORTCUTS = { Subjekt: "s" };\n' + pick('planEsc') + '\n' + pick('updateStudentShortcuts') + '\nupdateStudentShortcuts();', { document: { querySelectorAll: () => btns } });
        return btns.map(b => b.innerHTML);
    };
    const label = MARKUP + ' "Etikett"';
    const [plain, odd] = menu(['Subjekt', label]);
    assert.equal(plain, '<u>S</u>ubjekt');
    assert.ok(!odd.includes('<img'), odd);
    assert.equal(odd.replace(/<\/?u>/g, ''), page.planEsc(label)); // apart from the underline, it is the label as text
    // with more labels than free letters, the last ones get no shortcut: just the label
    const many = menu(Array.from({ length: 24 }, (_, i) => 'Funktion ' + (i + 1)).concat([label]));
    assert.equal(many[many.length - 1], page.planEsc(label));
});
test('a colour of the exercise stays inside the style of a translation-plan chip', () => {
    const chip = (item, colors) => vm.runInNewContext(
        'const colors = ' + JSON.stringify(colors) + '; const labelMap = {}; const currentLang = "de";\n' +
        'function gT() { return { noSubj: "", toUnit: (n) => String(n), asDass: "", asClause: "", moved: "" }; }\n' +
        [pick('planEsc'), pick('gCanon'), pick('gDisp'), pick('planChip')].join('\n') + '\nplanChip(' + JSON.stringify(item) + ')');
    assert.match(chip({ label: 'Subjekt', text: 'arma' }, { Subjekt: '#4ade80' }), /style="border-left-color:#4ade80">/);
    const broken = chip({ label: 'Subjekt', text: 'arma ' + MARKUP }, { Subjekt: '#4ade80" onmouseover="alert(1)' });
    assert.ok(!/" onmouseover=/.test(broken) && !broken.includes('<img'), broken);
    assert.match(broken, /style="border-left-color:#4ade80&quot; onmouseover=&quot;alert\(1\)">/);
    assert.match(chip({ label: 'Subjekt', text: 'arma' }, { Subjekt: '#4ade80;background:url(//example.org/x)' }), /style="border-left-color:#4ade80background:url\(\/\/example\.org\/x\)">/);
});
