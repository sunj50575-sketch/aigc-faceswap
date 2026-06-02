import React, { useState, useRef } from 'react';
import { Upload, Sparkles, Image, Film, RefreshCw, AlertCircle, FileVideo, Check, Wand2 } from 'lucide-react';
import { FaceAsset, VideoData, AIModelType, AspectRatioType, ResolutionType } from '../types';

interface AIGCFormProps {
  selectedVideo: VideoData | null;
  onVideoLoaded: (video: VideoData | null) => void;
  selectedFace: FaceAsset | null;
  onFaceSelected: (face: FaceAsset | null) => void;
  prompt: string;
  onPromptChange: (val: string) => void;
  model: AIModelType;
  onModelChange: (val: AIModelType) => void;
  aspectRatio: AspectRatioType;
  onAspectRatioChange: (val: AspectRatioType) => void;
  resolution: ResolutionType;
  onResolutionChange: (val: ResolutionType) => void;
  isGenerating: boolean;
  onGenerateClick: () => void;
}

export default function AIGCForm({
  selectedVideo,
  onVideoLoaded,
  selectedFace,
  onFaceSelected,
  prompt,
  onPromptChange,
  model,
  onModelChange,
  aspectRatio,
  onAspectRatioChange,
  resolution,
  onResolutionChange,
  isGenerating,
  onGenerateClick,
}: AIGCFormProps) {
  const [errorText, setErrorText] = useState('');
  const [isDragVideo, setIsDragVideo] = useState(false);
  const [isDragFace, setIsDragFace] = useState(false);

  // States for prompt-based portrait preview generation & confirmation
  const [isGeneratingPreview, setIsGeneratingPreview] = useState(false);
  const [previewImageUrl, setPreviewImageUrl] = useState<string | null>(null);
  const [previewError, setPreviewError] = useState<string | null>(null);

  const videoInputRef = useRef<HTMLInputElement>(null);
  const faceInputRef = useRef<HTMLInputElement>(null);

  // Prompt-to-portrait generation preview handler
  const handleGeneratePreviewImage = async () => {
    const activePrompt = prompt.trim();
    if (!activePrompt) {
      setPreviewError('请先在上方输入一些特征提示词，例如: "戴金丝眼镜的二十岁女孩"');
      return;
    }
    setPreviewError(null);
    setPreviewImageUrl(null);
    setIsGeneratingPreview(true);

    try {
      const response = await fetch('/api/generate-face', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ prompt: activePrompt }),
      });

      if (response.ok) {
        const data = await response.json();
        if (data.imageUrl) {
          setPreviewImageUrl(data.imageUrl);
        } else {
          setPreviewError('生成失败，服务器未能返回有效的高清人像数据');
        }
      } else {
        setPreviewError('生成失败，服务器响应异常');
      }
    } catch (e) {
      setPreviewError('生成失败，网络异常或接口被拦截，请重试');
    } finally {
      setIsGeneratingPreview(false);
    }
  };

  const handleAcceptPreviewFace = () => {
    if (previewImageUrl) {
      onFaceSelected({
        imageUrl: previewImageUrl,
        type: 'prompt',
        prompt: prompt.trim() || 'AI 构想人脸图',
      });
      // Accept clean, clear the preview image state
      setPreviewImageUrl(null);
      setPreviewError(null);
    }
  };

  const handleDiscardPreviewFace = () => {
    setPreviewImageUrl(null);
    setPreviewError(null);
  };

  // Video loader
  const handleVideoFile = (file: File) => {
    if (!file.type.startsWith('video/')) {
      setErrorText('请上传正确的视频文件格式（支持 mp4, mov, webm 等）');
      return;
    }
    setErrorText('');
    const url = URL.createObjectURL(file);
    const videoEl = document.createElement('video');
    videoEl.src = url;
    videoEl.onloadedmetadata = () => {
      onVideoLoaded({
        file,
        url,
        name: file.name,
        duration: videoEl.duration,
        width: videoEl.videoWidth,
        height: videoEl.videoHeight,
      });
    };
  };

  // Face Photo loader
  const handleFaceFile = (file: File) => {
    if (!file.type.startsWith('image/')) {
      setErrorText('请上传正确的人物图人脸格式（jpg, png, webp 等）');
      return;
    }
    setErrorText('');
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        onFaceSelected({
          imageUrl: reader.result,
          type: 'upload',
        });
      }
    };
    reader.readAsDataURL(file);
  };

  const ratioOptions: { value: AspectRatioType; label: string; desc: string }[] = [
    { value: '16:9', label: '16:9 宽屏', desc: '电影/横版' },
    { value: '9:16', label: '9:16 竖屏', desc: '抖音/短视频' },
    { value: '1:1', label: '1:1 正方', desc: '社交图像' },
    { value: '4:3', label: '4:3 经典', desc: '经典比例' },
  ];

  const resolutionOptions: { value: ResolutionType; label: string; info: string }[] = [
    { value: '720p', label: '720P 标准', info: '适中速度' },
    { value: '1080p', label: '1080P 高清', info: '画质首选' },
    { value: '2k', label: '2K 影视级', info: '精度细节' },
    { value: '4k', label: '4K 极清', info: '多阶融合' },
  ];

  const triggerGenerate = () => {
    if (!selectedVideo) {
      setErrorText('开始生成前，必须先上传原视频素材');
      return;
    }
    setErrorText('');
    onGenerateClick();
  };

  return (
    <div className="space-y-5 text-zinc-300">
      {errorText && (
        <div className="p-3 bg-red-950/20 border border-red-900/30 rounded-xl flex items-start space-x-2 text-xs text-red-400 font-sans">
          <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
          <span>{errorText}</span>
        </div>
      )}

      {/* Upload Row (Video and Face Side-by-Side) */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        {/* 视频上传 */}
        <div className="space-y-1.5">
          <label className="text-[11px] font-medium tracking-wider text-zinc-400 uppercase flex items-center justify-between">
            <span className="flex items-center gap-1.5 text-zinc-300">
              <span className="w-1 h-1 rounded-full bg-emerald-400"></span>
              原视频素材 <span className="text-red-500 font-bold ml-1 text-[9px]">*</span>
            </span>
            {selectedVideo && (
              <span className="text-[9px] font-mono text-emerald-400 bg-emerald-500/10 px-1.5 py-0.2 rounded-full">已就位</span>
            )}
          </label>

          {selectedVideo ? (
            <div className="relative overflow-hidden rounded-xl border border-zinc-800 bg-zinc-900/20 p-3.5 flex flex-col justify-between h-[110px] hover:border-zinc-700 transition">
              <div className="flex items-start space-x-2.5 min-w-0">
                <div className="w-7 h-7 bg-zinc-900 rounded-lg flex items-center justify-center border border-zinc-800 text-zinc-300 shrink-0">
                  <FileVideo className="w-3.5 h-3.5" />
                </div>
                <div className="min-w-0">
                  <p className="text-[11px] font-medium text-zinc-200 truncate">{selectedVideo.name}</p>
                  <p className="text-[9px] font-mono text-zinc-500 mt-0.5">
                    {selectedVideo.width}x{selectedVideo.height} · {selectedVideo.duration.toFixed(1)}s
                  </p>
                </div>
              </div>
              <button
                onClick={() => onVideoLoaded(null)}
                className="w-full text-[9px] py-1 bg-zinc-900 hover:bg-red-950/30 border border-zinc-800 hover:border-red-900/30 text-zinc-400 hover:text-red-400 rounded-lg transition"
              >
                移除视频
              </button>
            </div>
          ) : (
            <div
              onDragOver={(e) => {
                e.preventDefault();
                setIsDragVideo(true);
              }}
              onDragLeave={() => setIsDragVideo(false)}
              onDrop={(e) => {
                e.preventDefault();
                setIsDragVideo(false);
                const file = e.dataTransfer.files[0];
                if (file) handleVideoFile(file);
              }}
              onClick={() => videoInputRef.current?.click()}
              className={`border border-dashed rounded-xl cursor-pointer p-4 flex flex-col items-center justify-center h-[110px] transition duration-200 ${
                isDragVideo
                  ? 'border-emerald-500 bg-emerald-500/[0.02] text-emerald-300'
                  : 'border-zinc-800 hover:border-zinc-700 bg-zinc-950/[0.15] text-zinc-500 hover:text-zinc-400'
              }`}
            >
              <input
                type="file"
                ref={videoInputRef}
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (file) handleVideoFile(file);
                }}
                className="hidden"
                accept="video/*"
              />
              <Upload className="w-4.5 h-4.5 mb-1.5 text-zinc-400" />
              <p className="text-[11px] font-medium text-zinc-300">上传视频素材</p>
              <p className="text-[9px] text-zinc-500 mt-0.5">MP4, WEBM, MOV</p>
            </div>
          )}
        </div>

        {/* 人物图 */}
        <div className="space-y-1.5">
          <label className="text-[11px] font-medium tracking-wider text-zinc-400 uppercase flex items-center justify-between">
            <span className="flex items-center gap-1.5 text-zinc-300">
              <span className="w-1 h-1 rounded-full bg-emerald-450"></span>
              换换人物图
            </span>
          </label>

          {selectedFace ? (
            <div className="relative overflow-hidden rounded-xl border border-zinc-800 bg-zinc-900/20 p-3.5 flex flex-col justify-between h-[110px] hover:border-zinc-700 transition">
              <div className="flex items-start space-x-2.5">
                <img
                  src={selectedFace.imageUrl}
                  alt="Target Portrait"
                  className="w-7 h-7 object-cover rounded border border-zinc-800 shrink-0"
                  referrerPolicy="no-referrer"
                />
                <div className="min-w-0">
                  <p className="text-[11px] font-medium text-zinc-200 truncate">
                    {selectedFace.type === 'upload' ? '本地图像就绪' : 'AI 仿真构想人像'}
                  </p>
                  <p className="text-[9px] text-zinc-500 truncate font-mono mt-0.5">
                    {selectedFace.type === 'upload' ? '解析高分辨率特征' : `"${selectedFace.prompt}"`}
                  </p>
                </div>
              </div>
              <button
                onClick={() => onFaceSelected(null)}
                className="w-full text-[9px] py-1 bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 text-zinc-400 hover:text-zinc-200 rounded-lg transition"
              >
                清除人物
              </button>
            </div>
          ) : (
            <div
              onDragOver={(e) => {
                e.preventDefault();
                setIsDragFace(true);
              }}
              onDragLeave={() => setIsDragFace(false)}
              onDrop={(e) => {
                e.preventDefault();
                setIsDragFace(false);
                const file = e.dataTransfer.files[0];
                if (file) handleFaceFile(file);
              }}
              onClick={() => faceInputRef.current?.click()}
              className={`border border-dashed rounded-xl cursor-pointer p-4 flex flex-col items-center justify-center h-[110px] transition duration-200 ${
                isDragFace
                  ? 'border-emerald-500 bg-emerald-500/[0.02] text-emerald-300'
                  : 'border-zinc-800 hover:border-zinc-700 bg-zinc-950/[0.15] text-zinc-500 hover:text-zinc-400'
              }`}
            >
              <input
                type="file"
                ref={faceInputRef}
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (file) handleFaceFile(file);
                }}
                className="hidden"
                accept="image/*"
              />
              <Image className="w-4.5 h-4.5 mb-1.5 text-zinc-450" />
              <p className="text-[11px] font-medium text-zinc-300">上传人脸图片</p>
              <p className="text-[9px] text-zinc-500 mt-0.5">默认根据提示词自动构想</p>
            </div>
          )}
        </div>
      </div>

      {/* 输入提示词 */}
      <div className="space-y-1.5">
        <label className="text-[11px] font-medium tracking-wider text-zinc-400 uppercase flex items-center gap-1.5">
          <span className="w-1 h-1 rounded-full bg-zinc-400"></span>
          面部精细特征描述词 (Semantic Prompt)
        </label>
        <textarea
          value={prompt}
          onChange={(e) => onPromptChange(e.target.value)}
          placeholder="例如：'戴黑框眼镜的三十岁职场干练男士' 或 '面庞精致的二十岁金发复古风少女'... 系统将基于此精准雕琢角色面容。"
          maxLength={200}
          rows={2}
          className="w-full text-xs bg-zinc-950 border border-zinc-850 rounded-lg p-3 text-zinc-200 placeholder-zinc-700/80 focus:outline-none focus:border-zinc-700 focus:ring-0 resize-none transition"
        />

        {/* Generate portrait image button */}
        <div className="space-y-2">
          <button
            type="button"
            onClick={handleGeneratePreviewImage}
            disabled={isGeneratingPreview || isGenerating || !prompt.trim()}
            className={`w-full py-2 px-3 rounded-lg text-[11px] font-medium flex items-center justify-center space-x-1.5 transition border ${
              !prompt.trim()
                ? 'bg-zinc-950 border-zinc-900 text-zinc-600 cursor-not-allowed'
                : isGeneratingPreview
                ? 'bg-zinc-900 border-zinc-800 text-zinc-500 cursor-not-allowed'
                : 'bg-zinc-900/60 hover:bg-zinc-850 border-zinc-800 text-zinc-200 hover:text-white'
            }`}
          >
            {isGeneratingPreview ? (
              <>
                <RefreshCw className="w-3.5 h-3.5 animate-spin text-zinc-450" />
                <span>精准肖像画幅刻画中...</span>
              </>
            ) : (
              <>
                <Wand2 className="w-3.5 h-3.5 text-zinc-400" />
                <span>基于上方提示词：提前构想并生成参考人像 (Generate Reference Portrait)</span>
              </>
            )}
          </button>

          {previewError && (
            <div className="p-2.5 bg-red-950/10 border border-red-900/20 rounded-lg text-[10px] text-red-400 flex items-start space-x-1.5 font-sans">
              <AlertCircle className="w-3.5 h-3.5 mt-0.5 shrink-0" />
              <span>{previewError}</span>
            </div>
          )}

          {previewImageUrl && (
            <div className="bg-zinc-950/70 border border-zinc-850 p-3.5 rounded-xl space-y-3.5 animate-fade-in shadow-xl">
              <p className="text-[10px] text-zinc-400 font-medium leading-relaxed">AI 已成功勾勒出以下面容。是否以此图为参考，替换视频人脸？</p>
              
              <div className="flex items-center space-x-4">
                <div className="relative overflow-hidden w-16 h-16 bg-zinc-900 rounded-lg border border-zinc-800 shrink-0">
                  <img
                    src={previewImageUrl}
                    alt="Generated Portrait"
                    className="w-full h-full object-cover rounded"
                  />
                </div>
                <div className="flex-1 space-y-2">
                  <div className="text-[10px] text-zinc-500 max-w-[200px] truncate leading-tight">
                    构想词: <span className="text-zinc-300">"{prompt}"</span>
                  </div>
                  <div className="flex items-center space-x-2">
                    <button
                      type="button"
                      onClick={handleAcceptPreviewFace}
                      className="py-1 px-2.5 bg-white hover:bg-zinc-200 text-zinc-950 hover:text-zinc-950 rounded text-[10px] font-bold flex items-center space-x-1 transition shadow-sm"
                    >
                      <Check className="w-3 h-3 stroke-[3px]" />
                      <span>确认采纳</span>
                    </button>
                    <button
                      type="button"
                      onClick={handleDiscardPreviewFace}
                      className="py-1 px-2.5 bg-zinc-900 hover:bg-zinc-800 text-zinc-400 hover:text-zinc-200 border border-zinc-800 rounded text-[10px] font-medium transition"
                    >
                      不采纳
                    </button>
                  </div>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* 核心驱动引擎 (模型展示) */}
      <div className="space-y-1.5">
        <label className="text-[11px] font-medium tracking-wider text-zinc-400 uppercase flex items-center gap-1.5">
          <span className="w-1 h-1 rounded-full bg-zinc-400"></span>
          AI 微重构算力引擎
        </label>
        <div className="bg-zinc-950/60 border border-zinc-850/80 rounded-xl p-3 flex items-center justify-between">
          <div className="flex items-center space-x-3">
            <div className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse"></div>
            <div>
              <p className="text-[11.5px] font-semibold text-zinc-200">Seedance v2.0 Pro</p>
              <p className="text-[9.5px] text-zinc-500">时空序列高阶人脸对准与面容羽化拼合引擎</p>
            </div>
          </div>
          <span className="text-[9px] font-semibold text-emerald-400 bg-emerald-500/5 border border-emerald-500/10 px-2 py-0.5 rounded-full uppercase tracking-wider">
            专属独占 (Exclusive)
          </span>
        </div>
      </div>

      {/* 选择比例 */}
      <div className="space-y-2">
        <label className="text-[11px] font-medium tracking-wider text-zinc-400 uppercase flex items-center gap-1.5">
          <span className="w-1 h-1 rounded-full bg-zinc-400"></span>
          导出画幅比例
        </label>
        <div className="grid grid-cols-4 gap-2">
          {ratioOptions.map((opt) => (
            <button
              key={opt.value}
              type="button"
              onClick={() => onAspectRatioChange(opt.value)}
              className={`py-2 px-1 text-center rounded-lg border transition duration-150 ${
                aspectRatio === opt.value
                  ? 'border-zinc-200 bg-zinc-900 text-zinc-55 font-semibold shadow'
                  : 'border-zinc-900 bg-zinc-950/40 text-zinc-500 hover:border-zinc-800/65'
              }`}
            >
              <span className="block text-[11px] font-mono tracking-tighter">{opt.value}</span>
              <span className="block text-[8px] text-zinc-500 mt-0.5 scale-90">{opt.label}</span>
            </button>
          ))}
        </div>
      </div>

      {/* 选择分辨率 */}
      <div className="space-y-2">
        <label className="text-[11px] font-medium tracking-wider text-zinc-400 uppercase flex items-center gap-1.5">
          <span className="w-1 h-1 rounded-full bg-zinc-400"></span>
          导出分辨率
        </label>
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
          {resolutionOptions.map((opt) => (
            <button
              key={opt.value}
              type="button"
              onClick={() => onResolutionChange(opt.value)}
              className={`p-2 rounded-lg border transition duration-150 text-left flex flex-col justify-between h-[54px] ${
                resolution === opt.value
                  ? 'border-zinc-200 bg-zinc-900 text-zinc-55 font-semibold shadow'
                  : 'border-zinc-900 bg-zinc-950/40 text-zinc-400 hover:border-zinc-800/65'
              }`}
            >
              <span className="text-[10.5px] font-bold font-mono tracking-wider uppercase">{opt.value}</span>
              <span className="text-[8px] text-zinc-500 block mt-0.5 leading-none transition-colors scale-95 origin-left">{opt.label}</span>
            </button>
          ))}
        </div>
      </div>

      {/* 生成按钮 */}
      <div className="pt-3">
        <button
          onClick={triggerGenerate}
          disabled={isGenerating}
          className={`w-full py-3.5 px-4 rounded-xl text-xs font-bold uppercase tracking-widest flex items-center justify-center space-x-2 transition duration-200 ${
            isGenerating
              ? 'bg-zinc-900 border border-zinc-800 text-zinc-650 cursor-not-allowed'
              : 'bg-white hover:bg-zinc-200 text-zinc-950 shadow-md hover:shadow-lg hover:scale-[1.005] active:scale-[0.995]'
          }`}
        >
          {isGenerating ? (
            <>
              <RefreshCw className="w-4 h-4 animate-spin text-zinc-650" />
              <span className="font-semibold tracking-wider text-[11px]">算力网络深度解算中 (Compiling)</span>
            </>
          ) : (
            <>
              <Sparkles className="w-4 h-4 text-zinc-950 fill-current" />
              <span>开始 AI 智能视频换脸 (Initiate FaceSwap)</span>
            </>
          )}
        </button>
      </div>
    </div>
  );
}
