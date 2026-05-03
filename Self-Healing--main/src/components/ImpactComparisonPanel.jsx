import { useEffect, useMemo, useState } from 'react';
import { Activity, ArrowDownRight, ArrowUpRight, Gauge, RotateCcw, Scale, ShieldCheck, TriangleAlert } from 'lucide-react';

const clamp = (value, min, max) => Math.max(min, Math.min(value, max));

const formatTime = (timestamp) => new Date(timestamp).toLocaleTimeString([], {
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
});

const formatNumber = (value) => Number(value || 0).toLocaleString();

const formatDelta = (value, digits = 0) => {
  const sign = value > 0 ? '+' : '';
  return `${sign}${value.toFixed(digits)}`;
};

const getServiceStats = (services) => {
  const serviceList = Object.values(services || {});
  const activePods = serviceList.flatMap((service) =>
    (service.pods || []).filter((pod) => pod.status === 'Running' || pod.status === 'Latent')
  );
  const allPods = serviceList.flatMap((service) => service.pods || []);
  const avgCpu = activePods.length > 0
    ? activePods.reduce((sum, pod) => sum + Number(pod.cpuUsage || 0), 0) / activePods.length
    : 0;
  const crashedPods = allPods.filter((pod) => pod.status === 'Crashed').length;
  const activeLatency = serviceList.length > 0
    ? Math.max(...serviceList.map((service) => Number(service.latency || 0)), 0)
    : 0;
  const activeSpike = serviceList.length > 0
    ? Math.max(...serviceList.map((service) => service.isSpiking ? Number(service.spikeIntensity || 100) : 0), 0)
    : 0;
  const pressureServices = serviceList.filter((service) => service.isSpiking || Number(service.latency || 0) > 0).length;
  const proactiveReplicas = serviceList.reduce((sum, service) => {
    const min = Number(service.minReplicas || 0);
    const activeReplicaCount = (service.pods || []).filter((pod) => pod.status === 'Running' || pod.status === 'Latent').length;
    return sum + Math.max(0, activeReplicaCount - min);
  }, 0);
  const protectedServices = serviceList.filter((service) => service.circuitBreaker?.active).length;

  return {
    replicas: activePods.length,
    avgCpu,
    crashedPods,
    activeLatency,
    activeSpike,
    pressureServices,
    proactiveReplicas,
    protectedServices,
  };
};

const createActualSnapshot = (state, label = 'KubePulse Active') => {
  const stats = getServiceStats(state.services);
  const baseLatency = stats.activeLatency > 0 ? Math.max(35, stats.activeLatency * 0.18) : 35;

  return {
    label,
    timestamp: Date.now(),
    latency: Math.round(Number(state.metrics.avgResponseTime || baseLatency)),
    errorRate: Number(state.metrics.errorRate || 0),
    throughput: Number(state.metrics.throughput || 0),
    totalLoad: Number(state.metrics.totalRequests || 0),
    replicas: stats.replicas,
    avgCpu: stats.avgCpu,
    stats,
  };
};

const getIncidentProfile = (state) => {
  const stats = getServiceStats(state.services);
  const rawPressure = (
    stats.activeSpike * 0.55 +
    stats.activeLatency / 55 +
    stats.crashedPods * 28 +
    stats.pressureServices * 18 +
    Math.max(0, stats.avgCpu - 70) * 0.9
  );
  const active = stats.activeSpike > 0 ||
    stats.activeLatency > 0 ||
    stats.crashedPods > 0 ||
    stats.pressureServices > 0;

  return {
    active,
    pressure: active ? clamp(rawPressure, 12, 100) : 0,
  };
};

