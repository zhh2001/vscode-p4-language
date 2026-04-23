# P4 Language Support for Visual Studio Code

Syntax highlighting, diagnostics, and language support for the P4 programming language (P4_16 and P4_14).

## Screenshots

![Syntax Highlighting](images/highlighting.png)
![Diagnostics](images/diagnostics.png)
![Outline View](images/outline.png)

## Features

- **Syntax Highlighting** — Full TextMate grammar for P4_16 covering all keywords, types, literals, annotations, preprocessor directives, and P4-specific operators (`&&&`, `|+|`, `|-|`, `++`, `..`)
- **Code Snippets** — 21 templates for header, struct, parser, control, action, table, architecture packages, and more
- **Bracket Matching & Auto-closing** — Brackets, parentheses, angle brackets, strings, and block comments
- **Code Folding** — Brace blocks, multi-line comments, `#region`/`#endregion`, consecutive `#include` groups
- **Built-in Linter** — 25+ P4-specific diagnostic rules covering parser state graphs, table validation, header analysis, action checks, literal overflow, and more
- **Outline View** — Document symbol provider showing parsers, controls, actions, tables, headers, structs, and nested symbols
- **p4c Integration** — Optional compiler integration for full diagnostic support (auto-detects p4c in PATH)

## Supported File Types

| Extension | Description |
|-----------|-------------|
| `.p4`     | P4_16 source files |
| `.p4_14`  | P4_14 source files |
| `.p4info` | P4 info files (highlighting only) |

## Installation

### From VSIX file

```bash
code --install-extension p4-language-support-0.1.0.vsix
```

### From source

```bash
git clone <repo-url>
cd vscode-p4-language
npm install
npm run package
npx @vscode/vsce package
code --install-extension p4-language-support-0.1.0.vsix
```

## Configuration

| Setting | Type | Default | Description |
|---------|------|---------|-------------|
| `p4.compilerPath` | string | `"p4c"` | Path to the p4c compiler executable |
| `p4.compilerArgs` | string[] | `["--parse-only"]` | Additional arguments to pass to p4c |
| `p4.target` | string | `"v1model"` | P4 architecture target (`v1model`, `psa`, `tna`) |
| `p4.enableCompilerDiagnostics` | boolean | `true` | Enable diagnostics from the p4c compiler on save |
| `p4.compilerTimeout` | number | `10000` | Timeout for p4c compiler execution in milliseconds |
| `p4.lint.level` | string | `"full"` | Lint level: `off` disables all rules, `basic` enables basic syntax checks, `full` enables all rules |
| `p4.lint.disabledRules` | string[] | `[]` | List of diagnostic rule codes to disable (e.g. `["P4203", "P4402"]`) |

## Diagnostic Rules

All diagnostics from the built-in linter use `source: "p4-lint"`. Diagnostics from the p4c compiler use `source: "p4c"`.

### Basic Rules (enabled at `basic` and `full` levels)

| Code | Severity | Description | Example |
|------|----------|-------------|---------|
| P4001 | Error | Unmatched or mismatched brackets | `header h { }  }` |
| P4002 | Error | Unclosed block comment | `/* missing close` |
| P4003 | Error | Unclosed string literal | `@name("missing close)` |
| P4004 | Error | Missing semicolon (heuristic) | `bit<8> x = 5` |
| P4007 | Info | TODO/FIXME/XXX/HACK comment marker | `// TODO: fix this` |

### Parser State Rules (P4100, `full` level)

| Code | Severity | Description | Example |
|------|----------|-------------|---------|
| P4101 | Error | Parser missing `start` state | `parser P() { state foo { ... } }` |
| P4102 | Error | State does not end with transition/accept/reject | `state s { extract(hdr); }` |
| P4103 | Warning | Transition target state not defined in parser | `transition nonexistent_state;` |
| P4104 | Warning | Dead state — never reached by any transition | `state unreachable { ... }` |
| P4105 | Warning | `select()` has no `default` or `_` case | `select(f) { 0x800: s; }` |

### Table Rules (P4200, `full` level)

| Code | Severity | Description | Example |
|------|----------|-------------|---------|
| P4201 | Warning | Table has no `default_action` and no `const entries` | Missing fallback behavior |
| P4202 | Error | Action in `actions` list is not defined | `actions = { undefined_action; }` |
| P4203 | Warning | `default_action` references an action not in `actions` list | Inconsistent table config |
| P4204 | Warning | Table has `key` but `actions` is empty or only `NoAction` | No meaningful match actions |
| P4205 | Info | Table has no explicit `size` property | Compiler uses default size |
| P4206 | Error | Unknown match type in `key` block | `field : bogus_match;` |
| P4207 | Warning | Table mixes `lpm` and `ternary` match types | Some targets don't support this |

