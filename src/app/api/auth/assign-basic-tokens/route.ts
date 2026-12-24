import { sendNextResponse } from "@/lib/send-next-response";
import { applyMiddleware } from "@/middlewares/apply-middleware";
import { validateUserAuth } from "@/middlewares/validate-auth";

// New accounts already receive 100 credits on creation. This legacy endpoint
// must not allow exhausted accounts to grant themselves another free balance.
export const POST = applyMiddleware(
  validateUserAuth({ errorIfNotAuthenticated: true }),
  async () => sendNextResponse({
    status: 409,
    message: "Your one-time free credits have already been allocated. Upgrade to continue creating.",
  })
);
