import React, { useState, useCallback, useRef, useEffect } from 'react';
import Header from './components/Header';
import AIGCForm from './components/AIGCForm';
import FaceCanvas from './components/FaceCanvas';
import { KeyframeAnchor, SwapConfig, FaceAsset, VideoData, AIModelType, AspectRatioType, ResolutionType } from './types';
import {
  Sparkles,
  ShieldCheck,
  Play,
  Film,
  Info,
  Trash2,
  Clock,
  Download,
  Tv,
  Eye,
  History,
  CheckCircle,
  Loader2,
  ExternalLink,
  ChevronRight,
  UserCheck,
  Video,
  Activity,
  AlertCircle,
  Wand2,
  RefreshCw
} from 'lucide-react';

interface HistoryItem {
  id: string;
  videoUrl: string;
  videoName: string;
  faceUrl: string;
  prompt: string;
  model: AIModelType;
  scaleRatio: AspectRatioType;
  resolution: ResolutionType;
  timestamp: string;
}

export default function App() {
  // Master User Parameters
  const [videoData, setVideoData] = useState<VideoData | null>(null);
  const [faceAsset, setFaceAsset] = useState<FaceAsset | null>(null);
  const [prompt, setPrompt] = useState<string>('');
  
  const [model, setModel] = useState<AIModelType>('seedance2');
  const [aspectRatio, setAspectRatio] = useState<AspectRatioType>('16:9');
  const [resolution, setResolution] = useState<ResolutionType>('1080p');

  // Timeline / Interaction States
  const [currentTime, setCurrentTime] = useState<number>(0);
  const [isPlaying, setIsPlaying] = useState<boolean>(false);
  const [anchors, setAnchors] = useState<KeyframeAnchor[]>([]);
  const [isGenerating, setIsGenerating] = useState<boolean>(false);

  // Core render & export state maps
  const [config, setConfig] = useState<SwapConfig>({
    feather: 14,
    colorWeight: 45,
    brightness: 1,
    contrast: -2,
    saturation: 4,
    faceExtend: 10,
    blendMode: 'soft-light',
    smoothingKernel: true,
    model: 'seedance2',
    scaleRatio: '16:9',
    resolution: '1080p',
  });

  // Export process control
  const [isExporting, setIsExporting] = useState<boolean>(false);
  const [exportProgress, setExportProgress] = useState<number>(0);
  const [renderedFrames, setRenderedFrames] = useState<number>(0);
  const [totalFrames, setTotalFrames] = useState<number>(0);
  const [exportedUrl, setExportedUrl] = useState<string | null>(null);

  // History entries state persisted via localStorage
  const [historyList, setHistoryList] = useState<HistoryItem[]>(() => {
    try {
      const saved = localStorage.getItem('aigc_swap_history');
      return saved ? JSON.parse(saved) : [];
    } catch (e) {
      return [];
    }
  });

  // Selected result in preview panel (can be latest generated, or clicked history item)
  const [activeResultVideo, setActiveResultVideo] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<'result' | 'original'>('result');

  // Active task details returned from middle platform node proxy
  const [activeTaskInfo, setActiveTaskInfo] = useState<{
    task_id?: string;
    message?: string;
  } | null>(null);

  const [pollingStatus, setPollingStatus] = useState<'idle' | 'processing' | 'completed' | 'failed'>('idle');
  const [pollingMessage, setPollingMessage] = useState<string>('');
  const [pollingProgress, setPollingProgress] = useState<number>(0);

  // Error details for displaying platform errors with fix option
  const [errorInfo, setErrorInfo] = useState<{
    message: string;
    canFix: boolean;
    videoUrl?: string;
    rawMessage?: string;
    errCode?: string;
  } | null>(null);

  // State for video fix-in-progress
  const [isFixingVideo, setIsFixingVideo] = useState(false);

  // Store the actual canvas-offline rendering handle hook passed from FaceCanvas child
  const runExportCompileRef = useRef<((onFrame: (f: number) => void, onComplete: (url: string) => void) => void) | null>(null);

  // Progress simulation timer
  const progressTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);

  const startProgressSimulation = (stages: { time: number; progress: number; message: string }[]) => {
    stopProgressSimulation();
    const startTime = Date.now();
    let stageIdx = 0;
    progressTimerRef.current = setInterval(() => {
      const elapsed = (Date.now() - startTime) / 1000;
      while (stageIdx < stages.length - 1 && elapsed >= stages[stageIdx + 1].time) {
        stageIdx++;
      }
      setPollingProgress(stages[stageIdx].progress);
      setPollingMessage(stages[stageIdx].message);
    }, 3000);
  };

  const stopProgressSimulation = () => {
    if (progressTimerRef.current) {
      clearInterval(progressTimerRef.current);
      progressTimerRef.current = null;
    }
  };

  // Update backend core configuration adjustments based on Model, AspectRatio, and Resolution selections
  useEffect(() => {
    const isSeedance = model === 'seedance2';
    setConfig((prev) => ({
      ...prev,
      model,
      scaleRatio: aspectRatio,
      resolution,
      // Dynamic rendering tunings under the hood based on selection model
      feather: isSeedance ? 18 : 13,
      colorWeight: isSeedance ? 55 : 42,
      brightness: isSeedance ? 2 : 0,
      contrast: isSeedance ? -3 : -1,
      faceExtend: isSeedance ? 14 : 9,
      blendMode: isSeedance ? 'overlay' : 'soft-light',
    }));
  }, [model, aspectRatio, resolution]);

  // Handle Video file loaded
  const handleVideoLoaded = (video: VideoData | null) => {
    setVideoData(video);
    setCurrentTime(0);
    setIsPlaying(false);
    
    if (video) {
      // Automatically generate a natural fluid tracking baseline trajectory for the video duration
      const duration = video.duration;
      setAnchors([
        {
          id: 'auto-start',
          time: 0,
          x: 49,
          y: 38,
          scaleX: 1.1,
          scaleY: 1.1,
          rotation: -4,
          opacity: 1.0,
        },
        {
          id: 'auto-mid',
          time: duration * 0.5,
          x: 52,
          y: 41,
          scaleX: 1.05,
          scaleY: 1.05,
          rotation: 0,
          opacity: 1.0,
        },
        {
          id: 'auto-end',
          time: duration,
          x: 50,
          y: 39,
          scaleX: 1.12,
          scaleY: 1.12,
          rotation: 3,
          opacity: 1.0,
        },
      ]);
      // Pivot active tab to original to view the new uploads immediately
      setActiveTab('original');
    } else {
      setAnchors([]);
      setFaceAsset(null);
      setActiveResultVideo(null);
    }
  };

  // Helper status bar message getter
  const getStatusText = () => {
    if (isExporting) return '生成中... 正在进行多维边缘羽化混合';
    if (isGenerating) return 'AI 正在自动构想并生成人物图像特写...';
    if (videoData) {
      if (!faceAsset) return '等候选择或生成人物图';
      return '就绪 · 随时可以开始智能换脸生成';
    }
    return '等候原视频素材上传';
  };

  const handleUpdateAnchor = useCallback((updated: KeyframeAnchor) => {
    setAnchors((prev) => {
      const idx = prev.findIndex((a) => a.id === updated.id);
      if (idx > -1) {
        const copy = [...prev];
        copy[idx] = updated;
        return copy;
      } else {
        return [...prev, updated].sort((a, b) => a.time - b.time);
      }
    });
  }, []);

  const handleStartExportHook = useCallback((exportFn: typeof runExportCompileRef.current) => {
    runExportCompileRef.current = exportFn;
  }, []);

  // Deletion logic for historic records
  const handleDeleteHistory = (id: string, e: React.MouseEvent) => {
    e.stopPropagation();
    const confirmed = window.confirm('确认删除此条换脸生成记录吗？');
    if (!confirmed) return;

    setHistoryList((prev) => {
      const next = prev.filter((item) => item.id !== id);
      try {
        localStorage.setItem('aigc_swap_history', JSON.stringify(next));
      } catch (err) {
        console.warn(err);
      }
      return next;
    });

    // Check if we are deleting the active result video, fallback gracefully
    const targetItem = historyList.find((item) => item.id === id);
    if (targetItem && activeResultVideo === targetItem.videoUrl) {
      setActiveResultVideo(null);
      setActiveTab('original');
    }
  };

  // Fix video frame count mismatch and retry generation
  const handleFixVideoAndRetry = async () => {
    if (!errorInfo?.videoUrl) return;

    setIsFixingVideo(true);
    setPollingMessage('视频格式转换中...');
    setPollingProgress(10);
    setErrorInfo(null);

    try {
      const fixRes = await fetch('/api/fix-video', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ video_url: errorInfo.videoUrl }),
      });

      if (!fixRes.ok) {
        const fixErr = await fixRes.json().catch(() => ({}));
        throw new Error(fixErr.error || '视频转换失败');
      }

      const fixData = await fixRes.json();
      if (!fixData.fixed_url) {
        throw new Error('转换后未返回有效 URL');
      }

      console.log('Video fixed, new URL:', fixData.fixed_url);
      setPollingMessage('转换完成，重新提交中...');
      setPollingProgress(50);
      setIsFixingVideo(false);

      // Retry with the fixed URL directly (bypass state update timing)
      await new Promise(resolve => setTimeout(resolve, 500));
      triggerMasterGenerate(fixData.fixed_url);
    } catch (fixErr: any) {
      console.error('Video fix failed:', fixErr);
      setPollingStatus('failed');
      setPollingMessage(`视频转换失败: ${fixErr.message}`);
      setIsFixingVideo(false);
    }
  };

  // Master Generation sequence triggering
  // overrideVideoUrl: if provided, use this URL instead of videoData.file/url (used after video fix)
  const triggerMasterGenerate = async (overrideVideoUrl?: string) => {
    if (!videoData) return;

    setIsPlaying(false);
    setIsGenerating(true);
    setErrorInfo(null);
    setPollingStatus('processing');
    setPollingProgress(5);
    setPollingMessage('AI 正在准备解算人脸对齐...');

    let activeFace = faceAsset;

    // A. Automatic Portrait Synthesis via Nano Banana API if no photo has been uploaded but a text prompt is supplied
    if (!activeFace) {
      const activePrompt = prompt.trim() || '一幅高清专业的影视人物质感面部特写照';
      startProgressSimulation([
        { time: 0, progress: 5, message: '生成肖像中...' },
        { time: 5, progress: 30, message: 'AI 构想人物肖像中...' },
        { time: 10, progress: 60, message: '即将完成...' },
      ]);
      try {
        const response = await fetch('/api/generate-face', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ prompt: activePrompt }),
        });

        if (response.ok) {
          const data = await response.json();
          if (data.imageUrl) {
            const generated: FaceAsset = {
              imageUrl: data.imageUrl,
              type: 'prompt',
              prompt: activePrompt,
            };
            setFaceAsset(generated);
            activeFace = generated;
          }
        }
      } catch (e) {
        console.warn('Face generation error:', e);
      }
      stopProgressSimulation();
    }

    // B. If still no portrait, report error — no fallback to placeholder
    if (!activeFace) {
      setPollingStatus('failed');
      setPollingMessage('人脸生成失败：无法获取有效的人物肖像图片，请检查 Gemini API Key 配置或重新尝试。');
      setIsGenerating(false);
      return;
    }

    // Small delay to ensure face load settles nicely in Canvas memory
    await new Promise((resolve) => setTimeout(resolve, 1000));
    setActiveTaskInfo(null); // Reset task state

    let targetTaskId: string | null = null;

    // Dispatch request to our middle proxy endpoint
    try {
      const formData = new FormData();
      formData.append('resolution', resolution);
      formData.append('duration', Math.ceil(videoData.duration).toString());
      formData.append('aspectRatio', aspectRatio);

      // 1. Appending the reference video file (video_file) or URL
      if (overrideVideoUrl) {
        // Use override URL (e.g. after video fix)
        formData.append('video_url', overrideVideoUrl);
      } else if (videoData.file) {
        formData.append('video_file', videoData.file);
      } else if (videoData.url) {
        formData.append('video_url', videoData.url);
      }

      // 2. Appending the target model-face info (face_file or face_url)
      if (activeFace) {
        if (activeFace.imageUrl.startsWith('data:image/')) {
          try {
            const base64Res = await fetch(activeFace.imageUrl);
            const blob = await base64Res.blob();
            formData.append('face_file', blob, 'target_face.jpg');
          } catch (blobErr) {
            console.warn("Base64 fetch conversion fallback to raw URL string:", blobErr);
            formData.append('face_url', activeFace.imageUrl);
          }
        } else {
          formData.append('face_url', activeFace.imageUrl);
        }
      }

      startProgressSimulation([
        { time: 0, progress: 5, message: '上传素材中...' },
        { time: 30, progress: 25, message: '分析视频与人脸特征...' },
        { time: 90, progress: 50, message: '人脸融合渲染中...' },
        { time: 150, progress: 70, message: '画面合成中...' },
        { time: 210, progress: 90, message: '等待返回结果...' },
      ]);
      const apiResponse = await fetch('/api/generate-video', {
        method: 'POST',
        body: formData
      });

      stopProgressSimulation();
      if (apiResponse.ok) {
        const taskData = await apiResponse.json();
        setActiveTaskInfo(taskData);
        targetTaskId = taskData.task_id || null;
        console.log("Middle Platform task registered successfully:", taskData);

        // Synchronous API: check if result is already available (has video_url = success)
        if (taskData.video_url) {
          setPollingStatus('completed');
          setPollingProgress(100);
          setPollingMessage('AI 换脸融合完成，高规格时空视频已渲染就绪！');
          setIsGenerating(false);
          setActiveResultVideo(taskData.video_url);
          setActiveTab('result');

          // Save to history
          const newItem: HistoryItem = {
            id: 'run-' + Date.now().toString(36),
            videoUrl: taskData.video_url,
            videoName: videoData.name,
            faceUrl: activeFace?.imageUrl || '',
            prompt: prompt.trim() || '高保真 Seedance 智能算力换脸',
            model: 'seedance2',
            scaleRatio: aspectRatio,
            resolution: resolution,
            timestamp: new Date().toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit', second: '2-digit' })
          };
          setHistoryList((prev) => {
            const next = [newItem, ...prev];
            try { localStorage.setItem('aigc_swap_history', JSON.stringify(next)); } catch (err) { console.warn(err); }
            return next;
          });
          return; // Done, no polling needed
        }

        // Check for platform error: only trigger on explicit error indicators
        const hasExplicitError = taskData.status === "failed" || taskData.error_message;
        if (hasExplicitError) {
          const rawMsg = taskData.error_message || taskData.message || '';
          const errCode = taskData.error_code || '';
          const errParam = taskData.error_param || '';

          // Map to user-friendly message
          let friendlyMsg = rawMsg;
          let canFix = false;

          if (/truncated|corrupted|container.*format|Invalid media input|frame.*count|帧/i.test(rawMsg)) {
            friendlyMsg = '视频格式异常（帧数不匹配/文件损坏/容器格式不支持），需要重新编码修复';
            canFix = true;
          } else if (/real.*person|真人|face.*detect|人物.*检测/i.test(rawMsg)) {
            friendlyMsg = '平台检测到真人面部，请更换参考图片或调整提示词';
          } else if (/sensitive|敏感|NSFW|nsfw|unsafe/i.test(rawMsg)) {
            friendlyMsg = '内容被判定为敏感信息，请更换素材或调整提示词';
          } else if (/resource.*not.*found|404/i.test(rawMsg)) {
            friendlyMsg = '文件链接无法访问，请检查网络或重新上传';
            canFix = true;
          } else if (/timeout|超时/i.test(rawMsg)) {
            friendlyMsg = '平台处理超时，请稍后重试';
          } else if (/InvalidParameter/i.test(rawMsg)) {
            friendlyMsg = '请求参数无效，请检查输入素材';
            canFix = /video|media|image|视频|图片/i.test(rawMsg);
          } else if (rawMsg) {
            friendlyMsg = rawMsg;
          } else {
            friendlyMsg = '平台返回未知错误';
          }

          setPollingStatus('failed');
          setPollingMessage(friendlyMsg);
          setErrorInfo({
            message: friendlyMsg,
            canFix,
            videoUrl: taskData.uploaded_urls?.targetVideoUrl,
            rawMessage: rawMsg,
            errCode
          });
          setIsGenerating(false);
          return;
        }
      } else {
        const errData = await apiResponse.json().catch(() => ({}));
        console.warn("Proxy registration returned status:", apiResponse.status, errData);
        setPollingStatus('failed');
        setPollingMessage(`Network Error: ${errData.message || '物理连接目标中继服务器失败'}`);
        setIsGenerating(false);
        return; // Terminate execution, do not fallback to simulation sandbox
      }
    } catch (apiErr: any) {
      stopProgressSimulation();
      console.warn("Could not dispatch registration call to matching proxy middleware:", apiErr);
      setPollingStatus('failed');
      setPollingMessage(`Network Error: ${apiErr.message || '物理中继连接通道断开'}`);
      setIsGenerating(false);
      return; // Terminate execution, do not fallback to simulation sandbox
    }

    // Since sandbox automatic fallback has been disabled, targetTaskId is required
    if (!targetTaskId) {
      setPollingStatus('failed');
      setPollingMessage('Network Error: 无法获取有效的远程任务标识 (Task ID缺失)');
      setIsGenerating(false);
      return;
    }

    // No local sandbox compilation — all rendering goes through the real cloud backend
    setIsExporting(false);

    // Start polling the backend task status endpoint
    const startPolling = () => {
      let consecutiveErrors = 0;
      const intervalId = setInterval(async () => {
        try {
          const res = await fetch(`/api/task-status?task_id=${encodeURIComponent(targetTaskId || '')}`);
          if (!res.ok) {
            throw new Error(`Endpoint status ${res.status}`);
          }
          const checkData = await res.json();
          console.log("Polling state tick:", checkData);
          consecutiveErrors = 0;

          if (checkData.status === "completed") {
            clearInterval(intervalId);

            const videoUrlToUse = checkData.video_url;
            if (!videoUrlToUse) {
              setPollingStatus('failed');
              setPollingMessage('服务端任务已完成但未返回有效视频 URL');
              setIsGenerating(false);
              return;
            }

            setPollingStatus('completed');
            setPollingProgress(100);
            setPollingMessage('AI 换脸融合完成，高规格时空视频已渲染就绪！');
            setIsGenerating(false);

            // Append to history records state & storage persistence
            const newItem: HistoryItem = {
              id: 'run-' + Date.now().toString(36),
              videoUrl: videoUrlToUse,
              videoName: videoData.name,
              faceUrl: activeFace?.imageUrl || '',
              prompt: prompt.trim() || '高保真 Seedance 智能算力换脸',
              model: 'seedance2',
              scaleRatio: aspectRatio,
              resolution: resolution,
              timestamp: new Date().toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit', second: '2-digit' })
            };

            setHistoryList((prev) => {
              const next = [newItem, ...prev];
              try {
                localStorage.setItem('aigc_swap_history', JSON.stringify(next));
              } catch (err) {
                console.warn(err);
              }
              return next;
            });

            // Play newest result immediately on right side preview panel
            setActiveResultVideo(videoUrlToUse);
            setActiveTab('result');

          } else if (checkData.status === "failed") {
            clearInterval(intervalId);
            setPollingStatus('failed');
            setPollingMessage('神经网络对齐重构失败。请重新确认人脸无遮挡及背景正常。');
            setIsGenerating(false);
          } else {
            // Processing status
            setPollingProgress(checkData.progress || Math.min(95, (checkData.raw_data ? 50 : 20)));
            setPollingMessage(checkData.message || '模型智能深度融合计算中...');
          }
        } catch (pollErr: any) {
          console.warn("Polling error encountered, checking limits:", pollErr);
          clearInterval(intervalId);
          setPollingStatus('failed');
          setPollingMessage(`Network Error: 无法同步最新状态 (${pollErr.message || '与中间平台物理连接断开'})`);
          setIsGenerating(false);
        }
      }, 3000);
    };

    startPolling();
  };

  // Quick Demo Preset Load
  const loadQuickDemoPreset = () => {
    setFaceAsset({
      imageUrl: 'https://images.unsplash.com/photo-1534528741775-53994a69daeb?auto=format&fit=crop&q=80&w=512&h=512',
      type: 'upload',
    });
    setPrompt('高级干练材质职业高能职业高管女性，气场非凡');
    setModel('seedance2');
    setAspectRatio('16:9');
    setResolution('1080p');
  };

  // Action status message based on compile progress percentage
  const getProgressStatusMessage = () => {
    if (exportProgress < 20) return '正在解码视频流，建立眼部及轮廓拓扑关键帧对齐...';
    if (exportProgress < 50) return '正在进行可灵 AI 深度神经网络融合，注入高光面容特征...';
    if (exportProgress < 80) return '正在应用高斯边缘多级平滑羽化，自动滤过突兀边缘，重塑肤色...';
    return '正在补偿环境光源光追融合、补偿多通道白平衡曝光，正在打包视频压缩流...';
  };

  return (
    <div className="min-h-screen bg-neutral-950 text-neutral-50 flex flex-col selection:bg-teal-500/30 selection:text-teal-200 antialiased">
      <Header statusText={getStatusText()} hasVideo={!!videoData} />

      <main className="flex-1 max-w-7xl w-full mx-auto p-4 md:p-6 grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        
        {/* Left Parameter Panel: Layout housing all user setup configurations */}
        <section className="col-span-1 lg:col-span-5 space-y-6">
          <div className="bg-neutral-900/60 border border-neutral-850 p-5 rounded-2xl shadow-xl backdrop-blur-md relative">
            
            {/* Minimalist Quick Preset triggers */}
            {!videoData && (
              <div className="absolute right-4 top-4 z-10">
                <button
                  onClick={loadQuickDemoPreset}
                  className="bg-indigo-950/80 hover:bg-indigo-900/80 border border-indigo-700/40 text-[10px] text-indigo-300 font-bold px-2.5 py-1 rounded-full transition flex items-center gap-1 shadow"
                >
                  <Sparkles className="w-3 h-3 text-indigo-400" />
                  加载快捷人像示例 (Demo)
                </button>
              </div>
            )}

            <div className="space-y-1 pb-4 border-b border-neutral-800">
              <h2 className="text-sm font-extrabold text-neutral-100 flex items-center gap-2">
                <span className="w-2.5 h-2.5 rounded bg-teal-500 animate-pulse"></span>
                AIGC 智能换脸参数配置 (Setup)
              </h2>
              <p className="text-[10px] text-neutral-500">
                按提示配置视频、人像素材以及描述提示词，一键导出平滑羽化边缘视频。
              </p>
            </div>

            <div className="pt-4">
              <AIGCForm
                selectedVideo={videoData}
                onVideoLoaded={handleVideoLoaded}
                selectedFace={faceAsset}
                onFaceSelected={setFaceAsset}
                prompt={prompt}
                onPromptChange={setPrompt}
                model={model}
                onModelChange={setModel}
                aspectRatio={aspectRatio}
                onAspectRatioChange={setAspectRatio}
                resolution={resolution}
                onResolutionChange={setResolution}
                isGenerating={isGenerating || isExporting}
                onGenerateClick={triggerMasterGenerate}
              />
            </div>
          </div>
        </section>

        {/* Right Output Section: Holds compiled videos, live progress loading, and logs */}
        <section className="col-span-1 lg:col-span-7 space-y-6">
          
          {/* Generation Loading State or Error Display */}
          {(isGenerating || isFixingVideo || errorInfo) ? (
            <div className="bg-zinc-950 border border-zinc-900 p-8 md:p-10 rounded-2xl relative overflow-hidden flex flex-col items-center justify-center min-h-[400px] text-center space-y-7 shadow-2xl">
              
              {/* Subtle aesthetic backdrop light */}
              <div className="absolute inset-0 bg-[radial-gradient(circle_at_center,rgba(255,255,255,0.015)_0%,transparent_70%)] pointer-events-none" />
              
              <div className="relative flex items-center justify-center">
                {/* Master spinning ring */}
                <div className="w-20 h-20 rounded-full border border-zinc-800/80 flex items-center justify-center animate-spin" style={{ animationDuration: '6s' }}>
                  <div className="absolute -top-1 w-2.5 h-2.5 rounded-full bg-zinc-200 shadow-lg shadow-white/50" />
                </div>
                {faceAsset ? (
                  <img
                    src={faceAsset.imageUrl}
                    className="absolute w-12 h-12 object-cover rounded-full border border-zinc-750 shadow-md grayscale-[10%]"
                    alt="Active face target"
                    referrerPolicy="no-referrer"
                  />
                ) : (
                  <Loader2 className="absolute w-6 h-6 text-zinc-400 animate-spin" />
                )}
              </div>

              <div className="space-y-2.5 max-w-sm relative z-10 w-full">
                <h3 className="text-xs font-bold text-zinc-100 tracking-widest font-mono uppercase flex items-center justify-center gap-2">
                  <Activity className="w-3.5 h-3.5 animate-pulse text-zinc-400" />
                  <span>Seedance 神经渲染解算中</span>
                </h3>
                <p className="text-xs text-zinc-400 font-medium leading-relaxed max-w-[320px] mx-auto">
                  {pollingMessage || '算力中继正在连接并注册任务...'}
                </p>
                {isExporting && (
                  <div className="text-[10px] font-mono text-zinc-505 tracking-tight">
                    仿真渲染进度: <span className="text-zinc-400 font-semibold">{exportProgress}%</span> · 当前缓存帧: <span className="text-zinc-400 font-semibold">{renderedFrames} / {totalFrames} 帧</span>
                  </div>
                )}
              </div>

              {/* High precision Progress Line Bar */}
              <div className="w-full max-w-sm space-y-1.5 pt-1.5">
                <div className="w-full bg-zinc-900/50 h-1.5 rounded-full overflow-hidden border border-zinc-850 p-[1px]">
                  <div 
                    className="bg-white h-full rounded-full transition-all duration-350"
                    style={{ width: `${isExporting ? Math.max(pollingProgress, exportProgress) : pollingProgress}%` }}
                  />
                </div>
                <div className="flex justify-between items-center text-[9px] font-mono text-zinc-500 leading-none">
                  <span className="text-zinc-500 lowercase tracking-wider">task polling state</span>
                  <span className="text-zinc-250 font-semibold tracking-wide">
                    {isExporting ? Math.max(pollingProgress, exportProgress) : pollingProgress}%
                  </span>
                </div>
              </div>

              {/* Task details display */}
              {activeTaskInfo && !errorInfo && (
                <div className="w-full max-w-sm bg-zinc-950/40 border border-zinc-900 p-3.5 rounded-xl text-[10px] font-mono text-left space-y-2 z-10 animate-fade-in">
                  <div className="flex items-center justify-between border-b border-zinc-900 pb-2">
                    <span className="text-zinc-550 uppercase text-[9px] tracking-wider font-semibold">Seedance 算力网关诊断</span>
                    <span className="font-bold px-2 py-0.5 rounded text-[8px] uppercase tracking-widest leading-none border text-emerald-400 bg-emerald-500/5 border-emerald-500/10">
                      INTEGRATION_SUCCESS
                    </span>
                  </div>
                  <div className="flex justify-between text-zinc-400">
                    <span className="text-zinc-500">网关任务 (Task ID):</span>
                    <span className="text-zinc-300 font-mono font-medium">{activeTaskInfo.task_id || 'REGISTERING...'}</span>
                  </div>
                </div>
              )}

              {/* Error display with fix option */}
              {errorInfo && (
                <div className="w-full max-w-sm bg-red-950/20 border border-red-900/30 p-4 rounded-xl text-left space-y-3 z-10 animate-fade-in">
                  <div className="flex items-start gap-2">
                    <AlertCircle className="w-4 h-4 text-red-400 shrink-0 mt-0.5" />
                    <div className="space-y-1 flex-1">
                      <p className="text-xs font-bold text-red-300">生成失败</p>
                      <p className="text-[11px] text-red-300 leading-relaxed">{errorInfo.message}</p>
                      {errorInfo.errCode && (
                        <p className="text-[9px] text-red-500/70 font-mono">错误码: {errorInfo.errCode}</p>
                      )}
                      {errorInfo.rawMessage && errorInfo.rawMessage !== errorInfo.message && (
                        <details className="text-[9px] text-zinc-500 mt-1">
                          <summary className="cursor-pointer hover:text-zinc-400">原始错误详情</summary>
                          <p className="mt-1 p-2 bg-zinc-950/50 rounded text-[9px] font-mono text-zinc-500 break-all leading-relaxed">{errorInfo.rawMessage}</p>
                        </details>
                      )}
                    </div>
                  </div>
                  <div className="flex items-center gap-2 pt-1">
                    {errorInfo.canFix && (
                      <button
                        onClick={handleFixVideoAndRetry}
                        disabled={isFixingVideo}
                        className="flex-1 py-2 px-3 bg-amber-600 hover:bg-amber-500 disabled:bg-zinc-700 text-white rounded-lg text-[11px] font-bold flex items-center justify-center gap-1.5 transition"
                      >
                        {isFixingVideo ? (
                          <>
                            <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                            <span>转换中...</span>
                          </>
                        ) : (
                          <>
                            <Wand2 className="w-3.5 h-3.5" />
                            <span>转换视频格式并重试</span>
                          </>
                        )}
                      </button>
                    )}
                    <button
                      onClick={() => { setErrorInfo(null); setPollingStatus('idle'); }}
                      className="py-2 px-3 bg-zinc-800 hover:bg-zinc-700 text-zinc-300 rounded-lg text-[11px] font-medium transition"
                    >
                      关闭
                    </button>
                  </div>
                </div>
              )}
            </div>
          ) : (
            /* Media Player Panel */
            <div className="bg-neutral-900/60 border border-neutral-850 p-5 rounded-2xl shadow-xl space-y-4">
              
              <div className="flex items-center justify-between border-b border-neutral-800/80 pb-3">
                <div className="flex items-center space-x-2">
                  <Tv className="w-4 h-4 text-teal-400" />
                  <h3 className="text-xs font-bold text-neutral-200">AIGC 智能视频播放终端 (Preview Terminal)</h3>
                </div>
                
                {/* Switch Tabs to preview original or generated result */}
                {videoData && (
                  <div className="flex bg-neutral-950 p-0.5 rounded-lg border border-neutral-800">
                    <button
                      onClick={() => setActiveTab('original')}
                      className={`text-[10px] px-2.5 py-1 rounded font-bold transition flex items-center gap-1 ${
                        activeTab === 'original'
                          ? 'bg-neutral-850 text-teal-400 border border-neutral-800 shadow-sm'
                          : 'text-neutral-400 hover:text-neutral-200'
                      }`}
                    >
                      <Film className="w-3 h-3" />
                      原始原片
                    </button>
                    <button
                      disabled={!activeResultVideo}
                      onClick={() => setActiveTab('result')}
                      className={`text-[10px] px-2.5 py-1 rounded font-bold transition flex items-center gap-1 disabled:opacity-30 ${
                        activeTab === 'result'
                          ? 'bg-teal-550/10 text-teal-400 border border-teal-500/20 shadow-sm'
                          : 'text-neutral-400 hover:text-neutral-200'
                      }`}
                    >
                      <Sparkles className="w-3 h-3" />
                      换脸成品
                    </button>
                  </div>
                )}
              </div>

              {/* Main Visual Responsive Video Screen Area */}
              <div className="bg-neutral-950 aspect-video rounded-xl overflow-hidden border border-neutral-850 flex items-center justify-center relative shadow-inner group">
                
                {/* 1. Show Generated output video */}
                {activeTab === 'result' && activeResultVideo ? (
                  <video
                    key={activeResultVideo}
                    src={activeResultVideo}
                    className="w-full h-full object-contain"
                    controls
                    autoPlay
                    loop
                  />
                ) : activeTab === 'original' && videoData ? (
                  /* 2. Show Original video uploaded */
                  <video
                    src={videoData.url}
                    className="w-full h-full object-contain"
                    controls
                    autoPlay
                    loop
                    muted
                  />
                ) : (
                  /* 3. Empty Placeholder */
                  <div className="text-center p-6 space-y-4">
                    <div className="w-12 h-12 rounded-2xl bg-neutral-900 border border-neutral-850 flex items-center justify-center text-neutral-500 mx-auto group-hover:text-teal-400 transition duration-300">
                      <Film className="w-6 h-6" />
                    </div>
                    <div className="space-y-1">
                      <h4 className="text-xs font-bold text-neutral-300">等待视频生成或数据载入</h4>
                      <p className="text-[10px] text-neutral-500 max-w-xs mx-auto leading-relaxed">
                        请在左侧上传您的原视频素材，配置您的目标人像图片并输入提示词，点击下方的 <span className="text-teal-400">开始 AI 智能视频换脸</span>，换脸生成的 WebM 成品将高精度在此播放。
                      </p>
                    </div>
                  </div>
                )}
              </div>

              {/* Download / Share Actions Block for active generated Result */}
              {activeTab === 'result' && activeResultVideo && (
                <div className="bg-neutral-950/80 border border-neutral-850 rounded-xl p-3 flex flex-col sm:flex-row items-center justify-between gap-3 animate-fade-in shadow-inner">
                  <div className="flex items-center space-x-2.5 min-w-0 self-start sm:self-center">
                    <div className="w-8 h-8 rounded bg-teal-500/10 border border-teal-500/20 flex items-center justify-center font-mono font-bold text-teal-400 text-xs shadow-inner shrink-0">
                      Swap
                    </div>
                    <div className="min-w-0">
                      <p className="text-[11px] font-bold text-neutral-200 truncate">最新高保真 AIGC 换脸导出成果.webm</p>
                      <p className="text-[9px] text-neutral-500 font-mono mt-0.5">算法版本: {model === 'kling' ? 'Kling v2.0 AI' : 'Seedance Pro'} · 分辨率: {resolution}</p>
                    </div>
                  </div>

                  <a
                    href={activeResultVideo}
                    download={`aigc-face-swap-${model}-${Date.now()}.webm`}
                    className="w-full sm:w-auto py-2 px-3.5 bg-teal-500 hover:bg-teal-400 text-neutral-950 tracking-wide rounded-lg text-[11px] font-extrabold flex items-center justify-center gap-1.5 shadow-md shadow-teal-500/15 transition-all"
                  >
                    <Download className="w-3.5 h-3.5 stroke-[3px]" />
                    <span>下载高清视频成品 (Download File)</span>
                  </a>
                </div>
              )}
            </div>
          )}

          {/* Previous History Records List */}
          <div className="bg-neutral-900/60 border border-neutral-850 p-5 rounded-2xl shadow-xl space-y-4">
            
            <div className="flex items-center justify-between border-b border-neutral-800/80 pb-3">
              <div className="flex items-center space-x-2">
                <History className="w-4 h-4 text-teal-400" />
                <h3 className="text-xs font-bold text-neutral-200">
                  换脸生成历史记录 ({historyList.length})
                </h3>
              </div>
              
              {historyList.length > 0 && (
                <button
                  onClick={() => {
                    const ok = window.confirm('您的所有本地渲染历史会被清空，确认清空吗？');
                    if (ok) {
                      setHistoryList([]);
                      localStorage.removeItem('aigc_swap_history');
                      setActiveResultVideo(null);
                    }
                  }}
                  className="text-[10px] text-neutral-500 hover:text-red-400 font-medium transition flex items-center gap-1"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  清空历史
                </button>
              )}
            </div>

            {historyList.length > 0 ? (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3 max-h-[290px] overflow-y-auto pr-1">
                {historyList.map((item) => (
                  <div
                    key={item.id}
                    onClick={() => {
                      setActiveResultVideo(item.videoUrl);
                      setActiveTab('result');
                    }}
                    className={`bg-neutral-950 border rounded-xl p-3 space-y-3 cursor-pointer transition flex flex-col justify-between ${
                      activeResultVideo === item.videoUrl && activeTab === 'result'
                        ? 'border-teal-500/60 bg-teal-500/[0.02] shadow shadow-teal-950/40'
                        : 'border-neutral-850 hover:border-neutral-750 bg-neutral-950/70'
                    }`}
                  >
                    {/* Upper layout */}
                    <div className="flex items-start justify-between gap-2.5">
                      <div className="flex items-start space-x-2.5 min-w-0">
                        <img
                          src={item.faceUrl}
                          className="w-10 h-10 object-cover rounded-md border border-neutral-800 shrink-0 shadow-sm"
                          alt="Face Avatar"
                          referrerPolicy="no-referrer"
                        />
                        <div className="min-w-0 space-y-0.5">
                          <p className="text-[11px] font-bold text-neutral-200 truncate leading-tight">
                            {item.videoName}
                          </p>
                          <p className="text-[10px] text-neutral-400 truncate font-sans">
                            提示: "{item.prompt}"
                          </p>
                        </div>
                      </div>

                      <button
                        onClick={(e) => handleDeleteHistory(item.id, e)}
                        className="text-neutral-500 hover:text-red-400 p-1 rounded hover:bg-neutral-900 transition shrink-0"
                        title="删除记录"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>

                    {/* Metadata indicators & quick actions */}
                    <div className="flex items-center justify-between border-t border-neutral-900 pt-2 text-[9px] font-mono text-neutral-500">
                      <div className="flex items-center space-x-1.5 flex-wrap">
                        <span className="bg-neutral-900 border border-neutral-850 text-neutral-400 px-1.5 py-0.5 rounded leading-none uppercase font-bold text-[8px]">
                          {item.model === 'kling' ? 'Kling' : 'Seedance'}
                        </span>
                        <span className="bg-neutral-900 border border-neutral-850 text-neutral-400 px-1.5 py-0.5 rounded leading-none text-[8px]">
                          {item.resolution}
                        </span>
                      </div>
                      
                      <div className="flex items-center space-x-2">
                        <span className="text-neutral-600 flex items-center gap-0.5">
                          <Clock className="w-2.5 h-2.5" />
                          {item.timestamp}
                        </span>
                        <span className="text-teal-400 hover:text-teal-350 font-bold flex items-center gap-0.5 text-[9px]">
                          <Play className="w-2.5 h-2.5 fill-current" />
                          播放
                        </span>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <div className="py-8 bg-neutral-950/20 border border-dashed border-neutral-850 rounded-xl text-center text-neutral-500 text-[10px]">
                <p>暂无换脸生成记录。在左侧选择参数点击生成，即可在此记录每次的佳作。</p>
              </div>
            )}
          </div>
        </section>
      </main>

      {/* Hidden Graphics Background Compiler Engine (Does not impact layout, strictly processes pixels) */}
      <div className="absolute pointer-events-none opacity-0 left-0 top-0 w-1 h-1 overflow-hidden" aria-hidden="true">
        <FaceCanvas
          videoData={videoData}
          faceAsset={faceAsset}
          config={config}
          currentTime={currentTime}
          isPlaying={isPlaying}
          onTimeUpdate={setCurrentTime}
          onPlayToggle={() => setIsPlaying(!isPlaying)}
          anchors={anchors}
          onUpdateAnchor={handleUpdateAnchor}
          onStartExport={handleStartExportHook}
        />
      </div>

      <footer className="mt-12 py-6 border-t border-neutral-900 text-[11px] text-neutral-600 font-mono text-center space-y-1.5">
        <p className="flex justify-center items-center gap-1.5 text-neutral-500">
          <ShieldCheck className="w-3.5 h-3.5 text-teal-500/60" />
          <span>本地面部边缘二次高斯羽化融合滤波处理技术保障</span>
        </p>
        <p>© 2026 AIGC 智能视频换脸工坊 · Powered by Kling AI & Seedance Pro Engine</p>
      </footer>
    </div>
  );
}
