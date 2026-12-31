import { z } from "zod";

const isoDate = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "use YYYY-MM-DD")
  .refine((s) => !Number.isNaN(Date.parse(s)) && new Date(s).toISOString().startsWith(s), "not a real date");

export const goalInput = z.object({
  name: z.string().trim().min(1).max(80),
  target: z.coerce.number().positive().max(1e10),
  deadline: isoDate.nullish(),
  priority: z.coerce.number().int().min(1).max(3).nullish(),
});
export const goalPatch = z.object({
  id: z.coerce.number().int(),
  deadline: isoDate.nullable().optional(),
  priority: z.coerce.number().int().min(1).max(3).optional(),
});
export const budgetInput = z.object({
  limits: z
    .array(z.object({ category: z.string().trim().min(1).max(60), monthly_limit: z.number().nonnegative().max(1e10) }))
    .min(1)
    .max(40),
});
