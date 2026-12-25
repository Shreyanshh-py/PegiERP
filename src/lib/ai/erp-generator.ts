import "server-only";

import Groq from "groq-sdk";
import { GoogleGenAI, Type } from "@google/genai";
import { hasGeminiApiKey, hasGroqApiKey } from "@/lib/env";
import {
  analyzeBusinessRequirements,
  buildDeterministicConfig,
  type AnalysisResult,
  type ClarificationQuestion,
  type OnboardingBusinessInput,
} from "@/lib/ai/blueprint-rules";
import {
  CORE_MODULE_IDS,
  SUPPORTED_ENTITIES,
  validateErpConfig,
  WORKFLOW_ACTIONS,
  WORKFLOW_TRIGGERS,
  type CoreModuleId,
  type ErpConfig,
} from "@/lib/validation/erp-config";

export {
  analyzeBusinessRequirements,
  type AnalysisResult,
  type ClarificationQuestion,
  type OnboardingBusinessInput,
};

export interface GenerationResult {
  config: ErpConfig;
  warnings: string[];
  provider: "groq" | "gemini" | "deterministic";
  model: string;
}

const STRICT_JSON_SCHEMA_MODELS = new Set<string>([
  "openai/gpt-oss-120b",
  "openai/gpt-oss-20b",
  "meta-llama/llama-4-maverick-17b-128e-instruct",
  "meta-llama/llama-4-scout-17b-16e-instruct",
  "moonshotai/kimi-k2-instruct",
]);

function formatProviderError(providerLabel: string, err: unknown): string {
  const raw = err instanceof Error ? err.message : String(err);
  try {
    const parsed = JSON.parse(raw) as {
      error?: { code?: number | string; message?: string };
    };
    if (parsed.error?.message) {
      return `${providerLabel} (${parsed.error.code ?? "error"}): ${parsed.error.message}`;
    }
  } catch {
    // Plain text message
  }
  return `${providerLabel} error: ${raw.slice(0, 140)}`;
}

function isTransientError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err);
  return (
    msg.includes("503") ||
    msg.includes("502") ||
    msg.includes("429") ||
    msg.includes("UNAVAILABLE") ||
    msg.includes("rate_limit")
  );
}

function toSnakeKey(value: string, prefix = "item"): string {
  const cleaned = value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .slice(0, 40);
  if (/^[a-z][a-z0-9_]{1,40}$/.test(cleaned)) return cleaned;
  return `${prefix}_${cleaned || "key"}`.slice(0, 40);
}

function buildBlueprintPrompt(input: OnboardingBusinessInput): string {
  return [
    "You are the PEGIERP configuration planner specialized in Indian SMEs, MSMEs, wholesalers, manufacturers, D2C brands, retail stores, and service agencies. Return ONLY a valid JSON object matching the schema.",
    "Indian Business Context & Domain Rules:",
    "- Default operational conventions to Indian commerce: INR (Rs.), GST-compliant fields (such as 'hsn_code', 'gstin', 'gst_rate', 'eway_bill_no'), godowns/branches, UPI/NEFT/Credit payment modes, and WhatsApp/Email invoice notifications.",
    "- Design role labels, custom fields, custom entities, and dashboard widgets using clear Indian business terms relevant to the owner's industry (e.g., Godown Keeper, Floor Supervisor, Chartered Accountant / Accounts, Dispatch Lead; Fabric GSM / Lot No for Surat/Tiruppur textiles; Batch & Expiry / Drug License for Pharma; HSN Code & Loyalty Tier for Retail).",
    "- Never output SQL or code. Use only supported module IDs, entities, triggers, and actions.",
    `- Supported modules: ${CORE_MODULE_IDS.join(", ")}. Always include 'dashboard'.`,
    `- Supported entities for customFields: ${SUPPORTED_ENTITIES.join(", ")}.`,
    "- Supported customField types: text, number, select, boolean, date. Any 'select' field must include at least 2 options (use [] for non-select types).",
    `- Supported workflow triggers: ${WORKFLOW_TRIGGERS.join(", ")}. Only include workflow triggers whose module is enabled (use 'customer.created' for customers).`,
    `- Supported workflow actions: ${WORKFLOW_ACTIONS.join(", ")}.`,
    "- Always include an 'owner' role with permissions ['all:*']. All role keys, custom field keys, and workflow IDs must be lowercase snake_case (e.g., 'hsn_code', 'fabric_type', 'low_stock_alert').",
    "- Role permissions must follow '<module>:<action>' where action is read, write, approve, export, or '*'.",
    `Business name: ${input.businessName}`,
    `Category: ${input.category}`,
    `Industry: ${input.industry}`,
    `Currency: ${input.currency || "INR"}`,
    `Employees: ${input.employeeCount}, Branches: ${input.branchCount}`,
    `Departments: ${input.departments.join(", ") || "Operations, Sales, Accounts"}`,
    `Description: ${input.description}`,
    input.requestedFeatures
      ? `Special requirements: ${input.requestedFeatures}`
      : "",
    input.importedHeaders?.length
      ? `Imported CSV schemas: ${JSON.stringify(input.importedHeaders)}`
      : "",
    input.clarificationAnswers &&
    Object.keys(input.clarificationAnswers).length > 0
      ? `Owner clarifications: ${JSON.stringify(input.clarificationAnswers)}`
      : "",
  ]
    .filter(Boolean)
    .join("\n");
}

