/**
 * A regular-expression matcher that cannot backtrack.
 *
 * repo.search only compared literal strings, so a query like
 * "^(async )?function |^class " — an ordinary thing to ask of a code base — had no
 * way to be expressed. Handing the pattern to JavaScript's own RegExp is not the
 * fix: "(a+)+$" against forty a's takes V8 longer than any session will live, on
 * the main process, with no way to interrupt it.
 *
 * So this compiles the pattern to a small program and simulates it the way a
 * Thompson/Pike VM does: every step advances a *set* of states, the set is
 * deduplicated by program counter, and matching a line of n characters against a
 * program of m instructions costs O(n * m) — always. The trade is the one ripgrep
 * makes (its Rust regex crate refuses backreferences and lookaround for the same
 * reason), and the same constructs are refused here with regex_unsupported rather
 * than run on a knapsack of hope.
 *
 * Supported: literals, ".", classes with ranges and negation, \d \D \w \W \s \S,
 * escapes (\n \r \t \f \v \0 \xHH \uHHHH \u{...}), groups and (?:...) groups,
 * alternation, the anchors ^ $ and the boundaries \b \B, and the quantifiers
 * * + ? {n} {n,} {n,m} (a trailing "?" for laziness is accepted and ignored —
 * whether a line matches at all is independent of greediness). Anchors are line
 * anchors, because a search feeds one line at a time.
 *
 * Refused: backreferences (\1), lookahead/lookbehind (?= (?! (?<= (?<!, named
 * groups (?<name>), and Unicode properties (\p{...}) — all of them need either
 * backtracking or a table this file does not carry.
 */

export type LinearRegexCode = "regex_invalid" | "regex_unsupported" | "regex_too_complex";

export class LinearRegexError extends Error {
  readonly code: LinearRegexCode;
  constructor(code: LinearRegexCode, message: string) {
    super(message);
    this.name = "LinearRegexError";
    this.code = code;
  }
}

export type LinearRegex = {
  /** The pattern as written. */
  source: string;
  /** True when the whole pattern is a plain string: matching is a substring test. */
  literal: boolean;
  /** Instructions after compilation, for the answer's own accounting. */
  instructions: number;
  /** Does this line contain a match? Never throws, never hangs. */
  test(line: string): boolean;
};

/** A quantifier bound beyond this is refused instead of expanded into the program. */
const MAX_REPEAT = 500;
/** A compiled program beyond this is refused: the state set is swept per character. */
const MAX_PROGRAM = 4000;

type AssertKind = "start" | "end" | "word" | "not-word";
type Predicate = (code: number) => boolean;

type Node =
  | { kind: "char"; test: Predicate; literal?: number }
  | { kind: "concat"; items: Node[] }
  | { kind: "alt"; branches: Node[] }
  | { kind: "repeat"; body: Node; min: number; max: number }
  | { kind: "assert"; at: AssertKind };

type Instr =
  | { op: "char"; test: Predicate }
  | { op: "split"; a: number; b: number }
  | { op: "jmp"; to: number }
  | { op: "assert"; at: AssertKind }
  | { op: "match" };

type Range = [number, number];
type ClassTerm = { ranges: Range[]; negated: boolean };

const DIGIT: Range[] = [[48, 57]];
const WORD: Range[] = [[48, 57], [65, 90], [95, 95], [97, 122]];
const SPACE: Range[] = [
  [9, 13], [32, 32], [160, 160], [5760, 5760], [8192, 8202], [8232, 8233],
  [8239, 8239], [8287, 8287], [12288, 12288], [65279, 65279],
];

function inRanges(ranges: Range[], code: number): boolean {
  for (const [lo, hi] of ranges) if (code >= lo && code <= hi) return true;
  return false;
}

function predicate(ranges: Range[], negated = false): Predicate {
  return negated ? (code) => !inRanges(ranges, code) : (code) => inRanges(ranges, code);
}

function invalid(message: string): LinearRegexError {
  return new LinearRegexError("regex_invalid", message);
}

function unsupported(message: string): LinearRegexError {
  return new LinearRegexError("regex_unsupported", message);
}

function tooComplex(message: string): LinearRegexError {
  return new LinearRegexError("regex_too_complex", message);
}

/** The parser: recursive descent over the grammar above, positions counted from 1 in errors. */
class Parser {
  private pos = 0;
  private readonly source: string;
  constructor(source: string) {
    this.source = source;
  }

