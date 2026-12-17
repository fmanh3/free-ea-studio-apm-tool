export type LlmProviderMode = "vertex" | "openai-compatible" | "disabled";

export interface LlmGenerateInput {
  systemInstructions: string;
  prompt: string;
  maxOutputTokens?: number;
  temperature?: number;
}

export interface LlmProvider {
  readonly mode: LlmProviderMode;
  generateArchitectureReply: (input: LlmGenerateInput) => Promise<string | null>;
}

export interface LlmProviderOptions {
  mode?: LlmProviderMode | string;
  nodeEnv?: string;
  googleCloudProject?: string;
  gcpRegion?: string;
  vertexModel?: string;
  vertexGenerateFn?: (input: {
    projectId: string;
    region: string;
    modelName: string;
    promptText: string;
    maxOutputTokens: number;
    temperature: number;
  }) => Promise<string | null>;
  openAiBaseUrl?: string;
  openAiApiKey?: string;
  openAiModel?: string;
  fetchImpl?: typeof fetch;
}

interface OpenAiChatCompletionResponse {
  choices?: Array<{
    message?: {
      content?: string;
    };
  }>;
}

function normalizeProviderMode(rawMode: string | undefined): LlmProviderMode | undefined {
  const normalized = (rawMode || "").trim().toLowerCase();
  if (normalized === "vertex" || normalized === "openai-compatible" || normalized === "disabled") {
    return normalized;
  }
  return undefined;
}

function validateBaseUrl(rawUrl: string): string {
  const parsed = new URL(rawUrl);
  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
    throw new Error("OPENAI_BASE_URL måste använda http eller https.");
  }
  let normalized = parsed.toString();
  while (normalized.endsWith("/")) {
    normalized = normalized.slice(0, -1);
  }
  return normalized;
}

async function defaultVertexGenerate(input: {
  projectId: string;
  region: string;
  modelName: string;
  promptText: string;
  maxOutputTokens: number;
  temperature: number;
}): Promise<string | null> {
  const { VertexAI } = await import("@google-cloud/vertexai");
  const vertexAI = new VertexAI({ project: input.projectId, location: input.region });
  const generativeModel = vertexAI.getGenerativeModel({
    model: input.modelName,
    generationConfig: {
      maxOutputTokens: input.maxOutputTokens,
      temperature: input.temperature
    }
  });
  const response = await generativeModel.generateContent({
    contents: [{ role: "user", parts: [{ text: input.promptText }] }]
  });
  const text = response.response.candidates?.[0]?.content?.parts?.[0]?.text;
  return typeof text === "string" && text.trim() ? text : null;
}

/**
 * Moln- och AI-portabilitetsadapter för AURA Copilot (ADR 0012).
 * Stödjer `vertex`, `openai-compatible` samt `disabled` med deterministisk lokal fallback.
 */
export function createLlmProvider(options: LlmProviderOptions = {}): LlmProvider {
  const nodeEnv = options.nodeEnv ?? process.env.NODE_ENV;
  const googleCloudProject = options.googleCloudProject ?? process.env.GOOGLE_CLOUD_PROJECT ?? "";
  const hasGcpCredentials = Boolean(
    googleCloudProject || process.env.GOOGLE_APPLICATION_CREDENTIALS || nodeEnv === "production"
  );

  const explicitMode = normalizeProviderMode(
    options.mode !== undefined ? String(options.mode) : process.env.LLM_PROVIDER
  );
  const mode: LlmProviderMode = explicitMode ?? (hasGcpCredentials ? "vertex" : "disabled");

  if (mode === "disabled") {
    return {
      mode: "disabled",
      generateArchitectureReply: async () => null
    };
  }

  if (mode === "openai-compatible") {
    const rawBaseUrl = (options.openAiBaseUrl ?? process.env.OPENAI_BASE_URL ?? "").trim();
    const apiKey = (options.openAiApiKey ?? process.env.OPENAI_API_KEY ?? "").trim();
    const modelName = (options.openAiModel ?? process.env.OPENAI_MODEL ?? "gpt-4o-mini").trim();
    const fetchFn = options.fetchImpl ?? fetch;

    if (!rawBaseUrl) {
      return {
        mode: "openai-compatible",
        generateArchitectureReply: async () => null
      };
    }

    const endpointUrl = `${validateBaseUrl(rawBaseUrl)}/chat/completions`;

    return {
      mode: "openai-compatible",
      generateArchitectureReply: async input => {
        try {
          const headers: Record<string, string> = {
            "Content-Type": "application/json"
          };
          if (apiKey) {
            headers.Authorization = `Bearer ${apiKey}`;
          }

          const res = await fetchFn(endpointUrl, {
            method: "POST",
            headers,
            body: JSON.stringify({
              model: modelName,
              max_tokens: input.maxOutputTokens ?? 1000,
              temperature: input.temperature ?? 0.3,
              messages: [
                { role: "system", content: input.systemInstructions },
                { role: "user", content: input.prompt }
              ]
            })
          });

          if (!res.ok) {
            console.warn(`[COPILOT] OpenAI-compatible provider returned HTTP ${res.status}; falling back to local simulation.`);
            return null;
          }

          const body = (await res.json()) as OpenAiChatCompletionResponse;
          const content = body.choices?.[0]?.message?.content;
          return typeof content === "string" && content.trim() ? content : null;
        } catch (err: unknown) {
          console.warn(
            "[COPILOT] OpenAI-compatible provider failed; falling back to local simulation:",
            err instanceof Error ? err.message : String(err)
          );
          return null;
        }
      }
    };
  }

  const projectId = googleCloudProject || "joakim-hansson-lab";
  const region = options.gcpRegion ?? process.env.GCP_REGION ?? "europe-west1";
  const modelName = options.vertexModel ?? process.env.VERTEX_AI_MODEL ?? "gemini-2.5-flash";
  const generateFn = options.vertexGenerateFn ?? defaultVertexGenerate;

  return {
    mode: "vertex",
    generateArchitectureReply: async input => {
      try {
        const promptText = `${input.systemInstructions}\n\nAnvändarens fråga: "${input.prompt}"\nSvara nu:`;
        return await generateFn({
          projectId,
          region,
          modelName,
          promptText,
          maxOutputTokens: input.maxOutputTokens ?? 1000,
          temperature: input.temperature ?? 0.3
        });
      } catch (err: unknown) {
        console.warn(
          "[COPILOT] Vertex AI generation failed, falling back to local simulation:",
          err instanceof Error ? err.message : String(err)
        );
        return null;
      }
    }
  };
}
