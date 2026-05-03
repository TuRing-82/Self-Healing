import { useState } from 'react';
import { Skull, Droplets, Zap } from 'lucide-react';

export function ControlPanel({ state }) {
  const [target, setTarget] = useState('api-gateway');
  const [latencyMs, setLatencyMs] = useState(2000);
  const [spikeIntensity, setSpikeIntensity] = useState(100);
  const selectedService = state?.services?.[target];
  const latencyActive = Number(selectedService?.latency || 0) > 0;
  const spikeActive = Boolean(selectedService?.isSpiking);

  const sendFault = async (type, payload = {}) => {
    try {
      await fetch(`/api/fail/${type}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ serviceName: target, ...payload })
      });
    } catch (err) {
      console.error('Failed to trigger failure', err);
    }
  };

  const triggerCrash = () => sendFault('crash');
  const toggleLatency = () => sendFault('latency', {
    enabled: !latencyActive,
    latency: latencyMs,
  });
  const toggleSpike = () => sendFault('spike', {
    enabled: !spikeActive,
    intensity: spikeIntensity,
  });

  return (
    <section className="border border-[#141414] p-6 bg-white overflow-hidden relative">
      <div className="absolute top-0 right-0 bg-[#141414] text-[#E4E3E0] px-2 py-0.5 text-[8px] font-mono uppercase tracking-widest">
        Fault Injection Unit
      </div>
      
      <h3 className="font-serif italic text-lg mb-6 border-b border-[#141414] pb-1">Chaos Engineering</h3>

      <div className="space-y-6">
        <div>
          <label className="text-[10px] font-mono uppercase opacity-50 block mb-2">Target Microservice</label>
          <select 
            value={target}
            onChange={(e) => setTarget(e.target.value)}
            className="w-full border border-[#141414] bg-transparent font-mono text-xs p-2 outline-none"
          >
            <option value="api-gateway">API Gateway</option>
            <option value="user-service">User Service</option>
            <option value="order-service">Order Service</option>
            <option value="payment-service">Payment Service</option>
          </select>
        </div>

        <div className="grid grid-cols-1 gap-3">
          <button 
            onClick={triggerCrash}
            className="flex items-center justify-between p-3 border border-[#141414] hover:bg-red-500 hover:text-white transition-all text-xs font-mono group"
          >
            <div className="flex items-center gap-2">
              <Skull size={14} className="group-hover:animate-bounce" />
              <span>KILL RANDOM POD</span>
            </div>
            <span className="opacity-40 text-[9px]">CRASH</span>
          </button>

          <div className="border border-[#141414] p-3 space-y-3">
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2 text-xs font-mono">
                <Droplets size={14} />
                <span>LATENCY</span>
              </div>
              <button
                onClick={toggleLatency}
                className={`w-12 h-6 border border-[#141414] p-0.5 transition-colors ${latencyActive ? 'bg-blue-500' : 'bg-white'}`}
                aria-pressed={latencyActive}
                title="Toggle latency injection"
              >
                <span className={`block w-4 h-4 bg-[#141414] transition-transform ${latencyActive ? 'translate-x-6' : 'translate-x-0'}`} />
              </button>
            </div>
            <div className="space-y-2">
              <div className="flex justify-between text-[9px] font-mono uppercase opacity-60">
                <span>Delay</span>
                <span>{latencyMs}ms</span>
              </div>
              <input
                type="range"
                min="250"
                max="5000"
                step="250"
                value={latencyMs}
                onChange={(e) => setLatencyMs(Number(e.target.value))}
                className="w-full accent-blue-500"
              />
            </div>
          </div>

          <div className="border border-[#141414] p-3 space-y-3">
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2 text-xs font-mono">
                <Zap size={14} />
                <span>TRAFFIC SPIKE</span>
              </div>
              <button
                onClick={toggleSpike}
                className={`w-12 h-6 border border-[#141414] p-0.5 transition-colors ${spikeActive ? 'bg-[#141414]' : 'bg-white'}`}
                aria-pressed={spikeActive}
                title="Toggle traffic spike"
              >
                <span className={`block w-4 h-4 transition-transform ${spikeActive ? 'translate-x-6 bg-[#E4E3E0]' : 'translate-x-0 bg-[#141414]'}`} />
              </button>
            </div>
            <div className="space-y-2">
              <div className="flex justify-between text-[9px] font-mono uppercase opacity-60">
                <span>Intensity</span>
                <span>{spikeIntensity}%</span>
              </div>
              <input
                type="range"
                min="10"
                max="100"
                step="10"
                value={spikeIntensity}
                onChange={(e) => setSpikeIntensity(Number(e.target.value))}
                className="w-full accent-[#141414]"
              />
            </div>
          </div>

          <div className="pt-4 mt-2 border-t border-[#141414]/10">
            <h4 className="text-[10px] font-mono uppercase opacity-50 mb-3">Resilience Config</h4>
            <div className="flex items-center justify-between border border-[#141414] p-3">
              <span className="text-[11px] font-mono">CIRCUIT BREAKER</span>
              <button 
                onClick={async () => {
                   await fetch('/api/circuit/toggle', {
                     method: 'POST',
                     headers: { 'Content-Type': 'application/json' },
                     body: JSON.stringify({ serviceName: target, autoEnabled: true }) 
                   });
                }}
                className="text-[9px] bg-green-500 text-white px-2 py-0.5 font-mono uppercase"
              >
                AUTO-ON
              </button>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
