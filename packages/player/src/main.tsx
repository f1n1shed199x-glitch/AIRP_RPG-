import React, { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import '../../../src/index.css';
import { bootStandaloneProject, BootstrappedProject } from './bootloader';
import { PlayerApp } from './components/PlayerApp';

const StandalonePlayerRoot: React.FC = () => {
  const [project, setProject] = useState<BootstrappedProject | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    void bootStandaloneProject()
      .then((proj) => {
        document.title = proj.publishConfig.gameTitle || proj.worldPack.name;
        setProject(proj);
      })
      .catch((err) => setError(String(err)));

    if (
      'serviceWorker' in navigator &&
      (window.location.protocol === 'https:' || window.location.hostname === 'localhost')
    ) {
      navigator.serviceWorker.register('./sw.js').catch(() => {
        // optional when opened from singlefile
      });
    }
  }, []);

  if (error) {
    return (
      <div className="flex h-screen items-center justify-center bg-slate-950 p-6 text-sm text-rose-400">
        无法加载游戏包：{error}
      </div>
    );
  }

  if (!project) {
    return (
      <div className="flex h-screen items-center justify-center bg-slate-950 text-sm text-slate-300">
        正在载入世界资产...
      </div>
    );
  }

  return (
    <div className="h-screen w-screen overflow-hidden bg-slate-950">
      <PlayerApp
        worldPack={project.worldPack}
        skinPack={project.skinPack}
        publishConfig={project.publishConfig}
      />
    </div>
  );
};

createRoot(document.getElementById('root')!).render(<StandalonePlayerRoot />);
