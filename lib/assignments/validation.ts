import { z } from "zod";

const isoDateRegex = /^\d{4}-\d{2}-\d{2}$/;

const optionalUuid = z
  .string()
  .uuid("Invalid identifier")
  .optional()
  .nullable()
  .or(z.literal("").transform(() => null));

const optionalNonNegativeRate = z
  .union([z.number(), z.string()])
  .optional()
  .nullable()
  .transform((val, ctx) => {
    if (val === undefined || val === null || val === "") return null;
    const n = typeof val === "number" ? val : Number(val);
    if (!Number.isFinite(n) || n < 0) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: "Rate must be a non-negative number." });
      return z.NEVER;
    }
    return Math.round(n * 100) / 100;
  });

const uuidArraySchema = z
  .array(z.string().uuid("Invalid worker identifier."))
  .max(100, "Select up to 100 workers at a time.")
  .optional();

export const createAssignmentSchema = z
  .object({
    workerId: optionalUuid,
    workerIds: uuidArraySchema,
    clientId: optionalUuid,
    facilityId: z.string().uuid("Select a location."),
    departmentId: optionalUuid,
    departmentName: z
      .string()
      .trim()
      .max(120, "Department name is too long.")
      .optional()
      .nullable(),
    position: z
      .string()
      .trim()
      .max(120, "Position is too long.")
      .optional()
      .nullable()
      .or(z.literal("").transform(() => null)),
    startDate: z.string().regex(isoDateRegex, "Select a valid start date (YYYY-MM-DD)."),
    endDate: z
      .string()
      .regex(isoDateRegex, "Select a valid end date (YYYY-MM-DD).")
      .optional()
      .nullable()
      .or(z.literal("").transform(() => null)),
    shiftPattern: z.string().trim().max(120).optional().nullable(),
    source: z.string().trim().max(64).optional().nullable(),
    payRate: optionalNonNegativeRate,
    billRate: optionalNonNegativeRate,
    notes: z.string().trim().max(500).optional().nullable(),
    endPreviousAssignmentId: optionalUuid,
    endPreviousAssignmentIds: z.array(z.string().uuid("Invalid assignment identifier.")).optional(),
  })
  .superRefine((data, ctx) => {
    const mergedWorkers = [
      ...(data.workerId ? [data.workerId] : []),
      ...(data.workerIds ?? []),
    ];
    if (mergedWorkers.length === 0) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "Select at least one worker.",
        path: ["workerIds"],
      });
    }
    if (data.endDate && data.endDate < data.startDate) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "End date must be on or after the start date.",
        path: ["endDate"],
      });
    }
  });

export const updateAssignmentSchema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("extend"),
    endDate: z.string().regex(isoDateRegex, "Select a valid end date (YYYY-MM-DD)."),
  }),
  z.object({
    action: z.literal("end_today"),
  }),
  z.object({
    action: z.literal("cancel"),
  }),
  z
    .object({
      action: z.literal("update"),
      departmentId: optionalUuid,
      departmentName: z.string().trim().max(120).optional().nullable(),
      position: z.string().trim().min(1).max(120).optional(),
      startDate: z
        .string()
        .regex(isoDateRegex, "Invalid start date.")
        .optional()
        .nullable()
        .or(z.literal("").transform(() => null)),
      endDate: z
        .string()
        .regex(isoDateRegex, "Invalid end date.")
        .optional()
        .nullable()
        .or(z.literal("").transform(() => null)),
      shiftPattern: z.string().trim().max(120).optional().nullable(),
      source: z.string().trim().max(64).optional().nullable(),
      payRate: optionalNonNegativeRate,
      billRate: optionalNonNegativeRate,
      notes: z.string().trim().max(500).optional().nullable(),
    })
    .refine(
      (data) => !data.startDate || !data.endDate || data.endDate >= data.startDate,
      {
        message: "End date must be on or after the start date.",
        path: ["endDate"],
      }
    ),
]);
