import './mock-vscode';

import * as assert from 'assert';
import { tokenize } from '../../parser/tokenizer';
import { buildSymbolTable } from '../../parser/symbolTable';
import { checkParserStates } from '../../diagnostics/rules/parserStates';
import { checkTableRules } from '../../diagnostics/rules/tableRules';
import { checkHeaderRules } from '../../diagnostics/rules/headerRules';
import { checkActionRules } from '../../diagnostics/rules/actionRules';
import { checkUnusedSymbols } from '../../diagnostics/rules/unusedSymbols';

function runRule(fn: (...args: any[]) => any[], text: string): any[] {
    const tokens = tokenize(text);
    const st = buildSymbolTable(tokens);
    return fn(text, tokens, st);
}

function hasCode(diags: any[], code: string): boolean {
    return diags.some((d: any) => d.code === code);
}

function countCode(diags: any[], code: string): number {
    return diags.filter((d: any) => d.code === code).length;
}

// ===================== P4100: Parser State Rules =====================

suite('P4101: Parser must have start state', () => {
    test('reports missing start state', () => {
        const diags = runRule(checkParserStates, `
parser P(packet_in pkt) {
    state parse_eth {
        transition accept;
    }
}`);
        assert.ok(hasCode(diags, 'P4101'));
    });

    test('no error when start state exists', () => {
        const diags = runRule(checkParserStates, `
parser P(packet_in pkt) {
    state start {
        transition accept;
    }
}`);
        assert.ok(!hasCode(diags, 'P4101'));
    });
});

suite('P4102: State must end with transition', () => {
    test('reports state without transition', () => {
        const diags = runRule(checkParserStates, `
parser P(packet_in pkt) {
    state start {
        pkt.extract(hdr);
    }
}`);
        assert.ok(hasCode(diags, 'P4102'));
    });

    test('no error when state ends with transition', () => {
        const diags = runRule(checkParserStates, `
parser P(packet_in pkt) {
    state start {
        pkt.extract(hdr);
        transition accept;
    }
}`);
        assert.ok(!hasCode(diags, 'P4102'));
    });
});

suite('P4103: Transition to undefined state', () => {
    test('reports transition to non-existent state', () => {
        const diags = runRule(checkParserStates, `
parser P(packet_in pkt) {
    state start {
        transition nonexistent;
    }
}`);
        assert.ok(hasCode(diags, 'P4103'));
    });

    test('no warning for transition to accept/reject', () => {
        const diags = runRule(checkParserStates, `
parser P(packet_in pkt) {
    state start {
        transition accept;
    }
}`);
        assert.ok(!hasCode(diags, 'P4103'));
    });

    test('no warning for transition to defined state', () => {
        const diags = runRule(checkParserStates, `
parser P(packet_in pkt) {
    state start {
        transition parse_eth;
    }
    state parse_eth {
        transition accept;
    }
}`);
        assert.ok(!hasCode(diags, 'P4103'));
    });
});

suite('P4104: Unreachable state', () => {
    test('reports dead state', () => {
        const diags = runRule(checkParserStates, `
parser P(packet_in pkt) {
    state start {
        transition accept;
    }
    state dead_state {
        transition accept;
    }
}`);
        assert.ok(hasCode(diags, 'P4104'));
    });

    test('no warning for start state', () => {
        const diags = runRule(checkParserStates, `
parser P(packet_in pkt) {
    state start {
        transition accept;
    }
}`);
        assert.ok(!hasCode(diags, 'P4104'));
    });
});

suite('P4105: Select without default', () => {
    test('reports select without default case', () => {
        const diags = runRule(checkParserStates, `
parser P(packet_in pkt) {
    state start {
        transition select(hdr.type) {
            0x0800 : parse_ipv4;
        }
    }
    state parse_ipv4 {
        transition accept;
    }
}`);
        assert.ok(hasCode(diags, 'P4105'));
    });

    test('no warning when select has default', () => {
        const diags = runRule(checkParserStates, `
parser P(packet_in pkt) {
    state start {
        transition select(hdr.type) {
            0x0800 : parse_ipv4;
            default : accept;
        }
    }
    state parse_ipv4 {
        transition accept;
    }
}`);
        assert.ok(!hasCode(diags, 'P4105'));
    });

    test('no warning when select has _ wildcard', () => {
        const diags = runRule(checkParserStates, `
parser P(packet_in pkt) {
    state start {
        transition select(hdr.type) {
            0x0800 : parse_ipv4;
            _ : accept;
        }
    }
    state parse_ipv4 {
        transition accept;
    }
}`);
        assert.ok(!hasCode(diags, 'P4105'));
    });
});

// ===================== P4200: Table Rules =====================

