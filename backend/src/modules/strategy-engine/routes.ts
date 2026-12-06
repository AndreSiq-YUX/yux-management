import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import type { Readable } from "node:stream";
import { z } from "zod";
import { hashSessionToken } from "../../auth/session.js";
import { runWithDatabaseRequestContext } from "../../db/request-context.js";
import { requireInternalRole, requireAdminRole } from "../../http/guards.js";
import { dataQuerySchema, executeDataQuery } from "../data/routes.js";
import { getStrategyRelease, publishStrategyPack } from "./publications.js";
import {
  createStrategyIngestion,
  effectiveStrategyIngestionLimit,
  getStrategyIngestion,
  retryStrategyIngestion,
  strategyIngestionCapabilities,
  uploadStrategyIngestion,
} from "./ingestion.js";
import { createBullMqJobId } from "../../jobs/queue.js";
import { reviewStrategyProposal } from "./curation.js";
import { registerAgentPromptRoutes } from "./agent-prompts.js";
import { registerVoiceTranscriptionRoutes } from "../voice-transcription/routes.js";
import { invokeAgentRuntime } from "../../lib/agent-runtime-client.js";
import { syncCoreSkills } from "./skills-sync.js";
import { reembedPublishedStrategyCards } from "./reembed.js";
import {
  SkillAccessError,
  createSkillBodySchema,
  createStrategySkill,
  listStrategySkills,
  previewSkillsBodySchema,
  publishSkillBodySchema,
  publishStrategySkill,
  replaceSkillBindingsBodySchema,
  replaceStrategySkillBindings,
  rollbackSkillBodySchema,
  rollbackStrategySkill,
  saveSkillDraftBodySchema,
  saveStrategySkillDraft,
} from "./skills.js";

const skillParams = z.object({ skillId: z.string().uuid() });
const reembedBodySchema = z.object({
  dryRun: z.boolean().optional().default(false),
  batchSize: z.number().int().min(1).max(100).optional(),
});

const packParams = z.object({ packId: z.string().uuid() });
const releaseParams = z.object({ releaseId: z.string().uuid() });
const publicationBody = z.object({
  expectedVersion: z.number().int().positive(),
  visibility: z.enum(['internal_only', 'client_safe']),
  allowedAgentProfileKeys: z.array(z.string().trim().min(1).max(120)).max(100),
  blockedAgentProfileKeys: z.array(z.string().trim().min(1).max(120)).max(100),
  approvedItemIds: z.array(z.string().uuid()).min(1).max(500),
  policyVersion: z.string().trim().min(1).max(120).default('strategy:v1'),
});
const ingestionParams = z.object({ ingestionId: z.string().uuid() });
const ingestionBody = z.object({
  fileName: z.string().trim().min(1).max(255),
  mimeType: z.string().trim().min(1).max(160),
  byteSize: z.number().int().positive(),
  sourceName: z.string().trim().min(1).max(500).optional(),
  sourceKind: z.string().trim().min(1).max(120).optional(),
});
const itemParams = z.object({ itemId: z.string().uuid() });
const proposalReviewBody = z.object({
  status: z.enum(["approved", "rejected", "proposed"]),
  reason: z.string().trim().min(1).max(1000),
  changes: z.object({
    title: z.string().trim().min(1).max(300).optional(),
    principle: z.string().trim().min(1).max(4000).optional(),
    problem: z.string().max(2000).optional(),
    diagnosticQuestions: z.array(z.string()).max(20).optional(),
    applicability: z.array(z.string()).max(20).optional(),
    contraindications: z.array(z.string()).max(20).optional(),
    decisionRules: z.array(z.string()).max(20).optional(),
    recommendedActions: z.array(z.string()).max(20).optional(),
    successCriteria: z.array(z.string()).max(20).optional(),
    confidence: z.number().min(0).max(1).optional(),
  }).optional(),
});