  parse(): Node {
    const node = this.alternation();
    if (this.pos < this.source.length) {
      throw invalid("The pattern has an unmatched \")\" at character " + (this.pos + 1) + ".");
    }
    return node;
  }

  private peek(): string {
    return this.pos < this.source.length ? this.source[this.pos] : "";
  }

  private take(): string {
    const ch = this.source[this.pos];
    this.pos += 1;
    return ch;
  }

  private alternation(): Node {
    const branches: Node[] = [this.sequence()];
    while (this.peek() === "|") {
      this.pos += 1;
      branches.push(this.sequence());
    }
    return branches.length === 1 ? branches[0] : { kind: "alt", branches };
  }

  private sequence(): Node {
    const items: Node[] = [];
    while (this.pos < this.source.length && this.peek() !== "|" && this.peek() !== ")") {
      items.push(this.repeated());
    }
    if (items.length === 1) return items[0];
    return { kind: "concat", items };
  }

  private repeated(): Node {
    const atom = this.atom();
    const ch = this.peek();
    if (ch === "*" || ch === "+" || ch === "?") {
      this.pos += 1;
      this.skipLazy();
      return { kind: "repeat", body: atom, min: ch === "+" ? 1 : 0, max: ch === "?" ? 1 : Number.POSITIVE_INFINITY };
    }
    if (ch === "{") {
      const bound = this.bounds();
      if (bound) {
        this.skipLazy();
        return { kind: "repeat", body: atom, min: bound.min, max: bound.max };
      }
    }
    return atom;
  }

  /** "{n}" / "{n,}" / "{n,m}" after an atom; null means the brace is a literal, as in JS. */
  private bounds(): { min: number; max: number } | null {
    const start = this.pos;
    let cursor = start + 1;
    const digits = (from: number): { text: string; at: number } => {
      let at = from;
      while (at < this.source.length && this.source[at] >= "0" && this.source[at] <= "9") at += 1;
      return { text: this.source.slice(from, at), at };
    };
    const first = digits(cursor);
    if (!first.text) return null;
    cursor = first.at;
    let maxText: string | null = first.text;
    if (this.source[cursor] === ",") {
      cursor += 1;
      const second = digits(cursor);
      cursor = second.at;
      maxText = second.text ? second.text : "";
    }
    if (this.source[cursor] !== "}") return null;
    this.pos = cursor + 1;
    const min = Number(first.text);
    const max = maxText === "" ? Number.POSITIVE_INFINITY : Number(maxText);
    void start;
    if (min > MAX_REPEAT || max > MAX_REPEAT) {
      throw tooComplex("The quantifier bound " + (min > MAX_REPEAT ? min : max) + " is larger than " + MAX_REPEAT + ", which is the most this engine expands.");
    }
    if (max < min) {
      throw invalid("The quantifier {" + min + "," + (max === Number.POSITIVE_INFINITY ? "" : max) + "} has its bounds out of order.");
    }
    return { min, max };
  }

  private skipLazy(): void {
    if (this.peek() === "?") this.pos += 1;
  }

  private atom(): Node {
    const at = this.pos + 1;
    const ch = this.take();
    switch (ch) {
      case "(": {
        if (this.peek() === "?") {
          if (this.source.startsWith("?:", this.pos)) {
            this.pos += 2;
          } else if (this.source.startsWith("?=", this.pos) || this.source.startsWith("?!", this.pos)) {
            throw unsupported("Lookahead \"(?" + this.source[this.pos + 1] + "\" at character " + at + " is not supported: it needs backtracking. Search the text it should appear near instead.");
          } else if (this.source.startsWith("?<=", this.pos) || this.source.startsWith("?<!", this.pos)) {
            throw unsupported("Lookbehind at character " + at + " is not supported: it needs backtracking. Search without the lookbehind, or name the text before it in the pattern.");
          } else {
            throw unsupported("The group construct \"(?" + (this.source[this.pos + 1] || "") + "\" at character " + at + " is not supported. Named groups and inline flags are refused; (?:...) is fine.");
          }
        }
        const body = this.alternation();
        if (this.peek() !== ")") {
          throw invalid("The group opened at character " + at + " is never closed.");
        }
        this.pos += 1;
        return body;
      }
      case ")":
        throw invalid("There is an unmatched \")\" at character " + at + ".");
      case "[": {
        return this.characterClass(at);
      }
      case ".":
        return { kind: "char", test: (code) => code !== 10 };
      case "^":
        return { kind: "assert", at: "start" };
      case "$":
        return { kind: "assert", at: "end" };
      case "\\":
        return this.escape(at);
      case "*":
      case "+":
      case "?":
        throw invalid("There is nothing for the quantifier \"" + ch + "\" at character " + at + " to repeat.");
      default:
        return { kind: "char", test: (code) => code === ch.charCodeAt(0), literal: ch.charCodeAt(0) };
    }
  }

