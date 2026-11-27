import { generateOpenAIText } from "./openai";
import { PLATFORM_CHARACTER_LIMITS, PLATFORMS, prompt } from "./prompt";
import { GenerateProjectContentProps } from "@/backend-apis/projects/types";

/**
 * Utilities related to ai
 */
export class AI {
  /**
   * Gives the name of the chat from ai
   */
  async generateChatName({
    content,
    prompt,
  }: {
    content: string;
    prompt?: string;
  }): Promise<string> {
    const chatNamePrompt = `Generate a short, catchy title (max 5 words) for a social media content based on the following ${
      prompt ? "prompt" : "content"
    }:\n\n${
      prompt || JSON.stringify(content)
    }\n\nRespond with ONLY the title, nothing else.`;

    try {
      return await generateOpenAIText(chatNamePrompt);
    } catch (error) {
      console.warn("Unable to generate chat name:", error);
      return "New Chat";
    }
  }

  /**
   * Generate platform wise content
   */
  async generateContent({
    platforms = PLATFORMS,
    projectDescription,
    projectName,
    userPrompt,
    options,
    projectRelated,
    extraInformation,
  }: GenerateProjectContentProps) {
    const projectOverview =
      projectName && projectDescription
        ? `${projectName}: ${projectDescription}`
        : projectName || projectDescription;

    const contentPromises = platforms.map(async (platform) => {
      const isReddit = platform === "reddit";

      const corePrompt = prompt.generateCorePrompt(
        isReddit ? undefined : options,
        projectOverview || "",
        projectRelated
      );

      const platformSpecificPrompt = await prompt.addPlatformSpecifics({
        characterLimit:
          PLATFORM_CHARACTER_LIMITS[platform as (typeof PLATFORMS)[number]],
        corePrompt,
        platform: platform as (typeof PLATFORMS)[number],
        userPrompt: userPrompt || "",
        extraInformation,
      });

      const content = await generateOpenAIText(platformSpecificPrompt);
      return { platform, content };
    });

    const generatedContent = await Promise.all(contentPromises);
    const content = generatedContent.reduce(
      (
        acc: Record<(typeof PLATFORMS)[number], string>,
        { platform, content }
      ) => {
        acc[platform as (typeof PLATFORMS)[number]] = content;

        return acc;
      },
      {} as Record<(typeof PLATFORMS)[number], string>
    );

    return content;
  }

  /**
   * Gives the proper/beautified project description
   */
  async beautifyProjectDescription({
    title,
    description,
  }: {
    title: string;
    description: string;
  }): Promise<string> {
    const prompt = `Project Title: ${title} \n Project Description: ${description} \n Beautify this project description to make it more understandable and meaningfull (max 20 words). Respond with ONLY new description, nothing else.`;

    try {
      return await generateOpenAIText(prompt);
    } catch (error) {
      console.warn("Unable to improve project description:", error);
      return description;
    }
  }

  async summarize(content: string, lines = 3) {
    const prompt = `Summarize the following content in ${lines} lines:\n\n${content}\n\nRespond with ONLY the summary, nothing else.`;

    try {
      return await generateOpenAIText(prompt);
    } catch (err) {
      console.error("Error summarizing content:", err);
      return null;
    }
  }
}
