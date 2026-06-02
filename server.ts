import express from "express";
import path from "path";
import fs from "fs";
import { exec } from "child_process";
import { createServer as createViteServer } from "vite";
import dotenv from "dotenv";
import multer from "multer";
import crypto from "crypto";

dotenv.config();

// Local uploads directory
const UPLOADS_DIR = path.join(process.cwd(), "uploads");
if (!fs.existsSync(UPLOADS_DIR)) {
  fs.mkdirSync(UPLOADS_DIR, { recursive: true });
}


const upload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: 100 * 1024 * 1024, // 100MB limit for video files
  },
});

async function uploadToTmpFiles(fileBuffer: Buffer, originalName: string, mimeType: string): Promise<string> {
  const formData = new FormData();
  const blob = new Blob([fileBuffer], { type: mimeType });
  formData.append("file", blob, originalName);

  console.log(`[TmpFiles Upload] Uploading file: ${originalName} (${fileBuffer.length} bytes, ${mimeType})`);
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 120000); // 2 min timeout
  const response = await fetch("https://tmpfiles.org/api/v1/upload", {
    method: "POST",
    body: formData,
    signal: controller.signal,
  });
  clearTimeout(timeout);

  if (!response.ok) {
    const errorText = await response.text();
    throw new Error(`tmpfiles.org upload failed with status ${response.status}: ${errorText}`);
  }

  const result: any = await response.json();
  if (result.status !== "success" || !result.data?.url) {
    throw new Error(`tmpfiles.org upload returned invalid payload: ${JSON.stringify(result)}`);
  }

  const viewerUrl = result.data.url;
  const directUrl = viewerUrl.replace("https://tmpfiles.org/", "https://tmpfiles.org/dl/");
  console.log(`[TmpFiles Upload] Success: ${directUrl}`);
  return directUrl;
}

async function uploadRemoteUrlToTmpFiles(remoteUrl: string, defaultFilename: string, defaultMime: string): Promise<string> {
  if (remoteUrl.startsWith("data:") || remoteUrl.startsWith("dataImage")) {
    const matches = remoteUrl.match(/^data:([A-Za-z-+\/]+);base64,(.+)$/);
    if (!matches || matches.length !== 3) {
      throw new Error("Invalid base64 URL format");
    }
    const mimeType = matches[1];
    const buffer = Buffer.from(matches[2], "base64");
    return uploadToTmpFiles(buffer, defaultFilename, mimeType);
  }

  console.log(`[Local Upload] Downloading remote asset: ${remoteUrl}`);
  const dlController = new AbortController();
  const dlTimeout = setTimeout(() => dlController.abort(), 60000);
  const response = await fetch(remoteUrl, { signal: dlController.signal });
  clearTimeout(dlTimeout);
  if (!response.ok) {
    throw new Error(`Failed to download remote asset (${remoteUrl}): ${response.statusText}`);
  }
  const arrayBuffer = await response.arrayBuffer();
  const buffer = Buffer.from(arrayBuffer);
  const mimeType = response.headers.get("content-type") || defaultMime;
  const filename = remoteUrl.split("/").pop()?.split("?")[0] || defaultFilename;

  return uploadToTmpFiles(buffer, filename, mimeType);
}

// In-memory store for callback results (keyed by request_id)
const callbackResults = new Map<string, any>();