  /** One escape outside a class: a class escape, an assertion, a control character or a literal. */
  private escape(at: number): Node {
    if (this.pos >= this.source.length) throw invalid("The pattern ends with a lone backslash.");
    const ch = this.take();
    const ranges = this.escapeRanges(ch, at);
    if (ranges) return { kind: "char", test: predicate(ranges.ranges, ranges.negated) };
    switch (ch) {
      case "b":
        return { kind: "assert", at: "word" };
      case "B":
        return { kind: "assert", at: "not-word" };
      case "n": return { kind: "char", test: (code) => code === 10, literal: 10 };
      case "r": return { kind: "char", test: (code) => code === 13, literal: 13 };
      case "t": return { kind: "char", test: (code) => code === 9, literal: 9 };
      case "f": return { kind: "char", test: (code) => code === 12, literal: 12 };
      case "v": return { kind: "char", test: (code) => code === 11, literal: 11 };
      case "0": return { kind: "char", test: (code) => code === 0, literal: 0 };
      case "x": {
        const hex = this.source.slice(this.pos, this.pos + 2);
        if (!/^[0-9a-fA-F]{2}$/.test(hex)) throw invalid("The escape \\x at character " + at + " needs two hexadecimal digits.");
        this.pos += 2;
        const code = Number.parseInt(hex, 16);
        return { kind: "char", test: (value) => value === code, literal: code };
      }
      case "u": {
        if (this.peek() === "{") {
          const close = this.source.indexOf("}", this.pos + 1);
          const hex = close > 0 ? this.source.slice(this.pos + 1, close) : "";
          if (!/^[0-9a-fA-F]{1,6}$/.test(hex)) throw invalid("The escape \\u{...} at character " + at + " is malformed.");
          this.pos = close + 1;
          const code = Number.parseInt(hex, 16);
          if (code > 0x10ffff) throw invalid("The escape \\u{" + hex + "} is beyond the last Unicode code point.");
          return { kind: "char", test: (value) => value === code, literal: code };
        }
        const hex = this.source.slice(this.pos, this.pos + 4);
        if (!/^[0-9a-fA-F]{4}$/.test(hex)) throw invalid("The escape \\u at character " + at + " needs four hexadecimal digits.");
        this.pos += 4;
        const code = Number.parseInt(hex, 16);
        return { kind: "char", test: (value) => value === code, literal: code };
      }
      default: {
        if (ch >= "1" && ch <= "9") {
          throw unsupported("The backreference \\" + ch + " at character " + at + " is not supported: it needs backtracking. Write the text out again instead of referring to a group.");
        }
        if (ch === "k") throw unsupported("Named backreferences are not supported at character " + at + ". Write the text out again instead.");
        if (ch === "p" || ch === "P") throw unsupported("Unicode property escapes (\\p{...}) are not supported at character " + at + "; use a character class such as [A-Za-z].");
        const code = ch.charCodeAt(0);
        return { kind: "char", test: (value) => value === code, literal: code };
      }
    }
  }

  /** \d \w \s and their negations, shared by the escape and the class parser. */
  private escapeRanges(ch: string, at: number): ClassTerm | null {
    switch (ch) {
      case "d": return { ranges: DIGIT, negated: false };
      case "D": return { ranges: DIGIT, negated: true };
      case "w": return { ranges: WORD, negated: false };
      case "W": return { ranges: WORD, negated: true };
      case "s": return { ranges: SPACE, negated: false };
      case "S": return { ranges: SPACE, negated: true };
      default:
        void at;
        return null;
    }
  }

