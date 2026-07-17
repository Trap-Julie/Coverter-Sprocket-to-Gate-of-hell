'use strict';

const zlib = require('zlib');

const PNG_SIGNATURE = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
let crcTable = null;

function crc32(buffer) {
  if (!crcTable) {
    crcTable = Array.from({ length: 256 }, (_unused, index) => {
      let value = index;
      for (let bit = 0; bit < 8; bit += 1) value = (value & 1) ? 0xedb88320 ^ (value >>> 1) : value >>> 1;
      return value >>> 0;
    });
  }
  let crc = 0xffffffff;
  for (const value of buffer) crc = crcTable[(crc ^ value) & 0xff] ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}

function pngChunk(type, data) {
  const typeBuffer = Buffer.from(type, 'ascii');
  const chunk = Buffer.alloc(12 + data.length);
  chunk.writeUInt32BE(data.length, 0);
  typeBuffer.copy(chunk, 4);
  data.copy(chunk, 8);
  chunk.writeUInt32BE(crc32(Buffer.concat([typeBuffer, data])), 8 + data.length);
  return chunk;
}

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

function encodeUnitIconTga(image) {
  const header = Buffer.alloc(18);
  header[2] = 2;
  header.writeUInt16LE(image.width, 12);
  header.writeUInt16LE(image.height, 14);
  header[16] = 32;
  header[17] = 0x08;
  const pixels = Buffer.alloc(image.rgba.length);
  let target = 0;
  for (let y = image.height - 1; y >= 0; y -= 1) {
    for (let x = 0; x < image.width; x += 1) {
      const source = (y * image.width + x) * 4;
      const alpha = image.rgba[source + 3] / 255;
      pixels[target] = Math.round(image.rgba[source + 2] * alpha);
      pixels[target + 1] = Math.round(image.rgba[source + 1] * alpha);
      pixels[target + 2] = Math.round(image.rgba[source] * alpha);
      pixels[target + 3] = 255;
      target += 4;
    }
  }
  const footer = Buffer.alloc(26);
  Buffer.from('TRUEVISION-XFILE.\0', 'ascii').copy(footer, 8);
  return Buffer.concat([header, pixels, footer]);
}

function encodePng(image) {
  const header = Buffer.alloc(13);
  header.writeUInt32BE(image.width, 0);
  header.writeUInt32BE(image.height, 4);
  header[8] = 8;
  header[9] = 6;
  const rowBytes = image.width * 4;
  const scanlines = Buffer.alloc((rowBytes + 1) * image.height);
  for (let y = 0; y < image.height; y += 1) {
    const target = y * (rowBytes + 1);
    scanlines[target] = 0;
    image.rgba.copy(scanlines, target + 1, y * rowBytes, (y + 1) * rowBytes);
  }
  return Buffer.concat([
    PNG_SIGNATURE,
    pngChunk('IHDR', header),
    pngChunk('IDAT', zlib.deflateSync(scanlines, { level: 9 })),
    pngChunk('IEND', Buffer.alloc(0))
  ]);
}

function clamp01(value) {
  return Math.max(0, Math.min(1, Number(value)));
}

function paintNoise(x, y, seed = 0) {
  const value = Math.sin((x + seed * 17.17) * 12.9898 + (y + seed * 7.31) * 78.233) * 43758.5453;
  return value - Math.floor(value);
}

function applyPaintJob(image, paint = {}) {
  paint = paint || {};
  const saturation = Number.isFinite(Number(paint.saturation)) ? Math.max(0, Number(paint.saturation)) : 1;
  const tint = Array.isArray(paint.tint) ? paint.tint.map((value) => clamp01(value)) : [1, 1, 1];
  const condition = Number.isFinite(Number(paint.condition)) ? clamp01(paint.condition) : 1;
  const grime = Number.isFinite(Number(paint.grime)) ? clamp01(paint.grime) : 0;
  const rgba = Buffer.alloc(image.rgba.length);
  for (let pixel = 0; pixel < image.width * image.height; pixel += 1) {
    const offset = pixel * 4;
    const x = pixel % image.width;
    const y = Math.floor(pixel / image.width);
    const source = [image.rgba[offset], image.rgba[offset + 1], image.rgba[offset + 2]].map((value) => value / 255);
    const luminance = source[0] * 0.2126 + source[1] * 0.7152 + source[2] * 0.0722;
    const saturated = source.map((value) => luminance + (value - luminance) * saturation);
    const broadDirt = (paintNoise(Math.floor(x / 19), Math.floor(y / 19), 3) * 0.65) +
      (paintNoise(Math.floor(x / 61), Math.floor(y / 61), 11) * 0.35);
    const grimeAmount = grime * (0.08 + broadDirt * 0.28);
    const wearNoise = paintNoise(x, y, 29);
    const scratchNoise = paintNoise(Math.floor((x + y * 3) / 5), Math.floor(y / 23), 47);
    const chips = wearNoise > 0.88 ? (wearNoise - 0.88) / 0.12 : 0;
    const scratches = scratchNoise > 0.965 ? (scratchNoise - 0.965) / 0.035 : 0;
    const wear = clamp01((1 - condition) * Math.max(chips, scratches * 0.8));
    for (let channel = 0; channel < 3; channel += 1) {
      const tinted = saturated[channel] * tint[channel];
      const exposedMetal = [0.34, 0.31, 0.27][channel] * (0.65 + luminance * 0.35);
      const worn = tinted * (1 - wear) + exposedMetal * wear;
      const dirt = [0.12, 0.09, 0.055][channel] * (0.75 + broadDirt * 0.25);
      rgba[offset + channel] = Math.round(clamp01(worn * (1 - grimeAmount) + dirt * grimeAmount) * 255);
    }
    rgba[offset + 3] = image.rgba[offset + 3];
  }
  return { width: image.width, height: image.height, rgba };
}

