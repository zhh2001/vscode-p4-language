// Must be first import — patches require('vscode')
import './mock-vscode';

import * as assert from 'assert';
import { tokenize } from '../../parser/tokenizer';
import { buildSymbolTable } from '../../parser/symbolTable';
import { checkBrackets } from '../../diagnostics/rules/brackets';
import { checkUnclosedComments } from '../../diagnostics/rules/unclosedComments';
import { checkUnclosedStrings } from '../../diagnostics/rules/unclosedStrings';
import { checkMissingSemicolons } from '../../diagnostics/rules/missingSemicolons';
import { checkLiterals } from '../../diagnostics/rules/literalRules';
import { checkTodoComments } from '../../diagnostics/rules/todoComments';

function runRule(fn: (...args: any[]) => any[], text: string): any[] {
    const tokens = tokenize(text);
    const st = buildSymbolTable(tokens);
    return fn(text, tokens, st);
}

suite('P4001: Bracket Matching', () => {
    test('reports unmatched closing brace', () => {
        const diags = runRule(checkBrackets, 'header h { } }');
        assert.strictEqual(diags.length, 1);
        assert.strictEqual(diags[0].code, 'P4001');
        assert.ok(diags[0].message.includes('Unmatched'));
    });

    test('reports unclosed opening brace', () => {
        const diags = runRule(checkBrackets, 'header h {');
        assert.strictEqual(diags.length, 1);
        assert.strictEqual(diags[0].code, 'P4001');
        assert.ok(diags[0].message.includes('Unclosed'));
    });

    test('reports mismatched bracket types', () => {
        const diags = runRule(checkBrackets, '{ [ ) }');
        assert.ok(diags.length > 0);
    });

    test('no error on balanced brackets', () => {
        const diags = runRule(checkBrackets, 'control C() { action a() { } table t { key = { } } }');
        assert.strictEqual(diags.length, 0);
    });

    test('no error on empty input', () => {
        const diags = runRule(checkBrackets, '');
        assert.strictEqual(diags.length, 0);
    });

    test('handles nested brackets correctly', () => {
        const diags = runRule(checkBrackets, '{ [ ( ) ] }');
        assert.strictEqual(diags.length, 0);
    });
});

suite('P4002: Unclosed Block Comments', () => {
    test('reports unclosed block comment', () => {
        const diags = runRule(checkUnclosedComments, '/* this is unclosed');
        assert.strictEqual(diags.length, 1);
        assert.strictEqual(diags[0].code, 'P4002');
        assert.ok(diags[0].message.includes('Unclosed block comment'));
    });

    test('reports unclosed multi-line block comment', () => {
        const diags = runRule(checkUnclosedComments, '/* line1\nline2\nline3');
        assert.strictEqual(diags.length, 1);
    });

    test('no error on closed block comment', () => {
        const diags = runRule(checkUnclosedComments, '/* this is closed */');
        assert.strictEqual(diags.length, 0);
    });

    test('no error on line comment', () => {
        const diags = runRule(checkUnclosedComments, '// this is fine');
        assert.strictEqual(diags.length, 0);
    });

    test('no error on multiple closed comments', () => {
        const diags = runRule(checkUnclosedComments, '/* a */ /* b */ /* c */');
        assert.strictEqual(diags.length, 0);
    });
});

suite('P4003: Unclosed Strings', () => {
    test('reports unclosed string', () => {
        const diags = runRule(checkUnclosedStrings, '@name("unclosed)');
        assert.strictEqual(diags.length, 1);
        assert.strictEqual(diags[0].code, 'P4003');
    });

    test('reports unclosed string at end of line', () => {
        const diags = runRule(checkUnclosedStrings, 'const string s = "hello\n');
        assert.strictEqual(diags.length, 1);
    });

    test('no error on closed string', () => {
        const diags = runRule(checkUnclosedStrings, '@name("valid_name")');
        assert.strictEqual(diags.length, 0);
    });

    test('no error on string with escape', () => {
        const diags = runRule(checkUnclosedStrings, '"hello \\"world\\""');
        assert.strictEqual(diags.length, 0);
    });

    test('no error when no strings present', () => {
        const diags = runRule(checkUnclosedStrings, 'bit<8> x;');
        assert.strictEqual(diags.length, 0);
    });
});

