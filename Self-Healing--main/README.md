Your project is a **Self-Healing Microservices Platform** built with **Docker, Kubernetes, Prometheus, and a custom orchestrator dashboard**.

The goal is to demonstrate how a microservice system can detect failures, recover from them, handle traffic spikes, and scale services automatically.

**What The Project Does**

The app runs multiple microservices:

- `api-gateway`
- `user-service`
- `order-service`
- `payment-service`
- `orchestrator`

Each service is containerized with Docker and deployed into Kubernetes using real Deployment and Service YAML files. The orchestrator is the control plane. It watches the system, exposes the dashboard, injects failures, tracks service health, and applies recovery/scaling actions.

**Workflow**

1. You build Docker images for all services.
2. You deploy them into Kubernetes using the manifests in `kubernetes/`.
3. Kubernetes creates real pods and services inside the `micro-sim` namespace.
4. The orchestrator runs inside the cluster with RBAC permissions.
5. The dashboard connects to the orchestrator through `kubectl port-forward`.
6. From the dashboard, you can trigger:
   - pod crash
   - latency injection
   - traffic spike
   - circuit breaker behavior
7. The orchestrator observes pod status through the Kubernetes API.
8. If a pod is crashed, the orchestrator deletes the real pod.
9. Kubernetes automatically recreates the pod through the Deployment controller.
10. During high demand, the orchestrator calculates a custom demand score and patches the Deployment replica count.
11. Prometheus scrapes metrics from the orchestrator and service pods.

**What Is Real**

The Docker and Kubernetes side is real:

- real Docker images
- real Kubernetes Deployments
- real Kubernetes Services
- real pods
- real pod deletion
- real Deployment scaling
- real Kubernetes API calls
- real Prometheus scraping

So when you kill a pod from the UI, the orchestrator can delete an actual Kubernetes pod. Kubernetes then brings it back.

**What Is Custom Or Simulated**

The autoscaling logic is custom, not native Kubernetes HPA.

Instead of using Kubernetes HPA directly, `server.js` calculates its own scaling decision using:

- CPU pressure
- traffic throughput
- latency
- spike intensity
- dependency pressure
- demand score

Then it patches the Kubernetes Deployment replica count.

Some metrics like CPU usage, demand score, throughput, and error rate are modeled by the orchestrator for visualization and control. Prometheus collects these exported metrics, but Prometheus is not the main decision-maker.

**Failure Injection**

The dashboard lets you test resilience:

- **Kill Random Pod:** deletes or stops a pod/process.
- **Latency:** sends work requests that slow service response.
- **Traffic Spike:** marks a service as spiking, increases generated traffic, and sends real `/api/work` calls to pods.
- **Circuit Breaker:** simulates dependency protection when downstream services become slow.

**Main Achievement**

The project shows a working self-healing workflow:

> Deploy microservices to Kubernetes, inject failures from a dashboard, observe health and metrics, recover crashed pods, simulate traffic pressure, and automatically scale services using a custom orchestrator.

A good project description would be:

> This project is a Kubernetes-based self-healing microservices simulation platform. It uses Dockerized Node.js services deployed as real Kubernetes workloads, with an orchestrator dashboard that monitors pod state, injects failures, exposes Prometheus metrics, and performs custom autoscaling by patching Kubernetes Deployments. The system demonstrates crash recovery, traffic spike handling, latency resilience, circuit breaker behavior, and automated replica management in a microservices environment.
