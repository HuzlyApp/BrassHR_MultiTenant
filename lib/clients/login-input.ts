import { z } from "zod";
import { passwordStrengthValidationError } from "@/lib/auth/password-policy";

export const clientLoginSchema = z.object({
  email: z.string().trim().toLowerCase().email("Enter a valid client email."),
  password: z.string().superRefine((value, context) => { const message = passwordStrengthValidationError(value); if (message) context.addIssue({ code: "custom", message }); }),
});