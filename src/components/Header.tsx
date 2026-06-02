import React from 'react';
import { Video, Sparkles } from 'lucide-react';

interface HeaderProps {
  statusText?: string;
  hasVideo?: boolean;
}

export default function Header({ statusText = '就绪', hasVideo = false }: HeaderProps) {
  return (
    <header className="border-b border-zinc-900 bg-zinc-950/40 px-6 py-4 backdrop-blur-md flex items-center justify-between sticky top-0 z-40">
      <div className="flex items-center space-x-3.5">
        <div className="bg-zinc-900 border border-zinc-800 p-2.5 rounded-xl flex items-center justify-center shadow-md">
          <Video className="w-4.5 h-4.5 text-zinc-200" />
        </div>
        <div>
          <h1 className="text-sm font-bold text-zinc-50 tracking-wider flex items-center font-sans">
            SEEDANCE 视频人脸微重构工坊
            <span className="ml-2.5 px-2 py-0.5 text-[8.5px] font-mono tracking-widest uppercase text-emerald-400 bg-emerald-500/5 border border-emerald-500/15 rounded-full scale-95">
              PRO v2.0
            </span>
          </h1>
          <p className="text-[10px] text-zinc-500 hidden sm:block tracking-wide mt-0.5 font-sans">
            基于时空序列的高保真度人像面容替换与边缘羽化重构系统
          </p>
        </div>
      </div>

      <div className="flex items-center space-x-4">
        {hasVideo && (
          <div className="hidden md:flex items-center space-x-2 text-[10px] text-zinc-400 bg-zinc-900/60 border border-zinc-850 px-3 py-1.5 rounded-full">
            <span className="w-1.5 h-1.5 rounded-full bg-emerald-450 animate-pulse"></span>
            <span>时空流深度网络处理就绪</span>
          </div>
        )}
        <div className="text-[10.5px] font-mono text-zinc-300 py-1 px-3.5 rounded-lg bg-zinc-900/80 border border-zinc-850 flex items-center gap-2">
          <Sparkles className="w-3.5 h-3.5 text-emerald-450 fill-current" />
          <span>状态:</span>
          <span className="text-zinc-50 font-medium">{statusText}</span>
        </div>
      </div>
    </header>
  );
}
