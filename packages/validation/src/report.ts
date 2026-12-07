import { z } from "zod";

export const REPORT_KINDS = ["player", "club", "match", "tournament", "americano", "other"] as const;

/** Aviso de un usuario a la administración. */
export const reportSchema = z.object({
  kind: z.enum(REPORT_KINDS),
  targetId: z
    .string()
    .uuid()
    .optional()
    .or(z.literal("").transform(() => undefined)),
  message: z.string().trim().min(10).max(2000),
});
