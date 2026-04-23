import './mock-vscode';

import * as assert from 'assert';
import { tokenize, TokenKind } from '../../parser/tokenizer';
import { buildSymbolTable, SymbolInfo } from '../../parser/symbolTable';

function getSymbols(text: string): SymbolInfo[] {
    const tokens = tokenize(text);
    const { symbols } = buildSymbolTable(tokens);
    return symbols;
}

suite('DocumentSymbolProvider (via SymbolTable)', () => {
    test('extracts parser with nested states', () => {
        const symbols = getSymbols(`
parser MyParser(packet_in pkt) {
    state start {
        transition parse_eth;
    }
    state parse_eth {
        pkt.extract(hdr.eth);
        transition accept;
    }
}`);
        assert.strictEqual(symbols.length, 1);
        assert.strictEqual(symbols[0].name, 'MyParser');
        assert.strictEqual(symbols[0].kind, 'parser');
        const states = symbols[0].children.filter(c => c.kind === 'state');
        assert.strictEqual(states.length, 2);
        assert.strictEqual(states[0].name, 'start');
        assert.strictEqual(states[1].name, 'parse_eth');
    });

    test('extracts control with nested action, table, and apply', () => {
        const symbols = getSymbols(`
control Ingress(inout headers hdr) {
    action drop() {
        mark_to_drop();
    }
    action forward(bit<9> port) {
        standard_metadata.egress_spec = port;
    }
    table routing {
        key = { hdr.ipv4.dstAddr : lpm; }
        actions = { drop; forward; }
        size = 1024;
    }
    apply {
        routing.apply();
    }
}`);
        assert.strictEqual(symbols.length, 1);
        const ctrl = symbols[0];
        assert.strictEqual(ctrl.name, 'Ingress');
        assert.strictEqual(ctrl.kind, 'control');

        const actions = ctrl.children.filter(c => c.kind === 'action');
        assert.strictEqual(actions.length, 2);
        assert.strictEqual(actions[0].name, 'drop');
        assert.strictEqual(actions[1].name, 'forward');

        const tables = ctrl.children.filter(c => c.kind === 'table');
        assert.strictEqual(tables.length, 1);
        assert.strictEqual(tables[0].name, 'routing');

        const apply = ctrl.children.filter(c => c.kind === 'apply');
        assert.strictEqual(apply.length, 1);
    });

    test('extracts header and struct', () => {
        const symbols = getSymbols(`
header ethernet_t {
    bit<48> dstAddr;
    bit<48> srcAddr;
    bit<16> etherType;
}
struct metadata_t {
    bit<32> nhop;
}`);
        assert.strictEqual(symbols.length, 2);
        assert.strictEqual(symbols[0].name, 'ethernet_t');
        assert.strictEqual(symbols[0].kind, 'header');
        assert.strictEqual(symbols[1].name, 'metadata_t');
        assert.strictEqual(symbols[1].kind, 'struct');
    });

    test('extracts enum', () => {
        const symbols = getSymbols(`
enum bit<8> IpProtocol {
    TCP = 6,
    UDP = 17
}`);
        assert.strictEqual(symbols.length, 1);
        assert.strictEqual(symbols[0].kind, 'enum');
    });

    test('extracts extern', () => {
        const symbols = getSymbols(`
extern Checksum16 {
    void clear();
    bit<16> get();
}`);
        assert.strictEqual(symbols.length, 1);
        assert.strictEqual(symbols[0].kind, 'extern');
        assert.strictEqual(symbols[0].name, 'Checksum16');
    });

    test('extracts const', () => {
        const symbols = getSymbols('const bit<16> TYPE_IPV4 = 0x0800;');
        assert.strictEqual(symbols.length, 1);
        assert.strictEqual(symbols[0].kind, 'const');
        assert.strictEqual(symbols[0].name, 'TYPE_IPV4');
    });

    test('extracts typedef', () => {
        const symbols = getSymbols('typedef bit<48> MacAddr_t;');
        assert.strictEqual(symbols.length, 1);
        assert.strictEqual(symbols[0].kind, 'typedef');
        assert.strictEqual(symbols[0].name, 'MacAddr_t');
    });

    test('extracts header_union', () => {
        const symbols = getSymbols(`
header_union ip_u {
    ipv4_t ipv4;
    ipv6_t ipv6;
}`);
        assert.strictEqual(symbols.length, 1);
        assert.strictEqual(symbols[0].kind, 'header_union');
    });

    test('extracts match_kind', () => {
        const symbols = getSymbols(`
match_kind {
    custom_match,
    another_match
}`);
        assert.strictEqual(symbols.length, 1);
        assert.strictEqual(symbols[0].kind, 'match_kind');
    });

    test('symbol ranges are correct', () => {
        const symbols = getSymbols(`header h_t {
    bit<8> f;
}`);
        assert.strictEqual(symbols.length, 1);
        assert.strictEqual(symbols[0].line, 0);
        assert.strictEqual(symbols[0].endLine, 2);
    });

    test('handles multiple top-level declarations', () => {
        const symbols = getSymbols(`
header a_t { bit<8> x; }
header b_t { bit<8> y; }
struct c_t { a_t a; b_t b; }
const bit<8> D = 0;
typedef bit<16> E_t;
`);
        assert.strictEqual(symbols.length, 5);
    });

    test('handles empty input', () => {
        const symbols = getSymbols('');
        assert.strictEqual(symbols.length, 0);
    });

    test('table has properties tracked', () => {
        const symbols = getSymbols(`
control C() {
    table t {
        key = { f : exact; }
        actions = { NoAction; }
        size = 1024;
        default_action = NoAction();
    }
    apply {}
}`);
        const ctrl = symbols[0];
        const table = ctrl.children.find(c => c.kind === 'table');
        assert.ok(table);
        assert.ok(table!.properties.has('key'));
        assert.ok(table!.properties.has('actions'));
        assert.ok(table!.properties.has('size'));
        assert.ok(table!.properties.has('default_action'));
    });
});