suite('P4004: Missing Semicolons', () => {
    test('reports missing semicolon on declaration', () => {
        const diags = runRule(checkMissingSemicolons, 'bit<8> x = 5\nbit<8> y = 6;');
        assert.ok(diags.some(d => d.code === 'P4004'), 'should report missing semicolon');
    });

    test('no error on properly terminated line', () => {
        const diags = runRule(checkMissingSemicolons, 'bit<8> x = 5;');
        assert.strictEqual(diags.filter((d: any) => d.code === 'P4004').length, 0);
    });

    test('no error on block-ending line', () => {
        const diags = runRule(checkMissingSemicolons, 'action a() {\n}');
        assert.strictEqual(diags.filter((d: any) => d.code === 'P4004').length, 0);
    });

    test('no error on control flow keyword line', () => {
        const diags = runRule(checkMissingSemicolons, 'if (x > 0)\nelse');
        assert.strictEqual(diags.filter((d: any) => d.code === 'P4004').length, 0);
    });

    test('no error on preprocessor line', () => {
        const diags = runRule(checkMissingSemicolons, '#include <core.p4>\n#define X 10');
        assert.strictEqual(diags.filter((d: any) => d.code === 'P4004').length, 0);
    });

    test('no error on annotation line', () => {
        const diags = runRule(checkMissingSemicolons, '@name("foo")\naction drop() {}');
        assert.strictEqual(diags.filter((d: any) => d.code === 'P4004').length, 0);
    });

    test('no error on label line (state:)', () => {
        const diags = runRule(checkMissingSemicolons, 'default:');
        assert.strictEqual(diags.filter((d: any) => d.code === 'P4004').length, 0);
    });

    test('no error on struct/header/parser declaration lines', () => {
        const diags = runRule(checkMissingSemicolons, 'header ethernet_t\nstruct meta_t\nparser MyParser(in bit<8> x)');
        assert.strictEqual(diags.filter((d: any) => d.code === 'P4004').length, 0);
    });

    test('no error on line ending with comma', () => {
        const diags = runRule(checkMissingSemicolons, 'bit<48> dstAddr,\nbit<48> srcAddr;');
        assert.strictEqual(diags.filter((d: any) => d.code === 'P4004').length, 0);
    });

    test('no error on line before opening brace', () => {
        const diags = runRule(checkMissingSemicolons, 'action drop()\n{');
        assert.strictEqual(diags.filter((d: any) => d.code === 'P4004').length, 0);
    });
});

suite('P4501/P4502: Literal Rules', () => {
    test('P4502: reports zero-width literal', () => {
        const diags = runRule(checkLiterals, '0w5');
        assert.strictEqual(diags.length, 1);
        assert.strictEqual(diags[0].code, 'P4502');
        assert.ok(diags[0].message.includes('Width 0'));
    });

    test('P4501: reports unsigned overflow', () => {
        const diags = runRule(checkLiterals, '4w16');
        assert.strictEqual(diags.length, 1);
        assert.strictEqual(diags[0].code, 'P4501');
        assert.ok(diags[0].message.includes('exceeds'));
    });

    test('P4501: reports signed overflow', () => {
        const diags = runRule(checkLiterals, '3s4');
        assert.strictEqual(diags.length, 1);
        assert.strictEqual(diags[0].code, 'P4501');
    });

    test('no error on valid unsigned literal', () => {
        const diags = runRule(checkLiterals, '4w15');
        assert.strictEqual(diags.length, 0);
    });

    test('no error on max unsigned value', () => {
        const diags = runRule(checkLiterals, '8w255');
        assert.strictEqual(diags.length, 0);
    });

    test('no error on valid signed literal', () => {
        const diags = runRule(checkLiterals, '8s127');
        assert.strictEqual(diags.length, 0);
    });

    test('no error on hex literal within range', () => {
        const diags = runRule(checkLiterals, '8w0xFF');
        assert.strictEqual(diags.length, 0);
    });

    test('reports hex literal out of range', () => {
        const diags = runRule(checkLiterals, '8w0x1FF');
        assert.strictEqual(diags.length, 1);
        assert.strictEqual(diags[0].code, 'P4501');
    });

    test('no error on binary literal within range', () => {
        const diags = runRule(checkLiterals, '4w0b1111');
        assert.strictEqual(diags.length, 0);
    });

    test('reports binary literal out of range', () => {
        const diags = runRule(checkLiterals, '4w0b10000');
        assert.strictEqual(diags.length, 1);
    });

    test('no error on regular number literals (no width)', () => {
        const diags = runRule(checkLiterals, '0xFF 42 0b1010');
        assert.strictEqual(diags.length, 0);
    });

    test('handles 32-bit max correctly', () => {
        const diags = runRule(checkLiterals, '32w0xFFFFFFFF');
        assert.strictEqual(diags.length, 0);
    });

    test('32-bit overflow', () => {
        const diags = runRule(checkLiterals, '32w0x1FFFFFFFF');
        assert.strictEqual(diags.length, 1);
    });
});

suite('P4007: TODO Comments', () => {
    test('reports TODO in line comment', () => {
        const diags = runRule(checkTodoComments, '// TODO: fix this');
        assert.strictEqual(diags.length, 1);
        assert.strictEqual(diags[0].code, 'P4007');
        assert.ok(diags[0].message.includes('TODO'));
    });

    test('reports FIXME in line comment', () => {
        const diags = runRule(checkTodoComments, '// FIXME: broken');
        assert.strictEqual(diags.length, 1);
        assert.ok(diags[0].message.includes('FIXME'));
    });

    test('reports XXX in block comment', () => {
        const diags = runRule(checkTodoComments, '/* XXX: questionable */');
        assert.strictEqual(diags.length, 1);
        assert.ok(diags[0].message.includes('XXX'));
    });

    test('reports HACK', () => {
        const diags = runRule(checkTodoComments, '// HACK: workaround');
        assert.strictEqual(diags.length, 1);
        assert.ok(diags[0].message.includes('HACK'));
    });

    test('reports multiple TODOs in one block comment', () => {
        const diags = runRule(checkTodoComments, '/* TODO: first\n * FIXME: second */');
        assert.strictEqual(diags.length, 2);
    });

    test('no error on regular comment', () => {
        const diags = runRule(checkTodoComments, '// regular comment');
        assert.strictEqual(diags.length, 0);
    });

    test('no error on code without comments', () => {
        const diags = runRule(checkTodoComments, 'bit<8> x = 5;');
        assert.strictEqual(diags.length, 0);
    });

    test('severity is Information', () => {
        const diags = runRule(checkTodoComments, '// TODO');
        assert.strictEqual(diags[0].severity, 2); // Information = 2
    });
});
