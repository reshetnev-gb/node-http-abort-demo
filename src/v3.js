import express from 'express';

const ROUTES_URL = process.env.ROUTES_URL ?? 'http://localhost:3000';

const PATTERN = [
  'light',
  'light',
  'medium',
  'heavy',
  'light',
  'light',
];

async function makeRequest(url, { timeout, req }) {
  // Checkpoint #1: the client may have disconnected before we even started.
  if (req.cancelled) {
    return null;
  }

  const timeoutPromise = new Promise((_, reject) => {
    setTimeout(() => reject(new Error('timeout')), timeout);
  });

  const response = await Promise.race([fetch(url), timeoutPromise]);

  // Checkpoint #2: the client may have left while we were waiting.
  if (req.cancelled) {
    return null;
  }
  const data = await response.json();

  // Checkpoint #3: parsing takes time too.
  if (req.cancelled) {
    return null;
  }
  return data;
}

const app = express();

let counter = 0;

app.get('/route', async (req, res) => {
  counter += 1;
  const mode = PATTERN[counter % PATTERN.length];

  // A boolean flag instead of AbortController: there is no real cancellation
  // signal, only checkpoints. fetch will keep running to completion.
  req.cancelled = false;

  // 'close' — the connection has been closed.
  req.on('close', () => {
    req.cancelled = true;
  });

  try {
    const data = await makeRequest(`${ROUTES_URL}/${mode}.json`, {
      timeout: 4000,
      req,
    });

    res.json({ mode, data });
  } catch (err) {
    res.status(500).json({ error: String(err), mode });
  }
});

app.listen(4000, () => console.log('[v3] listening on :4000'));
