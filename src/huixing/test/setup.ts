if (typeof globalThis.ReadableStream === 'undefined') {
  class ReadableStreamPolyfill {}
  Object.defineProperty(globalThis, 'ReadableStream', {
    value: ReadableStreamPolyfill,
    writable: true,
    configurable: true,
  });
}
