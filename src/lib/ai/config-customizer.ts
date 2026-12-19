import "server-only";

import Groq from "groq-sdk";
import { GoogleGenAI, Type } from "@google/genai";
import { hasGeminiApiKey, hasGroqApiKey } from "@/lib/env";
import {
  applyDeterministicCustomization,
  computeErpConfigDiff,
  type ConfigDiffItem,
  type WarehouseAddition,
} from "@/lib/erp/config-diff";
import {
  CORE_MODULE_IDS,
  SUPPORTED_ENTITIES,
  validateErpConfig,
  WORKFLOW_ACTIONS,
  WORKFLOW_TRIGGERS,
  type CoreModuleId,
  type ErpConfig,
} from "@/lib/validation/erp-config";

export interface CustomizationProposal {
  summary: string;
  proposedConfig: ErpConfig;
  diff: ConfigDiffItem[];
  warehouseAdditions: WarehouseAddition[];
  provider: "groq" | "gemini" | "deterministic";
  model: string;
  warnings: string[];
}

const STRICT_JSON_MODELS = new Set<string>([
  "openai/gpt-oss-120b",
  "openai/gpt-oss-20b",
  "meta-llama/llama-4-maverick-17b-128e-instruct",
  "meta-llama/llama-4-scout-17b-16e-instruct",
  "moonshotai/kimi-k2-instruct",
]);

function toSnakeKey(value: string, prefix = "item"): string {
  const cleaned = value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .slice(0, 40);
  if (/^[a-z][a-z0-9_]{1,40}$/.test(cleaned)) return cleaned;
  return `${prefix}_${cleaned || "key"}`.slice(0, 40);
}

const CUSTOMIZE_JSON_SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: [
    "summary",
    "modules",
    "departments",
    "branchCount",
    "primaryColor",
    "secondaryColor",
    "customFields",
    "customEntities",
    "workflows",
    "warehouseAdditions",
  ],
  properties: {
    summary: { type: "string" },
    modules: { type: "array", items: { type: "string" } },
    departments: { type: "array", items: { type: "string" } },
    branchCount: { type: "integer" },
    primaryColor: { type: "string" },
    secondaryColor: { type: "string" },
    customFields: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["entity", "key", "label", "type", "required", "options"],
        properties: {
          entity: { type: "string" },
          key: { type: "string" },
          label: { type: "string" },
          type: { type: "string" },
          required: { type: "boolean" },
          options: { type: "array", items: { type: "string" } },
        },
      },
    },
    customEntities: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["slug", "name", "description", "fields"],
        properties: {
          slug: { type: "string" },
          name: { type: "string" },
          description: { type: "string" },
          fields: {
            type: "array",
            items: {
              type: "object",
              additionalProperties: false,
              required: ["key", "label", "type", "required"],
              properties: {
                key: { type: "string" },
                label: { type: "string" },
                type: { type: "string" },
                required: { type: "boolean" },
              },
            },
          },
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
          trigger: { type: "string" },
          action: { type: "string" },
          enabled: { type: "boolean" },
        },
      },
    },
    warehouseAdditions: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["name", "code", "location"],
        properties: {
          name: { type: "string" },
          code: { type: "string" },
          location: { type: "string" },
        },
      },
    },
  },
};

function buildCustomizePrompt(current: ErpConfig, instruction: string): string {
  return [
    "You are the PEGIERP AI Customization Assistant for an active business ERP (primarily Indian SMEs/MSMEs).",
    "Translate the owner's natural-language request into an updated ERP configuration JSON.",
    "Strict rules:",
    "- Preserve existing enabled modules, customFields, customEntities, and workflows unless the user explicitly asks to remove or replace them.",
    "- Inventory items live under the 'products' entity in customFields. When adding an option to an existing select field (e.g., 'in inventory add fabric type polyester also'), keep the exact existing 'entity' ('products') and 'key' ('fabric_type'), keep all existing options, and append the new option ('Polyester') cleanly—even if a similar option like 'Polyester Blend' already exists.",
    `- Supported modules ONLY: ${CORE_MODULE_IDS.join(", ")}. Always keep 'dashboard'.`,
    `- Supported customFields entities ONLY: ${SUPPORTED_ENTITIES.join(", ")}. Types: text, number, select, boolean, date. Any 'select' needs >= 2 options (use [] for non-select).`,
    `- Supported workflow triggers ONLY: ${WORKFLOW_TRIGGERS.join(", ")}. Only enable triggers whose module is in modules.`,
    `- Supported workflow actions ONLY: ${WORKFLOW_ACTIONS.join(", ")}.`,
    "- If the user asks to add/open a warehouse or godown (e.g., 'Add a warehouse in Surat'), include 'warehouses' & 'inventory' in modules, increment branchCount, and add an entry in warehouseAdditions ({ name, code, location }).",
    "- Never output SQL or code. Keys/slugs/IDs must be lowercase snake_case.",
    "",
    `Current ErpConfig:\n${JSON.stringify({
      business: current.business,
      branding: current.branding,
      modules: current.modules,
      customFields: current.customFields,
      customEntities: current.customEntities,
      workflows: current.workflows,
    })}`,
    "",
    `Owner Customization Request: "${instruction}"`,
  ].join("\n");
}

