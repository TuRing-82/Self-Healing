import express from "express";
import { createServer as createViteServer } from "vite";
import path from "path";
import fs from "fs";
import https from "https";
import { v4 as uuidv4 } from 'uuid';
import { PodStatus } from "./src/constants/simulator.js";
import client from "prom-client";
import { spawn } from "child_process";

console.log("[ORCHESTRATOR] Starting Control Plane Initialization...");

const app = express();
const PORT = Number(process.env.PORT) || 3000;
const isProduction = process.env.NODE_ENV === "production" || process.argv.includes("--production");

// DETECT ENVIRONMENT
const IS_K8S = !!process.env.KUBERNETES_SERVICE_HOST;
console.log(`[ORCHESTRATOR] MODE: ${IS_K8S ? 'KUBERNETES (PRODUCTION)' : 'LOCAL SIMULATOR (DOCKER-READY)'}`);

// INTERNAL PROCESS REGISTRY (Not shared with frontend)
const activeProcesses = new Map();
const usedPorts = new Set();
const K8S_NAMESPACE_PATH = "/var/run/secrets/kubernetes.io/serviceaccount/namespace";
const K8S_TOKEN_PATH = "/var/run/secrets/kubernetes.io/serviceaccount/token";
const K8S_CA_PATH = "/var/run/secrets/kubernetes.io/serviceaccount/ca.crt";

function getFreePort(basePort) {
  let port = basePort;
  while (usedPorts.has(port)) {
    port++;
  }
  return port;
}

function clamp(value, min, max) {
  return Math.max(min, Math.min(value, max));
}

// PROMETHEUS SETUP
const register = new client.Registry();
client.collectDefaultMetrics({ register });

// ... existing metrics ...
const httpRequestsTotal = new client.Counter({
  name: 'http_requests_total',
  help: 'Total number of HTTP requests',
  labelNames: ['method', 'path', 'status'],
  registers: [register],
});

const podCpuUsage = new client.Gauge({
  name: 'pod_cpu_usage_percent',
  help: 'CPU usage percentage of simulated pods',
  labelNames: ['pod_id', 'service_name'],
  registers: [register],
});

const serviceReplicaCount = new client.Gauge({
  name: 'service_replica_count',
  help: 'Number of replicas per service',
  labelNames: ['service_name'],
  registers: [register],
});

const errorRateGauge = new client.Gauge({
  name: 'simulator_error_rate',
  help: 'Current error rate percentage',
  registers: [register],
});

const demandScoreGauge = new client.Gauge({
  name: 'service_demand_score',
  help: 'Predictive demand score (0-100) combining CPU, Latency, and Traffic trends',
  labelNames: ['service_name'],
  registers: [register],
});

app.use(express.json());

// API ROUTES
app.get("/api/state", (req, res) => {
  try {
    if (!state || !state.metrics) {
      return res.status(503).json({ error: "Simulator state not yet initialized" });
    }
    res.json(state);
  } catch (err) {
    console.error("[API] Error serving state:", err);
    res.status(500).json({ error: "Internal error serving state" });
  }
});

app.get("/api/health", (req, res) => {
  res.json({ status: "ok", timestamp: Date.now() });
});

app.get("/metrics", async (req, res) => {
  try {
    res.set('Content-Type', register.contentType);
    res.end(await register.metrics());
  } catch (err) {
    res.status(500).end(err.message);
  }
});

app.post("/api/circuit/toggle", (req, res) => {
  const { serviceName, autoEnabled } = req.body;
  const service = state.services[serviceName];
  if (service) {
    service.circuitBreaker.autoEnabled = autoEnabled;
    if (!autoEnabled) service.circuitBreaker.active = false;
  }
  res.json({ status: "ok" });
});

app.post("/api/fail/crash", (req, res) => {
  const { serviceName } = req.body;
  const service = state.services[serviceName];
  if (service) {
    const runningPods = service.pods.filter(p => p.status === PodStatus.RUNNING);
    if (runningPods.length > 0) {
      const luckyPod = runningPods[Math.floor(Math.random() * runningPods.length)];
      luckyPod.status = PodStatus.CRASHED;
      luckyPod.lastRestartTime = Date.now();
      
      // REAL KILL: Delete a Kubernetes pod in K8s mode, otherwise stop the local child process.
      if (IS_K8S) {
        deleteK8sPod(luckyPod.name).catch(err => {
          console.error(`[K8S] Failed to delete pod ${luckyPod.name}:`, err.message);
        });
      } else {
        stopProcess(luckyPod.id);
      }
      
      state.metrics.failedRequests += 10;
      service.metrics.failedRequests += 10;
    }
  }
  res.json({ status: "ok" });
});

