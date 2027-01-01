// Values are plain text. Only trusted UI code creates markup, never the catalog.
export function translate(messages, key, params = {}) {
  const template = messages[key];
  if (typeof template !== 'string') throw new Error('Missing translation: ' + key);
  return template.replace(/\{(\w+)\}/g, (_, name) => {
    if (!Object.hasOwn(params, name)) throw new Error('Missing parameter: ' + key + '.' + name);
    return params[name];
  });
}
