import { z } from "zod";

export const password = z
  .string()
  .min(10, "Use at least 10 characters.")
  .max(128, "Password is too long.")
  .refine((v) => /[a-zA-Z]/.test(v) && /[^a-zA-Z]/.test(v), "Use a mix of letters and numbers or symbols.");

export const email = z.string().trim().toLowerCase().email("Enter a valid email address.").max(254);

export const SIGNUP_INTENTS = ["shopper", "seller", "vendor", "service"] as const;
export type SignupIntent = (typeof SIGNUP_INTENTS)[number];

export const signupSchema = z
  .object({
    name: z.string().trim().min(2, "Enter your name.").max(80),
    email,
    password,
    intent: z.enum(SIGNUP_INTENTS).default("shopper"),
    storeName: z.string().trim().max(60).optional(),
    phone: z
      .string()
      .trim()
      .regex(/^\+?[0-9 ()-]{7,20}$/, "Enter a valid phone number.")
      .optional()
      .or(z.literal("").transform(() => undefined)),
    acceptTerms: z.literal(true, { message: "You must accept the terms to continue." }),
  })
  .refine((v) => v.intent === "shopper" || v.intent === "seller" || (v.storeName && v.storeName.length >= 2), {
    path: ["storeName"],
    message: "Enter your business or store name.",
  });

export const loginSchema = z.object({
  email,
  password: z.string().min(1, "Enter your password.").max(128),
  remember: z.boolean().default(false),
});

export const forgotSchema = z.object({ email });

export const resetSchema = z
  .object({ token: z.string().min(20).max(100), password, confirm: z.string() })
  .refine((v) => v.password === v.confirm, { path: ["confirm"], message: "Passwords do not match." });

export const changePasswordSchema = z
  .object({ current: z.string().min(1), password, confirm: z.string() })
  .refine((v) => v.password === v.confirm, { path: ["confirm"], message: "Passwords do not match." });
