export const read = (key, fallback) =>
  JSON.parse(localStorage.getItem('relay-' + key) || 'null') ?? fallback;
export const write = (key, v) => localStorage.setItem('relay-' + key, JSON.stringify(v));
export async function storage(method, value) {
  const db = await new Promise((resolve, reject) => {
    const req = indexedDB.open('relay-library', 1);
    req.onupgradeneeded = () => req.result.createObjectStore('tracks', { keyPath: 'id' });
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  try {
    return await new Promise((resolve, reject) => {
      const tx = db.transaction('tracks', method === 'getAll' ? 'readonly' : 'readwrite');
      const store = tx.objectStore('tracks');
      const req = method === 'getAll' ? store.getAll() : store[method](value);
      tx.oncomplete = () => resolve(req.result);
      tx.onabort = () => reject(tx.error);
    });
  } finally {
    db.close();
  }
}
export async function inspect(file, ctx) {
  const buf = await ctx.decodeAudioData(await file.arrayBuffer());
  if (buf.duration < 4) throw Error('Track is shorter than four seconds');
  const samples = buf.getChannelData(0).slice();
  const worker = new Worker('/worker.mjs', { type: 'module' });
  try {
    const result = await new Promise((resolve, reject) => {
      worker.onmessage = (e) => resolve(e.data);
      worker.onerror = () => reject(Error('Analysis failed'));
      worker.postMessage({ samples, rate: buf.sampleRate }, [samples.buffer]);
    });
    const parts = file.name.replace(/\.[^.]+$/, '').split(' - ');
    const artist = parts.length > 1 ? parts.shift() : 'Local artist';
    return {
      ...result,
      id: crypto.randomUUID(),
      title: parts.join(' - '),
      artist,
      genre: 'Unsorted',
      vocals: 'unknown',
      file,
      art: Math.floor(Math.random() * 8),
    };
  } finally {
    worker.terminate();
  }
}