function normalizeAndValidateCandidate(
  rawText: string,
  fallbackConfig: ErpConfig
): { config?: ErpConfig; warnings: string[]; error?: string } {
  const parsedAi = JSON.parse(rawText) as Record<string, unknown>;
  const rawModules = Array.isArray(parsedAi.modules)
    ? (parsedAi.modules as CoreModuleId[]).filter((m) =>
        (CORE_MODULE_IDS as readonly string[]).includes(String(m))
      )
    : fallbackConfig.modules;

  const enabledModules = Array.from(
    new Set<CoreModuleId>(["dashboard", ...rawModules])
  );
  const enabledSet = new Set<string>(enabledModules);

  const normalizedRoles = Array.isArray(parsedAi.roles)
    ? (parsedAi.roles as ErpConfig["roles"]).map((r) => ({
        key: toSnakeKey(String(r.key || r.label || "role"), "role"),
        label: String(r.label || "Role").slice(0, 50),
        description: String(r.description || "").slice(0, 160),
        permissions:
          Array.isArray(r.permissions) && r.permissions.length > 0
            ? r.permissions.filter((p) =>
                /^[a-z_]+:(read|write|approve|export|\*)$/.test(String(p))
              )
            : ["dashboard:read"],
      }))
    : fallbackConfig.roles;

  if (!normalizedRoles.some((r) => r.key === "owner")) {
    normalizedRoles.unshift({
      key: "owner",
      label: "Owner",
      description: "Full administrative access across modules and settings.",
      permissions: ["all:*"],
    });
  }

  const seenFieldKeys = new Set<string>();
  const normalizedFields = Array.isArray(parsedAi.customFields)
    ? (parsedAi.customFields as ErpConfig["customFields"])
        .filter((f) =>
          (SUPPORTED_ENTITIES as readonly string[]).includes(String(f.entity))
        )
        .map((f) => {
          const key = toSnakeKey(String(f.key || f.label || "field"), "fld");
          const fieldType = (
            ["text", "number", "select", "boolean", "date"] as const
          ).includes(f.type)
            ? f.type
            : "text";
          const options =
            fieldType === "select"
              ? Array.isArray(f.options) && f.options.length > 0
                ? f.options.map((o) => String(o).trim()).filter(Boolean)
                : ["Standard", "Custom"]
              : undefined;
          return {
            entity: f.entity,
            key,
            label: String(f.label || key).slice(0, 60),
            type: fieldType,
            required: Boolean(f.required),
            options,
          };
        })
        .filter((f) => {
          const composite = `${f.entity}.${f.key}`;
          if (seenFieldKeys.has(composite)) return false;
          seenFieldKeys.add(composite);
          return true;
        })
    : fallbackConfig.customFields;

  const normalizedWorkflows = Array.isArray(parsedAi.workflows)
    ? (parsedAi.workflows as ErpConfig["workflows"])
        .filter(
          (wf) =>
            (WORKFLOW_TRIGGERS as readonly string[]).includes(
              String(wf.trigger)
            ) &&
            (WORKFLOW_ACTIONS as readonly string[]).includes(String(wf.action))
        )
        .map((wf) => ({
          id: toSnakeKey(String(wf.id || wf.name || "workflow"), "wf"),
          name: String(wf.name || "Automated workflow").slice(0, 80),
          trigger: wf.trigger,
          action: wf.action,
          enabled: wf.enabled ?? true,
        }))
        .filter((wf) => {
          const [prefix] = wf.trigger.split(".");
          if (prefix === "restaurant") {
            return (
              enabledSet.has("restaurant_orders") ||
              enabledSet.has("restaurant_billing") ||
              enabledSet.has("restaurant_dashboard")
            );
          }
          const modKey = prefix === "customer" ? "customers" : prefix;
          return enabledSet.has(modKey);
        })
    : fallbackConfig.workflows;

  const mergedCandidate: ErpConfig = {
    ...fallbackConfig,
    modules: enabledModules,
    roles: normalizedRoles.map((r) => ({
      ...r,
      permissions:
        r.permissions.length > 0 ? r.permissions : ["dashboard:read"],
    })),
    customFields: normalizedFields,
    workflows: normalizedWorkflows,
    rationale:
      typeof parsedAi.rationale === "string" && parsedAi.rationale.trim()
        ? parsedAi.rationale.trim().slice(0, 400)
        : fallbackConfig.rationale,
  };

  const validated = validateErpConfig(mergedCandidate);
  if (validated.valid && validated.config) {
    return { config: validated.config, warnings: validated.warnings };
  }

  return {
    warnings: validated.warnings,
    error: validated.errors[0] ?? "schema mismatch",
  };
}