function solidImage(red, green, blue, alpha = 255, size = 2) {
  const rgba = Buffer.alloc(size * size * 4);
  for (let offset = 0; offset < rgba.length; offset += 4) {
    rgba[offset] = red; rgba[offset + 1] = green; rgba[offset + 2] = blue; rgba[offset + 3] = alpha;
  }
  return { width: size, height: size, rgba };
}

function specularFromArm(image, paint = {}) {
  paint = paint || {};
  const roughnessOverride = Number.isFinite(Number(paint.roughness)) ? clamp01(paint.roughness) : null;
  const metallicOverride = Number.isFinite(Number(paint.metallic)) ? clamp01(paint.metallic) : null;
  const rgba = Buffer.alloc(image.rgba.length);
  for (let offset = 0; offset < image.rgba.length; offset += 4) {
    const roughness = roughnessOverride === null ? image.rgba[offset + 1] / 255 : roughnessOverride;
    const metallic = metallicOverride === null ? image.rgba[offset + 2] / 255 : metallicOverride;
    const intensity = Math.round(clamp01((0.08 + metallic * 0.72) * (1 - roughness * 0.72)) * 255);
    rgba[offset] = rgba[offset + 1] = rgba[offset + 2] = intensity;
    rgba[offset + 3] = 255;
  }
  return { width: image.width, height: image.height, rgba };
}

function blendWithPaintMask(base, painted, mask, channel = 1) {
  const rgba = Buffer.alloc(base.rgba.length);
  for (let pixel = 0; pixel < base.width * base.height; pixel += 1) {
    const offset = pixel * 4;
    const maskX = Math.min(mask.width - 1, Math.floor((pixel % base.width) * mask.width / base.width));
    const maskY = Math.min(mask.height - 1, Math.floor(Math.floor(pixel / base.width) * mask.height / base.height));
    const amount = mask.rgba[(maskY * mask.width + maskX) * 4 + channel] / 255;
    for (let colour = 0; colour < 3; colour += 1) {
      rgba[offset + colour] = Math.round(base.rgba[offset + colour] * (1 - amount) + painted.rgba[offset + colour] * amount);
    }
    rgba[offset + 3] = base.rgba[offset + 3];
  }
  return { width: base.width, height: base.height, rgba };
}

function rgb565(red, green, blue) {
  return ((red >> 3) << 11) | ((green >> 2) << 5) | (blue >> 3);
}

function fromRgb565(value) {
  return [
    Math.round(((value >> 11) & 31) * 255 / 31),
    Math.round(((value >> 5) & 63) * 255 / 63),
    Math.round((value & 31) * 255 / 31)
  ];
}

function colourDistance(left, right) {
  return (left[0] - right[0]) ** 2 + (left[1] - right[1]) ** 2 + (left[2] - right[2]) ** 2;
}

