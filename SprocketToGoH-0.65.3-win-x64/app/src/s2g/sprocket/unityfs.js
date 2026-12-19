'use strict';

const fs = require('fs');

const COMPRESSION_MASK = 0x3f;
const BLOCKS_INFO_AT_END = 0x80;
const BLOCK_INFO_NEEDS_PADDING = 0x200;

class UnityFsError extends Error {
  constructor(message, code) {
    super(message);
    this.name = 'UnityFsError';
    this.code = code;
  }
}

function align(value, boundary) {
  return Math.ceil(value / boundary) * boundary;
}

function readCString(buffer, state) {
  const end = buffer.indexOf(0, state.offset);
  if (end < 0) throw new UnityFsError('Unterminated UnityFS string.', 'UNITYFS_STRING');
  const value = buffer.toString('utf8', state.offset, end);
  state.offset = end + 1;
  return value;
}

function readUInt32BE(buffer, state) {
  if (state.offset + 4 > buffer.length) throw new UnityFsError('Truncated UnityFS data.', 'UNITYFS_TRUNCATED');
  const value = buffer.readUInt32BE(state.offset);
  state.offset += 4;
  return value;
}

function readInt64BE(buffer, state) {
  if (state.offset + 8 > buffer.length) throw new UnityFsError('Truncated UnityFS data.', 'UNITYFS_TRUNCATED');
  const value = buffer.readBigInt64BE(state.offset);
  state.offset += 8;
  if (value < 0 || value > BigInt(Number.MAX_SAFE_INTEGER)) {
    throw new UnityFsError('UnityFS offset is outside the JavaScript safe range.', 'UNITYFS_RANGE');
  }
  return Number(value);
}

function decodeLz4Block(input, outputSize) {
  const output = Buffer.alloc(outputSize);
  let source = 0;
  let target = 0;
  while (source < input.length) {
    const token = input[source++];
    let literalLength = token >>> 4;
    if (literalLength === 15) {
      let extension;
      do {
        if (source >= input.length) throw new UnityFsError('Truncated LZ4 literal length.', 'UNITYFS_LZ4');
        extension = input[source++];
        literalLength += extension;
      } while (extension === 255);
    }
    if (source + literalLength > input.length || target + literalLength > output.length) {
      throw new UnityFsError('Invalid LZ4 literal range.', 'UNITYFS_LZ4');
    }
    input.copy(output, target, source, source + literalLength);
    source += literalLength;
    target += literalLength;
    if (source === input.length) break;
    if (source + 2 > input.length) throw new UnityFsError('Truncated LZ4 match offset.', 'UNITYFS_LZ4');
    const matchOffset = input.readUInt16LE(source);
    source += 2;
    if (!matchOffset || matchOffset > target) throw new UnityFsError('Invalid LZ4 match offset.', 'UNITYFS_LZ4');
    let matchLength = token & 0x0f;
    if (matchLength === 15) {
      let extension;
      do {
        if (source >= input.length) throw new UnityFsError('Truncated LZ4 match length.', 'UNITYFS_LZ4');
        extension = input[source++];
        matchLength += extension;
      } while (extension === 255);
    }
    matchLength += 4;
    if (target + matchLength > output.length) throw new UnityFsError('Invalid LZ4 match range.', 'UNITYFS_LZ4');
    for (let index = 0; index < matchLength; index += 1) {
      output[target] = output[target - matchOffset];
      target += 1;
    }
  }
  if (target !== output.length) {
    throw new UnityFsError(`LZ4 output size mismatch: ${target} != ${output.length}.`, 'UNITYFS_LZ4_SIZE');
  }
  return output;
}

function decompress(input, outputSize, flags) {
  const compression = flags & COMPRESSION_MASK;
  if (compression === 0) {
    if (input.length !== outputSize) throw new UnityFsError('Raw UnityFS block size mismatch.', 'UNITYFS_RAW_SIZE');
    return Buffer.from(input);
  }
  if (compression === 2 || compression === 3) return decodeLz4Block(input, outputSize);
  throw new UnityFsError(`Unsupported UnityFS compression type ${compression}.`, 'UNITYFS_COMPRESSION');
}

