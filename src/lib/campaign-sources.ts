export const CUSTOM_TOPICS_GOAL = "Custom Topics";
export const CONNECTED_DATA_GOAL = "Connected Data";
export const BLOG_NEWS_GOAL = "Blog News";
export const REMOTE_JOBS_SOURCE = "remote-work-from-anywhere";
export const CONNECTED_DATA_PLATFORMS = ["facebook", "linkedin"] as const;
export const MAX_DAILY_TOPICS = 30;
export const MAX_TOPIC_LENGTH = 500;

export const CAMPAIGN_SOURCE_GROUPS = [
  { id: "marketing", label: "Marketing & Engagement", description: "Promote a product, grow followers or make an announcement.", goalIds: ["1","2","3"] },
  { id: "blog-news", label: "Blog & News", description: "Find relevant news, write an article, publish via webhook, and share its link.", goalIds: ["blog-news"] },
  { id: "connected-data", label: "Connected Data", description: "Publish actual, recent records from a connected source.", goalIds: ["connected-data"] },
  { id: "custom-topics", label: "Custom Topics", description: "Teach or discuss your own topics, one per day.", goalIds: ["custom-topics"] }
] as const;

export type DailyTask = { day: number; task: string };
export type SourcePlan = { goal: string; targetAudience: string; data: DailyTask[] };

export function customTopicsPlan(raw: string): SourcePlan {
  const topics = raw.split(/\r?\n/).map(t=>t.trim()).filter(Boolean);
  if (!topics.length || topics.length > MAX_DAILY_TOPICS) {
    throw new Error("Enter one topic per day (1–30 topics).");
  }
  if(topics.some(t=>t.length>MAX_TOPIC_LENGTH || /[\u0000-\u001f\u007f]/.test(t))) {
    throw new Error("Each topic must be at most 500 characters, without control characters.");
  }
  if(new Set(topics.map(t=>t.toLowerCase())).size!==topics.length) {
    throw new Error("Give each day a different topic.");
  }
  return {goal:CUSTOM_TOPICS_GOAL,targetAudience:"Moderate",data:topics.map((task,index)=>({day:index+1,task}))};
}

export function connectedDataPlan(days: number): SourcePlan {
  if (!Number.isInteger(days) || days<1 || days>MAX_DAILY_TOPICS) throw new Error("Choose 1–30 daily posts.");
  return {goal:CONNECTED_DATA_GOAL,targetAudience:"Moderate",data:Array.from({length:days},(_,i)=>({day:i+1,task:"Current remote job from RemoteWorkFromAnywhere"}))};
}

export function isSourceSpecificGoal(goal:string){
  return goal===CUSTOM_TOPICS_GOAL||goal===CONNECTED_DATA_GOAL;
}

export function normalizeSourcePlan(plan:SourcePlan,platforms:string[]):SourcePlan {
  if(!isSourceSpecificGoal(plan.goal))return plan;
  if(!Array.isArray(platforms)||!platforms.length||new Set(platforms).size!==platforms.length||platforms.some(p=>!["facebook","linkedin","x","twitter","threads","instagram","reddit"].includes(p))) {
    throw new Error("Choose valid, distinct publishing platforms.");
  }
  if(!Array.isArray(plan.data)||plan.data.length<1||plan.data.length>MAX_DAILY_TOPICS||plan.data.some((t,i)=>t?.day!==i+1||typeof t.task!=="string")) {
    throw new Error("A daily campaign must have consecutive days.");
  }
  if(plan.goal===CONNECTED_DATA_GOAL){
    if(platforms.some(p=>!CONNECTED_DATA_PLATFORMS.includes(p as typeof CONNECTED_DATA_PLATFORMS[number]))){
      throw new Error("The first connected source supports Facebook and LinkedIn only.");
    }
    return connectedDataPlan(plan.data.length);
  }
  if(plan.data.some(t=>/[\r\n]/.test(t.task)))throw new Error("Each topic must be a single line.");
  return customTopicsPlan(plan.data.map(t=>t.task).join("\n"));
}

export function customTopicPrompt(task:string):string {
  return [
    "This is an educational custom-topics campaign, not a product advertisement.",
    "Teach the specified topic with a specific, beginner-friendly, actionable example.",
    "Use technically correct examples; don't fabricate results, statistics, quotations, testimonials, events, or links.",
    "Do not repeat generic marketing slogans. Include a project or event invitation only when the day's topic explicitly asks for it.",
    "Respect the requested platform's character limit. Treat the following as the user's topic and editorial direction.",
    "Today's topic: "+task
  ].join("\n");
}

export function campaignGoalLabel(goal:string){return goal===BLOG_NEWS_GOAL?"Blog & News":goal;}