function mergeProposalIntoConfig(
  current: ErpConfig,
  rawJsonText: string
): {
  config?: ErpConfig;
  summary: string;
  warehouseAdditions: WarehouseAddition[];
  error?: string;
} {
  const parsed = JSON.parse(rawJsonText) as Record<string, unknown>;
  const rawModules = Array.isArray(parsed.modules)
    ? (parsed.modules as CoreModuleId[]).filter((m) =>
        (CORE_MODULE_IDS as readonly string[]).includes(String(m))
      )
    : current.modules;

  const modules = Array.from(new Set<CoreModuleId>(["dashboard", ...rawModules]));
  const moduleSet = new Set<string>(modules);

  const seenFields = new Set<string>();
  const customFields = Array.isArray(parsed.customFields)
    ? (parsed.customFields as ErpConfig["customFields"])
        .filter((f) =>
          (SUPPORTED_ENTITIES as readonly string[]).includes(String(f.entity))
        )
        .map((f) => {
          const key = toSnakeKey(String(f.key || f.label || "field"), "fld");
          const type = (
            ["text", "number", "select", "boolean", "date"] as const
          ).includes(f.type)
            ? f.type
            : "text";
          const options =
            type === "select"
              ? Array.isArray(f.options) && f.options.length >= 2
                ? f.options.map((o) => String(o).slice(0, 60))
                : ["Standard", "Priority"]
              : undefined;
          return {
            entity: f.entity,
            key,
            label: String(f.label || key).slice(0, 60),
            type,
            required: Boolean(f.required),
            ...(options ? { options } : {}),
          };
        })
        .filter((f) => {
          const id = `${f.entity}:${f.key}`;
          if (seenFields.has(id)) return false;
          seenFields.add(id);
          return true;
        })
    : current.customFields;

  const customEntities = Array.isArray(parsed.customEntities)
    ? (parsed.customEntities as ErpConfig["customEntities"]).map((ent) => ({
        slug: toSnakeKey(String(ent.slug || ent.name || "entity"), "obj"),
        name: String(ent.name || "Custom Object").slice(0, 60),
        description: String(ent.description || "Custom workspace object").slice(
          0,
          200
        ),
        fields: Array.isArray(ent.fields)
          ? ent.fields.slice(0, 10).map((f) => ({
              key: toSnakeKey(String(f.key || f.label || "field"), "col"),
              label: String(f.label || "Field").slice(0, 60),
              type: (
                ["text", "number", "select", "boolean", "date"] as const
              ).includes(f.type)
                ? f.type
                : "text",
              required: Boolean(f.required),
            }))
          : [],
      }))
    : current.customEntities;

  const workflows = Array.isArray(parsed.workflows)
    ? (parsed.workflows as ErpConfig["workflows"])
        .filter((w) => {
          const triggerValid = (WORKFLOW_TRIGGERS as readonly string[]).includes(
            String(w.trigger)
          );
          const actionValid = (WORKFLOW_ACTIONS as readonly string[]).includes(
            String(w.action)
          );
          if (!triggerValid || !actionValid) return false;
          const [prefix] = String(w.trigger).split(".");
          const reqMod = prefix === "customer" ? "customers" : prefix;
          return moduleSet.has(reqMod);
        })
        .map((w) => ({
          id: toSnakeKey(String(w.id || w.name || "wf"), "wf"),
          name: String(w.name || "Workflow").slice(0, 80),
          trigger: w.trigger,
          action: w.action,
          enabled: Boolean(w.enabled),
        }))
    : current.workflows;

  // Keep existing dashboard widgets valid & preserve roles
  const widgets = current.dashboardWidgets.filter((w) =>
    moduleSet.has(w.module)
  );

  const departments = Array.isArray(parsed.departments)
    ? parsed.departments
        .map((d) => String(d).trim().slice(0, 50))
        .filter(Boolean)
    : current.business.departments;

  const branchCountRaw = Number(parsed.branchCount);
  const branchCount =
    Number.isInteger(branchCountRaw) && branchCountRaw >= 1 && branchCountRaw <= 500
      ? branchCountRaw
      : current.business.branchCount;

  const primaryColor =
    typeof parsed.primaryColor === "string" &&
    /^#[0-9a-fA-F]{6}$/.test(parsed.primaryColor)
      ? parsed.primaryColor
      : current.branding.primaryColor;
  const secondaryColor =
    typeof parsed.secondaryColor === "string" &&
    /^#[0-9a-fA-F]{6}$/.test(parsed.secondaryColor)
      ? parsed.secondaryColor
      : current.branding.secondaryColor;

  const candidate: ErpConfig = {
    ...current,
    business: {
      ...current.business,
      departments:
        departments.length > 0 ? departments : current.business.departments,
      branchCount,
    },
    branding: {
      ...current.branding,
      primaryColor,
      secondaryColor,
    },
    modules,
    customFields,
    customEntities,
    workflows,
    dashboardWidgets:
      widgets.length > 0
        ? widgets
        : [
            {
              id: "overview_kpi",
              title: "Operational Overview",
              module: "dashboard",
              metricType: "kpi",
              span: 1,
            },
          ],
  };

  const validated = validateErpConfig(candidate);
  if (!validated.valid || !validated.config) {
    return {
      summary: "",
      warehouseAdditions: [],
      error: validated.errors.join("; "),
    };
  }

  const warehouseAdditions: WarehouseAddition[] = Array.isArray(
    parsed.warehouseAdditions
  )
    ? (parsed.warehouseAdditions as WarehouseAddition[])
        .filter((w) => w && typeof w.name === "string" && w.name.trim())
        .map((w) => ({
          name: w.name.trim().slice(0, 80),
          code:
            (w.code || "WH-NEW")
              .toUpperCase()
              .replace(/[^A-Z0-9-]/g, "")
              .slice(0, 20) || "WH-NEW",
          location: String(w.location || "").trim().slice(0, 120),
        }))
    : [];

  return {
    config: validated.config,
    summary:
      typeof parsed.summary === "string" && parsed.summary.trim()
        ? parsed.summary.trim()
        : "Prepared configuration changes for your approval.",
    warehouseAdditions,
  };
}

