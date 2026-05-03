import { useState, useEffect } from 'react';
import { ServiceNode } from './components/ServiceNode';
import { ControlPanel } from './components/ControlPanel';
import { ArtifactsPanel } from './components/ArtifactsPanel';
import { ImpactComparisonPanel } from './components/ImpactComparisonPanel';
import { MetricsDashboard } from './components/MetricsDashboard';
import ExportPanel from './components/ExportPanel';
import { Activity, ShieldCheck, Zap } from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';

export default function App() {
  const [state, setState] = useState(null);
  const [view, setView] = useState('dashboard');

  useEffect(() => {
    const fetchData = async () => {
      try {
        const res = await fetch('/api/state');
        if (!res.ok) {
          throw new Error(`Server returned status ${res.status}: ${res.statusText}`);
        }
        const contentType = res.headers.get("content-type");
        if (!contentType || !contentType.includes("application/json")) {
           const text = await res.text();
           throw new Error(`Expected JSON but got ${contentType}. Content start: ${text.slice(0, 100)}`);
        }
        const data = await res.json();
        setState(data);
      } catch (err) {
        console.error('Failed to fetch simulator state:', err.message);
      }
    };

    fetchData();
    const interval = setInterval(fetchData, 1000);
    return () => clearInterval(interval);
  }, []);

  if (!state) {
    return (
      <div className="min-h-screen bg-[#E4E3E0] flex items-center justify-center font-mono italic">
        Loading Simulator Control Plane...
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#E4E3E0] text-[#141414] font-sans selection:bg-[#141414] selection:text-[#E4E3E0]">
      {/* Header */}
      <header className="border-b border-[#141414] p-6 flex justify-between items-center bg-white/50 backdrop-blur-sm sticky top-0 z-50">
        <div>
          <h1 className="text-2xl font-bold tracking-tighter flex items-center gap-2">
            <Zap className="fill-[#141414]" /> KUBEPULSE
          </h1>
          <p className="text-[10px] font-mono uppercase tracking-[0.2em] opacity-60">System Resilience & Auto-scaling Sandbox</p>
        </div>
        
        <div className="flex gap-4">
          <button 
            onClick={() => setView('dashboard')}
            className={`px-4 py-2 border border-[#141414] text-xs font-mono transition-colors uppercase tracking-wider ${view === 'dashboard' ? 'bg-[#141414] text-[#E4E3E0]' : 'hover:bg-[#141414]/5'}`}
          >
            Mission Control
          </button>
          <button 
            onClick={() => setView('artifacts')}
            className={`px-4 py-2 border border-[#141414] text-xs font-mono transition-colors uppercase tracking-wider ${view === 'artifacts' ? 'bg-[#141414] text-[#E4E3E0]' : 'hover:bg-[#141414]/5'}`}
          >
            K8s Artifacts
          </button>
        </div>
      </header>

      <main className="p-8 max-w-7xl mx-auto space-y-12">
        <AnimatePresence mode="wait">
          {view === 'dashboard' ? (
            <motion.div 
              key="dashboard"
              initial={{ opacity: 0, y: 20 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -20 }}
              className="space-y-8"
            >
              <div className="grid grid-cols-1 gap-8 lg:grid-cols-12">
                {/* Left Column: Simulation Visuals */}
                <div className="space-y-8 lg:col-span-8">
                  <section>
                    <div className="mb-6 flex items-center gap-2">
                      <Activity size={18} />
                      <h2 className="font-serif italic text-lg border-b border-[#141414] pr-12 pb-1">Cluster Visualization</h2>
                    </div>
                    
                    <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                      {Object.values(state.services).map((service) => (
                        <ServiceNode key={service.name} service={service} />
                      ))}
                    </div>
                  </section>

                  <MetricsDashboard metrics={state.metrics} />
                </div>

                {/* Right Column: Controls */}
                <div className="h-fit space-y-8 lg:sticky lg:top-28 lg:col-span-4">
                  <ControlPanel state={state} />
                  
                  <section className="border border-[#141414] p-4 bg-white/40">
                    <h3 className="text-[11px] font-mono uppercase opacity-50 mb-3 border-b border-[#141414]/10 pb-1">System Health</h3>
                    <div className="space-y-4">
                      <div className="flex justify-between items-center">
                        <span className="text-sm font-medium">Auto-Healing</span>
                        <div className="flex items-center gap-1 text-green-600 font-mono text-xs">
                          <ShieldCheck size={14} /> ACTIVE
                        </div>
                      </div>
                      <div className="flex justify-between items-center">
                        <span className="text-sm font-medium">HPA (Horizontal Pod Autoscaler)</span>
                        <div className="flex items-center gap-1 text-green-600 font-mono text-xs">
                           <ShieldCheck size={14} /> ACTIVE
                        </div>
                      </div>
                      <div className="pt-4 border-t border-[#141414]/10">
                         <p className="text-[10px] font-mono leading-relaxed opacity-70 italic text-justify">
                          THIS SYSTEM MONITORS CPU AT 70% THRESHOLD AND RECOVERS CRASHED PODS WITHIN 5 SECONDS.
                         </p>
                      </div>
                    </div>
                  </section>
                </div>
              </div>

              <ImpactComparisonPanel state={state} />
            </motion.div>
          ) : (
            <motion.div 
              key="artifacts"
              initial={{ opacity: 0, y: 20 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -20 }}
              className="space-y-12"
            >
              <ArtifactsPanel />
              <ExportPanel />
            </motion.div>
          )}
        </AnimatePresence>
      </main>

      {/* Footer */}
      <footer className="mt-20 border-t border-[#141414] p-8 text-center bg-white/20">
         <p className="font-mono text-[10px] uppercase tracking-widest opacity-40">
           &copy; 2026 KubePulse - Simulation Engine v4.2.0
         </p>
      </footer>
    </div>
  );
}
