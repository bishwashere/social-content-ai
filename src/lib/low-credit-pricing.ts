export const LOW_CREDIT_THRESHOLD = 10;
export const LOW_CREDIT_SESSION_KEY = "nextpostai_low_credit_login_checked";

export function shouldShowLowCreditPricing(input: { credits: number; hasActiveSubscription: boolean; projectCount: number }) {
  return input.projectCount > 0 && !input.hasActiveSubscription &&
    Number.isFinite(input.credits) && input.credits <= LOW_CREDIT_THRESHOLD;
}
