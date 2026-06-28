'use strict';

class UnitySerializedError extends Error {
  constructor(message, code) {
    super(message);
    this.name = 'UnitySerializedError';
    this.code = code;
  }
}

class BinaryReader {
  constructor(buffer, offset = 0, littleEndian = true) {
    this.buffer = buffer;
    this.offset = offset;
    this.littleEndian = littleEndian;
  }

  ensure(size) {
    if (this.offset + size > this.buffer.length) {
      throw new UnitySerializedError('Truncated Unity serialized file.', 'UNITY_SERIALIZED_TRUNCATED');
    }
  }

  align(boundary = 4) {
    this.offset = Math.ceil(this.offset / boundary) * boundary;
  }

  uint8() { this.ensure(1); return this.buffer[this.offset++]; }
  int8() { this.ensure(1); const value = this.buffer.readInt8(this.offset); this.offset += 1; return value; }
  uint16() { this.ensure(2); const value = this.littleEndian ? this.buffer.readUInt16LE(this.offset) : this.buffer.readUInt16BE(this.offset); this.offset += 2; return value; }
  int16() { this.ensure(2); const value = this.littleEndian ? this.buffer.readInt16LE(this.offset) : this.buffer.readInt16BE(this.offset); this.offset += 2; return value; }
  uint32() { this.ensure(4); const value = this.littleEndian ? this.buffer.readUInt32LE(this.offset) : this.buffer.readUInt32BE(this.offset); this.offset += 4; return value; }
  int32() { this.ensure(4); const value = this.littleEndian ? this.buffer.readInt32LE(this.offset) : this.buffer.readInt32BE(this.offset); this.offset += 4; return value; }
  uint64() { this.ensure(8); const value = this.littleEndian ? this.buffer.readBigUInt64LE(this.offset) : this.buffer.readBigUInt64BE(this.offset); this.offset += 8; return value; }
  int64() { this.ensure(8); const value = this.littleEndian ? this.buffer.readBigInt64LE(this.offset) : this.buffer.readBigInt64BE(this.offset); this.offset += 8; return value; }
  float32() { this.ensure(4); const value = this.littleEndian ? this.buffer.readFloatLE(this.offset) : this.buffer.readFloatBE(this.offset); this.offset += 4; return value; }
  float64() { this.ensure(8); const value = this.littleEndian ? this.buffer.readDoubleLE(this.offset) : this.buffer.readDoubleBE(this.offset); this.offset += 8; return value; }
  bytes(size) { this.ensure(size); const value = this.buffer.subarray(this.offset, this.offset + size); this.offset += size; return value; }
  cstring() {
    const end = this.buffer.indexOf(0, this.offset);
    if (end < 0) throw new UnitySerializedError('Unterminated Unity serialized string.', 'UNITY_SERIALIZED_STRING');
    const value = this.buffer.toString('utf8', this.offset, end);
    this.offset = end + 1;
    return value;
  }
}