// ... latency and spike routes remain similar but could affect the process eventually ...
app.post("/api/fail/latency", (req, res) => {
  const { serviceName, latency = 2000, enabled } = req.body;
  const service = state.services[serviceName];
  if (service) {
    const nextLatency = clamp(Number(latency) || 0, 0, 5000);
    const isToggleRequest = typeof enabled === "boolean";
    service.latency = isToggleRequest ? (enabled ? nextLatency : 0) : nextLatency;

    if (service.latency === 0) {
      service.pods.forEach(p => {
        if (p.status === PodStatus.LATENT) p.status = PodStatus.RUNNING;
      });
      return res.json({ status: "ok", latency: service.latency });
    }

    // Real Latency: Tell pods to start doing heavy work to block event loop
    const activePods = service.pods.filter(p => p.status === PodStatus.RUNNING || p.status === PodStatus.LATENT);
    activePods.forEach(pod => {
      // Send a few long-running requests to block the pod's event loop
      const latencyUrl = getPodUrl(pod, `/api/work?duration=${service.latency}`);
      if (latencyUrl) fetch(latencyUrl).catch(() => {});
      pod.status = PodStatus.LATENT;
    });

    if (!isToggleRequest) {
      setTimeout(() => {
         if (state.services[serviceName]) {
           state.services[serviceName].latency = 0;
           state.services[serviceName].pods.forEach(p => {
              if (p.status === PodStatus.LATENT) p.status = PodStatus.RUNNING;
           });
         }
      }, 10000); 
    }
  }
  res.json({ status: "ok" });
});

app.post("/api/fail/spike", (req, res) => {
  const { serviceName, enabled, intensity = 100 } = req.body;
  const service = state.services[serviceName];
  if (service) {
    service.spikeIntensity = clamp(Number(intensity) || 0, 0, 100);
    service.isSpiking = typeof enabled === "boolean" ? enabled : !service.isSpiking;
    if (!service.isSpiking) service.spikeIntensity = 0;
    console.log(`[TRAFFIC] ${serviceName} spike: ${service.isSpiking} (${service.spikeIntensity}%)`);
  }
  res.json({ status: "ok" });
});

// Simulation Constants
const REFRESH_RATE_MS = 2000;
const BOOT_TIME_MS = 3000;
const RECOVERY_TIME_MS = 5000;
const SCALE_UP_COOLDOWN_MS = 4000;
const SCALE_DOWN_COOLDOWN_MS = 4000;
const SCALE_DOWN_STABILIZATION_TICKS = 1;
let state;

try {
  state = {
    timestamp: Date.now(),
    metrics: {
      totalRequests: 0,
      previousTotalRequests: 0,
      successRequests: 0,
      failedRequests: 0,
      avgResponseTime: 50,
      throughput: 0,
      errorRate: 0,
      recoveryTime: null,
    },
    services: {
      'api-gateway': { ...createInitialService('api-gateway', 1, 1, 8, 3100, 3001), basePort: 3100, dependencies: ['user-service', 'order-service'] },
      'user-service': { ...createInitialService('user-service', 2, 2, 8, 3200, 3002), basePort: 3200, dependencies: [] },
      'order-service': { ...createInitialService('order-service', 2, 2, 8, 3300, 3003), basePort: 3300, dependencies: ['payment-service'] },
      'payment-service': { ...createInitialService('payment-service', 1, 1, 5, 3400, 3004), basePort: 3400, dependencies: [] },
    }
  };
  console.log("[ORCHESTRATOR] Initial state generated successfully.");
} catch (err) {
  console.error("[ORCHESTRATOR] CRITICAL: Failed to initialize simulator state:", err);
  // Fallback to minimal state to avoid total crash
  state = { 
    timestamp: Date.now(), 
    metrics: {
      totalRequests: 0,
      previousTotalRequests: 0,
      successRequests: 0,
      failedRequests: 0,
      avgResponseTime: 0,
      throughput: 0,
      errorRate: 0,
      recoveryTime: null,
    }, 
    services: {} 
  };
}

function createInitialService(name, replicas, min, max, basePort, servicePort) {
  const pods = [];
  for (let i = 0; !IS_K8S && i < replicas; i++) {
    pods.push(createPod(name, basePort));
  }
  return {
    name,
    desiredReplicas: replicas,
    minReplicas: min,
    maxReplicas: max,
    targetCpuUtilization: 70,
    demandScore: 0,
    scaling: {
      desiredReplicas: replicas,
      lastScaleAt: 0,
      highPressureTicks: 0,
      lowPressureTicks: 0,
      reason: "Stable",
    },
    metrics: {
      totalRequests: 0,
      previousTotalRequests: 0,
      successRequests: 0,
      failedRequests: 0,
      recentRequests: 0,
      recentFailedRequests: 0,
      throughput: 0,
      errorRate: 0,
    },
    pods,
    latency: 0,
    recoveryPressure: 0,
    basePort,
    servicePort,
    isSpiking: false,
    spikeIntensity: 0,
    circuitBreaker: {
      active: false,
      trippedAt: null,
      autoEnabled: true
    }
  };
}

