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

async function makeRequest(url, { timeout }) {
  const timeoutPromise = new Promise((_, reject) => {
    setTimeout(() => reject(new Error('timeout')), timeout);
  });

  const response = await Promise.race([fetch(url), timeoutPromise]);
  const data = await response.json();
  return data;
}

const app = express();

let counter = 0;

app.get('/route', async (_req, res) => {
  counter += 1;
  const mode = PATTERN[counter % PATTERN.length];

  try {
    const data = await makeRequest(`${ROUTES_URL}/${mode}.json`, {
      timeout: 4000,
    });
    res.json({ mode, data });
  } catch (err) {
    res.status(500).json({ error: String(err), mode });
  }
});

app.listen(4000, () => console.log('[v1] listening on :4000'));