const createModeledBaseline = (state, residualPressure = 0) => {
  const actual = createActualSnapshot(state, 'KubePulse Active');
  const stats = actual.stats;
  const incident = getIncidentProfile(state);
  const pressure = Math.max(incident.pressure, residualPressure);
  const incidentActive = incident.active || pressure > 1;
  const replicaRelief = stats.proactiveReplicas * 80;
  const breakerRelief = stats.protectedServices * 120;
  const baselineGap = incidentActive ? Math.max(160, pressure * 5.4) : 0;
  const loadGap = incidentActive ? Math.max(220, pressure * 34 + actual.throughput * 6) : 0;
  const recoveryDrag = incident.active ? 1 : 0.68;

  return {
    label: 'No Healing Model',
    timestamp: Date.now(),
    latency: incidentActive
      ? Math.round(clamp(actual.latency + baselineGap + pressure * 10 * recoveryDrag + replicaRelief + breakerRelief, 35, 5000))
      : actual.latency,
    errorRate: incidentActive
      ? clamp(actual.errorRate + 1.2 + pressure * 0.15 * recoveryDrag + stats.crashedPods * 2.5 - stats.protectedServices * 0.35, 0.4, 45)
      : actual.errorRate,
    throughput: incidentActive
      ? Math.round(clamp(actual.throughput - pressure * 0.34 * recoveryDrag - stats.proactiveReplicas * 5, 4, Math.max(12, actual.throughput + 30)))
      : actual.throughput,
    totalLoad: Math.max(0, Math.round(actual.totalLoad - loadGap)),
    replicas: incidentActive ? Math.max(1, stats.replicas - stats.proactiveReplicas) : stats.replicas,
    avgCpu: incidentActive
      ? clamp(stats.avgCpu + pressure * 0.45 + stats.proactiveReplicas * 4, stats.avgCpu, 100)
      : stats.avgCpu,
    pressure,
    stats,
  };
};

const MetricTile = ({ label, value, sub, tone = 'neutral' }) => {
  const toneClass = tone === 'good' ? 'text-green-600' : tone === 'bad' ? 'text-red-500' : 'text-[#141414]';

  return (
    <div className="border border-[#141414]/15 bg-white p-4">
      <span className="block text-[9px] font-mono uppercase tracking-widest opacity-45">{label}</span>
      <span className={`mt-1 block text-3xl font-mono font-bold tracking-tighter ${toneClass}`}>{value}</span>
      <span className="mt-1 block text-[9px] font-mono uppercase opacity-40">{sub}</span>
    </div>
  );
};

const ScenarioCard = ({ title, snapshot, icon: Icon, tone }) => {
  const isBad = tone === 'bad';

  return (
    <div className={`border border-[#141414] bg-white p-5 ${isBad ? 'shadow-[6px_6px_0px_#ef4444]' : 'shadow-[6px_6px_0px_#16a34a]'}`}>
      <div className="flex items-start justify-between gap-3 border-b border-[#141414]/15 pb-4">
        <div className="flex items-center gap-2">
          <div className={`${isBad ? 'bg-red-500' : 'bg-green-600'} text-white p-1.5`}>
            <Icon size={15} />
          </div>
          <div>
            <h4 className="text-[11px] font-mono font-bold uppercase tracking-widest">{title}</h4>
            <span className="text-[9px] font-mono uppercase opacity-45">{formatTime(snapshot.timestamp)}</span>
          </div>
        </div>
        <span className={`border px-2 py-1 text-[9px] font-mono font-bold uppercase ${isBad ? 'border-red-500 text-red-500' : 'border-green-600 text-green-600'}`}>
          {snapshot.label}
        </span>
      </div>

      <div className="mt-5 grid grid-cols-2 gap-4 text-[10px] font-mono uppercase">
        <div>
          <span className="block opacity-45">Latency</span>
          <span className={`text-3xl font-bold ${isBad ? 'text-red-500' : 'text-green-600'}`}>{snapshot.latency}ms</span>
        </div>
        <div>
          <span className="block opacity-45">Error Rate</span>
          <span className={`text-3xl font-bold ${isBad ? 'text-red-500' : 'text-green-600'}`}>{snapshot.errorRate.toFixed(1)}%</span>
        </div>
        <div>
          <span className="block opacity-45">Throughput</span>
          <span className="text-xl font-bold">{snapshot.throughput} r/s</span>
        </div>
        <div>
          <span className="block opacity-45">Total Load</span>
          <span className="text-xl font-bold">{formatNumber(snapshot.totalLoad)}</span>
        </div>
      </div>

      <div className="mt-5 border-t border-[#141414]/15 pt-3">
        <div className="flex justify-between text-[9px] font-mono uppercase">
          <span className="opacity-45">Replicas</span>
          <span className="font-bold">{snapshot.replicas}</span>
        </div>
        <div className="mt-2 h-1.5 bg-[#141414]/10">
          <div
            className={`${isBad ? 'bg-red-500' : 'bg-green-600'} h-full`}
            style={{ width: `${clamp((snapshot.replicas / 16) * 100, 6, 100)}%` }}
          />
        </div>
      </div>
    </div>
  );
};