  /** A bracket class, with ranges, escapes, and its own negation. */
  private characterClass(at: number): Node {
    let negated = false;
    if (this.peek() === "^") {
      negated = true;
      this.pos += 1;
    }
    const terms: ClassTerm[] = [];
    for (;;) {
      if (this.pos >= this.source.length) {
        throw invalid("The character class opened at character " + at + " is never closed.");
      }
      const ch = this.take();
      if (ch === "]") break;
      if (ch === "\\") {
        if (this.pos >= this.source.length) throw invalid("The character class opened at character " + at + " ends with a lone backslash.");
        const escaped = this.take();
        if (escaped === "b") { terms.push({ ranges: [[8, 8]], negated: false }); continue; }
        const ranges = this.escapeRanges(escaped, at);
        if (ranges) { terms.push(ranges); continue; }
        const code = this.escapeLiteral(escaped, at);
        terms.push({ ranges: [[code, code]], negated: false });
        continue;
      }
      let lo = ch.charCodeAt(0);
      let hi = lo;
      const dashAhead = this.peek() === "-" && this.pos + 1 < this.source.length && this.source[this.pos + 1] !== "]";
      if (dashAhead) {
        this.pos += 1;
        const end = this.take();
        if (end === "\\") {
          if (this.pos >= this.source.length) throw invalid("The range at character " + at + " ends with a lone backslash.");
          hi = this.escapeLiteral(this.take(), at);
        } else {
          hi = end.charCodeAt(0);
        }
        if (hi < lo) {
          throw invalid("The character range " + lo + "-" + hi + " in the class at character " + at + " is out of order.");
        }
      }
      terms.push({ ranges: [[lo, hi]], negated: false });
    }
    if (!terms.length) {
      // [] matches nothing and [^] matches everything, as in JavaScript.
      return { kind: "char", test: negated ? () => true : () => false };
    }
    const test = (code: number): boolean => {
      let inside = false;
      for (const term of terms) {
        const hit = inRanges(term.ranges, code);
        if (term.negated ? !hit : hit) { inside = true; break; }
      }
      return negated ? !inside : inside;
    };
    return { kind: "char", test };
  }

  /** The one-character meaning of an escape inside a class (\n, \x41, a literal). */
  private escapeLiteral(ch: string, at: number): number {
    switch (ch) {
      case "n": return 10;
      case "r": return 13;
      case "t": return 9;
      case "f": return 12;
      case "v": return 11;
      case "0": return 0;
      case "x": {
        const hex = this.source.slice(this.pos, this.pos + 2);
        if (!/^[0-9a-fA-F]{2}$/.test(hex)) throw invalid("The escape \\x at character " + at + " needs two hexadecimal digits.");
        this.pos += 2;
        return Number.parseInt(hex, 16);
      }
      case "u": {
        const hex = this.source.slice(this.pos, this.pos + 4);
        if (!/^[0-9a-fA-F]{4}$/.test(hex)) throw invalid("The escape \\u at character " + at + " needs four hexadecimal digits.");
        this.pos += 4;
        return Number.parseInt(hex, 16);
      }
      default:
        return ch.charCodeAt(0);
    }
  }
}

function literalText(node: Node): string | null {
  if (node.kind === "char") {
    return node.literal === undefined ? null : String.fromCharCode(node.literal);
  }
  if (node.kind === "concat") {
    let out = "";
    for (const item of node.items) {
      const part = literalText(item);
      if (part === null) return null;
      out += part;
    }
    return out;
  }
  return null;
}

/** Compile an AST to the instruction list a Pike VM sweeps. */
function compileNode(node: Node, prog: Instr[]): void {
  if (prog.length > MAX_PROGRAM) {
    throw tooComplex("The compiled pattern is larger than " + MAX_PROGRAM + " instructions, which is more than one search will run.");
  }
  switch (node.kind) {
    case "char":
      prog.push({ op: "char", test: node.test });
      return;
    case "assert":
      prog.push({ op: "assert", at: node.at });
      return;
    case "concat":
      for (const item of node.items) compileNode(item, prog);
      return;
    case "alt": {
      const jumps: number[] = [];
      node.branches.forEach((branch, index) => {
        if (index === node.branches.length - 1) {
          compileNode(branch, prog);
          return;
        }
        const split = prog.length;
        prog.push({ op: "split", a: split + 1, b: -1 });
        compileNode(branch, prog);
        jumps.push(prog.length);
        prog.push({ op: "jmp", to: -1 });
        (prog[split] as { op: "split"; a: number; b: number }).b = prog.length;
      });
      for (const at of jumps) (prog[at] as { op: "jmp"; to: number }).to = prog.length;
      return;
    }
    case "repeat": {
      for (let index = 0; index < node.min; index += 1) compileNode(node.body, prog);
      if (node.max === Number.POSITIVE_INFINITY) {
        const split = prog.length;
        prog.push({ op: "split", a: split + 1, b: -1 });
        compileNode(node.body, prog);
        prog.push({ op: "jmp", to: split });
        (prog[split] as { op: "split"; a: number; b: number }).b = prog.length;
        return;
      }
      for (let index = node.min; index < node.max; index += 1) {
        const split = prog.length;
        prog.push({ op: "split", a: split + 1, b: -1 });
        compileNode(node.body, prog);
        (prog[split] as { op: "split"; a: number; b: number }).b = prog.length;
      }
      return;
    }
  }
}

