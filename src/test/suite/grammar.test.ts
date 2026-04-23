import * as assert from 'assert';
import * as path from 'path';
import * as fs from 'fs';
import * as vsctm from 'vscode-textmate';
import * as oniguruma from 'vscode-oniguruma';

function findProjectRoot(): string {
    let dir = __dirname;
    while (dir !== path.dirname(dir)) {
        if (fs.existsSync(path.join(dir, 'package.json'))) return dir;
        dir = path.dirname(dir);
    }
    return __dirname;
}

const projectRoot = findProjectRoot();
const wasmPath = path.resolve(projectRoot, 'node_modules/vscode-oniguruma/release/onig.wasm');

let registry: vsctm.Registry;
let grammar: vsctm.IGrammar;

async function initGrammar(): Promise<vsctm.IGrammar> {
    if (grammar) return grammar;
    const wasmBin = fs.readFileSync(wasmPath).buffer;
    await oniguruma.loadWASM(wasmBin as ArrayBuffer);
    registry = new vsctm.Registry({
        onigLib: Promise.resolve({
            createOnigScanner(sources: string[]) { return new oniguruma.OnigScanner(sources); },
            createOnigString(s: string) { return new oniguruma.OnigString(s); },
        }),
        loadGrammar: async (scopeName: string) => {
            if (scopeName === 'source.p4') {
                const grammarPath = path.resolve(projectRoot, 'syntaxes/p4.tmLanguage.json');
                const content = fs.readFileSync(grammarPath, 'utf-8');
                return vsctm.parseRawGrammar(content, grammarPath);
            }
            return null;
        },
    });
    const g = await registry.loadGrammar('source.p4');
    if (!g) throw new Error('Failed to load grammar');
    grammar = g;
    return grammar;
}

function tokenizeLine(g: vsctm.IGrammar, line: string, prevState?: vsctm.StateStack): { tokens: vsctm.IToken[]; state: vsctm.StateStack } {
    const result = g.tokenizeLine(line, prevState ?? vsctm.INITIAL);
    return { tokens: result.tokens, state: result.ruleStack };
}

function scopesOf(g: vsctm.IGrammar, line: string): { text: string; scopes: string[] }[] {
    const { tokens } = tokenizeLine(g, line);
    return tokens.map(t => ({
        text: line.substring(t.startIndex, t.endIndex),
        scopes: t.scopes,
    }));
}

function hasScope(items: { text: string; scopes: string[] }[], text: string, scope: string): boolean {
    return items.some(i => i.text.includes(text) && i.scopes.some(s => s.includes(scope)));
}

