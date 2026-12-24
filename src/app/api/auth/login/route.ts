import { prisma } from "@/lib/prisma";
import catchApiAsyncError from "@/lib/catch-api-async-error";
import { generateJWT } from "@/lib/jwt";
import { sendNextResponse } from "@/lib/send-next-response";
import { applyMiddleware } from "@/middlewares/apply-middleware";

import { requestValidator } from "@/middlewares/request-validator";
import { authValidator, AuthValidatorType } from "@/validators/auth";
import { checkPassword, hashPassword, isHashedPassword, normalizeEmail, safeUser } from "@/lib/email-auth-security";
import { allowAuthAttempt, requestAddress } from "@/lib/email-auth-rate-limit";

/**
 * Continue with Google, create a new user or update the existing user
 * with the given data.
 */
export const POST = applyMiddleware(
  requestValidator.validateBody(authValidator.emailLogin),
  catchApiAsyncError(async (req) => {
    //@ts-expect-error: email and password are not defined
    const { email, password } = req.parsed
      .body as AuthValidatorType["emailLogin"];

    const canonical = normalizeEmail(email);
    if (!await allowAuthAttempt("login-ip", requestAddress(req), 100, 60 * 60 * 1000) ||
        !await allowAuthAttempt("login-email", canonical, 20, 60 * 60 * 1000)) {
      return sendNextResponse({ status: 429, message: "Too many attempts. Please try again later." });
    }
    const user = await prisma.user.findFirst({ where: { email: { equals: canonical, mode: "insensitive" } } });

    if (!user?.password || !await checkPassword(password, user.password)) {
      return sendNextResponse({ status: 400, message: "Invalid email or password. Google users can continue with Google." });
    }
    if (!isHashedPassword(user.password)) {
      // Compare-and-set avoids overwriting a concurrent change.
      await prisma.user.updateMany({ where: { id: user.id, password: user.password }, data: { password: await hashPassword(password) } });
    }

    const jwt = generateJWT(
      { id: user.id, email: user.email },
      process.env.JWT_SECRET as string
    );


    const subscription = await prisma.subscription.findMany({
      where: { userId: user.id },
    });

    return sendNextResponse({
      message: `Welcome, ${user.name}`,
      status: 200,
      data: {
        user: safeUser(user),
        bearerToken: jwt,
        subscription,
      },
    });
  })
);