function encodeBc3Block(pixels) {
  const block = Buffer.alloc(16);
  const alphas = pixels.map((pixel) => pixel[3]);
  let alpha0 = Math.max(...alphas);
  let alpha1 = Math.min(...alphas);
  if (alpha0 === alpha1) alpha1 = alpha0 ? alpha0 - 1 : 0;
  block[0] = alpha0;
  block[1] = alpha1;
  const alphaPalette = [alpha0, alpha1];
  for (let index = 1; index <= 6; index += 1) {
    alphaPalette.push(Math.round(((7 - index) * alpha0 + index * alpha1) / 7));
  }
  let alphaBits = 0n;
  pixels.forEach((pixel, pixelIndex) => {
    let selected = 0;
    let distance = Infinity;
    alphaPalette.forEach((value, index) => {
      const candidate = Math.abs(pixel[3] - value);
      if (candidate < distance) { distance = candidate; selected = index; }
    });
    alphaBits |= BigInt(selected) << BigInt(pixelIndex * 3);
  });
  for (let byte = 0; byte < 6; byte += 1) block[2 + byte] = Number((alphaBits >> BigInt(byte * 8)) & 0xffn);

  const colours = pixels.map((pixel) => pixel.slice(0, 3));
  const minimum = [0, 1, 2].map((channel) => Math.min(...colours.map((colour) => colour[channel])));
  const maximum = [0, 1, 2].map((channel) => Math.max(...colours.map((colour) => colour[channel])));
  let colour0 = rgb565(...maximum);
  let colour1 = rgb565(...minimum);
  if (colour0 < colour1) [colour0, colour1] = [colour1, colour0];
  if (colour0 === colour1) colour0 = Math.min(0xffff, colour0 + 1);
  block.writeUInt16LE(colour0, 8);
  block.writeUInt16LE(colour1, 10);
  const first = fromRgb565(colour0);
  const second = fromRgb565(colour1);
  const palette = [
    first,
    second,
    first.map((value, channel) => Math.round((2 * value + second[channel]) / 3)),
    first.map((value, channel) => Math.round((value + 2 * second[channel]) / 3))
  ];
  let colourBits = 0;
  pixels.forEach((pixel, pixelIndex) => {
    let selected = 0;
    let distance = Infinity;
    palette.forEach((colour, index) => {
      const candidate = colourDistance(pixel, colour);
      if (candidate < distance) { distance = candidate; selected = index; }
    });
    colourBits = (colourBits | (selected << (pixelIndex * 2))) >>> 0;
  });
  block.writeUInt32LE(colourBits, 12);
  return block;
}

function encodeBc3Level(image) {
  const blocks = [];
  for (let y = 0; y < image.height; y += 4) {
    for (let x = 0; x < image.width; x += 4) {
      const pixels = [];
      for (let dy = 0; dy < 4; dy += 1) {
        for (let dx = 0; dx < 4; dx += 1) {
          const sampleX = Math.min(image.width - 1, x + dx);
          const sampleY = Math.min(image.height - 1, y + dy);
          const offset = (sampleY * image.width + sampleX) * 4;
          pixels.push([...image.rgba.subarray(offset, offset + 4)]);
        }
      }
      blocks.push(encodeBc3Block(pixels));
    }
  }
  return Buffer.concat(blocks);
}

function downsample(image) {
  const width = Math.max(1, Math.floor(image.width / 2));
  const height = Math.max(1, Math.floor(image.height / 2));
  const rgba = Buffer.alloc(width * height * 4);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const sums = [0, 0, 0, 0];
      let count = 0;
      for (let dy = 0; dy < 2; dy += 1) {
        for (let dx = 0; dx < 2; dx += 1) {
          const sourceX = Math.min(image.width - 1, x * 2 + dx);
          const sourceY = Math.min(image.height - 1, y * 2 + dy);
          const source = (sourceY * image.width + sourceX) * 4;
          for (let channel = 0; channel < 4; channel += 1) sums[channel] += image.rgba[source + channel];
          count += 1;
        }
      }
      const target = (y * width + x) * 4;
      for (let channel = 0; channel < 4; channel += 1) rgba[target + channel] = Math.round(sums[channel] / count);
    }
  }
  return { width, height, rgba };
}

function encodeDdsBc3(image) {
  const levels = [];
  let current = image;
  while (true) {
    levels.push(encodeBc3Level(current));
    if (current.width === 1 && current.height === 1) break;
    current = downsample(current);
  }
  const header = Buffer.alloc(128);
  header.write('DDS ', 0, 'ascii');
  header.writeUInt32LE(124, 4);
  header.writeUInt32LE(0x000a1007, 8);
  header.writeUInt32LE(image.height, 12);
  header.writeUInt32LE(image.width, 16);
  header.writeUInt32LE(Math.max(1, Math.ceil(image.width / 4)) * Math.max(1, Math.ceil(image.height / 4)) * 16, 20);
  header.writeUInt32LE(levels.length, 28);
  header.writeUInt32LE(32, 76);
  header.writeUInt32LE(4, 80);
  header.write('DXT5', 84, 'ascii');
  header.writeUInt32LE(0x00401008, 108);
  return Buffer.concat([header, ...levels]);
}

module.exports = {
  decodePng,
  encodePng,
  encodeTga,
  encodeUnitIconTga,
  applyPaintJob,
  solidImage,
  specularFromArm,
  blendWithPaintMask,
  encodeDdsBc3
};
