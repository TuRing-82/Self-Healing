# Deployment Commands

Run these commands from the project root:

```powershell
cd C:\Users\dhanu\OneDrive\Desktop\Self-Heal\Self-Healing-
```

## Kubernetes Deployment With Minikube

In this mode, the orchestrator uses the Kubernetes API to list real pods, delete pods for crash recovery, and patch Deployment replica counts using the project's custom scaling logic.

Start Minikube:

```powershell
minikube start
```

Use Minikube's Docker engine for local image builds:

```powershell
& minikube -p minikube docker-env --shell powershell | Invoke-Expression
```

Build the Docker images:

```powershell
docker build -t self-healing--orchestrator:latest .
docker build -t self-healing--api-gateway:latest .\services\api-gateway
docker build -t self-healing--user-service:latest .\services\user-service
docker build -t self-healing--order-service:latest .\services\order-service
docker build -t self-healing--payment-service:latest .\services\payment-service
```

Apply Kubernetes manifests:

```powershell
kubectl apply -f .\kubernetes\setup.yaml
kubectl apply -f .\kubernetes\services\
kubectl apply -f .\kubernetes\prometheus-service.yaml
```

Check deployment status:

```powershell
kubectl get pods -n micro-sim
kubectl get svc -n micro-sim
```

Open the KubePulse app:

```powershell
kubectl port-forward -n micro-sim svc/orchestrator 3000:3000
```

App URL:

```txt
http://localhost:3000
```

Open Prometheus in another terminal:

```powershell
kubectl port-forward -n micro-sim svc/prometheus 9090:9090
```

Prometheus URL:

```txt
http://localhost:9090
```

## Redeploy After Code Changes

Rebuild the changed image. For the main app/orchestrator:

```powershell
docker build -t self-healing--orchestrator:latest .
kubectl rollout restart deployment/orchestrator -n micro-sim
kubectl get pods -n micro-sim
```

For a service image, rebuild that service and restart its deployment:

```powershell
docker build -t self-healing--user-service:latest .\services\user-service
kubectl rollout restart deployment/user-service -n micro-sim
kubectl get pods -n micro-sim
```

## Delete Deployment

```powershell
kubectl delete namespace micro-sim
```

## Local Docker Compose Test

Use this for local container testing:

```powershell
docker compose up --build
```

Local URLs:

```txt
App:        http://localhost:3000
Prometheus: http://localhost:9090
```