const COMMON_STRINGS = new Map([
  [0, 'AABB'], [5, 'AnimationClip'], [19, 'AnimationCurve'], [34, 'AnimationState'], [49, 'Array'],
  [55, 'Base'], [60, 'BitField'], [69, 'bitset'], [76, 'bool'], [81, 'char'], [86, 'ColorRGBA'],
  [96, 'Component'], [106, 'data'], [111, 'deque'], [117, 'double'], [124, 'dynamic_array'],
  [138, 'FastPropertyName'], [155, 'first'], [161, 'float'], [167, 'Font'], [172, 'GameObject'],
  [183, 'Generic Mono'], [196, 'GradientNEW'], [208, 'GUID'], [213, 'GUIStyle'], [222, 'int'],
  [226, 'list'], [231, 'long long'], [241, 'map'], [245, 'Matrix4x4f'], [256, 'MdFour'],
  [263, 'MonoBehaviour'], [277, 'MonoScript'], [288, 'm_ByteSize'], [299, 'm_Curve'],
  [307, 'm_EditorClassIdentifier'], [331, 'm_EditorHideFlags'], [349, 'm_Enabled'], [359, 'm_ExtensionPtr'],
  [374, 'm_GameObject'], [387, 'm_Index'], [395, 'm_IsArray'], [405, 'm_IsStatic'], [416, 'm_MetaFlag'],
  [427, 'm_Name'], [434, 'm_ObjectHideFlags'], [452, 'm_PrefabInternal'], [469, 'm_PrefabParentObject'],
  [490, 'm_Script'], [499, 'm_StaticEditorFlags'], [519, 'm_Type'], [526, 'm_Version'], [536, 'Object'],
  [543, 'pair'], [548, 'PPtr<Component>'], [564, 'PPtr<GameObject>'], [581, 'PPtr<Material>'],
  [596, 'PPtr<MonoBehaviour>'], [616, 'PPtr<MonoScript>'], [633, 'PPtr<Object>'], [646, 'PPtr<Prefab>'],
  [659, 'PPtr<Sprite>'], [672, 'PPtr<TextAsset>'], [688, 'PPtr<Texture>'], [702, 'PPtr<Texture2D>'],
  [718, 'PPtr<Transform>'], [734, 'Prefab'], [741, 'Quaternionf'], [753, 'Rectf'], [759, 'RectInt'],
  [767, 'RectOffset'], [778, 'second'], [785, 'set'], [789, 'short'], [795, 'size'], [800, 'SInt16'],
  [807, 'SInt32'], [814, 'SInt64'], [821, 'SInt8'], [827, 'staticvector'], [840, 'string'],
  [847, 'TextAsset'], [857, 'TextMesh'], [866, 'Texture'], [874, 'Texture2D'], [884, 'Transform'],
  [894, 'TypelessData'], [907, 'UInt16'], [914, 'UInt32'], [921, 'UInt64'], [928, 'UInt8'],
  [934, 'unsigned int'], [947, 'unsigned long long'], [966, 'unsigned short'], [981, 'vector'],
  [988, 'Vector2f'], [997, 'Vector3f'], [1006, 'Vector4f'], [1015, 'm_ScriptingClassIdentifier'],
  [1042, 'Gradient'], [1051, 'Type*'], [1057, 'int2_storage'], [1070, 'int3_storage'], [1083, 'BoundsInt'],
  [1093, 'm_CorrespondingSourceObject'], [1121, 'm_PrefabInstance'], [1138, 'm_PrefabAsset'],
  [1152, 'FileSize'], [1161, 'Hash128'], [1169, 'RenderingLayerMask']
]);

function decodeTypeTreeString(offset, stringBuffer) {
  if (offset & 0x80000000) return COMMON_STRINGS.get(offset & 0x7fffffff) || `common:${offset & 0x7fffffff}`;
  if (offset >= stringBuffer.length) return `local:${offset}`;
  const end = stringBuffer.indexOf(0, offset);
  return stringBuffer.toString('utf8', offset, end < 0 ? stringBuffer.length : end);
}

function readTypeTree(reader, serializedVersion) {
  const nodeCount = reader.int32();
  const stringBufferSize = reader.int32();
  if (nodeCount < 0 || stringBufferSize < 0) throw new UnitySerializedError('Invalid Unity type tree sizes.', 'UNITY_SERIALIZED_TYPE_TREE');
  const rawNodes = [];
  for (let index = 0; index < nodeCount; index += 1) {
    const node = {
      version: reader.uint16(),
      level: reader.uint8(),
      typeFlags: reader.uint8(),
      typeOffset: reader.uint32(),
      nameOffset: reader.uint32(),
      byteSize: reader.int32(),
      index: reader.int32(),
      metaFlag: reader.int32(),
      refTypeHash: serializedVersion >= 19 ? reader.uint64() : 0n,
      children: []
    };
    rawNodes.push(node);
  }
  const stringBuffer = reader.bytes(stringBufferSize);
  for (const node of rawNodes) {
    node.type = decodeTypeTreeString(node.typeOffset, stringBuffer);
    node.name = decodeTypeTreeString(node.nameOffset, stringBuffer);
  }
  const stack = [];
  for (const node of rawNodes) {
    while (stack.length > node.level) stack.pop();
    if (node.level > 0 && stack[node.level - 1]) stack[node.level - 1].children.push(node);
    stack[node.level] = node;
  }
  return { root: rawNodes[0] || null, nodes: rawNodes };
}