function createPod(service, basePort) {
  const podPort = getFreePort(basePort);
  // Reserve the port immediately during pod record creation to prevent race condition
  usedPorts.add(podPort);
  
  return {
    id: uuidv4().slice(0, 8),
    name: `${service}-${uuidv4().slice(0, 4)}`,
    service,
    status: PodStatus.PENDING,
    cpuUsage: Math.random() * 20 + 5,
    memoryUsage: Math.random() * 50 + 100,
    uptime: 0,
    startTime: Date.now(),
    port: podPort,
    pid: null
  };
}

function calculateServiceTraffic(service) {
  const activePods = service.pods.filter(p => p.status === PodStatus.RUNNING || p.status === PodStatus.LATENT).length;
  const baselineTraffic = activePods > 0 ? Math.floor(Math.random() * 8 + 4) : 0;
  const spikeIntensity = service.isSpiking ? service.spikeIntensity || 100 : 0;
  const directSpikeTraffic = service.isSpiking
    ? Math.floor(Math.random() * spikeIntensity + spikeIntensity)
    : 0;

  let upstreamTraffic = 0;
  for (const caller of Object.values(state.services)) {
    if (caller.dependencies?.includes(service.name) && caller.isSpiking) {
      const callerIntensity = caller.spikeIntensity || 100;
      upstreamTraffic += Math.floor(Math.random() * (callerIntensity * 0.35) + callerIntensity * 0.25);
    }
  }

  return baselineTraffic + directSpikeTraffic + upstreamTraffic;
}

function getK8sNamespace() {
  if (process.env.POD_NAMESPACE) return process.env.POD_NAMESPACE;
  try {
    return fs.readFileSync(K8S_NAMESPACE_PATH, "utf8").trim();
  } catch {
    return "micro-sim";
  }
}

function getK8sAuth() {
  const token = fs.readFileSync(K8S_TOKEN_PATH, "utf8").trim();
  const ca = fs.existsSync(K8S_CA_PATH) ? fs.readFileSync(K8S_CA_PATH) : undefined;
  return { token, ca };
}

function k8sRequest(method, requestPath, body) {
  return new Promise((resolve, reject) => {
    if (!IS_K8S) {
      resolve(null);
      return;
    }

    let auth;
    try {
      auth = getK8sAuth();
    } catch (err) {
      reject(new Error(`Unable to read Kubernetes service account credentials: ${err.message}`));
      return;
    }

    const payload = body ? JSON.stringify(body) : null;
    const req = https.request({
      hostname: process.env.KUBERNETES_SERVICE_HOST,
      port: Number(process.env.KUBERNETES_SERVICE_PORT || 443),
      path: requestPath,
      method,
      ca: auth.ca,
      headers: {
        Authorization: `Bearer ${auth.token}`,
        Accept: "application/json",
        ...(payload ? {
          "Content-Type": method === "PATCH" ? "application/merge-patch+json" : "application/json",
          "Content-Length": Buffer.byteLength(payload)
        } : {}),
      },
    }, (res) => {
      let data = "";
      res.on("data", chunk => { data += chunk; });
      res.on("end", () => {
        if (res.statusCode < 200 || res.statusCode >= 300) {
          reject(new Error(`Kubernetes API ${method} ${requestPath} failed with ${res.statusCode}: ${data}`));
          return;
        }
        if (!data) {
          resolve(null);
          return;
        }
        try {
          resolve(JSON.parse(data));
        } catch {
          resolve(data);
        }
      });
    });

    req.on("error", reject);
    if (payload) req.write(payload);
    req.end();
  });
}

function getK8sPodStatus(pod, service) {
  if (pod.metadata?.deletionTimestamp) return PodStatus.TERMINATING;
  if (service.latency > 0 && pod.status?.phase === "Running") return PodStatus.LATENT;
  if (pod.status?.phase === "Running") {
    const ready = pod.status.conditions?.some(condition => condition.type === "Ready" && condition.status === "True");
    return ready ? PodStatus.RUNNING : PodStatus.PENDING;
  }
  if (pod.status?.phase === "Failed" || pod.status?.phase === "Unknown") return PodStatus.CRASHED;
  return PodStatus.PENDING;
}

