'use strict';

class SdlParseError extends Error {
  constructor(message, offset) {
    super(`${message} at offset ${offset}.`);
    this.name = 'SdlParseError';
    this.code = 'GOH_SDL_PARSE_FAILED';
    this.offset = offset;
  }
}

const SCIENTIFIC_NUMBER = /(^|[^A-Za-z0-9_.])([-+]?(?:\d+\.?\d*|\.\d+)[eE][-+]?\d+)(?=$|[^A-Za-z0-9_.])/gm;
const NON_FINITE_NUMBER = /(^|[^A-Za-z0-9_.])(?:NaN|[-+]?Infinity)(?=$|[^A-Za-z0-9_.])/gm;

function formatSdlNumber(value) {
  const number = Number(value);
  if (!Number.isFinite(number)) throw new TypeError(`Non-finite SDL number: ${value}`);
  if (Object.is(number, -0)) return '0';
  const fixed = number.toFixed(15).replace(/(?:\.0+|(?:(\.[0-9]*?)0+))$/, '$1');
  return fixed === '-0' ? '0' : fixed;
}

function unsafeSdlNumbers(text) {
  const source = String(text || '');
  const matches = [];
  for (const pattern of [SCIENTIFIC_NUMBER, NON_FINITE_NUMBER]) {
    pattern.lastIndex = 0;
    let match;
    while ((match = pattern.exec(source)) !== null) {
      matches.push(match[2] || match[0].trim());
      if (match[0].length === 0) pattern.lastIndex += 1;
    }
  }
  return matches;
}

function normalizeSdlNumbers(text) {
  const source = String(text || '');
  NON_FINITE_NUMBER.lastIndex = 0;
  const invalid = NON_FINITE_NUMBER.exec(source);
  if (invalid) {
    const snippet = source.slice(Math.max(0, invalid.index - 60), invalid.index + invalid[0].length + 60)
      .replace(/\s+/g, ' ');
    throw new TypeError(`Non-finite SDL number: ${invalid[0].trim()} at offset ${invalid.index} near ${snippet}`);
  }
  SCIENTIFIC_NUMBER.lastIndex = 0;
  return source.replace(SCIENTIFIC_NUMBER, (match, prefix, number) => `${prefix}${formatSdlNumber(number)}`);
}

function tokenize(text) {
  const tokens = [];
  let index = 0;
  while (index < text.length) {
    const char = text[index];
    if (/\s/.test(char)) {
      index += 1;
      continue;
    }
    if (char === ';' || (char === '/' && text[index + 1] === '/')) {
      while (index < text.length && text[index] !== '\n') index += 1;
      continue;
    }
    if ('{}()'.includes(char)) {
      tokens.push({ type: char, value: char, offset: index });
      index += 1;
      continue;
    }
    if (char === '"') {
      const start = index;
      index += 1;
      let value = '';
      let closed = false;
      while (index < text.length) {
        const current = text[index];
        if (current === '"') {
          index += 1;
          closed = true;
          break;
        }
        if (current === '\\' && index + 1 < text.length) {
          const escaped = text[index + 1];
          const replacements = { n: '\n', r: '\r', t: '\t', '"': '"', '\\': '\\' };
          value += Object.prototype.hasOwnProperty.call(replacements, escaped)
            ? replacements[escaped]
            : escaped;
          index += 2;
        } else {
          value += current;
          index += 1;
        }
      }
      if (!closed) throw new SdlParseError('Unterminated string', start);
      tokens.push({ type: 'string', value, offset: start });
      continue;
    }

    const start = index;
    while (
      index < text.length &&
      !/\s/.test(text[index]) &&
      !'{}();'.includes(text[index]) &&
      !(text[index] === '/' && text[index + 1] === '/')
    ) {
      index += 1;
    }
    if (index === start) throw new SdlParseError(`Unexpected character ${char}`, index);
    tokens.push({ type: 'atom', value: text.slice(start, index), offset: start });
  }
  return tokens;
}

function parseSdl(text) {
  const tokens = tokenize(text);
  let index = 0;

  function parseSequence(closing = null) {
    const children = [];
    while (index < tokens.length) {
      const token = tokens[index];
      if (closing && token.type === closing) {
        index += 1;
        return children;
      }
      if (token.type === '}' || token.type === ')') {
        throw new SdlParseError(`Unexpected ${token.value}`, token.offset);
      }
      if (token.type === '{' || token.type === '(') {
        index += 1;
        children.push({
          kind: token.type === '{' ? 'brace' : 'paren',
          offset: token.offset,
          children: parseSequence(token.type === '{' ? '}' : ')')
        });
      } else {
        index += 1;
        children.push({ kind: token.type, value: token.value, offset: token.offset });
      }
    }
    if (closing) throw new SdlParseError(`Missing ${closing}`, text.length);
    return children;
  }

  return { kind: 'root', children: parseSequence() };
}

function scalar(node) {
  if (!node || (node.kind !== 'atom' && node.kind !== 'string')) return null;
  const numeric = Number(node.value);
  return node.kind === 'atom' && Number.isFinite(numeric) ? numeric : node.value;
}

function groupName(node) {
  return node && Array.isArray(node.children) ? scalar(node.children[0]) : null;
}

function groups(node, kind = null) {
  if (!node || !Array.isArray(node.children)) return [];
  return node.children.filter((child) =>
    Array.isArray(child.children) && (!kind || child.kind === kind)
  );
}

function findGroups(node, name, recursive = true) {
  const result = [];
  for (const child of groups(node)) {
    if (groupName(child) === name) result.push(child);
    if (recursive) result.push(...findGroups(child, name, true));
  }
  return result;
}

function namedArguments(node) {
  const result = {};
  if (!node || !Array.isArray(node.children)) return result;
  for (let index = 1; index < node.children.length; index += 1) {
    const keyNode = node.children[index];
    const valueNode = node.children[index + 1];
    if (keyNode && keyNode.kind === 'atom' && valueNode && valueNode.kind === 'paren') {
      const values = valueNode.children.map(scalar).filter((value) => value !== null);
      result[keyNode.value] = values.length <= 1 ? values[0] : values;
      index += 1;
    }
  }
  return result;
}

function positionalValues(node) {
  if (!node || !Array.isArray(node.children)) return [];
  return node.children.slice(1).map(scalar).filter((value) => value !== null);
}

module.exports = {
  SdlParseError,
  formatSdlNumber,
  unsafeSdlNumbers,
  normalizeSdlNumbers,
  tokenize,
  parseSdl,
  scalar,
  groupName,
  groups,
  findGroups,
  namedArguments,
  positionalValues
};
