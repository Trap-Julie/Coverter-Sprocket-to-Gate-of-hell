'use strict';

const zlib = require('zlib');

const PNG_SIGNATURE = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);

function paeth(a, b, c) {
  const p = a + b - c;
  const pa = Math.abs(p - a);
  const pb = Math.abs(p - b);
  const pc = Math.abs(p - c);
  return pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
}

function decodePng(buffer) {
  if (!buffer.subarray(0, 8).equals(PNG_SIGNATURE)) throw new Error('Unsupported image: PNG signature is missing.');
  let offset = 8;
  let header = null;
  let palette = null;
  let transparency = null;
  const idat = [];
  while (offset + 12 <= buffer.length) {
    const length = buffer.readUInt32BE(offset);
    const type = buffer.toString('ascii', offset + 4, offset + 8);
    const data = buffer.subarray(offset + 8, offset + 8 + length);
    if (type === 'IHDR') {
      header = {
        width: data.readUInt32BE(0), height: data.readUInt32BE(4),
        bitDepth: data[8], colorType: data[9], interlace: data[12]
      };
    } else if (type === 'PLTE') palette = data;
    else if (type === 'tRNS') transparency = data;
    else if (type === 'IDAT') idat.push(data);
    else if (type === 'IEND') break;
    offset += 12 + length;
  }
  if (!header || header.bitDepth !== 8 || header.interlace !== 0) {
    throw new Error('Only non-interlaced 8-bit PNG textures are supported.');
  }
  const channels = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 }[header.colorType];
  if (!channels) throw new Error(`Unsupported PNG color type ${header.colorType}.`);
  const rowBytes = header.width * channels;
  const source = zlib.inflateSync(Buffer.concat(idat));
  const raw = Buffer.alloc(rowBytes * header.height);
  let sourceOffset = 0;
  for (let y = 0; y < header.height; y += 1) {
    const filter = source[sourceOffset++];
    const rowOffset = y * rowBytes;
    for (let x = 0; x < rowBytes; x += 1) {
      const value = source[sourceOffset++];
      const left = x >= channels ? raw[rowOffset + x - channels] : 0;
      const up = y > 0 ? raw[rowOffset - rowBytes + x] : 0;
      const upperLeft = y > 0 && x >= channels ? raw[rowOffset - rowBytes + x - channels] : 0;
      const reconstructed = filter === 0 ? value
        : filter === 1 ? value + left
          : filter === 2 ? value + up
            : filter === 3 ? value + Math.floor((left + up) / 2)
              : filter === 4 ? value + paeth(left, up, upperLeft)
                : NaN;
      if (!Number.isFinite(reconstructed)) throw new Error(`Unsupported PNG row filter ${filter}.`);
      raw[rowOffset + x] = reconstructed & 0xff;
    }
  }
  const rgba = Buffer.alloc(header.width * header.height * 4);
  for (let pixel = 0; pixel < header.width * header.height; pixel += 1) {
    const sourceIndex = pixel * channels;
    const target = pixel * 4;
    if (header.colorType === 6) raw.copy(rgba, target, sourceIndex, sourceIndex + 4);
    else if (header.colorType === 2) {
      rgba[target] = raw[sourceIndex]; rgba[target + 1] = raw[sourceIndex + 1];
      rgba[target + 2] = raw[sourceIndex + 2]; rgba[target + 3] = 255;
    } else if (header.colorType === 0) {
      rgba[target] = rgba[target + 1] = rgba[target + 2] = raw[sourceIndex]; rgba[target + 3] = 255;
    } else if (header.colorType === 4) {
      rgba[target] = rgba[target + 1] = rgba[target + 2] = raw[sourceIndex]; rgba[target + 3] = raw[sourceIndex + 1];
    } else {
      const index = raw[sourceIndex];
      rgba[target] = palette && palette[index * 3] || 0;
      rgba[target + 1] = palette && palette[index * 3 + 1] || 0;
      rgba[target + 2] = palette && palette[index * 3 + 2] || 0;
      rgba[target + 3] = transparency && index < transparency.length ? transparency[index] : 255;
    }
  }
  return { width: header.width, height: header.height, rgba };
}

function encodeTga(image) {
  const header = Buffer.alloc(18);
  header[2] = 2;
  header.writeUInt16LE(image.width, 12);
  header.writeUInt16LE(image.height, 14);
  header[16] = 32;
  header[17] = 0x28;
  const pixels = Buffer.alloc(image.rgba.length);
  for (let offset = 0; offset < image.rgba.length; offset += 4) {
    pixels[offset] = image.rgba[offset + 2];
    pixels[offset + 1] = image.rgba[offset + 1];
    pixels[offset + 2] = image.rgba[offset];
    pixels[offset + 3] = image.rgba[offset + 3];
  }
  return Buffer.concat([header, pixels]);
}

module.exports = { decodePng, encodeTga };