async function syncK8sService(service) {
  const namespace = getK8sNamespace();
  const selector = encodeURIComponent(`app=${service.name}`);
  const data = await k8sRequest("GET", `/api/v1/namespaces/${namespace}/pods?labelSelector=${selector}`);
  const previousPods = new Map(service.pods.map(pod => [pod.name, pod]));
  const pods = (data?.items || []).map(k8sPod => {
    const previous = previousPods.get(k8sPod.metadata.name);
    const startedAt = k8sPod.status?.startTime ? new Date(k8sPod.status.startTime).getTime() : Date.now();
    return {
      id: k8sPod.metadata.uid?.slice(0, 8) || k8sPod.metadata.name.slice(-8),
      name: k8sPod.metadata.name,
      service: service.name,
      status: getK8sPodStatus(k8sPod, service),
      cpuUsage: previous?.cpuUsage ?? Math.random() * 20 + 5,
      memoryUsage: previous?.memoryUsage ?? Math.random() * 50 + 100,
      uptime: Math.max(0, Math.floor((Date.now() - startedAt) / 1000)),
      startTime: startedAt,
      port: service.servicePort,
      ip: k8sPod.status?.podIP,
      pid: null,
    };
  });

  service.pods = pods;
  service.desiredReplicas = service.scaling.desiredReplicas;
}

async function scaleK8sDeployment(service, replicas) {
  const namespace = getK8sNamespace();
  await k8sRequest("PATCH", `/apis/apps/v1/namespaces/${namespace}/deployments/${service.name}/scale`, {
    spec: { replicas },
  });
}

async function deleteK8sPod(podName) {
  const namespace = getK8sNamespace();
  await k8sRequest("DELETE", `/api/v1/namespaces/${namespace}/pods/${podName}`, {
    gracePeriodSeconds: 0,
  });
}

function getPodUrl(pod, endpoint) {
  if (IS_K8S) {
    if (!pod.ip) return null;
    return `http://${pod.ip}:${pod.port}${endpoint}`;
  }
  return `http://127.0.0.1:${pod.port}${endpoint}`;
}

function scaleServiceTo(service, nextReplicaCount) {
  if (IS_K8S) {
    service.desiredReplicas = nextReplicaCount;
    service.scaling.desiredReplicas = nextReplicaCount;
    scaleK8sDeployment(service, nextReplicaCount).catch(err => {
      console.error(`[K8S] Failed to scale ${service.name} to ${nextReplicaCount}:`, err.message);
    });
    return;
  }

  while (service.pods.length < nextReplicaCount) {
    service.pods.push(createPod(service.name, service.basePort));
  }

  while (service.pods.length > nextReplicaCount) {
    const podToKillIdx = service.pods.findIndex(p => p.status === PodStatus.RUNNING || p.status === PodStatus.LATENT);
    if (podToKillIdx === -1) break;

    const podToKill = service.pods[podToKillIdx];
    stopProcess(podToKill.id);
    service.pods.splice(podToKillIdx, 1);
  }

  service.desiredReplicas = service.pods.length;
  service.scaling.desiredReplicas = service.pods.length;
}

function calculateReplicaTarget(service, avgCpu) {
  const target = service.targetCpuUtilization;
  const pressureScore = Math.max(service.demandScore, avgCpu);
  const latencyReplicaFloor = service.latency > 0
    ? clamp(service.minReplicas + Math.ceil(service.latency / 1000), service.minReplicas, service.maxReplicas)
    : service.minReplicas;
  const serviceCapacityRps = {
    'api-gateway': 24,
    'user-service': 15,
    'order-service': 16,
    'payment-service': 13,
  };
  const capacityPerPod = serviceCapacityRps[service.name] || 16;
  const rpsTarget = Math.ceil((service.metrics.throughput || 0) / capacityPerPod);
  const latencyTarget = service.latency > 0 ? latencyReplicaFloor : service.minReplicas;
  const cpuTarget = avgCpu > target
    ? Math.ceil((avgCpu / target) * Math.max(service.minReplicas, rpsTarget, latencyTarget))
    : service.minReplicas;
  const pressureTarget = pressureScore > target
    ? Math.ceil((pressureScore / target) * Math.max(service.minReplicas, rpsTarget, latencyTarget))
    : service.minReplicas;

  let desiredReplicas = Math.max(service.minReplicas, rpsTarget, latencyTarget, cpuTarget, pressureTarget);

  if (service.isSpiking) {
    desiredReplicas += Math.ceil((service.spikeIntensity || 0) / 35);
  }

  if (service.latency >= 2000 && pressureScore > target * 0.75) {
    desiredReplicas += 1;
  }

  if (!service.isSpiking && pressureScore < target * 0.85) {
    desiredReplicas = Math.max(latencyReplicaFloor, rpsTarget, service.minReplicas);
  }

  return clamp(desiredReplicas, service.minReplicas, service.maxReplicas);
}

