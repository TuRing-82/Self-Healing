import { XAxis, YAxis, Tooltip, ResponsiveContainer, AreaChart, Area } from 'recharts';
import { Activity, ArrowUpRight, ArrowDownRight, Timer } from 'lucide-react';
import { useState, useEffect } from 'react';

const StatBox = ({ label, value, sub, icon: Icon, colorClass = "" }) => (
  <div className="border border-[#141414] p-4 bg-white">
    <div className="flex justify-between items-start mb-2">
      <span className="text-[10px] font-mono uppercase opacity-50 tracking-tighter">{label}</span>
      <Icon size={14} className="opacity-30" />
    </div>
    <div className={`text-2xl font-bold tracking-tighter font-mono ${colorClass}`}>{value}</div>
    <div className="text-[9px] font-mono uppercase opacity-40 mt-1">{sub}</div>
  </div>
);

export function MetricsDashboard({ metrics }) {
  const [history, setHistory] = useState([]);

  useEffect(() => {
    setHistory(prev => {
      const newEntry = {
        time: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' }),
        throughput: metrics.throughput,
        errorRate: metrics.errorRate,
      };
      return [...prev.slice(-19), newEntry];
    });
  }, [metrics.totalRequests, metrics.throughput, metrics.errorRate]);

  return (
    <div className="space-y-6">
      <div className="flex items-center gap-2 mb-2">
        <Activity size={18} />
        <h2 className="font-serif italic text-lg border-b border-[#141414] pr-12 pb-1">Real-time Telemetry</h2>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <StatBox 
          label="Throughput" 
          value={`${metrics.throughput} r/s`} 
          sub="Requests per second"
          icon={ArrowUpRight}
        />
        <StatBox 
          label="Error Rate" 
          value={`${metrics.errorRate.toFixed(1)}%`} 
          sub="Failed requests"
          icon={ArrowDownRight}
          colorClass={metrics.errorRate > 5 ? "text-red-500" : "text-green-600"}
        />
        <StatBox 
          label="Avg Latency" 
          value={`${metrics.avgResponseTime}ms`} 
          sub="Response delay"
          icon={Timer}
        />
         <StatBox 
          label="Total Load" 
          value={metrics.totalRequests.toLocaleString()} 
          sub="Cummulative Requests"
          icon={Activity}
        />
      </div>

      <div className="border border-[#141414] bg-white p-6 h-[250px]">
        <div className="flex justify-between items-center mb-6">
           <h4 className="text-[11px] font-mono uppercase font-bold tracking-widest">Network Throughput Profile</h4>
           <div className="flex gap-4 text-[9px] font-mono uppercase">
             <span className="flex items-center gap-1"><div className="w-2 h-2 bg-[#141414]" /> Throughput</span>
           </div>
        </div>
        <ResponsiveContainer width="100%" height="100%">
          <AreaChart data={history}>
            <defs>
              <linearGradient id="colorThru" x1="0" y1="0" x2="0" y2="1">
                <stop offset="5%" stopColor="#141414" stopOpacity={0.1}/>
                <stop offset="95%" stopColor="#141414" stopOpacity={0}/>
              </linearGradient>
            </defs>
            <XAxis 
              dataKey="time" 
              hide 
            />
            <YAxis 
              stroke="#141414" 
              fontSize={10} 
              tickLine={false} 
              axisLine={false}
              tickFormatter={(val) => `${val}`}
            />
            <Tooltip 
              contentStyle={{ background: '#141414', border: 'none', color: '#E4E3E0', fontSize: '10px', fontFamily: 'monospace' }}
              itemStyle={{ color: '#E4E3E0' }}
            />
            <Area 
              type="monotone" 
              dataKey="throughput" 
              stroke="#141414" 
              fillOpacity={1} 
              fill="url(#colorThru)" 
              strokeWidth={2}
            />
          </AreaChart>
        </ResponsiveContainer>
      </div>

      <div className="flex justify-between items-center bg-[#141414] text-[#E4E3E0] p-2 text-[10px] font-mono">
        <div className="flex items-center gap-2">
          <div className="w-2 h-2 rounded-full bg-green-500 animate-pulse" />
          <span>PROMETHEUS SCRAPER ACTIVE</span>
        </div>
        <a 
          href="/metrics" 
          target="_blank" 
          rel="noopener noreferrer"
          className="underline hover:text-yellow-400 transition-colors"
        >
          VIEW RAW METRICS
        </a>
      </div>
    </div>
  );
}
