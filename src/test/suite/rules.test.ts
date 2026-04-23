import * as assert from 'assert';
import { tokenize } from '../../parser/tokenizer';
import { buildSymbolTable } from '../../parser/symbolTable';
import { matchBrackets } from '../../parser/blockMatcher';

suite('Block Matcher', () => {
    test('reports unmatched closing bracket', () => {
        const tokens = tokenize('{ } }');
        const errors = matchBrackets(tokens);
        assert.strictEqual(errors.length, 1);
        assert.ok(errors[0].message.includes('Unmatched'));
    });

    test('reports unclosed opening bracket', () => {
        const tokens = tokenize('{ { }');
        const errors = matchBrackets(tokens);
        assert.strictEqual(errors.length, 1);
        assert.ok(errors[0].message.includes('Unclosed'));
    });

    test('no errors for balanced brackets', () => {
        const tokens = tokenize('{ [ ( ) ] }');
        const errors = matchBrackets(tokens);
        assert.strictEqual(errors.length, 0);
    });
});

suite('Symbol Table', () => {
    test('finds parser declaration', () => {
        const tokens = tokenize('parser MyParser(packet_in pkt) { state start { transition accept; } }');
        const st = buildSymbolTable(tokens);
        assert.strictEqual(st.symbols.length, 1);
        assert.strictEqual(st.symbols[0].name, 'MyParser');
        assert.strictEqual(st.symbols[0].kind, 'parser');
    });

    test('finds header declaration', () => {
        const tokens = tokenize('header ethernet_t { bit<48> dst; bit<48> src; bit<16> type; }');
        const st = buildSymbolTable(tokens);
        assert.strictEqual(st.symbols.length, 1);
        assert.strictEqual(st.symbols[0].name, 'ethernet_t');
        assert.strictEqual(st.symbols[0].kind, 'header');
    });

    test('finds control with nested table and action', () => {
        const tokens = tokenize(`
control MyIngress(inout headers hdr) {
    action drop() { mark_to_drop(); }
    table ipv4_lpm {
        key = { hdr.ipv4.dstAddr : lpm; }
        actions = { drop; }
    }
    apply { ipv4_lpm.apply(); }
}
`);
        const st = buildSymbolTable(tokens);
        assert.strictEqual(st.symbols.length, 1);
        const ctrl = st.symbols[0];
        assert.strictEqual(ctrl.kind, 'control');
        assert.ok(ctrl.children.length >= 3);
    });
});
