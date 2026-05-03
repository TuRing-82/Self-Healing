import { Terminal, Container } from 'lucide-react';

const ExportPanel = () => {
  const commands = [
    { label: 'Build All Images', cmd: 'docker-compose build' },
    { label: 'Start Stack', cmd: 'docker-compose up -d' },
    { label: 'Verify Pods', cmd: 'kubectl get pods -n micro-sim' },
    { label: 'View Metrics', cmd: 'open http://localhost:9090' }
  ];

  return (
    <section className="border-t-4 border-[#141414] bg-white p-6 space-y-6">
      <div className="flex items-center gap-3">
        <div className="bg-[#141414] text-white p-2">
          <Terminal size={20} />
        </div>
        <h2 className="text-xl font-bold tracking-tighter uppercase">Local Deployment Guide</h2>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
        <div className="space-y-4">
          <p className="text-sm opacity-70 leading-relaxed">
            I have generated real production artifacts. To run this exact simulator on your <strong>Docker Desktop</strong>, follow these steps:
          </p>
          
          <div className="space-y-2">
            {commands.map((item, idx) => (
              <div key={idx} className="group border border-[#141414] p-3 hover:bg-[#141414] hover:text-white transition-all cursor-pointer">
                <div className="flex justify-between items-center">
                  <span className="text-[10px] font-mono opacity-50 group-hover:opacity-100">{item.label}</span>
                  <button onClick={() => navigator.clipboard.writeText(item.cmd)} className="text-[9px] underline">COPY</button>
                </div>
                <code className="text-xs font-bold block mt-1">$ {item.cmd}</code>
              </div>
            ))}
          </div>
        </div>

        <div className="bg-[#141414]/5 border border-[#141414] p-4 space-y-4">
          <div className="flex items-center gap-2 mb-2">
            <Container size={16} className="text-blue-600" />
            <h3 className="text-xs font-bold uppercase">Infrastructure Map</h3>
          </div>
          
          <ul className="space-y-2 text-[11px] font-mono">
            <li className="flex justify-between">
              <span>ORCHESTRATOR</span>
              <span className="text-green-600">PORT 3000</span>
            </li>
            <li className="flex justify-between">
              <span>PROMETHEUS</span>
              <span className="text-blue-600">PORT 9090</span>
            </li>
            <li className="flex justify-between opacity-50">
              <span>API-GATEWAY</span>
              <span>PORT 3001</span>
            </li>
            <li className="flex justify-between opacity-50">
              <span>REPLICAS</span>
              <span>K8S MANAGED</span>
            </li>
          </ul>

          <div className="pt-4 border-t border-[#141414]/10">
            <div className="bg-yellow-400 p-2 text-[10px] font-bold">
              NOTE: Kuberenetes manifests are located in the `/kubernetes` folder. Apply them using `kubectl apply -f kubernetes/`
            </div>
          </div>
        </div>
      </div>
    </section>
  );
};

export default ExportPanel;