async function generateWithGroq(
  prompt: string,
  fallbackConfig: ErpConfig
): Promise<{ result?: GenerationResult; error?: string }> {
  const groq = new Groq({ apiKey: process.env.GROQ_API_KEY });
  const configuredModel = process.env.GROQ_MODEL?.trim();
  const candidateModels = Array.from(
    new Set(
      [
        configuredModel,
        "openai/gpt-oss-120b",
        "llama-3.3-70b-versatile",
        "openai/gpt-oss-20b",
        "llama-3.1-8b-instant",
      ].filter((m): m is string => Boolean(m))
    )
  );

  // Strict JSON Schema for Groq constrained decoding (all fields required, additionalProperties: false)
  const strictSchema = {
    type: "object",
    additionalProperties: false,
    required: ["modules", "roles", "customFields", "workflows", "rationale"],
    properties: {
      modules: {
        type: "array",
        items: { type: "string", enum: [...CORE_MODULE_IDS] },
      },
      roles: {
        type: "array",
        items: {
          type: "object",
          additionalProperties: false,
          required: ["key", "label", "description", "permissions"],
          properties: {
            key: { type: "string" },
            label: { type: "string" },
            description: { type: "string" },
            permissions: { type: "array", items: { type: "string" } },
          },
        },
      },
      customFields: {
        type: "array",
        items: {
          type: "object",
          additionalProperties: false,
          required: ["entity", "key", "label", "type", "required", "options"],
          properties: {
            entity: { type: "string", enum: [...SUPPORTED_ENTITIES] },
            key: { type: "string" },
            label: { type: "string" },
            type: {
              type: "string",
              enum: ["text", "number", "select", "boolean", "date"],
            },
            required: { type: "boolean" },
            options: { type: "array", items: { type: "string" } },
          },
        },
      },
      workflows: {
        type: "array",
        items: {
          type: "object",
          additionalProperties: false,
          required: ["id", "name", "trigger", "action", "enabled"],
          properties: {
            id: { type: "string" },
            name: { type: "string" },
            trigger: { type: "string", enum: [...WORKFLOW_TRIGGERS] },
            action: { type: "string", enum: [...WORKFLOW_ACTIONS] },
            enabled: { type: "boolean" },
          },
        },
      },
      rationale: { type: "string" },
    },
  };

  let lastError = "Groq generation failed.";

  for (const modelName of candidateModels) {
    const useStrictSchema = STRICT_JSON_SCHEMA_MODELS.has(modelName);

    for (let attempt = 0; attempt < 2; attempt += 1) {
      try {
        const completion = await groq.chat.completions.create({
          model: modelName,
          temperature: 0.2,
          messages: [
            {
              role: "system",
              content:
                "You output strictly valid JSON configurations for PEGIERP without markdown fences or prose.",
            },
            { role: "user", content: prompt },
          ],
          response_format: useStrictSchema
            ? {
                type: "json_schema",
                json_schema: {
                  name: "pegierp_blueprint",
                  strict: true,
                  schema: strictSchema,
                },
              }
            : { type: "json_object" },
        });

        const rawText = completion.choices[0]?.message?.content;
        if (!rawText) {
          lastError = "Groq returned an empty response.";
          break;
        }

        const normalized = normalizeAndValidateCandidate(
          rawText,
          fallbackConfig
        );
        if (normalized.config) {
          return {
            result: {
              config: normalized.config,
              warnings: normalized.warnings,
              provider: "groq",
              model: modelName,
            },
          };
        }

        lastError = `Groq output failed validation (${normalized.error}).`;
        break;
      } catch (err) {
        lastError = formatProviderError("Groq", err);
        if (attempt === 0 && isTransientError(err)) {
          await new Promise((resolve) => setTimeout(resolve, 400));
          continue;
        }
        break;
      }
    }
  }

  return { error: lastError };
}

