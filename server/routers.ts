import { COOKIE_NAME } from "@shared/const";
import { getSessionCookieOptions } from "./_core/cookies";
import { systemRouter } from "./_core/systemRouter";
import { publicProcedure, router } from "./_core/trpc";
import { aegisController } from "./aegis/controller";
import { localIncidentStore, type IncidentLifecycle } from "./aegis/incidentStore";
import type { DecisionSnapshot } from "./aegis/engine";
import { z } from "zod";

function persist(decision: DecisionSnapshot) {
  localIncidentStore.sync(decision);
  return decision;
}

function currentDecision() { return persist(aegisController.getDecision()); }

const demo = router({
  decision: publicProcedure.query(() => currentDecision()),
  start: publicProcedure.mutation(() => persist(aegisController.start())),
  pause: publicProcedure.mutation(() => persist(aegisController.pause())),
  resume: publicProcedure.mutation(() => persist(aegisController.resume())),
  stop: publicProcedure.mutation(() => persist(aegisController.stop())),
  reset: publicProcedure.mutation(() => persist(aegisController.reset())),
  restart: publicProcedure.mutation(() => persist(aegisController.restart())),
  seek: publicProcedure.input(z.object({ seconds: z.number().min(0).max(120) })).mutation(({ input }) => persist(aegisController.seek(input.seconds))),
  setRate: publicProcedure.input(z.object({ rate: z.union([z.literal(0.5), z.literal(1), z.literal(2), z.literal(4)]) })).mutation(({ input }) => persist(aegisController.setRate(input.rate))),
  advance: publicProcedure.mutation(() => persist(aegisController.advance())),
  toggleCamera: publicProcedure.input(z.object({ cameraId: z.string().min(1) })).mutation(({ input }) => persist(aegisController.toggleCamera(input.cameraId))),
  toggleSensor: publicProcedure.input(z.object({ sensorId: z.string().min(1) })).mutation(({ input }) => persist(aegisController.toggleSensor(input.sensorId))),
  toggleSensorStale: publicProcedure.input(z.object({ sensorId: z.string().min(1) })).mutation(({ input }) => persist(aegisController.toggleSensorStale(input.sensorId))),
  loadMedia: publicProcedure.input(z.object({ cameraId: z.string().min(1), fileName: z.string().min(1), mimeType: z.string(), size: z.number().nonnegative(), duration: z.number().positive().max(120).optional(), profile: z.enum(["kitchen_flashover", "living_room_flash", "generic"]).optional(), localPath: z.string().min(1).optional() })).mutation(({ input }) => persist(aegisController.loadMedia(input))),
  retryVision: publicProcedure.input(z.object({ cameraId: z.string().min(1) })).mutation(({ input }) => persist(aegisController.retryVision(input.cameraId))),
});

const lifecycleValues = ["MONITORING", "ACTIVE", "ACKNOWLEDGED", "RESOLVED"] as const;
const incident = router({
  summary: publicProcedure.query(() => {
    const decision = currentDecision();
    return localIncidentStore.summary(decision.replay.incidentId);
  }),
  alerts: publicProcedure.query(() => {
    const decision = currentDecision();
    return localIncidentStore.getAlerts(decision.replay.incidentId);
  }),
  audit: publicProcedure.query(() => {
    const decision = currentDecision();
    return localIncidentStore.getAudit(decision.replay.incidentId);
  }),
  health: publicProcedure.query(() => localIncidentStore.health(currentDecision())),
  acknowledgeAlert: publicProcedure.input(z.object({ alertId: z.string().min(1), operator: z.string().min(1).max(80).optional() })).mutation(({ input }) => {
    const decision = currentDecision();
    return localIncidentStore.acknowledge(decision.replay.incidentId, input.alertId, input.operator);
  }),
  transition: publicProcedure.input(z.object({ lifecycle: z.enum(lifecycleValues), note: z.string().max(500).optional(), operator: z.string().min(1).max(80).optional() })).mutation(({ input }) => {
    const decision = currentDecision();
    return localIncidentStore.transition(decision.replay.incidentId, input.lifecycle as IncidentLifecycle, input.operator, input.note);
  }),
  addNote: publicProcedure.input(z.object({ note: z.string().min(1).max(500), operator: z.string().min(1).max(80).optional() })).mutation(({ input }) => {
    const decision = currentDecision();
    return localIncidentStore.addNote(decision.replay.incidentId, input.note, input.operator);
  }),
  exportEvidence: publicProcedure.query(() => {
    const decision = currentDecision();
    return localIncidentStore.exportIncident(decision.replay.incidentId);
  }),
});

export const appRouter = router({
  system: systemRouter,
  auth: router({
    me: publicProcedure.query(({ ctx }) => ctx.user),
    logout: publicProcedure.mutation(({ ctx }) => {
      const cookieOptions = getSessionCookieOptions(ctx.req);
      ctx.res.clearCookie(COOKIE_NAME, { ...cookieOptions, maxAge: -1 });
      return { success: true } as const;
    }),
  }),
  demo,
  incident,
});

export type AppRouter = typeof appRouter;
