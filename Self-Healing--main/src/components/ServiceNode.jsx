import { PodStatus } from "../constants/simulator.js";
import { cn } from "../lib/utils.js";
import { Cpu, Database, Server, Box, Zap } from "lucide-react";
import { motion } from "motion/react";

export function PodIcon({ pod }) {
  const getStatusColor = (status) => {
    switch (status) {
      case PodStatus.RUNNING: return 'bg-green-500 shadow-[0_0_10px_rgba(34,197,94,0.4)]';
      case PodStatus.CRASHED: return 'bg-red-500 animate-pulse';
      case PodStatus.PENDING: return 'bg-yellow-400 animate-bounce';
      case PodStatus.LATENT: return 'bg-blue-400';
      default: return 'bg-gray-400';
    }
  };

  return (
    <motion.div 
      layout
      className={cn(
        "group relative w-10 h-10 border border-[#141414] flex items-center justify-center transition-all",
        pod.status === PodStatus.CRASHED ? "grayscale" : ""
      )}
    >
      <div className={cn("w-2 h-2 rounded-full absolute top-1 right-1", getStatusColor(pod.status))} />
      <Box className="opacity-40" size={16} />
      
      {/* Tooltip */}
      <div className="absolute bottom-full mb-2 hidden group-hover:block z-50 p-2 bg-[#141414] text-[#E4E3E0] text-[9px] font-mono whitespace-nowrap shadow-xl">
        ID: {pod.id}<br/>
        PID: {pod.pid || 'N/A'}<br/>
        PORT: {pod.port}<br/>
        CPU: {pod.cpuUsage.toFixed(1)}%<br/>
        UP: {pod.uptime}s
      </div>
    </motion.div>
  );
}

const ServiceIcon = ({ name }) => {
  switch(name) {
    case 'api-gateway': return <Server size={14} />;
    case 'user-service': return <Database size={14} />;
    case 'order-service': return <Cpu size={14} />;
    case 'payment-service': return <Zap size={14} />;
    default: return <Server size={14} />;
  }
};

export function ServiceNode({ service }) {
  const avgCpu = service.pods.length > 0 
    ? service.pods.reduce((sum, p) => sum + p.cpuUsage, 0) / service.pods.length
    : 0;

  return (
    <div className="border border-[#141414] bg-white p-4 space-y-4 hover:shadow-[8px_8px_0px_#141414] transition-all">
        <div className="flex justify-between items-start">
        <div className="flex items-center gap-2">
          <div className="bg-[#141414] text-[#E4E3E0] p-1 relative">
            <ServiceIcon name={service.name} />
            {service.circuitBreaker.active && (
              <div className="absolute -top-1 -right-1 w-2 h-2 bg-red-500 rounded-full animate-ping" />
            )}
          </div>
          <div className="flex flex-col">
            <div className="flex items-center gap-1">
              <h3 className="font-mono text-xs font-bold uppercase">{service.name}</h3>
              {service.isSpiking && (
                <span className="text-[8px] bg-red-500 text-white px-1 font-mono animate-pulse">
                  SPIKE {service.spikeIntensity || 100}%
                </span>
              )}
              {service.latency > 0 && (
                <span className="text-[8px] bg-blue-500 text-white px-1 font-mono">
                  LAG {service.latency}MS
                </span>
              )}
              {service.circuitBreaker.active && (
                <span className="text-[8px] bg-red-600 text-white px-1 font-mono">BROKEN</span>
              )}
            </div>
            <span className="text-[9px] font-mono opacity-40">BASE: {service.basePort}</span>
          </div>
        </div>
        <div className="text-[10px] font-mono text-right flex gap-4">
          <div>
            <span className="opacity-40 uppercase">Replicas</span><br/>
            <span className="font-bold">{service.pods.length}</span>
          </div>
          <div>
            <span className="opacity-40 uppercase">Demand</span><br/>
            <span className={cn("font-bold", service.demandScore > service.targetCpuUtilization ? "text-red-500 animate-pulse" : "text-[#141414]")}>
              {service.demandScore}%
            </span>
          </div>
        </div>
      </div>

      {service.metrics && (
        <div className="grid grid-cols-3 gap-2 text-[9px] font-mono uppercase">
          <div className="border border-[#141414]/10 p-2">
            <span className="block opacity-40">RPS</span>
            <span className="font-bold">{service.metrics.throughput}</span>
          </div>
          <div className="border border-[#141414]/10 p-2">
            <span className="block opacity-40">Errors</span>
            <span className="font-bold">{service.metrics.errorRate.toFixed(1)}%</span>
          </div>
          <div className="border border-[#141414]/10 p-2">
            <span className="block opacity-40">Target</span>
            <span className="font-bold">{service.targetCpuUtilization}%</span>
          </div>
        </div>
      )}

      {service.scaling && (
        <div className="border border-[#141414]/10 p-2 text-[9px] font-mono uppercase">
          <div className="flex justify-between">
            <span className="opacity-40">Desired</span>
            <span className="font-bold">{service.scaling.desiredReplicas}</span>
          </div>
          <div className="flex justify-between gap-2 mt-1">
            <span className="opacity-40">Scaler</span>
            <span className="font-bold text-right">{service.scaling.reason}</span>
          </div>
        </div>
      )}

      {service.dependencies.length > 0 && (
        <div className="flex gap-1 items-center overflow-x-auto pb-1 no-scrollbar">
           <span className="text-[8px] font-mono opacity-40 uppercase">Calls:</span>
           {service.dependencies.map(dep => (
             <span key={dep} className="text-[9px] bg-[#141414]/5 px-1 font-mono border border-[#141414]/10">
               {dep.replace('-service', '')}
             </span>
           ))}
        </div>
      )}

      {/* Pod Grid */}
      <div className="grid grid-cols-5 gap-2 min-h-[40px]">
        {service.pods.map(pod => (
          <PodIcon key={pod.id} pod={pod} />
        ))}
      </div>

      {/* Metrics Bar */}
      <div className="space-y-1">
        <div className="flex justify-between text-[9px] font-mono uppercase">
          <span>Avg CPU Load</span>
          <span className={cn(avgCpu > 70 ? "text-red-500 font-bold" : "text-green-600")}>
            {avgCpu.toFixed(1)}%
          </span>
        </div>
        <div className="w-full h-1 bg-[#141414]/10">
          <motion.div 
            className="h-full bg-[#141414]"
            initial={{ width: 0 }}
            animate={{ width: `${avgCpu}%` }}
          />
        </div>
      </div>
    </div>
  );
}