const DeltaBadge = ({ before, after, lowerIsBetter = true, suffix = '', digits = 0 }) => {
  const delta = after - before;
  const improved = lowerIsBetter ? delta <= 0 : delta >= 0;
  const Icon = delta <= 0 ? ArrowDownRight : ArrowUpRight;
  const color = improved ? 'text-green-600' : 'text-red-500';

  return (
    <span className={`inline-flex items-center justify-end gap-1 font-bold ${color}`}>
      <Icon size={12} />
      {formatDelta(delta, digits)}{suffix}
    </span>
  );
};

const MetricRow = ({ label, metricKey, before, after, render, lowerIsBetter = true, suffix = '', digits = 0 }) => (
  <div className="grid grid-cols-[1.1fr_0.9fr_0.9fr_0.8fr] items-center gap-2 border-t border-[#141414]/10 py-3 text-[10px] font-mono uppercase">
    <span className="opacity-55">{label}</span>
    <span className="font-bold">{render(before)}</span>
    <span className="font-bold">{render(after)}</span>
    <DeltaBadge
      before={before[metricKey]}
      after={after[metricKey]}
      lowerIsBetter={lowerIsBetter}
      suffix={suffix}
      digits={digits}
    />
  </div>
);

export function ImpactComparisonPanel({ state }) {
  const [incidentTail, setIncidentTail] = useState(0);
  const modeledBaseline = useMemo(() => createModeledBaseline(state, incidentTail), [state, incidentTail]);
  const liveActual = useMemo(() => createActualSnapshot(state), [state]);
  const [lockedBaseline, setLockedBaseline] = useState(null);
  const [lockedActual, setLockedActual] = useState(null);

  useEffect(() => {
    const incident = getIncidentProfile(state);
    setIncidentTail((currentTail) => {
      const nextTail = incident.active
        ? Math.max(currentTail, incident.pressure)
        : currentTail * 0.72;

      return nextTail < 1 ? 0 : nextTail;
    });
  }, [state]);

  const before = lockedBaseline || modeledBaseline;
  const after = lockedActual || liveActual;
  const latencySaved = Math.max(0, before.latency - after.latency);
  const errorSaved = Math.max(0, before.errorRate - after.errorRate);
  const loadHandled = Math.max(0, after.totalLoad - before.totalLoad);
  const pressure = Math.round(before.pressure || modeledBaseline.pressure || 0);

  return (
    <section className="space-y-4">
      <div className="border border-[#141414] bg-white p-5">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
          <div className="flex items-center gap-2">
            <Scale size={18} />
            <h2 className="font-serif italic text-lg border-b border-[#141414] pr-12 pb-1">Modeled Before / Actual After</h2>
          </div>
          <div className="flex flex-wrap gap-2">
            <button
              onClick={() => setLockedBaseline(createModeledBaseline(state, incidentTail))}
              className="min-w-[136px] border border-[#141414] bg-[#141414] px-3 py-2 text-[10px] font-mono uppercase tracking-wider text-[#E4E3E0] transition-colors hover:bg-[#2a2a2a]"
            >
              Lock Model
            </button>
            <button
              onClick={() => setLockedActual(createActualSnapshot(state))}
              className="min-w-[136px] border border-[#141414] px-3 py-2 text-[10px] font-mono uppercase tracking-wider transition-colors hover:bg-green-500 hover:text-white"
            >
              Freeze Actual
            </button>
            <button
              onClick={() => {
                setLockedBaseline(null);
                setLockedActual(null);
              }}
              className="flex h-9 w-10 items-center justify-center border border-[#141414] transition-colors hover:bg-[#141414]/5"
              title="Reset comparison"
              aria-label="Reset comparison"
            >
              <RotateCcw size={14} />
            </button>
          </div>
        </div>

        <div className="mt-5 grid grid-cols-1 gap-3 md:grid-cols-4">
          <MetricTile label="Latency Avoided" value={`${latencySaved}ms`} sub="Projected delay removed" tone="good" />
          <MetricTile label="Errors Avoided" value={`${errorSaved.toFixed(1)}%`} sub="Baseline risk reduced" tone="good" />
          <MetricTile label="Load Absorbed" value={formatNumber(loadHandled)} sub="More requests handled" />
          <MetricTile label="Scenario Pressure" value={`${pressure}%`} sub="Spike, lag, crash signal" tone={pressure > 70 ? 'bad' : 'neutral'} />
        </div>
      </div>

      <div className="grid grid-cols-1 gap-5 xl:grid-cols-2">
        <ScenarioCard title="Without Proactive System" snapshot={before} icon={TriangleAlert} tone="bad" />
        <ScenarioCard title="With KubePulse Active" snapshot={after} icon={ShieldCheck} tone="good" />
      </div>

      <div className="overflow-x-auto border border-[#141414] bg-white p-5">
        <div className="grid min-w-[560px] grid-cols-[1.1fr_0.9fr_0.9fr_0.8fr] gap-2 pb-3 text-[9px] font-mono uppercase tracking-widest opacity-45">
          <span>Metric</span>
          <span>No Healing</span>
          <span>KubePulse</span>
          <span>Impact</span>
        </div>
        <div className="min-w-[560px]">
          <MetricRow
            label="Avg Latency"
            metricKey="latency"
            before={before}
            after={after}
            render={(snapshot) => `${snapshot.latency}ms`}
            suffix="ms"
          />
          <MetricRow
            label="Error Rate"
            metricKey="errorRate"
            before={before}
            after={after}
            render={(snapshot) => `${snapshot.errorRate.toFixed(1)}%`}
            suffix="%"
            digits={1}
          />
          <MetricRow
            label="Throughput"
            metricKey="throughput"
            before={before}
            after={after}
            render={(snapshot) => `${snapshot.throughput} r/s`}
            lowerIsBetter={false}
          />
          <MetricRow
            label="Total Load"
            metricKey="totalLoad"
            before={before}
            after={after}
            render={(snapshot) => formatNumber(snapshot.totalLoad)}
            lowerIsBetter={false}
          />
          <MetricRow
            label="Replicas"
            metricKey="replicas"
            before={before}
            after={after}
            render={(snapshot) => `${snapshot.replicas}`}
            lowerIsBetter={false}
          />
          <MetricRow
            label="Avg CPU"
            metricKey="avgCpu"
            before={before}
            after={after}
            render={(snapshot) => `${snapshot.avgCpu.toFixed(1)}%`}
            suffix="%"
            digits={1}
          />
        </div>
      </div>

      <div className="border border-[#141414] bg-[#141414] p-3 text-[#E4E3E0]">
        <div className="grid grid-cols-2 gap-3 text-[10px] font-mono uppercase md:grid-cols-5">
          <div className="flex items-center gap-2">
            <Gauge size={14} className="opacity-45" />
            <div>
              <span className="block opacity-45">Injected Latency</span>
              <span className="font-bold">{after.stats.activeLatency}ms</span>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <Activity size={14} className="opacity-45" />
            <div>
              <span className="block opacity-45">Spike Intensity</span>
              <span className="font-bold">{after.stats.activeSpike}%</span>
            </div>
          </div>
          <div>
            <span className="block opacity-45">Live Load</span>
            <span className="font-bold">{formatNumber(after.totalLoad)}</span>
          </div>
          <div>
            <span className="block opacity-45">Extra Replicas</span>
            <span className="font-bold">{after.stats.proactiveReplicas}</span>
          </div>
          <div>
            <span className="block opacity-45">Protected Services</span>
            <span className="font-bold">{after.stats.protectedServices}</span>
          </div>
        </div>
      </div>
    </section>
  );
}
