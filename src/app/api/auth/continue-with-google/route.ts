import { prisma } from "@/lib/prisma";
import catchApiAsyncError from "@/lib/catch-api-async-error";
import { GoogleOauth } from "@/lib/google-oauth";
import { generateJWT } from "@/lib/jwt";
import { sendNextResponse } from "@/lib/send-next-response";
import { applyMiddleware } from "@/middlewares/apply-middleware";

import { requestValidator } from "@/middlewares/request-validator";
import { authValidator, AuthValidatorType } from "@/validators/auth";
import { handleNewUserSignup } from "@/lib/new-user-signup";
import { safeUser } from "@/lib/email-auth-security";

/**
 * Continue with Google, create a new user or update the existing user
 * with the given data.
 */
export const POST = applyMiddleware(
  requestValidator.validateBody(authValidator.continueWithGoogle),
  catchApiAsyncError(async (req) => {
    //@ts-expect-error: credential is not defined
    const { credential } = req.parsed
      .body as AuthValidatorType["continueWithGoogle"];

    const user = new GoogleOauth(credential);

    const userProfile = await user.getUserProfile();
    if (!userProfile.verified_email || !userProfile.email) {
      return sendNextResponse({status: 400, message: "Google email must be verified."});
    }

    const existingUser = await prisma.user.findFirst({
      where: { email: userProfile.email },
    });
    const isNewUser = !existingUser;

    /**
     * 1. Find the user with the given email
     * 2. Update the user with new data
     *    2.1 If the user does not exist create a new user
     * 3. Return the updated user.
     */

    const savedUser = await prisma.user.upsert({
      where: { email: userProfile.email },
      update: {
        avatarUrl: userProfile.picture,
        name: userProfile.name,
        idFromProvider: userProfile.id,
        updatedAt: new Date(),
      },
      create: {
        email: userProfile.email,
        avatarUrl: userProfile.picture,
        name: userProfile.name,
        idFromProvider: userProfile.id,
        createdAt: new Date(),
        updatedAt: new Date(),
      },
    });

    if (!savedUser) {
      console.error("❌ Error saving user to DB:");
      return sendNextResponse({
        status: 400,
        message: "Failed to save user",
      });
    }

    if (isNewUser) await handleNewUserSignup(savedUser);

    const jwt = generateJWT(
      { id: savedUser.id, email: savedUser.email },
      process.env.JWT_SECRET as string
    );

    const subscription = await prisma.subscription.findMany({
      where: { userId: savedUser.id },
    });

    return sendNextResponse({
      message: `Welcome, ${userProfile.name}`,
      status: 200,
      data: {
        user: safeUser(savedUser),
        bearerToken: jwt,
        subscription,
      },
    });
  })
);