function isWordCode(code: number): boolean {
  return (code >= 48 && code <= 57) || (code >= 65 && code <= 90) || (code >= 97 && code <= 122) || code === 95;
}

function assertionHolds(at: AssertKind, line: string, pos: number): boolean {
  switch (at) {
    case "start":
      return pos === 0;
    case "end":
      return pos === line.length;
    case "word": {
      const before = pos > 0 ? isWordCode(line.charCodeAt(pos - 1)) : false;
      const after = pos < line.length ? isWordCode(line.charCodeAt(pos)) : false;
      return before !== after;
    }
    case "not-word": {
      const before = pos > 0 ? isWordCode(line.charCodeAt(pos - 1)) : false;
      const after = pos < line.length ? isWordCode(line.charCodeAt(pos)) : false;
      return before === after;
    }
  }
}

/**
 * One reusable machine per pattern: the state set is swept per character, and the
 * arrays and stamps are kept between lines so a whole file does not allocate a
 * fresh VM for every row.
 */
function createMachine(prog: Instr[]): (line: string) => boolean {
  const size = prog.length;
  const stamp = new Int32Array(size);
  let generation = 0;
  let current: number[] = [];
  let next: number[] = [];
  const stack: number[] = [];

  const add = (list: number[], start: number, line: string, pos: number): void => {
    stack.length = 0;
    stack.push(start);
    while (stack.length) {
      const pc = stack.pop() as number;
      if (pc < 0 || pc >= size) continue;
      if (stamp[pc] === generation) continue;
      stamp[pc] = generation;
      const instr = prog[pc];
      if (instr.op === "jmp") {
        stack.push(instr.to);
      } else if (instr.op === "split") {
        stack.push(instr.b);
        stack.push(instr.a);
      } else if (instr.op === "assert") {
        if (assertionHolds(instr.at, line, pos)) stack.push(pc + 1);
      } else {
        list.push(pc);
      }
    }
  };

  return (line: string): boolean => {
    generation += 1;
    if (generation === 0x7fffffff) {
      stamp.fill(0);
      generation = 1;
    }
    current.length = 0;
    add(current, 0, line, 0);
    for (let pos = 0; ; pos += 1) {
      // A search is unanchored: an attempt may begin at every character, which is
      // what prepending ".*?" would do. Without this, "^" still works and every
      // other pattern silently matched only at position 0.
      add(current, 0, line, pos);
      for (const pc of current) if (prog[pc].op === "match") return true;
      if (pos === line.length) return false;
      generation += 1;
      if (generation === 0x7fffffff) {
        stamp.fill(0);
        generation = 1;
      }
      next.length = 0;
      const code = line.charCodeAt(pos);
      for (const pc of current) {
        const instr = prog[pc];
        if (instr.op === "char" && instr.test(code)) add(next, pc + 1, line, pos + 1);
      }
      const swap = current;
      current = next;
      next = swap;
    }
  };
}

/** Compile one pattern. Throws LinearRegexError with a stable code and a sentence. */
export function compileLinearRegex(source: string): LinearRegex {
  const text = String(source ?? "");
  if (text.length > 2000) {
    throw tooComplex("The pattern is longer than 2000 characters, which is more than one search will compile.");
  }
  const ast = new Parser(text).parse();
  const plain = literalText(ast);
  if (plain !== null) {
    return { source: text, literal: true, instructions: plain.length, test: (line) => line.includes(plain) };
  }
  const prog: Instr[] = [];
  compileNode(ast, prog);
  prog.push({ op: "match" });
  if (prog.length > MAX_PROGRAM) {
    throw tooComplex("The compiled pattern is larger than " + MAX_PROGRAM + " instructions, which is more than one search will run.");
  }
  return { source: text, literal: false, instructions: prog.length, test: createMachine(prog) };
}