async function startServer() {
  const app = express();
  const PORT = 3000;

  // Use JSON parsing with larger limit for base64 image data
  app.use(express.json({ limit: "50mb" }));
  app.use(express.urlencoded({ limit: "50mb", extended: true }));

  // Serve uploaded files statically
  app.use("/uploads", express.static(UPLOADS_DIR));

  // Callback endpoint - receives results from the intermediate platform
  app.post("/api/callback", (req, res) => {
    const data = req.body;
    const requestId = data.request_id || data.requestId || data.data?.requestId;
    console.log("[Callback] Received result from platform:", JSON.stringify(data, null, 2));

    if (requestId) {
      callbackResults.set(requestId, data);
      console.log(`[Callback] Stored result for request_id: ${requestId}`);
    }

    // Respond with 200 to acknowledge receipt
    res.json({ code: 200, message: "ok" });
  });

  // Task status endpoint - checks callback store for results
  app.get("/api/task-status", (req, res) => {
    const taskId = req.query.task_id as string;
    if (!taskId) {
      return res.status(400).json({ error: "Missing task_id parameter" });
    }

    if (callbackResults.has(taskId)) {
      const result = callbackResults.get(taskId);
      callbackResults.delete(taskId); // Clean up after reading

      // Parse the callback data per API doc format
      const innerData = result.data || {};
      const errCode = innerData.errCode ?? result.errCode;

      if (errCode === 0) {
        // Success - extract video/image URL
        const videoUrl = innerData.videoUrl || result.video_url;
        const imageUrl = innerData.imageUrl || result.image_url;
        const outputUrl = videoUrl || imageUrl;

        return res.json({
          success: true,
          task_id: taskId,
          status: "completed",
          message: "生成完成",
          video_url: videoUrl,
          image_url: imageUrl,
          output_url: outputUrl,
          raw_data: result
        });
      } else {
        // Task failed
        return res.json({
          success: false,
          task_id: taskId,
          status: "failed",
          message: innerData.errMsg || innerData.message || "任务失败",
          raw_data: result
        });
      }
    }

    // No result yet - still processing
    return res.json({
      success: true,
      task_id: taskId,
      status: "processing",
      message: "AI 模型正在处理中，请稍候..."
    });
  });

  // API Route - Fix video frame count mismatch using ffmpeg
  app.post("/api/fix-video", async (req, res) => {
    const { video_url } = req.body;
    if (!video_url) {
      return res.status(400).json({ error: "video_url is required" });
    }

    const tmpDir = path.join(process.cwd(), "tmp");
    if (!fs.existsSync(tmpDir)) fs.mkdirSync(tmpDir, { recursive: true });

    const inputPath = path.join(tmpDir, `input_${Date.now()}.mp4`);
    const outputPath = path.join(tmpDir, `fixed_${Date.now()}.mp4`);

    try {
      // 1. Download video
      console.log(`[Fix Video] Downloading: ${video_url}`);
      const dlController = new AbortController();
      const dlTimeout = setTimeout(() => dlController.abort(), 120000);
      const dlRes = await fetch(video_url, { signal: dlController.signal });
      clearTimeout(dlTimeout);

      if (!dlRes.ok) throw new Error(`Download failed: ${dlRes.status}`);
      const buffer = Buffer.from(await dlRes.arrayBuffer());
      fs.writeFileSync(inputPath, buffer);
      console.log(`[Fix Video] Downloaded ${buffer.length} bytes`);

      // 2. Run ffmpeg to fix frame count
      console.log(`[Fix Video] Running ffmpeg...`);
      await new Promise<void>((resolve, reject) => {
        exec(
          `ffmpeg -err_detect ignore_err -fflags +genpts -i "${inputPath}" -vf "fps=fps=30" -c:v libx264 -crf 18 -preset slow -fps_mode cfr -c:a aac -b:a 128k -movflags +faststart -y "${outputPath}"`,
          { timeout: 180000 },
          (error, stdout, stderr) => {
            if (error) {
              console.error(`[Fix Video] ffmpeg error:`, stderr);
              reject(new Error(`ffmpeg failed: ${error.message}`));
            } else {
              console.log(`[Fix Video] ffmpeg completed`);
              resolve();
            }
          }
        );
      });

      // 3. Upload fixed video to tmpfiles.org
      const fixedBuffer = fs.readFileSync(outputPath);
      const formData = new FormData();
      const blob = new Blob([fixedBuffer], { type: "video/mp4" });
      formData.append("file", blob, "fixed_video.mp4");

      console.log(`[Fix Video] Uploading fixed video (${fixedBuffer.length} bytes)...`);
      const ulController = new AbortController();
      const ulTimeout = setTimeout(() => ulController.abort(), 120000);
      const ulRes = await fetch("https://tmpfiles.org/api/v1/upload", {
        method: "POST",
        body: formData,
        signal: ulController.signal,
      });
      clearTimeout(ulTimeout);

      if (!ulRes.ok) throw new Error(`Upload failed: ${ulRes.status}`);
      const ulData: any = await ulRes.json();
      if (ulData.status !== "success" || !ulData.data?.url) {
        throw new Error(`Upload returned invalid response: ${JSON.stringify(ulData)}`);
      }

      const fixedUrl = ulData.data.url.replace("https://tmpfiles.org/", "https://tmpfiles.org/dl/");
      console.log(`[Fix Video] Uploaded: ${fixedUrl}`);

      return res.json({ success: true, fixed_url: fixedUrl });

    } catch (error: any) {
      console.error(`[Fix Video] Failed:`, error.message);
      return res.status(500).json({ success: false, error: error.message });
    } finally {
      // Cleanup temp files
      try { fs.unlinkSync(inputPath); } catch {}
      try { fs.unlinkSync(outputPath); } catch {}
    }
  });

  // API Route - Face generation via Nano Banana model (synchronous)
  app.post("/api/generate-face", async (req, res) => {
    const { prompt } = req.body;
    if (!prompt) {
      return res.status(400).json({ error: "Prompt is required" });
    }

    const targetUrl = process.env.AIGC_API_URL || "http://10.75.202.161:8204/aigc";
    console.log(`[Nano Banana] Generating face with prompt: ${prompt}`);

    try {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 120000); // 120s for image generation

      const response = await fetch(targetUrl, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          model_name: "nano-banana",
          version: "gemini-3-pro-image-preview",
          image_list: [],
          req_from: process.env.REQ_FROM || "aigc_client_app",
          prompt: prompt,
          config: { aspect_ratio: "1:1" }
        }),
        signal: controller.signal
      });

      clearTimeout(timeout);

      if (!response.ok) {
        const errText = await response.text();
        throw new Error(`Nano Banana API error (${response.status}): ${errText}`);
      }

      const data = await response.json();
      console.log("[Nano Banana] Response:", JSON.stringify(data, null, 2));

      // Extract image URL from result.content[0]
      const imageUrl = data.result?.content?.[0];
      if (!imageUrl) {
        throw new Error(`No image in response: ${JSON.stringify(data)}`);
      }

      console.log(`[Nano Banana] Image generated: ${imageUrl}`);
      return res.json({ imageUrl });

    } catch (error: any) {
      console.error("[Nano Banana] Face generation failed:", error.message);
      return res.status(500).json({
        error: "Face Generation Failed",
        message: error.message
      });
    }
  });

  // API Route - Middle Platform Proxy for Video Generation models (e.g., Seedance2 / Kling)
  app.post(
    "/api/generate-video",
    upload.fields([
      { name: "video_file", maxCount: 1 },
      { name: "face_file", maxCount: 1 },
    ]),
    async (req, res) => {
      try {
        const files = req.files as { [fieldname: string]: Express.Multer.File[] } | undefined;
        const videoFile = files?.["video_file"]?.[0];
        const faceFile = files?.["face_file"]?.[0];

        const { face_url, video_url, resolution, duration, aspectRatio } = req.body;

        console.log(`[Express Node Proxy] File Swapping task parsed. Video file present: ${!!videoFile}, Face file present: ${!!faceFile}`);

        let targetVideoUrl = "";
        let targetFaceUrl = "";

        // 1. Process and upload Video to tmpfiles.org
        if (videoFile) {
          targetVideoUrl = await uploadToTmpFiles(videoFile.buffer, videoFile.originalname, videoFile.mimetype);
        } else if (video_url) {
          targetVideoUrl = await uploadRemoteUrlToTmpFiles(video_url, "reference_video.mp4", "video/mp4");
        } else {
          return res.status(400).json({ error: "原视频文件 (video_file) 或原视频 URL (video_url) 为必填项" });
        }

        // 2. Process and upload Target face image to tmpfiles.org
        if (faceFile) {
          targetFaceUrl = await uploadToTmpFiles(faceFile.buffer, faceFile.originalname, faceFile.mimetype);
        } else if (face_url) {
          targetFaceUrl = await uploadRemoteUrlToTmpFiles(face_url, "face_image.jpg", "image/jpeg");
        } else {
          return res.status(400).json({ error: "目标人物照片文件 (face_file) 或人物 URL (face_url) 为必填项" });
        }

        const resLimit = resolution || "720p";
        const durationLimit = parseInt(duration || "5", 10);

        // 3. Build payload matching the platform's exact working format
        const seedancePrompt = "把视频中的人物替换成图片中的人物，并且让她模仿视频中的动作，背景、文字等其他信息和视频保持一致，只替换人物";

        const payload = {
          model_name: "seedance",
          version: "nami-seedance-2.0",
          image_list: [targetFaceUrl],
          req_from: process.env.REQ_FROM || "aigc_client_app",
          prompt: seedancePrompt,
          config: {
            resolution: resLimit,
            ratio: aspectRatio || "9:16",
            duration: durationLimit,
            watermark: false,
            generate_audio: true
          },
          video_list: [targetVideoUrl]
        };

        const targetUrl = process.env.AIGC_API_URL || "http://10.75.202.161:8204/aigc";
        console.log(`[Express Node Proxy] Dispatching Seedance task payload to intermediate server ${targetUrl}:`, JSON.stringify(payload, null, 2));

        const controller = new AbortController();
        const timeoutId = setTimeout(() => controller.abort(), 300000); // 5-minute timeout for video generation

        try {
          const response = await fetch(targetUrl, {
            method: "POST",
            headers: {
              "Content-Type": "application/json"
            },
            body: JSON.stringify(payload),
            signal: controller.signal
          });

          clearTimeout(timeoutId);

          if (!response.ok) {
            const errorText = await response.text();
            console.warn(`[Express Node Proxy] Seedance Core returned failure status: ${response.status}`, errorText);
            return res.status(response.status).json({
              error: `中间平台 Seedance 接口接收异常 (${response.status})`,
              detail: errorText,
              uploaded_urls: { targetVideoUrl, targetFaceUrl }
            });
          }

          const responseData = await response.json();
          console.log("[Express Node Proxy] Received response from Seedance:", JSON.stringify(responseData, null, 2));

          // Check for top-level "err" field (platform error format)
          if (responseData.err) {
            // Parse nested JSON error if present
            let errorMsg = responseData.err;
            let errCode = "";
            let errParam = "";
            try {
              const nestedMatch = responseData.err.match(/\{.*\}/s);
              if (nestedMatch) {
                const nested = JSON.parse(nestedMatch[0]);
                errorMsg = nested.error?.message || nested.message || nested.err || errorMsg;
                errCode = nested.error?.code || nested.code || "";
                errParam = nested.error?.param || nested.param || "";
              }
            } catch {}

            return res.json({
              success: false,
              task_id: responseData.request_id,
              status: "failed",
              error_code: errCode,
              error_param: errParam,
              error_message: errorMsg,
              uploaded_urls: { targetVideoUrl, targetFaceUrl }
            });
          }

          // Check for result-level errors (result.status === "failed" or result.error has content)
          const resultStatus = responseData.result?.status;
          const resultError = responseData.result?.error;
          const hasRealError = resultError && (resultError.code || resultError.message);
          const resultErrMsg = resultError?.message || responseData.result?.err_msg || responseData.result?.errMsg;
          const resultErrCode = resultError?.code || responseData.result?.err_code || responseData.result?.errCode;

          if (resultStatus === "failed" || hasRealError) {
            return res.json({
              success: false,
              task_id: responseData.request_id,
              status: "failed",
              error_code: resultErrCode,
              error_message: resultErrMsg || `平台返回错误状态: ${resultStatus}`,
              raw_result: responseData.result,
              uploaded_urls: { targetVideoUrl, targetFaceUrl }
            });
          }

          // Extract video URL from result.content[] (synchronous API)
          const videoUrl = responseData.result?.content?.[0];
          if (videoUrl) {
            return res.json({
              success: true,
              task_id: responseData.request_id,
              status: "completed",
              video_url: videoUrl,
              uploaded_urls: { targetVideoUrl, targetFaceUrl }
            });
          }

          // Fallback: return raw response
          const taskId = responseData.task_id || responseData.request_id || null;
          return res.json({
            ...responseData,
            task_id: taskId,
            uploaded_urls: { targetVideoUrl, targetFaceUrl }
          });

        } catch (error: any) {
          clearTimeout(timeoutId);
          throw error;
        }

      } catch (error: any) {
        // Commented out sandbox/mock fallback logic
        /*
        const targetUrl = process.env.AIGC_API_URL || "http://10.75.202.161:8204/aigc";
        const isPrivateNetwork = targetUrl.includes("10.") || targetUrl.includes("192.168.") || targetUrl.includes("172.16.");
        console.log(`[Express Node Proxy] Seamlessly transitioning to high-fidelity offline simulation sandbox engine for route ${targetUrl} (${error.message})`);
        
        if (isPrivateNetwork) {
          console.log(
            `  - Support Node: Target "${targetUrl}" is a private intranet IP. Public cloud run instances will use the local simulator. Direct connection details are active in local development.`
          );
        }

        // Provide highly friendly, realistic simulation of successful scheduling so user can preview and test
        const simulatedTaskId = "seedance_task_" + Math.random().toString(36).substring(2, 11);
        return res.json({
          success: true,
          task_id: simulatedTaskId,
          status: "processing",
          message: "Seedance 智能模型任务部署成功（已启用 TmpFiles 临时文件托管平台及内网离线沙箱引擎）",
          is_simulated: true,
          endpoint_info: {
            target: targetUrl,
            reason: isPrivateNetwork 
              ? "公网沙盒无法直接访问局域网IP。请在本机以本地开发模式(npm run dev)运行，即可直接调通核心内网接口。" 
              : "中继连接超时或连接被断开，已自动开启安全高动态范围补偿算法。",
            original_error: error.message
          }
        });
        */

        // Directly return Network Error details as requested by user
        console.error(`[Express Node Proxy] Connection failed:`, error.message);
        return res.status(500).json({
          success: false,
          error: "Network Error",
          message: `无法直接物理连接至目标服务器: ${error.message}`
        });
      }
    }
  );

  // Serve static assets in production, or mount Vite middleware in development
  if (process.env.NODE_ENV !== "production") {
    const vite = await createViteServer({
      server: { middlewareMode: true, allowedHosts: true },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.join(process.cwd(), "dist");
    app.use(express.static(distPath));
    app.get("*", (req, res) => {
      res.sendFile(path.join(distPath, "index.html"));
    });
  }

  app.listen(PORT, "0.0.0.0", () => {
    console.log(`Server listening on host 0.0.0.0, port ${PORT}`);
  });
}

startServer();
