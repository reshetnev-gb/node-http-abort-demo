import express from 'express';

const ROUTES_URL = process.env.ROUTES_URL ?? 'http://localhost:3000';

const PATTERN = [
  'light',
  'light',
  'medium',
  'heavy',
  'light',
  'light'
];

async function makeRequest(url, { timeout, req }) {
  // Checkpoint #1: the client may have disconnected before we even started.
  if (req.ac.signal.aborted) {
    return null;
  }

  const timeoutPromise = new Promise((_, reject) => {
    setTimeout(() => reject(new Error('timeout')), timeout);
  });

  const response = await Promise.race([
    fetch(url, { signal: req.ac.signal }).catch((err) => {
      // If fetch was aborted via ac.abort(), swallow the error here —
      // we will exit through the 'aborted' checkpoint below.
      if (err.name === 'AbortError') {
        return;
      }
      throw err;
    }),
    timeoutPromise,
  ]);

  // Checkpoint #2: the client may have left while we were waiting.
  if (req.ac.signal.aborted) {
    return null;
  }
  const data = await response.json();

  // Checkpoint #3: parsing takes time too.
  if (req.ac.signal.aborted) {
    return null;
  }
  return data;
}

const app = express();

let counter = 0;

app.get('/route', async (req, res) => {
  counter += 1;
  const mode = PATTERN[counter % PATTERN.length];

  // AbortController — a real cancellation signal for the upstream fetch.
  const ac = new AbortController();
  req.ac = ac;

  // 'close' — the connection has been closed.
  req.on('close', () => ac.abort());

  try {
    const data = await makeRequest(`${ROUTES_URL}/${mode}.json`, {
      timeout: 4000,
      req,
    });
    if (!data) {
      return;
    }
    res.json({ mode, data });
  } catch (err) {
    res.status(500).json({ error: String(err), mode });
  }
});

app.listen(4000, () => console.log('[v2] listening on :4000'));