suite('TextMate Grammar', () => {
    suiteSetup(async () => {
        await initGrammar();
    });

    test('highlights P4 control keywords', () => {
        const items = scopesOf(grammar, 'if (x) return; else exit;');
        assert.ok(hasScope(items, 'if', 'keyword.control'));
        assert.ok(hasScope(items, 'return', 'keyword.control'));
        assert.ok(hasScope(items, 'else', 'keyword.control'));
        assert.ok(hasScope(items, 'exit', 'keyword.control'));
    });

    test('highlights transition and select', () => {
        const items = scopesOf(grammar, 'transition select(x) {');
        assert.ok(hasScope(items, 'transition', 'keyword.control'));
        assert.ok(hasScope(items, 'select', 'keyword.control'));
    });

    test('highlights parser/control/action/table/state/extern', () => {
        for (const kw of ['parser', 'control', 'action', 'table', 'state', 'extern', 'package']) {
            const items = scopesOf(grammar, `${kw} foo {`);
            assert.ok(hasScope(items, kw, 'keyword.other'), `${kw} should be keyword.other`);
        }
    });

    test('highlights storage types', () => {
        for (const kw of ['header', 'header_union', 'struct', 'enum', 'typedef', 'type']) {
            const items = scopesOf(grammar, `${kw} mytype {`);
            assert.ok(hasScope(items, kw, 'storage.type'), `${kw} should be storage.type`);
        }
    });

    test('highlights builtin types', () => {
        for (const kw of ['bit', 'int', 'varbit', 'bool', 'void', 'error', 'string']) {
            const items = scopesOf(grammar, `${kw} x;`);
            assert.ok(hasScope(items, kw, 'storage.type.builtin'), `${kw} should be storage.type.builtin`);
        }
    });

    test('highlights storage modifiers', () => {
        for (const kw of ['const', 'in', 'out', 'inout', 'abstract']) {
            const items = scopesOf(grammar, `${kw} bit<8> x;`);
            assert.ok(hasScope(items, kw, 'storage.modifier'), `${kw} should be storage.modifier`);
        }
    });

    test('highlights constant language values', () => {
        const items = scopesOf(grammar, 'true false accept reject default NoAction');
        assert.ok(hasScope(items, 'true', 'constant.language'));
        assert.ok(hasScope(items, 'false', 'constant.language'));
        assert.ok(hasScope(items, 'accept', 'constant.language'));
        assert.ok(hasScope(items, 'reject', 'constant.language'));
        assert.ok(hasScope(items, 'default', 'constant.language'));
        assert.ok(hasScope(items, 'NoAction', 'constant.language'));
    });

    test('highlights match types', () => {
        for (const kw of ['exact', 'ternary', 'lpm', 'range', 'optional', 'selector']) {
            const items = scopesOf(grammar, `hdr.field : ${kw};`);
            assert.ok(hasScope(items, kw, 'support.type.match'), `${kw} should be support.type.match`);
        }
    });

    test('highlights sized literals', () => {
        const items = scopesOf(grammar, '32w0xFFFF 8w0b1010 16s255 4w0d10');
        assert.ok(hasScope(items, '32', 'constant.numeric.width'));
        assert.ok(hasScope(items, 'w', 'storage.modifier.signedness'));
        assert.ok(hasScope(items, '0xFFFF', 'constant.numeric.value'));
        assert.ok(hasScope(items, 's', 'storage.modifier.signedness'));
        assert.ok(hasScope(items, '255', 'constant.numeric.value'));
    });

    test('highlights number literals', () => {
        const items = scopesOf(grammar, '0xFF 0b1010 0o17 42');
        assert.ok(hasScope(items, '0xFF', 'constant.numeric'));
        assert.ok(hasScope(items, '0b1010', 'constant.numeric'));
        assert.ok(hasScope(items, '0o17', 'constant.numeric'));
        assert.ok(hasScope(items, '42', 'constant.numeric'));
    });

    test('highlights strings', () => {
        const items = scopesOf(grammar, '"hello world"');
        assert.ok(hasScope(items, 'hello world', 'string.quoted.double'));
    });

    test('highlights line comments', () => {
        const items = scopesOf(grammar, '// this is a comment');
        assert.ok(hasScope(items, '//', 'comment.line.double-slash'));
    });

    test('highlights preprocessor directives', () => {
        const items = scopesOf(grammar, '#include <core.p4>');
        assert.ok(hasScope(items, '#include', 'keyword.control.directive.include'));
        assert.ok(hasScope(items, '<core.p4>', 'string.quoted.include'));
    });

    test('highlights preprocessor with double-quote include', () => {
        const items = scopesOf(grammar, '#include "headers.p4"');
        assert.ok(hasScope(items, '#include', 'keyword.control.directive.include'));
        assert.ok(hasScope(items, '"headers.p4"', 'string.quoted.include'));
    });

    test('highlights preprocessor define/ifdef/etc', () => {
        for (const dir of ['define', 'ifdef', 'ifndef', 'endif', 'else', 'pragma']) {
            const items = scopesOf(grammar, `#${dir} FOO`);
            assert.ok(hasScope(items, `#${dir}`, 'keyword.control.directive'), `#${dir} should be keyword.control.directive`);
        }
    });

    test('highlights annotations without args', () => {
        const items = scopesOf(grammar, '@hidden');
        assert.ok(hasScope(items, 'hidden', 'entity.name.annotation'));
    });

    test('highlights annotations with args', () => {
        const items = scopesOf(grammar, '@name("foo")');
        assert.ok(hasScope(items, 'name', 'entity.name.annotation'));
    });

    test('highlights P4-specific operators', () => {
        const items1 = scopesOf(grammar, 'a &&& b');
        assert.ok(hasScope(items1, '&&&', 'keyword.operator.match'));

        const items2 = scopesOf(grammar, 'a |+| b');
        assert.ok(hasScope(items2, '|+|', 'keyword.operator.saturating'));

        const items3 = scopesOf(grammar, 'a |-| b');
        assert.ok(hasScope(items3, '|-|', 'keyword.operator.saturating'));

        const items4 = scopesOf(grammar, '1..10');
        assert.ok(hasScope(items4, '..', 'keyword.operator.match'));

        const items5 = scopesOf(grammar, 'a ++ b');
        assert.ok(hasScope(items5, '++', 'keyword.operator.concat'));
    });

    test('highlights action definition names', () => {
        const items = scopesOf(grammar, 'action drop() {');
        assert.ok(hasScope(items, 'drop', 'entity.name.function'));
    });

    test('highlights method calls', () => {
        const items = scopesOf(grammar, 'pkt.extract(hdr)');
        assert.ok(hasScope(items, 'extract', 'entity.name.function'));
    });

    test('highlights state declaration name as tag', () => {
        const items = scopesOf(grammar, 'state parse_ethernet {');
        assert.ok(hasScope(items, 'parse_ethernet', 'entity.name.tag'));
    });

    test('highlights table declaration name as tag', () => {
        const items = scopesOf(grammar, 'table ipv4_lpm {');
        assert.ok(hasScope(items, 'ipv4_lpm', 'entity.name.tag'));
    });

    test('highlights table properties', () => {
        for (const kw of ['key', 'actions', 'default_action', 'entries', 'size']) {
            const items = scopesOf(grammar, `${kw} = {`);
            assert.ok(hasScope(items, kw, 'keyword.other.table-property'), `${kw} should be keyword.other.table-property`);
        }
    });

    test('highlights bit<N> type with width', () => {
        const items = scopesOf(grammar, 'bit<32> x;');
        assert.ok(hasScope(items, 'bit', 'storage.type.builtin'));
        assert.ok(hasScope(items, '32', 'constant.numeric'));
    });

    test('highlights header type declaration name', () => {
        const items = scopesOf(grammar, 'header ethernet_t {');
        assert.ok(hasScope(items, 'ethernet_t', 'entity.name.type'));
    });

    test('highlights struct type declaration name', () => {
        const items = scopesOf(grammar, 'struct metadata_t {');
        assert.ok(hasScope(items, 'metadata_t', 'entity.name.type'));
    });
});