function parseBlocksInfo(buffer) {
  const state = { offset: 16 }; // Unused bundle hash.
  const blockCount = readUInt32BE(buffer, state);
  const blocks = [];
  for (let index = 0; index < blockCount; index += 1) {
    const uncompressedSize = readUInt32BE(buffer, state);
    const compressedSize = readUInt32BE(buffer, state);
    if (state.offset + 2 > buffer.length) throw new UnityFsError('Truncated UnityFS block table.', 'UNITYFS_TRUNCATED');
    const flags = buffer.readUInt16BE(state.offset);
    state.offset += 2;
    blocks.push({ uncompressedSize, compressedSize, flags });
  }
  const nodeCount = readUInt32BE(buffer, state);
  const nodes = [];
  for (let index = 0; index < nodeCount; index += 1) {
    const offset = readInt64BE(buffer, state);
    const size = readInt64BE(buffer, state);
    const flags = readUInt32BE(buffer, state);
    const name = readCString(buffer, state);
    nodes.push({ name, offset, size, flags });
  }
  return { blocks, nodes };
}

function parseUnityFs(buffer) {
  if (!Buffer.isBuffer(buffer)) throw new TypeError('UnityFS input must be a Buffer.');
  const state = { offset: 0 };
  const signature = readCString(buffer, state);
  if (signature !== 'UnityFS') throw new UnityFsError(`Unsupported bundle signature ${signature}.`, 'UNITYFS_SIGNATURE');
  const format = readUInt32BE(buffer, state);
  const unityVersion = readCString(buffer, state);
  const unityRevision = readCString(buffer, state);
  const fileSize = readInt64BE(buffer, state);
  const compressedInfoSize = readUInt32BE(buffer, state);
  const uncompressedInfoSize = readUInt32BE(buffer, state);
  const flags = readUInt32BE(buffer, state);
  if (fileSize !== buffer.length) {
    throw new UnityFsError(`UnityFS file size mismatch: ${fileSize} != ${buffer.length}.`, 'UNITYFS_FILE_SIZE');
  }

  let infoOffset;
  if (flags & BLOCKS_INFO_AT_END) infoOffset = buffer.length - compressedInfoSize;
  else infoOffset = (flags & BLOCK_INFO_NEEDS_PADDING) ? align(state.offset, 16) : state.offset;
  const compressedInfo = buffer.subarray(infoOffset, infoOffset + compressedInfoSize);
  const blocksInfo = decompress(compressedInfo, uncompressedInfoSize, flags);
  const { blocks, nodes } = parseBlocksInfo(blocksInfo);

  let dataOffset;
  if (flags & BLOCKS_INFO_AT_END) dataOffset = (flags & BLOCK_INFO_NEEDS_PADDING) ? align(state.offset, 16) : state.offset;
  else {
    dataOffset = infoOffset + compressedInfoSize;
    if (flags & BLOCK_INFO_NEEDS_PADDING) dataOffset = align(dataOffset, 16);
  }
  const chunks = [];
  let cursor = dataOffset;
  for (const block of blocks) {
    const compressed = buffer.subarray(cursor, cursor + block.compressedSize);
    if (compressed.length !== block.compressedSize) throw new UnityFsError('Truncated UnityFS content block.', 'UNITYFS_TRUNCATED');
    chunks.push(decompress(compressed, block.uncompressedSize, block.flags));
    cursor += block.compressedSize;
  }
  const content = Buffer.concat(chunks);
  const files = nodes.map((node) => {
    const data = content.subarray(node.offset, node.offset + node.size);
    if (data.length !== node.size) throw new UnityFsError(`Truncated UnityFS node ${node.name}.`, 'UNITYFS_NODE_RANGE');
    return { ...node, data };
  });
  return {
    format,
    unityVersion,
    unityRevision,
    flags,
    blocks,
    files
  };
}

function readUnityFs(filePath) {
  return parseUnityFs(fs.readFileSync(filePath));
}

module.exports = {
  UnityFsError,
  decodeLz4Block,
  parseUnityFs,
  readUnityFs
};
