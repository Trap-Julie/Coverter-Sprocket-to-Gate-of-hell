'use strict';

const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

const EOCD_SIGNATURE = 0x06054b50;
const CENTRAL_SIGNATURE = 0x02014b50;
const LOCAL_SIGNATURE = 0x04034b50;
const ZIP64_EOCD_SIGNATURE = 0x06064b50;
const ZIP64_LOCATOR_SIGNATURE = 0x07064b50;
const MAX_EOCD_SEARCH = 0xffff + 22;

class PakError extends Error {
  constructor(message, code) {
    super(message);
    this.name = 'PakError';
    this.code = code;
  }
}

function readExact(fd, length, position) {
  const buffer = Buffer.alloc(length);
  let offset = 0;
  while (offset < length) {
    const bytesRead = fs.readSync(fd, buffer, offset, length - offset, position + offset);
    if (!bytesRead) throw new PakError('Unexpected end of PAK file.', 'GOH_PAK_TRUNCATED');
    offset += bytesRead;
  }
  return buffer;
}

function normalizeEntryName(name) {
  return name.replace(/\\/g, '/').replace(/^\.\//, '');
}

function uint64AsNumber(buffer, offset, label) {
  const value = buffer.readBigUInt64LE(offset);
  if (value > BigInt(Number.MAX_SAFE_INTEGER)) {
    throw new PakError(`${label} exceeds JavaScript safe integer range.`, 'GOH_PAK_ZIP64_RANGE');
  }
  return Number(value);
}

function applyZip64Extra(extra, values) {
  let cursor = 0;
  while (cursor + 4 <= extra.length) {
    const headerId = extra.readUInt16LE(cursor);
    const size = extra.readUInt16LE(cursor + 2);
    const dataStart = cursor + 4;
    const dataEnd = dataStart + size;
    if (dataEnd > extra.length) break;
    if (headerId === 0x0001) {
      let valueOffset = dataStart;
      if (values.uncompressedSize === 0xffffffff) {
        values.uncompressedSize = uint64AsNumber(extra, valueOffset, 'ZIP64 uncompressed size');
        valueOffset += 8;
      }
      if (values.compressedSize === 0xffffffff) {
        values.compressedSize = uint64AsNumber(extra, valueOffset, 'ZIP64 compressed size');
        valueOffset += 8;
      }
      if (values.localHeaderOffset === 0xffffffff) {
        values.localHeaderOffset = uint64AsNumber(extra, valueOffset, 'ZIP64 local-header offset');
      }
      return values;
    }
    cursor = dataEnd;
  }
  return values;
}

class PakArchive {
  constructor(filePath) {
    this.path = path.resolve(filePath);
    this.fd = null;
    this.entries = new Map();
    this.stat = null;
    this.open();
  }

  open() {
    try {
      this.fd = fs.openSync(this.path, 'r');
      this.stat = fs.fstatSync(this.fd);
      this._readDirectory();
    } catch (error) {
      this.close();
      if (error instanceof PakError) throw error;
      throw new PakError(`Unable to open PAK: ${this.path}`, 'GOH_PAK_OPEN_FAILED');
    }
  }

  close() {
    if (this.fd !== null) {
      fs.closeSync(this.fd);
      this.fd = null;
    }
  }

  _readDirectory() {
    const tailLength = Math.min(this.stat.size, MAX_EOCD_SEARCH);
    const tailOffset = this.stat.size - tailLength;
    const tail = readExact(this.fd, tailLength, tailOffset);
    let eocdOffset = -1;
    for (let index = tail.length - 22; index >= 0; index -= 1) {
      if (tail.readUInt32LE(index) === EOCD_SIGNATURE) {
        eocdOffset = index;
        break;
      }
    }
    if (eocdOffset < 0) {
      throw new PakError('ZIP end-of-central-directory record not found.', 'GOH_PAK_EOCD_MISSING');
    }

    let entryCount = tail.readUInt16LE(eocdOffset + 10);
    let directorySize = tail.readUInt32LE(eocdOffset + 12);
    let directoryOffset = tail.readUInt32LE(eocdOffset + 16);
    if (entryCount === 0xffff || directorySize === 0xffffffff || directoryOffset === 0xffffffff) {
      const absoluteEocdOffset = tailOffset + eocdOffset;
      if (absoluteEocdOffset < 20) {
        throw new PakError('ZIP64 locator is missing.', 'GOH_PAK_ZIP64_LOCATOR_MISSING');
      }
      const locator = readExact(this.fd, 20, absoluteEocdOffset - 20);
      if (locator.readUInt32LE(0) !== ZIP64_LOCATOR_SIGNATURE) {
        throw new PakError('ZIP64 locator is missing.', 'GOH_PAK_ZIP64_LOCATOR_MISSING');
      }
      const zip64Offset = uint64AsNumber(locator, 8, 'ZIP64 EOCD offset');
      const zip64 = readExact(this.fd, 56, zip64Offset);
      if (zip64.readUInt32LE(0) !== ZIP64_EOCD_SIGNATURE) {
        throw new PakError('ZIP64 end-of-directory record is invalid.', 'GOH_PAK_ZIP64_EOCD_INVALID');
      }
      entryCount = uint64AsNumber(zip64, 32, 'ZIP64 entry count');
      directorySize = uint64AsNumber(zip64, 40, 'ZIP64 directory size');
      directoryOffset = uint64AsNumber(zip64, 48, 'ZIP64 directory offset');
    }

    const directory = readExact(this.fd, directorySize, directoryOffset);
    let cursor = 0;
    let parsedEntries = 0;
    while (cursor < directory.length && parsedEntries < entryCount) {
      if (cursor + 46 > directory.length || directory.readUInt32LE(cursor) !== CENTRAL_SIGNATURE) {
        throw new PakError('Invalid central-directory entry.', 'GOH_PAK_DIRECTORY_INVALID');
      }
      const flags = directory.readUInt16LE(cursor + 8);
      const method = directory.readUInt16LE(cursor + 10);
      let compressedSize = directory.readUInt32LE(cursor + 20);
      let uncompressedSize = directory.readUInt32LE(cursor + 24);
      const nameLength = directory.readUInt16LE(cursor + 28);
      const extraLength = directory.readUInt16LE(cursor + 30);
      const commentLength = directory.readUInt16LE(cursor + 32);
      let localHeaderOffset = directory.readUInt32LE(cursor + 42);
      const end = cursor + 46 + nameLength + extraLength + commentLength;
      if (end > directory.length) {
        throw new PakError('Truncated central-directory entry.', 'GOH_PAK_DIRECTORY_INVALID');
      }
      const name = normalizeEntryName(directory.subarray(cursor + 46, cursor + 46 + nameLength).toString('utf8'));
      const extra = directory.subarray(cursor + 46 + nameLength, cursor + 46 + nameLength + extraLength);
      ({ compressedSize, uncompressedSize, localHeaderOffset } = applyZip64Extra(extra, {
        compressedSize,
        uncompressedSize,
        localHeaderOffset
      }));
      if ([compressedSize, uncompressedSize, localHeaderOffset].includes(0xffffffff)) {
        throw new PakError(`ZIP64 values are missing for ${name}.`, 'GOH_PAK_ZIP64_EXTRA_MISSING');
      }
      this.entries.set(name, {
        name,
        flags,
        method,
        compressedSize,
        uncompressedSize,
        localHeaderOffset,
        isDirectory: name.endsWith('/')
      });
      cursor = end;
      parsedEntries += 1;
    }
    if (parsedEntries !== entryCount) {
      throw new PakError(
        `Expected ${entryCount} entries but parsed ${parsedEntries}.`,
        'GOH_PAK_ENTRY_COUNT_MISMATCH'
      );
    }
  }

  list(prefix = '') {
    const normalizedPrefix = normalizeEntryName(prefix);
    return [...this.entries.values()].filter((entry) => entry.name.startsWith(normalizedPrefix));
  }

  has(name) {
    return this.entries.has(normalizeEntryName(name));
  }

  read(name, options = {}) {
    if (this.fd === null) throw new PakError('PAK archive is closed.', 'GOH_PAK_CLOSED');
    const normalizedName = normalizeEntryName(name);
    const entry = this.entries.get(normalizedName);
    if (!entry || entry.isDirectory) {
      throw new PakError(`PAK entry not found: ${normalizedName}`, 'GOH_PAK_ENTRY_MISSING');
    }
    const maximum = options.maxUncompressedSize || 32 * 1024 * 1024;
    if (entry.uncompressedSize > maximum) {
      throw new PakError(
        `PAK entry exceeds the ${maximum}-byte safety limit: ${normalizedName}`,
        'GOH_PAK_ENTRY_TOO_LARGE'
      );
    }
    if (entry.flags & 0x1) {
      throw new PakError(`Encrypted PAK entry is unsupported: ${normalizedName}`, 'GOH_PAK_ENCRYPTED');
    }

    const local = readExact(this.fd, 30, entry.localHeaderOffset);
    if (local.readUInt32LE(0) !== LOCAL_SIGNATURE) {
      throw new PakError(`Invalid local header for ${normalizedName}.`, 'GOH_PAK_LOCAL_HEADER_INVALID');
    }
    const nameLength = local.readUInt16LE(26);
    const extraLength = local.readUInt16LE(28);
    const dataOffset = entry.localHeaderOffset + 30 + nameLength + extraLength;
    const compressed = readExact(this.fd, entry.compressedSize, dataOffset);
    let data;
    if (entry.method === 0) data = compressed;
    else if (entry.method === 8) data = zlib.inflateRawSync(compressed);
    else {
      throw new PakError(
        `Unsupported ZIP compression method ${entry.method} for ${normalizedName}.`,
        'GOH_PAK_COMPRESSION_UNSUPPORTED'
      );
    }
    if (data.length !== entry.uncompressedSize) {
      throw new PakError(`Size mismatch for ${normalizedName}.`, 'GOH_PAK_ENTRY_SIZE_MISMATCH');
    }
    return data;
  }

  readText(name, encoding = 'utf8') {
    return this.read(name).toString(encoding).replace(/^\uFEFF/, '');
  }
}

function withPakArchive(filePath, callback) {
  const archive = new PakArchive(filePath);
  try {
    return callback(archive);
  } finally {
    archive.close();
  }
}

module.exports = { PakArchive, PakError, withPakArchive, normalizeEntryName };