suite('FoldingRangeProvider (logic tests)', () => {
    function findBraceRanges(text: string): { start: number; end: number }[] {
        const tokens = tokenize(text);
        const ranges: { start: number; end: number }[] = [];
        const stack: number[] = [];
        for (const t of tokens) {
            if (t.kind !== TokenKind.Punctuation) continue;
            if (t.text === '{') stack.push(t.line);
            else if (t.text === '}') {
                if (stack.length > 0) {
                    const start = stack.pop()!;
                    if (t.line > start) ranges.push({ start, end: t.line });
                }
            }
        }
        return ranges;
    }

    function findCommentRanges(text: string): { start: number; end: number }[] {
        const tokens = tokenize(text);
        const ranges: { start: number; end: number }[] = [];
        for (const t of tokens) {
            if (t.kind !== TokenKind.BlockComment) continue;
            const endLine = t.line + (t.text.match(/\n/g) || []).length;
            if (endLine > t.line) ranges.push({ start: t.line, end: endLine });
        }
        return ranges;
    }

    function findIncludeRanges(text: string): { start: number; end: number }[] {
        const tokens = tokenize(text);
        const ranges: { start: number; end: number }[] = [];
        let iStart = -1, iEnd = -1;
        for (const t of tokens) {
            if (t.kind === TokenKind.Whitespace) continue;
            if (t.kind === TokenKind.Preprocessor && t.text.trimStart().startsWith('#include')) {
                if (iStart === -1) iStart = t.line;
                iEnd = t.line;
            } else {
                if (iStart !== -1 && iEnd > iStart) ranges.push({ start: iStart, end: iEnd });
                iStart = -1;
                iEnd = -1;
            }
        }
        if (iStart !== -1 && iEnd > iStart) ranges.push({ start: iStart, end: iEnd });
        return ranges;
    }

    test('finds brace block folding ranges', () => {
        const ranges = findBraceRanges('header h {\n  bit<8> f;\n}');
        assert.strictEqual(ranges.length, 1);
        assert.strictEqual(ranges[0].start, 0);
        assert.strictEqual(ranges[0].end, 2);
    });

    test('finds multi-line comment folding', () => {
        const ranges = findCommentRanges('/* line1\nline2\nline3 */');
        assert.strictEqual(ranges.length, 1);
        assert.strictEqual(ranges[0].start, 0);
        assert.strictEqual(ranges[0].end, 2);
    });

    test('finds consecutive include folding', () => {
        const ranges = findIncludeRanges('#include <core.p4>\n#include <v1model.p4>\n#include "headers.p4"\n\nbit<8> x;');
        assert.strictEqual(ranges.length, 1);
        assert.strictEqual(ranges[0].start, 0);
        assert.strictEqual(ranges[0].end, 2);
    });

    test('no folding for single-line brace block', () => {
        const ranges = findBraceRanges('action nop() { }');
        assert.strictEqual(ranges.length, 0);
    });

    test('nested brace blocks produce separate ranges', () => {
        const ranges = findBraceRanges('control C() {\n    action a() {\n        drop();\n    }\n}');
        assert.strictEqual(ranges.length, 2);
    });

    test('no folding for single include', () => {
        const ranges = findIncludeRanges('#include <core.p4>\n\nbit<8> x;');
        assert.strictEqual(ranges.length, 0);
    });

    test('single-line comment does not fold', () => {
        const ranges = findCommentRanges('// just a comment');
        assert.strictEqual(ranges.length, 0);
    });

    test('multiple separate brace blocks', () => {
        const ranges = findBraceRanges('header a {\n  bit<8> x;\n}\nheader b {\n  bit<8> y;\n}');
        assert.strictEqual(ranges.length, 2);
    });
});