async function generateWithGemini(
  prompt: string,
  fallbackConfig: ErpConfig
): Promise<{ result?: GenerationResult; error?: string }> {
  const configuredModel = process.env.GEMINI_MODEL?.trim();
  const candidateModels = Array.from(
    new Set(
      [
        configuredModel,
        "gemini-3.5-flash-lite",
        "gemini-3.5-flash",
        "gemini-3.1-flash-lite",
      ].filter((m): m is string => Boolean(m))
    )
  );

  const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });
  let lastError = "Gemini generation failed.";

  for (const modelName of candidateModels) {
    for (let attempt = 0; attempt < 2; attempt += 1) {
      try {
        const response = await ai.models.generateContent({
          model: modelName,
          contents: prompt,
          config: {
            responseMimeType: "application/json",
            responseSchema: {
              type: Type.OBJECT,
              properties: {
                modules: {
                  type: Type.ARRAY,
                  items: { type: Type.STRING, enum: [...CORE_MODULE_IDS] },
                },
                roles: {
                  type: Type.ARRAY,
                  items: {
                    type: Type.OBJECT,
                    properties: {
                      key: { type: Type.STRING },
                      label: { type: Type.STRING },
                      description: { type: Type.STRING },
                      permissions: {
                        type: Type.ARRAY,
                        items: { type: Type.STRING },
                      },
                    },
                    required: ["key", "label", "permissions"],
                  },
                },
                customFields: {
                  type: Type.ARRAY,
                  items: {
                    type: Type.OBJECT,
                    properties: {
                      entity: {
                        type: Type.STRING,
                        enum: [...SUPPORTED_ENTITIES],
                      },
                      key: { type: Type.STRING },
                      label: { type: Type.STRING },
                      type: {
                        type: Type.STRING,
                        enum: ["text", "number", "select", "boolean", "date"],
                      },
                      required: { type: Type.BOOLEAN },
                      options: {
                        type: Type.ARRAY,
                        items: { type: Type.STRING },
                      },
                    },
                    required: ["entity", "key", "label", "type"],
                  },
                },
                workflows: {
                  type: Type.ARRAY,
                  items: {
                    type: Type.OBJECT,
                    properties: {
                      id: { type: Type.STRING },
                      name: { type: Type.STRING },
                      trigger: {
                        type: Type.STRING,
                        enum: [...WORKFLOW_TRIGGERS],
                      },
                      action: {
                        type: Type.STRING,
                        enum: [...WORKFLOW_ACTIONS],
                      },
                      enabled: { type: Type.BOOLEAN },
                    },
                    required: ["id", "name", "trigger", "action"],
                  },
                },
                rationale: { type: Type.STRING },
              },
              required: [
                "modules",
                "roles",
                "customFields",
                "workflows",
                "rationale",
              ],
            },
          },
        });

        const rawText = response.text;
        if (!rawText) {
          lastError = "Gemini returned an empty response.";
          break;
        }

        const normalized = normalizeAndValidateCandidate(
          rawText,
          fallbackConfig
        );
        if (normalized.config) {
          return {
            result: {
              config: normalized.config,
              warnings: normalized.warnings,
              provider: "gemini",
              model: modelName,
            },
          };
        }

        lastError = `Gemini output failed validation (${normalized.error}).`;
        break;
      } catch (err) {
        lastError = formatProviderError("Gemini", err);
        if (attempt === 0 && isTransientError(err)) {
          await new Promise((resolve) => setTimeout(resolve, 400));
          continue;
        }
        break;
      }
    }
  }

  return { error: lastError };
}

export async function generateErpBlueprint(
  input: OnboardingBusinessInput
): Promise<GenerationResult> {
  const fallbackConfig = buildDeterministicConfig(input);
  const prompt = buildBlueprintPrompt(input);
  let fallbackReason: string | null = null;

  if (hasGroqApiKey()) {
    const groqAttempt = await generateWithGroq(prompt, fallbackConfig);
    if (groqAttempt.result) {
      return groqAttempt.result;
    }
    fallbackReason = groqAttempt.error ?? null;
  }

  if (hasGeminiApiKey()) {
    const geminiAttempt = await generateWithGemini(prompt, fallbackConfig);
    if (geminiAttempt.result) {
      return geminiAttempt.result;
    }
    fallbackReason = fallbackReason ?? geminiAttempt.error ?? null;
  }

  const validatedFallback = validateErpConfig(fallbackConfig);
  return {
    config: validatedFallback.config ?? fallbackConfig,
    warnings: [
      ...validatedFallback.warnings,
      ...(fallbackReason ? [fallbackReason] : []),
    ],
    provider: "deterministic",
    model: "pegi-blueprint-rules-v1",
  };
}
