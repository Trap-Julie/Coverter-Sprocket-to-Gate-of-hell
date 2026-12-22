'use strict';

const {encodeDDS,toGemNormal}=require('./gem-dds');
const fs = require('fs');
const path = require('path');
const { extractAddressableTextures } = require('../sprocket/assetstudio-extractor');
const {
  decodePng,
  encodeTga,
  applyPaintJob,
  solidImage,
  specularFromArm,
  blendWithPaintMask,
  encodeDdsBc3
} = require('./raster');

function chooseTexture(files, pattern) {
  return files.find((filePath) => pattern.test(path.basename(filePath))) || null;
}

function materialText(diffuse, bump, specular) {
  return [
    '{material bump',
    `  {diffuse "${diffuse}"}`,
    ...(bump ? [`  {bump "${bump}"}`] : []),
    ...(specular ? [`  {specular "${specular}"}`] : []),
    '  {color "255 255 255 255"}',
    '  {blend test}',
    '}',
    ''
  ].join('\n');
}

function inspectSprocketPartMaterial(options) {
  const extracted = extractAddressableTextures(
    options.sprocketInstall,
    options.materialGuid,
    options.cacheDirectory,
    { catalog: options.catalog }
  );
  const base = chooseTexture(extracted.textures, /(?:basecolou?r|albedo|diffuse)/i) || extracted.textures[0];
  const normal = chooseTexture(extracted.textures, /normal/i);
  const arm = chooseTexture(extracted.textures, /(?:^|[_-])arm(?:[_.-]|$)/i);
  const mask = chooseTexture(extracted.textures, /(?:dpm(?:ask)?|damage.*paint.*mask)/i);
  return {
    materialGuid: String(options.materialGuid),
    extracted,
    base,
    normal,
    arm,
    mask,
    hasPaintMask: Boolean(mask)
  };
}

function exportSprocketPartMaterial(options) {
  const id = options.id;
  const runtimeDirectory = path.join(options.entityDirectory, 'textures', 'runtime');
  fs.mkdirSync(runtimeDirectory, { recursive: true });
  const inspection = options.inspection || inspectSprocketPartMaterial(options);
  const { extracted, base, normal, arm, mask } = inspection;
  const references = [];
  const diffuseName = `${id}_diffuse.dds`;
  const bumpName = normal ? `${id}_normal_bc3.dds` : null;
  const specularName = `${id}_specular.dds`;
  const baseImage = decodePng(fs.readFileSync(base));
  const paintedDiffuse = options.paintJob ? applyPaintJob(baseImage, options.paintJob) : baseImage;
  const bakedDiffuse = mask
    ? blendWithPaintMask(baseImage, paintedDiffuse, decodePng(fs.readFileSync(mask)), 1)
    : paintedDiffuse;
  fs.writeFileSync(path.join(runtimeDirectory, diffuseName), encodeDDS(bakedDiffuse,'alpha'));
  if (normal) fs.writeFileSync(path.join(runtimeDirectory, bumpName), encodeDDS(toGemNormal(decodePng(fs.readFileSync(normal))),'normal'));
  const specularImage = arm
    ? specularFromArm(decodePng(fs.readFileSync(arm)), options.paintJob)
    : solidImage(32, 32, 32);
  fs.writeFileSync(path.join(runtimeDirectory, specularName), encodeDDS(specularImage));
  references.push(`textures/runtime/${diffuseName}`);
  if (bumpName) references.push(`textures/runtime/${bumpName}`);
  references.push(`textures/runtime/${specularName}`);

  const materialName = `${id}.mtl`;
  const diffuseVfs = `textures/runtime/${id}_diffuse`;
  const bumpVfs = bumpName ? `textures/runtime/${id}_normal_bc3` : null;
  const specularVfs = `textures/runtime/${id}_specular`;
  fs.writeFileSync(
    path.join(options.entityDirectory, materialName),
    materialText(diffuseVfs, bumpVfs, specularVfs),
    'utf8'
  );
  references.push(materialName);
  return {
    id,
    materialName,
    materialGuid: String(options.materialGuid),
    sourceAssetPath: extracted.assetPath,
    sourceBundle: extracted.bundleName,
    paintJob: options.paintJob || null,
    paintEffectsApplied: Boolean(options.paintJob),
    nativeDecorationTexture: Boolean(options.nativeDecorationTexture),
    paintMask: mask ? { source: path.basename(mask), channel: 'green' } : null,
    diffuseVfs,
    bumpVfs,
    specularVfs,
    references,
    sourceTextures: { base, normal, arm, mask }
  };
}

module.exports = { chooseTexture, materialText, inspectSprocketPartMaterial, exportSprocketPartMaterial };
