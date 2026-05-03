import { useState } from 'react';
import { Copy, Check, FileCode, Container, Cloud } from 'lucide-react';

const ArtifactCard = ({ title, code, icon: Icon, id, copied, onCopy }) => (
  <div className="border border-[#141414] bg-white overflow-hidden flex flex-col">
    <div className="p-4 border-b border-[#141414] flex justify-between items-center bg-[#141414]/5">
      <div className="flex items-center gap-2">
        <Icon size={16} />
        <h4 className="font-mono text-xs font-bold uppercase">{title}</h4>
      </div>
      <button 
        onClick={() => onCopy(code, id)}
        className="p-1 hover:bg-[#141414] hover:text-[#E4E3E0] transition-colors"
      >
        {copied === id ? <Check size={14} /> : <Copy size={14} />}
      </button>
    </div>
    <pre className="p-4 text-[10px] font-mono leading-tight overflow-x-auto bg-[#141414] text-[#E4E3E0] flex-1 min-h-[300px]">
      {code}
    </pre>
  </div>
);

const API_GATEWAY_CODE = `
import express from 'express';
import client from 'prom-client';

const app = express();
const PORT = process.env.PORT || 3001;

// Prometheus metrics for the microservice
const registry = new client.Registry();
client.collectDefaultMetrics({ register: registry });

const httpRequests = new client.Counter({
  name: 'api_gateway_requests_total',
  help: 'Total requests handled by API Gateway',
  labelNames: ['method', 'endpoint', 'status'],
  registers: [registry]
});

app.get('/api/health', (req, res) => {
  res.json({ service: 'api-gateway', status: 'UP' });
});

app.get('/metrics', async (req, res) => {
  res.set('Content-Type', registry.contentType);
  res.end(await registry.metrics());
});

app.listen(PORT, () => {
  console.log('api-gateway listening on port ' + PORT);
});
`.trim();

const K8S_GATEWAY_MANIFEST = `
apiVersion: apps/v1
kind: Deployment
metadata:
  name: api-gateway
spec:
  replicas: 2
  selector:
    matchLabels:
      app: api-gateway
  template:
    metadata:
      labels:
        app: api-gateway
      annotations:
        prometheus.io/scrape: "true"
        prometheus.io/path: "/metrics"
        prometheus.io/port: "3001"
    spec:
      containers:
      - name: api-gateway
        image: api-gateway:v1
        ports:
        - containerPort: 3001
        livenessProbe:
          httpGet:
            path: /api/health
            port: 3001
        resources:
          requests:
            cpu: "100m"
            memory: "128Mi"
          limits:
            cpu: "200m"
            memory: "256Mi"
`.trim();

const K8S_PROMETHEUS_CONFIG = `
apiVersion: v1
kind: Service
metadata:
  name: prometheus-service
spec:
  selector:
    app: api-gateway
  ports:
    - protocol: TCP
      port: 80
      targetPort: 3001
  type: LoadBalancer
`.trim();

export function ArtifactsPanel() {
  const [copied, setCopied] = useState(null);

  const copyToClipboard = (text, id) => {
    navigator.clipboard.writeText(text);
    setCopied(id);
    setTimeout(() => setCopied(null), 2000);
  };

  return (
    <div className="space-y-8">
      <section className="max-w-3xl">
        <h2 className="font-serif italic text-2xl mb-4">Architecture: Real Microservices</h2>
        <p className="text-sm leading-relaxed opacity-80 mb-4">
          This application has been upgraded from a monolith to a <span className="font-bold text-yellow-400">Distributed Microservices Architecture</span>. 
          Each service (Gateway, Users, Orders, Payments) runs as an isolated Node.js process, mimicking a production cluster environment.
        </p>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs font-mono">
          <div className="bg-[#141414] text-white p-4">
            <h4 className="text-yellow-400 mb-2">CASCADING FAILURES</h4>
            <p className="opacity-60">Services are linked in a dependency graph. If a downstream service (e.g., Payment) slows down, it propagates latency upstream by consuming caller resources.</p>
          </div>
          <div className="bg-[#141414] text-white p-4 border-l-4 border-blue-400">
            <h4 className="text-blue-400 mb-2">PRODUCTION ARTIFACTS</h4>
            <p className="opacity-60 text-[10px]">Real Dockerfiles, Kubernetes manifests, and Prometheus configurations are now integrated. You can run this exact stack on Docker Desktop using `docker-compose up`.</p>
          </div>
          <div className="bg-[#141414] text-white p-4">
            <h4 className="text-yellow-400 mb-2">PREDICTIVE AUTOSCALING (V3)</h4>
            <p className="opacity-60">Uses a combined **Demand Signal** for scaling. It reacts to throughput delta, latency acceleration, and downstream pressure before CPU saturation occurs.</p>
          </div>
          <div className="bg-[#141414] text-white p-4">
            <h4 className="text-yellow-400 mb-2">PROCESS ISOLATION</h4>
            <p className="opacity-60">Each pod is a distinct Node.js process managed by the orchestrator. Killing a pod in the simulator sends a real <code className="text-white">SIGTERM</code> to the underlying PID.</p>
          </div>
        </div>
      </section>

      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
        <ArtifactCard 
          id="gateway-code"
          title="API Gateway JS" 
          code={API_GATEWAY_CODE} 
          icon={Container} 
          copied={copied}
          onCopy={copyToClipboard}
        />
        <ArtifactCard 
          id="gateway-deploy"
          title="K8s Gateway Deploy" 
          code={K8S_GATEWAY_MANIFEST} 
          icon={Cloud} 
          copied={copied}
          onCopy={copyToClipboard}
        />
        <ArtifactCard 
          id="prom-service"
          title="Prometheus Service" 
          code={K8S_PROMETHEUS_CONFIG} 
          icon={FileCode} 
          copied={copied}
          onCopy={copyToClipboard}
        />
      </div>

      <section className="bg-[#141414] text-[#E4E3E0] p-8 border border-[#141414]">
        <h3 className="font-mono text-xs uppercase tracking-widest mb-6 border-b border-white/20 pb-2">Local Environment Setup Guide</h3>
        <div className="space-y-6 font-mono text-xs">
          <div>
            <span className="text-yellow-400">01. Install CLI Tools</span>
            <p className="mt-2 text-white/60">Ensure docker, kubectl, and minikube are installed on your workstation.</p>
          </div>
          <div>
             <span className="text-yellow-400">02. Start Cluster</span>
             <code className="block mt-2 bg-white/10 p-2">$ minikube start --cpus 4 --memory 8192</code>
          </div>
          <div>
             <span className="text-yellow-400">03. Build Images</span>
             <code className="block mt-2 bg-white/10 p-2">$ eval $(minikube docker-env)<br/>$ docker build -t api-gateway:v1 ./services/api-gateway</code>
          </div>
          <div>
             <span className="text-yellow-400">04. Enable Metrics Server</span>
             <p className="mt-2 text-white/60">Required for Horizontal Pod Autoscaling (HPA) to function.</p>
             <code className="block mt-2 bg-white/10 p-2">$ minikube addons enable metrics-server</code>
          </div>
          <div>
             <span className="text-yellow-400">05. Deploy</span>
             <code className="block mt-2 bg-white/10 p-2">$ kubectl apply -f kubernetes/services/</code>
          </div>
        </div>
      </section>
    </div>
  );
}