suite('P4201: Table missing default_action', () => {
    test('reports table without default_action or const entries', () => {
        const diags = runRule(checkTableRules, `
control C() {
    action drop() {}
    table t {
        key = { f : exact; }
        actions = { drop; }
        size = 1024;
    }
    apply {}
}`);
        assert.ok(hasCode(diags, 'P4201'));
    });

    test('no warning when default_action exists', () => {
        const diags = runRule(checkTableRules, `
control C() {
    action drop() {}
    table t {
        key = { f : exact; }
        actions = { drop; }
        default_action = drop();
        size = 1024;
    }
    apply {}
}`);
        assert.ok(!hasCode(diags, 'P4201'));
    });
});

suite('P4202: Undefined action in table', () => {
    test('reports undefined action reference', () => {
        const diags = runRule(checkTableRules, `
control C() {
    table t {
        key = { f : exact; }
        actions = { nonexistent_action; }
        size = 1024;
    }
    apply {}
}`);
        assert.ok(hasCode(diags, 'P4202'));
    });

    test('no error for defined action', () => {
        const diags = runRule(checkTableRules, `
control C() {
    action drop() {}
    table t {
        key = { f : exact; }
        actions = { drop; NoAction; }
        default_action = drop();
        size = 1024;
    }
    apply {}
}`);
        assert.ok(!hasCode(diags, 'P4202'));
    });
});

suite('P4203: Default action not in actions list', () => {
    test('reports default_action not in actions list', () => {
        const diags = runRule(checkTableRules, `
control C() {
    action drop() {}
    action fwd() {}
    table t {
        key = { f : exact; }
        actions = { drop; }
        default_action = fwd();
        size = 1024;
    }
    apply {}
}`);
        assert.ok(hasCode(diags, 'P4203'));
    });
});

suite('P4204: Table with key but no meaningful actions', () => {
    test('reports table with only NoAction', () => {
        const diags = runRule(checkTableRules, `
control C() {
    table t {
        key = { f : exact; }
        actions = { NoAction; }
        default_action = NoAction();
        size = 1024;
    }
    apply {}
}`);
        assert.ok(hasCode(diags, 'P4204'));
    });
});

suite('P4205: Table missing size', () => {
    test('reports table without size', () => {
        const diags = runRule(checkTableRules, `
control C() {
    action drop() {}
    table t {
        key = { f : exact; }
        actions = { drop; }
        default_action = drop();
    }
    apply {}
}`);
        assert.ok(hasCode(diags, 'P4205'));
    });

    test('no info when size exists', () => {
        const diags = runRule(checkTableRules, `
control C() {
    action drop() {}
    table t {
        key = { f : exact; }
        actions = { drop; }
        default_action = drop();
        size = 1024;
    }
    apply {}
}`);
        assert.ok(!hasCode(diags, 'P4205'));
    });
});

suite('P4206: Unknown match type', () => {
    test('reports unknown match type', () => {
        const diags = runRule(checkTableRules, `
control C() {
    action drop() {}
    table t {
        key = { f : bogus_match; }
        actions = { drop; }
        default_action = drop();
        size = 1024;
    }
    apply {}
}`);
        assert.ok(hasCode(diags, 'P4206'));
    });

    test('no error for valid match types', () => {
        const diags = runRule(checkTableRules, `
control C() {
    action drop() {}
    table t {
        key = { f : exact; g : lpm; h : ternary; }
        actions = { drop; }
        default_action = drop();
        size = 1024;
    }
    apply {}
}`);
        assert.ok(!hasCode(diags, 'P4206'));
    });
});

suite('P4207: Mixed lpm and ternary', () => {
    test('reports mixed lpm and ternary', () => {
        const diags = runRule(checkTableRules, `
control C() {
    action drop() {}
    table t {
        key = { f : lpm; g : ternary; }
        actions = { drop; }
        default_action = drop();
        size = 1024;
    }
    apply {}
}`);
        assert.ok(hasCode(diags, 'P4207'));
    });

    test('no warning for single match type', () => {
        const diags = runRule(checkTableRules, `
control C() {
    action drop() {}
    table t {
        key = { f : exact; g : exact; }
        actions = { drop; }
        default_action = drop();
        size = 1024;
    }
    apply {}
}`);
        assert.ok(!hasCode(diags, 'P4207'));
    });
});

// ===================== P4300: Header Rules =====================

suite('P4301: Header width not multiple of 8', () => {
    test('reports non-byte-aligned header', () => {
        const diags = runRule(checkHeaderRules, `
header h_t {
    bit<4> a;
    bit<5> b;
}`);
        assert.ok(hasCode(diags, 'P4301'));
    });

    test('no warning for byte-aligned header', () => {
        const diags = runRule(checkHeaderRules, `
header h_t {
    bit<8> a;
    bit<16> b;
}`);
        assert.ok(!hasCode(diags, 'P4301'));
    });

    test('no check on struct', () => {
        const diags = runRule(checkHeaderRules, `
struct s_t {
    bit<3> a;
}`);
        assert.ok(!hasCode(diags, 'P4301'));
    });
});