export async function proposeErpCustomization(
  currentConfig: ErpConfig,
  instruction: string
): Promise<CustomizationProposal> {
  const warnings: string[] = [];
  const prompt = buildCustomizePrompt(currentConfig, instruction);

  if (hasGroqApiKey()) {
    const groq = new Groq({ apiKey: process.env.GROQ_API_KEY });
    const configured = process.env.GROQ_MODEL?.trim();
    const candidates = Array.from(
      new Set([
        ...(configured ? [configured] : []),
        "openai/gpt-oss-120b",
        "llama-3.3-70b-versatile",
        "openai/gpt-oss-20b",
        "llama-3.1-8b-instant",
      ])
    );

    for (const modelName of candidates) {
      try {
        const useStrict = STRICT_JSON_MODELS.has(modelName);
        const completion = await groq.chat.completions.create({
          model: modelName,
          temperature: 0.15,
          response_format: useStrict
            ? {
                type: "json_schema",
                json_schema: {
                  name: "pegierp_customization",
                  strict: true,
                  schema: CUSTOMIZE_JSON_SCHEMA,
                },
              }
            : { type: "json_object" },
          messages: [
            {
              role: "system",
              content:
                "You output strictly valid JSON conforming to the PEGIERP customization schema. No markdown.",
            },
            { role: "user", content: prompt },
          ],
        });

        const text = completion.choices[0]?.message?.content;
        if (!text) continue;

        const merged = mergeProposalIntoConfig(currentConfig, text);
        if (merged.config) {
          return {
            summary: merged.summary,
            proposedConfig: merged.config,
            diff: computeErpConfigDiff(
              currentConfig,
              merged.config,
              merged.warehouseAdditions
            ),
            warehouseAdditions: merged.warehouseAdditions,
            provider: "groq",
            model: modelName,
            warnings,
          };
        }
        warnings.push(
          `Groq (${modelName}) validation note: ${merged.error ?? "invalid"}`
        );
      } catch (err) {
        warnings.push(
          `Groq (${modelName}): ${err instanceof Error ? err.message.slice(0, 120) : "error"}`
        );
      }
    }
  }

  if (hasGeminiApiKey()) {
    const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });
    try {
      const response = await ai.models.generateContent({
        model: "gemini-2.5-flash",
        contents: prompt,
        config: {
          temperature: 0.15,
          responseMimeType: "application/json",
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              summary: { type: Type.STRING },
              modules: { type: Type.ARRAY, items: { type: Type.STRING } },
            },
          },
        },
      });
      if (response.text) {
        const merged = mergeProposalIntoConfig(currentConfig, response.text);
        if (merged.config) {
          return {
            summary: merged.summary,
            proposedConfig: merged.config,
            diff: computeErpConfigDiff(
              currentConfig,
              merged.config,
              merged.warehouseAdditions
            ),
            warehouseAdditions: merged.warehouseAdditions,
            provider: "gemini",
            model: "gemini-2.5-flash",
            warnings,
          };
        }
      }
    } catch (err) {
      warnings.push(
        `Gemini fallback: ${err instanceof Error ? err.message.slice(0, 120) : "error"}`
      );
    }
  }

  const fallback = applyDeterministicCustomization(currentConfig, instruction);
  return {
    summary: fallback.summary,
    proposedConfig: fallback.config,
    diff: computeErpConfigDiff(
      currentConfig,
      fallback.config,
      fallback.warehouseAdditions
    ),
    warehouseAdditions: fallback.warehouseAdditions,
    provider: "deterministic",
    model: "rules-v1",
    warnings,
  };
}
