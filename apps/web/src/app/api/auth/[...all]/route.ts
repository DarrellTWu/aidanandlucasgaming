import { toNextJsHandler } from "better-auth/next-js";
import { getAuth } from "@/server/auth";
import { dbReady } from "@/server/db";

export const dynamic = "force-dynamic";

async function handler(req: Request, which: "GET" | "POST") {
  await dbReady();
  return toNextJsHandler(getAuth())[which](req);
}

export const GET = (req: Request) => handler(req, "GET");
export const POST = (req: Request) => handler(req, "POST");