suite('P4304: Field name conflicts with keyword', () => {
    test('reports keyword field name', () => {
        const diags = runRule(checkHeaderRules, `
header h_t {
    bit<8> action;
}`);
        assert.ok(hasCode(diags, 'P4304'));
    });

    test('no warning for normal field name', () => {
        const diags = runRule(checkHeaderRules, `
header h_t {
    bit<8> myField;
}`);
        assert.ok(!hasCode(diags, 'P4304'));
    });
});

// ===================== P4400: Action Rules =====================

suite('P4401: Unused action', () => {
    test('reports action not in any table', () => {
        const diags = runRule(checkActionRules, `
control C() {
    action unused_action() {}
    table t {
        actions = { NoAction; }
        default_action = NoAction();
        size = 1024;
    }
    apply {}
}`);
        assert.ok(hasCode(diags, 'P4401'));
    });

    test('no warning for action used in table', () => {
        const diags = runRule(checkActionRules, `
control C() {
    action drop() {}
    table t {
        key = { f : exact; }
        actions = { drop; }
        default_action = drop();
        size = 1024;
    }
    apply {}
}`);
        assert.ok(!hasCode(diags, 'P4401'));
    });
});

suite('P4403: Conditional in action body', () => {
    test('reports if inside action', () => {
        const diags = runRule(checkActionRules, `
control C() {
    action bad_action() {
        if (true) {
            drop();
        }
    }
    table t {
        actions = { bad_action; }
        size = 1024;
    }
    apply {}
}`);
        assert.ok(hasCode(diags, 'P4403'));
    });

    test('no warning for action without conditionals', () => {
        const diags = runRule(checkActionRules, `
control C() {
    action good_action() {
        hdr.x = 1;
    }
    table t {
        actions = { good_action; }
        size = 1024;
    }
    apply {}
}`);
        assert.ok(!hasCode(diags, 'P4403'));
    });
});

// ===================== P4500: Literal/Type Rules =====================

suite('P4504: bit<0> declaration', () => {
    test('reports bit<0>', () => {
        const diags = runRule(checkUnusedSymbols, 'bit<0> x;');
        assert.ok(hasCode(diags, 'P4504'));
    });

    test('no warning for bit<8>', () => {
        const diags = runRule(checkUnusedSymbols, 'bit<8> x;');
        assert.ok(!hasCode(diags, 'P4504'));
    });
});

// ===================== P4600: Control Flow Rules =====================

suite('P4603: Unused const', () => {
    test('reports unused constant', () => {
        const diags = runRule(checkUnusedSymbols, 'const bit<16> UNUSED = 42;');
        assert.ok(hasCode(diags, 'P4603'));
    });

    test('no warning for used constant', () => {
        const diags = runRule(checkUnusedSymbols, `
const bit<16> TYPE_IPV4 = 0x0800;
header h { bit<16> t; }
parser P(packet_in p) {
    state start {
        transition select(TYPE_IPV4) {
            default : accept;
        }
    }
}`);
        // TYPE_IPV4 appears again in the select
        assert.ok(!hasCode(diags, 'P4603'));
    });
});

// ===================== P4700: Annotation/Preprocessor Rules =====================

suite('P4701: @name missing string argument', () => {
    test('reports @name with empty args', () => {
        const diags = runRule(checkUnusedSymbols, '@name()');
        assert.ok(hasCode(diags, 'P4701'));
    });

    test('reports @name with non-string arg', () => {
        const diags = runRule(checkUnusedSymbols, '@name(foo)');
        assert.ok(hasCode(diags, 'P4701'));
    });

    test('no warning for @name with string arg', () => {
        const diags = runRule(checkUnusedSymbols, '@name("valid_name")');
        assert.ok(!hasCode(diags, 'P4701'));
    });
});

suite('P4702: Invalid #include format', () => {
    test('reports include without angle/quote', () => {
        const diags = runRule(checkUnusedSymbols, '#include core.p4');
        assert.ok(hasCode(diags, 'P4702'));
    });

    test('no warning for proper angle include', () => {
        const diags = runRule(checkUnusedSymbols, '#include <core.p4>');
        assert.ok(!hasCode(diags, 'P4702'));
    });

    test('no warning for proper quote include', () => {
        const diags = runRule(checkUnusedSymbols, '#include "headers.p4"');
        assert.ok(!hasCode(diags, 'P4702'));
    });
});
