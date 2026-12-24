import { InferValidators } from "@/lib/types";
import { z } from "zod";
import { commonValidator } from "./common";
import { ALL_PLATFORM_IDS } from "@/constants/platforms";

/**
 * Zod validation schema for the auth module
 */
class ProjectValidator {
  createProject = z.object({
    name: z.string(),
    url: z.string(),
    description: z.string(),
  });

  createChat = z.object({
    platforms: z.array(z.string().refine(value => ALL_PLATFORM_IDS.some(id => id === value), "Unsupported platform")).min(1).max(ALL_PLATFORM_IDS.length).refine(values => new Set(values).size === values.length, "Select each platform only once").optional(),
    userPrompt: z.string().optional().nullable().nullish().default(""),
    retry: z
      .object({
        chatId: z.string(),
      })
      .optional()
      .nullable()
      .nullish(),
    options: z
      .object({
        style: z.string(),
        tone: z.string(),
        verb: z.string(),
        goal: z.string(),
        theme: z.string(),
      })
      .optional()
      .nullable()
      .nullish(),
    projectRelated: z.boolean().optional().nullable().nullish(),
    projectId: z.string().optional().nullable().nullish(),
    projectName: z.string().optional().nullable().nullish(),
    projectDescription: z.string().optional().nullable().nullish(),
  });
  trackProject = z.object({
    platform: commonValidator.availablePlatform(),
    url: z.string().url(),
    date: z.string(),
  });

  updateProject = this.createProject.partial().extend({
    platformUrls: z.record(
      commonValidator.availablePlatform(),
      commonValidator.optionalString()
    ).optional().nullable().nullish(),
    // Project-level placeholders for content, e.g. { "Address": "123 Main St" }
    // Used to replace tokens like [Address] (and optionally {{Address}}) at render/post time.
    placeholders: z.record(z.string().min(1), z.string()).optional().nullable().nullish(),
  });

  inviteUser = z.object({
    email: z.string().email(),
    role: commonValidator.invitedUserRole(),
  });
}

export const projectValidator = new ProjectValidator();

export type ProjectValidatorType = InferValidators<typeof projectValidator>;
