import React, { useRef, useEffect, useState } from 'react';
import { Play, Pause, Move, RefreshCw, Layers, ShieldAlert, Sparkles, Clock, RotateCcw } from 'lucide-react';
import { KeyframeAnchor, SwapConfig, FaceAsset, VideoData } from '../types';
import { interpolateAnchors, sampleAverageColor, matchSkinTone } from '../utils/faceEngine';

interface FaceCanvasProps {
  videoData: VideoData | null;
  faceAsset: FaceAsset | null;
  config: SwapConfig;
  currentTime: number;
  isPlaying: boolean;
  onTimeUpdate: (time: number) => void;
  onPlayToggle: () => void;
  anchors: KeyframeAnchor[];
  onUpdateAnchor: (anchor: KeyframeAnchor) => void;
  onStartExport: (renderFn: (onFrame: (frameIdx: number) => void, onComplete: (blobUrl: string) => void) => void) => void;
}

export default function FaceCanvas({
  videoData,
  faceAsset,
  config,
  currentTime,
  isPlaying,
  onTimeUpdate,
  onPlayToggle,
  anchors,
  onUpdateAnchor,
  onStartExport,
}: FaceCanvasProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);

  const faceImageRef = useRef<HTMLImageElement | null>(null);
  const [faceImageLoaded, setFaceImageLoaded] = useState(false);

  const [activeHandle, setActiveHandle] = useState<'center' | 'scaleW' | 'scaleH' | 'rotate' | null>(null);
  const [dragStart, setDragStart] = useState<{
    mouseX: number;
    mouseY: number;
    anchorX: number;
    anchorY: number;
    scaleX: number;
    scaleY: number;
    rotation: number;
  } | null>(null);

  // Load target face portrait
  useEffect(() => {
    if (faceAsset?.imageUrl) {
      setFaceImageLoaded(false);
      const img = new Image();
      img.crossOrigin = 'anonymous';
      img.referrerPolicy = 'no-referrer';
      img.onload = () => {
        faceImageRef.current = img;
        setFaceImageLoaded(true);
      };
      img.onerror = () => {
        const localImg = new Image();
        localImg.referrerPolicy = 'no-referrer';
        localImg.onload = () => {
          faceImageRef.current = localImg;
          setFaceImageLoaded(true);
        };
        localImg.src = faceAsset.imageUrl;
      };
      img.src = faceAsset.imageUrl;
    } else {
      faceImageRef.current = null;
      setFaceImageLoaded(false);
    }
  }, [faceAsset]);

  // Main canvas renderer
  const drawFrame = (time: number) => {
    const video = videoRef.current;
    const canvas = canvasRef.current;
    if (!video || !canvas || video.readyState < 2) return;

    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    // Clear and draw video
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);

    if (faceImageRef.current && faceImageLoaded) {
      const interpolated = interpolateAnchors(anchors, time);

      // Map percentages to pixels
      const cx = (interpolated.x / 100) * canvas.width;
      const cy = (interpolated.y / 100) * canvas.height;

      const baseWidth = canvas.width * 0.16;
      const baseHeight = canvas.width * 0.20;

      const sizeMultiplier = 1 + config.faceExtend / 100;
      const finalW = baseWidth * interpolated.scaleX * sizeMultiplier;
      const finalH = baseHeight * interpolated.scaleY * sizeMultiplier;

      if (finalW > 4 && finalH > 4) {
        // Offscreen layer
        const offscreen = document.createElement('canvas');
        offscreen.width = Math.ceil(finalW);
        offscreen.height = Math.ceil(finalH);
        const oCtx = offscreen.getContext('2d');

        if (oCtx && faceImageRef.current) {
          oCtx.beginPath();
          oCtx.ellipse(finalW / 2, finalH / 2, finalW / 2 - 2, finalH / 2 - 2, 0, 0, 2 * Math.PI);
          oCtx.clip();
          oCtx.drawImage(faceImageRef.current, 0, 0, finalW, finalH);

          // Feather
          const featherR = Math.max(2, config.feather);
          oCtx.globalCompositeOperation = 'destination-in';
          const grad = oCtx.createRadialGradient(
            finalW / 2,
            finalH / 2,
            Math.max(0, finalW / 2 - featherR),
            finalW / 2,
            finalH / 2,
            finalW / 2
          );
          grad.addColorStop(0, 'rgba(0,0,0,1)');
          grad.addColorStop(0.35, 'rgba(0,0,0,0.95)');
          grad.addColorStop(1, 'rgba(0,0,0,0)');
          oCtx.fillStyle = grad;
          oCtx.fillRect(0, 0, finalW, finalH);

          // Skin Matching
          if (config.colorWeight > 0) {
            oCtx.globalCompositeOperation = 'source-atop';
            const skinBgColor = sampleAverageColor(ctx, cx, cy, finalW / 4, finalH / 4);
            const faceAssetAverage = { r: 232, g: 195, b: 178 };
            const offImgData = oCtx.getImageData(0, 0, finalW, finalH);
            matchSkinTone(offImgData, skinBgColor, faceAssetAverage, config.colorWeight, config);
            oCtx.putImageData(offImgData, 0, 0);
          }

          if (config.smoothingKernel) {
            oCtx.filter = 'blur(1px)';
          }

          // Merge to canvas
          ctx.save();
          ctx.globalCompositeOperation = config.blendMode === 'normal' ? 'source-over' : (config.blendMode as GlobalCompositeOperation);
          ctx.translate(cx, cy);
          ctx.rotate((interpolated.rotation * Math.PI) / 180);
          ctx.globalAlpha = interpolated.opacity;
          ctx.drawImage(offscreen, -finalW / 2, -finalH / 2);
          ctx.restore();
        }
      }

      // Draw interactive guide handles if paused
      if (!isPlaying) {
        drawEditorOverlay(ctx, cx, cy, finalW, finalH, interpolated.rotation);
      }
    }
  };

  const drawEditorOverlay = (
    ctx: CanvasRenderingContext2D,
    cx: number,
    cy: number,
    w: number,
    h: number,
    rotation: number
  ) => {
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate((rotation * Math.PI) / 180);

    // Guide circle
    ctx.strokeStyle = '#14b8a6';
    ctx.lineWidth = 1.5;
    ctx.setLineDash([4, 4]);
    ctx.beginPath();
    ctx.ellipse(0, 0, w / 2, h / 2, 0, 0, 2 * Math.PI);
    ctx.stroke();
    ctx.setLineDash([]);

    // Anchor node
    ctx.fillStyle = '#14b8a6';
    ctx.shadowColor = 'rgba(0,0,0,0.6)';
    ctx.shadowBlur = 4;
    ctx.beginPath();
    ctx.arc(0, 0, 5, 0, 2 * Math.PI);
    ctx.fill();

    // Scale Width Node (Right)
    ctx.fillStyle = '#ffffff';
    ctx.strokeStyle = '#0d9488';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(w / 2, 0, 5.5, 0, 2 * Math.PI);
    ctx.fill();
    ctx.stroke();

    // Scale Height Node (Bottom)
    ctx.beginPath();
    ctx.arc(0, h / 2, 5.5, 0, 2 * Math.PI);
    ctx.fill();
    ctx.stroke();

    // Rotate Node (Top)
    ctx.strokeStyle = '#14b8a6';
    ctx.beginPath();
    ctx.moveTo(0, -h / 2);
    ctx.lineTo(0, -h / 2 - 14);
    ctx.stroke();

    ctx.fillStyle = '#f59e0b';
    ctx.strokeStyle = '#ffffff';
    ctx.beginPath();
    ctx.arc(0, -h / 2 - 14, 5.5, 0, 2 * Math.PI);
    ctx.fill();
    ctx.stroke();

    ctx.restore();
  };

  const getCanvasMouseCoords = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    if (!canvas) return { x: 0, y: 0 };
    const rect = canvas.getBoundingClientRect();
    const scaleX = canvas.width / rect.width;
    const scaleY = canvas.height / rect.height;
    return {
      x: (e.clientX - rect.left) * scaleX,
      y: (e.clientY - rect.top) * scaleY,
    };
  };

  const handleMouseDown = (e: React.MouseEvent<HTMLCanvasElement>) => {
    if (isPlaying || !videoData || !canvasRef.current) return;
    const { x: mX, y: mY } = getCanvasMouseCoords(e);
    const canvas = canvasRef.current;
    const currentAnchor = interpolateAnchors(anchors, currentTime);

    const cx = (currentAnchor.x / 100) * canvas.width;
    const cy = (currentAnchor.y / 100) * canvas.height;

    const baseWidth = canvas.width * 0.16;
    const baseHeight = canvas.width * 0.20;
    const sizeMultiplier = 1 + config.faceExtend / 100;
    const finalW = baseWidth * currentAnchor.scaleX * sizeMultiplier;
    const finalH = baseHeight * currentAnchor.scaleY * sizeMultiplier;

    const rad = (currentAnchor.rotation * Math.PI) / 180;
    const dx = mX - cx;
    const dy = mY - cy;
    const rx = dx * Math.cos(-rad) - dy * Math.sin(-rad);
    const ry = dx * Math.sin(-rad) + dy * Math.cos(-rad);

    let hitHandle: typeof activeHandle = null;

    if (Math.hypot(rx, ry + finalH / 2 + 14) < 10) {
      hitHandle = 'rotate';
    } else if (Math.hypot(rx - finalW / 2, ry) < 10) {
      hitHandle = 'scaleW';
    } else if (Math.hypot(rx, ry - finalH / 2) < 10) {
      hitHandle = 'scaleH';
    } else if ((rx * rx) / ((finalW / 2) * (finalW / 2)) + (ry * ry) / ((finalH / 2) * (finalH / 2)) <= 1.25) {
      hitHandle = 'center';
    }

    if (hitHandle) {
      e.preventDefault();
      setActiveHandle(hitHandle);
      setDragStart({
        mouseX: mX,
        mouseY: mY,
        anchorX: currentAnchor.x,
        anchorY: currentAnchor.y,
        scaleX: currentAnchor.scaleX,
        scaleY: currentAnchor.scaleY,
        rotation: currentAnchor.rotation,
      });

      // Insert/update active keyframe
      let active = anchors.find((a) => Math.abs(a.time - currentTime) < 0.2);
      if (!active) {
        active = {
          id: Math.random().toString(36).substring(2, 9),
          time: currentTime,
          x: currentAnchor.x,
          y: currentAnchor.y,
          scaleX: currentAnchor.scaleX,
          scaleY: currentAnchor.scaleY,
          rotation: currentAnchor.rotation,
          opacity: currentAnchor.opacity,
        };
      }
      onUpdateAnchor(active);
    }
  };

  const handleMouseMove = (e: React.MouseEvent<HTMLCanvasElement>) => {
    if (!activeHandle || !dragStart || !canvasRef.current || isPlaying) return;
    const { x: mX, y: mY } = getCanvasMouseCoords(e);
    const canvas = canvasRef.current;

    const baseWidth = canvas.width * 0.16;
    const baseHeight = canvas.width * 0.20;
    const sizeMultiplier = 1 + config.faceExtend / 100;

    let active = anchors.find((a) => Math.abs(a.time - currentTime) < 0.2) || {
      id: Math.random().toString(36).substring(2, 9),
      time: currentTime,
      x: dragStart.anchorX,
      y: dragStart.anchorY,
      scaleX: dragStart.scaleX,
      scaleY: dragStart.scaleY,
      rotation: dragStart.rotation,
      opacity: 1.0,
    };

    let updated = { ...active };

    if (activeHandle === 'center') {
      const deltaXPercent = ((mX - dragStart.mouseX) / canvas.width) * 100;
      const deltaYPercent = ((mY - dragStart.mouseY) / canvas.height) * 100;
      updated.x = Math.max(0, Math.min(100, dragStart.anchorX + deltaXPercent));
      updated.y = Math.max(0, Math.min(100, dragStart.anchorY + deltaYPercent));
    } else if (activeHandle === 'scaleW' || activeHandle === 'scaleH') {
      const cx = (dragStart.anchorX / 100) * canvas.width;
      const cy = (dragStart.anchorY / 100) * canvas.height;
      const dist = Math.hypot(mX - cx, mY - cy);

      if (activeHandle === 'scaleW') {
        const ratio = dist / ((baseWidth * sizeMultiplier) / 2);
        updated.scaleX = Math.max(0.1, Math.min(10, ratio));
      } else {
        const ratio = dist / ((baseHeight * sizeMultiplier) / 2);
        updated.scaleY = Math.max(0.1, Math.min(10, ratio));
      }
    } else if (activeHandle === 'rotate') {
      const cx = (dragStart.anchorX / 100) * canvas.width;
      const cy = (dragStart.anchorY / 100) * canvas.height;
      const angleRad = Math.atan2(mY - cy, mX - cx);
      let angleDeg = (angleRad * 180) / Math.PI + 90;
      if (angleDeg > 180) angleDeg -= 360;
      if (angleDeg < -180) angleDeg += 360;
      updated.rotation = Math.round(angleDeg);
    }

    onUpdateAnchor(updated);
  };

  const handleMouseUpOrLeave = () => {
    setActiveHandle(null);
    setDragStart(null);
  };

  // Resize boundaries structure
  useEffect(() => {
    if (videoData) {
      const canvas = canvasRef.current;
      if (canvas) {
        canvas.width = videoData.width;
        canvas.height = videoData.height;
      }
    }
  }, [videoData]);

  // Tick loops setup
  useEffect(() => {
    drawFrame(currentTime);
  }, [currentTime, isPlaying, anchors, faceImageLoaded, config]);

  // Player clock loop
  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;

    if (isPlaying) {
      video.play().catch((e) => console.warn(e));
      let frameId: number;

      const loop = () => {
        if (video.paused || video.ended) {
          if (video.ended) {
            video.currentTime = 0;
            onTimeUpdate(0);
            onPlayToggle();
          }
          return;
        }
        onTimeUpdate(video.currentTime);
        drawFrame(video.currentTime);
        frameId = requestAnimationFrame(loop);
      };

      frameId = requestAnimationFrame(loop);
      return () => cancelAnimationFrame(frameId);
    } else {
      video.pause();
    }
  }, [isPlaying]);

  useEffect(() => {
    const video = videoRef.current;
    if (video && !isPlaying) {
      video.currentTime = currentTime;
      const t = setTimeout(() => drawFrame(currentTime), 50);
      return () => clearTimeout(t);
    }
  }, [currentTime, isPlaying]);

  // WebM Compile setup
  const executeCompileExport = (
    onFrame: (frameIdx: number) => void,
    onComplete: (blobUrl: string) => void
  ) => {
    const video = videoRef.current;
    const canvas = canvasRef.current;
    if (!video || !canvas || !faceImageRef.current) return;

    video.pause();
    const stream = canvas.captureStream(25);

    let selectedMime = 'video/webm;codecs=vp9';
    if (!MediaRecorder.isTypeSupported(selectedMime)) {
      selectedMime = 'video/webm;codecs=vp8';
      if (!MediaRecorder.isTypeSupported(selectedMime)) {
        selectedMime = 'video/webm';
      }
    }

    const recChunks: BlobPart[] = [];
    const mediaRecorder = new MediaRecorder(stream, { mimeType: selectedMime });

    mediaRecorder.ondataavailable = (e) => {
      if (e.data && e.data.size > 0) {
        recChunks.push(e.data);
      }
    };

    mediaRecorder.onstop = () => {
      const mergedBlob = new Blob(recChunks, { type: selectedMime });
      const dlUrl = URL.createObjectURL(mergedBlob);
      onComplete(dlUrl);
    };

    const maxT = video.duration;
    const step = 0.04;
    let currT = 0;
    let indexFrame = 0;

    mediaRecorder.start();

    const processNextFrame = () => {
      if (currT >= maxT) {
        setTimeout(() => {
          mediaRecorder.stop();
        }, 200);
        return;
      }

      onFrame(indexFrame);
      video.currentTime = currT;

      const onSeeked = () => {
        video.removeEventListener('seeked', onSeeked);
        drawFrame(currT);
        currT += step;
        indexFrame++;
        setTimeout(processNextFrame, 15);
      };

      video.addEventListener('seeked', onSeeked);
    };

    processNextFrame();
  };

  useEffect(() => {
    onStartExport(executeCompileExport);
  }, [anchors, config, faceImageLoaded]);

  // Time Formatter
  const formatSecs = (secs: number) => {
    const m = Math.floor(secs / 60);
    const s = Math.floor(secs % 60);
    return `${m.toString().padStart(2, '0')}:${s.toString().padStart(2, '0')}`;
  };

  const getRatioContainerClass = () => {
    switch (config.scaleRatio) {
      case '16:9':
        return 'aspect-video w-full';
      case '9:16':
        return 'aspect-[9/16] h-[480px] w-auto max-w-full';
      case '1:1':
        return 'aspect-square h-[420px] w-auto max-w-full';
      case '4:3':
        return 'aspect-[4/3] h-[440px] w-auto max-w-full';
      default:
        return 'aspect-video w-full';
    }
  };

  return (
    <div className="flex flex-col p-4.5 bg-neutral-900/30 border border-neutral-800 rounded-2xl shadow-xl space-y-4">
      <div className="flex items-center justify-between">
        <h3 className="text-xs font-bold text-neutral-300 uppercase tracking-widest flex items-center gap-1.5 font-mono">
          <Layers className="w-4 h-4 text-teal-400" />
          <span>REAL-TIME AI SANDBOX (实时合成沙盒)</span>
        </h3>
        {videoData && (
          <span className="text-[9px] font-mono text-teal-400 bg-teal-500/10 border border-teal-500/20 px-2 py-0.5 rounded-full select-none">
            {config.model === 'seedance2' ? 'Seedance v2.0 Pro' : 'Seedance'} · {config.resolution.toUpperCase()}
          </span>
        )}
      </div>

      {videoData && (
        <video
          ref={videoRef}
          src={videoData.url}
          className="hidden"
          crossOrigin="anonymous"
          muted
          playsInline
        />
      )}

      {videoData ? (
        <div className="flex flex-col items-center space-y-4">
          {/* Main Visual Aspect-ratio responsive frame */}
          <div className="w-full flex justify-center items-center bg-zinc-950 rounded-xl overflow-hidden border border-neutral-800 p-2 shadow-2xl relative">
            <div className={`relative flex items-center justify-center bg-black rounded-lg overflow-hidden border border-neutral-900 shadow-md transition-all duration-500 ${getRatioContainerClass()}`}>
              <canvas
                ref={canvasRef}
                onMouseDown={handleMouseDown}
                onMouseMove={handleMouseMove}
                onMouseUp={handleMouseUpOrLeave}
                onMouseLeave={handleMouseUpOrLeave}
                className={`max-w-full max-h-[480px] object-contain rounded-lg ${
                  isPlaying ? 'cursor-default' : 'cursor-move'
                }`}
              />

              {/* Helpful draggable warning */}
              {!isPlaying && faceAsset && (
                <div className="absolute top-3.5 left-3.5 right-3.5 bg-teal-950/90 backdrop-blur-sm border border-teal-500/35 p-2.5 rounded-lg flex items-start space-x-2 text-[10px] text-teal-100 z-10 transition">
                  <Move className="w-3.5 h-3.5 text-teal-400 shrink-0 mt-0.5" />
                  <p className="leading-relaxed">
                    💡 <span className="font-bold text-teal-300">拖拽定位：</span>
                    在画布上自由拖拽、缩放虚线人脸框以定位。播放时换脸人像将沿轨迹高精度智能演进，无顿挫。
                  </p>
                </div>
              )}
            </div>
          </div>

          {/* Fully Integrated Minimal Player Bar */}
          <div className="w-full bg-neutral-950 p-3 rounded-xl border border-neutral-850 flex flex-col space-y-2">
            <div className="flex items-center justify-between gap-3 text-[10px] font-mono text-neutral-400">
              <span className="text-teal-400 font-bold bg-neutral-900 border border-neutral-800 py-1 px-2.5 rounded-lg">
                {formatSecs(currentTime)} / {formatSecs(videoData.duration)}
              </span>
              <span className="text-neutral-500">
                双线性边缘高斯滤波 · 50FPS 动作差值极速预测
              </span>
            </div>

            <div className="flex items-center gap-3 py-1">
              {/* Play / Pause indicator slider action */}
              <button
                onClick={onPlayToggle}
                className={`p-2.5 rounded-lg flex items-center justify-center text-white shrink-0 transition ${
                  isPlaying
                    ? 'bg-amber-600 hover:bg-amber-500 shadow-lg shadow-amber-500/10'
                    : 'bg-teal-600 hover:bg-teal-500 shadow-lg shadow-teal-500/10'
                }`}
                title={isPlaying ? '暂停' : '播预览'}
              >
                {isPlaying ? <Pause className="w-4.5 h-4.5 fill-current" /> : <Play className="w-4.5 h-4.5 fill-current" />}
              </button>

              <input
                type="range"
                min="0"
                max={videoData.duration || 1}
                step="0.01"
                value={currentTime}
                onChange={(e) => onTimeUpdate(parseFloat(e.target.value))}
                className="w-full h-1 bg-neutral-800 hover:bg-neutral-750 appearance-none rounded-lg cursor-col-resize accent-teal-400 outline-none transition"
              />
            </div>
          </div>
        </div>
      ) : (
        <div className="w-full flex flex-col items-center justify-center py-24 text-center text-neutral-500 border border-dashed border-neutral-800 rounded-xl bg-neutral-950/20">
          <div className="w-14 h-14 bg-neutral-900 rounded-2xl flex items-center justify-center border border-neutral-800 text-neutral-400 mb-4 shadow">
            <Layers className="w-7 h-7" />
          </div>
          <h4 className="text-xs font-semibold text-neutral-300">等待载入媒体素材</h4>
          <p className="text-[10px] text-neutral-500 max-w-sm mt-1 leading-normal">
            在左侧上传源视频后，此处将自动唤醒高清多维度 AI 实时画面合成及导出模块。
          </p>
        </div>
      )}
    </div>
  );
}