function readSerializedType(reader, version, enableTypeTree, isRefType = false) {
  const classId = reader.int32();
  const stripped = version >= 16 ? Boolean(reader.uint8()) : false;
  const scriptTypeIndex = version >= 17 ? reader.int16() : -1;
  let scriptId = null;
  if (version >= 13 && (isRefType || classId < 0 || classId === 114)) scriptId = reader.bytes(16);
  const oldTypeHash = version >= 13 ? reader.bytes(16) : null;
  const tree = enableTypeTree ? readTypeTree(reader, version) : null;
  let typeDependencies = [];
  let className = null;
  let namespace = null;
  let assemblyName = null;
  if (version >= 21) {
    if (isRefType) {
      className = reader.cstring();
      namespace = reader.cstring();
      assemblyName = reader.cstring();
    } else {
      const dependencyCount = reader.int32();
      if (dependencyCount < 0 || dependencyCount > 100000) {
        throw new UnitySerializedError('Invalid Unity type dependency count.', 'UNITY_SERIALIZED_TYPE_DEPENDENCIES');
      }
      typeDependencies = Array.from({ length: dependencyCount }, () => reader.int32());
    }
  }
  return { classId, stripped, scriptTypeIndex, scriptId, oldTypeHash, tree, typeDependencies, className, namespace, assemblyName };
}

function numberFromBigInt(value, label) {
  if (value < 0n || value > BigInt(Number.MAX_SAFE_INTEGER)) {
    throw new UnitySerializedError(`${label} is outside the JavaScript safe range.`, 'UNITY_SERIALIZED_RANGE');
  }
  return Number(value);
}

function parseSerializedFile(buffer) {
  if (!Buffer.isBuffer(buffer)) throw new TypeError('Unity serialized input must be a Buffer.');
  const header = new BinaryReader(buffer, 0, false);
  let metadataSize = header.uint32();
  let fileSize = header.uint32();
  const version = header.uint32();
  let dataOffset = header.uint32();
  const endian = header.uint8();
  header.bytes(3);
  if (version >= 22) {
    metadataSize = header.uint32();
    fileSize = numberFromBigInt(header.uint64(), 'Unity serialized file size');
    dataOffset = numberFromBigInt(header.uint64(), 'Unity serialized data offset');
    header.uint64();
  }
  if (fileSize !== buffer.length) {
    throw new UnitySerializedError(`Unity serialized file size mismatch: ${fileSize} != ${buffer.length}.`, 'UNITY_SERIALIZED_FILE_SIZE');
  }
  const reader = new BinaryReader(buffer, header.offset, endian === 0);
  const unityVersion = reader.cstring();
  const targetPlatform = reader.int32();
  const enableTypeTree = Boolean(reader.uint8());
  const typeCount = reader.int32();
  if (typeCount < 0 || typeCount > 100000) throw new UnitySerializedError('Invalid Unity serialized type count.', 'UNITY_SERIALIZED_TYPES');
  const types = Array.from({ length: typeCount }, () => readSerializedType(reader, version, enableTypeTree));
  const objectCount = reader.int32();
  if (objectCount < 0 || objectCount > 1000000) throw new UnitySerializedError('Invalid Unity serialized object count.', 'UNITY_SERIALIZED_OBJECTS');
  const objects = [];
  for (let index = 0; index < objectCount; index += 1) {
    if (version >= 14) reader.align(4);
    const pathId = version < 14 ? BigInt(reader.int32()) : reader.int64();
    const byteStart = version >= 22 ? numberFromBigInt(reader.uint64(), 'Unity object offset') : reader.uint32();
    const byteSize = reader.uint32();
    const typeId = reader.int32();
    objects.push({
      pathId,
      byteStart: dataOffset + byteStart,
      byteSize,
      typeId,
      classId: types[typeId] ? types[typeId].classId : null
    });
  }
  return {
    buffer,
    metadataSize,
    fileSize,
    version,
    dataOffset,
    endian,
    unityVersion,
    targetPlatform,
    enableTypeTree,
    types,
    objects,
    metadataEnd: reader.offset
  };
}

const PRIMITIVE_READERS = new Map([
  ['bool', 'uint8'],
  ['SInt8', 'int8'],
  ['UInt8', 'uint8'],
  ['unsigned char', 'uint8'],
  ['char', 'uint8'],
  ['SInt16', 'int16'],
  ['short', 'int16'],
  ['UInt16', 'uint16'],
  ['unsigned short', 'uint16'],
  ['SInt32', 'int32'],
  ['int', 'int32'],
  ['UInt32', 'uint32'],
  ['unsigned int', 'uint32'],
  ['SInt64', 'int64'],
  ['long long', 'int64'],
  ['UInt64', 'uint64'],
  ['unsigned long long', 'uint64'],
  ['FileSize', 'uint64'],
  ['float', 'float32'],
  ['double', 'float64']
]);