function calculateObservedLatency(services) {
  const activeServices = services.filter(service =>
    service.pods.some(p => p.status === PodStatus.RUNNING || p.status === PodStatus.LATENT)
  );

  if (activeServices.length === 0) return 0;

  const totalLatency = activeServices.reduce((sum, service) => {
    const activePods = service.pods.filter(p => p.status === PodStatus.RUNNING || p.status === PodStatus.LATENT);
    const avgCpu = activePods.length > 0
      ? activePods.reduce((cpuSum, pod) => cpuSum + Number(pod.cpuUsage || 0), 0) / activePods.length
      : 0;
    const latencyInjection = Number(service.latency || 0);
    const spikeLevel = service.isSpiking ? Number(service.spikeIntensity || 100) : 0;
    const dependencyLatency = (service.dependencies || []).reduce((depSum, depName) => {
      const dep = state.services[depName];
      return depSum + (dep ? Number(dep.latency || 0) * 0.2 : 0);
    }, 0);
    const replicaRelief = Math.max(0, activePods.length - Number(service.minReplicas || 1)) * 8;
    const baseline = 32 + Math.random() * 16;
    const cpuPressure = Math.max(0, avgCpu - 45) * 0.75;
    const recoveryTail = Number(service.recoveryPressure || 0);
    const modeledLatency = baseline +
      latencyInjection * 0.18 +
      spikeLevel * 0.85 +
      dependencyLatency +
      cpuPressure -
      replicaRelief +
      recoveryTail;

    return sum + clamp(modeledLatency, 25, 5000);
  }, 0);

  return Math.round(totalLatency / activeServices.length);
}

function calculateTransientFailures(service, generatedRequests, avgCpu, dependencyPressure) {
  if (generatedRequests <= 0) return 0;

  const activePods = service.pods.filter(p => p.status === PodStatus.RUNNING || p.status === PodStatus.LATENT).length;
  const crashedPods = service.pods.filter(p => p.status === PodStatus.CRASHED).length;
  const latencyRisk = service.latency > 700 ? clamp((service.latency - 700) / 4300, 0, 1) * 0.08 : 0;
  const spikeRisk = service.isSpiking ? clamp((service.spikeIntensity || 100) - 55, 0, 45) / 45 * 0.045 : 0;
  const cpuRisk = avgCpu > 78 ? clamp((avgCpu - 78) / 22, 0, 1) * 0.055 : 0;
  const dependencyRisk = clamp(dependencyPressure / 28, 0, 1) * (service.circuitBreaker.active ? 0.015 : 0.045);
  const crashRisk = crashedPods > 0 ? clamp(crashedPods / Math.max(1, activePods + crashedPods), 0, 1) * 0.18 : 0;
  const recoveryRisk = clamp((service.recoveryPressure || 0) / 240, 0, 1) * 0.015;
  const risk = clamp(latencyRisk + spikeRisk + cpuRisk + dependencyRisk + crashRisk + recoveryRisk, 0, 0.22);

  if (risk <= 0.002) return 0;
  const severePressureActive = service.latency >= 1500 ||
    (service.isSpiking && (service.spikeIntensity || 100) >= 75) ||
    crashedPods > 0 ||
    avgCpu >= 88;
  const expectedFailures = severePressureActive && risk > 0.02
    ? Math.max(1, Math.round(generatedRequests * risk))
    : Math.round(generatedRequests * risk);

  return Math.min(generatedRequests, expectedFailures);
}

function updateRecoveryPressure(service, avgCpu, dependencyPressure) {
  const activeIncidentPressure = Math.max(
    service.latency > 0 ? service.latency * 0.12 : 0,
    service.isSpiking ? (service.spikeIntensity || 100) * 0.75 : 0,
    Math.max(0, avgCpu - 70) * 1.4,
    dependencyPressure * 3
  );

  if (activeIncidentPressure > 0) {
    service.recoveryPressure = Math.max(Number(service.recoveryPressure || 0), activeIncidentPressure);
    return;
  }

  service.recoveryPressure = Number(service.recoveryPressure || 0) * 0.58;
  if (service.recoveryPressure < 2) service.recoveryPressure = 0;
}