const allowedTables = new Set([
  "yux_strategy_agent_profiles",
  "yux_strategy_skills",
  "yux_strategy_skill_versions",
  "yux_strategy_skill_bindings",
  "yux_strategy_concept_cards",
  "yux_strategy_source_documents",
  "yux_strategy_source_chunks",
  "yux_strategy_source_assets",
  "yux_strategy_retrieval_queries",
  "yux_strategy_agent_bindings",
  "yux_strategy_packs",
  "yux_strategy_pack_releases",
  "yux_strategy_pack_items",
  "yux_strategy_pack_bindings",
  "yux_strategy_ingestion_jobs",
  "platform_provider_connections",
  "model_routing_rules",
  "organizations",
  "ai_assistants",
  "ai_assistant_routing_rules",
  "yux_strategy_agent_recommendations",
  "yux_strategy_agent_handoffs",
  "yux_strategy_outcome_events",
  "yux_objection_playbook_items",
  "yux_metrics_cash_snapshots",
  "agent_execution_runs",
  "agent_execution_steps",
  "agent_autonomy_policies",
  "strategy_workflow_specs",
  "agent_learning_signals",
  "agent_improvement_recommendations",
  "agent_shadow_experiments",
  "yux_strategy_chat_sessions",
  "yux_strategy_chat_messages",
]);

async function getAuthenticatedUser(
  request: FastifyRequest,
  reply: FastifyReply,
) {
  const token = request.cookies[request.server.config.SESSION_COOKIE_NAME];
  if (!token) {
    void reply.code(401).send({ error: "not_authenticated" });
    return null;
  }

  const user = await request.server.authStore.findUserBySession(
    hashSessionToken(token),
    new Date(),
  );
  if (!user) {
    void reply.code(401).send({ error: "not_authenticated" });
    return null;
  }

  return user;
}