### Header & Type Rules (P4300, `full` level)

| Code | Severity | Description | Example |
|------|----------|-------------|---------|
| P4301 | Warning | Header total bit width is not a multiple of 8 | `header h { bit<4> a; bit<5> b; }` (9 bits) |
| P4302 | Error | Unrecognized field type in header/struct | Unknown type name |
| P4303 | Warning | Header uses `varbit` but no two-arg `extract()` found | Missing variable-length extraction |
| P4304 | Info | Field name conflicts with a P4 keyword | `bit<8> action;` |

### Action Rules (P4400, `full` level)

| Code | Severity | Description | Example |
|------|----------|-------------|---------|
| P4401 | Warning | Action is not referenced in any table or apply block | Dead code |
| P4402 | Info | Action parameter has no direction modifier (directionless) | Treated as control-plane parameter |
| P4403 | Warning | `if`/`switch` used inside action body (not allowed in P4_16) | Conditional in action |

### Literal & Type Rules (P4500, `basic`/`full` level)

| Code | Severity | Description | Example |
|------|----------|-------------|---------|
| P4501 | Error | Sized literal value exceeds width range | `4w16` (max is 15), `3s4` (max is 3) |
| P4502 | Error | Sized literal has width 0 | `0w5` |
| P4504 | Warning | `bit<0>` / `int<0>` / `varbit<0>` type declaration | Zero-width type |

### Control Flow Rules (P4600, `full` level)

| Code | Severity | Description | Example |
|------|----------|-------------|---------|
| P4601 | Warning | `apply` block references undeclared table/action | `unknown_table.apply();` |
| P4603 | Info | Declared `const` is never used | `const bit<8> X = 0;` (unused) |

### Annotation & Preprocessor Rules (P4700, `full` level)

| Code | Severity | Description | Example |
|------|----------|-------------|---------|
| P4701 | Warning | `@name()` annotation missing string argument | `@name()` or `@name(foo)` |
| P4702 | Warning | `#include` filename not in `<...>` or `"..."` format | `#include core.p4` |

## Snippets

| Prefix | Description |
|--------|-------------|
| `header` | Header type definition |
| `struct` | Struct type definition |
| `parser` | Full parser skeleton with start state and select |
| `state` | Parser state block |
| `control` | Control block skeleton |
| `action` | Action definition |
| `table` | Table with key/actions/size/default_action |
| `key` | Table key entry with match type selection |
| `select` | Transition select statement |
| `v1switch` | V1Switch architecture main package |
| `psa` | PSA architecture main package |
| `extern` | Extern object declaration |
| `enum` | Enum definition |
| `typedef` | Type alias |
| `header_union` | Header union definition |
| `apply` | Apply block |
| `if` / `ifelse` | Conditional statements |
| `#include` | Include directive with architecture selection |
| `p4program` | Full V1Switch program boilerplate |
| `const` | Constant declaration |

## p4c Compiler Integration

If `p4c` is installed and available in your PATH, the extension will automatically run it on save and display compiler diagnostics alongside the built-in linter diagnostics.

- Compiler diagnostics appear with `source: "p4c"` in the Problems panel
- Built-in linter diagnostics appear with `source: "p4-lint"`
- Auto-detects `--std p4-16` for `.p4` files and `--std p4-14` for `.p4_14` files
- Set `p4.enableCompilerDiagnostics` to `false` to disable
- View compiler output in the "P4 Language" output channel

## Known Limitations

- **Single-file analysis only** — diagnostics are based on the current file; cross-file type resolution (e.g. `#include` contents) is not supported
- **Heuristic-based** — the built-in linter uses a lightweight tokenizer and symbol table, not a full P4 parser. Some false positives/negatives are possible
- **Missing semicolon detection (P4004)** — uses heuristics and may flag multi-line expressions; disable with `p4.lint.disabledRules: ["P4004"]` if too noisy
- **Action parameter direction (P4402)** — reports all directionless parameters as info; disable if unwanted
- **p4c required separately** — the compiler integration requires `p4c` to be installed independently
- **No auto-completion** — IntelliSense / auto-complete is not yet implemented
- **No go-to-definition** — cross-reference navigation is not yet implemented

## Contributing

Contributions are welcome! Please open an issue or pull request.

### Development

```bash
npm install          # Install dependencies
npm run compile      # Build with esbuild
npm run watch        # Build in watch mode
npm run lint         # Type-check with tsc
npm test             # Run all tests
npm run vsce:package # Build .vsix package
```

## License

MIT
