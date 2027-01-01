import { createContext } from './rules.mjs';
import { golden } from './golden.mjs';
import { mixed } from './mixed.mjs';

let result;
self.onmessage = ({ data: request }) => {
  try {
    const { data, options, mode, start, size, section } = request;
    if (data) {
      let last = 0;
      const progress = (done, total, found) => {
        if (performance.now() - last < 120) return;
        last = performance.now();
        postMessage({ progress: { done, total, found } });
      };
      result = (mode === 'pure' ? golden : mixed)(createContext(data, options), progress);
    }
    const rows = result.page(start, size, section);
    postMessage({ meta: result.meta, rows, start, section });
  } catch (e) {
    postMessage({ error: e.message });
  }
};