export async function registerStrategyEngineRoutes(app: FastifyInstance) {
  await app.register(registerVoiceTranscriptionRoutes, {
    authorize(request) {
      requireInternalRole(request);
    },
  });
  await registerAgentPromptRoutes(app);
  const ingestionMaxBytes = effectiveStrategyIngestionLimit(
    app.config.STRATEGY_INGESTION_MAX_MB,
  );
  app.addContentTypeParser(
    "application/octet-stream",
    (_request, payload, done) => done(null, payload),
  );

  app.get("/ingestion-capabilities", async (request, reply) => {
    requireInternalRole(request);
    const user = await getAuthenticatedUser(request, reply);
    if (!user) return reply;
    const { resolveEmbeddingConfiguration } = await import('../platform/llm-runtime-config.js');
    const configured = await resolveEmbeddingConfiguration(app.pg, app.config).then(config => {
      return config.attempts.some(attempt => Boolean(attempt.apiKey && attempt.approved && !attempt.credentialError));
    }).catch(() => false);
    return strategyIngestionCapabilities(app.config, configured);
  });

  app.post("/packs/:packId/ingestions", async (request, reply) => {
    const context = requireInternalRole(request);
    const user = await getAuthenticatedUser(request, reply);
    if (!user) return reply;
    const params = packParams.safeParse(request.params);
    const body = ingestionBody.safeParse(request.body);
    if (!params.success || !body.success)
      return reply.code(400).send({ error: "invalid_strategy_ingestion" });
    const ingestion = await runWithDatabaseRequestContext(
      {
        role: context.role,
        organizationIds: context.organizationIds,
        serviceRole: "api",
      },
      () =>
        createStrategyIngestion(app.pg, {
          packId: params.data.packId,
          ...body.data,
          uploadedBy: user.id,
          organizationIds: context.organizationIds,
          maxBytes: ingestionMaxBytes,
        }),
    );
    return reply.code(201).send(ingestion);
  });

  app.put(
    "/ingestions/:ingestionId/file",
    { bodyLimit: ingestionMaxBytes },
    async (request, reply) => {
      const context = requireInternalRole(request);
      const user = await getAuthenticatedUser(request, reply);
      if (!user) return reply;
      const params = ingestionParams.safeParse(request.params);
      if (!params.success || !request.body || typeof (request.body as Readable).pipe !== "function")
        return reply.code(400).send({ error: "invalid_strategy_file_upload" });
      const expectedSha256 = request.headers["x-content-sha256"];
      if (
        expectedSha256 !== undefined &&
        (typeof expectedSha256 !== "string" || !/^[a-f0-9]{64}$/i.test(expectedSha256))
      ) {
        return reply.code(400).send({ error: "invalid_strategy_file_hash" });
      }
      const uploaded = await runWithDatabaseRequestContext(
        {
          role: context.role,
          organizationIds: context.organizationIds,
          serviceRole: "api",
        },
        () =>
          uploadStrategyIngestion(app.pg, {
            ingestionId: params.data.ingestionId,
            payload: request.body as Readable,
            expectedSha256,
            storageRoot: app.config.KNOWLEDGE_STORAGE_DIR,
            maxBytes: ingestionMaxBytes,
          }),
      );
      await app.jobQueue
        .add("events.dispatchPending", {
          limit: 100,
          strategyIngestionId: params.data.ingestionId,
        })
        .catch(() => undefined);
      return reply.code(202).send(uploaded);
    },
  );

  app.get("/ingestions/:ingestionId", async (request, reply) => {
    const context = requireInternalRole(request);
    const user = await getAuthenticatedUser(request, reply);
    if (!user) return reply;
    const params = ingestionParams.safeParse(request.params);
    if (!params.success)
      return reply.code(400).send({ error: "invalid_strategy_ingestion" });
    const ingestion = await runWithDatabaseRequestContext(
      {
        role: context.role,
        organizationIds: context.organizationIds,
        serviceRole: "api",
      },
      () => getStrategyIngestion(app.pg, params.data.ingestionId),
    );
    if (!ingestion)
      return reply.code(404).send({ error: "strategy_ingestion_not_found" });
    if (ingestion.status === "queued" && ingestion.documentId) {
      await app.jobQueue
        .add(
          "strategy.indexKnowledge",
          {
            ingestionId: ingestion.ingestionId,
            documentId: ingestion.documentId,
            organizationId: ingestion.organizationId,
          },
          { jobId: createBullMqJobId("strategy-index", ingestion.ingestionId) },
        )
        .catch(() => undefined);
    }
    return ingestion;
  });

  app.post("/ingestions/:ingestionId/retry", async (request, reply) => {
    const context = requireInternalRole(request);
    const user = await getAuthenticatedUser(request, reply);
    if (!user) return reply;
    const params = ingestionParams.safeParse(request.params);
    if (!params.success) return reply.code(400).send({ error: "invalid_strategy_ingestion" });
    const ingestion = await runWithDatabaseRequestContext(
      { role: context.role, organizationIds: context.organizationIds, serviceRole: "api" },
      () => retryStrategyIngestion(app.pg, params.data.ingestionId),
    );
    if (!ingestion.documentId) return reply.code(409).send({ error: "strategy_ingestion_reupload_required" });
    await app.jobQueue.add(
      "strategy.indexKnowledge",
      {
        ingestionId: ingestion.ingestionId,
        documentId: ingestion.documentId,
        organizationId: ingestion.organizationId,
      },
      { jobId: createBullMqJobId("strategy-retry", ingestion.ingestionId, ingestion.attempt) },
    );
    return reply.code(202).send(ingestion);
  });

  app.patch("/pack-items/:itemId/review", async (request, reply) => {
    const context = requireInternalRole(request);
    const user = await getAuthenticatedUser(request, reply);
    if (!user) return reply;
    const params = itemParams.safeParse(request.params);
    const body = proposalReviewBody.safeParse(request.body);
    if (!params.success || !body.success)
      return reply.code(400).send({ error: "invalid_strategy_review" });
    return runWithDatabaseRequestContext(
      { role: context.role, organizationIds: context.organizationIds, serviceRole: "api" },
      () => reviewStrategyProposal(app.pg, {
        itemId: params.data.itemId,
        reviewedBy: user.id,
        ...body.data,
      }),
    );
  });

  app.post("/packs/:packId/publications", async (request, reply) => {
    requireAdminRole(request);
    const user = await getAuthenticatedUser(request, reply);
    if (!user) return reply;
    const params = packParams.safeParse(request.params);
    const body = publicationBody.safeParse(request.body);
    if (!params.success || !body.success)
      return reply.code(400).send({ error: "invalid_strategy_publication" });
    const context = requireInternalRole(request);
    const publication = await runWithDatabaseRequestContext(
      {
        role: context.role,
        organizationIds: context.organizationIds,
        serviceRole: "api",
      },
      () =>
        publishStrategyPack(app.pg, {
          packId: params.data.packId,
          publishedBy: user.id,
          ...body.data,
        }),
    );
    return reply.code(200).send(publication);
  });

  app.get("/releases/:releaseId", async (request, reply) => {
    requireInternalRole(request);
    const user = await getAuthenticatedUser(request, reply);
    if (!user) return reply;
    const params = releaseParams.safeParse(request.params);
    if (!params.success)
      return reply.code(400).send({ error: "invalid_strategy_release" });
    const context = requireInternalRole(request);
    const release = await runWithDatabaseRequestContext(
      {
        role: context.role,
        organizationIds: context.organizationIds,
        serviceRole: "api",
      },
      () => getStrategyRelease(app.pg, params.data.releaseId),
    );
    return (
      release ?? reply.code(404).send({ error: "strategy_release_not_found" })
    );
  });

  app.get("/publications/:releaseId", async (request, reply) => {
    requireInternalRole(request);
    const user = await getAuthenticatedUser(request, reply);
    if (!user) return reply;
    const params = releaseParams.safeParse(request.params);
    if (!params.success) return reply.code(400).send({ error: "invalid_strategy_publication" });
    const context = requireInternalRole(request);
    const publication = await runWithDatabaseRequestContext(
      { role: context.role, organizationIds: context.organizationIds, serviceRole: "api" },
      () => getStrategyRelease(app.pg, params.data.releaseId),
    );
    return publication ?? reply.code(404).send({ error: "strategy_publication_not_found" });
  });

  app.get("/skills", async (request, reply) => {
    const context = requireInternalRole(request);
    const user = await getAuthenticatedUser(request, reply);
    if (!user) return reply;
    const skills = await runWithDatabaseRequestContext(
      { role: context.role, organizationIds: context.organizationIds, serviceRole: "api" },
      () => listStrategySkills(app.pg),
    );
    return { skills };
  });

  app.post("/skills", async (request, reply) => {
    const context = requireInternalRole(request);
    const user = await getAuthenticatedUser(request, reply);
    if (!user) return reply;
    const body = createSkillBodySchema.safeParse(request.body);
    if (!body.success) return reply.code(400).send({ error: "invalid_strategy_skill", issues: body.error.issues });
    try {
      const created = await runWithDatabaseRequestContext(
        { role: context.role, organizationIds: context.organizationIds, serviceRole: "api" },
        () => createStrategySkill(app.pg, { userId: user.id, role: context.role }, body.data),
      );
      return reply.code(201).send({ skill: created });
    } catch (error) {
      if (error instanceof SkillAccessError) return reply.code(error.statusCode).send({ error: error.message });
      throw error;
    }
  });

  app.post("/skills/:skillId/draft", async (request, reply) => {
    const context = requireInternalRole(request);
    const user = await getAuthenticatedUser(request, reply);
    if (!user) return reply;
    const params = skillParams.safeParse(request.params);
    const body = saveSkillDraftBodySchema.safeParse(request.body);
    if (!params.success || !body.success) return reply.code(400).send({ error: "invalid_strategy_skill_draft" });
    try {
      const updated = await runWithDatabaseRequestContext(
        { role: context.role, organizationIds: context.organizationIds, serviceRole: "api" },
        () => saveStrategySkillDraft(app.pg, { userId: user.id, role: context.role }, params.data.skillId, body.data),
      );
      return { skill: updated };
    } catch (error) {
      if (error instanceof SkillAccessError) return reply.code(error.statusCode).send({ error: error.message });
      throw error;
    }
  });

  app.post("/skills/:skillId/publish", async (request, reply) => {
    const context = requireInternalRole(request);
    const user = await getAuthenticatedUser(request, reply);
    if (!user) return reply;
    const params = skillParams.safeParse(request.params);
    const body = publishSkillBodySchema.safeParse(request.body ?? {});
    if (!params.success || !body.success) return reply.code(400).send({ error: "invalid_strategy_skill_publish" });
    try {
      const updated = await runWithDatabaseRequestContext(
        { role: context.role, organizationIds: context.organizationIds, serviceRole: "api" },
        () => publishStrategySkill(app.pg, { userId: user.id, role: context.role }, params.data.skillId, body.data),
      );
      return { skill: updated };
    } catch (error) {
      if (error instanceof SkillAccessError) return reply.code(error.statusCode).send({ error: error.message });
      throw error;
    }
  });

  app.post("/skills/:skillId/rollback", async (request, reply) => {
    const context = requireInternalRole(request);
    const user = await getAuthenticatedUser(request, reply);
    if (!user) return reply;
    const params = skillParams.safeParse(request.params);
    const body = rollbackSkillBodySchema.safeParse(request.body);
    if (!params.success || !body.success) return reply.code(400).send({ error: "invalid_strategy_skill_rollback" });
    try {
      const updated = await runWithDatabaseRequestContext(
        { role: context.role, organizationIds: context.organizationIds, serviceRole: "api" },
        () => rollbackStrategySkill(app.pg, { userId: user.id, role: context.role }, params.data.skillId, body.data),
      );
      return { skill: updated };
    } catch (error) {
      if (error instanceof SkillAccessError) return reply.code(error.statusCode).send({ error: error.message });
      throw error;
    }
  });

  app.put("/skills/:skillId/bindings", async (request, reply) => {
    const context = requireInternalRole(request);
    const user = await getAuthenticatedUser(request, reply);
    if (!user) return reply;
    const params = skillParams.safeParse(request.params);
    const body = replaceSkillBindingsBodySchema.safeParse(request.body);
    if (!params.success || !body.success) return reply.code(400).send({ error: "invalid_strategy_skill_bindings" });
    try {
      const updated = await runWithDatabaseRequestContext(
        { role: context.role, organizationIds: context.organizationIds, serviceRole: "api" },
        () => replaceStrategySkillBindings(app.pg, { userId: user.id, role: context.role }, params.data.skillId, body.data),
      );
      return { skill: updated };
    } catch (error) {
      if (error instanceof SkillAccessError) return reply.code(error.statusCode).send({ error: error.message });
      throw error;
    }
  });

  app.post("/skills/sync-core", async (request, reply) => {
    const context = requireAdminRole(request);
    const user = await getAuthenticatedUser(request, reply);
    if (!user) return reply;
    const report = await runWithDatabaseRequestContext(
      { role: context.role, organizationIds: context.organizationIds, serviceRole: "api" },
      () => syncCoreSkills(app.pg),
    );
    return { report };
  });

  app.post("/skills/preview", async (request, reply) => {
    const context = requireInternalRole(request);
    const user = await getAuthenticatedUser(request, reply);
    if (!user) return reply;
    const body = previewSkillsBodySchema.safeParse(request.body ?? {});
    if (!body.success) return reply.code(400).send({ error: "invalid_strategy_skill_preview" });
    if (app.config.YUX_AGENT_RUNTIME_URL) {
      try {
        const preview = await invokeAgentRuntime<Record<string, unknown>>(app.config, "/skills/preview", {
          profile_key: body.data.profileKey,
          workflow_key: body.data.workflowKey ?? null,
          module_key: body.data.moduleKey ?? null,
          channel: body.data.channel ?? null,
          blueprint_key: body.data.blueprintKey ?? null,
          organization_id: body.data.organizationId ?? null,
          assistant_id: body.data.assistantId ?? null,
          query: body.data.query,
        });
        return preview;
      } catch {
        // Fallback to direct DB RPC preview when runtime is temporarily unreachable
      }
    }
    const rows = await runWithDatabaseRequestContext(
      { role: context.role, organizationIds: context.organizationIds, serviceRole: "api" },
      async () => {
        const res = await app.pg.query(
          `SELECT skill_id, skill_key, name, summary, trigger_hints, trust_level, visibility,
                  load_mode, priority, version_id, version_number, content_hash, instructions_md,
                  examples_md, output_guidelines, allowed_tool_keys
             FROM private.runtime_resolve_skills_v1($1, $2, $3, $4, $5, $6, $7)`,
          [
            body.data.organizationId ?? null,
            body.data.profileKey,
            body.data.workflowKey ?? null,
            body.data.moduleKey ?? null,
            body.data.channel ?? null,
            body.data.blueprintKey ?? null,
            body.data.assistantId ?? null,
          ],
        );
        return res.rows;
      },
    );
    return {
      source: "database_rpc_fallback",
      total_resolved: rows.length,
      always_on: rows.filter((r) => r.load_mode === "always_on"),
      on_demand: rows.filter((r) => r.load_mode !== "always_on"),
    };
  });

  app.post("/reembed-cards", async (request, reply) => {
    const context = requireAdminRole(request);
    const user = await getAuthenticatedUser(request, reply);
    if (!user) return reply;
    const body = reembedBodySchema.safeParse(request.body ?? {});
    if (!body.success) return reply.code(400).send({ error: "invalid_reembed_request" });
    const result = await runWithDatabaseRequestContext(
      { role: context.role, organizationIds: context.organizationIds, serviceRole: "api" },
      () => reembedPublishedStrategyCards(app.pg, app.config, {
        dryRun: body.data.dryRun,
        batchSize: body.data.batchSize,
      }),
    );
    return { result };
  });

  app.post("/query", async (request, reply) => {
    const context = requireInternalRole(request);
    const user = await getAuthenticatedUser(request, reply);
    if (!user) return reply;

    const parsed = dataQuerySchema.safeParse(request.body);
    if (!parsed.success || !allowedTables.has(parsed.data.table)) {
      return reply.code(400).send({ error: "invalid_strategy_engine_query" });
    }
    if (
      (parsed.data.table === 'model_routing_rules'
        || parsed.data.table === 'yux_strategy_skills'
        || parsed.data.table === 'yux_strategy_skill_versions'
        || parsed.data.table === 'yux_strategy_skill_bindings')
      && parsed.data.operation !== 'select'
    ) requireAdminRole(request);
    if (['yux_strategy_packs', 'yux_strategy_pack_items', 'yux_strategy_pack_bindings'].includes(parsed.data.table)
      && parsed.data.operation !== 'select') requireAdminRole(request);
    if (['yux_strategy_chat_sessions', 'yux_strategy_chat_messages'].includes(parsed.data.table)
      && parsed.data.operation !== 'select') {
      return reply.code(403).send({ error: "strategy_chat_write_requires_workflow" });
    }

    return runWithDatabaseRequestContext(
      {
        role: context.role,
        organizationIds: context.organizationIds,
        serviceRole: "api",
      },
      () => executeDataQuery(app, parsed.data),
    );
  });
}