function reconcileReplicaCount(service, avgCpu, now) {
  const scaling = service.scaling;
  const targetReplicas = calculateReplicaTarget(service, avgCpu);
  const hasPendingPods = service.pods.some(p => p.status === PodStatus.PENDING);
  const canScaleUp = now - scaling.lastScaleAt >= SCALE_UP_COOLDOWN_MS;
  const canScaleDown = now - scaling.lastScaleAt >= SCALE_DOWN_COOLDOWN_MS;

  scaling.desiredReplicas = targetReplicas;

  if (targetReplicas > service.pods.length) {
    scaling.highPressureTicks += 1;
    scaling.lowPressureTicks = 0;
  } else if (targetReplicas < service.pods.length && !hasPendingPods) {
    scaling.lowPressureTicks += 1;
    scaling.highPressureTicks = 0;
  } else {
    scaling.highPressureTicks = 0;
    scaling.lowPressureTicks = 0;
  }

  if (targetReplicas > service.pods.length && canScaleUp && scaling.highPressureTicks >= 1) {
    const scaleGap = targetReplicas - service.pods.length;
    const maxStep = service.demandScore > 92 ? 3 : service.demandScore > 82 ? 2 : 1;
    const nextReplicaCount = Math.min(service.maxReplicas, service.pods.length + Math.min(scaleGap, maxStep));
    scaleServiceTo(service, nextReplicaCount);
    scaling.lastScaleAt = now;
    scaling.reason = `Scaling up to ${nextReplicaCount}`;
    return;
  }

  if (targetReplicas < service.pods.length && canScaleDown && scaling.lowPressureTicks >= SCALE_DOWN_STABILIZATION_TICKS) {
    const scaleGap = service.pods.length - targetReplicas;
    const maxStep = !service.isSpiking && service.latency > 0 ? 2 : service.demandScore < 12 ? 3 : service.demandScore < 22 ? 2 : 1;
    const nextReplicaCount = Math.max(service.minReplicas, service.pods.length - Math.min(scaleGap, maxStep));
    scaleServiceTo(service, nextReplicaCount);
    scaling.lastScaleAt = now;
    scaling.lowPressureTicks = 0;
    scaling.reason = `Scaling down to ${nextReplicaCount}`;
    return;
  }

  if (targetReplicas > service.pods.length) {
    scaling.reason = "Waiting for scale-up cooldown";
  } else if (targetReplicas < service.pods.length) {
    scaling.reason = "Stabilizing before scale-down";
  } else {
    scaling.reason = "Stable";
  }
}

// REAL PROCESS MANAGEMENT
function startProcess(pod) {
  if (IS_K8S) {
    console.log(`[ORCHESTRATOR] K8s Mode: Skipping local spawn for ${pod.name}. (K8s will reconcile via deployment manifests)`);
    pod.status = PodStatus.RUNNING; // Simulate that it's running for the dashboard visualization
    return null;
  }

  const servicePath = path.join(process.cwd(), 'services', pod.service, 'index.js');
  console.log(`[ORCHESTRATOR] Starting process for ${pod.name} on port ${pod.port}`);
  
  try {
    const child = spawn('node', [servicePath], {
      env: { ...process.env, PORT: pod.port.toString() },
      stdio: 'inherit'
    });

    child.on('error', (err) => {
      console.error(`[ORCHESTRATOR] CRITICAL: Failed to spawn process for ${pod.name}:`, err.message);
      pod.status = PodStatus.CRASHED;
      pod.lastRestartTime = Date.now();
      activeProcesses.delete(pod.id);
      usedPorts.delete(pod.port);
    });

    child.on('exit', (code) => {
      console.log(`[ORCHESTRATOR] Pod ${pod.name} (PID ${child.pid}) exited with code ${code}`);
      activeProcesses.delete(pod.id);
      usedPorts.delete(pod.port);
    });

    pod.pid = child.pid;
    activeProcesses.set(pod.id, child);
    return child;
  } catch (err) {
    console.error(`[ORCHESTRATOR] Exception during spawn for ${pod.name}:`, err.message);
    pod.status = PodStatus.CRASHED;
    pod.lastRestartTime = Date.now();
    usedPorts.delete(pod.port);
    return null;
  }
}

function stopProcess(podId) {
  const child = activeProcesses.get(podId);
  if (child) {
    console.log(`[ORCHESTRATOR] Killing process for pod ${podId} (PID ${child.pid})`);
    child.kill();
    // Port will be deleted in the 'exit' listener
    activeProcesses.delete(podId);
  } else {
    // If we're killing a pod record that didn't have a process yet
    const service = Object.values(state.services).find(s => s.pods.some(p => p.id === podId));
    if (service) {
      const pod = service.pods.find(p => p.id === podId);
      if (pod) usedPorts.delete(pod.port);
    }
  }
}

