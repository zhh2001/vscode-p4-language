import * as assert from 'assert';
import { tokenize, TokenKind } from '../../parser/tokenizer';

suite('Tokenizer', () => {
    test('tokenizes keywords', () => {
        const tokens = tokenize('if else return');
        const kw = tokens.filter(t => t.kind === TokenKind.Keyword);
        assert.strictEqual(kw.length, 3);
        assert.strictEqual(kw[0].text, 'if');
        assert.strictEqual(kw[1].text, 'else');
        assert.strictEqual(kw[2].text, 'return');
    });

    test('tokenizes identifiers', () => {
        const tokens = tokenize('myVar _foo');
        const ids = tokens.filter(t => t.kind === TokenKind.Identifier);
        assert.strictEqual(ids.length, 2);
    });

    test('tokenizes type identifiers (uppercase start)', () => {
        const tokens = tokenize('MyHeader EthernetH');
        const types = tokens.filter(t => t.kind === TokenKind.TypeIdentifier);
        assert.strictEqual(types.length, 2);
    });

    test('tokenizes sized literals', () => {
        const tokens = tokenize('32w0xFFFF 8w0b1010 16s255 4w0d10');
        const sized = tokens.filter(t => t.kind === TokenKind.SizedLiteral);
        assert.strictEqual(sized.length, 4);
        assert.strictEqual(sized[0].text, '32w0xFFFF');
        assert.strictEqual(sized[1].text, '8w0b1010');
        assert.strictEqual(sized[2].text, '16s255');
        assert.strictEqual(sized[3].text, '4w0d10');
    });

    test('tokenizes number literals', () => {
        const tokens = tokenize('0xFF 0b1010 0o17 42');
        const nums = tokens.filter(t => t.kind === TokenKind.NumberLiteral);
        assert.strictEqual(nums.length, 4);
    });

    test('tokenizes string literals', () => {
        const tokens = tokenize('"hello world" "test"');
        const strs = tokens.filter(t => t.kind === TokenKind.StringLiteral);
        assert.strictEqual(strs.length, 2);
        assert.strictEqual(strs[0].text, '"hello world"');
    });

    test('tokenizes line comments', () => {
        const tokens = tokenize('x // comment\ny');
        const comments = tokens.filter(t => t.kind === TokenKind.LineComment);
        assert.strictEqual(comments.length, 1);
        assert.strictEqual(comments[0].text, '// comment');
    });

    test('tokenizes block comments', () => {
        const tokens = tokenize('x /* block\ncomment */ y');
        const comments = tokens.filter(t => t.kind === TokenKind.BlockComment);
        assert.strictEqual(comments.length, 1);
    });

    test('tokenizes preprocessor directives', () => {
        const tokens = tokenize('#include <core.p4>\n#define MAX 10');
        const pp = tokens.filter(t => t.kind === TokenKind.Preprocessor);
        assert.strictEqual(pp.length, 2);
    });

    test('tokenizes annotations', () => {
        const tokens = tokenize('@name("foo") @hidden');
        const annots = tokens.filter(t => t.kind === TokenKind.Annotation);
        assert.strictEqual(annots.length, 2);
        assert.strictEqual(annots[0].text, '@name');
        assert.strictEqual(annots[1].text, '@hidden');
    });

    test('tokenizes P4-specific operators', () => {
        const tokens = tokenize('a &&& b |+| c |-| d ++ e .. f');
        const ops = tokens.filter(t => t.kind === TokenKind.Operator);
        assert.ok(ops.some(o => o.text === '&&&'));
        assert.ok(ops.some(o => o.text === '|+|'));
        assert.ok(ops.some(o => o.text === '|-|'));
        assert.ok(ops.some(o => o.text === '++'));
        assert.ok(ops.some(o => o.text === '..'));
    });

    test('tracks line and column correctly', () => {
        const tokens = tokenize('abc\ndef');
        const ids = tokens.filter(t => t.kind === TokenKind.Identifier || t.kind === TokenKind.Keyword);
        assert.strictEqual(ids.length, 2);
        assert.strictEqual(ids[0].line, 0);
        assert.strictEqual(ids[0].col, 0);
        assert.strictEqual(ids[1].line, 1);
        assert.strictEqual(ids[1].col, 0);
    });
});