function readNodeValue(node, reader, options, depth = 0) {
  if (depth > options.maximumDepth) {
    throw new UnitySerializedError('Unity type tree exceeds the maximum nesting depth.', 'UNITY_SERIALIZED_DEPTH');
  }
  let value;
  if (node.children.length) {
    if (node.type === 'vector') {
      value = readNodeValue(node.children[0], reader, options, depth + 1);
    } else if (node.type === 'string') {
      const size = reader.uint32();
      if (size > options.maximumStringLength) {
        throw new UnitySerializedError(`Unity string exceeds ${options.maximumStringLength} bytes.`, 'UNITY_SERIALIZED_STRING_SIZE');
      }
      value = reader.bytes(size).toString('utf8');
      reader.align(4);
    } else if (node.type === 'TypelessData') {
      const size = reader.uint32();
      if (size > options.maximumArrayLength) {
        throw new UnitySerializedError(`Unity typeless data exceeds ${options.maximumArrayLength} bytes.`, 'UNITY_SERIALIZED_ARRAY_SIZE');
      }
      const bytes = reader.bytes(size);
      value = options.captureBinary ? Buffer.from(bytes) : { byteLength: size };
    } else if (node.typeFlags & 1) {
      if (node.children.length !== 2) {
        throw new UnitySerializedError(`Invalid Unity array node ${node.name}.`, 'UNITY_SERIALIZED_ARRAY');
      }
      const count = readNodeValue(node.children[0], reader, options, depth + 1);
      if (!Number.isInteger(count) || count < 0 || count > options.maximumArrayLength) {
        throw new UnitySerializedError(`Invalid Unity array length ${count}.`, 'UNITY_SERIALIZED_ARRAY_SIZE');
      }
      const capture = count <= options.maximumCapturedArrayLength;
      const values = capture ? [] : null;
      for (let index = 0; index < count; index += 1) {
        const item = readNodeValue(node.children[1], reader, options, depth + 1);
        if (capture) values.push(item);
      }
      value = capture ? values : { length: count, omitted: true };
    } else {
      const object = {};
      for (const child of node.children) {
        object[child.name] = readNodeValue(child, reader, options, depth + 1);
      }
      if (node.children.length === 1 && node.children[0].type === 'Array') value = object.Array;
      else value = object;
    }
  } else {
    const method = PRIMITIVE_READERS.get(node.type);
    if (!method) {
      throw new UnitySerializedError(
        `Unsupported Unity leaf type ${node.type} (${node.name}, ${node.byteSize} bytes).`,
        'UNITY_SERIALIZED_VALUE_TYPE'
      );
    }
    value = reader[method]();
    if (typeof value === 'bigint') value = value.toString();
  }
  if (node.metaFlag & 0x4000) reader.align(4);
  return value;
}

function readSerializedObject(serializedFile, object, options = {}) {
  if (!serializedFile || !serializedFile.buffer || !object) {
    throw new TypeError('A parsed Unity serialized file and object are required.');
  }
  const type = serializedFile.types[object.typeId];
  if (!type || !type.tree || !type.tree.root) {
    throw new UnitySerializedError(`Unity object type ${object.typeId} has no type tree.`, 'UNITY_SERIALIZED_MISSING_TREE');
  }
  const reader = new BinaryReader(serializedFile.buffer, object.byteStart, serializedFile.endian === 0);
  const settings = {
    maximumDepth: options.maximumDepth || 128,
    maximumStringLength: options.maximumStringLength || 16 * 1024 * 1024,
    maximumArrayLength: options.maximumArrayLength || 64 * 1024 * 1024,
    maximumCapturedArrayLength: options.maximumCapturedArrayLength || 256,
    captureBinary: Boolean(options.captureBinary)
  };
  const value = readNodeValue(type.tree.root, reader, settings);
  const bytesRead = reader.offset - object.byteStart;
  if (bytesRead !== object.byteSize) {
    throw new UnitySerializedError(
      `Unity object size mismatch for class ${object.classId}: ${bytesRead} != ${object.byteSize}.`,
      'UNITY_SERIALIZED_OBJECT_SIZE'
    );
  }
  return value;
}

module.exports = {
  UnitySerializedError,
  BinaryReader,
  parseSerializedFile,
  readSerializedObject
};