// REAL ORCHESTRATION LOOP
setInterval(async () => {
  try {
    const now = Date.now();
    state.timestamp = now;

    for (const service of Object.values(state.services)) {
      if (IS_K8S) {
        await syncK8sService(service);
      }

      // 1. RECONCILIATION: Start physical processes for PENDING pods
      for (const pod of service.pods) {
        // If pending and no process, start it
        if (!IS_K8S && pod.status === PodStatus.PENDING && !activeProcesses.has(pod.id)) {
          startProcess(pod);
        }

        // 2. HEALTH CHECK (Liveness Probe Simulation + Real check)
        if (!IS_K8S && (pod.status === PodStatus.RUNNING || pod.status === PodStatus.LATENT)) {
          if (!activeProcesses.has(pod.id)) {
            console.log(`[ORCHESTRATOR] Pod ${pod.name} detected as CRASHED (Process gone)`);
            pod.status = PodStatus.CRASHED;
            pod.lastRestartTime = now;
          } else if (pod.status === PodStatus.RUNNING) {
            // Perform real health check against the individual pod's port
            try {
              const healthUrl = getPodUrl(pod, "/api/health");
              const resp = await fetch(healthUrl, { signal: AbortSignal.timeout(500) });
              if (!resp.ok) throw new Error();
            } catch {
              console.log(`[ORCHESTRATOR] Pod ${pod.name} failed Health Check probe on port ${pod.port}`);
              pod.status = PodStatus.CRASHED;
              pod.lastRestartTime = now;
              stopProcess(pod.id);
            }
          }
        }

        // 3. RECOVERY
        if (pod.status === PodStatus.CRASHED && (now - (pod.lastRestartTime || 0) > RECOVERY_TIME_MS)) {
          console.log(`[ORCHESTRATOR] Recovering pod ${pod.name}...`);
          pod.status = PodStatus.PENDING;
          pod.startTime = now;
          pod.lastRestartTime = now;
        }

        // 4. TRANSITION PENDING -> RUNNING
        if (pod.status === PodStatus.PENDING && (now - pod.startTime > BOOT_TIME_MS)) {
          pod.status = PodStatus.RUNNING;
        }

        // 5. UPDATE PERFORMANCE METRICS (DISTRIBUTED LOAD)
        if (pod.status === PodStatus.RUNNING || pod.status === PodStatus.LATENT) {
          pod.uptime = Math.floor((now - pod.startTime) / 1000);
          
          // Base load + Spike pressure
          const basePressure = 35; 
          const spikeLevel = service.isSpiking ? service.spikeIntensity || 100 : 0;
          const spikePressure = service.isSpiking ? spikeLevel * 1.35 : 0; 
          const latencyPressure = service.latency > 0 ? clamp(service.latency / 55, 0, 90) : 0;
          const totalServicePressure = basePressure + spikePressure;
          
          // Load distribution: Share the pressure across healthy pods
          const activeCount = service.pods.filter(p => p.status === PodStatus.RUNNING || p.status === PodStatus.LATENT).length || 1;
          const targetCpu = ((totalServicePressure + latencyPressure) / activeCount) + (Math.random() - 0.5) * 5;
          
          pod.cpuUsage = pod.cpuUsage + (targetCpu - pod.cpuUsage) * 0.3;
          pod.cpuUsage = Math.max(5, Math.min(100, pod.cpuUsage));

          if (service.isSpiking) {
            const workDuration = clamp(Math.floor((service.spikeIntensity || 100) * 1.2), 40, 140);
            const workUrl = getPodUrl(pod, `/api/work?duration=${workDuration}`);
            if (workUrl) fetch(workUrl).catch(() => {});
          }

          if (service.latency > 0) {
            pod.status = PodStatus.LATENT;
            const latencyUrl = getPodUrl(pod, `/api/work?duration=${service.latency}`);
            if (latencyUrl) fetch(latencyUrl).catch(() => {});
          }
        }
      }

      // 6. PREDICTIVE SCALING (Advanced HPA V3)
      const activePods = service.pods.filter(p => p.status === PodStatus.RUNNING || p.status === PodStatus.LATENT);
      const avgCpu = activePods.length > 0
        ? activePods.reduce((sum, p) => sum + p.cpuUsage, 0) / activePods.length
        : 0;

      const generatedRequests = calculateServiceTraffic(service);
      service.metrics.totalRequests += generatedRequests;
      const throughputDelta = service.metrics.totalRequests - service.metrics.previousTotalRequests;
      service.metrics.throughput = Math.floor(throughputDelta / (REFRESH_RATE_MS / 1000));

      // 6.5 PROPAGATE LATENCY (Cascading Failures)
      let dependencyPressure = 0;
      (service.dependencies || []).forEach(depName => {
        const dep = state.services[depName];
        if (dep) {
          if (dep.circuitBreaker.active) {
              dependencyPressure += 2;
              return;
          }
          if (dep.latency > 500) {
              if (dep.circuitBreaker.autoEnabled && !dep.circuitBreaker.active) {
                  dep.circuitBreaker.active = true;
                  dep.circuitBreaker.trippedAt = Date.now();
              }
          }
          if (dep.latency > 0) dependencyPressure += clamp(dep.latency / 250, 0, 18); 
          if (dep.isSpiking) dependencyPressure += clamp((dep.spikeIntensity || 100) / 12, 0, 10); 
        }
      });

      // 6.6 CIRCUIT BREAKER RECOVERY
      if (service.circuitBreaker.active && (now - service.circuitBreaker.trippedAt > 15000)) {
          service.circuitBreaker.active = false;
          service.circuitBreaker.trippedAt = null;
      }

      updateRecoveryPressure(service, avgCpu, dependencyPressure);

      const transientFailures = calculateTransientFailures(service, generatedRequests, avgCpu, dependencyPressure);
      service.metrics.failedRequests += transientFailures;
      service.metrics.successRequests = Math.max(0, service.metrics.totalRequests - service.metrics.failedRequests);
      service.metrics.recentRequests = generatedRequests;
      service.metrics.recentFailedRequests = transientFailures;
      service.metrics.errorRate = generatedRequests > 0
        ? (transientFailures / generatedRequests) * 100
        : 0;

      const throughputVelocity = clamp(throughputDelta * 0.18, 0, 28); 
      const latencyImpact = service.latency > 0 ? clamp(service.latency / 85, 0, 42) : 0; 
      const spikeImpact = service.isSpiking ? (service.spikeIntensity || 100) * 0.28 : 0;

      service.demandScore = Math.min(100, Math.floor(avgCpu + throughputVelocity + latencyImpact + spikeImpact + dependencyPressure));
      demandScoreGauge.set({ service_name: service.name }, service.demandScore);

      reconcileReplicaCount(service, avgCpu, now);

      serviceReplicaCount.set({ service_name: service.name }, service.pods.length);
      service.pods.forEach(pod => {
        podCpuUsage.set({ pod_id: pod.id, service_name: service.name }, pod.cpuUsage);
      });
    }

    const services = Object.values(state.services);
    state.metrics.previousTotalRequests = state.metrics.totalRequests;
    state.metrics.totalRequests = services.reduce((sum, service) => sum + service.metrics.totalRequests, 0);
    state.metrics.failedRequests = services.reduce((sum, service) => sum + service.metrics.failedRequests, 0);
    state.metrics.successRequests = state.metrics.totalRequests - state.metrics.failedRequests;
    state.metrics.throughput = services.reduce((sum, service) => sum + service.metrics.throughput, 0);
    const recentRequests = services.reduce((sum, service) => sum + (service.metrics.recentRequests || 0), 0);
    const recentFailedRequests = services.reduce((sum, service) => sum + (service.metrics.recentFailedRequests || 0), 0);
    state.metrics.errorRate = recentRequests > 0 ? (recentFailedRequests / recentRequests) * 100 : 0;
    state.metrics.avgResponseTime = calculateObservedLatency(services);
    services.forEach(service => {
      service.metrics.previousTotalRequests = service.metrics.totalRequests;
    });
    errorRateGauge.set(state.metrics.errorRate);
    httpRequestsTotal.inc({ method: 'GET', path: '/api/state', status: '200' }, Math.floor(Math.random() * 5));
  } catch (err) {
    console.error("[ORCHESTRATOR] Error in simulation loop:", err);
  }
}, REFRESH_RATE_MS);

// ... startServer function remains ...
async function startServer() {
  if (!isProduction) {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.join(process.cwd(), 'dist');
    app.use(express.static(distPath));
    app.get('*', (req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  app.listen(PORT, "0.0.0.0", () => {
    console.log(`[ORCHESTRATOR] Control Plane listening on http://localhost:${PORT}`);
  });
}

// CLEANUP HANDLERS
function cleanup() {
  console.log("[ORCHESTRATOR] Cleaning up child processes...");
  for (const child of activeProcesses.values()) {
    child.kill();
  }
  process.exit();
}

process.on('SIGTERM', cleanup);
process.on('SIGINT', cleanup);
process.on('uncaughtException', (err) => {
  console.error("[ORCHESTRATOR] Uncaught Exception:", err);
  // Don't exit immediately, let the cleanup handle it if possible
});
process.on('unhandledRejection', (reason, promise) => {
  console.error("[ORCHESTRATOR] Unhandled Rejection at:", promise, "reason:", reason);
});

startServer();
