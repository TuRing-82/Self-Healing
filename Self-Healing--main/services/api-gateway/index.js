import express from 'express';
import client from 'prom-client';

const app = express();
const PORT = process.env.PORT || 3001;
const SERVICE_NAME = 'api-gateway';

// Prometheus metrics
const registry = new client.Registry();
client.collectDefaultMetrics({ register: registry });

const httpRequests = new client.Counter({
  name: 'api_gateway_requests_total',
  help: 'Total requests handled by API Gateway',
  labelNames: ['method', 'endpoint'],
  registers: [registry]
});

app.use((req, res, next) => {
  httpRequests.inc({ method: req.method, endpoint: req.path });
  next();
});

app.get('/api/health', (req, res) => {
  res.json({ service: SERVICE_NAME, status: 'UP' });
});

// Load simulator endpoint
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
