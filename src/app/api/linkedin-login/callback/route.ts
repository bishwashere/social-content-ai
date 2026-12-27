import { Linkedin } from "@/lib/3rd-providers/linkedin";
import { NextRequest, NextResponse } from "next/server";
import { AUTH_TOKEN_COOKIE_NAME } from "@/constants/common";
import { verifyJWT } from "@/lib/jwt";
import { prisma } from "@/lib/prisma";
import { OauthPlatform } from "@prisma/client";
import { autoLinkProviderToAllProjects } from "@/server-actions/auto-link-oauth-providers";
import { encryptTokenFields } from "@/backend-apis/encryption";
import {
  linkedinOAuthOrigin, linkedinCallbackUri, verifyLinkedinOAuthState,
  linkedinStateCookieName, linkedinStateCookieOptions,
} from "@/lib/3rd-providers/linkedin-oauth-state";

export async function GET(req: NextRequest) {
    const origin=linkedinOAuthOrigin(process.env.NEXTAUTH_URL);
    if(!origin)return NextResponse.json({message:"LinkedIn sign-in unavailable"},{status:503});
    const finish=(destination:string|URL)=>{
      const response=NextResponse.redirect(destination);
      response.cookies.set(linkedinStateCookieName(origin),"",linkedinStateCookieOptions(origin,0));
      response.headers.set("Cache-Control","no-store");
      return response;
    };
    const fallback=new URL("/dashboard",origin);
    const secret=process.env.JWT_SECRET;
    const clientId=process.env.AUTH_LINKEDIN_ID;
    const clientSecret=process.env.AUTH_LINKEDIN_SECRET;
    const sessionToken=req.cookies.get(AUTH_TOKEN_COOKIE_NAME)?.value;
    const user=secret&&sessionToken?verifyJWT(sessionToken,secret):null;
    if(!secret||!clientId||!clientSecret||!user?.id||!user.email||!sessionToken)return finish(fallback);
    const query=req.nextUrl.searchParams;
    // The registered redirect is fixed; never accept a return destination on callback.
    if(query.has("redirectTo"))return finish(fallback);
    const state=verifyLinkedinOAuthState({
      origin,cookie:req.cookies.get(linkedinStateCookieName(origin))?.value,
      nonce:query.get("state"),sessionToken,secret,
    });
    if(!state)return finish(fallback);
    const redirectTo=state.redirectTo;
    const code=query.get("code");
    if(!code||query.has("error"))return finish(redirectTo);

    try {
      // Verify current user before exchanging any remote authorization code.
      const account=await prisma.user.findUnique({where:{id:user.id,email:user.email},select:{id:true}});
      if(!account)return finish(fallback);

      const tokenParams=new URLSearchParams({
        grant_type:"authorization_code",code,
        redirect_uri:linkedinCallbackUri(origin),client_id:clientId,client_secret:clientSecret,
      });
      const tokenRes=await fetch("https://www.linkedin.com/oauth/v2/accessToken",{
        method:"POST",headers:{"Content-Type":"application/x-www-form-urlencoded"},body:tokenParams,
        signal:AbortSignal.timeout(15000),cache:"no-store",
      });
      if(!tokenRes.ok)return finish(redirectTo);
      const token=await tokenRes.json();
      if(typeof token?.access_token!=="string"||!token.access_token||typeof token.expires_in!=="number"||
        !Number.isFinite(token.expires_in)||token.expires_in<=0)return finish(redirectTo);
      const expiresAt=Date.now()+token.expires_in*1000;
      const encrypted=encryptTokenFields({
        accessToken:token.access_token,
        refreshToken:typeof token.refresh_token==="string"&&token.refresh_token?token.refresh_token:undefined,
      },["accessToken","refreshToken"]);
      const l=new Linkedin({accessToken:encrypted.accessToken,expiresAt});
      const approvedPages=await l.getMyPages();
      if(!approvedPages?.length)return finish(redirectTo);

      // Keep the existing provider IDs and project mappings via the same
      // unique owner/page/platform key. Never link an unapproved role.
      for(const page of approvedPages){
        const item={
          userId:account.id,platform:"linkedin" as OauthPlatform,pageId:page.id,
          accessToken:encrypted.accessToken,refreshToken:encrypted.refreshToken,
          expiresAt,pageName:page.name,pageProfilePhoto:page.logo,isStandalone:true,
        };
        const provider=await prisma.oauthProvider.upsert({
          where:{userId_pageId_platform:{userId:item.userId,pageId:item.pageId,platform:item.platform}},
          update:item,create:item,
        });
        await autoLinkProviderToAllProjects(provider.id,account.id);
      }
      return finish(redirectTo);
    }catch {
      // Do not log OAuth tokens, signed cookie data, or remote request objects.
      console.warn("LinkedIn OAuth reconnect did not complete");
      return finish(redirectTo);
    }
}
