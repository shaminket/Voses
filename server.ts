import "dotenv/config";
import express from "express";
import type { Request, Response } from "express";
import path from "path";
import { fileURLToPath } from "url";
import { GoogleGenAI } from "@google/genai";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT || 3000);
const isProduction = process.env.NODE_ENV === "production";

type VoiceStyleId = "whisper" | "soft" | "calm";

interface VoiceStyleConfig {
  voiceName: "Zephyr" | "Kore" | "Charon";
  stylePrompt: string;
}

const VOICE_STYLE_MAP: Record<VoiceStyleId, VoiceStyleConfig> = {
  whisper: {
    voiceName: "Zephyr",
    stylePrompt:
      "Intimate, very soft ASMR close-mic whisper in Spanish, airy and breathy, slow delicate cadence, gentle soothing pauses, warm personal closeness",
  },
  soft: {
    voiceName: "Kore",
    stylePrompt:
      "Soft, velvety, unhurried ASMR speaking voice in Spanish, low gentle volume, unhurried rhythmic pauses between phrases, comforting and tender",
  },
  calm: {
    voiceName: "Charon",
    stylePrompt:
      "Calm, serene, deeply tranquil meditative voice in Spanish, steady peaceful tone, slow reassuring delivery ideal for deep relaxation and sleep",
  },
};

function getGeminiClient(): GoogleGenAI | null {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || apiKey === "MY_GEMINI_API_KEY") {
    return null;
  }
  return new GoogleGenAI({
    apiKey,
    apiVersion: "v1beta",
    httpOptions: {
      headers: {
        "User-Agent": "aistudio-build",
      },
    },
  });
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function extractStatusCode(err: unknown): number {
  if (typeof err === "object" && err !== null) {
    const record = err as Record<string, unknown>;
    if (typeof record.status === "number") return record.status;
    if (typeof record.code === "number") return record.code;
  }
  return 500;
}

function extractErrorMessage(err: unknown): string {
  if (err instanceof Error) return err.message;
  return String(err);
}

async function callTtsModel(
  ai: GoogleGenAI,
  model: "gemini-3.8-flash-tts" | "gemini-3.8-flash-lite-tts",
  text: string,
  style: VoiceStyleConfig
): Promise<{ audioBase64: string; mimeType: string }> {
  const response = await ai.models.generateContent({
    model,
    contents: [
      {
        role: "user",
        parts: [
          {
            text,
            speechMetadata: {
              style: style.stylePrompt,
            },
          },
        ],
      },
    ],
    config: {
      responseModalities: ["AUDIO"],
      speechConfig: {
        voiceConfig: {
          prebuiltVoiceConfig: { voiceName: style.voiceName },
        },
      },
    },
  });

  const part = response.candidates?.[0]?.content?.parts?.[0];
  const inlineData = part?.inlineData;
  if (!inlineData?.data) {
    throw new Error("El servicio de voz no devolvió datos de audio.");
  }

  return {
    audioBase64: inlineData.data,
    mimeType: inlineData.mimeType || "audio/wav",
  };
}

async function synthesizeAsmrSpeech(
  ai: GoogleGenAI,
  text: string,
  style: VoiceStyleConfig
): Promise<{ audioBase64: string; mimeType: string }> {
  let lastError: unknown;
  const maxAttempts = 2;

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      return await callTtsModel(ai, "gemini-3.8-flash-tts", text, style);
    } catch (err) {
      lastError = err;
      const status = extractStatusCode(err);
      const isRetryable = status === 429 || status === 500 || status === 503 || status === 504;
      if (!isRetryable || attempt === maxAttempts) {
        break;
      }
      await sleep(500 * Math.pow(2, attempt - 1));
    }
  }

  // Try general TTS model if primary model returned 400/404/5xx
  const primaryStatus = extractStatusCode(lastError);
  if (primaryStatus === 400 || primaryStatus === 404 || primaryStatus >= 500) {
    try {
      return await callTtsModel(ai, "gemini-3.8-flash-lite-tts", text, style);
    } catch (fallbackErr) {
      console.error("[/api/tts] Fallback error:", extractStatusCode(fallbackErr), extractErrorMessage(fallbackErr));
      throw lastError;
    }
  }

  throw lastError;
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: "1mb" }));

  app.post("/api/tts", async (req: Request, res: Response) => {
    const body = req.body as { text?: unknown; voiceStyle?: unknown };
    const rawText = typeof body.text === "string" ? body.text.trim() : "";
    const rawStyle = typeof body.voiceStyle === "string" ? body.voiceStyle : "whisper";

    if (!rawText) {
      res.status(400).json({ error: "Escribe o pega un guion antes de reproducir." });
      return;
    }

    if (rawText.length > 4000) {
      res.status(400).json({
        error: "El guion supera el límite de 4000 caracteres. Divide el texto en una sesión más corta.",
      });
      return;
    }

    if (!(rawStyle in VOICE_STYLE_MAP)) {
      res.status(400).json({ error: "Estilo de voz no reconocido." });
      return;
    }

    const ai = getGeminiClient();
    if (!ai) {
      res.status(503).json({
        error:
          "No se detectó la clave de Gemini en el servidor. Configura GEMINI_API_KEY en Settings > Secrets.",
      });
      return;
    }

    const voiceStyle = rawStyle as VoiceStyleId;
    const styleConfig = VOICE_STYLE_MAP[voiceStyle];

    try {
      const result = await synthesizeAsmrSpeech(ai, rawText, styleConfig);
      res.json(result);
    } catch (err) {
      const status = extractStatusCode(err);
      const message = extractErrorMessage(err);
      console.error("[/api/tts] Error:", status, message);

      if (status === 403 || status === 401 || message.includes("API_KEY_INVALID")) {
        res.status(status).json({
          error:
            "La clave de Gemini no es válida o no tiene permisos. Revísala en Settings > Secrets.",
        });
        return;
      }

      if (status === 429 || message.includes("RESOURCE_EXHAUSTED")) {
        res.status(429).json({
          error:
            "Se alcanzó el límite temporal de solicitudes de síntesis de voz. Espera unos segundos e inténtalo de nuevo.",
        });
        return;
      }

      res.status(502).json({
        error: "No se pudo generar el audio en este momento. Inténtalo de nuevo en unos segundos.",
      });
    }
  });

  if (!isProduction) {
    const { createServer: createViteServer } = await import("vite");
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, "dist");
    app.use(express.static(distPath));
    app.get("/{*splat}", (_req: Request, res: Response) => {
      res.sendFile(path.join(distPath, "index.html"));
    });
  }

  app.listen(PORT, "0.0.0.0", () => {
    console.log(`Susurro ASMR Studio server running on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error("Failed to start server:", err);
  process.exit(1);
});
