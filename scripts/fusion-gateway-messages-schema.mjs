const object = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const own = (value, key) => Object.hasOwn(value, key);
const count = value => Number.isSafeInteger(value) && value >= 0;
const primitive = value => value === null || ['string', 'boolean'].includes(typeof value) || typeof value === 'number' && Number.isFinite(value);
const fail = () => { throw new Error('invalid_gateway_schema'); };
const constraints = {
  object: ['properties', 'required', 'additionalProperties'], array: ['items', 'minItems', 'maxItems'],
  string: ['minLength', 'maxLength'], integer: ['minimum', 'maximum'], number: ['minimum', 'maximum'], boolean: [], null: [],
};

export function compileGatewayMessagesSchema(input) {
  let schema;
  try { schema = structuredClone(input); } catch { fail(); }
  let nodes = 0;
  const compile = (node, depth = 0) => {
    if (!object(node) || !own(constraints, node.type) || depth > 32 || ++nodes > 4096
      || Object.keys(node).some(key => !['type', 'description', 'enum', 'const', ...constraints[node.type]].includes(key))
      || node.description !== undefined && typeof node.description !== 'string'
      || node.enum !== undefined && (!Array.isArray(node.enum) || !node.enum.length || node.enum.some(value => !primitive(value)))
      || own(node, 'const') && !primitive(node.const)) fail();
    const wire = { ...node }, removed = {};
    if (node.type === 'object') {
      if (!object(node.properties) || node.additionalProperties !== false || !Array.isArray(node.required)
        || node.required.some(key => typeof key !== 'string' || !own(node.properties, key))
        || new Set(node.required).size !== node.required.length) fail();
      wire.properties = Object.fromEntries(Object.entries(node.properties).map(([key, value]) => [key, compile(value, depth + 1)]));
    }
    if (node.type === 'array') {
      wire.items = compile(node.items, depth + 1);
      for (const key of ['minItems', 'maxItems']) if (own(node, key) && !count(node[key])) fail();
      if (node.minItems !== undefined && node.maxItems !== undefined && node.minItems > node.maxItems) fail();
      if (own(node, 'maxItems')) { removed.maxItems = node.maxItems; delete wire.maxItems; }
      if (node.minItems > 1) { removed.minItems = node.minItems; delete wire.minItems; }
    }
    if (node.type === 'string') {
      for (const key of ['minLength', 'maxLength']) if (own(node, key)) {
        if (!count(node[key])) fail(); removed[key] = node[key]; delete wire[key];
      }
      if (node.minLength !== undefined && node.maxLength !== undefined && node.minLength > node.maxLength) fail();
    }
    if (['integer', 'number'].includes(node.type)) {
      for (const key of ['minimum', 'maximum']) if (own(node, key)) {
        if (typeof node[key] !== 'number' || !Number.isFinite(node[key])) fail(); removed[key] = node[key]; delete wire[key];
      }
      if (node.minimum !== undefined && node.maximum !== undefined && node.minimum > node.maximum) fail();
    }
    if (Object.keys(removed).length) wire.description = [node.description, `Required constraints: ${JSON.stringify(removed)}`].filter(Boolean).join('\n');
    return wire;
  };
  const wire = compile(schema);
  const matches = (node, value) => {
    if (node.enum !== undefined && !node.enum.some(item => item === value) || own(node, 'const') && node.const !== value) return false;
    switch (node.type) {
      case 'object': return object(value) && node.required.every(key => own(value, key))
        && Object.keys(value).every(key => own(node.properties, key) && matches(node.properties[key], value[key]));
      case 'array': return Array.isArray(value) && value.length >= (node.minItems ?? 0)
        && value.length <= (node.maxItems ?? Infinity) && value.every(item => matches(node.items, item));
      case 'string': return typeof value === 'string' && [...value].length >= (node.minLength ?? 0) && [...value].length <= (node.maxLength ?? Infinity);
      case 'integer': case 'number': return typeof value === 'number' && Number.isFinite(value)
        && (node.type !== 'integer' || Number.isSafeInteger(value)) && value >= (node.minimum ?? -Infinity) && value <= (node.maximum ?? Infinity);
      case 'boolean': return typeof value === 'boolean';
      case 'null': return value === null;
      default: return false;
    }
  };
  const freeze = value => {
    if (value && typeof value === 'object') { Object.values(value).forEach(freeze); Object.freeze(value); }
    return value;
  };
  return Object.freeze({ wire: freeze(wire), accepts: value => matches(schema, value) });
}
