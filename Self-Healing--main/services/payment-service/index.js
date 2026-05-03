import express from 'express';
import client from 'prom-client';

const app = express();
const PORT = process.env.PORT || 3004;
const SERVICE_NAME = 'payment-service';

const registry = new client.Registry();
client.collectDefaultMetrics({ register: registry });

app.post('/api/payments', (req, res) => {
  res.json({ transactionId: 'TXN-999', status: 'success' });
});

app.get('/api/health', (req, res) => {
  res.json({ service: SERVICE_NAME, status: 'UP' });
});

app.get('/api/work', (req, res) => {
  const duration = parseInt(req.query.duration || 50);
  const start = Date.now();
  while (Date.now() - start < duration) {
    Math.sqrt(Math.random());
  }
  res.json({ service: SERVICE_NAME, work: 'done' });
});

app.get('/metrics', async (req, res) => {
  res.set('Content-Type', registry.contentType);
  res.end(await registry.metrics());
});

app.listen(PORT, () => {
  console.log(`${SERVICE_NAME} listening on port ${PORT}`);
});
