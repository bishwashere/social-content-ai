import { NextRequest, NextResponse } from "next/server";
import { AUTH_TOKEN_COOKIE_NAME } from "@/constants/common";
import { verifyJWT } from "@/lib/jwt";
import {
  linkedinOAuthOrigin, safeLinkedinReturn, linkedinCallbackUri, issueLinkedinOAuthState,
  linkedinStateCookieName, linkedinStateCookieOptions,
} from "@/lib/3rd-providers/linkedin-oauth-state";

export async function GET(req: NextRequest) {
    const origin=linkedinOAuthOrigin(process.env.NEXTAUTH_URL);
    const secret=process.env.JWT_SECRET;
    const clientId=process.env.AUTH_LINKEDIN_ID;
    if(!origin||!secret||!clientId)return NextResponse.json({message:"LinkedIn sign-in unavailable"},{status:503});
    const safeDefault=new URL("/dashboard",origin);
    const sessionToken=req.cookies.get(AUTH_TOKEN_COOKIE_NAME)?.value;
    const user=sessionToken?verifyJWT(sessionToken,secret):null;
    if(!user?.id||!user.email||!sessionToken)return NextResponse.redirect(safeDefault);
    const redirectTo=safeLinkedinReturn(req.nextUrl.searchParams.get("redirectTo"),origin);
    if(!redirectTo)return NextResponse.redirect(safeDefault);

    const state=issueLinkedinOAuthState(origin,redirectTo,sessionToken,secret);
    const params=new URLSearchParams({
        response_type:"code",
        client_id:clientId,
        redirect_uri:linkedinCallbackUri(origin,redirectTo),
        scope:"r_basicprofile r_organization_social_feed rw_organization_admin w_organization_social_feed w_organization_social r_organization_social w_member_social",
        state:state.nonce,
    });
    const response=NextResponse.redirect("https://www.linkedin.com/oauth/v2/authorization?"+params.toString());
    response.cookies.set(linkedinStateCookieName(origin),state.cookie,linkedinStateCookieOptions(origin));
    response.headers.set("Cache-Control","no-store");
    return response;
}
